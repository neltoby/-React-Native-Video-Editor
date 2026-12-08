import { StyleSheet, View } from 'react-native';
import type { StudioTheme } from '../services/studioPresentation';
import { StudioControl } from './StudioControl';
import type { StudioMediaSelection } from './StudioMediaLanes';

type Edge = 'start' | 'end';

export function StudioTimelineActions({ item, clipCount, busy, theme, onTrim, onMove, onOffset, onRemove, onTiming }: {
  item: StudioMediaSelection; clipCount: number; busy: boolean; theme: StudioTheme;
  onTrim: (edge: Edge, delta: number) => void;
  onMove: (direction: -1 | 1) => void;
  onOffset: (delta: number) => void;
  onRemove: () => void;
  onTiming: () => void;
}) {
  const visual = item.lane === 'visuals';
  return <View style={styles.row} accessibilityLabel="Selected clip tools">
    {visual ? <>
      <StudioControl icon="arrow-back-outline" label="Move clip earlier" theme={theme}
        disabled={busy || item.index === 0} onPress={() => onMove(-1)} />
      <StudioControl icon="arrow-forward-outline" label="Move clip later" theme={theme}
        disabled={busy || item.index === clipCount - 1} onPress={() => onMove(1)} />
    </> : <>
      <StudioControl icon="arrow-back-outline" label="Move sound half a second earlier" theme={theme}
        disabled={busy} onPress={() => onOffset(-500)} />
      <StudioControl icon="arrow-forward-outline" label="Move sound half a second later" theme={theme}
        disabled={busy} onPress={() => onOffset(500)} />
    </>}
    <StudioControl icon="cut-outline" label="Trim the first half second" theme={theme}
      disabled={busy} testID="fork-trim-start-plus" onPress={() => onTrim('start', 500)} />
    <StudioControl icon="cut-outline" reflect label="Trim the last half second" theme={theme}
      disabled={busy} testID="fork-trim-end-minus" onPress={() => onTrim('end', -500)} />
    <StudioControl icon="time-outline" label="Adjust clip timing" theme={theme} disabled={busy} onPress={onTiming} />
    <StudioControl icon="trash-outline" label="Remove selected item" theme={theme} disabled={busy || (visual && clipCount === 1)}
      onPress={onRemove} />
  </View>;
}

const styles = StyleSheet.create({
  row: { minHeight: 47, flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
});
