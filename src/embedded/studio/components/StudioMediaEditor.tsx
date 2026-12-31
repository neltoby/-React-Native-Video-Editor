import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Image, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import type { TrimRange } from '../../trimSession';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useStudioMediaTimeline } from '../hooks/useStudioMediaTimeline';
import { useStudioPlayback } from '../hooks/useStudioPlayback';
import { useStudioPhotoPreview } from '../hooks/useStudioPhotoPreview';
import type { ForkEditorSession } from '../services/forkEditorSession';
import { locateStudioVisual, studioPlaybackPosition, studioPreviewStart, studioVisualStart } from '../services/studioMediaTimeline';
import { Ionicons } from '@expo/vector-icons';
import { formatStudioTime, resolveStudioTheme, type StudioTheme } from '../services/studioPresentation';
import { StudioClipPreview } from './StudioClipPreview';
import { StudioControl } from './StudioControl';
import { StudioMediaLanes, type StudioMediaSelection } from './StudioMediaLanes';
import { StudioAspectSheet } from './StudioAspectSheet';
import { StudioTimelineActions } from './StudioTimelineActions';
import { StudioVisualImportSheet } from './StudioVisualImportSheet';
import { StudioClipTiming } from './StudioClipTiming';
import { StudioCaptionSheet } from './StudioCaptionSheet';
import { StudioImportFitPrompt } from './StudioImportFitPrompt';
import { StudioVoiceoverWaveform } from './StudioVoiceoverWaveform';
import { StudioDirectPreview, type StudioPreviewTransport } from './StudioDirectPreview';
import { directStudioPreviewPlan } from '../services/studioDirectPreview';
import { studioCaptionAt } from '../services/studioCaptions';
import { configureAudioMode } from '../services/audioMode';

const emptyRange = { startMs: 0, endMs: 1 };

