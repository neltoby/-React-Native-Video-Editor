export const VOICEOVER_METER_INTERVAL_MS = 65;
export const VOICEOVER_WAVEFORM_BARS = 30;

/** Map useful microphone dBFS levels to a visible envelope without inventing sound. */
export function voiceoverMeterLevel(metering?: number) {
  if (metering == null || !Number.isFinite(metering)) return 0;
  return (Math.max(0, Math.min(1, (metering + 60) / 60))) ** 1.5;
}

export function appendVoiceoverMeterSample(samples: readonly number[], level: number) {
  return [...samples.slice(-(VOICEOVER_WAVEFORM_BARS - 1)), level];
}
