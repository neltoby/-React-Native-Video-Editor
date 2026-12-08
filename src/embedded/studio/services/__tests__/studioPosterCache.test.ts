import { expect, it, jest } from '@jest/globals';
import { createStudioPosterCache } from '../studioPosterCache';

it('deduplicates local video thumbnail work and serializes new decodes', async () => {
  let finish!: (value: string) => void;
  const read = jest.fn<(uri: string) => Promise<string | null>>()
    .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
    .mockResolvedValueOnce('frame-b');
  const cache = createStudioPosterCache(read);
  const first = cache.get('file:///a.mp4');
  expect(cache.get('file:///a.mp4')).toBe(first);
  const second = cache.get('file:///b.mp4');
  await Promise.resolve();
  expect(read).toHaveBeenCalledTimes(1);
  finish('frame-a');
  await expect(first).resolves.toBe('frame-a');
  await expect(second).resolves.toBe('frame-b');
  expect(read).toHaveBeenCalledTimes(2);
  cache.dispose();
  await expect(cache.get('file:///c.mp4')).resolves.toBeNull();
});
