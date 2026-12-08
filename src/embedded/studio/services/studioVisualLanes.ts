import type { StudioVisual } from './studioMediaTimeline';

type VisualSegment = { clip: StudioVisual; index: number; start: number; length: number };

/** Any visual lane can hold photos and videos on the same ordered export clock. */
export function buildStudioVisualLanes(visuals: readonly StudioVisual[]) {
  const lanes = new Map<number, VisualSegment[]>();
  let start = 0;
  visuals.forEach((clip, index) => {
    const length = clip.range.endMs - clip.range.startMs;
    const lane = clip.lane ?? 0;
    const segments = lanes.get(lane) ?? [];
    segments.push({ clip, index, start, length });
    lanes.set(lane, segments);
    start += length;
  });
  return [...lanes.entries()]
    .sort(([a], [b]) => a - b)
    .map(([id, clips], index) => ({ id, number: index + 1, clips }));
}

/** Append to the current lane or allocate another mixed-media lane. */
export function studioVisualLaneForImport(visuals: readonly StudioVisual[], newLane: boolean, preferredLane?: number) {
  const lanes = visuals.map(clip => clip.lane ?? 0);
  if (!lanes.length) return 0;
  return newLane ? Math.max(...lanes) + 1 : preferredLane !== undefined && lanes.includes(preferredLane) ? preferredLane : Math.min(...lanes);
}

const TILE_WIDTH = 32;

/** Only mount the thumbnails covering the viewport, even for a very long clip. */
export function visibleStudioFilmstripTiles(left: number, extent: number, viewport: number) {
  const first = Math.max(0, Math.floor(-left / TILE_WIDTH));
  const last = Math.min(Math.ceil(extent / TILE_WIDTH), Math.ceil((viewport - left) / TILE_WIDTH));
  return Array.from({ length: Math.max(0, last - first) }, (_, index) => {
    const offset = (first + index) * TILE_WIDTH;
    return { offset, width: Math.min(TILE_WIDTH, extent - offset) };
  });
}
