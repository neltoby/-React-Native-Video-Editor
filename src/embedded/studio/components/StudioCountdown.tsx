import { useEffect, useRef } from 'react';
import { Animated, AccessibilityInfo, StyleSheet, View } from 'react-native';
import type { StudioTheme } from '../services/studioPresentation';

export function StudioCountdown({ seconds, theme }: { seconds: number; theme: StudioTheme }) {
  const scale = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    let current = true;
    void AccessibilityInfo.isReduceMotionEnabled().then(reduced => {
      if (!current || reduced) return;
      scale.setValue(1.5);
      Animated.timing(scale, { toValue: 0.7, duration: 920, useNativeDriver: true }).start();
    }).catch(() => {});
    return () => { current = false; scale.stopAnimation(); };
  }, [scale, seconds]);
  return (
    <View pointerEvents="none" style={styles.center}>
      <Animated.Text accessibilityLiveRegion="polite" style={[styles.digits, { color: theme.text, transform: [{ scale }] }]}>{seconds}</Animated.Text>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { ...StyleSheet.absoluteFillObject, justifyContent: 'center', alignItems: 'center' },
  digits: { fontSize: 84, fontWeight: '800', textShadowColor: '#111217', textShadowRadius: 12 },
});
