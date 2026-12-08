import { Audio } from 'expo-av';
import { isLocalClipUri } from '../../trimSession';

/** Open a local audio stream without playing it or decoding its frames in JS. */
export async function inspectStudioAudio(uri: string): Promise<number> {
  if (!isLocalClipUri(uri)) throw new Error('Choose a local audio source.');
  const player = new Audio.Sound();
  try {
    const status = await player.loadAsync({ uri }, { shouldPlay: false });
    if (!status.isLoaded || !Number.isSafeInteger(status.durationMillis) || !status.durationMillis || status.durationMillis < 1) {
      throw new Error('This file does not contain readable audio.');
    }
    return status.durationMillis;
  } finally {
    await player.unloadAsync().catch(() => {});
  }
}
