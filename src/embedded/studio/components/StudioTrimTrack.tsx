import { useMemo, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Animated, PanResponder, StyleSheet, Text, View } from 'react-native';
import type { TrimRange } from '../../trimSession';
import type { StudioTheme } from '../services/studioPresentation';
import { scrubStudioPosition, STUDIO_MS_PER_POINT, STUDIO_PLAYHEAD_FRACTION, studioTimelineTicks } from '../services/studioTimeline';

type Props = {
  range: TrimRange; durationMs: number; theme: StudioTheme; positionMs: number;
  seek: (positionMs: number) => void;
  commitSeek: () => void;
  adjust: (origin: TrimRange, edge: 'start' | 'end', delta: number) => void;
};
const handles = ['start', 'end'] as const;
const lanes = [
  { name: 'Video track', icon: 'film-outline', height: 52 },
  { name: 'Text track', icon: 'text-outline', height: 47 },
  { name: 'Sound track', icon: 'musical-notes-outline', height: 47 },
  { name: 'Voiceover track', icon: 'mic-outline', height: 47 },
] as const;

export function StudioTrimTrack(props: Props) {
  const { range, durationMs, theme, positionMs, adjust } = props;
  const [width, setWidth] = useState(1);
  const [activeEdge, setActiveEdge] = useState<'start' | 'end' | null>(null);
  const dragDelta = useRef(new Animated.Value(0)).current;
  const latest = useRef(props);latest.current = props;
  const gestures = useMemo(() => {
    let scrubStart = 0;
    const scrub = PanResponder.create({
      onMoveShouldSetPanResponder: (_, gesture) => Math.abs(gesture.dx) > 5 && Math.abs(gesture.dx) > Math.abs(gesture.dy),
      onPanResponderGrant: () => { scrubStart = latest.current.positionMs; },
      onPanResponderMove: (_, gesture) => {
        const value = latest.current;
        value.seek(scrubStudioPosition(scrubStart, gesture.dx, value.range.startMs, value.range.endMs));
      },
      onPanResponderRelease: () => latest.current.commitSeek(),
      onPanResponderTerminate: () => latest.current.commitSeek(),
    });
    const makeHandle = (edge: 'start' | 'end') => {
      let start: TrimRange;
      return PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onPanResponderGrant: () => { start = latest.current.range;dragDelta.setValue(0);setActiveEdge(edge); },
        onPanResponderMove: (_, gesture) => dragDelta.setValue(gesture.dx),
        onPanResponderRelease: (_, gesture) => {
          latest.current.adjust(start, edge, gesture.dx * STUDIO_MS_PER_POINT);
          dragDelta.setValue(0);setActiveEdge(null);
        },
        onPanResponderTerminate: () => { dragDelta.setValue(0);setActiveEdge(null); },
      });
    };
    return { scrub, start: makeHandle('start'), end: makeHandle('end') };
  }, [dragDelta]);
  const head = width * STUDIO_PLAYHEAD_FRACTION;
  const offset = (time: number) => head + (time - positionMs) / STUDIO_MS_PER_POINT;
  const start = offset(range.startMs);
  const end = offset(range.endMs);
  return (
    <View style={styles.timeline}>
      <View style={styles.laneRail} pointerEvents="none">
        <View style={styles.ruler} />
        {lanes.map(lane => <View key={lane.name} style={[styles.laneIcon, { height: lane.height }]}>
          <Ionicons name={lane.icon} size={16} color={theme.muted} accessibilityLabel={lane.name} />
        </View>)}
      </View>
      <View style={styles.viewport} {...gestures.scrub.panHandlers} onLayout={event => setWidth(Math.max(1, event.nativeEvent.layout.width))}
        accessibilityLabel="Timeline. Drag the track to scrub and the video edges to trim.">
        <View style={styles.ruler}>
          {studioTimelineTicks(positionMs, durationMs, width).map(tick => <Text key={tick}
            style={[styles.tick, { color: theme.muted, left: offset(tick) }]}>{tick / 1000}s</Text>)}
        </View>
        <View style={styles.videoLane}>
          <View pointerEvents="none" style={[styles.segment, { left: start, width: Math.max(4, end - start), borderColor: theme.text, backgroundColor: theme.surface }]}>
            <View style={[styles.clipFill, { backgroundColor: theme.accent }]} />
            <Ionicons name="film-outline" size={13} color={theme.text} style={styles.clipIcon} />
          </View>
          {handles.map(edge => {
            const x = edge === 'start' ? start : end;
            const value = edge === 'start' ? range.startMs : range.endMs;
            if (x < 0 || x > width) return null;
            return <Animated.View key={edge} {...gestures[edge].panHandlers} accessible accessibilityRole="adjustable"
              accessibilityLabel={edge === 'start' ? 'Trim start' : 'Trim end'} accessibilityValue={{ text: `${(value / 1000).toFixed(2)} seconds` }}
              accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
              onAccessibilityAction={event => adjust(range, edge, event.nativeEvent.actionName === 'increment' ? 250 : -250)}
              style={[styles.handle, { left: x - 12 }, activeEdge === edge && { transform: [{ translateX: dragDelta }] }]}>
              <View style={[styles.grip, { backgroundColor: theme.text }]} />
            </Animated.View>;
          })}
        </View>
        {lanes.slice(1).map(lane => <View key={lane.name} style={[styles.empty, { height: lane.height }]} />)}
        <View pointerEvents="none" style={[styles.playhead, { left: head }]}><View style={styles.diamond} /></View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  timeline: { flexDirection: 'row', borderRadius: 12, backgroundColor: '#14151B', overflow: 'hidden' },
  viewport: { flex: 1, overflow: 'hidden', gap: 5, paddingBottom: 3 },
  laneRail: { width: 36, gap: 5, backgroundColor: '#1C1D25', zIndex: 1 },
  laneIcon: { alignItems: 'center', justifyContent: 'center' },
  ruler: { height: 23, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#32333C' },
  tick: { position: 'absolute', bottom: 3, paddingLeft: 3, borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: '#5A536B', fontSize: 10 },
  videoLane: { height: 52, overflow: 'hidden' },
  empty: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#282731' },
  segment: { position: 'absolute', top: 1, bottom: 1, borderWidth: 1, borderRadius: 8, overflow: 'hidden' },
  clipFill: { ...StyleSheet.absoluteFillObject, opacity: 0.26 },
  clipIcon: { position: 'absolute', left: 8, bottom: 6 },
  handle: { position: 'absolute', width: 24, top: 1, bottom: 1, alignItems: 'center', justifyContent: 'center' },
  grip: { width: 2, height: 13, borderRadius: 2 },
  playhead: { position: 'absolute', top: 9, bottom: 4, width: 2, backgroundColor: '#F9FAF7' },
  diamond: { width: 7, height: 7, marginLeft: -2.5, backgroundColor: '#F9FAF7', transform: [{ rotate: '45deg' }] },
});
