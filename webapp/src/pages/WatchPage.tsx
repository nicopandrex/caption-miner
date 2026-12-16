import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CardBuilder, type BuilderTarget } from '../components/CardBuilder';
import { LineText } from '../components/LineText';
import { WordSheet } from '../components/WordSheet';
import { api } from '../lib/api';
import { fmtTime } from '../lib/card-fields';
import { useVideoPlayer } from '../lib/player';
import { navigate } from '../lib/router';
import { historyStore, rememberVideo, updateSettings, useSettings } from '../lib/store';
import type { Line, PlayerMode, Transcript } from '../lib/types';

/** Index of the line being spoken at time t: the last one that has started. */
function lineAt(lines: Line[], t: number): number {
  let lo = 0;
  let hi = lines.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].start <= t + 0.05) {
      ans = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return ans;
}

const RATES = [1, 0.75, 0.5];

export function WatchPage({ id, t, onToast }: { id: string; t?: number; onToast: (m: string) => void }) {
  const settings = useSettings();
  const resumeAt = useMemo(() => t ?? historyStore.get().find((h) => h.id === id)?.position ?? 0, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  // Per video: start in the preferred mode; if YouTube refuses to embed this
  // one, fall back to a copy downloaded by the server (yt-dlp).
  const [mode, setMode] = useState<PlayerMode>(settings.playerMode);
  const vp = useVideoPlayer(id, mode, resumeAt);
  const { ref, ready, error: playerError, time, playing, api: player } = vp;
  const [fellBack, setFellBack] = useState(false);
  useEffect(() => {
    if (vp.embedBlocked && mode === 'embed') {
      setFellBack(true);
      setMode('local');
    }
  }, [vp.embedBlocked, mode]);

  const [transcript, setTranscript] = useState<Transcript | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [lang, setLang] = useState<string | undefined>(undefined);
  const [word, setWord] = useState<{ line: number; token: number } | null>(null);
  const [builder, setBuilder] = useState<BuilderTarget | null>(null);
  const [rate, setRate] = useState(1);
  const [enRevealed, setEnRevealed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const ctl = new AbortController();
    setTranscript(null);
    setLoadError(null);
    api
      .transcript(id, lang, ctl.signal)
      .then((tr) => {
        setTranscript(tr);
        const known = historyStore.get().find((h) => h.id === id);
        rememberVideo({ id, title: tr.title, channel: tr.channel, thumbnail: `https://i.ytimg.com/vi/${id}/mqdefault.jpg`, position: known?.position ?? 0 });
      })
      .catch((e) => e.name !== 'AbortError' && setLoadError(e.message));
    return () => ctl.abort();
  }, [id, lang, attempt]);

  // Save the position every few seconds so the video resumes where it was.
  const timeRef = useRef(time);
  timeRef.current = time;
  useEffect(() => {
    const save = () => {
      const h = historyStore.get().find((x) => x.id === id);
      if (h && timeRef.current > 1) rememberVideo({ ...h, position: timeRef.current });
    };
    const iv = setInterval(save, 5000);
    return () => {
      clearInterval(iv);
      save();
    };
  }, [id]);

  const lines = transcript?.lines ?? [];
  const active = lineAt(lines, time);
  const current = active >= 0 ? lines[active] : null;

  useEffect(() => setEnRevealed(false), [active]);

  // Auto-pause: stop at the end of each line so it can be read before moving
  // on. `pausedFor` remembers which line already paused, so pressing play
  // carries on instead of pausing again straight away.
  const pausedFor = useRef(-1);
  useEffect(() => {
    if (!settings.autoPause || !playing || !current) return;
    const next = lines[active + 1];
    const end = Math.min(current.end, next ? next.start : Infinity);
    if (time >= end - 0.15 && pausedFor.current !== active) {
      pausedFor.current = active;
      player.pause();
    }
  }, [time, active, current, playing, settings.autoPause, lines, player]);

  const seekLine = useCallback(
    (i: number) => {
      if (i < 0 || i >= lines.length) return;
      pausedFor.current = -1;
      player.seek(Math.max(0, lines[i].start - 0.05));
      player.play();
    },
    [lines, player],
  );

  const openWord = useCallback(
    (line: number, token: number) => {
      if (settings.pauseOnLookup) player.pause();
      setWord({ line, token });
    },
    [settings.pauseOnLookup, player],
  );

  const openBuilder = useCallback(
    (target: BuilderTarget) => {
      player.pause();
      setWord(null);
      setBuilder(target);
    },
    [player],
  );

  const cycleRate = () => {
    const r = RATES[(RATES.indexOf(rate) + 1) % RATES.length];
    setRate(r);
    player.setRate(r);
  };

  const wordToken = word && transcript ? transcript.lines[word.line]?.tokens[word.token] : null;

  return (
    <div className="watch">
      <header className="watch-head">
        <button className="icon-btn" aria-label="Back" onClick={() => (history.length > 1 ? history.back() : navigate({ name: 'search' }))}>
          ‹
        </button>
        <div className="watch-title">{transcript?.title || historyStore.get().find((h) => h.id === id)?.title || 'Loading…'}</div>
        <button
          className="toggle"
          title={mode === 'embed' ? 'Playing on YouTube. Tap to play a downloaded copy.' : 'Playing a downloaded copy. Tap to use YouTube.'}
          onClick={() => {
            setFellBack(false);
            setMode(mode === 'embed' ? 'local' : 'embed');
          }}
        >
          {mode === 'embed' ? 'YT' : '⬇'}
        </button>
        <button className={`toggle ${settings.showPinyin ? 'on' : ''}`} onClick={() => updateSettings({ showPinyin: !settings.showPinyin })}>
          拼
        </button>
        <button
          className={`toggle ${settings.english !== 'hide' ? 'on' : ''}`}
          onClick={() => updateSettings({ english: settings.english === 'show' ? 'blur' : settings.english === 'blur' ? 'hide' : 'show' })}
          title="English: show / blur / hide"
        >
          EN{settings.english === 'blur' ? '·' : ''}
        </button>
      </header>

      <div className="watch-main">
        <div className="player-col">
          <div className="player-wrap">
            <div ref={ref} className="player" />
            {vp.preparing && (
              <div className="player-error">
                {fellBack && <p className="small">YouTube won't play this video in other apps, so your computer is downloading it.</p>}
                <p>
                  Downloading {vp.preparing.phase === 'merging' ? '(finishing)' : vp.preparing.phase}… {Math.round(vp.preparing.progress)}%
                </p>
                <div className="bar">
                  <div style={{ width: `${vp.preparing.progress}%` }} />
                </div>
                <p className="muted small">Only the first time. After that it plays straight away.</p>
              </div>
            )}
            {playerError && (
              <div className="player-error">
                <p>{playerError}</p>
                <div className="row-btns">
                  {mode === 'local' && (
                    <button className="btn small" onClick={() => setMode('embed')}>
                      Try YouTube player
                    </button>
                  )}
                  {mode === 'embed' && (
                    <button className="btn small" onClick={() => setMode('local')}>
                      Download &amp; play here
                    </button>
                  )}
                  <a className="btn small" href={`https://www.youtube.com/watch?v=${id}`} target="_blank" rel="noreferrer">
                    Open in YouTube
                  </a>
                </div>
              </div>
            )}
          </div>

          <section className="now">
            {transcript?.notice === 'pinyin' && (
              <div className="notice-box">
                This video's Chinese captions are written in pinyin only (the characters are part of the picture), so words can't
                be looked up or made into cards. Try a different video.
              </div>
            )}
            {current ? (
              <>
                <div className="now-text">
                  <LineText tokens={current.tokens} dict={transcript!.dict} showPinyin={settings.showPinyin} onWord={(i) => openWord(active, i)} />
                </div>
                {settings.english !== 'hide' && current.en && (
                  <div
                    className={`now-en ${settings.english === 'blur' && !enRevealed ? 'blurred' : ''}`}
                    onClick={() => setEnRevealed(true)}
                  >
                    {current.en}
                  </div>
                )}
              </>
            ) : (
              <div className="now-empty muted">
                {loadError ? null : !transcript ? 'Loading captions…' : lines.length ? 'Captions start soon…' : 'This video has no captions.'}
              </div>
            )}
            {loadError && (
              <div className="error-box">
                <b>No captions.</b> {loadError}
                <button className="btn small" onClick={() => setAttempt((a) => a + 1)}>
                  Retry
                </button>
              </div>
            )}

            <div className="controls">
              <button className="ctl" aria-label="Previous line" disabled={active <= 0} onClick={() => seekLine(active - 1)}>
                ⏮
              </button>
              <button className="ctl" aria-label="Replay line" disabled={active < 0} onClick={() => seekLine(active)}>
                ↺
              </button>
              <button className="ctl big" aria-label={playing ? 'Pause' : 'Play'} disabled={!ready} onClick={() => (playing ? player.pause() : player.play())}>
                {playing ? '❚❚' : '▶'}
              </button>
              <button className="ctl" aria-label="Next line" disabled={active >= lines.length - 1} onClick={() => seekLine(active + 1)}>
                ⏭
              </button>
              <button className="ctl text" onClick={cycleRate} aria-label="Playback speed">
                {rate}×
              </button>
              <button
                className={`ctl text ${settings.autoPause ? 'on' : ''}`}
                onClick={() => updateSettings({ autoPause: !settings.autoPause })}
                title="Pause at the end of every line"
              >
                Auto⏸
              </button>
              <button className="ctl card" disabled={active < 0} onClick={() => openBuilder({ line: active })}>
                ＋Card
              </button>
            </div>
          </section>
        </div>

        {transcript && (
          <TranscriptList
            transcript={transcript}
            active={active}
            showPinyin={settings.showPinyin}
            showEnglish={settings.english === 'show'}
            onSeek={seekLine}
            onWord={openWord}
            onCard={(line) => openBuilder({ line })}
            onTrack={setLang}
          />
        )}
      </div>

      <WordSheet
        token={wordToken}
        entry={wordToken ? transcript?.dict[wordToken.w] : undefined}
        onClose={() => setWord(null)}
        onMakeCard={() => word && openBuilder({ line: word.line, token: word.token })}
      />
      {transcript && <CardBuilder transcript={transcript} target={builder} onClose={() => setBuilder(null)} onToast={onToast} />}
    </div>
  );
}

/**
 * The full transcript, following the video. Scrolling by hand stops the
 * follow for a few seconds (a "Follow" button brings it back at once), so the
 * list doesn't yank away from what the user is reading.
 */
const TranscriptList = memo(function TranscriptList({
  transcript,
  active,
  showPinyin,
  showEnglish,
  onSeek,
  onWord,
  onCard,
  onTrack,
}: {
  transcript: Transcript;
  active: number;
  showPinyin: boolean;
  showEnglish: boolean;
  onSeek: (i: number) => void;
  onWord: (line: number, token: number) => void;
  onCard: (line: number) => void;
  onTrack: (code: string) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const userScrollAt = useRef(0);
  const [following, setFollowing] = useState(true);

  const scrollToActive = useCallback((smooth: boolean) => {
    const el = box.current?.querySelector<HTMLElement>(`[data-i="${active}"]`);
    const parent = box.current;
    if (!el || !parent) return;
    const top = el.offsetTop - parent.clientHeight / 3;
    parent.scrollTo({ top, behavior: smooth ? 'smooth' : 'auto' });
  }, [active]);

  useEffect(() => {
    if (active < 0) return;
    if (Date.now() - userScrollAt.current < 4000) return;
    setFollowing(true);
    scrollToActive(true);
  }, [active, scrollToActive]);

  const markUserScroll = () => {
    userScrollAt.current = Date.now();
    setFollowing(false);
  };

  return (
    <section className="transcript-col">
      <div className="transcript-head">
        <span className="muted small">
          {transcript.lines.length} lines{transcript.track.auto ? ' · auto-generated' : ''}
        </span>
        {transcript.tracks.length > 1 && (
          <select className="track-select" value={transcript.track.code} onChange={(e) => onTrack(e.target.value)}>
            {transcript.tracks.map((t) => (
              <option key={t.code + t.auto} value={t.code}>
                {t.name}
                {t.auto ? ' (auto)' : ''}
              </option>
            ))}
          </select>
        )}
        {!following && active >= 0 && (
          <button
            className="btn small"
            onClick={() => {
              userScrollAt.current = 0;
              setFollowing(true);
              scrollToActive(true);
            }}
          >
            Follow
          </button>
        )}
      </div>
      <div className="transcript" ref={box} onTouchMove={markUserScroll} onWheel={markUserScroll}>
        {transcript.lines.map((l, i) => (
          <Row key={i} i={i} line={l} active={i === active} dict={transcript.dict} showPinyin={showPinyin} showEnglish={showEnglish} onSeek={onSeek} onWord={onWord} onCard={onCard} />
        ))}
      </div>
    </section>
  );
});

const Row = memo(function Row({
  i,
  line,
  active,
  dict,
  showPinyin,
  showEnglish,
  onSeek,
  onWord,
  onCard,
}: {
  i: number;
  line: Line;
  active: boolean;
  dict: Transcript['dict'];
  showPinyin: boolean;
  showEnglish: boolean;
  onSeek: (i: number) => void;
  onWord: (line: number, token: number) => void;
  onCard: (line: number) => void;
}) {
  const word = useCallback((t: number) => onWord(i, t), [i, onWord]);
  return (
    <div className={`row ${active ? 'active' : ''}`} data-i={i}>
      <button className="row-time" onClick={() => onSeek(i)} aria-label={`Play from ${fmtTime(line.start)}`}>
        {fmtTime(line.start)}
      </button>
      <div className="row-body" onClick={() => onSeek(i)}>
        <LineText tokens={line.tokens} dict={dict} showPinyin={showPinyin && active} onWord={word} />
        {showEnglish && line.en && <div className="row-en">{line.en}</div>}
      </div>
      <button className="row-card" aria-label="Make a card from this line" onClick={() => onCard(i)}>
        ＋
      </button>
    </div>
  );
});
