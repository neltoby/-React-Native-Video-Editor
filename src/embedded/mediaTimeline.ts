import { compileClipTimeline, type EditProject } from './editProject';
import { isLocalClipUri, type TrimRange } from './trimSession';

export type SoundOrigin = 'device-audio' | 'video-audio' | 'voiceover';
export type VisualAsset = { id: string; kind: 'video' | 'image'; uri: string; durationMs?: number; hasAudio?: boolean };
export type SoundAsset = { id: string; kind: 'audio' | 'video'; uri: string; durationMs: number; hasAudio: boolean };
export type SoundClip = { assetId: string; origin: SoundOrigin; source: TrimRange; atMs: number; gain: number };
export type RenderVisual = { uri: string; kind: 'video' | 'image'; startMs: number; endMs: number; originalGain: number };
export type RenderSound = { uri: string; startMs: number; endMs: number; atMs: number; gain: number };
export type MediaRenderPlan = { version: 1; durationMs: number; visuals: RenderVisual[]; sounds: RenderSound[] };

export const MEDIA_TIMELINE_LIMITS = { visualClips: 32, soundClips: 8, durationMs: 300_000 } as const;

const validTime = (time: number) => Number.isSafeInteger(time) && time >= 0;
const validGain = (gain: number) => Number.isFinite(gain) && gain >= 0 && gain <= 1;

function byId<T extends { id: string; uri: string }>(assets: readonly T[]) {
  const lookup = new Map<string, T>();
  for (const asset of assets) {
    if (lookup.has(asset.id) || !isLocalClipUri(asset.uri)) throw new Error('Resolve each asset to one local media file.');
    lookup.set(asset.id, asset);
  }
  return lookup;
}

/** One plan for preview and export. Image ranges are hold durations, not seeks. */
export function buildMediaRenderPlan(input: {
  project: EditProject;
  visualAssets: readonly VisualAsset[];
  soundAssets?: readonly SoundAsset[];
  soundClips?: readonly SoundClip[];
  originalGain?: number;
  maxDurationMs?: number;
}): MediaRenderPlan {
  const { clips, durationMs } = compileClipTimeline(input.project);
  const originalGain = input.originalGain ?? 1;
  const maximum = input.maxDurationMs ?? MEDIA_TIMELINE_LIMITS.durationMs;
  if (!validGain(originalGain)) throw new Error('Original volume must be between mute and full volume.');
  if (!validTime(maximum) || clips.length > MEDIA_TIMELINE_LIMITS.visualClips ||
      durationMs > Math.min(maximum, MEDIA_TIMELINE_LIMITS.durationMs)) throw new Error('The edited video exceeds the allowed duration.');

  const visualAssets = byId(input.visualAssets);
  const visuals = clips.map((clip): RenderVisual => {
    const asset = visualAssets.get(clip.assetId);
    if (!asset) throw new Error('One of the original clips is no longer available.');
    const { startMs, endMs } = clip.trim;
    if (asset.kind === 'image') return { uri: asset.uri, kind: 'image', startMs: 0, endMs: endMs - startMs, originalGain: 0 };
    if (!validTime(asset.durationMs ?? NaN) || endMs > (asset.durationMs ?? 0)) throw new Error('A clip extends past the end of its source video.');
    return { uri: asset.uri, kind: 'video', startMs, endMs, originalGain: asset.hasAudio === false ? 0 : originalGain };
  });

  const soundClips = input.soundClips ?? [];
  if (soundClips.length > MEDIA_TIMELINE_LIMITS.soundClips) throw new Error('Too many audio clips in this project.');
  const soundAssets = byId(input.soundAssets ?? []);
  const sounds = soundClips.map((clip): RenderSound => {
    const asset = soundAssets.get(clip.assetId);
    const { startMs, endMs } = clip.source;
    if (!asset?.hasAudio || (clip.origin === 'video-audio' ? asset.kind !== 'video' : asset.kind !== 'audio')) {
      throw new Error('This source does not contain the requested audio.');
    }
    if (![startMs, endMs, clip.atMs, asset.durationMs].every(validTime) || startMs >= endMs || endMs > asset.durationMs ||
        clip.atMs >= durationMs || !validGain(clip.gain)) throw new Error('Select a valid audio range and volume.');
    return { uri: asset.uri, startMs, endMs: Math.min(endMs, startMs + durationMs - clip.atMs), atMs: clip.atMs, gain: clip.gain };
  }).filter(clip => clip.gain > 0);

  return { version: 1, durationMs, visuals, sounds };
}
