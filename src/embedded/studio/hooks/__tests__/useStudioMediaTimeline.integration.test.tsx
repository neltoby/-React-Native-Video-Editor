import { expect, it, jest } from '@jest/globals';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import type { ForkEditorSession } from '../../services/forkEditorSession';
import { pickTimelineVisuals } from '../../services/timelineMediaImport';
import { useStudioMediaTimeline } from '../useStudioMediaTimeline';

let appStateListener: ((state: string) => void) | undefined;
const mockVoiceoverStart = jest.fn<() => Promise<void>>(async () => {});
const mockVoiceoverStop = jest.fn(async () => ({ uri: 'file:///voice.m4a', name: 'Voiceover', durationMs: 1250 }));
const mockVoiceoverDiscard = jest.fn(async () => {});

jest.mock('react-native', () => ({
  Alert: { alert: jest.fn() },
  AppState: {
    addEventListener: (_event: string, listener: (state: string) => void) => {
      appStateListener = listener;
      return { remove: jest.fn(() => { if (appStateListener === listener) appStateListener = undefined; }) };
    },
  },
}));
jest.mock('../../services/timelineMediaImport', () => ({
  pickTimelineVisuals: jest.fn(async () => [{ uri: 'file:///still.png', name: 'Still', kind: 'image' }]),
  pickTimelineAudio: async () => ({ uri: 'file:///sound.m4a', name: 'Sound' }),
  pickTimelineVideoSound: async () => ({ uri: 'file:///sound-video.mp4', name: 'Video audio' }),
}));
jest.mock('../../services/studioAudioInspection', () => ({
  inspectStudioAudio: async () => 3000,
}));
jest.mock('../../services/voiceoverCapture', () => ({
  createVoiceoverCapture: () => ({
    start: () => mockVoiceoverStart(),
    stop: () => mockVoiceoverStop(),
    discard: () => mockVoiceoverDiscard(),
  }),
}));

