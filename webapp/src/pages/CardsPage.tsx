import { useState } from 'react';
import { ClozePreview } from '../components/CardBuilder';
import { ankiAddNoteUrl, exportTsv, fmtTime } from '../lib/cloze';
import { href } from '../lib/router';
import { deleteCard, updateCard, useCards, useSettings } from '../lib/store';
import type { Card } from '../lib/types';

/** Share a text file (iOS share sheet) or fall back to a download. */
export async function shareFile(name: string, text: string, type = 'text/plain') {
  const file = new File([text], name, { type });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return;
    } catch (e: any) {
      if (e.name === 'AbortError') return;
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

export function CardsPage({ onToast }: { onToast: (m: string) => void }) {
  const cards = useCards();
  const settings = useSettings();
  const [filter, setFilter] = useState<'all' | 'unsent'>('all');
  const [open, setOpen] = useState<string | null>(null);

  const shown = filter === 'unsent' ? cards.filter((c) => !c.sentAt) : cards;
  const unsent = cards.filter((c) => !c.sentAt).length;

  const send = (c: Card) => {
    updateCard(c.id, { sentAt: Date.now() });
    window.location.href = ankiAddNoteUrl(c, settings);
  };

  const exportUnsent = async () => {
    const list = filter === 'unsent' ? shown : cards;
    if (!list.length) return;
    await shareFile(`caption-miner-${new Date().toISOString().slice(0, 10)}.txt`, exportTsv(list, settings));
  };

  return (
    <div className="page">
      <div className="cards-head">
        <h1>Cards</h1>
        <div className="seg-btns">
          <button className={filter === 'all' ? 'on' : ''} onClick={() => setFilter('all')}>
            All {cards.length}
          </button>
          <button className={filter === 'unsent' ? 'on' : ''} onClick={() => setFilter('unsent')}>
            Not sent {unsent}
          </button>
        </div>
      </div>

      {!cards.length && (
        <div className="empty">
          <p>No cards yet.</p>
          <p className="muted">
            While watching, tap a word and choose <b>Make a cloze card</b>, or tap <b>＋</b> next to a line.
          </p>
        </div>
      )}

      <ul className="card-list">
        {shown.map((c) => (
          <li key={c.id} className={`card-item ${c.sentAt ? 'sent' : ''}`}>
            <div className="card-main" onClick={() => setOpen(open === c.id ? null : c.id)}>
              <ClozePreview cloze={c.cloze} reveal={open === c.id} />
              {open === c.id && (
                <div className="card-back">
                  {c.pinyin && <div className="muted">{c.pinyin}</div>}
                  {c.en && <div>{c.en}</div>}
                  <ul className="defs-mini">
                    {c.words.map((w) => (
                      <li key={w.w}>
                        <b lang="zh">{w.w}</b> {w.p} — {w.d.slice(0, 2).join('; ') || '—'}
                      </li>
                    ))}
                  </ul>
                  {c.notes && <div className="muted">{c.notes}</div>}
                </div>
              )}
              <div className="card-src muted small">
                <a href={href({ name: 'watch', id: c.videoId, t: Math.max(0, c.start - 1) })} onClick={(e) => e.stopPropagation()}>
                  {c.videoTitle || c.videoId} · {fmtTime(c.start)}
                </a>
              </div>
            </div>
            <div className="card-actions">
              <button className={`btn small ${c.sentAt ? '' : 'primary'}`} onClick={() => send(c)}>
                {c.sentAt ? 'Send again' : 'Send to Anki'}
              </button>
              {c.sentAt && <span className="badge">Sent</span>}
              <button
                className="btn small ghost danger"
                onClick={() => {
                  if (confirm('Delete this card?')) {
                    deleteCard(c.id);
                    onToast('Card deleted');
                  }
                }}
              >
                Delete
              </button>
            </div>
          </li>
        ))}
      </ul>

      {cards.length > 0 && (
        <div className="export">
          <button className="btn block" onClick={exportUnsent}>
            Export {filter === 'unsent' ? 'unsent' : 'all'} cards for desktop Anki (.txt)
          </button>
          <p className="muted small">
            On a computer: Anki → File → Import → pick the file. Deck, note type and fields are set by the file.
          </p>
        </div>
      )}
    </div>
  );
}
