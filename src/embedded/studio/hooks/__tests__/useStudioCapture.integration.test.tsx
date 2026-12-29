import { expect, it, jest } from '@jest/globals';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import type { ForkCaptureSession } from '../../services/forkEditorSession';
import { CAMERA_READY_TIMEOUT_MS } from '../../services/studioCapturePolicy';
import { useStudioCapture } from '../useStudioCapture';

const mockRequestMic = jest.fn<() => Promise<{ granted: boolean }>>();
const mockRecord = jest.fn<() => Promise<{ uri: string }>>();
const mockStop = jest.fn();

jest.mock('expo-camera', () => ({
  useCameraPermissions: () => [{ granted: true }, jest.fn()],
  useMicrophonePermissions: () => [null, mockRequestMic],
}));
jest.mock('react-native', () => ({ AppState: { addEventListener: () => ({ remove: jest.fn() }) } }));
jest.mock('../../services/audioMode', () => ({ withRecordingAudioMode: (task: () => Promise<unknown>) => task() }));

async function mountCapture(overrides: Partial<ForkCaptureSession> = {}) {
  let hook!: ReturnType<typeof useStudioCapture>;
  let root!: ReactTestRenderer;
  const session: ForkCaptureSession = {
    stage: 'capture', maxDurationMs: 60_000,
    exportClip: jest.fn<ForkCaptureSession['exportClip']>(),
    finish: jest.fn(), cancel: jest.fn(), isExporting: () => false, restartCapture: jest.fn(),
    openSource: jest.fn<ForkCaptureSession['openSource']>(),
    ...overrides,
  };
  function Harness() { hook = useStudioCapture(session);return null; }
  const previous = Reflect.get(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
  Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);
  await act(async () => { root = TestRenderer.create(<Harness />); });
  return {
    get hook() { return hook; }, session,
    async close() { await act(async () => root.unmount());Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', previous); },
  };
}

it('moves a non-responsive camera out of startup and allows retry without requesting the mic', async () => {
  jest.useFakeTimers();
  mockRequestMic.mockClear();
  const control = await mountCapture();
  try {
    expect(control.hook.cameraStatus).toBe('starting');
    await act(async () => { jest.advanceTimersByTime(CAMERA_READY_TIMEOUT_MS); });
    expect(control.hook.cameraStatus).toBe('unavailable');
    await act(async () => { await control.hook.record(); });
    expect(mockRequestMic).not.toHaveBeenCalled();
    await act(async () => control.hook.retryCamera());
    expect(control.hook.cameraStatus).toBe('starting');
    await act(async () => control.hook.onCameraReady());
    expect(control.hook.cameraStatus).toBe('ready');
  } finally { await control.close();jest.useRealTimers(); }
});

it('records a real camera result after readiness and permission, then hands it to the editor', async () => {
  const control = await mountCapture();
  mockRequestMic.mockResolvedValueOnce({ granted: true });
  mockRecord.mockResolvedValueOnce({ uri: 'file:///take.mov' });
  try {
    Object.assign(control.hook.camera, { current: { recordAsync: mockRecord, stopRecording: mockStop } });
    await act(async () => { control.hook.onCameraReady();control.hook.setMode('long'); });
    await act(async () => { await control.hook.record(); });
    expect(mockRecord).toHaveBeenCalledWith({ maxDuration: 60 });
    expect(control.hook.take).toBe('file:///take.mov');
    await act(async () => { await control.hook.openTake(); });
    expect(control.session.openSource).toHaveBeenCalledWith('file:///take.mov');
  } finally { await control.close(); }
});

it('opens the encoded Stitch instead of the unmodified source or reply', async () => {
  const pickSource = jest.fn<() => Promise<string>>()
    .mockResolvedValueOnce('file:///intro.mp4').mockResolvedValueOnce('file:///reply.mp4');
  const composeStitch = jest.fn<NonNullable<ForkCaptureSession['composeStitch']>>().mockResolvedValue('file:///combined.mp4');
  const openGallery = jest.fn<() => Promise<void>>().mockResolvedValue(undefined);
  const control = await mountCapture({ pickSource, composeStitch, openGallery });
  try {
    await act(async () => { await control.hook.selectStitchSource(); });
    await act(async () => { await control.hook.openTake(true); });
    expect(composeStitch).toHaveBeenCalledWith('file:///intro.mp4', 'file:///reply.mp4', { sourceMaxSeconds: 3, creatorMaxSeconds: 57 });
    expect(control.session.openSource).toHaveBeenCalledWith('file:///combined.mp4');
    expect(openGallery).not.toHaveBeenCalled();
  } finally { await control.close(); }
});

it('opens the mixed gallery from normal capture without requiring a video', async () => {
  const openGallery = jest.fn<() => Promise<void>>().mockResolvedValue(undefined);
  const pickSource = jest.fn<() => Promise<string | undefined>>();
  const control = await mountCapture({ openGallery, pickSource });
  try {
    await act(async () => { await control.hook.openTake(true); });
    expect(openGallery).toHaveBeenCalledTimes(1);
    expect(pickSource).not.toHaveBeenCalled();
    expect(control.hook.busy).toBe(false);
  } finally { await control.close(); }
});

it('switches between back and front camera in-place without remounting CameraView when ready', async () => {
  const control = await mountCapture({ maxDurationMs: 600_000 });
  try {
    expect(control.hook.shortLimit).toBe(180);
    expect(control.hook.longLimit).toBe(600);
    await act(async () => { control.hook.onCameraReady(); });
    expect(control.hook.cameraStatus).toBe('ready');
    const attemptBeforeFlip = control.hook.cameraAttempt;
    await act(async () => { control.hook.setZoom(0.25); });
    expect(control.hook.zoom).toBe(0.25);
    await act(async () => { control.hook.flip(); });
    expect(control.hook.facing).toBe('front');
    expect(control.hook.zoom).toBe(0);
    expect(control.hook.cameraAttempt).toBe(attemptBeforeFlip);
    expect(control.hook.cameraStatus).toBe('ready');
    await act(async () => { control.hook.flip(); });
    expect(control.hook.facing).toBe('back');
    expect(control.hook.cameraAttempt).toBe(attemptBeforeFlip);
  } finally { await control.close(); }
});

it('hands off the actual speed-adjusted file and caps recording to the output duration budget', async () => {
  const applyCaptureSpeed = jest.fn<NonNullable<ForkCaptureSession['applyCaptureSpeed']>>().mockResolvedValue('file:///slow.mp4');
  const control = await mountCapture({ applyCaptureSpeed });
  mockRequestMic.mockResolvedValueOnce({ granted: true });
  mockRecord.mockResolvedValueOnce({ uri: 'file:///take.mov' });
  try {
    Object.assign(control.hook.camera, { current: { recordAsync: mockRecord, stopRecording: mockStop } });
    await act(async () => { control.hook.onCameraReady();control.hook.setSpeed(0.5); });
    await act(async () => { await control.hook.record(); });
    expect(mockRecord).toHaveBeenLastCalledWith({ maxDuration: 30 });
    await act(async () => { await control.hook.openTake(); });
    expect(applyCaptureSpeed).toHaveBeenCalledWith('file:///take.mov', 0.5, 60_000);
    expect(control.session.openSource).toHaveBeenCalledWith('file:///slow.mp4');
  } finally { await control.close(); }
});

it('keeps the selected source after a composition error and never opens an unedited reply', async () => {
  const pickSource = jest.fn<() => Promise<string>>()
    .mockResolvedValueOnce('file:///intro.mp4').mockResolvedValueOnce('file:///reply.mp4');
  const composeStitch = jest.fn<NonNullable<ForkCaptureSession['composeStitch']>>()
    .mockRejectedValueOnce(new Error('Could not combine the selected videos.'));
  const control = await mountCapture({ pickSource, composeStitch });
  try {
    await act(async () => { await control.hook.selectStitchSource(); });
    await act(async () => { await control.hook.openTake(true); });
    expect(control.session.openSource).not.toHaveBeenCalled();
    expect(control.hook.stitchSource).toBe('file:///intro.mp4');
    expect(control.hook.error).toBe('Could not combine the selected videos.');
    expect(control.hook.busy).toBe(false);
  } finally { await control.close(); }
});

it('switches between back and front camera in-place without remounting CameraView when ready', async () => {
  const control = await mountCapture({ maxDurationMs: 600_000 });
  try {
    expect(control.hook.shortLimit).toBe(180);
    expect(control.hook.longLimit).toBe(600);
    await act(async () => { control.hook.onCameraReady(); });
    expect(control.hook.cameraStatus).toBe('ready');
    const attemptBeforeFlip = control.hook.cameraAttempt;
    await act(async () => { control.hook.setZoom(0.25); });
    expect(control.hook.zoom).toBe(0.25);
    await act(async () => { control.hook.flip(); });
    expect(control.hook.facing).toBe('front');
    expect(control.hook.zoom).toBe(0);
    expect(control.hook.cameraAttempt).toBe(attemptBeforeFlip);
    expect(control.hook.cameraStatus).toBe('ready');
    await act(async () => { control.hook.flip(); });
    expect(control.hook.facing).toBe('back');
    expect(control.hook.cameraAttempt).toBe(attemptBeforeFlip);
  } finally { await control.close(); }
});
