import { Audio } from 'expo-av';
import * as FileSystem from 'expo-file-system/legacy';
import { acquireRecordingAudioMode } from './audioMode';
import { normalizeTimelineMedia, type EditorLocalMedia } from './timelineMediaImport';
import { inspectStudioAudio } from './studioAudioInspection';
import { VOICEOVER_METER_INTERVAL_MS, voiceoverMeterLevel } from './voiceoverMeter';

export type CapturedVoiceover = EditorLocalMedia & { kind: 'audio'; durationMs: number };
type State = 'idle' | 'starting' | 'recording' | 'stopping';
let inUse = false;

/** One microphone session; its caller must discard on dismiss or app interruption. */
export function createVoiceoverCapture(onLevel?: (level: number) => void, acquireMode = acquireRecordingAudioMode) {
  let state: State = 'idle';
  let recorder: Audio.Recording | undefined;
  let starting: Promise<void> | undefined;
  let stopping: Promise<CapturedVoiceover | null> | undefined;
  let releaseAudioMode: (() => Promise<void>) | undefined;

  async function release() {
    recorder = undefined;
    try { await releaseAudioMode?.(); } finally {
      releaseAudioMode = undefined; state = 'idle'; inUse = false;
    }
  }

  function start() {
    if (state !== 'idle' || inUse) return Promise.reject(new Error('Finish the current recording first.'));
    inUse = true;
    state = 'starting';
    starting = (async () => {
      try {
        // Check existing permission first: on Android, requestPermissionsAsync launches
        // GrantPermissionsActivity even when already granted, pausing the host activity.
        const existing = typeof Audio.getPermissionsAsync === 'function'
          ? await Audio.getPermissionsAsync()
          : undefined;
        const permission = existing?.granted ? existing : await Audio.requestPermissionsAsync();
        if (!permission.granted) throw new Error('Allow microphone access to record a voiceover.');
        releaseAudioMode = await acquireMode();
        const { recording } = await Audio.Recording.createAsync(
          { ...Audio.RecordingOptionsPresets.HIGH_QUALITY, isMeteringEnabled: !!onLevel },
          onLevel ? status => {
            if (state === 'recording' && status.isRecording) onLevel(voiceoverMeterLevel(status.metering));
          } : null,
          onLevel ? VOICEOVER_METER_INTERVAL_MS : null,
        );
        recorder = recording;
        state = 'recording';
      } catch (error) {
        await release();
        throw error;
      }
    })();
    return starting;
  }

  async function finish(discard: boolean) {
    if (state === 'starting') await starting;
    if (state === 'stopping') return stopping;
    if (!recorder || state !== 'recording') return null;
    const recording = recorder;
    state = 'stopping';
    recording.setOnRecordingStatusUpdate(null);
    stopping = (async () => {
      let keep = false;
      try {
        await recording.stopAndUnloadAsync();
        // Release the recording category before opening the saved file for playback.
        const restorePlayback = releaseAudioMode;
        releaseAudioMode = undefined;
        await restorePlayback?.();
        if (discard) return null;
        const uri = recording.getURI();
        if (!uri) throw new Error('No audio was recorded. Try again.');
        const item = normalizeTimelineMedia(uri, 'audio', 'Voiceover');
        const info = await FileSystem.getInfoAsync(uri);
        if (!info.exists || info.isDirectory || info.size < 1) throw new Error('No audio was recorded. Try again.');
        // Recorder elapsed time can exceed the encoded M4A stream. Passing
        // that range to the mixer can reject the entire preview.
        let durationMs: number;
        try { durationMs = await inspectStudioAudio(uri); }
        catch { throw new Error('No playable audio was recorded. Check your microphone input and try again.'); }
        keep = true;
        return { ...item, kind: 'audio' as const, durationMs };
      } finally {
        const uri = recording.getURI();
        if (!keep && uri?.startsWith('file:///')) await FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => {});
        await release();
      }
    })();
    return stopping;
  }

  return { start, stop: () => finish(false), discard: async () => { await finish(true); } };
}