it('keeps voiceover at the starting playhead and sends all edited media to native render', async () => {
  let hook!: ReturnType<typeof useStudioMediaTimeline>;
  let root!: ReactTestRenderer;
  const exported = { uri: 'file:///export.mp4', durationMs: 6000, mimeType: 'video/mp4' } as
    Awaited<ReturnType<NonNullable<ForkEditorSession['exportTimeline']>>>;
  const render = jest.fn<NonNullable<ForkEditorSession['exportTimeline']>>().mockResolvedValue(exported);
  const finish = jest.fn<ForkEditorSession['finish']>();
  const session: ForkEditorSession = {
    stage: 'editor', sourceUri: 'file:///clip.mp4', durationMs: 5000, maxDurationMs: 12_000,
    exportClip: jest.fn<ForkEditorSession['exportClip']>(),
    finish, cancel: jest.fn(), isExporting: () => false, restartCapture: jest.fn(),
    openSource: jest.fn<ForkEditorSession['openSource']>(), inspectSource: async () => 1500,
    aspectOptions: ['9:16', '1:1'], exportTimeline: render,
    supportsCaptions: true,
    transcribeAudio: jest.fn<NonNullable<ForkEditorSession['transcribeAudio']>>()
      .mockResolvedValue([{ text: 'Generated words', startMs: 0, endMs: 600 }]),
  };
  function Harness() { hook = useStudioMediaTimeline(session);return null; }
  const previous = Reflect.get(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
  Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);
  jest.useFakeTimers();
  try {
    await act(async () => { root = TestRenderer.create(<Harness />); });
    await act(async () => { await hook.importVisuals(); });
    await act(async () => hook.adjust('visuals', 1, 'end', -1000));
    jest.mocked(pickTimelineVisuals).mockResolvedValueOnce([
      { kind: 'video', name: 'Second video', uri: 'file:///second.mp4' },
      { kind: 'image', name: 'Second photo', uri: 'file:///second.png' },
    ]);
    let added: Awaited<ReturnType<typeof hook.importVisuals>>;
    await act(async () => { added = await hook.importVisuals(true); });
    expect(added!).toEqual({ index: 2, startMs: 6000 });
    await act(async () => hook.importSound(false, 250));
    await act(async () => hook.importSound(true, 750));
    await act(async () => hook.toggleVoiceover(1000));
    await act(async () => hook.toggleVoiceover(2000));
    await act(async () => {
      hook.adjust('sounds', 0, 'end', -500);
    });
    await act(async () => {
      hook.adjust('sounds', 0, 'end', 250);
    });
    let preview: Awaited<ReturnType<typeof hook.render>>;
    await act(async () => hook.setAspect('1:1'));
    jest.mocked(session.transcribeAudio!).mockRejectedValueOnce(new Error('Speech recognition unavailable'));
    await act(async () => { await hook.generateCaptions('visuals', 0); });
    expect(hook.captionError).toMatch('Speech recognition unavailable');
    expect(hook.error).toBeUndefined();
    expect(hook.status).toBe('idle');
    await act(async () => { await hook.generateCaptions('sounds', 0); });
    expect(hook.captionError).toBeUndefined();
    expect(session.transcribeAudio).toHaveBeenLastCalledWith('file:///sound.m4a', 0, 2750);
    await act(async () => hook.saveCaption({ startMs: 1200, endMs: 1800, text: 'Typed caption' }, undefined));
    await act(async () => { preview = await hook.render(false); });
    expect(preview!).toBe(exported);
    expect(render).toHaveBeenCalledTimes(1);
    expect(render).toHaveBeenCalledWith(expect.objectContaining({
      aspect: '1:1',
      captions: [
        { text: 'Generated words', startMs: 250, endMs: 850 },
        { text: 'Typed caption', startMs: 1200, endMs: 1800 },
      ],
      visuals: [
        expect.objectContaining({ uri: 'file:///clip.mp4' }),
        expect.objectContaining({ uri: 'file:///still.png', lane: 0, range: { startMs: 0, endMs: 1000 } }),
        expect.objectContaining({ uri: 'file:///second.mp4', lane: 1 }),
        expect.objectContaining({ uri: 'file:///second.png', lane: 1 }),
      ],
      sounds: [
        expect.objectContaining({ uri: 'file:///sound.m4a', atMs: 250, range: { startMs: 0, endMs: 2750 } }),
        expect.objectContaining({ uri: 'file:///sound-video.mp4', atMs: 750 }),
        expect.objectContaining({ uri: 'file:///voice.m4a', atMs: 1000 }),
      ],
    }));
    await act(async () => hook.setAspect('1:1'));
    await act(async () => hook.adjust('visuals', 0, 'end', 250));
    await act(async () => { await hook.render(true); });
    await act(async () => { jest.advanceTimersByTime(400); });
    expect(render).toHaveBeenCalledTimes(1);
    expect(finish).toHaveBeenCalledWith(exported);
  } finally {
    await act(async () => root?.unmount());
    jest.useRealTimers();
    Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', previous);
  }
});

it('does not change the edit until oversized imports are confirmed and keeps every selected clip', async () => {
  let hook!: ReturnType<typeof useStudioMediaTimeline>;
  let root!: ReactTestRenderer;
  const session: ForkEditorSession = {
    stage: 'editor', sourceUri: 'file:///existing.mp4', durationMs: 5000, maxDurationMs: 5000,
    exportClip: jest.fn<ForkEditorSession['exportClip']>(), finish: jest.fn(), cancel: jest.fn(),
    isExporting: () => false, restartCapture: jest.fn(),
    openSource: jest.fn<ForkEditorSession['openSource']>(), inspectSource: async () => 9000,
  };
  const selected = [
    { kind: 'video' as const, name: 'Long take', uri: 'file:///new.mp4' },
    { kind: 'image' as const, name: 'Still', uri: 'file:///new.jpg' },
  ];
  function Harness() { hook = useStudioMediaTimeline(session);return null; }
  const previous = Reflect.get(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
  Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);
  try {
    await act(async () => { root = TestRenderer.create(<Harness />); });
    jest.mocked(pickTimelineVisuals).mockResolvedValueOnce(selected);
    await act(async () => { await hook.importVisuals(true); });
    expect(hook.project.visuals).toHaveLength(1);
    expect(hook.pendingVisuals?.adjustsExisting).toBe(true);
    await act(async () => { hook.cancelPendingVisuals(); });
    expect(hook.project.visuals[0].range.endMs).toBe(5000);
    expect(hook.pendingVisuals).toBeUndefined();

    jest.mocked(pickTimelineVisuals).mockResolvedValueOnce(selected);
    await act(async () => { await hook.importVisuals(true); });
    await act(async () => { hook.confirmPendingVisuals(); });
    expect(hook.project.visuals.map(clip => clip.uri)).toEqual(['file:///existing.mp4', 'file:///new.mp4', 'file:///new.jpg']);
    expect(hook.durationMs).toBe(5000);
  } finally {
    await act(async () => root?.unmount());
    Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', previous);
  }
});

