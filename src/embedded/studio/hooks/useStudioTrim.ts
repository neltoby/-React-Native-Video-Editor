import { useEffect, useRef, useState } from 'react';
import { adjustTrim, finishTrim, initialTrimRange, type EditedClip, type TrimRange } from '../../trimSession';
import type { ForkEditorSession } from '../services/forkEditorSession';

export function resizeStudioTrim(durationMs: number, range: TrimRange, edge: 'start' | 'end', deltaMs: number, limit?: number) {
  const next = adjustTrim(durationMs, range, edge, Math.round(deltaMs));
  if (limit == null || next.endMs - next.startMs <= limit) return next;
  return edge === 'start' ? { ...next, startMs: next.endMs - limit } : { ...next, endMs: next.startMs + limit };
}

export function useStudioTrim(session: ForkEditorSession) {
  const [range, setRange] = useState(() => initialTrimRange(session.durationMs, session.maxDurationMs));
  const [status, setStatus] = useState<'editing' | 'exporting' | 'complete'>('editing');
  const [error, setError] = useState<string>();
  const lock = useRef(false);
  const mounted = useRef(true);
  const handoff = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; if (handoff.current) clearTimeout(handoff.current); };
  }, []);
  function adjust(origin: TrimRange, edge: 'start' | 'end', delta: number) {
    if (lock.current) return;
    setRange(resizeStudioTrim(session.durationMs, origin, edge, delta, session.maxDurationMs));
    setError(undefined);
  }
  async function submit() {
    if (lock.current) return;
    lock.current = true;setStatus('exporting');setError(undefined);
    try {
      const clip: EditedClip = await finishTrim(session.sourceUri, range, session.durationMs, session.exportClip, session.maxDurationMs);
      if (!mounted.current) return;
      setStatus('complete');
      handoff.current = setTimeout(() => session.finish(clip), 500);
    } catch (failure) {
      if (!mounted.current) return;
      setError(failure instanceof Error ? failure.message : 'Could not export this clip.');
      lock.current = false;setStatus('editing');
    }
  }
  return { range, status, error, adjust, submit };
}
