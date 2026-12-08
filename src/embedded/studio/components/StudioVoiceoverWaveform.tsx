import { memo, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { StudioTheme } from '../services/studioPresentation';
import { appendVoiceoverMeterSample, VOICEOVER_WAVEFORM_BARS } from '../services/voiceoverMeter';

type SubscribeMeter = (listener: (level: number) => void) => () => void;
const silence = Array.from({ length: VOICEOVER_WAVEFORM_BARS }, () => 0);

/** Meter updates stay inside this row; they never re-render the preview or media strips. */
export const StudioVoiceoverWaveform = memo(function StudioVoiceoverWaveform({
  subscribe, theme,
}: { subscribe: SubscribeMeter; theme: StudioTheme }) {
  const [samples, setSamples] = useState<readonly number[]>(silence);
  useEffect(() => subscribe(level => setSamples(previous => appendVoiceoverMeterSample(previous, level))), [subscribe]);

  return <View testID="studio-voiceover-waveform" style={[styles.row, { backgroundColor: theme.surface }]}>
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.wave}>
      {samples.map((level, index) => <View key={index} style={[styles.bar, {
        height: 2 + level * 26, backgroundColor: theme.danger,
      }]} />)}
    </View>
    <Text accessibilityLiveRegion="polite" style={[styles.label, { color: theme.text }]}>Recording voiceover</Text>
  </View>;
});

const styles = StyleSheet.create({
  row: { borderRadius: 10, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 10 },
  wave: { flex: 1, flexDirection: 'row', height: 32, alignItems: 'center', gap: 2 },
  bar: { flex: 1, borderRadius: 2 },
  label: { fontSize: 11, fontWeight: '700' },
});
