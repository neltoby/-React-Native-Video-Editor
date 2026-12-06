import { useEffect, useRef, useState } from 'react';
import { adjustTrim, finishTrim, initialTrimRange, type EditedClip, type TrimExporter } from './trimSession';

export function useEmbeddedTrim({ sourceUri, durationMs, maxDurationMs, exportClip, onExport }:
  { sourceUri: string; durationMs: number; maxDurationMs?: number; exportClip: TrimExporter; onExport: (clip: EditedClip) => void }) {
  const [range, setRange] = useState(() => initialTrimRange(durationMs, maxDurationMs));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const busy = useRef(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  function adjust(edge: 'start' | 'end', deltaMs: number) {
    if (busy.current) return;
    setRange(previous => adjustTrim(durationMs, previous, edge, deltaMs));
    setError(undefined);
  }

  async function submit() {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setError(undefined);
    try {
      const clip = await finishTrim(sourceUri, range, durationMs, exportClip, maxDurationMs);
      if (mounted.current) onExport(clip);
    } catch (failure) {
      if (mounted.current) setError(failure instanceof Error ? failure.message : 'Could not export this clip.');
    } finally {
      busy.current = false;
      if (mounted.current) setPending(false);
    }
  }

  return { range, pending, error, adjust, submit, isExporting: () => busy.current };
}
