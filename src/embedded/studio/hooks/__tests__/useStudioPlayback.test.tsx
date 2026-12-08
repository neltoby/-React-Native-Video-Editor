import { expect, it, jest } from '@jest/globals';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import type { AVPlaybackStatusSuccess } from 'expo-av';
import { studioPlaybackPosition } from '../../services/studioMediaTimeline';
import { useStudioPlayback } from '../useStudioPlayback';

it('does not seek the native player during a gesture and commits only the final position', async () => {
  let hook!: ReturnType<typeof useStudioPlayback>;
  let root!: ReactTestRenderer;
  function Harness() {
    hook = useStudioPlayback({ startMs: 500, endMs: 4000 });
    return null;
  }
  const previous = Reflect.get(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
  Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);
  const setStatusAsync = jest.fn<() => Promise<void>>().mockResolvedValue(undefined);
  try {
    await act(async () => { root = TestRenderer.create(<Harness />); });
    Object.assign(hook.player, { current: { setStatusAsync } });
    await act(async () => {
      for (let value = 500; value <= 3500; value += 25) hook.previewScrub(value);
    });
    expect(hook.positionMs).toBe(3500);
    expect(setStatusAsync).not.toHaveBeenCalled();
    await act(async () => hook.commitScrub());
    expect(setStatusAsync).toHaveBeenCalledTimes(1);
    expect(setStatusAsync).toHaveBeenCalledWith({ positionMillis: 3500, shouldPlay: false });
  } finally {
    await act(async () => root?.unmount());
    Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', previous);
  }
});

it('advances the project clock from native playback status without seeking the player', async () => {
  let hook!: ReturnType<typeof useStudioPlayback>;
  let root!: ReactTestRenderer;
  const range = { startMs: 500, endMs: 4000 };
  function Harness() {
    hook = useStudioPlayback(range);
    return null;
  }
  const previous = Reflect.get(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
  Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);
  const setStatusAsync = jest.fn();
  const tick: AVPlaybackStatusSuccess = {
    isLoaded: true, uri: 'file:///clip.mp4', progressUpdateIntervalMillis: 100,
    durationMillis: 6500, positionMillis: 1700, playableDurationMillis: 6500,
    shouldPlay: true, isPlaying: true, isBuffering: false, rate: 1, shouldCorrectPitch: false,
    volume: 1, audioPan: 0, isMuted: false, isLooping: false, didJustFinish: false,
  };
  try {
    await act(async () => { root = TestRenderer.create(<Harness />); });
    Object.assign(hook.player, { current: { setStatusAsync } });
    await act(async () => hook.onStatus(tick));
    expect(hook.ready).toBe(false);
    expect(hook.playing).toBe(true);
    expect(studioPlaybackPosition(hook.positionMs, range, 2000)).toBe(3200);
    await act(async () => hook.onStatus({ ...tick, positionMillis: 3100 }));
    expect(studioPlaybackPosition(hook.positionMs, range, 2000)).toBe(4600);
    expect(setStatusAsync).not.toHaveBeenCalled();
    await act(async () => hook.onLoad({ ...tick, isPlaying: false }));
    expect(hook.ready).toBe(true);
    expect(setStatusAsync).toHaveBeenCalledWith({ positionMillis: 500, shouldPlay: false });
    await act(async () => hook.playFrom(1800));
    expect(setStatusAsync.mock.calls).toEqual([
      [{ positionMillis: 500, shouldPlay: false }],
      [{ positionMillis: 1800, shouldPlay: true }],
    ]);
  } finally {
    await act(async () => root?.unmount());
    Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', previous);
  }
});

it('plays from the project position and stops at its end without seeking back mid-preview', async () => {
  let hook!: ReturnType<typeof useStudioPlayback>;
  let root!: ReactTestRenderer;
  const range = { startMs: 0, endMs: 8000 };
  function Harness() { hook = useStudioPlayback(range);return null; }
  const previous = Reflect.get(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
  Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);
  const setStatusAsync = jest.fn<() => Promise<void>>().mockResolvedValue(undefined);
  try {
    await act(async () => { root = TestRenderer.create(<Harness />); });
    Object.assign(hook.player, { current: { setStatusAsync } });
    await act(async () => { await hook.playFrom(3500); });
    expect(setStatusAsync).toHaveBeenCalledWith({ positionMillis: 3500, shouldPlay: true });
    const status: AVPlaybackStatusSuccess = {
      isLoaded: true, uri: 'file:///preview.mp4', progressUpdateIntervalMillis: 100,
      durationMillis: 8000, positionMillis: 8000, playableDurationMillis: 8000,
      shouldPlay: true, isPlaying: false, isBuffering: false, rate: 1, shouldCorrectPitch: false,
      volume: 1, audioPan: 0, isMuted: false, isLooping: false, didJustFinish: true,
    };
    await act(async () => hook.onStatus(status));
    expect(hook.positionMs).toBe(8000);
    expect(setStatusAsync).toHaveBeenCalledTimes(1);
    await act(async () => { await hook.toggle(); });
    expect(setStatusAsync).toHaveBeenLastCalledWith({ positionMillis: 0, shouldPlay: true });
  } finally {
    await act(async () => root?.unmount());
    Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', previous);
  }
});