export function StudioMediaEditor({ session }: { session: ForkEditorSession }) {
  const timeline = useStudioMediaTimeline(session);
  const [selected, setSelected] = useState<StudioMediaSelection>({ lane: 'visuals', index: 0 });
  const [position, setPosition] = useState(0);
  const [seekRequest, requestSeek] = useState<{ uri: string; time: number; play?: boolean }>();
  const [showAspect, setShowAspect] = useState(false);
  const [showMedia, setShowMedia] = useState(false);
  const [showTiming, setShowTiming] = useState(false);
  const [captionSheet, setCaptionSheet] = useState<{ index?: number }>();
  const [resizing, setResizing] = useState(false);
  const transportWidth = useRef(1);
  const transportTarget = useRef(0);
  const transportDragging = useRef(false);
  const insets = useSafeAreaInsets();
  const theme = useMemo(() => resolveStudioTheme(session.presentation, 'editor'), [session.presentation]);
  const { height, width } = useWindowDimensions();
  const aspect = timeline.project.aspect ?? '9:16';
  const [horizontal, vertical] = aspect.split(':').map(Number);
  const previewHeight = Math.min(302, Math.max(182, height * 0.34));
  const frameWidth = Math.min(width - insets.left - insets.right - 28, previewHeight * horizontal / vertical);
  const busy = timeline.status !== 'idle' || timeline.recording;
  const statusBusy = timeline.status !== 'idle';
  const photosOnly = timeline.project.visuals.every(clip => clip.kind === 'image');
  const silentSlideshow = photosOnly && !timeline.project.sounds.length;
  const slideshow = useStudioPhotoPreview(silentSlideshow && !busy && !captionSheet, timeline.durationMs, setPosition);
  const auditionIndex = selected?.lane === 'visuals' ? selected.index : 0;
  const activeRecordingVisual = timeline.recording
    ? (locateStudioVisual(timeline.project.visuals, position) ?? timeline.project.visuals[0])
    : undefined;
  const activeRecordingIndex = activeRecordingVisual
    ? Math.max(0, timeline.project.visuals.indexOf(activeRecordingVisual))
    : 0;
  const audition = silentSlideshow
    ? locateStudioVisual(timeline.project.visuals, position)
    : timeline.recording
      ? activeRecordingVisual
      : timeline.project.visuals[auditionIndex];
  const auditionDuration = timeline.preview?.durationMs ?? timeline.durationMs;
  const uri = timeline.recording
    ? audition?.uri
    : ((silentSlideshow ? undefined : timeline.preview?.uri) ?? audition?.uri);
  const range = !timeline.recording && timeline.preview
    ? { startMs: 0, endMs: auditionDuration }
    : audition?.range ?? emptyRange;
  const playbackOffset = !timeline.recording && timeline.preview
    ? 0
    : studioVisualStart(timeline.project.visuals, timeline.recording ? activeRecordingIndex : auditionIndex);
  const rangeStart = range.startMs;
  const rangeEnd = range.endMs;
  const voiceoverOriginRef = useRef(0);
  const voiceoverAutoStopRef = useRef(false);
  const toggleVoiceoverRef = useRef(timeline.toggleVoiceover);
  toggleVoiceoverRef.current = timeline.toggleVoiceover;
  const [voiceoverElapsedMs, setVoiceoverElapsedMs] = useState(0);
  const soundExtentMs = useMemo(
    () => timeline.project.sounds.reduce(
      (furthest, clip) => Math.max(furthest, clip.atMs + Math.max(0, clip.range.endMs - clip.range.startMs)),
      0,
    ),
    [timeline.project.sounds],
  );
  const liveVoiceoverEndMs = timeline.recording ? voiceoverOriginRef.current + voiceoverElapsedMs : 0;
  const timelineExtentMs = Math.min(
    timeline.maxDurationMs,
    Math.max(timeline.durationMs, soundExtentMs, liveVoiceoverEndMs),
  );
  const beyondVideoTrack = timeline.recording
    ? liveVoiceoverEndMs > timeline.durationMs
    : position > timeline.durationMs;
  const voiceoverStartMs = activeRecordingVisual
    ? Math.max(
      activeRecordingVisual.range.startMs,
      Math.min(
        activeRecordingVisual.range.endMs,
        activeRecordingVisual.range.startMs + Math.max(0, position - playbackOffset),
      ),
    )
    : rangeStart;
  const onPlaybackPosition = useCallback((value: number) => {
    if (!transportDragging.current) setPosition(studioPlaybackPosition(value, { startMs: rangeStart, endMs: rangeEnd }, playbackOffset));
  }, [rangeStart, rangeEnd, playbackOffset]);
  useEffect(() => {
    if (!timeline.recording) {
      setVoiceoverElapsedMs(0);
      return;
    }
    const origin = voiceoverOriginRef.current;
    const startedAt = Date.now();
    const maxDuration = timeline.maxDurationMs;
    const timer = setInterval(() => {
      const elapsed = Math.max(0, Date.now() - startedAt);
      const nextPos = Math.min(maxDuration, origin + elapsed);
      setVoiceoverElapsedMs(elapsed);
      setPosition(nextPos);
      if (nextPos >= maxDuration && !voiceoverAutoStopRef.current) {
        voiceoverAutoStopRef.current = true;
        clearInterval(timer);
        void toggleVoiceoverRef.current(nextPos);
      }
    }, 50);
    return () => clearInterval(timer);
  }, [timeline.recording, timeline.maxDurationMs]);
  const handleToggleVoiceover = () => {
    if (timeline.recording) {
      voiceoverAutoStopRef.current = true;
      void timeline.toggleVoiceover(position);
      return;
    }
    const startPos = position >= timelineExtentMs - 150 && timeline.project.sounds.length === 0 ? 0 : position;
    voiceoverOriginRef.current = startPos;
    voiceoverAutoStopRef.current = false;
    setVoiceoverElapsedMs(0);
    setPosition(startPos);
    void timeline.toggleVoiceover(startPos);
  };
  const aspectOptions = session.aspectOptions;
  const bounds = selected && timeline.boundsFor(selected.lane, selected.index);
  const captions = timeline.project.captions ?? [];
  const activeCaption = (silentSlideshow || !timeline.preview) && !timeline.project.captionsHidden ? studioCaptionAt(captions, position) : undefined;
  const needsFullMix = timeline.project.visuals.length > 1 || timeline.project.sounds.length > 0 || (!timeline.project.captionsHidden && captions.length > 0);
  const directPlan = useMemo(() => directStudioPreviewPlan(timeline.project,
    !!session.supportsDirectPreview, timeline.maxDurationMs, session.supportsPhotoAudioPreview),
  [timeline.project, session.supportsDirectPreview, session.supportsPhotoAudioPreview, timeline.maxDurationMs]);
  const [direct, setDirect] = useState<{ plan: string; transport: StudioPreviewTransport }>();
  const [directFailed, setDirectFailed] = useState<string>();
  const directActive = !!direct && direct.plan === directPlan && !busy;
  const [directPlaying, setDirectPlaying] = useState(false);
  const directCommand = useRef(0);
  useEffect(() => {
    void configureAudioMode();
  }, []);
  useEffect(() => {
    if (busy) { setDirect(undefined); setDirectPlaying(false); }
  }, [busy]);
  function sendDirect(plan: string, playing: boolean, positionMs?: number) {
    setDirectPlaying(playing);
    setDirect({ plan, transport: { id: ++directCommand.current, playing, positionMs } });
  }
  const onDirectPosition = useCallback((time: number, playing: boolean) => {
    if (!transportDragging.current) setPosition(time);
    setDirectPlaying(playing);
  }, []);
  const captionSource = selected && timeline.project[selected.lane][selected.index];
  function openCaptions(index?: number) {
    if (!session.supportsCaptions) {
      Alert.alert('Captions unavailable', 'Install the updated video editor build to add and export captions.');
      return;
    }
    timeline.clearCaptionError();
    setCaptionSheet({ index });
  }

  function scrubTo(value: number) {
    slideshow.pause();
    const next = Math.max(0, Math.min(value, timelineExtentMs));
    setPosition(next);
    if (directActive) { sendDirect(direct.plan, false, next); return; }
    if (next > timeline.durationMs) {
      requestSeek(undefined);
      return;
    }
    if (timeline.preview) {
      requestSeek({ uri: timeline.preview.uri, time: next });
      return;
    }
    const visual = locateStudioVisual(timeline.project.visuals, next);
    if (!visual) return;
    const index = timeline.project.visuals.indexOf(visual);
    setSelected({ lane: 'visuals', index });
    requestSeek({
      uri: visual.uri,
      time: visual.range.startMs + next - studioVisualStart(timeline.project.visuals, index),
    });
  }

  const addSound = () => Alert.alert('Add sound', 'Choose a local audio source.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'From files', onPress: () => { void timeline.importSound(false, position); } },
    { text: 'From a video', onPress: () => { void timeline.importSound(true, position); } },
  ]);
  const restart = () => Alert.alert('Start over?', 'Discard this edit and open the camera?', [
    { text: 'Keep editing', style: 'cancel' }, { text: 'Start over', style: 'destructive', onPress: session.restartCapture },
  ]);
  function focusImport(added: { index: number; startMs: number } | undefined) {
    if (!added) return;
    setSelected({ lane: 'visuals', index: added.index });
    requestSeek(undefined);
    setPosition(added.startMs);
  }
  async function importMedia(newLane: boolean) {
    setShowMedia(false);
    focusImport(await timeline.importVisuals(newLane, audition?.lane ?? 0));
  }
  async function playFullEdit() {
    const start = studioPreviewStart(position, timelineExtentMs);
    setPosition(start);
    if (silentSlideshow) {
      if (slideshow.playing) slideshow.pause();
      else slideshow.play(start);
      return;
    }
    if (directPlan) {
      if (directFailed === directPlan) { setDirectFailed(undefined); }
      sendDirect(directPlan, true, start);
      return;
    }
    await playRenderedEdit(start);
  }
  async function playRenderedEdit(start: number) {
    const rendered = await timeline.render(false);
    if (rendered) requestSeek({ uri: rendered.uri, time: start, play: true });
  }
  return <View testID="fork-video-editor" style={[styles.screen, {
    backgroundColor: theme.background, paddingTop: insets.top, paddingBottom: insets.bottom,
    paddingLeft: insets.left, paddingRight: insets.right,
  }]}>
    <View style={styles.header}>
      <StudioControl icon="chevron-back" label="Close video editor" theme={theme} disabled={busy} onPress={session.cancel} />
      <Text style={[styles.title, { color: theme.text }]}>{session.presentation?.title ?? 'Video Editor'}</Text>
      <StudioControl icon="checkmark" label="Export video" theme={theme} variant="primary"
        disabled={busy || !!showAspect} onPress={() => { void timeline.render(true); }} testID="fork-video-export" />
    </View>
    <View style={[styles.preview, { height: previewHeight }]}>
      <View style={{ width: frameWidth, height: frameWidth * vertical / horizontal, overflow: 'hidden' }}>
      {timeline.status === 'exporting' || timeline.status === 'previewing' || timeline.status === 'complete' ? <View style={styles.loading}>
        {timeline.status !== 'complete' ? <ActivityIndicator color={theme.accent} /> : null}
        <Text accessibilityLiveRegion="polite" style={{ color: theme.text, textAlign: 'center', paddingHorizontal: 8 }}>
          {timeline.status === 'complete' ? 'Export complete' : timeline.status === 'exporting' ? 'Exporting video…' : 'Rendering preview…'}
        </Text>
      </View> : beyondVideoTrack && !directActive ? <View testID="studio-empty-video-preview" style={styles.emptyPreview}>
        {timeline.recording ? null : <View style={styles.photoPlay}><StudioControl icon="play"
          label="Play full edit" theme={theme} variant="glass" disabled={busy} onPress={() => { void playFullEdit(); }} /></View>}
      </View>
      : directActive && !silentSlideshow ? <StudioDirectPreview plan={direct.plan} transport={direct.transport}
        playing={directPlaying} theme={theme} onPosition={onDirectPosition}
        photoUri={photosOnly ? locateStudioVisual(timeline.project.visuals, position)?.uri : undefined}
        showBlack={position > timeline.durationMs}
        onToggle={() => sendDirect(direct.plan, !directPlaying, directPlaying ? undefined : studioPreviewStart(position, timelineExtentMs))}
        onFailure={() => {
          setDirectFailed(direct.plan); setDirect(undefined);
        }} /> : uri && !silentSlideshow && (timeline.preview || audition?.kind === 'video')
        ? <MediaPreview key={uri} uri={uri} startMs={rangeStart} endMs={rangeEnd} theme={theme}
          label={timeline.recording ? 'Recording voiceover' : timeline.preview ? 'Full mix' : audition?.name}
          onPosition={onPlaybackPosition}
          onPlay={!timeline.recording && !timeline.preview && (needsFullMix || directPlan)
            ? () => { void playFullEdit(); } : undefined}
          muted={timeline.recording}
          voiceoverRolling={timeline.recording}
          voiceoverStartMs={voiceoverStartMs}
          hidePlayOverlay={timeline.recording}
          suspended={statusBusy}
          seekRequest={!timeline.recording && seekRequest?.uri === uri ? seekRequest : undefined} />
        : uri ? <View style={styles.photo}>
          <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="contain" />
          <View style={styles.photoPlay}><StudioControl icon={slideshow.playing ? 'pause' : 'play'}
            label={slideshow.playing ? 'Pause preview' : 'Play full edit'} theme={theme}
            variant="glass" disabled={busy} onPress={() => { void playFullEdit(); }} /></View>
        </View> : null}
      {activeCaption && timeline.status === 'idle' ? <View pointerEvents="none" style={styles.captionOverlay}>
        <Text numberOfLines={2} style={[styles.captionText, { fontSize: Math.max(9, Math.min(frameWidth, frameWidth * vertical / horizontal) * 0.052) }]}>
          {activeCaption.text}
        </Text>
      </View> : null}
      </View>
    </View>
    {directPlan && directFailed === directPlan ? <View style={styles.previewError}>
      <Text style={{ color: theme.muted }}>Live playback couldn’t start. Tap Play to retry, or render a preview.</Text>
      <StudioControl icon="film-outline" label="Render preview" theme={theme} disabled={busy}
        onPress={() => { void playRenderedEdit(studioPreviewStart(position, timeline.durationMs)); }} />
    </View> : null}
    {!captionSheet && timeline.error ? <Text accessibilityRole="alert" style={[styles.previewError, { color: theme.danger }]}>{timeline.error}</Text> : null}
    {timeline.recording ? <View style={styles.voiceoverMeter}><StudioVoiceoverWaveform
      theme={theme} subscribe={timeline.subscribeVoiceoverMeter} positionMs={voiceoverOriginRef.current + voiceoverElapsedMs} durationMs={timeline.durationMs} /></View> : null}
    <ScrollView contentContainerStyle={styles.body} scrollEnabled={!resizing}>
      <View style={styles.transport}>
        <Text style={[styles.digits, { color: theme.muted }]}>{formatStudioTime(Math.min(position, timelineExtentMs))}</Text>
        <View accessible accessibilityRole="adjustable" accessibilityLabel="Timeline playhead"
          accessibilityValue={{ min: 0, max: timelineExtentMs, now: Math.round(Math.min(position, timelineExtentMs)) }}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={event => scrubTo(Math.max(0, position + (event.nativeEvent.actionName === 'increment' ? 1000 : -1000)))}
          onLayout={event => { transportWidth.current = Math.max(1, event.nativeEvent.layout.width); }}
          onStartShouldSetResponder={() => !busy}
          onResponderGrant={event => {
            transportDragging.current = true;
            transportTarget.current = Math.max(0, Math.min(timelineExtentMs, event.nativeEvent.locationX / transportWidth.current * timelineExtentMs));
            setPosition(transportTarget.current);
          }}
          onResponderMove={event => {
            transportTarget.current = Math.max(0, Math.min(timelineExtentMs, event.nativeEvent.locationX / transportWidth.current * timelineExtentMs));
            setPosition(transportTarget.current);
          }}
          onResponderRelease={() => { transportDragging.current = false; scrubTo(transportTarget.current); }}
          onResponderTerminate={() => { transportDragging.current = false; }} style={styles.scrubber}>
          <View pointerEvents="none" style={[styles.scrubRail, { backgroundColor: theme.surface }]}>
            <View style={[styles.scrubRail, { backgroundColor: theme.accent, width: `${Math.min(1, position / Math.max(1, timelineExtentMs)) * 100}%` }]} />
          </View>
        </View>
        <Text accessibilityLabel={`${formatStudioTime(timelineExtentMs)} of ${formatStudioTime(timeline.maxDurationMs, 0)} maximum`}
          style={[styles.digits, { color: theme.muted }]}>{formatStudioTime(timelineExtentMs)}</Text>
        <StudioControl icon="play-circle-outline" label="Play the full edit preview" theme={theme}
          disabled={busy} onPress={() => { void playFullEdit(); }} />
        <Pressable testID="studio-aspect-ratio" accessibilityRole="button" accessibilityLabel={`Aspect ratio: ${aspect}`}
          disabled={busy} style={styles.aspect}
          onPress={() => {
            if (aspectOptions?.length === 1) Alert.alert('Aspect ratio', `This destination requires ${aspect}.`);
            else if (!aspectOptions?.length) Alert.alert('Aspect ratio unavailable', 'Update the development build to change the video frame.');
            else setShowAspect(true);
          }}>
          <Ionicons name="scan-outline" size={15} color={theme.text} />
          <Text style={[styles.aspectLabel, { color: theme.text }]}>{aspect}</Text>
        </Pressable>
      </View>
      <View style={styles.timelineHeader}>
        <Text accessibilityRole="header" style={[styles.section, { color: theme.text }]}>Timeline</Text>
        <Text style={[styles.digits, { color: theme.muted }]}>
          {timeline.project.visuals.length} {timeline.project.visuals.length === 1 ? 'clip' : 'clips'}
        </Text>
      </View>
      <StudioMediaLanes readVideoPoster={session.readVideoPoster} project={timeline.project} duration={timelineExtentMs} position={position} selected={selected} theme={theme}
        liveVoiceover={timeline.recording ? { startMs: voiceoverOriginRef.current, durationMs: voiceoverElapsedMs } : undefined}
        onScrub={scrubTo} onResizeState={setResizing} disabled={busy} onCaption={session.supportsCaptions ? openCaptions : undefined}
        onAdjust={(item, edge, amount) => timeline.adjust(item.lane, item.index, edge, amount)}
        onSelect={item => {
          slideshow.pause();
          setSelected(item);
          const start = item.lane === 'sounds' ? timeline.project.sounds[item.index]?.atMs ?? 0
            : studioVisualStart(timeline.project.visuals, item.index);
          setPosition(start);
          if (directActive) sendDirect(direct.plan, false, start);
          else if (timeline.preview) requestSeek({ uri: timeline.preview.uri, time: start });
          else requestSeek(undefined);
        }} />
      {selected ? <StudioTimelineActions item={selected} clipCount={timeline.project.visuals.length} busy={busy} theme={theme}
        onTrim={(edge, delta) => timeline.adjust(selected.lane, selected.index, edge, delta)}
        onTiming={() => setShowTiming(true)}
        onMove={direction => {
          const moved = timeline.reorder(selected.index, direction);
          if (!moved) return;
          setSelected({ lane: 'visuals', index: moved.index });
          setPosition(studioVisualStart(moved.visuals, moved.index));
          requestSeek(undefined);
        }}
        onOffset={delta => timeline.moveSound(selected.index, delta)}
        onRemove={() => { timeline.remove(selected.lane, selected.index);setSelected({ lane: 'visuals', index: 0 });setPosition(0); }}
      /> : null}
      <View style={[styles.dock, styles.tools]}>
        <StudioControl icon="images-outline" label="Add clips or photos" theme={theme} variant="tile" disabled={busy}
          onPress={() => setShowMedia(true)} />
        <StudioControl icon="chatbox-ellipses-outline" label="Captions" theme={theme} variant="tile" disabled={busy} caption="CC"
          selected={!timeline.project.captionsHidden && captions.length > 0} onPress={() => openCaptions()} />
        <StudioControl icon="musical-note-outline" label="Add sound" theme={theme} variant="tile" disabled={busy} onPress={addSound} />
        <StudioControl icon={timeline.recording ? 'stop' : 'mic-outline'} label={timeline.recording ? 'Use voice recording' : 'Record voiceover'}
          theme={theme} variant="tile" selected={timeline.recording} disabled={timeline.status !== 'idle'} onPress={handleToggleVoiceover} />
        <StudioControl icon="refresh-outline" label="Start over" theme={theme} variant="tile" disabled={busy} onPress={restart} />
        {session.presentation?.editorSlots?.tools?.({ theme, disabled: busy, sourceUri: session.sourceUri })}
      </View>
      {timeline.recording ? null : <Text style={[styles.hint, { color: theme.muted }]}>
        {directActive || silentSlideshow ? 'Live preview' : timeline.preview ? 'Rendered preview' : 'Tap the preview control to hear the full mix.'}
      </Text>}
    </ScrollView>
    {showAspect && aspectOptions ? <StudioAspectSheet value={aspect} options={aspectOptions}
      theme={theme} onClose={() => setShowAspect(false)} onChoose={ratio => { timeline.setAspect(ratio);setShowAspect(false); }} /> : null}
    {showMedia ? <StudioVisualImportSheet theme={theme} onClose={() => setShowMedia(false)}
      onChoose={newLane => { void importMedia(newLane); }} /> : null}
    {showTiming && bounds && selected ? <StudioClipTiming {...bounds} theme={theme} onClose={() => setShowTiming(false)}
      onAdjust={(edge, delta) => timeline.adjust(selected.lane, selected.index, edge, delta)} /> : null}
    {captionSheet ? <StudioCaptionSheet theme={theme} cues={captions} initialIndex={captionSheet.index}
      hidden={!!timeline.project.captionsHidden} position={position} duration={timeline.durationMs}
      busy={busy} issue={timeline.captionError} sourceName={captionSource?.name} autoAvailable={!!session.transcribeAudio}
      onClose={() => setCaptionSheet(undefined)} onSave={timeline.saveCaption} onRemove={timeline.removeCaption}
      onToggle={() => timeline.setCaptionsHidden(!timeline.project.captionsHidden)}
      onGenerate={selected && captionSource?.kind !== 'image' && session.transcribeAudio ? () => {
        void timeline.generateCaptions(selected.lane, selected.index);
      } : undefined} /> : null}
    {timeline.pendingVisuals ? <StudioImportFitPrompt theme={theme} limit={timeline.maxDurationMs}
      adjustsExisting={timeline.pendingVisuals.adjustsExisting}
      onCancel={timeline.cancelPendingVisuals} onConfirm={() => focusImport(timeline.confirmPendingVisuals())} /> : null}
  </View>;
}

