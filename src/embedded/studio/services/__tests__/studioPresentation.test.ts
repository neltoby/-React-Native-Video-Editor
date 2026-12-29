import { describe, expect, it } from '@jest/globals';
import { formatStudioTime, getStudioCaptureTools, getStudioRecordingLimit, resolveStudioTheme } from '../studioPresentation';
import { scrubStudioPosition, studioTimelineTicks } from '../studioTimeline';
import { resizeStudioTrim } from '../../hooks/useStudioTrim';

describe('composable studio', () => {
  it('isolates stage overrides and never changes another instance', () => {
    const layout = { theme: { accent: '#333333' }, captureTheme: { record: '#FF0000' }, editorTheme: { accent: '#555555' } };
    expect(resolveStudioTheme(layout, 'capture')).toMatchObject({ accent: '#333333', record: '#FF0000' });
    const defaults = resolveStudioTheme(undefined, 'capture');
    expect(resolveStudioTheme(layout, 'editor')).toMatchObject({ accent: '#555555', record: defaults.record });
    expect(resolveStudioTheme(undefined, 'capture')).toEqual(defaults);
  });
  it('enables all built-ins by default while retaining explicit overrides without duplicates', () => {
    expect(getStudioCaptureTools()).toEqual(['flip', 'torch', 'timer', 'speed', 'microphone', 'grid', 'remix']);
    expect(getStudioCaptureTools({ captureTools: [] })).toEqual([]);
    expect(getStudioCaptureTools({ captureTools: ['grid', 'flip', 'grid'] })).toEqual(['grid', 'flip']);
    expect([null, 0, -1, Infinity, 240].map(seconds => getStudioRecordingLimit(seconds))).toEqual([180, 180, 180, 180, 180]);
    expect(getStudioRecordingLimit(undefined, 'long')).toBe(600);
    expect(getStudioRecordingLimit(60, 'long')).toBe(60);
    expect(getStudioRecordingLimit(25, 'short')).toBe(25);
    expect(formatStudioTime(600_000)).toBe('10:00.0');
  });
  it('scrubs right-to-left without leaving the trim and only lays out nearby ruler ticks', () => {
    expect(scrubStudioPosition(1000, -52, 0, 5000)).toBe(2000);
    expect(scrubStudioPosition(1000, 1000, 250, 5000)).toBe(250);
    expect(scrubStudioPosition(1000, -1000, 250, 5000)).toBe(5000);
    expect(studioTimelineTicks(2000, 6000, 104)).toEqual([2000, 3000]);
  });
  it('clamps timeline drags to the recorded source and the calling screen’s duration limit', () => {
    expect(resizeStudioTrim(5000, { startMs: 1500, endMs: 3000 }, 'start', -2000, 2000))
      .toEqual({ startMs: 1000, endMs: 3000 });
    expect(resizeStudioTrim(5000, { startMs: 1000, endMs: 2000 }, 'end', 800, 1500))
      .toEqual({ startMs: 1000, endMs: 2500 });
    expect(resizeStudioTrim(5000, { startMs: 0, endMs: 4000 }, 'end', 5000))
      .toEqual({ startMs: 0, endMs: 5000 });
  });
});
