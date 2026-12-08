import { useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { useStudioCapture } from '../hooks/useStudioCapture';
import type { StudioTheme } from '../services/studioPresentation';
import { STUDIO_SPEEDS } from '../services/studioMediaTimeline';

export type StudioCaptureOption = 'timer' | 'grid' | 'speed' | 'remix' | 'camera';
type Capture = ReturnType<typeof useStudioCapture>;

export function StudioCaptureOptions({ option, onClose, theme, capture }: {
  option: StudioCaptureOption;
  onClose: () => void;
  theme: StudioTheme;
  capture: Pick<Capture, 'timer' | 'setTimer' | 'grid' | 'setGrid' | 'speed' | 'setSpeed' | 'stitchSource' | 'selectStitchSource' | 'clearStitch' | 'openTake' | 'retryCamera' | 'cameraStatus' | 'requestCamera' | 'fail'>;
}) {
  const insets = useSafeAreaInsets();
  const [custom, setCustom] = useState('');
  const valid = /^\d+$/.test(custom) && +custom >= 1 && +custom <= 30;
  const choices = option === 'camera' ? [
    { label: 'Open gallery', selected: false, select: () => { void capture.openTake(true); } },
    { label: capture.cameraStatus === 'permission' ? 'Allow camera' : 'Retry camera', selected: false, select: () => {
      if (capture.cameraStatus === 'permission') void capture.requestCamera().catch(capture.fail);
      else capture.retryCamera();
    } },
  ] : option === 'remix' ? [
    { label: capture.stitchSource ? 'Change source video' : 'Choose video to Stitch', selected: !!capture.stitchSource, select: () => { void capture.selectStitchSource(); } },
    ...(capture.stitchSource ? [{ label: 'Remove source', selected: false, select: capture.clearStitch }] : []),
  ] : option === 'speed' ? STUDIO_SPEEDS.map(rate => ({ label: `${rate}×`, selected: capture.speed === rate, select: () => capture.setSpeed(rate) }))
    : option === 'timer'
    ? [0, 3, 5, 10].map(value => ({
        label: value ? `${value} seconds` : 'Off',
        selected: capture.timer === value,
        select: () => capture.setTimer(value),
      }))
    : ([
        ['off', 'Off'], ['thirds', 'Rule of thirds'], ['crosshair', 'Center crosshair'],
      ] as const).map(([value, label]) => ({ label, selected: capture.grid === value, select: () => capture.setGrid(value) }));
  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.backdrop} accessibilityViewIsModal>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close options" />
        <View style={[styles.sheet, { backgroundColor: theme.surface, paddingBottom: insets.bottom + 14 }]}>
          <View style={[styles.handle, { backgroundColor: theme.muted }]} />
          <View style={styles.header}>
            <Text style={[styles.title, { color: theme.text }]} accessibilityRole="header">
              {{ timer: 'Recording timer', grid: 'Framing guides', speed: 'Recording speed', remix: 'Record with a source', camera: 'Camera unavailable' }[option]}
            </Text>
            <Pressable onPress={onClose} style={styles.close} accessibilityRole="button" accessibilityLabel="Close options">
              <Ionicons name="close-outline" size={22} color={theme.text} />
            </Pressable>
          </View>
          {option === 'camera' || option === 'remix' ? <Text style={{ color: theme.muted }}>
            {option === 'remix'
              ? 'Stitch opens with up to 3 seconds from a video you can share, then plays your reply.'
              : capture.cameraStatus === 'permission'
                ? 'Allow camera access to record, or choose a video from your gallery.'
                : 'The camera didn’t start. If you’re using the iPhone simulator, choose a gallery video instead.'}
          </Text> : null}
          {choices.map(choice => <Pressable key={choice.label} accessibilityRole="button" accessibilityState={{ selected: choice.selected }}
            onPress={() => { onClose(); choice.select(); }} style={[styles.choice, { borderColor: choice.selected ? theme.accent : '#FFFFFF1F' }]}>
            <Text style={{ color: theme.text }}>{choice.label}</Text>
            {choice.selected ? <Ionicons name="checkmark" color={theme.text} size={18} /> : null}
          </Pressable>)}
          {option === 'timer' ? <View style={styles.header}>
            <TextInput accessibilityLabel="Custom countdown in seconds" placeholder="Custom (1–30 seconds)"
              placeholderTextColor={theme.muted} maxLength={2} keyboardType="number-pad" value={custom} onChangeText={setCustom}
              style={[styles.input, { color: theme.text, backgroundColor: theme.background }]} />
            <Pressable disabled={!valid} accessibilityRole="button" accessibilityState={{ disabled: !valid }}
              onPress={() => { capture.setTimer(+custom);onClose(); }} style={[styles.apply, { backgroundColor: theme.accent, opacity: valid ? 1 : 0.5 }]}>
              <Text style={{ color: theme.text }}>Apply</Text>
            </Pressable>
          </View> : null}
        </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFillObject, justifyContent: 'flex-end', backgroundColor: '#08060DB3' },
  sheet: { padding: 16, borderTopLeftRadius: 23, borderTopRightRadius: 23, gap: 7 },
  handle: { alignSelf: 'center', width: 32, height: 4, borderRadius: 4, opacity: 0.55 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { flex: 1, fontSize: 19, fontWeight: '800' },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  choice: { minHeight: 48, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  input: { flex: 1, minHeight: 44, borderRadius: 8, paddingHorizontal: 10 },
  apply: { minHeight: 44, paddingHorizontal: 14, borderRadius: 8, justifyContent: 'center' },
});
