export type StudioCaption = { startMs: number; endMs: number; text: string };
export type StudioCaptionWord = StudioCaption;
export const STUDIO_CAPTION_LIMIT = 100;
export const STUDIO_CAPTION_TEXT_LIMIT = 160;

export function buildStudioCaption(cues: readonly StudioCaption[], input: StudioCaption, durationMs: number): StudioCaption {
  const text = input.text.replace(/\s+/g, ' ').trim();
  const startMs = Math.round(input.startMs);
  const endMs = Math.round(input.endMs);
  if (!text || text.length > STUDIO_CAPTION_TEXT_LIMIT) throw new Error('Enter a caption of 1–160 characters.');
  if (!Number.isSafeInteger(startMs) || !Number.isSafeInteger(endMs) || startMs < 0 || endMs <= startMs || endMs > durationMs) {
    throw new Error('Choose a caption range inside the video.');
  }
  if (cues.some(cue => cue.startMs < endMs && startMs < cue.endMs)) throw new Error('Captions cannot overlap.');
  if (cues.length >= STUDIO_CAPTION_LIMIT) throw new Error('Remove a caption before adding another.');
  return { text, startMs, endMs };
}

export function visibleStudioCaptions(cues: readonly StudioCaption[], durationMs: number) {
  return cues.flatMap(cue => cue.startMs >= durationMs ? [] : [{ ...cue, endMs: Math.min(cue.endMs, durationMs) }]);
}

export function studioCaptionAt(cues: readonly StudioCaption[], time: number) {
  return cues.find(cue => cue.startMs <= time && cue.endMs > time);
}

/** Merge timed recognizer words into short, non-overlapping reading cues. */
export function groupStudioCaptionWords(words: readonly StudioCaptionWord[], durationMs: number): StudioCaption[] {
  const cues: StudioCaption[] = [];
  let current: StudioCaption | undefined;
  for (const word of words) {
    const text = word.text.replace(/\s+/g, ' ').trim();
    const startMs = Math.max(0, Math.round(word.startMs));
    const endMs = Math.min(durationMs, Math.round(word.endMs));
    if (!text || text.length > STUDIO_CAPTION_TEXT_LIMIT || !Number.isSafeInteger(startMs) ||
      !Number.isSafeInteger(endMs) || endMs <= startMs) continue;
    if (current && (startMs - current.endMs > 650 || endMs - current.startMs > 4000 || current.text.length + text.length > 70)) {
      cues.push(current);
      current = undefined;
      if (cues.length >= STUDIO_CAPTION_LIMIT) break;
    }
    const previousEnd = cues.at(-1)?.endMs ?? 0;
    if (!current && endMs > previousEnd) current = { text, startMs: Math.max(startMs, previousEnd), endMs };
    else if (current) current = { ...current, endMs: Math.max(current.endMs, endMs), text: `${current.text} ${text}` };
  }
  if (current) cues.push(current);
  return cues;
}
