import { isLocalClipUri, type TrimRange } from '../../trimSession';
import { visibleStudioCaptions, type StudioCaption } from './studioCaptions';

export type StudioVisual = { uri: string; kind: 'image' | 'video'; name: string; durationMs: number; range: TrimRange; lane?: number };
export type StudioSound = { uri: string; kind: 'sound' | 'voiceover'; name: string; durationMs: number; range: TrimRange; atMs: number };
export const STUDIO_ASPECTS = ['9:16', '4:5', '1:1', '16:9'] as const;
export type StudioAspect = typeof STUDIO_ASPECTS[number];
export const STUDIO_SPEEDS = [0.5, 1, 2] as const;
export type StudioSpeed = typeof STUDIO_SPEEDS[number];
export type StudioMediaTimeline = { visuals: StudioVisual[]; sounds: StudioSound[]; aspect?: StudioAspect; captions?: StudioCaption[]; captionsHidden?: boolean };
export type StudioRenderPlan = {
  version: 1;
  durationMs: number;
  aspect?: StudioAspect;
  captions?: StudioCaption[];
  visuals: { uri: string; kind: StudioVisual['kind']; startMs: number; endMs: number; originalGain: number; speed?: StudioSpeed }[];
  sounds: { uri: string; startMs: number; endMs: number; atMs: number; gain: number }[];
};

export const STUDIO_VISUAL_LIMIT = 32;
export const STUDIO_SOUND_LIMIT = 8;
export const STUDIO_MAX_DURATION_MS = 600_000;

export function studioTimelineDuration(visuals: readonly StudioVisual[]): number {
  return visuals.reduce((sum, clip) => sum + clip.range.endMs - clip.range.startMs, 0);
}

export function locateStudioVisual(visuals: readonly StudioVisual[], positionMs: number) {
  let offset = 0;
  return visuals.find((clip, index) => {
    offset += clip.range.endMs - clip.range.startMs;
    return positionMs < offset || index === visuals.length - 1;
  });
}

export function studioVisualStart(visuals: readonly StudioVisual[], index: number): number {
  return visuals.slice(0, index).reduce((sum, clip) => sum + clip.range.endMs - clip.range.startMs, 0);
}

/** Convert the player's source clock into the fixed playhead's project clock. */
export function studioPlaybackPosition(sourceMs: number, range: TrimRange, offsetMs: number): number {
  return offsetMs + Math.max(0, Math.min(range.endMs - range.startMs, sourceMs - range.startMs));
}

export function moveStudioVisual(visuals: StudioVisual[], index: number, direction: -1 | 1): StudioVisual[] {
  const target = index + direction;
  if (!visuals[index] || !visuals[target]) return visuals;
  const next = [...visuals];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

export function resizeStudioMediaRange(range: TrimRange, edge: 'start' | 'end', deltaMs: number, sourceMs: number, maxLengthMs: number): TrimRange {
  if (!Number.isFinite(deltaMs) || maxLengthMs <= 0 || sourceMs <= 0) return range;
  const minimum = Math.min(250, sourceMs, maxLengthMs);
  const change = Math.round(deltaMs);
  if (edge === 'start') return {
    ...range, startMs: Math.min(range.endMs - minimum, Math.max(0, range.endMs - maxLengthMs, range.startMs + change)),
  };
  return { ...range, endMs: Math.max(range.startMs + minimum, Math.min(sourceMs, range.startMs + maxLengthMs, range.endMs + change)) };
}

export function studioPreviewStart(positionMs: number, durationMs: number) {
  return positionMs >= durationMs ? 0 : Math.max(0, Math.round(positionMs));
}

/** Moving a sound's in-point keeps unchanged samples at their original project time. */
export function resizeStudioSound(sound: StudioSound, edge: 'start' | 'end', deltaMs: number, projectMs: number): StudioSound {
  if (!Number.isFinite(deltaMs) || !Math.round(deltaMs) || sound.atMs >= projectMs) return sound;
  const available = projectMs - sound.atMs;
  if (edge === 'end') {
    const range = resizeStudioMediaRange(sound.range, edge, deltaMs, sound.durationMs, available);
    return range.endMs === sound.range.endMs ? sound : { ...sound, range };
  }

  const { startMs, endMs } = sound.range;
  const visibleEnd = Math.min(endMs, startMs + available);
  const minimum = Math.min(250, visibleEnd - startMs);
  const start = Math.max(0, startMs - sound.atMs, Math.min(visibleEnd - minimum, startMs + Math.round(deltaMs)));
  return start === startMs ? sound : {
    ...sound, range: { startMs: start, endMs }, atMs: sound.atMs + start - startMs,
  };
}

export function buildStudioRenderPlan(project: StudioMediaTimeline, destinationMax?: number): StudioRenderPlan {
  const visualDurationMs = studioTimelineDuration(project.visuals);
  const limit = Math.min(destinationMax ?? STUDIO_MAX_DURATION_MS, STUDIO_MAX_DURATION_MS);
  if (!project.visuals.length || project.visuals.length > STUDIO_VISUAL_LIMIT || project.sounds.length > STUDIO_SOUND_LIMIT || visualDurationMs > limit) {
    throw new Error('Keep the timeline within the destination’s clip and duration limits.');
  }
  const voiceoverEndMs = project.sounds.reduce((furthest, clip) => {
    if (clip.kind !== 'voiceover') return furthest;
    return Math.max(furthest, clip.atMs + Math.max(0, clip.range.endMs - clip.range.startMs));
  }, 0);
  const durationMs = Math.min(limit, Math.max(visualDurationMs, voiceoverEndMs));
  if (project.aspect && !STUDIO_ASPECTS.includes(project.aspect)) throw new Error('Choose a supported video aspect ratio.');
  function assertRange(clip: StudioVisual | StudioSound) {
    const { startMs, endMs } = clip.range;
    if (!isLocalClipUri(clip.uri) || !Number.isSafeInteger(startMs) || !Number.isSafeInteger(endMs) ||
      startMs < 0 || endMs <= startMs || endMs > clip.durationMs) throw new Error('Select a valid range from local media.');
  }
  const visuals = project.visuals.map(clip => {
    assertRange(clip);
    return {
      uri: clip.uri, kind: clip.kind, startMs: clip.kind === 'image' ? 0 : clip.range.startMs,
      endMs: clip.kind === 'image' ? clip.range.endMs - clip.range.startMs : clip.range.endMs,
      originalGain: clip.kind === 'image' ? 0 : 1,
    };
  });
  const sounds = project.sounds.flatMap(clip => {
    assertRange(clip);
    if (!Number.isSafeInteger(clip.atMs) || clip.atMs < 0) throw new Error('Select a valid audio start time.');
    if (clip.atMs >= durationMs) return [];
    return [{
      uri: clip.uri, atMs: clip.atMs, startMs: clip.range.startMs,
      endMs: Math.min(clip.range.endMs, clip.range.startMs + durationMs - clip.atMs),
      // Leave headroom for original clip audio.
      gain: clip.kind === 'voiceover' ? 0.85 : 0.5,
    }];
  });
  const captions = project.captionsHidden ? [] : visibleStudioCaptions(project.captions ?? [], durationMs);
  return {
    version: 1, visuals, sounds, durationMs,
    ...(project.aspect ? { aspect: project.aspect } : {}),
    ...(captions.length ? { captions } : {}),
  };
}
