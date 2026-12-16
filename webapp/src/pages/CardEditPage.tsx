import { useEffect, useState } from 'react';
import { CardView } from '../components/CardView';
import { clozeCount, fmtTime } from '../lib/card-fields';
import { cardsApi, mediaUrl, useCardsState } from '../lib/cards';
import { FIELD_LABELS } from '../lib/layout';
import { href, navigate } from '../lib/router';
import { FIELD_NAMES, type Fields } from '../lib/types';

const HELP: Partial<Record<keyof Fields, string>> = {
  Text: 'Blanks are written {{c1::word::hint}}. Change the hint after the second ::, or remove it (and the ::) for a plain […]. c2, c3… make extra cards.',
  Source: 'HTML is allowed in every field.',
};

export function CardEditPage({ id, onToast }: { id: string; onToast: (m: string) => void }) {
  const { cards, layout, decks, loaded } = useCardsState();
  const card = cards.find((c) => c.id === id);
  const [fields, setFields] = useState<Fields | null>(null);
  const [deck, setDeck] = useState('');
  const [side, setSide] = useState<'front' | 'back'>('front');
  const [ord, setOrd] = useState(1);
  const [saving, setSaving] = useState(false);

  // Load the card into the form once (and again if a different card opens);
  // keep the Audio field in sync with the server, which owns it.
  useEffect(() => {
    if (card && (!fields || card.id !== id)) {
      setFields({ ...card.fields });
      setDeck(card.deck);
    }
  }, [card?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (card && fields && (fields.Audio !== card.fields.Audio || fields.Image !== card.fields.Image))
      setFields({ ...fields, Audio: card.fields.Audio, Image: card.fields.Image ?? '' });
  }, [card?.fields.Audio, card?.fields.Image]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!card || !fields) {
    return <div className="page">{loaded ? <p>Card not found.</p> : <div className="spinner" />}</div>;
  }

  const dirty = deck !== card.deck || FIELD_NAMES.some((n) => n !== 'Audio' && n !== 'Image' && fields[n] !== card.fields[n]);
  const n = Math.max(1, clozeCount(fields.Text));

  const save = async () => {
    setSaving(true);
    try {
      await cardsApi.update(card.id, { fields, deck });
      onToast('Saved');
    } catch (e: any) {
      onToast(e.message);
    } finally {
      setSaving(false);
    }
  };

  const nudge = (which: 'clipStart' | 'clipEnd', d: number) => {
    const clipStart = Math.max(0, +(card.clipStart + (which === 'clipStart' ? d : 0)).toFixed(2));
    const clipEnd = Math.max(clipStart + 0.3, +(card.clipEnd + (which === 'clipEnd' ? d : 0)).toFixed(2));
    cardsApi.update(card.id, { clipStart, clipEnd }).catch((e) => onToast(e.message));
  };

  const del = async () => {
    if (!confirm('Delete this card? (Cards already in Anki stay there.)')) return;
    await cardsApi.remove(card.id);
    onToast('Card deleted');
    navigate({ name: 'cards' }, true);
  };

  return (
    <div className="page editor">
      <div className="editor-head">
        <button className="icon-btn" aria-label="Back" onClick={() => (history.length > 1 ? history.back() : navigate({ name: 'cards' }))}>
          ‹
        </button>
        <h1>Edit card</h1>
        <button className="btn small ghost danger" onClick={del}>
          Delete
        </button>
      </div>

      <div className="preview">
        <div className="preview-tabs">
          <button className={side === 'front' ? 'on' : ''} onClick={() => setSide('front')}>
            Front
          </button>
          <button className={side === 'back' ? 'on' : ''} onClick={() => setSide('back')}>
            Back
          </button>
          {n > 1 &&
            Array.from({ length: n }, (_, i) => (
              <button key={i} className={`num ${ord === i + 1 ? 'on' : ''}`} onClick={() => setOrd(i + 1)}>
                c{i + 1}
              </button>
            ))}
        </div>
        <div onClick={() => setSide(side === 'front' ? 'back' : 'front')}>
          <CardView layout={layout} fields={fields} side={side} ord={Math.min(ord, n)} autoplay={side === 'back'} />
        </div>
        <p className="muted small center">Tap the card to flip it.</p>
      </div>

      <section className="group">
        <h2>Picture</h2>
        {(() => {
          const img = card.image ?? { state: 'none' as const };
          const at = card.imageTime ?? card.start + (card.end - card.start) / 2;
          const retake = (t?: number) => cardsApi.retakeImage(card.id, t).catch((e) => onToast(e.message));
          return (
            <>
              <div className="image-row">
                {img.state === 'ready' && img.file && <img className="card-image" src={mediaUrl(img.file)} alt="Frame from the video" />}
                {img.state === 'pending' && <span className="muted">Taking the picture…</span>}
                {img.state === 'none' && <span className="muted">No picture.</span>}
                {img.state === 'error' && <span className="warn">Picture failed: {img.error}</span>}
              </div>
              <div className="clip">
                <div>
                  <span className="muted small">Frame at {fmtClip(at)}</span>
                  <div className="nudge">
                    <button className="btn small" disabled={img.state === 'pending'} onClick={() => retake(Math.max(0, +(at - 1).toFixed(2)))}>
                      −1s
                    </button>
                    <button className="btn small" disabled={img.state === 'pending'} onClick={() => retake(+(at + 1).toFixed(2))}>
                      +1s
                    </button>
                  </div>
                </div>
                <div>
                  <span className="muted small">&nbsp;</span>
                  <div className="nudge">
                    {img.state === 'ready' ? (
                      <button className="btn small ghost" onClick={() => cardsApi.removeImage(card.id).catch((e) => onToast(e.message))}>
                        Remove
                      </button>
                    ) : (
                      img.state !== 'pending' && (
                        <button className="btn small" onClick={() => retake()}>
                          {img.state === 'none' ? 'Add picture' : 'Try again'}
                        </button>
                      )
                    )}
                  </div>
                </div>
              </div>
            </>
          );
        })()}
      </section>

      <section className="group">
        <h2>Audio</h2>
        <div className="audio-row">
          {card.audio.state === 'ready' && card.audio.file && <audio controls src={mediaUrl(card.audio.file)} preload="none" />}
          {card.audio.state === 'pending' && <span className="muted">Cutting the clip…</span>}
          {card.audio.state === 'none' && <span className="muted">No audio yet.</span>}
          {card.audio.state === 'error' && <span className="warn">Audio failed: {card.audio.error}</span>}
          {card.audio.state !== 'pending' && card.audio.state !== 'ready' && (
            <button className="btn small" onClick={() => cardsApi.recutAudio(card.id).catch((e) => onToast(e.message))}>
              Cut audio
            </button>
          )}
        </div>
        <div className="clip">
          <div>
            <span className="muted small">Start {fmtClip(card.clipStart)}</span>
            <div className="nudge">
              <button className="btn small" onClick={() => nudge('clipStart', -0.25)}>
                −0.25s
              </button>
              <button className="btn small" onClick={() => nudge('clipStart', 0.25)}>
                +0.25s
              </button>
            </div>
          </div>
          <div>
            <span className="muted small">End {fmtClip(card.clipEnd)}</span>
            <div className="nudge">
              <button className="btn small" onClick={() => nudge('clipEnd', -0.25)}>
                −0.25s
              </button>
              <button className="btn small" onClick={() => nudge('clipEnd', 0.25)}>
                +0.25s
              </button>
            </div>
          </div>
        </div>
        <p className="muted small">
          From{' '}
          <a href={href({ name: 'watch', id: card.videoId, t: Math.max(0, card.start - 1) })}>
            {card.videoTitle || card.videoId} at {fmtTime(card.start)}
          </a>
        </p>
      </section>

      <section className="group">
        <h2>Fields</h2>
        <label className="field">
          <span>Deck</span>
          <input list="cm-decks-edit" value={deck} onChange={(e) => setDeck(e.target.value)} autoCapitalize="off" />
          <datalist id="cm-decks-edit">
            {decks.map((d) => (
              <option key={d} value={d} />
            ))}
          </datalist>
        </label>
        {FIELD_NAMES.filter((f) => f !== 'Audio' && f !== 'Image').map((f) => (
          <label key={f} className="field">
            <span>
              {FIELD_LABELS[f]} <span className="muted">({f})</span>
            </span>
            <textarea
              rows={f === 'Text' || f === 'Meaning' || f === 'Notes' ? 3 : f === 'Source' ? 2 : 1}
              value={fields[f]}
              lang={f === 'Text' || f === 'Word' || f === 'Sentence' ? 'zh' : undefined}
              onChange={(e) => setFields({ ...fields, [f]: e.target.value })}
            />
            {HELP[f] && <small className="muted">{HELP[f]}</small>}
          </label>
        ))}
      </section>

      <div className="save-bar">
        <button className="btn primary block" disabled={!dirty || saving} onClick={save}>
          {saving ? 'Saving…' : dirty ? 'Save changes' : 'Saved'}
        </button>
      </div>
    </div>
  );
}

const fmtClip = (s: number) => `${fmtTime(s)}.${String(Math.round((s % 1) * 100)).padStart(2, '0')}`;
