import React, { type ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import type { EditedClip, TrimExporter, TrimRange } from './trimSession';
import { useEmbeddedTrim } from './useEmbeddedTrim';

export type EmbeddedVideoEditorProps = {
  sourceUri: string;
  durationMs: number;
  maxDurationMs?: number;
  accentColor: string;
  exportClip: TrimExporter;
  onExport: (clip: EditedClip) => void;
  onCancel: () => void;
  renderPreview: (range: TrimRange, exporting: boolean) => ReactNode;
};

function time(ms: number) {
  return `${Math.floor(ms / 60_000)}:${(ms % 60_000 / 1000).toFixed(2).padStart(5, '0')}`;
}

export function EmbeddedVideoEditor(props: EmbeddedVideoEditorProps) {
  const trim = useEmbeddedTrim(props);
  return (
    <View style={styles.editor} testID="fork-video-editor">
      <View style={styles.header}>
        <Pressable accessibilityRole="button" disabled={trim.pending} onPress={() => { if (!trim.isExporting()) props.onCancel(); }} style={styles.action}>
          <Text style={styles.text}>Cancel</Text>
        </Pressable>
        <Text accessibilityRole="header" style={styles.title}>Trim video</Text>
        <Pressable testID="fork-video-export" accessibilityRole="button" accessibilityLabel="Use clip" accessibilityState={{ busy: trim.pending, disabled: trim.pending }}
          disabled={trim.pending} onPress={() => { void trim.submit(); }} style={[styles.action, { backgroundColor: props.accentColor }]}>
          {trim.pending ? <ActivityIndicator color="white" /> : <Text style={styles.text}>Use clip</Text>}
        </Pressable>
      </View>
      <View style={styles.preview}>{props.renderPreview(trim.range, trim.pending)}</View>
      <View style={styles.footer}>
        <View style={styles.track} accessible accessibilityLabel={`Selected ${time(trim.range.startMs)} to ${time(trim.range.endMs)}`}>
          <View style={[styles.segment, { backgroundColor: props.accentColor, left: `${trim.range.startMs / props.durationMs * 100}%`, width: `${(trim.range.endMs - trim.range.startMs) / props.durationMs * 100}%` }]} />
        </View>
        <View style={styles.bounds}>
          {(['start', 'end'] as const).map(edge => (
            <View key={edge} style={styles.bound}>
              <Text style={styles.text}>{edge === 'start' ? 'Start' : 'End'} · {time(edge === 'start' ? trim.range.startMs : trim.range.endMs)}</Text>
              <View style={styles.adjustments}>
                {([-250, 250] as const).map(delta => (
                  <Pressable key={delta} testID={`fork-trim-${edge}-${delta < 0 ? 'minus' : 'plus'}`} accessibilityRole="button"
                    accessibilityLabel={`${edge === 'start' ? 'Start' : 'End'} ${delta < 0 ? 'earlier' : 'later'} by a quarter second`}
                    disabled={trim.pending} onPress={() => trim.adjust(edge, delta)} style={styles.step}>
                    <Text style={styles.text}>{delta < 0 ? '−' : '+'}</Text>
                  </Pressable>
                ))}
              </View>
            </View>
          ))}
        </View>
        {trim.error ? <Text accessibilityRole="alert" style={styles.error}>{trim.error}</Text> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  editor: { flex: 1, backgroundColor: '#1C1C1E' },
  header: { padding: 12, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  action: { minWidth: 72, minHeight: 44, borderRadius: 10, paddingHorizontal: 10, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 17, fontWeight: '700', color: 'white', flexShrink: 1, textAlign: 'center' },
  text: { color: 'white', fontSize: 14, fontWeight: '600' },
  preview: { flex: 1, backgroundColor: 'black' },
  footer: { padding: 16, gap: 12, backgroundColor: '#2C2C2E' },
  track: { height: 8, borderRadius: 4, backgroundColor: '#515155', overflow: 'hidden' },
  segment: { position: 'absolute', top: 0, bottom: 0 },
  bounds: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  bound: { gap: 6 },
  adjustments: { flexDirection: 'row', gap: 8 },
  step: { width: 44, height: 44, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: '#424248' },
  error: { color: '#FF929D' },
});
