import { useCallback, useEffect, useRef, useState } from 'react';
import type { Video, AVPlaybackStatus } from 'expo-av';
import type { TrimRange } from '../../trimSession';

export function useStudioPlayback(range: TrimRange) {
  const player = useRef<Video>(null);
  const [position, setPosition] = useState(range.startMs);
  const [playing, setPlaying] = useState(false);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const loaded = useRef(false);
  const seekPending = useRef<number | null>(null);
  const seeking = useRef(false);
  const scrubTarget = useRef<number | null>(null);
  const atEnd = useRef(false);
  const positionMs = Math.max(range.startMs, Math.min(range.endMs, position));

  const { startMs, endMs } = range;
  const seek = useCallback(async (value: number) => {
    const target = Math.round(Math.max(startMs, Math.min(endMs, value)));
    scrubTarget.current = null;
    atEnd.current = false;
    setPosition(target);
    seekPending.current = target;
    // Multiple scrub events only queue the latest position, not one seek per frame.
    if (seeking.current || !player.current) return;
    seeking.current = true;
    try {
      while (seekPending.current !== null && player.current) {
        const next = seekPending.current;seekPending.current = null;
        await player.current.setStatusAsync({ positionMillis: next, shouldPlay: false });
      }
    } catch { setFailed(true); }
    finally { seeking.current = false; }
  }, [startMs, endMs]);
  function previewScrub(value: number) {
    const target = Math.round(Math.max(range.startMs, Math.min(range.endMs, value)));
    if (scrubTarget.current === null && playing) void player.current?.pauseAsync().catch(() => {});
    scrubTarget.current = target;
    setPosition(target);
  }
  function commitScrub() {
    if (scrubTarget.current !== null) void seek(scrubTarget.current);
  }
  useEffect(() => {
    atEnd.current = false;
    setPosition(range.startMs);
    if (loaded.current) void seek(range.startMs);
  }, [range.startMs, seek]);
  function onLoad(status: AVPlaybackStatus) {
    if (!status.isLoaded) return;
    loaded.current = true;
    // Initialize the trim position before a pending preview play can run.
    void seek(seekPending.current ?? range.startMs).then(() => setReady(true));
  }
  function onStatus(status: AVPlaybackStatus) {
    if (!status.isLoaded) return;
    if (atEnd.current) return;
    setPlaying(status.isPlaying);
    if (seeking.current || scrubTarget.current !== null) return;
    if (seekPending.current !== null) {
      void seek(seekPending.current);
      return;
    }
    if ((status.isPlaying && status.positionMillis >= range.endMs) || status.didJustFinish) {
      atEnd.current = true;
      setPosition(range.endMs);
      setPlaying(false);
      if (status.isPlaying) void player.current?.pauseAsync().catch(() => setFailed(true));
    } else setPosition(status.positionMillis);
  }
  async function playFrom(value = positionMs) {
    atEnd.current = false;
    try {
      await player.current?.setStatusAsync({
        positionMillis: value >= range.endMs ? range.startMs : Math.round(Math.max(range.startMs, value)),
        shouldPlay: true,
      });
    } catch { setFailed(true); }
  }
  async function toggle() {
    try {
      if (playing) await player.current?.pauseAsync();
      else await playFrom();
    } catch { setFailed(true); }
  }
  return { player, onLoad, onStatus, seek, previewScrub, commitScrub, toggle, playFrom, positionMs, playing, ready, failed, setFailed };
}