it('keeps voiceover alive if Android permission prompt backgrounds the app during start, then discards on real background', async () => {
  let hook!: ReturnType<typeof useStudioMediaTimeline>;
  let root!: ReactTestRenderer;
  const session: ForkEditorSession = {
    stage: 'editor', sourceUri: 'file:///existing.mp4', durationMs: 5000, maxDurationMs: 5000,
    exportClip: jest.fn<ForkEditorSession['exportClip']>(), finish: jest.fn(), cancel: jest.fn(),
    isExporting: () => false, restartCapture: jest.fn(),
    openSource: jest.fn<ForkEditorSession['openSource']>(), inspectSource: async () => 5000,
  };
  function Harness() { hook = useStudioMediaTimeline(session); return null; }
  const previous = Reflect.get(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
  Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);
  mockVoiceoverDiscard.mockClear();
  let resolveStart!: () => void;
  mockVoiceoverStart.mockImplementationOnce(() => new Promise<void>(resolve => { resolveStart = resolve; }));
  try {
    await act(async () => { root = TestRenderer.create(<Harness />); });
    let startPromise!: Promise<void>;
    await act(async () => {
      startPromise = hook.toggleVoiceover(0);
      appStateListener?.('background');
      resolveStart();
      await startPromise;
    });
    expect(mockVoiceoverDiscard).not.toHaveBeenCalled();
    expect(hook.recording).toBe(true);

    await act(async () => { appStateListener?.('background'); });
    expect(mockVoiceoverDiscard).toHaveBeenCalledTimes(1);
    expect(hook.recording).toBe(false);
  } finally {
    await act(async () => root?.unmount());
    Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', previous);
  }
});

it('preserves a voiceover recorded longer than the current video so extending the video reveals the full audio', async () => {
  let hook!: ReturnType<typeof useStudioMediaTimeline>;
  let root!: ReactTestRenderer;
  const session: ForkEditorSession = {
    stage: 'editor', sourceUri: 'file:///short.mp4', durationMs: 3000, maxDurationMs: 12_000,
    exportClip: jest.fn<ForkEditorSession['exportClip']>(), finish: jest.fn(), cancel: jest.fn(),
    isExporting: () => false, restartCapture: jest.fn(),
    openSource: jest.fn<ForkEditorSession['openSource']>(), inspectSource: async () => 5000,
  };
  function Harness() { hook = useStudioMediaTimeline(session); return null; }
  const previous = Reflect.get(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
  Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);
  mockVoiceoverStop.mockResolvedValueOnce({ uri: 'file:///long-voice.m4a', name: 'Voiceover', durationMs: 6500 });
  try {
    await act(async () => { root = TestRenderer.create(<Harness />); });
    await act(async () => hook.toggleVoiceover(0));
    await act(async () => hook.toggleVoiceover(3000));
    expect(hook.project.sounds[0]).toMatchObject({
      uri: 'file:///long-voice.m4a',
      kind: 'voiceover',
      durationMs: 6500,
      range: { startMs: 0, endMs: 6500 },
    });
  } finally {
    await act(async () => root?.unmount());
    Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', previous);
  }
});
