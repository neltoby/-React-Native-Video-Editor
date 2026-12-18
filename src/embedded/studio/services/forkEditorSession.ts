export class EditorSessionError extends Error {
  constructor(public readonly code: 'CANCELLED' | 'EDITOR_UNAVAILABLE', message: string) {
    super(message);
    this.name = 'EditorSessionError';
  }
}
import type { EditedClip, TrimExporter } from '../../trimSession';
import type { StudioPresentation } from './studioPresentation';
import { buildStudioRenderPlan, STUDIO_MAX_DURATION_MS, STUDIO_VISUAL_LIMIT, type StudioAspect, type StudioMediaTimeline, type StudioRenderPlan, type StudioSpeed, type StudioVisual } from './studioMediaTimeline';
import type { StudioCaptionWord } from './studioCaptions';
import type { EditorLocalMedia } from './timelineMediaImport';
import { fitStudioVisualBudget } from './studioVisualBudget';
import { prepareStudioVisuals } from './studioVisualIntake';

type StudioInput = {
  maxDurationMs?: number;
  /** Skip the editor stage and resolve directly with the validated camera take. */
  captureOnly?: boolean;
  acquireRecordingAudioMode?: () => Promise<() => Promise<void>>;
  readVideoPoster?: (uri: string) => Promise<string | null>;
  presentation?: StudioPresentation;
  inspectSource?: (uri: string) => Promise<number>;
  pickSource?: () => Promise<string | undefined>;
  pickVisuals?: (limit: number) => Promise<EditorLocalMedia[]>;
  composeStitch?: (sourceUri: string, creatorUri: string, limits: {
    sourceMaxSeconds: number; creatorMaxSeconds: number;
  }) => Promise<string>;
  exportClip: TrimExporter;
  renderTimeline?: (plan: StudioRenderPlan) => Promise<EditedClip>;
  aspectOptions?: readonly StudioAspect[];
  supportsCaptions?: boolean;
  supportsDirectPreview?: boolean;
  supportsPhotoAudioPreview?: boolean;
  transcribeAudio?: (uri: string, startMs: number, endMs: number) => Promise<StudioCaptionWord[]>;
  applyCaptureSpeed?: (uri: string, speed: StudioSpeed, maxOutputMs: number) => Promise<string>;
};
type EditorSource = { sourceUri: string; durationMs: number; initialVisuals?: StudioVisual[] };
type EditorInput = StudioInput & EditorSource;
type SessionActions = {
  finish(clip: EditedClip): void;
  cancel(): void;
  isExporting(): boolean;
  openSource(uri: string): Promise<void>;
  completeCapture?(uri: string): Promise<void>;
  openGallery?(): Promise<void>;
  restartCapture(): void;
};
export type ForkEditorSession = EditorInput & SessionActions & {
  stage: 'editor';
  exportTimeline?: (project: StudioMediaTimeline) => Promise<EditedClip>;
};
export type ForkCaptureSession = StudioInput & SessionActions & { stage: 'capture' };
export type ForkStudioSession = ForkEditorSession | ForkCaptureSession;
type Presenter = (session: ForkStudioSession | null) => void;
let presenter: Presenter | undefined;
let current: SessionActions | undefined;
let displayed: ForkStudioSession | null = null;

export function registerForkEditorPresenter(next: Presenter) {
  if (presenter && presenter !== next) presenter(null);
  presenter = next;
  if (displayed) presenter(displayed);
  return () => {
    if (presenter !== next) return;
    next(null);
    presenter = undefined;
    current?.cancel();
  };
}

export function hasForkEditorPresenter() { return presenter !== undefined; }

