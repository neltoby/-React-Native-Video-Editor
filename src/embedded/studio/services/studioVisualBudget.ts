import type { StudioVisual } from './studioMediaTimeline';

/** Keep every selected clip in order, distributing the available milliseconds fairly. */
export function fitStudioVisualBudget(clips: readonly StudioVisual[], budgetMs: number) {
  const lengths = clips.map(clip => clip.range.endMs - clip.range.startMs);
  const minimums = lengths.map(length => Math.min(250, length));
  const minimum = minimums.reduce((sum, length) => sum + length, 0);
  if (budgetMs < minimum) return undefined;
  const total = lengths.reduce((sum, length) => sum + length, 0);
  if (total <= budgetMs) return [...clips];
  const flexible = total - minimum;
  const available = budgetMs - minimum;
  let carried = 0;
  let assigned = 0;
  return clips.map((clip, index) => {
    carried += lengths[index] - minimums[index];
    const next = Math.floor(carried * available / flexible);
    const length = minimums[index] + next - assigned;
    assigned = next;
    return { ...clip, range: { ...clip.range, endMs: clip.range.startMs + length } };
  });
}
