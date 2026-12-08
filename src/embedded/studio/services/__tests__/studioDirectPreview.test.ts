import { expect, it } from '@jest/globals';
import { directStudioPreviewPlan } from '../studioDirectPreview';
import type { StudioMediaTimeline } from '../studioMediaTimeline';

const project: StudioMediaTimeline = {
  visuals: [{ uri: 'file:///video.mp4', kind: 'video', name: 'Video', durationMs: 180000, range: { startMs: 1000, endMs: 180000 } }],
  sounds: [{ uri: 'file:///voice.m4a', kind: 'voiceover', name: 'Voiceover', durationMs: 4000, range: { startMs: 250, endMs: 4000 }, atMs: 83000 }],
};

it('uses original files, edits and the timeline offset instead of an encoded preview', () => {
  expect(JSON.parse(directStudioPreviewPlan(project, true, 180000)!)).toMatchObject({
    durationMs: 179000,
    visuals: [{ uri: 'file:///video.mp4', startMs: 1000, endMs: 180000 }],
    sounds: [{ uri: 'file:///voice.m4a', atMs: 83000, startMs: 250, endMs: 4000 }],
  });
});

it('keeps rendered preview for unsupported, photo, or invalid projects', () => {
  expect(directStudioPreviewPlan(project, false, 180000)).toBeUndefined();
  expect(directStudioPreviewPlan(project, true, 1000)).toBeUndefined();
  expect(directStudioPreviewPlan({ ...project, visuals: [{ ...project.visuals[0], kind: 'image' }] }, true, 180000)).toBeUndefined();
});

it('sends photos and their trimmed audio to the native clock only on capable builds', () => {
  const photos: StudioMediaTimeline = {
    ...project,
    visuals: [{ ...project.visuals[0], kind: 'image', uri: 'file:///photo.jpg' }],
  };
  expect(directStudioPreviewPlan(photos, true, 180000)).toBeUndefined();
  expect(JSON.parse(directStudioPreviewPlan(photos, true, 180000, true)!)).toMatchObject({
    visuals: [{ kind: 'image', uri: 'file:///photo.jpg' }],
    sounds: [{ atMs: 83000, startMs: 250, endMs: 4000 }],
  });
  expect(directStudioPreviewPlan({ ...photos, sounds: [] }, true, 180000, true)).toBeUndefined();
});
