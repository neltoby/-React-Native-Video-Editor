import { useEffect, useState } from 'react';
import { createStudioPosterCache, type StudioPosterCache } from '../services/studioPosterCache';

const noPoster = async () => null;

export function useStudioPosterCache(readVideoPoster = noPoster as (uri: string) => Promise<string | null>) {
  const [cache, setCache] = useState<StudioPosterCache>();
  useEffect(() => {
    const sessionCache = createStudioPosterCache(readVideoPoster);
    setCache(sessionCache);
    return () => sessionCache.dispose();
  }, [readVideoPoster]);
  return cache;
}

export function useStudioVideoPoster(cache: StudioPosterCache | undefined, uri: string | undefined) {
  const [poster, setPoster] = useState<{ uri: string; image: string | null }>();
  useEffect(() => {
    if (!uri || !cache) return;
    let active = true;
    void cache.get(uri).then(image => { if (active) setPoster({ uri, image }); });
    return () => { active = false; };
  }, [cache, uri]);
  return poster && poster.uri === uri ? poster.image : undefined;
}
