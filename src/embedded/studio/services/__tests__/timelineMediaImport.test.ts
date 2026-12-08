import { expect, it, jest } from '@jest/globals';
import { normalizeTimelineMedia } from '../timelineMediaImport';

jest.mock('expo-document-picker', () => ({}));
jest.mock('expo-image-picker', () => ({}));

it('accepts local Android and iOS assets but does not resolve remote files', () => {
  expect(normalizeTimelineMedia('file:///beat.m4a', 'audio', ' ')).toEqual({ uri: 'file:///beat.m4a', kind: 'audio', name: 'Audio file' });
  expect(normalizeTimelineMedia('content://gallery/7', 'image', ' Beach ')).toMatchObject({ name: 'Beach' });
  expect(() => normalizeTimelineMedia('https://example.invalid/beat.mp3', 'audio')).toThrow('from your device');
});
