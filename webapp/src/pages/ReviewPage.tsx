import { useMemo, useState } from 'react';
import { CardView } from '../components/CardView';
import { clozeCount } from '../lib/card-fields';
import { useCardsState } from '../lib/cards';
import { href, navigate } from '../lib/router';

/**
 * Flip through cards in the app, front then back, the way Anki will show
 * them. Not a scheduler (that's Anki's job): a quick check of how cards look
 * and sound, with a shortcut to fix one.
 */
export function ReviewPage({ deck }: { deck?: string }) {
  const { cards, layout, loaded } = useCardsState();
  // One entry per Anki card: a note with c1 and c2 is two cards.
  const items = useMemo(
    () => cards.filter((c) => !deck || c.deck === deck).flatMap((c) => Array.from({ length: Math.max(1, clozeCount(c.fields.Text)) }, (_, k) => ({ card: c, ord: k + 1 }))),
    [cards, deck],
  );
  const [i, setI] = useState(0);
  const [shown, setShown] = useState(false);
  const item = items[Math.min(i, items.length - 1)];

  const go = (d: number) => {
    setShown(false);
    setI((x) => Math.max(0, Math.min(items.length - 1, x + d)));
  };

  return (
    <div className="page review">
      <div className="editor-head">
        <button className="icon-btn" aria-label="Back" onClick={() => (history.length > 1 ? history.back() : navigate({ name: 'cards' }))}>
          ‹
        </button>
        <h1>{deck || 'All cards'}</h1>
        {items.length > 0 && (
          <span className="muted small">
            {Math.min(i, items.length - 1) + 1} / {items.length}
          </span>
        )}
      </div>

      {!loaded && <div className="spinner" />}
      {loaded && !items.length && <p className="muted">No cards to review.</p>}

      {item && (
        <>
          <div className="review-card" onClick={() => setShown(true)}>
            <CardView key={`${item.card.id}-${item.ord}-${shown}`} layout={layout} fields={item.card.fields} side={shown ? 'back' : 'front'} ord={item.ord} autoplay={shown} />
          </div>
          <div className="review-actions">
            <button className="btn" disabled={i === 0} onClick={() => go(-1)}>
              ‹ Prev
            </button>
            {!shown ? (
              <button className="btn primary grow" onClick={() => setShown(true)}>
                Show answer
              </button>
            ) : (
              <button className="btn primary grow" disabled={i >= items.length - 1} onClick={() => go(1)}>
                Next ›
              </button>
            )}
            <a className="btn" href={href({ name: 'card', id: item.card.id })}>
              Edit
            </a>
          </div>
        </>
      )}
    </div>
  );
}
