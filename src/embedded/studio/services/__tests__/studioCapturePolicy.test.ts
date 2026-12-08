import { expect, it } from '@jest/globals';
import { canStartStudioRecording, getStudioCameraStatus, getStudioStitchBudget } from '../studioCapturePolicy';

it('distinguishes permission, startup, unavailable and ready cameras', () => {
  expect(getStudioCameraStatus(false, false, false)).toBe('permission');
  expect(getStudioCameraStatus(true, false, false)).toBe('starting');
  expect(getStudioCameraStatus(true, false, true)).toBe('unavailable');
  expect(getStudioCameraStatus(true, true, false)).toBe('ready');
  expect(canStartStudioRecording('starting', false, false)).toBe(false);
  expect(canStartStudioRecording('ready', true, false)).toBe(false);
  expect(canStartStudioRecording('ready', false, true)).toBe(false);
  expect(canStartStudioRecording('ready', false, false)).toBe(true);
});

it('budgets the Stitch intro inside destination limits supported by the native composer', () => {
  expect(getStudioStitchBudget(7.9)).toBeNull();
  expect(getStudioStitchBudget(45)).toEqual({ sourceMaxSeconds: 3, creatorMaxSeconds: 42 });
  expect(getStudioStitchBudget(180)).toEqual({ sourceMaxSeconds: 3, creatorMaxSeconds: 120 });
});
