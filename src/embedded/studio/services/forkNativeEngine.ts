import { requireOptionalNativeModule } from 'expo-modules-core';
import type { EditedClip } from '../../trimSession';
import type { StudioCaptionWord } from './studioCaptions';

type ForkNativeEngine = {
  inspectClipAsync(uri: string): Promise<{ durationMs: number }>;
  exportTrimAsync(uri: string, startMs: number, endMs: number): Promise<EditedClip>;
  exportTimelineAsync?(encoded: string): Promise<EditedClip>;
  supportsTimelineAspectRatio?(): boolean;
  supportsTimelineSpeed?(): boolean;
  supportsTimelineCaptions?(): boolean;
  supportsTimelineTranscription?(): boolean;
  supportsDirectTimelinePreview?(): boolean;
  supportsPhotoAudioPreview?(): boolean;
  transcribeTimelineAudioAsync?(uri: string, startMs: number, endMs: number): Promise<StudioCaptionWord[]>;
};

export function getForkNativeEngine() {
  const engine = requireOptionalNativeModule<ForkNativeEngine>('PlaceVybesVideoEngine');
  return typeof engine?.inspectClipAsync === 'function' && typeof engine.exportTrimAsync === 'function' ? engine : null;
}
