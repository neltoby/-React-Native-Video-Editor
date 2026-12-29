import { expect, it, jest } from '@jest/globals';
import { presentForkCapture, presentForkEditor, registerForkEditorPresenter, type ForkStudioSession } from '../forkEditorSession';
import type { StudioRenderPlan } from '../studioMediaTimeline';

const input = {
  sourceUri: 'file:///source.mp4', durationMs: 5000,
  exportClip: jest.fn<() => Promise<never>>(),
};

it('keeps the camera open on cancellation and exports an ordered photo-only selection as MP4', async () => {
  const show = jest.fn<(session: ForkStudioSession | null) => void>();
  const clear = registerForkEditorPresenter(show);
  const output = { uri: 'file:///slideshow.mp4', size: 200, durationMs: 3000, mimeType: 'video/mp4' as const };
  const renderTimeline = jest.fn<(plan: StudioRenderPlan) => Promise<typeof output>>().mockResolvedValue(output);
  const inspectSource = jest.fn(async () => 5000);
  const pickVisuals = jest.fn(async () => [
    { uri: 'file:///first.jpg', name: 'First', kind: 'image' as const },
    { uri: 'file:///second.jpg', name: 'Second', kind: 'image' as const },
  ]).mockResolvedValueOnce([]);
  try {
    const result = presentForkCapture({ ...input, pickVisuals, inspectSource, renderTimeline, maxDurationMs: 3000 });
    const capture = show.mock.calls[0][0];
    await capture?.openGallery?.();
    expect(show).toHaveBeenCalledTimes(1);
    await capture?.openGallery?.();
    expect(inspectSource).not.toHaveBeenCalled();
    const editor = show.mock.calls.at(-1)?.[0];
    if (editor?.stage !== 'editor' || !editor.initialVisuals || !editor.exportTimeline) throw new Error('Missing photo timeline');
    const clip = await editor.exportTimeline({ visuals: editor.initialVisuals, sounds: [] });
    expect(renderTimeline.mock.calls[0][0]).toMatchObject({ durationMs: 3000, visuals: [
      { uri: 'file:///first.jpg', kind: 'image', endMs: 1500 },
      { uri: 'file:///second.jpg', kind: 'image', endMs: 1500 },
    ] });
    editor.finish(clip);
    await expect(result).resolves.toEqual(output);
  } finally { clear(); }
});

it('rejects a second session and resets when the host unmounts', async () => {
  const clear = registerForkEditorPresenter(() => {});
  const original = presentForkEditor(input);
  await expect(presentForkEditor(input)).rejects.toThrow('current video edit');
  const shutdown = expect(original).rejects.toMatchObject({ code: 'CANCELLED' });
  clear();
  await shutdown;
  await expect(presentForkEditor(input)).rejects.toMatchObject({ code: 'EDITOR_UNAVAILABLE' });
});

it('exports the edited composition through the existing composer handoff', async () => {
  const show = jest.fn<(session: ForkStudioSession | null) => void>();
  const clear = registerForkEditorPresenter(show);
  const output = { uri: 'file:///mixed.mp4', size: 200, durationMs: 1200, mimeType: 'video/mp4' as const };
  const renderTimeline = jest.fn<(plan: StudioRenderPlan) => Promise<typeof output>>().mockResolvedValue(output);
  try {
    const result = presentForkEditor({ ...input, aspectOptions: ['1:1'], renderTimeline });
    const editor = show.mock.calls[0][0];
    if (editor?.stage !== 'editor' || !editor.exportTimeline) throw new Error('Missing timeline editor');
    const project = { visuals: [{ uri: input.sourceUri, kind: 'video' as const, name: 'Clip', durationMs: 5000, range: { startMs: 500, endMs: 1700 } }],
      sounds: [{ uri: 'file:///voice.m4a', kind: 'voiceover' as const, name: 'Voice', durationMs: 500, atMs: 400, range: { startMs: 0, endMs: 500 } }] };
    await expect(editor.exportTimeline({ ...project, aspect: '16:9' })).rejects.toThrow('not available');
    const rendered = await editor.exportTimeline({ ...project, aspect: '1:1' });
    expect(renderTimeline).toHaveBeenCalledWith(expect.objectContaining({ aspect: '1:1', durationMs: 1200, sounds: [expect.objectContaining({ atMs: 400 })] }));
    editor.finish(rendered);
    await expect(result).resolves.toEqual(output);
  } finally { clear(); }
});

