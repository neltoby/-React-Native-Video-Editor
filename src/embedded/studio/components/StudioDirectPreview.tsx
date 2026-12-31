import { memo, useMemo, type ComponentType } from 'react';
import { Image, StyleSheet, View, type ViewProps } from 'react-native';
import { requireNativeViewManager } from 'expo-modules-core';
import type { StudioTheme } from '../services/studioPresentation';
import { StudioControl } from './StudioControl';

export type StudioPreviewTransport = { id: number; playing: boolean; positionMs?: number };
type NativePlayerProps = ViewProps & {
  plan: string;
  transport: string;
  onProgress: (event: { nativeEvent: { positionMs: number; playing: boolean } }) => void;
  onFailure: () => void;
};
let playerView: ComponentType<NativePlayerProps> | undefined;

export const StudioDirectPreview = memo(function StudioDirectPreview({
  plan, transport, playing, theme, onPosition, onToggle, onFailure, photoUri, showBlack = false,
}: {
  plan: string; transport: StudioPreviewTransport; playing: boolean; theme: StudioTheme; photoUri?: string; showBlack?: boolean;
  onPosition: (position: number, playing: boolean) => void; onToggle: () => void; onFailure: () => void;
}) {
  const Player = playerView ??= requireNativeViewManager<NativePlayerProps>('PlaceVybesVideoEngine', 'StudioTimelinePlayerView');
  const command = useMemo(() => JSON.stringify(transport), [transport]);
  return <View style={styles.container}>
    <Player testID="studio-direct-preview" plan={plan} transport={command} style={StyleSheet.absoluteFill}
      onProgress={({ nativeEvent }) => onPosition(nativeEvent.positionMs, nativeEvent.playing)} onFailure={onFailure} />
    {photoUri && !showBlack ? <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Image source={{ uri: photoUri }} style={StyleSheet.absoluteFill} resizeMode="contain" />
    </View> : null}
    {showBlack ? <View testID="studio-direct-preview-black" pointerEvents="none" style={[StyleSheet.absoluteFill, styles.blackCover]} /> : null}
    <View style={styles.control}><StudioControl icon={playing ? 'pause' : 'play'} label={playing ? 'Pause preview' : 'Play preview'}
      theme={theme} variant="glass" onPress={onToggle} /></View>
  </View>;
});

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#000000' },
  blackCover: { backgroundColor: '#000000' },
  control: { position: 'absolute', bottom: 12, alignSelf: 'center' },
});
