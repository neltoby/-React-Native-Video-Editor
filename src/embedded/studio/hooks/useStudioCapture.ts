import { useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import { CameraView, useCameraPermissions, useMicrophonePermissions } from 'expo-camera';
import { acquireRecordingAudioMode, withRecordingAudioMode } from '../services/audioMode';
import type { ForkCaptureSession } from '../services/forkEditorSession';
import { getStudioRecordingLimit, type StudioCaptureMode } from '../services/studioPresentation';
import { CAMERA_READY_TIMEOUT_MS, canStartStudioRecording, getStudioCameraStatus, getStudioStitchBudget } from '../services/studioCapturePolicy';
import type { StudioSpeed } from '../services/studioMediaTimeline';

export function useStudioCapture(session: ForkCaptureSession) {
  const camera = useRef<CameraView>(null);
  const activeCamera = useRef<CameraView | null>(null);
  const mounted = useRef(true);
  const locked = useRef(false);
  const stopRequested = useRef(false);
  const timeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [cameraPermission, requestCamera] = useCameraPermissions();
  const [microphone, requestMicrophone] = useMicrophonePermissions();
  const [ready, setReady] = useState(false);
  const [cameraFailed, setCameraFailed] = useState(false);
  const [cameraAttempt, setCameraAttempt] = useState(0);
  const [preparing, setPreparing] = useState(false);
  const [facing, setFacing] = useState<'back' | 'front'>('back');
  const [torch, setTorch] = useState(false);
  const [muted, setMuted] = useState(false);
  const [zoom, setZoom] = useState(0);
  const [grid, setGrid] = useState<'off' | 'thirds' | 'crosshair'>('off');
  const [mode, setMode] = useState<StudioCaptureMode>('short');
  const [timer, setTimer] = useState(0);
  const [countdown, setCountdown] = useState(0);
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [pending, setPending] = useState(false);
  const [take, setTake] = useState<string>();
  const [error, setError] = useState<string>();
  const [stitchSource, setStitchSource] = useState<string>();
  const [selectedSpeed, setSpeed] = useState<StudioSpeed>(1);
  const speed = stitchSource ? 1 : selectedSpeed;
  const ceiling = session.maxDurationMs == null ? undefined : session.maxDurationMs / 1000;
  const shortLimit = getStudioRecordingLimit(ceiling, 'short');
  const longLimit = getStudioRecordingLimit(ceiling, 'long');
  const limit = mode === 'short' ? shortLimit : longLimit;
  const stitchBudget = stitchSource ? getStudioStitchBudget(limit) : null;
  const takeLimit = stitchBudget?.creatorMaxSeconds ?? limit;
  const cameraStatus = getStudioCameraStatus(cameraPermission?.granted, ready, cameraFailed);
  const busy = recording || preparing || countdown > 0 || pending;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      stopRequested.current = true;
      if (timeout.current) clearTimeout(timeout.current);
      activeCamera.current?.stopRecording();
    };
  }, []);
  useEffect(() => {
    if (cameraStatus !== 'starting') return;
    const deadline = setTimeout(() => setCameraFailed(true), CAMERA_READY_TIMEOUT_MS);
    return () => clearTimeout(deadline);
  }, [cameraAttempt, cameraStatus]);
  useEffect(() => {
    const listener = AppState.addEventListener('change', next => {
      if (next !== 'background') return;
      stopRequested.current = true;
      if (timeout.current) {
        clearTimeout(timeout.current); timeout.current = null; locked.current = false; setCountdown(0);
      }
      activeCamera.current?.stopRecording();
    });
    return () => listener.remove();
  }, []);
  useEffect(() => {
    if (!recording) return;
    const started = Date.now();
    const tick = setInterval(() => setElapsed(Math.min(takeLimit, (Date.now() - started) / 1000 / speed)), 150);
    return () => clearInterval(tick);
  }, [recording, takeLimit, speed]);

  const fail = (reason: unknown) => {
    if (mounted.current) setError(reason instanceof Error ? reason.message : 'Could not open this video.');
  };
  function stop() {
    stopRequested.current = true;
    if (timeout.current) {
      clearTimeout(timeout.current);
      timeout.current = null;
      locked.current = false;
      setCountdown(0);
    }
    camera.current?.stopRecording();
  }
  async function record() {
    if (!canStartStudioRecording(cameraStatus, busy, !!take) || locked.current || !camera.current) return;
    locked.current = true;
    stopRequested.current = false;
    setError(undefined);
    setPreparing(true);
    try {
      if (!muted && !(microphone?.granted || (await requestMicrophone()).granted)) {
        throw new Error('Allow microphone access or mute the microphone before recording.');
      }
      if (!mounted.current || stopRequested.current) { locked.current = false; return; }
      if (timer) {
        let remaining = timer;
        setCountdown(remaining);
        const tick = () => {
          remaining--; setCountdown(remaining);
          timeout.current = remaining > 0 ? setTimeout(tick, 1000) : null;
          if (remaining === 0) void captureTake();
        };
        timeout.current = setTimeout(tick, 1000);
      } else await captureTake();
    } catch (reason) { locked.current = false; fail(reason); }
    finally { if (mounted.current) setPreparing(false); }
  }
  async function captureTake() {
    const view = camera.current;
    activeCamera.current = view;
    const started = Date.now();
    setPreparing(false);setElapsed(0);setRecording(true);
    try {
      const result = await withRecordingAudioMode(async () => {
        if (!mounted.current || stopRequested.current) return undefined;
        return view?.recordAsync({
          maxDuration: Math.max(1, Math.ceil(takeLimit * speed)),
          ...(Platform?.OS === 'ios' ? { codec: 'avc1' as const } : {}),
        });
      }, session.acquireRecordingAudioMode ?? acquireRecordingAudioMode);
      if (mounted.current && result?.uri) {
        setElapsed(Math.min(takeLimit, (Date.now() - started) / 1000 / speed));setTake(result.uri);
      } else if (mounted.current && !stopRequested.current) throw new Error('No video was recorded. Try again.');
    } catch (reason) { fail(reason); }
    finally { activeCamera.current = null; locked.current = false; if (mounted.current) setRecording(false); }
  }
  async function openTake(fromGallery = false) {
    if (locked.current) return;
    locked.current = true;setPending(true);setError(undefined);
    try {
      if (fromGallery && !stitchSource && session.openGallery) { await session.openGallery(); return; }
      const uri = fromGallery ? await session.pickSource?.() : take;
      if (uri && mounted.current) {
        if (stitchSource === uri) throw new Error('Choose a different video for your reply.');
        let source = uri;
        if (stitchSource) {
          if (!stitchBudget || !session.composeStitch) throw new Error('Stitch is not available for this recording.');
          source = await session.composeStitch(stitchSource, uri, stitchBudget);
        } else if (!fromGallery && speed !== 1) {
          if (!session.applyCaptureSpeed) throw new Error('Recording speed is unavailable on this build.');
          source = await session.applyCaptureSpeed(uri, speed, takeLimit * 1000);
        }
        if (!fromGallery && !stitchSource && session.captureOnly && session.completeCapture) {
          if (mounted.current) await session.completeCapture(uri);
          return;
        }
        if (mounted.current) await session.openSource(source);
      }
    } catch (reason) { fail(reason); }
    finally { locked.current = false; if (mounted.current) setPending(false); }
  }
  async function selectStitchSource() {
    if (locked.current || take || !session.pickSource || !session.composeStitch) return;
    locked.current = true;setPending(true);setError(undefined);
    try {
      const uri = await session.pickSource();
      if (uri && mounted.current) setStitchSource(uri);
    } catch (reason) { fail(reason); }
    finally { locked.current = false; if (mounted.current) setPending(false); }
  }
  function retryCamera() {
    setError(undefined);setReady(false);setCameraFailed(false);setCameraAttempt(value => value + 1);
  }
  return {
    camera, cameraPermission, requestCamera, cameraStatus, cameraAttempt, retryCamera,
    onCameraReady: () => { setReady(true);setCameraFailed(false); },
    onCameraError: () => setCameraFailed(true), facing, torch, muted, zoom, grid, timer,
    countdown, recording, preparing, busy, elapsed, mode,
    setMode: (next: StudioCaptureMode) => { if (!locked.current && !take) setMode(next); },
    limit: takeLimit, shortLimit, longLimit, pending, take, error, fail, record, stop, openTake,
    stitchSource, selectStitchSource, clearStitch: () => setStitchSource(undefined), speed, setSpeed,
    flip: () => {
      setError(undefined);
      setTorch(false);
      setZoom(0);
      setFacing(value => value === 'back' ? 'front' : 'back');
      if (cameraFailed) {
        setReady(false);
        setCameraFailed(false);
        setCameraAttempt(value => value + 1);
      }
    },
    setZoom: (next: number) => setZoom(Math.max(0, Math.min(1, next))),
    toggleTorch: () => setTorch(value => !value),
    toggleMic: () => setMuted(value => !value),
    setGrid,
    setTimer,
    discard: () => { setTake(undefined);setElapsed(0);setError(undefined); },
  };
}
