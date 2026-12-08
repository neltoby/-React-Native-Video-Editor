import React, { useEffect, useState } from 'react';
import { Button, Modal, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import {
  getForkNativeEngine, presentForkCapture, registerForkEditorPresenter,
  STUDIO_ASPECTS, type ForkStudioSession,
} from './studio';
import { pickTimelineVisuals } from './studio-media';
import { StudioCapture, StudioEditor, StudioMediaEditor } from './studio-ui';

export default function App() {
  const [session, setSession] = useState<ForkStudioSession | null>(null);
  const [backRequest, setBackRequest] = useState(0);
  const [message, setMessage] = useState('');
  const [opening, setOpening] = useState(false);
  useEffect(() => registerForkEditorPresenter(setSession), []);

  async function openStudio() {
    const engine = getForkNativeEngine();
    if (!engine) {
      setMessage('Install the Expo development build to open the native editor.');
      return;
    }
    setOpening(true);
    setMessage('');
    setBackRequest(0);
    try {
      const result = await presentForkCapture({
        inspectSource: async uri => (await engine.inspectClipAsync(uri)).durationMs,
        pickVisuals: pickTimelineVisuals,
        exportClip: request => engine.exportTrimAsync(request.sourceUri, request.startMs, request.endMs),
        renderTimeline: engine.exportTimelineAsync
          ? plan => engine.exportTimelineAsync!(JSON.stringify(plan)) : undefined,
        aspectOptions: engine.supportsTimelineAspectRatio?.() ? STUDIO_ASPECTS : undefined,
        supportsCaptions: engine.supportsTimelineCaptions?.() === true,
        supportsDirectPreview: engine.supportsDirectTimelinePreview?.() === true,
        supportsPhotoAudioPreview: engine.supportsPhotoAudioPreview?.() === true,
        transcribeAudio: engine.supportsTimelineTranscription?.()
          ? engine.transcribeTimelineAudioAsync?.bind(engine) : undefined,
      });
      setMessage(`Exported ${result.durationMs} ms to ${result.uri}`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not open the editor.');
    } finally {
      setOpening(false);
    }
  }

  return (
    <SafeAreaProvider>
      <View style={styles.page}>
        <Text style={styles.title}>Video Editor</Text>
        <Button title="Open editor" onPress={openStudio} disabled={opening} />
        <Text accessibilityLiveRegion="polite">{message}</Text>
      </View>
      {session && (
        <Modal visible presentationStyle="fullScreen" onRequestClose={() => {
          if (session.stage === 'capture') setBackRequest(value => value + 1);
          else if (!session.isExporting()) session.cancel();
        }}>
          <SafeAreaProvider>
            {session.stage === 'capture' ? <StudioCapture session={session} backRequest={backRequest} />
              : session.exportTimeline ? <StudioMediaEditor key={session.sourceUri} session={session} />
              : <StudioEditor key={session.sourceUri} session={session} />}
          </SafeAreaProvider>
        </Modal>
      )}
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, justifyContent: 'center', gap: 16, padding: 24 },
  title: { fontSize: 26, fontWeight: '700' },
});
