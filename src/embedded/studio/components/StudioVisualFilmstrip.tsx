import { memo } from 'react';
import { StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { useStudioVideoPoster } from '../hooks/useStudioPosterCache';
import type { StudioVisual } from '../services/studioMediaTimeline';
import type { StudioPosterCache } from '../services/studioPosterCache';
import { visibleStudioFilmstripTiles } from '../services/studioVisualLanes';

export const StudioVisualFilmstrip = memo(function StudioVisualFilmstrip({ kind, uri, left, extent, viewport, cache }: {
  kind: StudioVisual['kind']; uri: string; left: number; extent: number; viewport: number; cache?: StudioPosterCache;
}) {
  const poster = useStudioVideoPoster(cache, kind === 'video' ? uri : undefined);
  const image = kind === 'image' ? uri : poster;
  return <View pointerEvents="none" style={styles.strip} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
    {image ? visibleStudioFilmstripTiles(left, extent, viewport).map(tile =>
      <Image key={tile.offset} recyclingKey={image} source={image} contentFit="cover" transition={0}
        style={[styles.tile, { left: tile.offset, width: tile.width }]} />,
    ) : null}
    <View style={[styles.badge, { left: Math.max(4, -left + 4) }]}>
      <Ionicons name={kind === 'video' ? 'videocam-outline' : 'image-outline'} size={12} color="#F9FAF7" />
    </View>
  </View>;
});

const styles = StyleSheet.create({
  strip: { ...StyleSheet.absoluteFillObject, borderRadius: 7, overflow: 'hidden' },
  tile: { top: 0, bottom: 0, position: 'absolute', borderRightWidth: StyleSheet.hairlineWidth, borderColor: '#F9FAF749' },
  badge: { position: 'absolute', bottom: 3, backgroundColor: '#111217CB', borderRadius: 4, padding: 3 },
});
