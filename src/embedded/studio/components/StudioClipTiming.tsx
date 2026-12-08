import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { TrimRange } from '../../trimSession';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatStudioTime, type StudioTheme } from '../services/studioPresentation';
import { StudioControl } from './StudioControl';

export function StudioClipTiming({ range, resize, theme, onClose, onAdjust }: {
  range: TrimRange; resize: (edge: 'start' | 'end', delta: number) => TrimRange; theme: StudioTheme;
  onClose: () => void; onAdjust: (edge: 'start' | 'end', delta: number) => void;
}) {
  const insets = useSafeAreaInsets();
  const duration = range.endMs - range.startMs;
  return <View style={styles.backdrop} accessibilityViewIsModal>
    <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close clip timing" />
    <View style={[styles.sheet, { backgroundColor: theme.surface, paddingBottom: insets.bottom + 14 }]}>
      <View style={styles.row}>
        <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>Clip timing</Text>
        <StudioControl icon="close-outline" label="Close clip timing" theme={theme} onPress={onClose} />
      </View>
      {(['start', 'end'] as const).map(edge => <View key={edge} style={styles.row}>
        <Text style={[styles.value, { color: theme.text }]}>
          {edge === 'start' ? 'In' : 'Out'} · {formatStudioTime(edge === 'start' ? range.startMs : range.endMs, 2)}
        </Text>
        {([-250, 250] as const).map(delta => {
          const next = resize(edge, delta);
          return <StudioControl key={delta} icon={delta < 0 ? 'remove' : 'add'} variant="tile" theme={theme}
            label={`Move ${edge} ${delta < 0 ? 'earlier' : 'later'} by 0.25 seconds`}
            disabled={next.startMs === range.startMs && next.endMs === range.endMs} onPress={() => onAdjust(edge, delta)} />;
        })}
      </View>)}
      <Text style={{ color: theme.muted }}>Duration · {formatStudioTime(duration, 2)}</Text>
    </View>
  </View>;
}

const styles = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFillObject, justifyContent: 'flex-end', backgroundColor: '#08060DB3' },
  sheet: { paddingHorizontal: 16, paddingTop: 12, gap: 8, borderTopLeftRadius: 23, borderTopRightRadius: 23 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { fontSize: 19, fontWeight: '800', flex: 1 },
  value: { flex: 1, fontVariant: ['tabular-nums'] },
});
