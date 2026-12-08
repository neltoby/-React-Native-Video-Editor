import { expect, it, jest } from '@jest/globals';
import { prepareStudioVisuals } from '../studioVisualIntake';

it('keeps photos and videos in order and only probes videos', async () => {
  const inspect = jest.fn(async (_uri: string) => 8000);
  const clips = await prepareStudioVisuals([
    { uri: 'file:///a.jpg', kind: 'image', name: 'A' },
    { uri: 'file:///b.mp4', kind: 'video', name: 'B' },
  ], 5000, inspect, 2);
  expect(clips.map(({ name, range, lane }) => [name, range.endMs, lane])).toEqual([['A', 2000, 2], ['B', 5000, 2]]);
  expect(inspect.mock.calls).toEqual([['file:///b.mp4']]);
});
