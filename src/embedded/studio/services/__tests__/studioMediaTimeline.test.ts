import { expect, it } from '@jest/globals';
import { buildStudioRenderPlan, moveStudioVisual, resizeStudioMediaRange, resizeStudioSound, studioPlaybackPosition, studioPreviewStart, studioVisualStart, type StudioMediaTimeline } from '../studioMediaTimeline';

const timeline: StudioMediaTimeline = {
  aspect: '1:1',
  visuals: [
    { uri: 'file:///clip.mp4', kind: 'video', name: 'Clip', durationMs: 6000, range: { startMs: 500, endMs: 3000 } },
    { uri: 'file:///photo.png', kind: 'image', name: 'Photo', durationMs: 4000, range: { startMs: 250, endMs: 1750 } },
  ],
  sounds: [
    { uri: 'file:///sound.mp4', kind: 'sound', name: 'Sound from video', durationMs: 5000, atMs: 3000, range: { startMs: 500, endMs: 2500 } },
    { uri: 'file:///voice.m4a', kind: 'voiceover', name: 'Voiceover', durationMs: 2000, atMs: 1100, range: { startMs: 100, endMs: 1500 } },
  ],
};

it('maps trimmed-source playback into the project without jumping outside the clip', () => {
  const range = { startMs: 1500, endMs: 4500 };
  expect(studioPlaybackPosition(1000, range, 2500)).toBe(2500);
  expect(studioPlaybackPosition(2500, range, 2500)).toBe(3500);
  expect(studioPlaybackPosition(5000, range, 2500)).toBe(5500);
  expect(studioPlaybackPosition(3600, { startMs: 0, endMs: 4000 }, 0)).toBe(3600);
});

it('moves a visual earlier or later without changing its trim or the source array', () => {
  expect(moveStudioVisual(timeline.visuals, 1, -1)).toEqual([timeline.visuals[1], timeline.visuals[0]]);
  expect(moveStudioVisual(timeline.visuals, 0, 1)).toEqual([timeline.visuals[1], timeline.visuals[0]]);
  expect(moveStudioVisual(timeline.visuals, 0, -1)).toBe(timeline.visuals);
});

it('starts the continuous preview at the playhead and replays from zero at the end', () => {
  expect(studioPreviewStart(2800.4, 5000)).toBe(2800);
  expect(studioPreviewStart(5000, 5000)).toBe(0);
});

it('shortens and restores video and audio, and extends a still within the project budget', () => {
  const full = { startMs: 0, endMs: 2000 };
  const cropped = resizeStudioMediaRange(full, 'end', -500, 2000, 3000);
  expect(cropped.endMs).toBe(1500);
  expect(resizeStudioMediaRange(cropped, 'end', 3000, 2000, 3000)).toEqual(full);
  expect(resizeStudioMediaRange(full, 'end', 2500, 8000, 3300).endMs).toBe(3300);
  expect(resizeStudioMediaRange(full, 'start', 500, 4000, 2000).startMs).toBe(500);
});

it('keeps audio samples aligned when the leading handle moves and restores the trimmed section', () => {
  const sound = timeline.sounds[1];
  const cropped = resizeStudioSound(sound, 'start', 600, 4000);
  expect(cropped.atMs).toBe(1700);
  expect(cropped.range).toEqual({ startMs: 700, endMs: 1500 });
  expect(resizeStudioSound(cropped, 'start', -600, 4000)).toEqual(sound);
});

it('builds one exact native plan for picture, audio and aspect ratio', () => {
  expect(studioVisualStart(timeline.visuals, 1)).toBe(2500);
  expect(buildStudioRenderPlan(timeline, 5000)).toEqual({
    version: 1, aspect: '1:1', durationMs: 4000,
    visuals: [
      { uri: 'file:///clip.mp4', kind: 'video', startMs: 500, endMs: 3000, originalGain: 1 },
      { uri: 'file:///photo.png', kind: 'image', startMs: 0, endMs: 1500, originalGain: 0 },
    ],
    sounds: [
      { uri: 'file:///sound.mp4', startMs: 500, endMs: 1500, atMs: 3000, gain: 0.5 },
      { uri: 'file:///voice.m4a', startMs: 100, endMs: 1500, atMs: 1100, gain: 0.85 },
    ],
  });
});

it('allows resizing either edge within the source and the destination duration', () => {
  expect(resizeStudioMediaRange({ startMs: 500, endMs: 3000 }, 'start', -1000, 6000, 2700))
    .toEqual({ startMs: 300, endMs: 3000 });
  expect(resizeStudioMediaRange({ startMs: 500, endMs: 3000 }, 'end', 4000, 6000, 3000))
    .toEqual({ startMs: 500, endMs: 3500 });
  expect(resizeStudioMediaRange({ startMs: 0, endMs: 100 }, 'end', -1000, 100, 100))
    .toEqual({ startMs: 0, endMs: 100 });
  expect(() => buildStudioRenderPlan(timeline, 3000)).toThrow('duration');
  const remote = { ...timeline, visuals: timeline.visuals.map(clip => ({ ...clip, uri: 'https://test.invalid/clip' })) };
  expect(() => buildStudioRenderPlan(remote)).toThrow('local media');
});

it('extends the render and live preview duration when a voiceover is longer than the video track', () => {
  const extended: StudioMediaTimeline = {
    visuals: [{ uri: 'file:///short.mp4', kind: 'video', name: 'Short', durationMs: 3000, range: { startMs: 0, endMs: 3000 } }],
    sounds: [{ uri: 'file:///voice.m4a', kind: 'voiceover', name: 'Voiceover', durationMs: 5200, atMs: 0, range: { startMs: 0, endMs: 5200 } }],
  };
  expect(buildStudioRenderPlan(extended, 10_000)).toMatchObject({
    durationMs: 5200,
    visuals: [{ uri: 'file:///short.mp4', startMs: 0, endMs: 3000 }],
    sounds: [{ uri: 'file:///voice.m4a', atMs: 0, startMs: 0, endMs: 5200 }],
  });
});
