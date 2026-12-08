import type { EditorLocalMedia } from './timelineMediaImport';
import type { StudioVisual } from './studioMediaTimeline';

/** Read video metadata only; photos get an editable two-second hold. */
export async function prepareStudioVisuals(
  assets: readonly EditorLocalMedia[], maxMs: number, inspectVideo: (uri: string) => Promise<number>, lane = 0,
): Promise<StudioVisual[]> {
  const clips: StudioVisual[] = [];
  for (const { uri, kind, name } of assets) {
    if (kind === 'audio') throw new Error('Choose a photo or video.');
    const durationMs = kind === 'image' ? maxMs : await inspectVideo(uri);
    if (!Number.isSafeInteger(durationMs) || durationMs < 1) throw new Error('Could not read the clip duration.');
    clips.push({
      uri, kind, name, durationMs, lane,
      range: { startMs: 0, endMs: Math.min(maxMs, kind === 'image' ? 2000 : durationMs) },
    });
  }
  return clips;
}
