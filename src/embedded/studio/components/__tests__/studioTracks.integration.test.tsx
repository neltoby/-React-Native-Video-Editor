import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { StudioMediaLanes } from '../StudioMediaLanes';
import { StudioVoiceoverWaveform } from '../StudioVoiceoverWaveform';
import { resolveStudioTheme } from '../../services/studioPresentation';
import type { StudioMediaTimeline } from '../../services/studioMediaTimeline';
import { StudioDirectPreview } from '../StudioDirectPreview';

jest.mock('react-native', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const primitive = (name: string) => function Host(props: React.PropsWithChildren) {
    return React.createElement(name, props);
  };
  return {
    View: primitive('div'), Pressable: primitive('button'), Text: primitive('span'),
    StyleSheet: { create: (styles: object) => styles, hairlineWidth: 1 },
    PanResponder: { create: () => ({ panHandlers: {} }) },
  };
});
jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
jest.mock('../../hooks/useStudioPosterCache', () => ({ useStudioPosterCache: () => ({}) }));
jest.mock('../StudioVisualFilmstrip', () => ({ StudioVisualFilmstrip: () => null }));
jest.mock('../StudioControl', () => ({ StudioControl: () => null }));
jest.mock('expo-modules-core', () => ({
  requireNativeViewManager: () => {
    const react = jest.requireActual<typeof import('react')>('react');
    return (props: object) => react.createElement('native-preview', props);
  },
}));

const theme = resolveStudioTheme(undefined, 'editor');

it('sends Play straight to the native preview view and reads back its playhead', async () => {
  let root!: ReactTestRenderer;
  const onPosition = jest.fn();
  await act(async () => {
    root = TestRenderer.create(<StudioDirectPreview plan='{"version":1}' theme={theme}
      transport={{ id: 1, playing: true, positionMs: 12000 }} playing
      onPosition={onPosition} onToggle={jest.fn()} onFailure={jest.fn()} />);
  });
  const native = root.root.find(node => String(node.type) === 'native-preview');
  expect(JSON.parse(native.props.transport)).toEqual({ id: 1, playing: true, positionMs: 12000 });
  native.props.onProgress({ nativeEvent: { positionMs: 12500, playing: true } });
  expect(onPosition).toHaveBeenCalledWith(12500, true);
  expect(root.root.findAllByType('div').filter(node => node.props.testID === 'studio-direct-preview-black')).toHaveLength(0);
  await act(async () => {
    root.update(<StudioDirectPreview plan='{"version":1}' theme={theme}
      transport={{ id: 1, playing: true, positionMs: 12000 }} playing showBlack
      onPosition={onPosition} onToggle={jest.fn()} onFailure={jest.fn()} />);
  });
  expect(root.root.findAllByType('div').filter(node => node.props.testID === 'studio-direct-preview-black')).toHaveLength(1);
  await act(async () => root.unmount());
});

beforeEach(() => { Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true); });
afterEach(() => { Reflect.deleteProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT'); });

it('offers the CC lane before any cue exists and keeps hidden captions editable', async () => {
  let root!: ReactTestRenderer;
  const onCaption = jest.fn();
  const render = (project: StudioMediaTimeline) => <StudioMediaLanes project={project} duration={5000} position={0}
    theme={theme} selected={undefined} onCaption={onCaption}
    onSelect={jest.fn()} onAdjust={jest.fn()} onResizeState={jest.fn()} onScrub={jest.fn()} />;
  await act(async () => { root = TestRenderer.create(render({ visuals: [], sounds: [] })); });
  const ccLane = () => root.root.findAllByType('div').find(node => node.props.testID === 'studio-captions-track')!;
  expect(ccLane()).toBeDefined();
  ccLane().findAllByType('button')[0].props.onPress();
  expect(onCaption).toHaveBeenLastCalledWith();
  await act(async () => {
    root.root.findAllByType('div').find(node => node.props.onLayout)?.props.onLayout({ nativeEvent: { layout: { width: 360 } } });
  });
  await act(async () => root.update(render({
    visuals: [], sounds: [], captionsHidden: true, captions: [{ text: 'Caption cue', startMs: 0, endMs: 2000 }],
  })));
  ccLane().findAllByType('button').find(node => node.props.accessibilityLabel === 'Edit caption: Caption cue')!.props.onPress();
  expect(onCaption).toHaveBeenLastCalledWith(0);
  await act(async () => root.unmount());
});

it('updates the waveform from native levels and detaches on close', async () => {
  let root!: ReactTestRenderer;
  let receive!: (level: number) => void;
  const unsubscribe = jest.fn();
  await act(async () => {
    root = TestRenderer.create(<StudioVoiceoverWaveform theme={theme} subscribe={listener => {
      receive = listener;
      return unsubscribe;
    }} />);
  });
  await act(async () => { receive(0.25); receive(1); });
  const bars = root.root.findAllByType('div').filter(node => Array.isArray(node.props.style));
  expect(bars.at(-2)?.props.style.at(-1).height).toBe(8.5);
  expect(bars.at(-1)?.props.style.at(-1).height).toBe(28);
  await act(async () => root.unmount());
  expect(unsubscribe).toHaveBeenCalledTimes(1);
});

it('displays live recording progress relative to total video duration in the voiceover strip, including past video end', async () => {
  let root!: ReactTestRenderer;
  await act(async () => {
    root = TestRenderer.create(<StudioVoiceoverWaveform theme={theme} subscribe={() => () => {}} positionMs={2400} durationMs={15000} />);
  });
  expect(root.root.findByType('span').props.children).toBe('Recording · 0:02.4 / 0:15.0');
  await act(async () => {
    root.update(<StudioVoiceoverWaveform theme={theme} subscribe={() => () => {}} positionMs={18500} durationMs={15000} />);
  });
  expect(root.root.findByType('span').props.children).toBe('Recording · 0:18.5 / 0:15.0');
  await act(async () => root.unmount());
});

it('renders a live growing voiceover bar past the video track and keeps saved longer voiceovers full width', async () => {
  let root!: ReactTestRenderer;
  const project: StudioMediaTimeline = {
    visuals: [{ uri: 'file:///short.mp4', kind: 'video', name: 'Short clip', durationMs: 3000, range: { startMs: 0, endMs: 3000 } }],
    sounds: [{ uri: 'file:///voice.m4a', kind: 'voiceover', name: 'Voiceover', durationMs: 6000, atMs: 0, range: { startMs: 0, endMs: 6000 } }],
  };
  await act(async () => {
    root = TestRenderer.create(<StudioMediaLanes project={project} duration={6000} position={4500}
      theme={theme} selected={undefined} liveVoiceover={{ startMs: 0, durationMs: 4500 }}
      onSelect={jest.fn()} onAdjust={jest.fn()} onResizeState={jest.fn()} onScrub={jest.fn()} />);
  });
  await act(async () => {
    root.root.findAllByType('div').find(node => node.props.onLayout)?.props.onLayout({ nativeEvent: { layout: { width: 360 } } });
  });
  const liveBar = root.root.findAllByType('div').find(node => node.props.testID === 'studio-live-voiceover-segment');
  expect(liveBar).toBeDefined();
  const voiceoverButton = root.root.findAllByType('button').find(node => node.props.accessibilityLabel === 'Voiceover, 6.0 seconds');
  expect(voiceoverButton).toBeDefined();
  await act(async () => root.unmount());
});
