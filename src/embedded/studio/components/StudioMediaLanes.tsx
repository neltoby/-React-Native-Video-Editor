import { useMemo, useRef, useState } from 'react';
import { PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { StudioMediaTimeline } from '../services/studioMediaTimeline';
import type { StudioTheme } from '../services/studioPresentation';
import { scrubStudioPosition, STUDIO_MS_PER_POINT, STUDIO_PLAYHEAD_FRACTION, studioTimelineTicks } from '../services/studioTimeline';
import { buildStudioVisualLanes } from '../services/studioVisualLanes';
import { useStudioPosterCache } from '../hooks/useStudioPosterCache';
import { StudioVisualFilmstrip } from './StudioVisualFilmstrip';
import { visibleStudioCaptions } from '../services/studioCaptions';

export type StudioMediaSelection = { lane: 'visuals' | 'sounds'; index: number };
type Edge = 'start' | 'end';
type Props = {
  project: StudioMediaTimeline; duration: number; position: number; theme: StudioTheme;
  selected: StudioMediaSelection | undefined;
  onScrub: (position: number) => void;
  onSelect: (selection: StudioMediaSelection) => void;
  onAdjust: (selection: StudioMediaSelection, edge: Edge, amount: number) => void;
  onResizeState: (active: boolean) => void;
  disabled?: boolean;
  readVideoPoster?: (uri: string) => Promise<string | null>;
  onCaption?: (index?: number) => void;
  liveVoiceover?: { startMs: number; durationMs: number };
};
const edges = ['start', 'end'] as const;

function MediaGrip({ edge, label, extent, disabled, adjust, onResizeState }: {
  edge: Edge; label: string; extent: number; disabled: boolean;
  adjust: (amount: number) => void; onResizeState: (active: boolean) => void;
}) {
  const latest = useRef({ adjust, onResizeState, disabled });
  latest.current = { adjust, onResizeState, disabled };
  const [drag, setDrag] = useState(0);
  const pan = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => !latest.current.disabled,
    onMoveShouldSetPanResponder: () => !latest.current.disabled,
    onPanResponderGrant: () => latest.current.onResizeState(true),
    onPanResponderMove: (_, gesture) => setDrag(gesture.dx),
    onPanResponderRelease: (_, gesture) => {
      setDrag(0);
      latest.current.adjust(gesture.dx * STUDIO_MS_PER_POINT);
      latest.current.onResizeState(false);
    },
    onPanResponderTerminationRequest: () => false,
    onPanResponderTerminate: () => { setDrag(0);latest.current.onResizeState(false); },
  }), []);
  return (
    <View {...pan.panHandlers} accessible collapsable={false} accessibilityRole="adjustable" accessibilityLabel={`Trim ${edge}: ${label}`}
      testID={`studio-grip-${edge}`} accessibilityState={{ disabled }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={event => { if (!disabled) adjust(event.nativeEvent.actionName === 'increment' ? 250 : -250); }}
      style={[styles.grip, edge === 'start' ? styles.left : styles.right, { width: Math.min(26, extent / 2) }]}>
      <View pointerEvents="none" style={[styles.gripLine, { transform: [{ translateX: drag }] }]} />
    </View>
  );
}

