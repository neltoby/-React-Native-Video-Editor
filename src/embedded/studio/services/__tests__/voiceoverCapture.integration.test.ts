import { beforeEach, expect, it, jest } from '@jest/globals';
import { createVoiceoverCapture } from '../voiceoverCapture';
import { inspectStudioAudio } from '../studioAudioInspection';

const mockGetPermission = jest.fn<() => Promise<{ granted: boolean }>>();
const mockPermission = jest.fn<() => Promise<{ granted: boolean }>>();
type MeterStatus = { isRecording: boolean; metering?: number };
const mockOpenRecording = jest.fn<(options: unknown, listener: ((status: MeterStatus) => void) | null, interval: number | null) => Promise<unknown>>();
const mockSetStatusListener = jest.fn();
const mockStop = jest.fn<() => Promise<{ durationMillis: number }>>();
const mockFileInfo = jest.fn<() => Promise<unknown>>();
const mockDelete = jest.fn<() => Promise<void>>();
const mockRecordMode = jest.fn<() => Promise<void>>();
const mockPlaybackMode = jest.fn<() => Promise<void>>();
jest.mock('expo-av', () => ({ Audio: {
  getPermissionsAsync: () => mockGetPermission(),
  requestPermissionsAsync: () => mockPermission(),
  Recording: { createAsync: (...args: Parameters<typeof mockOpenRecording>) => mockOpenRecording(...args) }, RecordingOptionsPresets: { HIGH_QUALITY: {} },
} }));
jest.mock('expo-file-system/legacy', () => ({
  getInfoAsync: (...args: []) => mockFileInfo(...args), deleteAsync: (...args: []) => mockDelete(...args),
}));
jest.mock('../audioMode', () => ({
  acquireRecordingAudioMode: async () => { await mockRecordMode(); return mockPlaybackMode; },
}));
jest.mock('expo-document-picker', () => ({}));
jest.mock('expo-image-picker', () => ({}));
jest.mock('../studioAudioInspection', () => ({ inspectStudioAudio: jest.fn() }));

beforeEach(() => {
  jest.resetAllMocks();
  mockGetPermission.mockResolvedValue({ granted: false });
  mockPermission.mockResolvedValue({ granted: true });
  mockRecordMode.mockResolvedValue(undefined);
  mockPlaybackMode.mockResolvedValue(undefined);
  mockOpenRecording.mockResolvedValue({ recording: {
    stopAndUnloadAsync: mockStop, getURI: () => 'file:///voice.m4a', setOnRecordingStatusUpdate: mockSetStatusListener,
  } });
  mockStop.mockResolvedValue({ durationMillis: 865 });
  jest.mocked(inspectStudioAudio).mockResolvedValue(865);
  mockFileInfo.mockResolvedValue({ exists: true, isDirectory: false, size: 1024 });
  mockDelete.mockResolvedValue(undefined);
});

it('requests the mic, exports one measurable take, and restores playback mode', async () => {
  const capture = createVoiceoverCapture();
  await capture.start();
  await expect(createVoiceoverCapture().start()).rejects.toThrow('current recording');
  const [a, b] = await Promise.all([capture.stop(), capture.stop()]);
  expect(a).toEqual({ uri: 'file:///voice.m4a', kind: 'audio', name: 'Voiceover', durationMs: 865 });
  expect(b).toEqual(a);
  expect(mockPermission.mock.invocationCallOrder[0]).toBeLessThan(mockOpenRecording.mock.invocationCallOrder[0]);
  expect(mockRecordMode.mock.invocationCallOrder[0]).toBeLessThan(mockOpenRecording.mock.invocationCallOrder[0]);
  expect(mockStop).toHaveBeenCalledTimes(1);
  expect(mockPlaybackMode).toHaveBeenCalledTimes(1);
  expect(mockDelete).not.toHaveBeenCalled();
});

