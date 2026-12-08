import { expect, it } from '@jest/globals';
import { fitStudioVisualBudget } from '../studioVisualBudget';
import type { StudioVisual } from '../studioMediaTimeline';

const video: StudioVisual = { kind: 'video', uri: 'file:///clip.mp4', name: 'Clip', durationMs: 100_000, range: { startMs: 250, endMs: 60_250 } };
const image: StudioVisual = { kind: 'image', uri: 'file:///still.jpg', name: 'Still', durationMs: 180_000, range: { startMs: 0, endMs: 2000 } };

it('keeps all assets in order and fits exact duration without changing source files or in-points', () => {
  const result = fitStudioVisualBudget([video, image], 24_000);
  expect(result?.map(clip => clip.uri)).toEqual([video.uri, image.uri]);
  expect(result?.[0].range.startMs).toBe(250);
  expect(result?.reduce((sum, clip) => sum + clip.range.endMs - clip.range.startMs, 0)).toBe(24_000);
  expect(video.range.endMs).toBe(60_250);
});

it('does not trim when there is room and rejects a budget below the minimum for all clips', () => {
  expect(fitStudioVisualBudget([video, image], 62_000)).toEqual([video, image]);
  expect(fitStudioVisualBudget([video, image], 499)).toBeUndefined();
});