export function StudioMediaLanes({ project, duration, position, theme, selected, onSelect, onAdjust, onScrub, onResizeState, onCaption, readVideoPoster, disabled = false, liveVoiceover }: Props) {
  const cache = useStudioPosterCache(readVideoPoster);
  const [width, setWidth] = useState(0);
  const [dragPosition, setDragPosition] = useState<number>();
  const resizeActive = useRef(false);
  const latest = useRef({ duration, position, onScrub, disabled });latest.current = { duration, position, onScrub, disabled };
  const scrub = useMemo(() => {
    let origin = 0;
    return PanResponder.create({
      onMoveShouldSetPanResponder: (_, gesture) => !latest.current.disabled && !resizeActive.current &&
        Math.abs(gesture.dx) > 5 && Math.abs(gesture.dx) > Math.abs(gesture.dy),
      onPanResponderGrant: () => { origin = latest.current.position; },
      onPanResponderMove: (_, gesture) => setDragPosition(scrubStudioPosition(origin, gesture.dx, 0, latest.current.duration)),
      onPanResponderRelease: (_, gesture) => {
        setDragPosition(undefined);
        latest.current.onScrub(scrubStudioPosition(origin, gesture.dx, 0, latest.current.duration));
      },
      onPanResponderTerminate: () => setDragPosition(undefined),
    });
  }, []);
  const head = width * STUDIO_PLAYHEAD_FRACTION;
  const visiblePosition = dragPosition ?? position;
  const offset = (time: number) => head + (time - visiblePosition) / STUDIO_MS_PER_POINT;
  const captions = useMemo(() => visibleStudioCaptions(project.captions ?? [], duration),
    [project.captions, duration]);
  const rows = useMemo(() => {
    const visuals = buildStudioVisualLanes(project.visuals);
    const sounds = project.sounds.map((clip, index) => ({
      clip, index, start: clip.atMs,
      length: Math.max(0, Math.min(clip.range.endMs - clip.range.startMs, duration - clip.atMs)),
    }));
    const lanes = [
      ...visuals.map(({ number, clips }) => ({
        title: `Visual track ${number}`,
        icon: 'film-outline' as const, lane: 'visuals' as const,
        color: '#4D356F', ink: '#CBB6EF', clips,
      })),
      { title: 'Sound', icon: 'musical-note-outline', lane: 'sounds', color: '#203B47', ink: '#8FD1E5', clips: sounds.filter(item => item.clip.kind === 'sound') },
      { title: 'Voiceover', icon: 'mic-outline', lane: 'sounds', color: '#50283B', ink: '#FFA5C0', clips: sounds.filter(item => item.clip.kind === 'voiceover') },
    ] as const;
    return lanes.map(row => {
      const ends: number[] = [];
      const items = [...row.clips].sort((a, b) => a.start - b.start).map(item => {
        let track = ends.findIndex(end => end <= item.start);
        if (track < 0) track = ends.length;
        ends[track] = item.start + item.length;
        return { ...item, track };
      });
      return { ...row, items, lanes: ends.length };
    });
  }, [project, duration]);
  return <View style={styles.timeline} {...scrub.panHandlers} onLayout={event => setWidth(Math.max(0, event.nativeEvent.layout.width - 36))}>
    <View style={[styles.row, styles.ruler]}>
      <View style={styles.rail} />
      <View style={styles.lane}>
        {studioTimelineTicks(visiblePosition, duration, width).map(tick => <Text key={tick}
          style={[styles.tick, { left: offset(tick), color: theme.muted }]}>{tick / 1000}s</Text>)}
      </View>
    </View>
    {rows.map(row => {
      return <View key={row.title} style={[styles.row, { height: Math.max(1, row.lanes) * 49 }]}>
        <View style={styles.rail}><Ionicons name={row.icon} size={17} color={row.ink} accessibilityLabel={row.title} /></View>
        <View style={styles.lane}>
          <View pointerEvents="none" style={styles.laneGuide} />
          {row.items.map(({ clip, index, start, length, track }) => {
            const left = offset(start);
            const extent = Math.max(12, length / STUDIO_MS_PER_POINT - 2);
            if (left + extent < -24 || left > width + 24) return null;
            const selection = { lane: row.lane, index };
            const active = selected?.lane === row.lane && selected.index === index;
            return <View key={`${clip.uri}:${index}`} style={[styles.segment, {
              left,
              top: track * 49 + 3, width: extent,
              backgroundColor: row.color, borderColor: active ? theme.text : 'transparent',
            }]}>
              <Pressable onPress={() => onSelect(selection)} accessibilityRole="button" accessibilityState={{ selected: active }}
                accessibilityLabel={`${clip.name}, ${(length / 1000).toFixed(1)} seconds`} style={styles.clip}>
                {clip.kind === 'video' || clip.kind === 'image'
                  ? <StudioVisualFilmstrip kind={clip.kind} uri={clip.uri} left={left} extent={extent} viewport={width} cache={cache} />
                  : <Text numberOfLines={1} style={[styles.label, { color: theme.text }]}>{clip.name}</Text>}
              </Pressable>
              {active ? edges.map(edge => <MediaGrip key={edge} edge={edge} label={clip.name} extent={extent} disabled={disabled}
                onResizeState={dragging => { resizeActive.current = dragging;onResizeState(dragging); }}
                adjust={amount => onAdjust(selection, edge, amount)} />) : null}
            </View>;
          })}
          {row.title === 'Voiceover' && liveVoiceover ? (() => {
            const left = offset(liveVoiceover.startMs);
            const extent = Math.max(12, liveVoiceover.durationMs / STUDIO_MS_PER_POINT);
            if (left + extent < -24 || left > width + 24) return null;
            return <View testID="studio-live-voiceover-segment" pointerEvents="none" style={[styles.segment, {
              left,
              top: 3,
              width: extent,
              backgroundColor: '#7A2347',
              borderColor: theme.danger,
            }]}>
              <View style={styles.clip}>
                <Text numberOfLines={1} style={[styles.label, { color: theme.text }]}>Recording…</Text>
              </View>
            </View>;
          })() : null}
        </View>
      </View>;
    })}
    {onCaption ? <View testID="studio-captions-track" style={[styles.row, { height: 44 }]}>
      <Pressable accessibilityRole="button" accessibilityLabel="Open captions track" disabled={disabled}
        onPress={() => onCaption()} style={styles.rail}>
        <Text style={styles.cc}>CC</Text>
      </Pressable>
      <View style={styles.lane}>
        {captions.length === 0 ? <Pressable accessibilityRole="button" disabled={disabled}
          onPress={() => onCaption()} style={styles.emptyCC}>
          <Text style={[styles.label, { color: theme.muted }]}>＋ Add captions</Text>
        </Pressable> : null}
        {captions.map((cue, index) => {
          const left = offset(cue.startMs);
          const extent = Math.max(16, (cue.endMs - cue.startMs) / STUDIO_MS_PER_POINT - 2);
          if (left + extent <= 0 || left >= width) return null;
          return <Pressable key={cue.startMs} accessibilityRole="button" accessibilityLabel={`Edit caption: ${cue.text}`}
            disabled={disabled} onPress={() => onCaption(index)}
            style={[styles.cue, { left, width: extent, opacity: project.captionsHidden ? 0.55 : 1 }]}>
            <Text numberOfLines={1} style={[styles.label, { color: theme.text }]}>{cue.text}</Text>
          </Pressable>;
        })}
      </View>
    </View> : null}
    <View pointerEvents="none" style={[styles.head, { left: 36 + head }]}><View style={styles.diamond} /></View>
  </View>;
}

