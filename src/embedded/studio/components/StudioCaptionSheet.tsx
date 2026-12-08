import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { STUDIO_CAPTION_TEXT_LIMIT, type StudioCaption } from '../services/studioCaptions';
import { formatStudioTime, type StudioTheme } from '../services/studioPresentation';
import { StudioControl } from './StudioControl';

export function StudioCaptionSheet({ theme, cues, hidden, position, duration, sourceName, busy, issue, autoAvailable, initialIndex, onClose, onSave, onRemove, onGenerate, onToggle }: {
  theme: StudioTheme; cues: readonly StudioCaption[]; hidden: boolean; position: number; duration: number;
  sourceName?: string; busy: boolean; issue?: string; initialIndex?: number; onClose: () => void;
  autoAvailable: boolean;
  onSave: (cue: StudioCaption, index?: number) => void; onRemove: (index: number) => void;
  onGenerate?: () => void; onToggle: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [edit, setEdit] = useState<{ index?: number; text: string; start: string; end: string } | undefined>(() => {
    if (initialIndex === undefined || !cues[initialIndex]) return undefined;
    const cue = cues[initialIndex];
    return { index: initialIndex, text: cue.text, start: (cue.startMs / 1000).toFixed(3), end: (cue.endMs / 1000).toFixed(3) };
  });
  const [error, setError] = useState<string>();
  function showEditor(cue?: StudioCaption, index?: number) {
    const start = cue?.startMs ?? Math.max(0, Math.min(position, duration - 250));
    const end = cue?.endMs ?? Math.min(duration, start + 2000);
    setError(undefined);
    setEdit({ index, text: cue?.text ?? '', start: (start / 1000).toFixed(3), end: (end / 1000).toFixed(3) });
  }
  return <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.backdrop} accessibilityViewIsModal>
    <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close captions" />
    <View style={[styles.sheet, { backgroundColor: theme.surface, paddingBottom: insets.bottom + 12 }]}>
      <View style={[styles.handle, { backgroundColor: theme.muted }]} />
      <View style={styles.row}>
        {edit ? <StudioControl icon="chevron-back" label="Back to captions" theme={theme} onPress={() => setEdit(undefined)} /> : null}
        <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>{edit ? 'Edit caption' : 'Captions'}</Text>
        <StudioControl icon="close-outline" label="Close captions" theme={theme} onPress={onClose} />
      </View>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.body}>
        {edit ? <>
          <TextInput accessibilityLabel="Caption text" placeholder="Type what viewers should read" placeholderTextColor={theme.muted}
            multiline maxLength={STUDIO_CAPTION_TEXT_LIMIT} value={edit.text}
            onChangeText={text => setEdit({ ...edit, text })} style={[styles.input, styles.caption, { color: theme.text, backgroundColor: theme.background }]} />
          <View style={styles.row}>
            {(['start', 'end'] as const).map(key => <View key={key} style={styles.field}>
              <Text style={{ color: theme.muted }}>{key === 'start' ? 'Start (seconds)' : 'End (seconds)'}</Text>
              <TextInput accessibilityLabel={key === 'start' ? 'Start seconds' : 'End seconds'} keyboardType="decimal-pad"
                value={edit[key]} onChangeText={value => setEdit({ ...edit, [key]: value })}
                style={[styles.input, { color: theme.text, backgroundColor: theme.background }]} />
            </View>)}
          </View>
          <Pressable accessibilityRole="button" style={[styles.action, { backgroundColor: theme.accent }]}
            onPress={() => {
              try {
                if (!edit.start.trim() || !edit.end.trim()) throw new Error('Enter both start and end times.');
                onSave({ text: edit.text, startMs: Number(edit.start.replace(',', '.')) * 1000, endMs: Number(edit.end.replace(',', '.')) * 1000 }, edit.index);
                setEdit(undefined);
              } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not save caption.'); }
            }}>
            <Text style={{ color: theme.text }}>Save caption</Text>
          </Pressable>
          {edit.index !== undefined ? <Pressable accessibilityRole="button" style={styles.action} onPress={() => {
            if (edit.index !== undefined) onRemove(edit.index);
            setEdit(undefined);
          }}><Text style={{ color: theme.danger }}>Remove caption</Text></Pressable> : null}
        </> : <>
          {onGenerate && sourceName ? <Pressable accessibilityRole="button" disabled={busy}
            style={[styles.action, { backgroundColor: theme.background }]} onPress={onGenerate}>
            <Text numberOfLines={1} style={{ color: theme.text }}>{busy ? 'Generating captions…' : `Generate from ${sourceName}`}</Text>
          </Pressable> : <Text style={{ color: theme.muted }}>{autoAvailable
            ? 'Select a video or audio clip first.'
            : 'Automatic captions aren’t available on this device. You can add them manually.'}</Text>}
          <Pressable accessibilityRole="button" disabled={busy} style={[styles.action, { backgroundColor: theme.background }]}
            onPress={() => showEditor()}><Text style={{ color: theme.text }}>Add caption manually</Text></Pressable>
          {cues.length ? <Pressable accessibilityRole="switch" accessibilityState={{ checked: !hidden }}
            disabled={busy} style={styles.action} onPress={onToggle}>
            <Text style={{ color: theme.text }}>{hidden ? 'Show captions' : 'Hide captions'}</Text>
          </Pressable> : null}
          {cues.map((cue, index) => <Pressable key={cue.startMs} accessibilityRole="button" disabled={busy}
            style={[styles.action, { backgroundColor: theme.background }]} onPress={() => showEditor(cue, index)}>
            <Text numberOfLines={2} style={{ color: theme.text }}>{cue.text}</Text>
            <Text style={{ color: theme.muted }}>{formatStudioTime(cue.startMs)}–{formatStudioTime(cue.endMs)}</Text>
          </Pressable>)}
        </>}
        {error || issue ? <Text accessibilityRole="alert" style={{ color: theme.danger }}>{error || issue}</Text> : null}
      </ScrollView>
    </View>
  </KeyboardAvoidingView>;
}

const styles = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFillObject, justifyContent: 'flex-end', backgroundColor: '#08060DB3' },
  sheet: { maxHeight: '75%', paddingHorizontal: 16, paddingTop: 12, borderTopLeftRadius: 23, borderTopRightRadius: 23 },
  handle: { alignSelf: 'center', width: 32, height: 4, borderRadius: 3, opacity: 0.6 },
  body: { gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { flex: 1, fontSize: 19, fontWeight: '800' },
  action: { minHeight: 44, justifyContent: 'center', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8, gap: 4 },
  field: { flex: 1, gap: 4 },
  input: { minHeight: 44, padding: 10, borderRadius: 8 },
  caption: { minHeight: 74, textAlignVertical: 'top' },
});
