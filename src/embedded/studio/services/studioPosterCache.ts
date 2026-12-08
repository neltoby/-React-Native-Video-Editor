type PosterReader = (uri: string) => Promise<string | null>;

/** Limit decoding to one local video at a time and share requests across timeline cells. */
export function createStudioPosterCache(read: PosterReader, limit = 32) {
  const entries = new Map<string, Promise<string | null>>();
  let queue = Promise.resolve();
  let disposed = false;
  return {
    get(uri: string) {
      if (disposed) return Promise.resolve(null);
      const previous = entries.get(uri);
      if (previous) {
        entries.delete(uri);
        entries.set(uri, previous);
        return previous;
      }
      const result = queue.then(() => disposed ? null : read(uri)).catch(() => null);
      queue = result.then(() => undefined);
      entries.set(uri, result);
      if (entries.size > limit) {
        const oldest = entries.keys().next();
        if (!oldest.done) entries.delete(oldest.value);
      }
      return result;
    },
    dispose() {
      disposed = true;
      entries.clear();
    },
  };
}
export type StudioPosterCache = ReturnType<typeof createStudioPosterCache>;
