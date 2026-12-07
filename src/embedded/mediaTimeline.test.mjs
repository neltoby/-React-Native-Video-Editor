import assert from 'node:assert/strict';
import { test } from 'node:test';
const { applyTimelineEdit, buildMediaRenderPlan, createTrimProject } = await import(process.env.EDITOR_TEST_ENTRY);

const first = createTrimProject({ id: 'story', assetId: 'photo', sourceDurationMs: 2000, updatedAtMs: 1 });
const project = applyTimelineEdit(first, { kind: 'append', assetId: 'video', sourceDurationMs: 3000 }, 2);
const visualAssets = [
  { id: 'photo', kind: 'image', uri: 'file:///portrait.jpg' },
  { id: 'video', kind: 'video', uri: 'file:///clip.mp4', durationMs: 3000 },
];

test('compiles image then video and mixes device, video-source and voiceover tracks without extending the video', () => {
  const plan = buildMediaRenderPlan({
    project, visualAssets, originalGain: 0.25,
    soundAssets: [
      { id: 'song', uri: 'file:///music.m4a', kind: 'audio', hasAudio: true, durationMs: 10000 },
      { id: 'sample', uri: 'file:///sample.mp4', kind: 'video', hasAudio: true, durationMs: 2000 },
      { id: 'voice', uri: 'file:///voice.m4a', kind: 'audio', hasAudio: true, durationMs: 3000 },
    ],
    soundClips: [
      { assetId: 'song', origin: 'device-audio', source: { startMs: 1000, endMs: 8000 }, atMs: 500, gain: 0.35 },
      { assetId: 'sample', origin: 'video-audio', source: { startMs: 200, endMs: 900 }, atMs: 2200, gain: 0.1 },
      { assetId: 'voice', origin: 'voiceover', source: { startMs: 0, endMs: 1200 }, atMs: 3000, gain: 1 },
    ],
  });
  assert.equal(plan.durationMs, 5000);
  assert.deepEqual(plan.visuals.map(item => [item.kind, item.endMs, item.originalGain]), [['image', 2000, 0], ['video', 3000, 0.25]]);
  assert.deepEqual(plan.sounds.map(item => [item.atMs, item.startMs, item.endMs]), [[500, 1000, 5500], [2200, 200, 900], [3000, 0, 1200]]);
});

test('rejects expired files, silent video audio, and over-limit projects before rendering', () => {
  assert.throws(() => buildMediaRenderPlan({ project, visualAssets: visualAssets.slice(0, 1) }), /no longer/);
  assert.throws(() => buildMediaRenderPlan({ project, visualAssets, maxDurationMs: 4500 }), /allowed duration/);
  assert.throws(() => buildMediaRenderPlan({ project, visualAssets, soundAssets: [
    { id: 'silent', kind: 'video', uri: 'file:///silent.mp4', hasAudio: false, durationMs: 3000 },
  ], soundClips: [{ assetId: 'silent', origin: 'video-audio', source: { startMs: 0, endMs: 500 }, atMs: 0, gain: 1 }] }), /requested audio/);
});
