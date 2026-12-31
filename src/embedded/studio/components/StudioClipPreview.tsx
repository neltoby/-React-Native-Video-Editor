import { Ionicons } from '@expo/vector-icons';
import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { ResizeMode, Video } from 'expo-av';
import type { useStudioPlayback } from '../hooks/useStudioPlayback';
import type { StudioTheme } from '../services/studioPresentation';

export function StudioClipPreview({ uri, playback, theme, onPlay, disabled, muted = false, hidePlayOverlay = false, label = 'Video clip' }: {
  uri: string; playback: ReturnType<typeof useStudioPlayback>; theme: StudioTheme; label?: string; onPlay?: () => void; disabled?: boolean; muted?: boolean; hidePlayOverlay?: boolean;
}) {
  const source = useMemo(() => ({ uri }), [uri]);
  return (
    <View style={styles.preview}>
      {playback.failed ? <Text style={{ color: theme.danger, padding: 16 }} accessibilityRole="alert">Preview unavailable for this clip.</Text> : (
        <>
          <Video ref={playback.player} source={source} resizeMode={ResizeMode.CONTAIN} isMuted={muted} volume={muted ? 0 : 1.0}
            onError={() => playback.setFailed(true)} onLoad={playback.onLoad} onPlaybackStatusUpdate={playback.onStatus}
            progressUpdateIntervalMillis={100} style={styles.video} />
          <View pointerEvents="box-none" style={styles.overlay}>
            <Text style={[styles.tag, { color: theme.text }]} numberOfLines={1}>{label}</Text>
            {hidePlayOverlay ? null : <Pressable accessibilityRole="button" accessibilityLabel={playback.playing ? 'Pause preview' : 'Play preview'}
              disabled={disabled || (!playback.ready && !onPlay)} onPress={onPlay ?? (() => { void playback.toggle(); })} style={styles.play}>
              <Ionicons name={playback.playing ? 'pause' : 'play'} size={18} color={theme.text} />
            </Pressable>}
          </View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  preview: { flex: 1 },
  video: { ...StyleSheet.absoluteFillObject },
  overlay: { ...StyleSheet.absoluteFillObject, zIndex: 1, elevation: 1 },
  tag: { position: 'absolute', top: 10, left: 11, maxWidth: '82%', borderRadius: 6, backgroundColor: '#111217C9', paddingHorizontal: 9, paddingVertical: 6, fontSize: 11, fontWeight: '700' },
  play: { position: 'absolute', alignSelf: 'center', bottom: 12, width: 46, height: 46, borderRadius: 23, backgroundColor: '#111217D9', alignItems: 'center', justifyContent: 'center' },
});
