export const STUDIO_PLAYHEAD_FRACTION = 0.28;
export const STUDIO_MS_PER_POINT = 1000 / 52;

export function scrubStudioPosition(startMs: number, dx: number, minMs: number, maxMs: number): number {
  return Math.round(Math.max(minMs, Math.min(maxMs, startMs - dx * STUDIO_MS_PER_POINT)));
}

export function studioTimelineTicks(positionMs: number, durationMs: number, width: number): number[] {
  const leftMs = positionMs - width * STUDIO_PLAYHEAD_FRACTION * STUDIO_MS_PER_POINT;
  const rightMs = leftMs + width * STUDIO_MS_PER_POINT;
  const result: number[] = [];
  for (let tick = Math.max(0, Math.ceil(leftMs / 1000) * 1000); tick <= Math.min(durationMs, rightMs); tick += 1000) {
    result.push(tick);
  }
  return result;
}