function presentStudio(input: StudioInput, source?: EditorSource): Promise<EditedClip> {
  const show = presenter;
  if (!show) return Promise.reject(new EditorSessionError('EDITOR_UNAVAILABLE', 'The video editor is not ready.'));
  if (current) return Promise.reject(new Error('Finish the current video edit first.'));

  return new Promise((resolve, reject) => {
    let exporting = false;
    let revision = 0;
    let result: EditedClip | undefined;
    const { pickVisuals, inspectSource } = input;
    const actions: SessionActions = {
      isExporting: () => exporting,
      finish(clip) {
        if (exporting || clip !== result) return;
        settle(() => resolve(clip));
      },
      cancel() { settle(() => reject(new EditorSessionError('CANCELLED', 'Video editing was cancelled.'))); },
      async openSource(uri) {
        if (current !== actions || exporting || !input.inspectSource) return;
        const attempt = ++revision;
        const durationMs = await input.inspectSource(uri);
        if (current !== actions || attempt !== revision) return;
        result = undefined;
        showStage({ sourceUri: uri, durationMs });
      },
      completeCapture: input.captureOnly && input.inspectSource ? async uri => {
        if (current !== actions || exporting || !input.inspectSource) return;
        const attempt = ++revision;
        const durationMs = await input.inspectSource(uri);
        if (current !== actions || attempt !== revision) return;
        const mimeType = uri.toLowerCase().endsWith('.mov') ? 'video/quicktime' : 'video/mp4';
        settle(() => resolve({ uri, durationMs, mimeType, size: 0 }));
      } : undefined,
      openGallery: input.renderTimeline && inspectSource && pickVisuals ? async () => {
        if (current !== actions || exporting || source) return;
        const attempt = ++revision;
        const assets = await pickVisuals(STUDIO_VISUAL_LIMIT);
        if (!assets.length || current !== actions || attempt !== revision) return;
        const max = Math.min(input.maxDurationMs ?? STUDIO_MAX_DURATION_MS, STUDIO_MAX_DURATION_MS);
        const clips = await prepareStudioVisuals(assets, max, inspectSource);
        if (current !== actions || attempt !== revision) return;
        const initialVisuals = fitStudioVisualBudget(clips, max);
        if (!initialVisuals?.length) throw new Error('Choose fewer photos or shorter clips to fit this video.');
        const first = initialVisuals[0];
        result = undefined;
        showStage({ sourceUri: first.uri, durationMs: first.durationMs, initialVisuals });
      } : undefined,
      restartCapture() {
        if (current !== actions || exporting || !input.inspectSource) return;
        revision++;result = undefined;
        showStage();
      },
    };
    const exportClip: TrimExporter = async request => {
      if (current !== actions || exporting || request.sourceUri !== source?.sourceUri) {
        if (exporting) throw new Error('The video is already rendering.');
        throw new Error('This editor session has closed. Reopen the editor to continue.');
      }
      exporting = true;result = undefined;
      try { result = await input.exportClip(request); return result; } finally { exporting = false; }
    };
    function showStage(next?: typeof source) {
      source = next;
      const props = { ...input, ...actions, exportClip };
      const exportTimeline = input.renderTimeline && next ? async (project: StudioMediaTimeline) => {
        if (exporting) throw new Error('The video is already rendering.');
        if (current !== actions || source !== next) throw new Error('This editor session has closed. Reopen the editor to continue.');
        if (project.aspect && !input.aspectOptions?.includes(project.aspect)) throw new Error('This video format is not available here.');
        const plan = buildStudioRenderPlan(project, input.maxDurationMs);
        if (plan.captions?.length && !input.supportsCaptions) throw new Error('Update the editor to export captions.');
        exporting = true;result = undefined;
        try { result = await input.renderTimeline!(plan);return result; } finally { exporting = false; }
      } : undefined;
      displayed = next ? { ...props, ...next, exportTimeline, stage: 'editor' } : { ...props, stage: 'capture' };
      presenter?.(displayed);
    }
    function settle(complete: () => void) {
      if (current !== actions) return;
      current = undefined;
      displayed = null;
      presenter?.(null);
      complete();
    }
    current = actions;
    try { showStage(source); } catch (error) { current = undefined;displayed = null;reject(error); }
  });
}

export function presentForkEditor(input: EditorInput) {
  return presentStudio(input, { sourceUri: input.sourceUri, durationMs: input.durationMs });
}

export function presentForkCapture(input: StudioInput & Required<Pick<StudioInput, 'inspectSource'>>) {
  return presentStudio(input);
}
