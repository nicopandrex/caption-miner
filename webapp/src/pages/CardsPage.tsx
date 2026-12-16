import { useState } from 'react';
import { Sheet } from '../components/Sheet';
import { fmtTime } from '../lib/card-fields';
import { exportDeck, useCardsState } from '../lib/cards';
import { renderCloze } from '../lib/layout';
import { href } from '../lib/router';
import type { Card } from '../lib/types';

const AUDIO_ICON: Record<Card['audio']['state'], string> = { none: '🔇', pending: '⏳', ready: '🔊', error: '⚠️' };

export function CardsPage({ onToast }: { onToast: (m: string) => void }) {
  const { cards, decks, loaded, error } = useCardsState();
  const [deck, setDeck] = useState<string>('');
  const [onlyNew, setOnlyNew] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);

  const shown = cards.filter((c) => (!deck || c.deck === deck) && (!onlyNew || !c.exportedAt));
  const notExported = cards.filter((c) => !c.exportedAt).length;

  return (
    <div className="page">
      <div className="cards-head">
        <h1>Cards</h1>
        <div className="head-links">
          <a className="btn small" href={href({ name: 'review', deck: deck || undefined })}>
            Review
          </a>
          <a className="btn small" href={href({ name: 'layout' })}>
            Layout
          </a>
        </div>
      </div>

      {error && <div className="error-box">Can't reach the server: {error}</div>}

      {cards.length > 0 && (
        <div className="filters">
          <div className="deck-chips">
            <button className={`pill ${!deck ? 'on' : ''}`} onClick={() => setDeck('')}>
              All {cards.length}
            </button>
            {decks.map((d) => (
              <button key={d} className={`pill ${deck === d ? 'on' : ''}`} onClick={() => setDeck(d)}>
                {d} {cards.filter((c) => c.deck === d).length}
              </button>
            ))}
          </div>
          <label className="check small">
            <input type="checkbox" checked={onlyNew} onChange={(e) => setOnlyNew(e.target.checked)} />
            Only cards not exported yet ({notExported})
          </label>
        </div>
      )}

      {loaded && !cards.length && !error && (
        <div className="empty">
          <p>No cards yet.</p>
          <p className="muted">
            While watching, tap a word and choose <b>Make a card</b>, or tap <b>＋</b> next to a line.
          </p>
        </div>
      )}

      <ul className="card-list">
        {shown.map((c) => (
          <li key={c.id}>
            <a className="card-item" href={href({ name: 'card', id: c.id })}>
              <div className="card-front" lang="zh" dangerouslySetInnerHTML={{ __html: renderCloze(c.fields.Text, 1, 'front') }} />
              <div className="card-sub">
                <span lang="zh">{stripTags(c.fields.Word)}</span> <span className="muted">{stripTags(c.fields.Pinyin)}</span>
              </div>
              <div className="card-meta muted small">
                <span title={`Audio: ${c.audio.state}`}>{AUDIO_ICON[c.audio.state]}</span>
                <span className="ellipsis">
                  {c.deck} · {c.videoTitle || c.videoId} · {fmtTime(c.start)}
                </span>
                {c.exportedAt && <span className="badge">Exported</span>}
              </div>
            </a>
          </li>
        ))}
      </ul>

      {cards.length > 0 && (
        <div className="export">
          <button className="btn primary block" onClick={() => setExportOpen(true)}>
            Export to Anki…
          </button>
        </div>
      )}

      <ExportSheet open={exportOpen} onClose={() => setExportOpen(false)} decks={decks} cards={cards} initialDeck={deck} onToast={onToast} />
    </div>
  );
}

const stripTags = (s: string) => s.replace(/<[^>]*>/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').trim();

function ExportSheet({
  open,
  onClose,
  decks,
  cards,
  initialDeck,
  onToast,
}: {
  open: boolean;
  onClose: () => void;
  decks: string[];
  cards: Card[];
  initialDeck: string;
  onToast: (m: string) => void;
}) {
  const [deck, setDeck] = useState(initialDeck);
  const [onlyNew, setOnlyNew] = useState(true);
  const [busy, setBusy] = useState(false);
  const picked = cards.filter((c) => (!deck || c.deck === deck) && (!onlyNew || !c.exportedAt));
  const noAudio = picked.filter((c) => c.audio.state !== 'ready').length;

  const run = async () => {
    setBusy(true);
    try {
      const r = await exportDeck({ deck: deck || undefined, onlyNew });
      onToast(`Exported ${r.notes} note${r.notes === 1 ? '' : 's'} (${r.cards} card${r.cards === 1 ? '' : 's'})`);
      onClose();
    } catch (e: any) {
      onToast(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title="Export to Anki">
      <label className="field">
        <span>Deck</span>
        <select value={deck} onChange={(e) => setDeck(e.target.value)}>
          <option value="">All decks</option>
          {decks.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>
      </label>
      <label className="check">
        <input type="checkbox" checked={onlyNew} onChange={(e) => setOnlyNew(e.target.checked)} />
        Only cards not exported yet
      </label>
      <p className="small">
        {picked.length} note{picked.length === 1 ? '' : 's'} will be exported.
        {noAudio > 0 && <span className="warn"> {noAudio} without audio yet.</span>}
      </p>
      <button className="btn primary block" disabled={!picked.length || busy} onClick={run}>
        {busy ? 'Building…' : 'Export .apkg'}
      </button>
      <div className="muted small how">
        <p>
          <b>On iPhone:</b> pick <b>AnkiMobile</b> in the share sheet. If you get a download instead, open it from the Files app (Downloads) and share it to AnkiMobile.
        </p>
        <p>
          <b>On the computer:</b> open the file with Anki (double-click it), then sync to get the cards on your phone.
        </p>
        <p>Exporting a card again updates it in Anki instead of making a copy. Review progress in Anki is kept.</p>
        <p>
          Imported cards into Anki before pictures were added (16 Dec 2026)? Tick <b>Merge note types</b> when importing this time, so your
          existing cards get the picture field too. Otherwise Anki keeps them and puts new cards under a second note type, "Caption Miner
          Cloze+".
        </p>
      </div>
    </Sheet>
  );
}
