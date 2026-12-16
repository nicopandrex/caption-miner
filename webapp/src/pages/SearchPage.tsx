import { useEffect, useRef, useState } from 'react';
import { api, parseVideoId } from '../lib/api';
import { fmtTime } from '../lib/card-fields';
import { href, navigate } from '../lib/router';
import { forgetVideo, updateSettings, useHistory, useSettings } from '../lib/store';
import type { VideoSummary } from '../lib/types';

const QUICK = ['中文 vlog', '慢速中文', 'Mandarin Corner', '中文听力', '一天的生活', '中文 播客', '美食 探店', '读书 分享'];

// The results of the last search survive going to a video and back.
let lastResults: { q: string; captions: boolean; videos: VideoSummary[]; next: string | null } | null = null;

export function SearchPage({ q: routeQ }: { q?: string }) {
  const settings = useSettings();
  const history = useHistory();
  const [input, setInput] = useState(routeQ ?? '');
  const cached = routeQ && lastResults?.q === routeQ ? lastResults : null;
  const [videos, setVideos] = useState<VideoSummary[]>(cached?.videos ?? []);
  const [next, setNext] = useState<string | null>(cached?.next ?? null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sugs, setSugs] = useState<string[]>([]);
  const [focused, setFocused] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  // Run the search in the URL (#/?q=...), so Back returns to the results.
  useEffect(() => {
    setInput(routeQ ?? '');
    if (!routeQ) {
      setVideos([]);
      setNext(null);
      setError(null);
      return;
    }
    if (lastResults?.q === routeQ && lastResults.captions === settings.captionsOnlySearch) {
      setVideos(lastResults.videos);
      setNext(lastResults.next);
      return;
    }
    const ctl = new AbortController();
    setLoading(true);
    setError(null);
    api
      .search(routeQ, settings.captionsOnlySearch, ctl.signal)
      .then((r) => {
        setVideos(r.videos);
        setNext(r.next);
        lastResults = { q: routeQ, captions: settings.captionsOnlySearch, ...r };
        window.scrollTo(0, 0);
      })
      .catch((e) => e.name !== 'AbortError' && setError(e.message))
      .finally(() => setLoading(false));
    return () => ctl.abort();
  }, [routeQ, settings.captionsOnlySearch]);

  // Search suggestions while typing.
  useEffect(() => {
    const q = input.trim();
    if (!focused || !q || q === routeQ || parseVideoId(q)) {
      setSugs([]);
      return;
    }
    const ctl = new AbortController();
    const timer = setTimeout(() => api.suggest(q, ctl.signal).then(setSugs).catch(() => {}), 200);
    return () => {
      clearTimeout(timer);
      ctl.abort();
    };
  }, [input, focused, routeQ]);

  const submit = (q: string) => {
    const s = q.trim();
    if (!s) return;
    inputRef.current?.blur();
    setSugs([]);
    const id = parseVideoId(s);
    if (id) navigate({ name: 'watch', id });
    else navigate({ name: 'search', q: s });
  };

  const loadMore = async () => {
    if (!next) return;
    setLoading(true);
    try {
      const r = await api.more(next);
      const all = [...videos, ...r.videos.filter((v) => !videos.some((x) => x.id === v.id))];
      setVideos(all);
      setNext(r.next);
      if (lastResults) lastResults = { ...lastResults, videos: all, next: r.next };
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="page">
      <form
        className="search-bar"
        onSubmit={(e) => {
          e.preventDefault();
          submit(input);
        }}
      >
        <input
          ref={inputRef}
          type="search"
          enterKeyHint="search"
          placeholder="Search YouTube or paste a link"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setTimeout(() => setFocused(false), 150)}
          autoCapitalize="off"
          autoCorrect="off"
        />
        <button className="btn primary" type="submit">
          Search
        </button>
        {sugs.length > 0 && (
          <ul className="suggestions">
            {sugs.map((s) => (
              <li key={s}>
                <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => submit(s)}>
                  {s}
                </button>
              </li>
            ))}
          </ul>
        )}
      </form>
      <label className="check">
        <input type="checkbox" checked={settings.captionsOnlySearch} onChange={(e) => updateSettings({ captionsOnlySearch: e.target.checked })} />
        Only videos with subtitles
      </label>

      {error && <div className="error-box">{error}</div>}

      {routeQ ? (
        <>
          <ul className="results">
            {videos.map((v) => (
              <li key={v.id}>
                <a className="result" href={href({ name: 'watch', id: v.id })}>
                  <div className="thumb">
                    <img src={v.thumbnail} alt="" loading="lazy" />
                    {v.duration && <span className="dur">{v.duration}</span>}
                  </div>
                  <div className="meta">
                    <div className="title">{v.title}</div>
                    <div className="sub">{v.channel}</div>
                    <div className="sub">{[v.views && `${v.views.replace(/ views?$/, '')} views`, v.published].filter(Boolean).join(' · ')}</div>
                  </div>
                </a>
              </li>
            ))}
          </ul>
          {loading && <div className="spinner" aria-label="Loading" />}
          {!loading && !videos.length && !error && <p className="muted center">No videos found.</p>}
          {!loading && next && (
            <button className="btn block" onClick={loadMore}>
              Load more
            </button>
          )}
        </>
      ) : (
        <>
          <h2 className="section">Try</h2>
          <div className="quick">
            {QUICK.map((q) => (
              <button key={q} className="pill" onClick={() => submit(q)}>
                {q}
              </button>
            ))}
          </div>
          {history.length > 0 && (
            <>
              <h2 className="section">Continue watching</h2>
              <ul className="results">
                {history.map((h) => (
                  <li key={h.id} className="history-item">
                    <a className="result" href={href({ name: 'watch', id: h.id })}>
                      <div className="thumb">
                        <img src={h.thumbnail} alt="" loading="lazy" />
                        {h.position > 1 && <span className="dur">{fmtTime(h.position)}</span>}
                      </div>
                      <div className="meta">
                        <div className="title">{h.title || h.id}</div>
                        <div className="sub">{h.channel}</div>
                      </div>
                    </a>
                    <button className="icon-btn forget" aria-label="Remove from history" onClick={() => forgetVideo(h.id)}>
                      ✕
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </div>
  );
}
