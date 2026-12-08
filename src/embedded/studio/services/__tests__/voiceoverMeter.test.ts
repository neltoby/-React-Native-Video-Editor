import { expect, it } from '@jest/globals';
import { appendVoiceoverMeterSample, voiceoverMeterLevel, VOICEOVER_WAVEFORM_BARS } from '../voiceoverMeter';

it('leaves silence flat and maps louder inflections to taller bars', () => {
  expect([undefined, NaN, -160, -60].map(voiceoverMeterLevel)).toEqual([0, 0, 0, 0]);
  expect(voiceoverMeterLevel(-12)).toBeGreaterThan(voiceoverMeterLevel(-36));
  expect(voiceoverMeterLevel(4)).toBe(1);
});

it('keeps a bounded rolling waveform without modifying the previous frame', () => {
  const frame = Array.from({ length: VOICEOVER_WAVEFORM_BARS }, (_, i) => i / 100);
  const next = appendVoiceoverMeterSample(frame, 0.8);
  expect(next).toEqual([...frame.slice(1), 0.8]);
  expect(frame[0]).toBe(0);
});
