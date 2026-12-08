import { useEffect, useState } from 'react';

/** Silent photo-only edits need a project clock, not a video encoder. */
export function useStudioPhotoPreview(active: boolean, duration: number, onPosition: (value: number) => void) {
  const [run, setRun] = useState<{ at: number; from: number }>();
  useEffect(() => {
    if (!active) { setRun(undefined); return; }
    if (!run) return;
    const timer = setInterval(() => {
      const time = Math.min(duration, run.from + Math.max(0, Date.now() - run.at));
      onPosition(time);
      if (time >= duration) setRun(undefined);
    }, 50);
    return () => clearInterval(timer);
  }, [active, duration, onPosition, run]);
  return {
    playing: active && !!run,
    play: (from: number) => setRun({ from, at: Date.now() }),
    pause: () => setRun(undefined),
  };
}
