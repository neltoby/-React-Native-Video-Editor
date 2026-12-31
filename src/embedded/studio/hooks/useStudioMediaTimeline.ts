import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, AppState } from 'react-native';
import { initialTrimRange, type EditedClip, type TrimRange } from '../../trimSession';
import type { ForkEditorSession } from '../services/forkEditorSession';
import { pickTimelineAudio, pickTimelineVideoSound, pickTimelineVisuals } from '../services/timelineMediaImport';
import { createVoiceoverCapture } from '../services/voiceoverCapture';
import { inspectStudioAudio } from '../services/studioAudioInspection';
import { studioVisualLaneForImport } from '../services/studioVisualLanes';
import { fitStudioVisualBudget } from '../services/studioVisualBudget';
import { prepareStudioVisuals } from '../services/studioVisualIntake';
import {
  STUDIO_MAX_DURATION_MS, STUDIO_SOUND_LIMIT, STUDIO_VISUAL_LIMIT,
  moveStudioVisual, resizeStudioMediaRange, resizeStudioSound, studioTimelineDuration, studioVisualStart,
  type StudioAspect, type StudioMediaTimeline, type StudioSound, type StudioVisual,
} from '../services/studioMediaTimeline';
import { buildStudioCaption, groupStudioCaptionWords, STUDIO_CAPTION_LIMIT, type StudioCaption } from '../services/studioCaptions';

