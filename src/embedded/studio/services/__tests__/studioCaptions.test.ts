import { expect, it } from '@jest/globals';
import { buildStudioCaption, groupStudioCaptionWords, studioCaptionAt, visibleStudioCaptions } from '../studioCaptions';
import { buildStudioRenderPlan, type StudioMediaTimeline } from '../studioMediaTimeline';

const cue = { startMs: 250, endMs: 1000, text: ' Hello   PlaceVybes ' };

it('validates editable timed captions and rejects overlapping or out-of-video ranges', () => {
  const valid = buildStudioCaption([], cue, 2000);
  expect(valid.text).toBe('Hello PlaceVybes');
  expect(studioCaptionAt([valid], 250)).toBe(valid);
  expect(studioCaptionAt([valid], 1000)).toBeUndefined();
  expect(visibleStudioCaptions([valid], 800)).toEqual([{ ...valid, endMs: 800 }]);
  expect(() => buildStudioCaption([valid], cue, 2000)).toThrow('overlap');
  expect(() => buildStudioCaption([], cue, 900)).toThrow('inside the video');
});

it('forms readable timed cues from speech and skips invalid or out-of-range words', () => {
  expect(groupStudioCaptionWords([
    { startMs: 100, endMs: 400, text: 'Hello' },
    { startMs: 450, endMs: 760, text: 'there.' },
    { startMs: 1600, endMs: 2200, text: 'Welcome.' },
    { startMs: 2400, endMs: 2600, text: 'Outside' },
  ], 2000)).toEqual([
    { startMs: 100, endMs: 760, text: 'Hello there.' },
    { startMs: 1600, endMs: 2000, text: 'Welcome.' },
  ]);
});

it('submits visible cues to the native renderer and omits hidden cues without deleting them', () => {
  const project: StudioMediaTimeline = {
    visuals: [{ kind: 'video', name: 'Video', uri: 'file:///video.mp4', durationMs: 2000, range: { startMs: 0, endMs: 2000 } }],
    sounds: [], captions: [buildStudioCaption([], cue, 2000)],
  };
  expect(buildStudioRenderPlan(project).captions).toEqual(project.captions);
  expect(buildStudioRenderPlan({ ...project, captionsHidden: true }).captions).toBeUndefined();
  expect(project.captions).toHaveLength(1);
});
