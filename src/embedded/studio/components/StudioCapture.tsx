import { useEffect, useRef, useState } from 'react';
import { CameraView } from 'expo-camera';
import { LinearGradient } from 'expo-linear-gradient';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { ResizeMode, Video } from 'expo-av';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useStudioCapture } from '../hooks/useStudioCapture';
import type { ForkCaptureSession } from '../services/forkEditorSession';
import { formatStudioTime, getStudioCaptureTools, resolveStudioTheme, type StudioCaptureTool } from '../services/studioPresentation';
import { StudioControl, type StudioIcon } from './StudioControl';
import { StudioCaptureOptions, type StudioCaptureOption } from './StudioCaptureOptions';
import { StudioCountdown } from './StudioCountdown';
import { getStudioStitchBudget } from '../services/studioCapturePolicy';

const STUDIO_CAPTURE_VIDEO_BITRATE = 10_000_000;
const STUDIO_ZOOM_PRESETS = [
  { label: '1×', value: 0 },
  { label: '1.5×', value: 0.12 },
  { label: '2×', value: 0.25 },
] as const;

export function StudioCapture({ session, backRequest }: { session: ForkCaptureSession; backRequest: number }) {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const capture = useStudioCapture(session);
  const [option, setOption] = useState<StudioCaptureOption>();
  const [previewSource, setPreviewSource] = useState(false);
  const lastBackRequest = useRef(backRequest);
  useEffect(() => {
    if (lastBackRequest.current === backRequest) return;
    lastBackRequest.current = backRequest;
    // The modal's hardware Back closes inline panels first.
    if (option) setOption(undefined);
    else if (previewSource) setPreviewSource(false);
    else if (!capture.busy) session.cancel();
  }, [backRequest, option, previewSource, capture.busy, session]);
  const theme = resolveStudioTheme(session.presentation, 'capture');
  const busy = capture.busy || previewSource;
  const slots = session.presentation?.captureSlots;
  const slotProps = { theme, facing: capture.facing, disabled: busy };
  const tools: Record<StudioCaptureTool, { icon: StudioIcon; title: string; caption: string; onPress: () => void; disabled?: boolean; selected?: boolean }> = {
    flip: { icon: 'camera-reverse-outline', title: 'Switch camera', caption: 'Flip', onPress: capture.flip },
    torch: { icon: capture.torch ? 'flash' : 'flash-off-outline', title: 'Toggle torch', caption: 'Flash', onPress: capture.toggleTorch, selected: capture.torch, disabled: capture.facing === 'front' },
    timer: { icon: 'timer-outline', title: 'Change recording countdown', caption: capture.timer ? `${capture.timer}s` : 'Timer', onPress: () => setOption('timer'), selected: capture.timer > 0 },
    speed: { icon: 'speedometer-outline', title: `Recording speed ${capture.speed} times`, caption: capture.speed === 1 ? 'Speed' : `${capture.speed}×`,
      onPress: () => setOption('speed'), selected: capture.speed !== 1, disabled: !!capture.take || !!capture.stitchSource },
    microphone: { icon: capture.muted ? 'mic-off-outline' : 'mic-outline', title: capture.muted ? 'Unmute microphone' : 'Mute microphone', caption: 'Mic', onPress: capture.toggleMic, selected: capture.muted },
    grid: { icon: 'grid-outline', title: 'Framing guides', caption: 'Grid', onPress: () => setOption('grid'), selected: capture.grid !== 'off' },
    remix: { icon: 'film-outline', title: 'Record a Stitch', caption: 'Remix', onPress: () => setOption('remix'), selected: !!capture.stitchSource, disabled: !!capture.take },
  };
  const gridLines = capture.grid === 'crosshair' ? [50] : [100 / 3, 200 / 3];
  const progress = Math.min(1, capture.elapsed / capture.limit);
  return (
    <View style={[styles.screen, { backgroundColor: theme.background }]} testID="vibe-studio-recording">
      {capture.cameraPermission?.granted && capture.cameraStatus !== 'unavailable' ? (
        <CameraView key={capture.cameraAttempt} ref={capture.camera} style={StyleSheet.absoluteFill} mode="video" facing={capture.facing}
          enableTorch={capture.torch} mute={capture.muted} mirror zoom={capture.zoom} autofocus="off"
          videoQuality="1080p" videoBitrate={STUDIO_CAPTURE_VIDEO_BITRATE} videoStabilizationMode="auto"
          onCameraReady={capture.onCameraReady} onMountError={capture.onCameraError} />
      ) : null}
      {capture.cameraStatus !== 'ready' ? <View pointerEvents="none" style={styles.permission}>
        <Text style={[styles.cameraMessage, { color: theme.text }]}>
          {capture.cameraStatus === 'starting' ? 'Starting camera…' : capture.cameraStatus === 'permission' ? 'Allow camera access to record' : 'Camera unavailable'}
        </Text>
      </View> : null}
      {capture.grid !== 'off' && capture.cameraStatus === 'ready' ? <View pointerEvents="none" style={styles.grid}>{gridLines.map(percent => (
        <View key={percent} style={[styles.gridVertical, { left: `${percent}%` }]} />
      ))}{gridLines.map(percent => <View key={percent} style={[styles.gridHorizontal, { top: `${percent}%` }]} />)}</View> : null}
      {slots?.previewOverlay?.(slotProps)}
      <LinearGradient pointerEvents="none" colors={theme.cameraShade} style={styles.shade} />
      {previewSource && capture.stitchSource ? <Video source={{ uri: capture.stitchSource }} shouldPlay isMuted={false} volume={1.0} resizeMode={ResizeMode.CONTAIN}
        onPlaybackStatusUpdate={status => { if (status.isLoaded && (status.didJustFinish || status.positionMillis >= 3000)) setPreviewSource(false); }}
        onError={() => { setPreviewSource(false);capture.fail(new Error('Could not play the selected source video.')); }}
        style={[StyleSheet.absoluteFill, { backgroundColor: theme.background }]} /> : null}
      {session.captureOnly && capture.take && !previewSource ? <Video source={{ uri: capture.take }} shouldPlay isLooping isMuted={false} volume={1.0} resizeMode={ResizeMode.COVER}
        style={[StyleSheet.absoluteFill, { backgroundColor: theme.background }]} testID="vibe-studio-capture-preview" /> : null}
      <View style={[styles.header, { top: insets.top, left: insets.left + 15, right: insets.right + 15 }]}>
        <StudioControl icon="chevron-back" label={previewSource ? 'Close source preview' : 'Close recording studio'} onPress={() => {
          if (previewSource) setPreviewSource(false);else session.cancel();
        }} disabled={capture.busy} variant="glass" theme={theme} />
        <Text style={[styles.title, { color: theme.text }]}>{session.presentation?.title ?? 'Video Editor'}</Text>
        <StudioControl icon="chevron-forward" label={session.captureOnly ? 'Use recorded video' : 'Edit recorded video'} onPress={() => { void capture.openTake(); }}
          disabled={!capture.take || busy} variant="glass" gradient theme={theme} testID="vibe-studio-capture-next" />
      </View>
      <View pointerEvents="none" style={[styles.captureMeta, { top: insets.top + 53, left: insets.left + 17, right: insets.right + 17 }]}>
        <View style={styles.progress}>
          <LinearGradient colors={theme.actionGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
            style={{ height: 4, width: `${progress * 100}%` }} />
        </View>
        <Text style={[styles.cameraStatus, { color: theme.text }]}>{capture.stitchSource ? 'Stitch · Source selected' : capture.facing === 'front' ? 'Front camera' : 'Back camera'}</Text>
      </View>
      {!busy ? <View style={[styles.tools, { right: insets.right + 14, top: Math.max(insets.top + 83, height * 0.2), gap: height > 750 ? 7 : 2 }]}>
        {getStudioCaptureTools(session.presentation).filter(id => {
          if (id === 'speed') return !!session.applyCaptureSpeed;
          if (id === 'remix') return !!session.composeStitch && !!session.pickSource && !!getStudioStitchBudget(capture.mode === 'short' ? capture.shortLimit : capture.longLimit);
          return true;
        }).map(id => {
          const tool = tools[id];
          return <StudioControl key={id} icon={tool.icon} label={tool.title} caption={tool.caption}
            onPress={tool.onPress} disabled={tool.disabled} selected={tool.selected} theme={theme} />;
        })}
        {slots?.tools?.(slotProps)}
      </View> : null}
      {capture.countdown > 0 ? <StudioCountdown seconds={capture.countdown} theme={theme} /> : null}
      <View pointerEvents="box-none" style={[styles.footer, { bottom: insets.bottom + 16, left: insets.left + 16, right: insets.right + 16 }]}>
        {capture.error ? <Text accessibilityRole="alert" style={[styles.status, { color: theme.danger }]}>{capture.error}</Text> : null}
        {capture.cameraStatus === 'ready' && !capture.take ? (
          <View style={styles.zoomRow} accessibilityLabel="Camera zoom">
            {STUDIO_ZOOM_PRESETS.map(preset => {
              const active = Math.abs(capture.zoom - preset.value) < 0.01;
              return (
                <Pressable
                  key={preset.label}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  disabled={capture.pending || capture.preparing}
                  onPress={() => capture.setZoom(preset.value)}
                  style={[styles.zoomChip, active && { backgroundColor: theme.accent, borderColor: theme.text }]}
                >
                  <Text style={[styles.zoomText, { color: theme.text }]}>{preset.label}</Text>
                </Pressable>
              );
            })}
          </View>
        ) : null}
        <View style={styles.modes} accessibilityLabel="Recording length">
          {(['short', 'long'] as const).map(mode => {
            const selected = capture.mode === mode;
            const limit = mode === 'short' ? capture.shortLimit : capture.longLimit;
            return <Pressable key={mode} testID={`vibe-studio-mode-${mode}`} accessibilityRole="button"
              accessibilityState={{ selected, disabled: busy || !!capture.take }} disabled={busy || !!capture.take}
              onPress={() => capture.setMode(mode)}
              style={[styles.mode, selected && { borderColor: theme.text, backgroundColor: theme.accent }]}>
              <Text style={[styles.modeText, { color: theme.text }]}>{mode === 'short' ? 'Short' : 'Long'}</Text>
              <Text style={[styles.modeLimit, { color: theme.muted }]}>{limit % 60 === 0 ? `${limit / 60} min` : `${limit}s`}</Text>
            </Pressable>;
          })}
        </View>
        <Text style={[styles.status, { color: theme.text }]}>
          {formatStudioTime(capture.elapsed * 1000)} / {formatStudioTime(capture.limit * 1000)}
        </Text>
        {capture.take ? <Text style={[styles.takeBadge, { color: theme.text }]}>1 · {capture.elapsed.toFixed(1)}s</Text> : null}
        {capture.stitchSource && !busy && !capture.take ? <Pressable accessibilityRole="button" onPress={() => setPreviewSource(true)} style={styles.sourceAction}>
          <Text style={[styles.modeText, { color: theme.text }]}>Preview source</Text>
        </Pressable> : null}
        <View style={styles.actions}>
          <StudioControl icon="images-outline" label={capture.stitchSource ? 'Choose a reply video' : 'Open gallery'} caption={capture.stitchSource ? 'Reply' : 'Gallery'} theme={theme}
            disabled={!(capture.stitchSource ? session.pickSource : session.openGallery ?? session.pickSource) || busy}
            onPress={() => { void capture.openTake(true); }} />
          <Pressable accessibilityRole="button" accessibilityLabel={capture.recording || capture.countdown ? 'Stop recording' : capture.cameraStatus === 'ready' ? 'Start recording' : 'Recording options'}
            disabled={!!capture.take || capture.pending || capture.preparing || previewSource || capture.cameraStatus === 'starting'}
            onPress={() => {
              if (capture.recording || capture.countdown) capture.stop();
              else if (capture.cameraStatus === 'ready') void capture.record();
              else setOption('camera');
            }}
            style={[styles.recordButton, { borderColor: theme.text }, (capture.take || capture.cameraStatus === 'starting') && styles.dim]}>
            <View style={[capture.recording ? styles.stopCore : styles.recordCore, { backgroundColor: theme.record }]} />
          </Pressable>
          <StudioControl icon="trash-outline" label="Delete take" caption="Delete" theme={theme}
            disabled={!capture.take || busy} onPress={capture.discard} />
        </View>
        <Text style={[styles.hint, { color: theme.muted }]}>
          {capture.pending ? 'Opening video…' : capture.take ? (session.captureOnly ? 'Take ready to use' : 'Take ready to edit') : capture.recording ? 'Recording your take'
            : capture.preparing ? 'Preparing to record…' : capture.cameraStatus === 'ready' ? 'Tap to record'
              : capture.cameraStatus === 'starting' ? 'Starting camera…' : 'Tap for recording options'}
        </Text>
      </View>
      {option ? <StudioCaptureOptions option={option} capture={capture} theme={theme} onClose={() => setOption(undefined)} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  permission: { ...StyleSheet.absoluteFillObject, justifyContent: 'center', alignItems: 'center', gap: 8 },
  cameraMessage: { fontSize: 14, fontWeight: '700' },
  header: { position: 'absolute', flexDirection: 'row', alignItems: 'center' },
  title: { flex: 1, textAlign: 'center', fontWeight: '800', fontSize: 17 },
  tools: { position: 'absolute', gap: 4 },
  captureMeta: { position: 'absolute', gap: 4 },
  progress: { height: 4, borderRadius: 4, backgroundColor: '#FFFFFF3D', overflow: 'hidden' },
  cameraStatus: { alignSelf: 'flex-start', backgroundColor: '#111217AE', paddingHorizontal: 8, paddingVertical: 5, borderRadius: 7, fontSize: 11, fontWeight: '700' },
  shade: { position: 'absolute', bottom: 0, left: 0, right: 0, height: '45%' },
  grid: { ...StyleSheet.absoluteFillObject },
  gridVertical: { position: 'absolute', top: 0, bottom: 0, width: StyleSheet.hairlineWidth, backgroundColor: '#ffffff99' },
  gridHorizontal: { position: 'absolute', left: 0, right: 0, height: StyleSheet.hairlineWidth, backgroundColor: '#ffffff99' },
  footer: { position: 'absolute', gap: 8 },
  actions: { flexDirection: 'row', justifyContent: 'space-around', alignItems: 'center' },
  modes: { flexDirection: 'row', justifyContent: 'center', gap: 6 },
  zoomRow: { flexDirection: 'row', justifyContent: 'center', gap: 6 },
  zoomChip: { minWidth: 38, height: 28, paddingHorizontal: 8, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: '#111217A3', borderWidth: 1, borderColor: 'transparent' },
  zoomText: { fontSize: 11, fontWeight: '700' },
  mode: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, minHeight: 44, paddingHorizontal: 12, borderRadius: 10, backgroundColor: '#111217A3', borderWidth: 1, borderColor: 'transparent' },
  modeText: { fontSize: 11, fontWeight: '800' },
  modeLimit: { fontSize: 10, fontWeight: '700' },
  takeBadge: { alignSelf: 'center', paddingHorizontal: 8, paddingVertical: 4, borderWidth: 1, borderColor: '#FFFFFF3D', borderRadius: 6, fontSize: 11 },
  sourceAction: { alignSelf: 'center', minHeight: 44, justifyContent: 'center', paddingHorizontal: 12, backgroundColor: '#111217A3', borderRadius: 8 },
  hint: { textAlign: 'center', fontSize: 11 },
  status: { textAlign: 'center', fontSize: 12, fontWeight: '700', fontVariant: ['tabular-nums'] },
  recordButton: { width: 74, height: 74, borderRadius: 37, borderWidth: 3, alignItems: 'center', justifyContent: 'center', backgroundColor: '#11121766' },
  recordCore: { width: 58, height: 58, borderRadius: 29 },
  stopCore: { width: 30, height: 30, borderRadius: 8 },
  dim: { opacity: 0.55 },
});
