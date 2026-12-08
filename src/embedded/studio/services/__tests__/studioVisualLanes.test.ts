import { expect, it } from '@jest/globals';
import { buildStudioRenderPlan, type StudioVisual } from '../studioMediaTimeline';
import { buildStudioVisualLanes, studioVisualLaneForImport, visibleStudioFilmstripTiles } from '../studioVisualLanes';

const sample = (kind: StudioVisual['kind'], lane: number): StudioVisual => ({
  kind, lane, uri: `file:///${kind}-${lane}.${kind === 'video' ? 'mp4' : 'png'}`,
  name: kind, durationMs: 2000, range: { startMs: 0, endMs: 2000 },
});

it('keeps mixed and numbered visual tracks in sync with the native export order', () => {
  const visuals = [sample('video', 0), sample('image', 0), sample('video', 1), sample('image', 1)];
  expect(buildStudioVisualLanes(visuals).map(row => [row.number, row.clips.map(({ clip, start }) => [clip.kind, start])]))
    .toEqual([[1, [['video', 0], ['image', 2000]]], [2, [['video', 4000], ['image', 6000]]]]);
  expect(buildStudioRenderPlan({ visuals, sounds: [] }).visuals.map(item => item.uri)).toEqual(visuals.map(item => item.uri));
  expect(studioVisualLaneForImport(visuals, true)).toBe(2);
  expect(studioVisualLaneForImport(visuals, false)).toBe(0);
  expect(studioVisualLaneForImport(visuals, false, 1)).toBe(1);
  expect(studioVisualLaneForImport([], true)).toBe(0);
});

it('mounts only the thumbnail tiles intersecting the viewport', () => {
  const tiles = visibleStudioFilmstripTiles(-14_000, 15_000, 350);
  expect(tiles).toHaveLength(12);
  expect(tiles[0].offset).toBe(13_984);
  expect(visibleStudioFilmstripTiles(0, 35, 300)).toEqual([{ offset: 0, width: 32 }, { offset: 32, width: 3 }]);
  expect(visibleStudioFilmstripTiles(400, 90, 350)).toEqual([]);
});
