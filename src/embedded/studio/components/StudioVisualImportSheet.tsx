import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { StudioTheme } from '../services/studioPresentation';
import { StudioControl } from './StudioControl';

export function StudioVisualImportSheet({ theme, onClose, onChoose }: {
  theme: StudioTheme; onClose: () => void; onChoose: (newLane: boolean) => void;
}) {
  const insets = useSafeAreaInsets();
  return <View style={styles.backdrop} accessibilityViewIsModal>
    <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close media picker" />
    <View style={[styles.sheet, { backgroundColor: theme.surface, paddingBottom: insets.bottom + 14 }]}>
      <View style={[styles.handle, { backgroundColor: theme.muted }]} />
      <View style={styles.header}>
        <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>Add media</Text>
        <StudioControl icon="close-outline" label="Close media picker" onPress={onClose} theme={theme} />
      </View>
      {[false, true].map(newLane => <Pressable key={String(newLane)} accessibilityRole="button"
        style={[styles.option, { backgroundColor: theme.background }]} onPress={() => onChoose(newLane)}>
        <Text style={{ color: theme.text }}>{newLane ? 'Add to a new track' : 'Add to this track'}</Text>
        <Text style={{ color: theme.muted }}>Photos or videos</Text>
      </Pressable>)}
    </View>
  </View>;
}

const styles = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFillObject, justifyContent: 'flex-end', backgroundColor: '#08060DB3' },
  sheet: { padding: 16, gap: 8, borderTopLeftRadius: 23, borderTopRightRadius: 23 },
  handle: { width: 32, height: 4, borderRadius: 3, opacity: 0.65, alignSelf: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontSize: 19, fontWeight: '800' },
  option: { minHeight: 46, paddingHorizontal: 12, borderRadius: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
});
