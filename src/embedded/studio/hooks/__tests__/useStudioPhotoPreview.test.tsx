import { expect, it, jest } from '@jest/globals';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { locateStudioVisual } from '../../services/studioMediaTimeline';
import { useStudioPhotoPreview } from '../useStudioPhotoPreview';

it('advances through stills without a renderer and stops at the end', async () => {
  jest.useFakeTimers();
  const previous = Reflect.get(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
  Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);
  let controls!: ReturnType<typeof useStudioPhotoPreview>;
  let root!: ReactTestRenderer;
  const photos = ['first', 'second'].map(name => ({
    uri: `file:///${name}.jpg`, name, kind: 'image' as const, durationMs: 2000,
    range: { startMs: 0, endMs: 1000 },
  }));
  const tick = jest.fn((value: number) => locateStudioVisual(photos, value)?.name);
  function Harness() { controls = useStudioPhotoPreview(true, 2000, tick); return null; }
  try {
    await act(async () => { root = TestRenderer.create(<Harness />); });
    await act(async () => controls.play(0));
    await act(async () => { jest.advanceTimersByTime(500); });
    expect(tick.mock.results.at(-1)?.value).toBe('first');
    await act(async () => { jest.advanceTimersByTime(750); });
    expect(tick.mock.results.at(-1)?.value).toBe('second');
    await act(async () => controls.pause());
    await act(async () => { jest.advanceTimersByTime(500); });
    expect(tick).toHaveBeenLastCalledWith(1250);
    await act(async () => controls.play(1250));
    await act(async () => { jest.advanceTimersByTime(1000); });
    expect(tick).toHaveBeenLastCalledWith(2000);
    expect(controls.playing).toBe(false);
  } finally {
    await act(async () => root?.unmount());
    Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', previous);
    jest.useRealTimers();
  }
});