const styles = StyleSheet.create({
  timeline: { backgroundColor: '#14151B', borderRadius: 12, overflow: 'hidden' },
  row: { flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#32333C' },
  ruler: { height: 24 },
  tick: { position: 'absolute', bottom: 4, fontSize: 10, paddingLeft: 3, borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: '#5A536B' },
  rail: { width: 36, alignItems: 'center', justifyContent: 'center', backgroundColor: '#1C1D25' },
  lane: { flex: 1, overflow: 'hidden' },
  laneGuide: { position: 'absolute', left: 0, right: 0, top: 24, borderTopWidth: StyleSheet.hairlineWidth, borderColor: '#46404E', borderStyle: 'dashed' },
  segment: { position: 'absolute', height: 44, borderWidth: 1, borderRadius: 8 },
  clip: { flex: 1, justifyContent: 'center', paddingHorizontal: 12 },
  label: { fontSize: 10, fontWeight: '700' },
  cue: { position: 'absolute', top: 4, height: 34, borderRadius: 6, paddingHorizontal: 5, justifyContent: 'center', backgroundColor: '#4C2B61' },
  cc: { fontSize: 12, fontWeight: '800', color: '#E6BEFF' },
  emptyCC: { flex: 1, paddingHorizontal: 10, justifyContent: 'center' },
  grip: { position: 'absolute', top: 0, bottom: 0, zIndex: 2, alignItems: 'center', justifyContent: 'center', backgroundColor: '#15111E96' },
  left: { left: 0 }, right: { right: 0 },
  gripLine: { width: 3, height: 18, borderRadius: 2, backgroundColor: '#FAF0FF' },
  head: { position: 'absolute', width: 1, top: 8, bottom: 3, backgroundColor: '#FAF0FF' },
  diamond: { width: 7, height: 7, marginLeft: -3, backgroundColor: '#FAF0FF', transform: [{ rotate: '45deg' }] },
});
