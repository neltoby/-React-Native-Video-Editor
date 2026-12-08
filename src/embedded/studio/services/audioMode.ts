import { Platform } from 'react-native';
import { InterruptionModeAndroid, InterruptionModeIOS, type AudioMode } from 'expo-av';

let pendingMode: Promise<void> = Promise.resolve();
let recordingOwners = 0;

function setExpoAudioMode(allowsRecordingIOS: boolean): Promise<void> {
  if (Platform.OS === 'web') return Promise.resolve();
  const mode: AudioMode = {
    allowsRecordingIOS,
    playsInSilentModeIOS: true,
    interruptionModeIOS: InterruptionModeIOS.DoNotMix,
    shouldDuckAndroid: true,
    interruptionModeAndroid: InterruptionModeAndroid.DuckOthers,
    playThroughEarpieceAndroid: false,
    staysActiveInBackground: false,
  };
  const next = pendingMode.then(async () => {
    // Expo resolves ExponentAV through ExpoModulesCore, not NativeModules.
    const { Audio } = await import('expo-av');
    await Audio.setAudioModeAsync(mode);
  });
  pendingMode = next.catch(() => {});
  return next;
}

export async function configureAudioMode() {
  if (recordingOwners > 0) return;
  try {
    await setExpoAudioMode(false);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn('[audio] configureAudioMode skipped', message);
  }
}

export async function configureRecordingAudioMode() {
  await setExpoAudioMode(true);
}

/** Keep a playback reset from disabling recording while a capture owns the session. */
export async function acquireRecordingAudioMode() {
  recordingOwners++;
  try {
    await configureRecordingAudioMode();
  } catch (error) {
    recordingOwners--;
    await configureAudioMode();
    throw error;
  }
  let released = false;
  return async () => {
    if (released) return;
    released = true;
    recordingOwners--;
    await configureAudioMode();
  };
}

export async function withRecordingAudioMode<T>(task: () => Promise<T>, acquire = acquireRecordingAudioMode): Promise<T> {
  const release = await acquire();
  try {
    return await task();
  } finally {
    await release();
  }
}
