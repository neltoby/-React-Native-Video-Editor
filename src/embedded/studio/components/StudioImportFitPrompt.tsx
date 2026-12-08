import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatStudioTime, type StudioTheme } from '../services/studioPresentation';
import { StudioControl } from './StudioControl';

export function StudioImportFitPrompt({ theme, limit, adjustsExisting, onCancel, onConfirm }: {
  theme: StudioTheme; limit: number; adjustsExisting: boolean; onCancel: () => void; onConfirm: () => void;
}) {
  const insets = useSafeAreaInsets();
  return <View style={styles.backdrop} accessibilityViewIsModal>
    <Pressable style={StyleSheet.absoluteFill} onPress={onCancel} accessibilityRole="button" accessibilityLabel="Keep current edit" />
    <View style={[styles.sheet, { backgroundColor: theme.surface, paddingBottom: insets.bottom + 14 }]}>
      <View style={styles.header}>
        <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>Fit clips to the reel?</Text>
        <StudioControl icon="close-outline" label="Keep current edit" theme={theme} onPress={onCancel} />
      </View>
      <Text style={{ color: theme.muted }}>
        This reel can run up to {formatStudioTime(limit, 0)}. {adjustsExisting
          ? 'Fitting will shorten clips already on your timeline as well as the new ones. Check the timing of added audio and captions afterward.'
          : 'Fitting will shorten only the new clips. Your existing edit will stay the same.'} Your original files won’t change.
      </Text>
      <Pressable accessibilityRole="button" onPress={onConfirm} style={[styles.button, { backgroundColor: theme.accent }]}>
        <Text style={{ color: theme.text, fontWeight: '700' }}>Fit and add clips</Text>
      </Pressable>
    </View>
  </View>;
}

const styles = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFillObject, justifyContent: 'flex-end', backgroundColor: '#08060DB3' },
  sheet: { padding: 16, borderTopLeftRadius: 23, borderTopRightRadius: 23, gap: 12 },
  header: { flexDirection: 'row', alignItems: 'center' },
  title: { flex: 1, fontSize: 19, fontWeight: '800' },
  button: { minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 10 },
});
