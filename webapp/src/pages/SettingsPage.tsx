import { useEffect, useState } from 'react';
import { updateSettings, useSettings } from '../lib/store';
import type { Settings } from '../lib/types';

function Toggle({ k, label }: { k: keyof Settings; label: string }) {
  const s = useSettings();
  return (
    <label className="check">
      <input type="checkbox" checked={Boolean(s[k])} onChange={(e) => updateSettings({ [k]: e.target.checked } as Partial<Settings>)} />
      {label}
    </label>
  );
}

const mb = (b: number) => `${(b / 1024 / 1024).toFixed(b > 100 * 1024 * 1024 ? 0 : 1)} MB`;

export function SettingsPage({ onToast }: { onToast: (m: string) => void }) {
  const s = useSettings();
  const [server, setServer] = useState<string>('checking…');
  const [cache, setCache] = useState<number | null>(null);

  useEffect(() => {
    fetch('/api/health')
      .then((r) => r.json())
      .then((h) => setServer(h.fakeCaptions ? 'connected (fake captions mode)' : 'connected'))
      .catch(() => setServer('not reachable'));
    fetch('/api/cache')
      .then((r) => r.json())
      .then((c) => setCache(c.bytes))
      .catch(() => {});
  }, []);

  return (
    <div className="page settings">
      <h1>Settings</h1>

      <section className="group">
        <h2>New cards</h2>
        <label className="field">
          <span>Default deck</span>
          <input value={s.defaultDeck} autoCapitalize="off" onChange={(e) => updateSettings({ defaultDeck: e.target.value })} />
          <small className="muted">Use :: for subdecks, e.g. Chinese::Mining.</small>
        </label>
        <label className="field">
          <span>Hint inside the blank</span>
          <select value={s.hint} onChange={(e) => updateSettings({ hint: e.target.value as Settings['hint'] })}>
            <option value="meaning">English meaning</option>
            <option value="pinyin">Pinyin</option>
            <option value="none">None ([…])</option>
          </select>
          <small className="muted">The starting hint; you can edit it on every card.</small>
        </label>
        <label className="field">
          <span>Several blanks in one sentence</span>
          <select value={s.numbering} onChange={(e) => updateSettings({ numbering: e.target.value as Settings['numbering'] })}>
            <option value="separate">One Anki card per blank (c1, c2, …)</option>
            <option value="together">All blanks on one card (all c1)</option>
          </select>
        </label>
        <p className="muted small">
          What the cards show on the front and back is set in <a href="#/layout">Card layout</a>.
        </p>
      </section>

      <section className="group">
        <h2>Watching</h2>
        <Toggle k="showPinyin" label="Show pinyin above words" />
        <label className="field">
          <span>English line</span>
          <select value={s.english} onChange={(e) => updateSettings({ english: e.target.value as Settings['english'] })}>
            <option value="show">Show</option>
            <option value="blur">Blurred until tapped</option>
            <option value="hide">Hide</option>
          </select>
        </label>
        <Toggle k="autoPause" label="Pause at the end of every line" />
        <Toggle k="pauseOnLookup" label="Pause when I tap a word" />
        <label className="field">
          <span>Player</span>
          <select value={s.playerMode} onChange={(e) => updateSettings({ playerMode: e.target.value as Settings['playerMode'] })}>
            <option value="embed">YouTube player (downloads only if YouTube refuses)</option>
            <option value="local">Always download and play from my computer</option>
          </select>
          <small className="muted">Downloading means no ads and no "can't play in other apps", but the first play of each video waits for the download.</small>
        </label>
      </section>

      <section className="group">
        <h2>Storage</h2>
        <p className="muted small">
          Cards and their audio are saved on the computer running the server, in <code>webapp/data/</code>. Back up that folder to keep them safe.
        </p>
        <p className="small">Downloaded videos and soundtracks: {cache === null ? '…' : mb(cache)}</p>
        <button
          className="btn block"
          onClick={async () => {
            const r = await fetch('/api/cache', { method: 'DELETE' }).then((x) => x.json());
            setCache(r.bytes);
            onToast('Download cache cleared. Cards and their audio are kept.');
          }}
        >
          Clear downloaded videos
        </button>
      </section>

      <p className="muted small center">Server: {server}</p>
    </div>
  );
}