const MediaPreview = memo(function MediaPreview({
  uri, startMs, endMs, theme, label, seekRequest, onPosition, onPlay, suspended,
  muted = false, voiceoverRolling = false, voiceoverStartMs = startMs, hidePlayOverlay = false,
}: {
  uri: string; startMs: number; endMs: number; theme: StudioTheme; label?: string;
  seekRequest?: { time: number; play?: boolean }; onPlay?: () => void;
  suspended?: boolean;
  muted?: boolean;
  voiceoverRolling?: boolean;
  voiceoverStartMs?: number;
  hidePlayOverlay?: boolean;
  onPosition: (sourceMs: number) => void;
}) {
  const range: TrimRange = { startMs, endMs };
  const playback = useStudioPlayback(range);
  const commands = useRef({ seek: playback.seek, play: playback.playFrom, player: playback.player });
  const applied = useRef<typeof seekRequest>(undefined);
  const wasVoiceoverRolling = useRef(false);
  const latestVoiceoverStart = useRef(voiceoverStartMs);
  latestVoiceoverStart.current = voiceoverStartMs;
  commands.current = { seek: playback.seek, play: playback.playFrom, player: playback.player };
  useEffect(() => {
    if (suspended) void commands.current.player.current?.pauseAsync().catch(() => {});
  }, [suspended]);
  useEffect(() => {
    if (voiceoverRolling && playback.ready && !suspended) {
      if (!wasVoiceoverRolling.current) {
        wasVoiceoverRolling.current = true;
        void commands.current.play(latestVoiceoverStart.current);
      }
      return;
    }
    if (!voiceoverRolling && wasVoiceoverRolling.current) {
      wasVoiceoverRolling.current = false;
      void commands.current.player.current?.pauseAsync().catch(() => {});
    }
  }, [voiceoverRolling, playback.ready, suspended]);
  useEffect(() => {
    if (!suspended && !voiceoverRolling && seekRequest && playback.ready && seekRequest !== applied.current) {
      applied.current = seekRequest;
      void (seekRequest.play ? commands.current.play(seekRequest.time) : commands.current.seek(seekRequest.time));
    }
  }, [seekRequest, playback.ready, suspended, voiceoverRolling]);
  useEffect(() => {
    if (!voiceoverRolling && (playback.playing || playback.positionMs === endMs)) onPosition(playback.positionMs);
  }, [endMs, onPosition, playback.playing, playback.positionMs, voiceoverRolling]);
  return <StudioClipPreview uri={uri} theme={theme} playback={playback} label={label} onPlay={onPlay}
    disabled={suspended} muted={muted} hidePlayOverlay={hidePlayOverlay} />;
});

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingBottom: 9 },
  title: { flex: 1, textAlign: 'center', fontWeight: '800', fontSize: 17 },
  preview: { marginHorizontal: 14, borderRadius: 15, overflow: 'hidden', backgroundColor: '#0B0C11', alignItems: 'center', justifyContent: 'center' },
  emptyPreview: { flex: 1, backgroundColor: '#000000' },
  loading: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 10 },
  photo: { width: '100%', height: '100%' },
  photoPlay: { position: 'absolute', bottom: 12, alignSelf: 'center' },
  captionOverlay: { position: 'absolute', left: '8%', right: '8%', bottom: '12%', borderRadius: 5, backgroundColor: '#0A0A0AD1', padding: 4 },
  captionText: { fontWeight: '700', textAlign: 'center', color: '#FFFFFF' },
  body: { padding: 14, gap: 8 },
  previewError: { marginHorizontal: 14, marginTop: 8 },
  voiceoverMeter: { marginHorizontal: 14, marginTop: 8 },
  section: { fontSize: 14, fontWeight: '800' },
  timelineHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  transport: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  digits: { fontSize: 11, fontVariant: ['tabular-nums'] },
  scrubber: { flex: 1, minWidth: 30, height: 44, justifyContent: 'center' },
  scrubRail: { height: 4, borderRadius: 4 },
  aspect: { flexDirection: 'row', alignItems: 'center', gap: 5, minWidth: 59, minHeight: 44, justifyContent: 'center' },
  aspectLabel: { fontSize: 11, fontWeight: '700' },
  dock: { flexDirection: 'row', flexWrap: 'wrap', gap: 9, alignItems: 'center' },
  tools: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#32333C', paddingTop: 8 },
  hint: { fontSize: 11 },
});
