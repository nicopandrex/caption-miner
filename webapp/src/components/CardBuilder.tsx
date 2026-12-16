import { useEffect, useMemo, useState } from 'react';
import { buildFields, clozeCount, clozeRuns, defaultHint, fmtTime, htmlToText, textToHtml, type ClozeRun } from '../lib/card-fields';
import { api } from '../lib/api';
import { cardsApi, useCardsState } from '../lib/cards';
import { updateSettings, useSettings } from '../lib/store';
import type { Token, Transcript } from '../lib/types';
import { CardView } from './CardView';
import { Sheet } from './Sheet';

const HAN = /\p{Script=Han}/u;

export interface BuilderTarget {
  line: number;
  /** Token index within that line to pre-pick (the word the user tapped). */
  token?: number;
}

/**
 * The card builder. The sentence shows as word chips; tapped chips become
 * blanks (adjacent ones join into one). Each blank's hint defaults to the
 * word's English meaning and can be edited. Captions often cut a sentence in
 * two, so the range can grow by a line either way. Saving sends the card to
 * the server, which cuts the audio clip.
 */
export function CardBuilder({ transcript, target, onClose, onToast }: { transcript: Transcript; target: BuilderTarget | null; onClose: () => void; onToast: (msg: string) => void }) {
  const settings = useSettings();
  const { layout, decks } = useCardsState();
  const [from, setFrom] = useState(0);
  const [to, setTo] = useState(0);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  // Hints the user typed, by the key of the run's first token.
  const [hintEdits, setHintEdits] = useState<Record<string, string>>({});
  // Whole-phrase meanings by phrase text: null while loading or if none.
  const [phraseMeanings, setPhraseMeanings] = useState<Record<string, { meaning: string; alternatives: string[] } | null>>({});
  const [translation, setTranslation] = useState('');
  const [notes, setNotes] = useState('');
  // The user's own text for the back's word meaning (null: the generated one).
  const [meaningEdit, setMeaningEdit] = useState<string | null>(null);
  const [deck, setDeck] = useState(settings.defaultDeck);
  const [side, setSide] = useState<'front' | 'back'>('front');
  const [saving, setSaving] = useState(false);
  // Which cloze card (c1, c2…) the preview shows.
  const [ord, setOrd] = useState(1);

  useEffect(() => {
    if (!target) return;
    setFrom(target.line);
    setTo(target.line);
    setPicked(new Set(target.token !== undefined ? [`${target.line}:${target.token}`] : []));
    setHintEdits({});
    setNotes('');
    setMeaningEdit(null);
    setSide('front');
    setOrd(1);
    setDeck(settingsDeck());
  }, [target]); // eslint-disable-line react-hooks/exhaustive-deps

  const lines = transcript.lines;
  const flat = useMemo(() => {
    const out: { key: string; t: Token }[] = [];
    for (let l = from; l <= to && l < lines.length; l++) lines[l].tokens.forEach((t, i) => out.push({ key: `${l}:${i}`, t }));
    return out;
  }, [from, to, lines]);

  useEffect(() => {
    if (target) setTranslation(lines.slice(from, to + 1).map((l) => l.en).filter(Boolean).join(' '));
  }, [from, to, lines, target]);

  const tokens = flat.map((f) => f.t);
  const pickedIdx = new Set(flat.flatMap((f, i) => (picked.has(f.key) ? [i] : [])));
  const runs = clozeRuns(tokens, pickedIdx, transcript.dict);
  const runKeys = runs.map((r) => flat[r.from].key);
  // Set phrases: a blank of several words gets one meaning for the whole
  // phrase (dictionary or machine translation) instead of "a + b + c".
  const phraseOf = (r: ClozeRun) => (r.meanings.length > 1 ? phraseMeanings[r.text]?.meaning : undefined);
  const phrases = runs.map(phraseOf);
  const hints = runs.map((r, k) => hintEdits[runKeys[k]] ?? ((settings.hint === 'meaning' && phrases[k]) || defaultHint(r, settings.hint)));
  const runTexts = runs.filter((r) => r.meanings.length > 1).map((r) => r.text).join('|');
  useEffect(() => {
    for (const text of runTexts ? runTexts.split('|') : []) {
      if (text in phraseMeanings) continue;
      setPhraseMeanings((m) => ({ ...m, [text]: null }));
      api
        .phrase(text)
        .then((p) => setPhraseMeanings((m) => ({ ...m, [text]: p ? { meaning: p.meaning, alternatives: p.alternatives ?? [] } : null })))
        .catch(() => {});
    }
  }, [runTexts]); // eslint-disable-line react-hooks/exhaustive-deps

  // On the back, a phrase's meaning follows the hint chosen for it (e.g. one
  // of the alternative translations), unless that is the word-by-word one.
  const backPhrases = runs.map((r, k) =>
    r.meanings.length > 1 && settings.hint === 'meaning' && hints[k] && !hints[k].includes(' + ') ? hints[k] : phrases[k],
  );
  const built = target
    ? buildFields({
        tokens,
        runs,
        hints,
        phrases: backPhrases,
        numbering: settings.numbering,
        translation,
        notes,
        videoId: transcript.videoId,
        videoTitle: transcript.title,
        start: lines[from]?.start ?? 0,
      })
    : null;
  // The word/phrase meaning shown on the back, edited as plain text.
  const meaningText = meaningEdit ?? (built ? htmlToText(built.Meaning) : '');
  const fields = built ? { ...built, Meaning: meaningEdit === null ? built.Meaning : textToHtml(meaningEdit) } : null;

  // With one card per blank, the preview follows the word tapped last, so
  // tapping a second word visibly blanks it instead of only changing card 2.
  const n = fields ? Math.max(1, clozeCount(fields.Text)) : 1;
  const [lastTapped, setLastTapped] = useState<string | null>(null);
  useEffect(() => {
    if (n === 1) return setOrd(1);
    const i = lastTapped ? flat.findIndex((f) => f.key === lastTapped) : -1;
    const k = runs.findIndex((r) => i >= r.from && i <= r.to);
    if (k >= 0) setOrd(k + 1);
    else if (ord > n) setOrd(n);
  }, [n, lastTapped]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = (key: string) =>
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(key)) n.delete(key);
      else {
        n.add(key);
        setLastTapped(key);
      }
      return n;
    });

  const save = async () => {
    if (!fields) return;
    setSaving(true);
    try {
      const start = lines[from].start;
      const end = lines[to].end;
      await cardsApi.create({
        deck: deck.trim() || 'Chinese Mining',
        videoId: transcript.videoId,
        videoTitle: transcript.title,
        channel: transcript.channel,
        start,
        end,
        clipStart: Math.max(0, start - 0.25),
        clipEnd: end + 0.35,
        fields,
      });
      if (deck.trim() && deck.trim() !== settings.defaultDeck) updateSettings({ defaultDeck: deck.trim() });
      onClose();
      onToast('Card saved. Cutting the audio clip…');
    } catch (e: any) {
      onToast(`Couldn't save: ${e.message}`);
    } finally {
      setSaving(false);
    }
  };

  if (!target || !fields) return null;

  return (
    <Sheet open onClose={onClose} title={<span>New card · {fmtTime(lines[from].start)}</span>}>
      <div className="builder">
        <p className="muted small">Tap the words to blank out. Words next to each other become one blank.</p>
        <div className="range-row">
          <button className="btn small" disabled={from === 0} onClick={() => setFrom(from - 1)}>
            + Line before
          </button>
          {to > from && (
            <button className="btn small ghost" onClick={() => (to > target.line ? setTo(to - 1) : setFrom(from + 1))}>
              − Shrink
            </button>
          )}
          <button className="btn small" disabled={to >= lines.length - 1} onClick={() => setTo(to + 1)}>
            + Line after
          </button>
        </div>

        <div className="chips" lang="zh">
          {flat.map(({ key, t }) =>
            HAN.test(t.w) ? (
              <button key={key} type="button" className={`chip ${picked.has(key) ? 'on' : ''}`} onClick={() => toggle(key)}>
                <span className="chip-py">{t.p.replace(/ /g, '')}</span>
                <span className="chip-w">{t.w}</span>
              </button>
            ) : (
              <span key={key} className="chip-punct">
                {t.w}
              </span>
            ),
          )}
        </div>

        {runs.map((r, k) => {
          // For a phrase: the whole-phrase meaning, other translations, and the
          // word-by-word version, as one-tap choices.
          const ph = r.meanings.length > 1 ? phraseMeanings[r.text] : undefined;
          const choices = ph ? [...new Set([ph.meaning, ...ph.alternatives, defaultHint(r, 'meaning')])].filter(Boolean) : [];
          return (
            <div key={runKeys[k]} className="hint-block">
              <label className="field hint-field">
                <span>
                  Hint for <b lang="zh">{r.text}</b>
                  {settings.numbering === 'separate' && runs.length > 1 && <span className="muted"> (card {k + 1})</span>}
                  {ph === null && r.text in phraseMeanings && <span className="muted"> · translating…</span>}
                </span>
                <input value={hints[k]} placeholder="No hint: shows […]" onChange={(e) => setHintEdits((h) => ({ ...h, [runKeys[k]]: e.target.value }))} />
              </label>
              {choices.length > 1 && (
                <div className="hint-choices">
                  {choices.map((c) => (
                    <button key={c} type="button" className={`hint-choice ${c === hints[k] ? 'on' : ''}`} onClick={() => setHintEdits((h) => ({ ...h, [runKeys[k]]: c }))}>
                      {c}
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })}

        {runs.length > 1 && (
          <div className="opts">
            <label className="seg">
              <span>Blanks</span>
              <select value={settings.numbering} onChange={(e) => updateSettings({ numbering: e.target.value as any })}>
                <option value="separate">Separate cards</option>
                <option value="together">One card</option>
              </select>
            </label>
          </div>
        )}

        {runs.length > 0 && (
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
            {n > 1 && <p className="muted small">This makes {n} cards, one per blank. Tap c1, c2… to see each.</p>}
            <CardView layout={layout} fields={{ ...fields, Audio: '' }} side={side} ord={Math.min(ord, n)} />
            <p className="muted small center">The picture and audio clip are added when you save.</p>
          </div>
        )}

        <label className="field">
          <span>
            Word meaning <span className="muted">(back of the card)</span>
            {meaningEdit !== null && (
              <button type="button" className="link-btn" onClick={() => setMeaningEdit(null)}>
                Reset
              </button>
            )}
          </span>
          <textarea rows={Math.min(5, Math.max(2, meaningText.split('\n').length))} value={meaningText} onChange={(e) => setMeaningEdit(e.target.value)} placeholder="English for the hidden word or phrase" />
        </label>
        <label className="field">
          <span>Sentence English</span>
          <textarea rows={2} value={translation} onChange={(e) => setTranslation(e.target.value)} placeholder="Translation (optional)" />
        </label>
        <label className="field">
          <span>Notes</span>
          <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Anything else (shown if the layout includes Notes)" />
        </label>
        <label className="field">
          <span>Deck</span>
          <input list="cm-decks" value={deck} onChange={(e) => setDeck(e.target.value)} autoCapitalize="off" />
          <datalist id="cm-decks">
            {decks.map((d) => (
              <option key={d} value={d} />
            ))}
          </datalist>
        </label>

        <div className="actions">
          <button className="btn primary" disabled={!runs.length || saving} onClick={save}>
            {saving ? 'Saving…' : 'Save card'}
          </button>
        </div>
        {!runs.length && <p className="muted small center">Pick at least one word to blank out.</p>}
      </div>
    </Sheet>
  );

  function settingsDeck() {
    return settings.defaultDeck || 'Chinese Mining';
  }
}
