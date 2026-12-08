import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import type { StudioTheme } from '../services/studioPresentation';

export type StudioIcon = keyof typeof Ionicons.glyphMap;

export function StudioControl({ icon, label, caption, onPress, disabled, selected, gradient, reflect, variant = 'bare', theme, testID }: {
  icon: StudioIcon; label: string; caption?: string; onPress: () => void;
  disabled?: boolean; selected?: boolean; gradient?: boolean; reflect?: boolean; variant?: 'bare' | 'glass' | 'tile' | 'primary';
  theme: StudioTheme; testID?: string;
}) {
  const color = selected ? theme.accent : theme.text;
  const content = <>
    <Ionicons name={icon} size={21} color={color} style={reflect ? styles.reflect : undefined} />
    {caption ? <Text numberOfLines={1} style={[styles.caption, { color }]}>{caption}</Text> : null}
  </>;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled, selected }}
      testID={testID} disabled={disabled} onPress={onPress}
      style={[styles.control, variant === 'bare' && styles.bare, disabled && styles.disabled]}>
      <View pointerEvents="none" style={[styles.clip, variant === 'primary' && styles.primary,
        { backgroundColor: variant === 'glass' ? '#1112179C' : variant === 'tile' ? theme.surface : 'transparent' }]}>
        {gradient || variant === 'primary' ? <LinearGradient pointerEvents="none" colors={theme.actionGradient} start={{ x: 0, y: 0.3 }} end={{ x: 1, y: 0.7 }} style={styles.gradient} /> : null}
        <View style={styles.fill}>{content}</View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  control: { width: 44, height: 44, flexShrink: 0 },
  bare: { width: 48 },
  disabled: { opacity: 0.55 },
  clip: { flex: 1, borderRadius: 10, overflow: 'hidden' },
  primary: { borderRadius: 12 },
  reflect: { transform: [{ scaleX: -1 }] },
  gradient: { ...StyleSheet.absoluteFillObject },
  fill: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3 },
  caption: { fontSize: 9, fontWeight: '700', textShadowColor: '#111217', textShadowRadius: 4 },
});
