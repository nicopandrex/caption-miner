// The video player behind the captions, in one of two forms with the same
// controls:
//   embed: YouTube's IFrame player. A sealed cross-origin frame: we can
//          play/pause/seek it and ask the time, nothing more.
//   local: an ordinary <video> playing a copy the server downloaded with
//          yt-dlp. Used for videos whose owners block embedding (or when the
//          user prefers it: no ads, works offline once downloaded).
// Either way, captions are drawn by the app and timed by polling the time.

import { useEffect, useRef, useState } from 'react';
import type { PlayerMode } from './types';

declare global {
  interface Window {
    YT?: any;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let apiPromise: Promise<any> | null = null;
function loadApi(): Promise<any> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  apiPromise ??= new Promise((resolve, reject) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prev?.();
      resolve(window.YT);
    };
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.onerror = () => {
      apiPromise = null;
      reject(new Error('Could not load the YouTube player'));
    };
    document.head.appendChild(s);
  });
  return apiPromise;
}

export interface PlayerApi {
  play(): void;
  pause(): void;
  seek(sec: number): void;
  time(): number;
  setRate(r: number): void;
}

interface Backend {
  play(): void;
  pause(): void;
  seek(sec: number): void;
  time(): number | undefined;
  setRate(r: number): void;
  destroy(): void;
}

export interface PlayerState {
  ready: boolean;
  /** Set when the player can't play this video. */
  error: string | null;
  /** True when the error is YouTube refusing to embed (local mode can help). */
  embedBlocked: boolean;
  /** Local mode, while the server downloads the video. */
  preparing: { phase: string; progress: number } | null;
}

/**
 * Mounts a player into the element behind `ref` and polls its time.
 * Changing `videoId` or `mode` rebuilds the player, resuming from the
 * current position.
 */
export function useVideoPlayer(videoId: string, mode: PlayerMode, startAt = 0) {
  const ref = useRef<HTMLDivElement>(null);
  const backend = useRef<Backend | null>(null);
  const [st, setSt] = useState<PlayerState>({ ready: false, error: null, embedBlocked: false, preparing: null });
  const [time, setTime] = useState(startAt);
  const [playing, setPlaying] = useState(false);
  const timeRef = useRef(startAt);
  timeRef.current = time;
  const rate = useRef(1);

  useEffect(() => {
    let cancelled = false;
    let timer = 0;
    const resumeAt = timeRef.current || startAt;
    setSt({ ready: false, error: null, embedBlocked: false, preparing: null });
    setPlaying(false);
    const fail = (error: string, embedBlocked = false) => !cancelled && setSt((s) => ({ ...s, error, embedBlocked, preparing: null }));
    const startPolling = () => {
      timer = window.setInterval(() => {
        const t = backend.current?.time();
        if (typeof t === 'number') setTime(t);
      }, 150);
    };

    if (mode === 'embed') {
      loadApi()
        .then((YT) => {
          if (cancelled || !ref.current) return;
          // The API replaces the target node with an iframe; give it a child
          // to replace so React's own node stays put.
          const target = document.createElement('div');
          ref.current.replaceChildren(target);
          const p = new YT.Player(target, {
            videoId,
            width: '100%',
            height: '100%',
            playerVars: { playsinline: 1, rel: 0, modestbranding: 1, iv_load_policy: 3, cc_load_policy: 0, start: Math.floor(resumeAt), origin: location.origin },
            events: {
              onReady: () => !cancelled && setSt((s) => ({ ...s, ready: true })),
              onStateChange: (e: any) => setPlaying(e.data === YT.PlayerState.PLAYING || e.data === YT.PlayerState.BUFFERING),
              // 101/150/152: embedding refused, by the video's owner or by
              // YouTube itself. 100: removed/private.
              onError: (e: any) =>
                e.data === 100
                  ? fail('This video was removed or is private.')
                  : e.data === 101 || e.data === 150 || e.data === 152
                    ? fail("YouTube won't play this video inside other apps.", true)
                    : fail(`The YouTube player reported an error (${e.data}).`, true),
            },
          });
          backend.current = {
            play: () => p.playVideo?.(),
            pause: () => p.pauseVideo?.(),
            seek: (s) => p.seekTo?.(s, true),
            time: () => p.getCurrentTime?.(),
            setRate: (r) => p.setPlaybackRate?.(r),
            destroy: () => p.destroy?.(),
          };
          startPolling();
        })
        .catch((e) => fail(e.message));
    } else {
      // Ask the server for a local copy, wait for it, then play it.
      const waitForFile = async () => {
        let s = await fetch(`/api/video/${videoId}/prepare`, { method: 'POST' }).then((r) => r.json());
        while (!cancelled && s.state === 'downloading') {
          setSt((x) => ({ ...x, preparing: { phase: s.phase, progress: s.progress } }));
          await new Promise((r) => setTimeout(r, 1000));
          s = await fetch(`/api/video/${videoId}/status`).then((r) => r.json());
        }
        if (s.state !== 'ready') throw new Error(s.error || "Couldn't download this video.");
      };
      waitForFile()
        .then(() => {
          if (cancelled || !ref.current) return;
          const v = document.createElement('video');
          v.src = `/api/video/${videoId}/file`;
          v.playsInline = true;
          v.controls = true;
          v.preload = 'auto';
          v.className = 'local-video';
          v.addEventListener('loadedmetadata', () => {
            if (resumeAt > 0) v.currentTime = resumeAt;
            v.playbackRate = rate.current;
            setSt((s) => ({ ...s, ready: true, preparing: null }));
          });
          v.addEventListener('play', () => setPlaying(true));
          v.addEventListener('pause', () => setPlaying(false));
          v.addEventListener('ended', () => setPlaying(false));
          v.addEventListener('error', () => fail('The downloaded video could not be played.'));
          ref.current.replaceChildren(v);
          backend.current = {
            play: () => void v.play().catch(() => {}),
            pause: () => v.pause(),
            seek: (s) => (v.currentTime = s),
            time: () => v.currentTime,
            setRate: (r) => (v.playbackRate = r),
            destroy: () => {
              v.pause();
              v.removeAttribute('src');
              v.load();
            },
          };
          startPolling();
        })
        .catch((e) => fail(e.message));
    }

    return () => {
      cancelled = true;
      clearInterval(timer);
      try {
        backend.current?.destroy();
      } catch {
        /* already gone */
      }
      backend.current = null;
      ref.current?.replaceChildren();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoId, mode]);

  const apiRef = useRef<PlayerApi>({
    play: () => backend.current?.play(),
    pause: () => backend.current?.pause(),
    seek: (sec: number) => {
      backend.current?.seek(Math.max(0, sec));
      setTime(Math.max(0, sec));
    },
    time: () => backend.current?.time() ?? 0,
    setRate: (r: number) => {
      rate.current = r;
      backend.current?.setRate(r);
    },
  });

  return { ref, ...st, time, playing, api: apiRef.current };
}
