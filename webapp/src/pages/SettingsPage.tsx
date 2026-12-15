import { useEffect, useRef, useState } from 'react';
import { ankiAddNoteUrl } from '../lib/cloze';
import { DEFAULT_SETTINGS } from '../lib/defaults';
import { backup, restore, updateSettings, useSettings } from '../lib/store';
import type { Card, Settings } from '../lib/types';
import { shareFile } from './CardsPage';

function Text({ k, label, hint, placeholder }: { k: keyof Settings; label: string; hint?: string; placeholder?: string }) {
  const s = useSettings();
  return (
    <label className="field">
      <span>{label}</span>
      <input
        value={String(s[k])}
        placeholder={placeholder}
        autoCapitalize="off"
        autoCorrect="off"
        onChange={(e) => updateSettings({ [k]: e.target.value } as Partial<Settings>)}
      />
      {hint && <small className="muted">{hint}</small>}
    </label>
  );
}

function Toggle({ k, label }: { k: keyof Settings; label: string }) {
  const s = useSettings();
  return (
    <label className="check">
      <input type="checkbox" checked={Boolean(s[k])} onChange={(e) => updateSettings({ [k]: e.target.checked } as Partial<Settings>)} />
      {label}
    </label>
  );
}

const TEST_CARD: Card = {
  id: 'test',
  createdAt: 0,
  videoId: 'dQw4w9WgXcQ',
  videoTitle: 'Caption Miner test card',
  channel: '',
  start: 0,
  end: 0,
  sentence: '我很喜欢学中文。',
  pinyin: 'wǒ hěn xǐhuan xué zhōngwén。',
  cloze: '我很{{c1::喜欢}}学中文。',
  words: [{ w: '喜欢', p: 'xǐ huan', d: ['to like', 'to be fond of'] }],
  en: 'I really like studying Chinese.',
  notes: 'Test card from Caption Miner settings. Safe to delete.',
  sentAt: null,
};

export function SettingsPage({ onToast }: { onToast: (m: string) => void }) {
  const s = useSettings();
  const fileRef = useRef<HTMLInputElement>(null);
  const [server, setServer] = useState<string>('checking…');

  useEffect(() => {
    fetch('/api/health')
      .then((r) => r.json())
      .then((h) => setServer(h.fakeCaptions ? 'connected (fake captions mode)' : 'connected'))
      .catch(() => setServer('not reachable'));
  }, []);

  return (
    <div className="page settings">
      <h1>Settings</h1>

      <section className="group">
        <h2>AnkiMobile</h2>
        <p className="muted small">
          Cards are sent with AnkiMobile's add-note link. The names below must match your Anki exactly. The defaults fit Anki's built-in <b>Cloze</b> note type.
        </p>
        <Text k="ankiDeck" label="Deck" hint="Use :: for subdecks, e.g. Chinese::Mining. Make sure this deck exists in AnkiMobile." />
        <Text k="ankiNoteType" label="Note type" />
        <Text k="ankiTextField" label="Cloze field" hint="Field that gets the sentence with blanks." />
        <Text k="ankiExtraField" label="Extra field" hint="Gets pinyin, English, word meanings and the video link. Leave empty to skip." />
        <Text k="ankiTags" label="Tags" hint="Separated by spaces." />
        <Text k="ankiProfile" label="Profile (optional)" placeholder="Current profile" />
        <button className="btn block" onClick={() => (window.location.href = ankiAddNoteUrl(TEST_CARD, s))}>
          Send a test card to AnkiMobile
        </button>
        <button className="btn ghost small" onClick={() => {
          const { ankiDeck, ankiNoteType, ankiTextField, ankiExtraField, ankiTags, ankiProfile } = DEFAULT_SETTINGS;
          updateSettings({ ankiDeck, ankiNoteType, ankiTextField, ankiExtraField, ankiTags, ankiProfile });
        }}>
          Reset Anki settings
        </button>
      </section>

      <section className="group">
        <h2>Cards</h2>
        <label className="field">
          <span>Blanks</span>
          <select value={s.numbering} onChange={(e) => updateSettings({ numbering: e.target.value as Settings['numbering'] })}>
            <option value="separate">One card per blank (c1, c2, …)</option>
            <option value="together">All blanks on one card (all c1)</option>
          </select>
        </label>
        <label className="field">
          <span>Hint inside the blank</span>
          <select value={s.hint} onChange={(e) => updateSettings({ hint: e.target.value as Settings['hint'] })}>
            <option value="none">None</option>
            <option value="pinyin">Pinyin</option>
            <option value="meaning">Short meaning</option>
          </select>
        </label>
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
      </section>

      <section className="group">
        <h2>Backup</h2>
        <p className="muted small">Cards and history are stored on this phone only. Back them up now and then.</p>
        <button className="btn block" onClick={() => shareFile(`caption-miner-backup-${new Date().toISOString().slice(0, 10)}.json`, backup(), 'application/json')}>
          Export backup
        </button>
        <button className="btn block" onClick={() => fileRef.current?.click()}>
          Restore from backup
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            try {
              const n = restore(await f.text());
              onToast(`Restored ${n} card${n === 1 ? '' : 's'}`);
            } catch (err: any) {
              onToast(`Restore failed: ${err.message}`);
            }
            e.target.value = '';
          }}
        />
      </section>

      <p className="muted small center">Server: {server}</p>
    </div>
  );
}
