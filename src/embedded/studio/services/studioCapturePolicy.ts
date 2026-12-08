export const CAMERA_READY_TIMEOUT_MS = 5000;

export type StudioCameraStatus = 'permission' | 'starting' | 'ready' | 'unavailable';

export function getStudioCameraStatus(
  granted: boolean | undefined,
  ready: boolean,
  failed: boolean,
): StudioCameraStatus {
  if (!granted) return 'permission';
  if (failed) return 'unavailable';
  return ready ? 'ready' : 'starting';
}

export function canStartStudioRecording(camera: StudioCameraStatus, busy: boolean, hasTake: boolean) {
  return camera === 'ready' && !busy && !hasTake;
}

export function getStudioStitchBudget(limitSeconds: number) {
  // The existing native composer accepts a 3s source cap and a creator cap
  // between 5s and 120s. Keep the total inside the destination limit.
  return limitSeconds < 8 ? null : {
    sourceMaxSeconds: 3,
    creatorMaxSeconds: Math.min(120, Math.floor(limitSeconds - 3)),
  };
}