it('does not start the microphone if permission is denied and cleans up a discarded take', async () => {
  const capture = createVoiceoverCapture();
  mockPermission.mockResolvedValueOnce({ granted: false });
  await expect(capture.start()).rejects.toThrow('microphone access');
  expect(mockOpenRecording).not.toHaveBeenCalled();
  await capture.start();
  await capture.discard();
  expect(mockDelete).toHaveBeenCalledTimes(1);
  expect(mockPlaybackMode).toHaveBeenCalledTimes(1);
  await expect(capture.stop()).resolves.toBeNull();
});

it('reports an audio-mode failure before preparing the recorder and permits retry', async () => {
  const capture = createVoiceoverCapture();
  mockRecordMode.mockRejectedValueOnce(new Error('Audio session unavailable'));
  await expect(capture.start()).rejects.toThrow('Audio session unavailable');
  expect(mockOpenRecording).not.toHaveBeenCalled();
  await capture.start();
  await capture.discard();
  expect(mockOpenRecording).toHaveBeenCalledTimes(1);
});

it('recovers a readable recording when the native stop status reports zero duration', async () => {
  mockStop.mockResolvedValueOnce({ durationMillis: 0 });
  jest.mocked(inspectStudioAudio).mockResolvedValueOnce(700);
  const capture = createVoiceoverCapture();
  await capture.start();
  await expect(capture.stop()).resolves.toMatchObject({ durationMs: 700 });
  expect(mockDelete).not.toHaveBeenCalled();
});

it('restores playback before probing the file and does not trust an inflated recorder duration', async () => {
  mockStop.mockResolvedValueOnce({ durationMillis: 2400 });
  jest.mocked(inspectStudioAudio).mockResolvedValueOnce(2000);
  const capture = createVoiceoverCapture();
  await capture.start();
  await expect(capture.stop()).resolves.toMatchObject({ durationMs: 2000 });
  expect(mockPlaybackMode.mock.invocationCallOrder[0]).toBeLessThan(jest.mocked(inspectStudioAudio).mock.invocationCallOrder[0]);
  expect(mockPlaybackMode).toHaveBeenCalledTimes(1);
});

it('rejects an unreadable file even if the recorder reported a duration', async () => {
  jest.mocked(inspectStudioAudio).mockRejectedValueOnce(new Error('Invalid audio'));
  const capture = createVoiceoverCapture();
  await capture.start();
  await expect(capture.stop()).rejects.toThrow('No playable audio');
  expect(mockDelete).toHaveBeenCalledTimes(1);
});

it('rejects an empty take and releases the microphone for a retry', async () => {
  const capture = createVoiceoverCapture();
  mockFileInfo.mockResolvedValueOnce({ exists: true, isDirectory: false, size: 0 });
  await capture.start();
  await expect(capture.stop()).rejects.toThrow('No audio');
  expect(mockDelete).toHaveBeenCalledTimes(1);
  await capture.start();
  await capture.discard();
  expect(mockOpenRecording).toHaveBeenCalledTimes(2);
});

it('samples real microphone levels only during a take and detaches when stopped', async () => {
  const receive = jest.fn();
  const capture = createVoiceoverCapture(receive);
  await capture.start();
  const [options, onStatus, interval] = mockOpenRecording.mock.calls[0];
  expect(options).toMatchObject({ isMeteringEnabled: true });
  expect(interval).toBe(65);
  onStatus?.({ isRecording: false, metering: 0 });
  onStatus?.({ isRecording: true, metering: -90 });
  onStatus?.({ isRecording: true, metering: -30 });
  onStatus?.({ isRecording: true, metering: 0 });
  await capture.stop();
  onStatus?.({ isRecording: true, metering: 0 });
  expect(receive.mock.calls).toEqual([[0], [0.5 ** 1.5], [1]]);
  expect(mockSetStatusListener).toHaveBeenCalledWith(null);
});

it('skips requestPermissionsAsync when microphone permission is already granted', async () => {
  mockGetPermission.mockResolvedValueOnce({ granted: true });
  const capture = createVoiceoverCapture();
  await capture.start();
  expect(mockGetPermission).toHaveBeenCalledTimes(1);
  expect(mockPermission).not.toHaveBeenCalled();
  await capture.stop();
});
