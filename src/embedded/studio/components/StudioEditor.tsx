import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useEffect, useRef, useState } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { configureAudioMode } from '../services/audioMode';
import { useStudioPlayback } from '../hooks/useStudioPlayback';
import { useStudioTrim } from '../hooks/useStudioTrim';
import type { ForkEditorSession } from '../services/forkEditorSession';
import { formatStudioTime, resolveStudioTheme } from '../services/studioPresentation';
import { StudioClipPreview } from './StudioClipPreview';
import { StudioControl } from './StudioControl';
import { StudioTrimTrack } from './StudioTrimTrack';

export function StudioEditor({ session }: { session: ForkEditorSession }) {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const theme = resolveStudioTheme(session.presentation, 'editor');
  const trim = useStudioTrim(session);
  const playback = useStudioPlayback(trim.range);
  const size = useRef(1);
  const [failedSource, setFailedSource] = useState<string>();
  const [picking, setPicking] = useState(false);
  useEffect(() => { void configureAudioMode(); }, []);
  const busy = trim.status !== 'editing';
  const replace = () => Alert.alert('Replace video?', 'Choose a different clip. The current edit stays until the new video opens.', [
    { text: 'Keep video', style: 'cancel' },
    { text: 'Choose video', onPress: () => {
        setPicking(true);setFailedSource(undefined);
        void session.pickSource?.()
          .then(uri => uri ? session.openSource(uri) : undefined)
          .catch(() => setFailedSource('Could not open this video. Your edit is still here.'))
          .finally(() => setPicking(false));
      } },
  ]);
  const restart = () => Alert.alert('Start over?', 'Discard this edit and open the recording studio?', [
    { text: 'Keep editing', style: 'cancel' },
    { text: 'Start over', style: 'destructive', onPress: session.restartCapture },
  ]);
  return (
    <View testID="fork-video-editor" style={[styles.screen, {
      backgroundColor: theme.background, paddingTop: insets.top, paddingBottom: insets.bottom,
      paddingLeft: insets.left, paddingRight: insets.right,
    }]}>
      <View style={styles.header}>
        <StudioControl icon="chevron-back" label="Close video editor" onPress={session.cancel} disabled={busy} theme={theme} />
        <Text style={[styles.title, styles.headerTitle, { color: theme.text }]} accessibilityRole="header">{session.presentation?.title ?? 'Video Editor'}</Text>
        <StudioControl icon="checkmark" label={trim.error ? 'Retry export' : 'Export video'} variant="tile" gradient disabled={busy || picking}
          onPress={() => { void trim.submit(); }} theme={theme} testID="fork-video-export" />
      </View>
      <View style={[styles.preview, { height: Math.min(302, Math.max(190, height * 0.35)) }]}>
        {busy ? (
          <View style={styles.export} accessibilityRole="progressbar"
            accessibilityLabel={trim.status === 'complete' ? 'Export complete' : 'Exporting video'}>
            {trim.status === 'exporting' ? <ActivityIndicator color={theme.accent} /> : null}
            <Text accessibilityLiveRegion="polite" style={[styles.title, { color: theme.text }]}>
              {trim.status === 'complete' ? 'Export complete' : 'Exporting video…'}
            </Text>
          </View>
        ) : <StudioClipPreview uri={session.sourceUri} playback={playback} theme={theme} />}
      </View>
      {!busy ? <ScrollView style={styles.editorBody} contentContainerStyle={styles.tools} bounces={false}>
        <View style={styles.transport}>
          <Text style={[styles.digits, { color: theme.muted }]}>{formatStudioTime(playback.positionMs - trim.range.startMs)}</Text>
          <View accessible accessibilityRole="adjustable" accessibilityLabel="Timeline playhead"
            accessibilityValue={{ min: 0, max: trim.range.endMs - trim.range.startMs, now: playback.positionMs - trim.range.startMs }}
            accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
            onAccessibilityAction={e => { void playback.seek(playback.positionMs + (e.nativeEvent.actionName === 'increment' ? 1000 : -1000)); }}
            onLayout={e => { size.current = Math.max(1, e.nativeEvent.layout.width); }}
            onStartShouldSetResponder={() => true}
            onResponderGrant={e => playback.previewScrub(trim.range.startMs + e.nativeEvent.locationX / size.current * (trim.range.endMs - trim.range.startMs))}
            onResponderMove={e => playback.previewScrub(trim.range.startMs + e.nativeEvent.locationX / size.current * (trim.range.endMs - trim.range.startMs))}
            onResponderRelease={playback.commitScrub} onResponderTerminate={playback.commitScrub}
            style={styles.scrubber}>
            <View pointerEvents="none" style={[styles.scrubberLine, { backgroundColor: theme.surface }]}>
              <View style={[styles.scrubberFill, { backgroundColor: theme.accent,
                width: `${(playback.positionMs - trim.range.startMs) / (trim.range.endMs - trim.range.startMs) * 100}%` }]} />
            </View>
          </View>
          <Text style={[styles.digits, { color: theme.muted }]}>{formatStudioTime(trim.range.endMs - trim.range.startMs)}</Text>
        </View>
        <View style={styles.timelineHead}>
          <Text style={[styles.timeline, { color: theme.text }]}>Timeline</Text>
          <Text style={[styles.digits, { color: theme.muted }]}>1 clip</Text>
        </View>
        <StudioTrimTrack range={trim.range} durationMs={session.durationMs} theme={theme} adjust={trim.adjust}
          positionMs={playback.positionMs} seek={playback.previewScrub} commitSeek={playback.commitScrub} />
        <View style={styles.actions}>
          <StudioControl icon="add-outline" label="Move trim start later by a quarter second"
            onPress={() => trim.adjust(trim.range, 'start', 250)} theme={theme} testID="fork-trim-start-plus" />
          <StudioControl icon="remove-outline" label="Move trim end earlier by a quarter second"
            onPress={() => trim.adjust(trim.range, 'end', -250)} theme={theme} testID="fork-trim-end-minus" />
        </View>
        {trim.error || failedSource ? <Text accessibilityRole="alert" style={{ color: theme.danger }}>{trim.error || failedSource}</Text> : null}
        <View style={[styles.actions, styles.dock]}>
          {session.pickSource ? <StudioControl icon="images-outline" variant="tile" label="Replace video from gallery" theme={theme}
            disabled={picking} onPress={replace} /> : null}
          {session.presentation?.editorSlots?.tools?.({ theme, disabled: busy, sourceUri: session.sourceUri })}
        </View>
        <View style={styles.timelineHead}>
          <Text style={[styles.digits, { color: theme.muted }]}>{picking ? 'Opening video…' : 'Original framing'}</Text>
          {session.inspectSource ? <StudioControl icon="refresh-outline" label="Start over" disabled={picking} onPress={restart} theme={theme} /> : null}
        </View>
      </ScrollView> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingBottom: 9 },
  headerTitle: { flex: 1 },
  title: { flexShrink: 1, flexGrow: 1, textAlign: 'center', fontSize: 17, fontWeight: '800' },
  preview: { marginHorizontal: 14, borderRadius: 15, overflow: 'hidden', backgroundColor: '#0B0C11' },
  export: { flex: 1, gap: 12, justifyContent: 'center', alignItems: 'center' },
  editorBody: { flex: 1 },
  tools: { paddingHorizontal: 14, gap: 8 },
  transport: { minHeight: 38, flexDirection: 'row', alignItems: 'center', gap: 10 },
  scrubber: { flex: 1, height: 38, justifyContent: 'center' },
  scrubberLine: { height: 4, borderRadius: 4 },
  scrubberFill: { height: 4, borderRadius: 4 },
  digits: { fontSize: 11, fontWeight: '600', fontVariant: ['tabular-nums'] },
  timelineHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  timeline: { fontSize: 14, fontWeight: '800' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  dock: { paddingTop: 9, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#32333C' },
});
