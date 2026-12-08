import { beforeEach, expect, it, jest } from '@jest/globals';
import { getDocumentAsync } from 'expo-document-picker';
import { launchImageLibraryAsync } from 'expo-image-picker';
import { pickTimelineAudio, pickTimelineVideoSound, pickTimelineVisuals } from '../timelineMediaImport';

jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }));
jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: jest.fn() }));
const gallery = jest.mocked(launchImageLibraryAsync);
const files = jest.mocked(getDocumentAsync);

beforeEach(() => { gallery.mockReset(); files.mockReset(); });

it('preserves the order of photos and videos and enforces remaining timeline capacity', async () => {
  gallery.mockResolvedValue({ canceled: false, assets: [
    { uri: 'file:///intro.jpg', type: 'image', width: 1, height: 1 },
    { uri: 'file:///clip.mp4', type: 'video', width: 1, height: 1 },
  ] });
  await expect(pickTimelineVisuals(2)).resolves.toEqual([
    { uri: 'file:///intro.jpg', kind: 'image', name: 'Photo' }, { uri: 'file:///clip.mp4', kind: 'video', name: 'Video' },
  ]);
  expect(gallery).toHaveBeenCalledWith(expect.objectContaining({
    mediaTypes: ['images', 'videos'], selectionLimit: 2, allowsMultipleSelection: true, orderedSelection: true,
  }));
  await expect(pickTimelineVisuals(1)).rejects.toThrow('Select fewer');
  await expect(pickTimelineVisuals(0)).rejects.toThrow('no room');
});

it('accepts an audio file from Files and selects a video separately as an audio source', async () => {
  files.mockResolvedValue({ canceled: false, assets: [{ name: 'Beat.m4a', uri: 'file:///beat.m4a', mimeType: 'application/octet-stream', lastModified: 0 }] });
  gallery.mockResolvedValue({ canceled: false, assets: [{ uri: 'file:///clip.mp4', type: 'video', width: 1, height: 1 }] });
  await expect(pickTimelineAudio()).resolves.toMatchObject({ name: 'Beat.m4a', kind: 'audio' });
  expect(files).toHaveBeenCalledWith(expect.objectContaining({ type: 'audio/*', copyToCacheDirectory: true }));
  await expect(pickTimelineVideoSound()).resolves.toMatchObject({ kind: 'video', uri: 'file:///clip.mp4' });
  expect(gallery).toHaveBeenCalledWith(expect.objectContaining({ mediaTypes: ['videos'] }));
});

it('keeps cancellation distinct and rejects a non-audio file returned by Files', async () => {
  files.mockResolvedValueOnce({ canceled: true, assets: null });
  files.mockResolvedValueOnce({ canceled: false, assets: [{ name: 'fake.mp3', uri: 'file:///fake.mp3', mimeType: 'image/png', lastModified: 0 }] });
  gallery.mockResolvedValue({ canceled: true, assets: null });
  await expect(pickTimelineAudio()).resolves.toBeNull();
  await expect(pickTimelineAudio()).rejects.toThrow('audio file');
  await expect(pickTimelineVideoSound()).resolves.toBeNull();
});
