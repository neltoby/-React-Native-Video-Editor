import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';

export type EditorLocalMedia = { uri: string; kind: 'image' | 'video' | 'audio'; name: string };

const local = /^(?:file:\/\/\/[^/]|content:\/\/[^/])/i;
const audioFile = /\.(?:aac|aif|aiff|caf|flac|m4a|mp3|oga|ogg|opus|wav)$/i;

export function normalizeTimelineMedia(uri: string, kind: EditorLocalMedia['kind'], name?: string | null): EditorLocalMedia {
  if (!local.test(uri)) throw new Error('Choose media from your device.');
  return { uri, kind, name: name?.trim() || (kind === 'audio' ? 'Audio file' : kind === 'image' ? 'Photo' : 'Video') };
}

export async function pickTimelineVisuals(remaining: number): Promise<EditorLocalMedia[]> {
  if (!Number.isInteger(remaining) || remaining < 1 || remaining > 32) throw new Error('There is no room for more clips.');
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images', 'videos'],
    allowsMultipleSelection: remaining > 1, orderedSelection: remaining > 1, selectionLimit: remaining, allowsEditing: false,
  });
  if (result.canceled) return [];
  if (result.assets.length > remaining) throw new Error('Select fewer photos or clips.');
  return result.assets.map(asset => {
    const kind = asset.type ?? (asset.mimeType?.startsWith('image/') ? 'image' : asset.mimeType?.startsWith('video/') ? 'video' : undefined);
    if (kind !== 'image' && kind !== 'video') throw new Error('Choose a photo or video.');
    return normalizeTimelineMedia(asset.uri, kind, asset.fileName);
  });
}

export async function pickTimelineAudio(): Promise<EditorLocalMedia | null> {
  const result = await DocumentPicker.getDocumentAsync({ type: 'audio/*', copyToCacheDirectory: true, multiple: false });
  if (result.canceled) return null;
  const asset = result.assets[0];
  if (!asset || !(asset.mimeType?.startsWith('audio/') || ((!asset.mimeType || asset.mimeType === 'application/octet-stream') && audioFile.test(asset.name)))) {
    throw new Error('Choose an audio file such as MP3, M4A or WAV.');
  }
  return normalizeTimelineMedia(asset.uri, 'audio', asset.name);
}

/** The native mixer reads the audio stream directly; the selected video is not added to the visual track. */
export async function pickTimelineVideoSound(): Promise<EditorLocalMedia | null> {
  const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['videos'], allowsMultipleSelection: false, allowsEditing: false });
  if (result.canceled) return null;
  const asset = result.assets[0];
  if (!asset || (asset.type !== 'video' && !asset.mimeType?.startsWith('video/'))) throw new Error('Choose a video with sound.');
  return normalizeTimelineMedia(asset.uri, 'video', asset.fileName);
}