export function useStudioMediaTimeline(session: ForkEditorSession) {
  const max = Math.min(session.maxDurationMs ?? STUDIO_MAX_DURATION_MS, STUDIO_MAX_DURATION_MS);
  const [project, setProject] = useState<StudioMediaTimeline>(() => ({
    visuals: session.initialVisuals ?? [{
      uri: session.sourceUri, kind: 'video', name: 'Video clip',
      durationMs: session.durationMs, range: initialTrimRange(session.durationMs, max),
    }],
    sounds: [],
    aspect: session.aspectOptions?.length === 1 ? session.aspectOptions[0] : undefined,
  }));
  const [preview, setPreview] = useState<EditedClip>();
  const [status, setStatus] = useState<'idle' | 'working' | 'previewing' | 'exporting' | 'complete'>('idle');
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState<string>();
  const [captionError, setCaptionError] = useState<string>();
  const [pendingVisuals, setPendingVisuals] = useState<{ visuals: StudioVisual[]; index: number; adjustsExisting: boolean }>();
  const mounted = useRef(true);
  const locked = useRef(false);
  const voice = useRef<ReturnType<typeof createVoiceoverCapture> | undefined>(undefined);
  const voiceRecordingActive = useRef(false);
  const voiceStart = useRef(0);
  const meterListeners = useRef(new Set<(level: number) => void>());
  const subscribeVoiceoverMeter = useCallback((listener: (level: number) => void) => {
    const listeners = meterListeners.current;
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  }, []);
  const handoff = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const durationMs = studioTimelineDuration(project.visuals);

  useEffect(() => {
    mounted.current = true;
    const interrupt = AppState.addEventListener('change', next => {
      // Only discard an active recording; an Android permission dialog fires background
      // while voiceoverCapture.start() is still awaiting permission.
      if (next !== 'background' || !voice.current || !voiceRecordingActive.current) return;
      const interrupted = voice.current;
      voice.current = undefined;
      voiceRecordingActive.current = false;
      setRecording(false);
      void interrupted.discard().catch(() => {});
    });
    return () => {
      mounted.current = false;
      if (handoff.current) clearTimeout(handoff.current);
      interrupt.remove();
      voiceRecordingActive.current = false;
      void voice.current?.discard().catch(() => {});
    };
  }, []);

  function change(next: StudioMediaTimeline) {
    setPreview(undefined);setProject(next);setError(undefined);
  }
  async function work(task: () => Promise<void>, phase: typeof status = 'working') {
    if (locked.current) return;
    locked.current = true;setStatus(phase);setError(undefined);
    try { await task(); } catch (reason) {
      if (mounted.current) setError(reason instanceof Error ? reason.message : 'Could not finish this edit.');
    } finally {
      locked.current = false;
      if (mounted.current) setStatus(previous => previous === 'complete' ? previous : 'idle');
    }
  }
  async function importVisuals(newLane = false, preferredLane?: number) {
    let added: { index: number; startMs: number } | undefined;
    await work(async () => {
      if (!session.inspectSource) throw new Error('Importing another clip is unavailable on this build.');
      const picked = await pickTimelineVisuals(STUDIO_VISUAL_LIMIT - project.visuals.length);
      if (!picked.length) return;
      const lane = studioVisualLaneForImport(project.visuals, newLane, preferredLane);
      const visuals = await prepareStudioVisuals(picked, max, session.inspectSource, lane);
      if (mounted.current) {
        const remaining = max - durationMs;
        if (studioTimelineDuration(visuals) > remaining) {
          const index = project.visuals.length;
          const fitNew = fitStudioVisualBudget(visuals, remaining);
          const fitted = fitNew ? [...project.visuals, ...fitNew] : fitStudioVisualBudget([...project.visuals, ...visuals], max);
          if (!fitted) throw new Error('These clips cannot fit this reel. Remove a clip or choose a shorter selection.');
          setPendingVisuals({ visuals: fitted, index, adjustsExisting: !fitNew });
          return;
        }
        added = { index: project.visuals.length, startMs: durationMs };
        change({ ...project, visuals: [...project.visuals, ...visuals] });
      }
    });
    return added;
  }
  function confirmPendingVisuals() {
    if (!pendingVisuals) return undefined;
    const { visuals, index } = pendingVisuals;
    setPendingVisuals(undefined);
    change({ ...project, visuals });
    return { index, startMs: studioVisualStart(visuals, index) };
  }
  function appendSound(uri: string, name: string, length: number, kind: StudioSound['kind'], positionMs: number) {
    if (project.sounds.length >= STUDIO_SOUND_LIMIT) throw new Error('Remove an audio clip before adding another.');
    const placementLimit = kind === 'voiceover' ? max : durationMs;
    const atMs = Math.max(0, Math.min(Math.round(positionMs), placementLimit - Math.min(250, placementLimit)));
    // Preserve full recorded voiceover range so extending the visual timeline later reveals the rest automatically.
    const endMs = kind === 'voiceover' ? length : Math.min(length, durationMs - atMs);
    if (!Number.isFinite(endMs) || endMs <= 0) throw new Error('No usable audio was recorded or selected.');
    if (mounted.current) change({ ...project, sounds: [...project.sounds, {
      uri, kind, name, durationMs: length, atMs, range: { startMs: 0, endMs },
    }] });
  }
  async function importSound(video: boolean, positionMs: number) {
    await work(async () => {
      if (project.sounds.length >= STUDIO_SOUND_LIMIT) throw new Error('Remove an audio clip before adding another.');
      const asset = await (video ? pickTimelineVideoSound() : pickTimelineAudio());
      if (asset) appendSound(asset.uri, asset.name, await inspectStudioAudio(asset.uri), 'sound', positionMs);
    });
  }
  async function toggleVoiceover(positionMs: number) {
    if (recording && voice.current) {
      const active = voice.current;
      voiceRecordingActive.current = false;
      await work(async () => {
        try {
          const clip = await active.stop();
          if (clip) appendSound(clip.uri, clip.name, clip.durationMs, 'voiceover', voiceStart.current);
        } finally {
          voice.current = undefined;
          voiceRecordingActive.current = false;
          if (mounted.current) setRecording(false);
        }
      });
      return;
    }
    await work(async () => {
      if (project.sounds.length >= STUDIO_SOUND_LIMIT) throw new Error('Remove an audio clip before recording another.');
      const recorder = createVoiceoverCapture(level => {
        if (!mounted.current || voice.current !== recorder) return;
        meterListeners.current.forEach(listener => listener(level));
      }, session.acquireRecordingAudioMode);
      voice.current = recorder;
      voiceRecordingActive.current = false;
      voiceStart.current = positionMs;
      try {
        await recorder.start();
        if (mounted.current && voice.current === recorder) {
          voiceRecordingActive.current = true;
          setRecording(true);
        }
      } catch (reason) {
        if (voice.current === recorder) {
          voice.current = undefined;
          voiceRecordingActive.current = false;
        }
        throw reason;
      }
    });
  }
  function adjust(lane: 'visuals' | 'sounds', index: number, edge: 'start' | 'end', delta: number) {
    if (status !== 'idle' || recording) return;
    if (lane === 'visuals') {
      const clip = project.visuals[index];
      if (!clip) return;
      const available = max - durationMs + clip.range.endMs - clip.range.startMs;
      const range = resizeStudioMediaRange(clip.range, edge, delta, clip.durationMs, available);
      if (clip.range.startMs === range.startMs && clip.range.endMs === range.endMs) return;
      change({ ...project, visuals: project.visuals.map((item, i) => i === index ? { ...item, range } : item) });
    } else {
      const clip = project.sounds[index];if (!clip) return;
      const resized = resizeStudioSound(clip, edge, delta, durationMs);
      if (resized === clip) return;
      change({ ...project, sounds: project.sounds.map((item, i) => i === index ? resized : item) });
    }
  }
  function boundsFor(lane: 'visuals' | 'sounds', index: number) {
    const clip = project[lane][index];
    if (!clip) return undefined;
    const length = clip.range.endMs - clip.range.startMs;
    const maxLengthMs = lane === 'visuals'
      ? max - durationMs + length
      : durationMs - (project.sounds[index]?.atMs ?? 0);
    const resize = (edge: 'start' | 'end', delta: number): TrimRange => {
      const sound = lane === 'sounds' ? project.sounds[index] : undefined;
      return sound
        ? resizeStudioSound(sound, edge, delta, durationMs).range
        : resizeStudioMediaRange(clip.range, edge, delta, clip.durationMs, maxLengthMs);
    };
    return { range: clip.range, resize };
  }
  function remove(lane: 'visuals' | 'sounds', index: number) {
    if (status !== 'idle' || recording) return;
    if (lane === 'visuals' && project.visuals.length === 1) {
      Alert.alert('Keep one clip', 'Add another video or photo before removing this clip.');return;
    }
    change(lane === 'visuals'
      ? { ...project, visuals: project.visuals.filter((_, i) => i !== index) }
      : { ...project, sounds: project.sounds.filter((_, i) => i !== index) });
  }
  function reorder(index: number, direction: -1 | 1) {
    if (status !== 'idle' || recording) return undefined;
    const visuals = moveStudioVisual(project.visuals, index, direction);
    if (visuals === project.visuals) return undefined;
    change({ ...project, visuals });
    return { index: index + direction, visuals };
  }
  function moveSound(index: number, delta: number) {
    if (status !== 'idle' || recording) return;
    const sound = project.sounds[index];
    if (!sound || !Number.isFinite(delta)) return;
    const atMs = Math.max(0, Math.min(durationMs - Math.min(250, durationMs), sound.atMs + Math.round(delta)));
    if (atMs !== sound.atMs) change({
      ...project, sounds: project.sounds.map((item, i) => i === index ? { ...item, atMs } : item),
    });
  }
  async function render(save: boolean) {
    if (recording || !session.exportTimeline) return;
    const exportTimeline = session.exportTimeline;
    let rendered: EditedClip | undefined;
    await work(async () => {
      const clip = preview ?? await exportTimeline(project);
      if (!mounted.current) return;
      if (!save) { rendered = clip;setPreview(clip);return; }
      setStatus('complete');
      handoff.current = setTimeout(() => session.finish(clip), 400);
    }, save ? 'exporting' : 'previewing');
    return rendered;
  }
  function setAspect(aspect: StudioAspect) {
    if (status === 'idle' && !recording && (project.aspect ?? '9:16') !== aspect && session.aspectOptions?.includes(aspect)) {
      change({ ...project, aspect });
    }
  }
  function updateCaptions(captions: StudioCaption[], hidden = project.captionsHidden) {
    setCaptionError(undefined);
    change({ ...project, captions: [...captions].sort((a, b) => a.startMs - b.startMs), captionsHidden: hidden });
  }
  function saveCaption(input: StudioCaption, index: number | undefined) {
    const others = (project.captions ?? []).filter((_, i) => i !== index);
    updateCaptions([...others, buildStudioCaption(others, input, durationMs)], false);
  }
  function removeCaption(index: number) {
    updateCaptions((project.captions ?? []).filter((_, i) => i !== index));
  }
  async function generateCaptions(lane: 'visuals' | 'sounds', index: number) {
    await work(async () => {
      setCaptionError(undefined);
      try {
        const transcribe = session.transcribeAudio;
        if (!transcribe) throw new Error('Automatic captions are unavailable on this device.');
        const clip = project[lane][index];
        if (!clip || clip.kind === 'image') throw new Error('Select a video, a sound clip, or a voiceover first.');
        const offset = lane === 'visuals' ? studioVisualStart(project.visuals, index) : project.sounds[index].atMs;
        const length = Math.min(durationMs - offset, clip.range.endMs - clip.range.startMs);
        if (length <= 0 || length > 60_000) throw new Error('Choose an audible clip with at most 60 seconds in the edit.');
        const words = await transcribe(clip.uri, clip.range.startMs, clip.range.startMs + length);
        const generated = groupStudioCaptionWords(words, length).map(cue => ({
          ...cue, startMs: cue.startMs + offset, endMs: cue.endMs + offset,
        }));
        if (!generated.length) throw new Error('No speech was found. Try another clip, or add a caption manually.');
        const existing = project.captions ?? [];
        const additions = generated.filter(cue => !existing.some(saved => saved.startMs < cue.endMs && cue.startMs < saved.endMs));
        if (!additions.length) throw new Error('There are already captions over this part of the edit.');
        if (existing.length + additions.length > STUDIO_CAPTION_LIMIT) throw new Error('Remove some existing captions and try again.');
        if (mounted.current) updateCaptions([...existing, ...additions], false);
      } catch (reason) {
        if (mounted.current) setCaptionError(reason instanceof Error ? reason.message : 'Could not generate captions.');
      }
    });
  }
  return {
    project, durationMs, maxDurationMs: max, preview, status, error, recording, importVisuals, importSound, toggleVoiceover,
    pendingVisuals, confirmPendingVisuals, cancelPendingVisuals: () => setPendingVisuals(undefined),
    adjust, boundsFor, remove, reorder, moveSound, render, setAspect, saveCaption, removeCaption,
    setCaptionsHidden: (hidden: boolean) => updateCaptions(project.captions ?? [], hidden),
    generateCaptions, captionError, clearCaptionError: () => setCaptionError(undefined), subscribeVoiceoverMeter,
  };
}
