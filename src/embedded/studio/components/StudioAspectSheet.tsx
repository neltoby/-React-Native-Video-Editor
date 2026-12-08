import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { StudioAspect } from '../services/studioMediaTimeline';
import type { StudioTheme } from '../services/studioPresentation';
import { StudioControl } from './StudioControl';

const names: Record<StudioAspect, string> = { '9:16': 'Full-screen vertical', '4:5': 'Portrait', '1:1': 'Square', '16:9': 'Landscape' };

export function StudioAspectSheet({ options, value, theme, onChoose, onClose }: {
  options: readonly StudioAspect[]; value: StudioAspect; theme: StudioTheme;
  onChoose: (aspect: StudioAspect) => void; onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  return <View style={styles.backdrop} accessibilityViewIsModal>
    <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close aspect ratio picker" />
    <View style={[styles.sheet, { backgroundColor: theme.surface, paddingBottom: insets.bottom + 14 }]}>
      <View style={[styles.handle, { backgroundColor: theme.muted }]} />
      <View style={styles.header}>
        <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>Aspect ratio</Text>
        <StudioControl icon="close-outline" label="Close" theme={theme} onPress={onClose} />
      </View>
      <View style={styles.choices}>
        {options.map(ratio => {
          const [w, h] = ratio.split(':').map(Number), size = 24 / Math.max(w, h);
          const selected = value === ratio;
          return <Pressable key={ratio} accessibilityRole="button" accessibilityState={{ selected }}
            onPress={() => onChoose(ratio)} style={[styles.choice, { borderColor: selected ? theme.accent : '#FFFFFF24',
              backgroundColor: selected ? theme.accent : theme.background }]}>
            <View style={{ width: w * size, height: h * size, borderWidth: 1.5, borderRadius: 3, borderColor: theme.text }} />
            <Text numberOfLines={1} style={[styles.label, { color: theme.text }]}>{names[ratio]}</Text>
            <Text style={[styles.detail, { color: theme.text }]}>{ratio}</Text>
          </Pressable>;
        })}
      </View>
    </View>
  </View>;
}

const styles = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFillObject, justifyContent: 'flex-end', backgroundColor: '#08060DB3' },
  sheet: { paddingHorizontal: 16, paddingTop: 14, borderTopLeftRadius: 23, borderTopRightRadius: 23, gap: 7 },
  handle: { alignSelf: 'center', width: 32, height: 4, borderRadius: 4, opacity: 0.6 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontSize: 19, fontWeight: '800' },
  choices: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 8 },
  choice: { width: '49%', minHeight: 88, gap: 5, justifyContent: 'center', alignItems: 'center', borderRadius: 10, borderWidth: 1, paddingHorizontal: 4 },
  label: { fontWeight: '700', fontSize: 12 },
  detail: { fontSize: 11 },
});
