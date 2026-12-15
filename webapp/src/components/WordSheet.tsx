import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import type { DictEntry, Token } from '../lib/types';
import { Sheet } from './Sheet';

const HAN = /\p{Script=Han}/u;

/** Definition card for a tapped word, with a per-character breakdown. */
export function WordSheet({
  token,
  entry,
  onClose,
  onMakeCard,
}: {
  token: Token | null;
  entry: DictEntry | undefined;
  onClose: () => void;
  onMakeCard: () => void;
}) {
  const [chars, setChars] = useState<{ c: string; e: DictEntry | null }[] | null>(null);

  useEffect(() => {
    setChars(null);
    if (!token) return;
    const cs = Array.from(token.w).filter((c) => HAN.test(c));
    if (cs.length < 2) return;
    let live = true;
    Promise.all(cs.map((c) => api.lookup(c).then((r) => ({ c, e: r.entry })).catch(() => ({ c, e: null })))).then(
      (r) => live && setChars(r),
    );
    return () => {
      live = false;
    };
  }, [token]);

  const contextual = token?.p ?? '';
  const dictReading = entry?.p ?? '';
  const differs = dictReading && dictReading.replace(/ /g, '').toLowerCase() !== contextual.replace(/ /g, '').toLowerCase();

  return (
    <Sheet open={!!token} onClose={onClose}>
      {token && (
        <div className="word-sheet">
          <div className="word-head">
            <span className="word-big" lang="zh">
              {token.w}
            </span>
            <span className="word-py">{contextual}</span>
          </div>
          {differs && <div className="muted small">Dictionary reading: {dictReading}</div>}
          {entry ? (
            <ol className="defs">
              {entry.d.map((d, i) => (
                <li key={i}>{d}</li>
              ))}
            </ol>
          ) : (
            <p className="muted">Not in the dictionary.</p>
          )}
          {chars && (
            <div className="chars">
              {chars.map(({ c, e }, i) => (
                <div key={i} className="char-row">
                  <span className="char" lang="zh">
                    {c}
                  </span>
                  <span className="char-py">{e?.p ?? ''}</span>
                  <span className="char-def">{e?.d.slice(0, 2).join('; ') ?? '—'}</span>
                </div>
              ))}
            </div>
          )}
          <button className="btn primary block" onClick={onMakeCard}>
            Make a cloze card with this word
          </button>
        </div>
      )}
    </Sheet>
  );
}