it('keeps a live edit playable when the presenter changes and does not finish the draft on preview', async () => {
  const first = jest.fn<(session: ForkStudioSession | null) => void>();
  const second = jest.fn<(session: ForkStudioSession | null) => void>();
  const detachFirst = registerForkEditorPresenter(first);
  const output = { uri: 'file:///mixed.mp4', size: 200, durationMs: 2400, mimeType: 'video/mp4' as const };
  const renderTimeline = jest.fn<(plan: StudioRenderPlan) => Promise<typeof output>>().mockResolvedValue(output);
  const result = presentForkEditor({ ...input, renderTimeline });
  const detachSecond = registerForkEditorPresenter(second);
  try {
    detachFirst();
    const session = second.mock.calls[0][0];
    expect(first).toHaveBeenLastCalledWith(null);
    if (session?.stage !== 'editor' || !session.exportTimeline) throw new Error('Missing timeline editor');
    const range = { startMs: 0, endMs: 1200 };
    const preview = await session.exportTimeline({
      visuals: [
        { kind: 'video', name: 'Video', uri: input.sourceUri, durationMs: 5000, range },
        { kind: 'image', name: 'Photo', uri: 'file:///photo.jpg', durationMs: 5000, range },
      ],
      sounds: [],
    });
    expect(second).toHaveBeenCalledTimes(1);
    expect(renderTimeline).toHaveBeenCalledWith(expect.objectContaining({ durationMs: 2400 }));
    session.finish(preview);
    await expect(result).resolves.toEqual(output);
    expect(second).toHaveBeenLastCalledWith(null);
  } finally { detachSecond(); }
});

it('settles exactly once even if a stale editor sends another callback', async () => {
  const show = jest.fn<(session: ForkStudioSession | null) => void>();
  const clear = registerForkEditorPresenter(show);
  try {
    const clip = { uri: 'file:///trim.mp4', size: 100, mimeType: 'video/mp4' as const };
    const result = presentForkEditor({ ...input, exportClip: async () => clip });
    const session = show.mock.calls[0][0];
    session?.finish(clip);
    expect(show.mock.calls).toHaveLength(1);
    await session?.exportClip({ sourceUri: input.sourceUri, startMs: 0, endMs: 2000 });
    session?.finish(clip);
    session?.cancel();
    await expect(result).resolves.toEqual(clip);
    expect(show.mock.calls).toHaveLength(2);
    expect(show).toHaveBeenLastCalledWith(null);
  } finally { clear(); }
});

it('resolves captureOnly sessions directly with the validated original take without opening the editor', async () => {
  const show = jest.fn<(session: ForkStudioSession | null) => void>();
  const clear = registerForkEditorPresenter(show);
  try {
    const inspectSource = jest.fn(async () => 4200);
    const result = presentForkCapture({
      captureOnly: true,
      inspectSource,
      exportClip: async () => { throw new Error('Editor export must not run in captureOnly mode.'); },
    });
    const session = show.mock.calls[0][0];
    expect(session?.stage).toBe('capture');
    expect(session?.completeCapture).toBeDefined();
    await session?.completeCapture?.('file:///take.mp4');
    expect(inspectSource).toHaveBeenCalledWith('file:///take.mp4');
    await expect(result).resolves.toEqual({
      uri: 'file:///take.mp4',
      durationMs: 4200,
      mimeType: 'video/mp4',
      size: 0,
    });
    expect(show.mock.calls.map(([value]) => value?.stage ?? null)).toEqual(['capture', null]);
  } finally { clear(); }
});
