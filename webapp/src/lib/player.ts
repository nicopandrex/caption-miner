// YouTube IFrame Player API wrapper. The embed is a sealed cross-origin
// frame: we can play/pause/seek it and ask for the current time, nothing more.
// Captions are therefore drawn by the app (below the video), timed by polling
// getCurrentTime().

import { useEffect, useRef, useState } from 'react';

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
  playing(): boolean;
  setRate(r: number): void;
}

/**
 * Mounts a player into the element behind `ref` and polls its time. The
 * player instance lives for the component's lifetime; changing videoId loads
 * the new video into it.
 */
export function useYouTubePlayer(videoId: string, startAt = 0) {
  const ref = useRef<HTMLDivElement>(null);
  const player = useRef<any>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [time, setTime] = useState(startAt);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let timer = 0;
    loadApi()
      .then((YT) => {
        if (cancelled || !ref.current) return;
        // The API replaces the target node with an iframe; give it a child to
        // replace so React's own node stays put.
        const target = document.createElement('div');
        ref.current.replaceChildren(target);
        player.current = new YT.Player(target, {
          videoId,
          width: '100%',
          height: '100%',
          playerVars: {
            playsinline: 1, // iPhone: play in the page, not fullscreen
            rel: 0,
            modestbranding: 1,
            iv_load_policy: 3,
            cc_load_policy: 0,
            start: Math.floor(startAt),
            origin: location.origin,
          },
          events: {
            onReady: () => !cancelled && setReady(true),
            onStateChange: (e: any) => setPlaying(e.data === YT.PlayerState.PLAYING || e.data === YT.PlayerState.BUFFERING),
            // 101/150/152: embedding refused, either by the video's owner or
            // by YouTube itself (it also answers this way to networks it
            // treats as bots). 100: removed/private. 2/5: bad id / HTML5 error.
            onError: (e: any) =>
              setError(
                e.data === 100
                  ? 'This video was removed or is private.'
                  : e.data === 101 || e.data === 150 || e.data === 152
                    ? "YouTube won't play this video inside other apps (the owner turned that off, or YouTube is blocking this network)."
                    : `The YouTube player reported an error (${e.data}).`,
              ),
          },
        });
        timer = window.setInterval(() => {
          const t = player.current?.getCurrentTime?.();
          if (typeof t === 'number') setTime(t);
        }, 150);
      })
      .catch((e) => setError(e.message));
    return () => {
      cancelled = true;
      clearInterval(timer);
      try {
        player.current?.destroy?.();
      } catch {
        /* already gone */
      }
      player.current = null;
      setReady(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoId]);

  const apiRef = useRef<PlayerApi>({
    play: () => player.current?.playVideo?.(),
    pause: () => player.current?.pauseVideo?.(),
    seek: (sec: number) => {
      player.current?.seekTo?.(Math.max(0, sec), true);
      setTime(Math.max(0, sec));
    },
    time: () => player.current?.getCurrentTime?.() ?? 0,
    playing: () => {
      const s = player.current?.getPlayerState?.();
      return s === 1 || s === 3;
    },
    setRate: (r: number) => player.current?.setPlaybackRate?.(r),
  });

  return { ref, ready, error, time, playing, api: apiRef.current };
}
