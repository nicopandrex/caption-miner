import { useEffect, useMemo, useState } from 'react';
import { buildFields, clozeRuns, defaultHint, fmtTime } from '../lib/card-fields';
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
  const [translation, setTranslation] = useState('');
  const [notes, setNotes] = useState('');
  const [deck, setDeck] = useState(settings.defaultDeck);
  const [side, setSide] = useState<'front' | 'back'>('front');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!target) return;
    setFrom(target.line);
    setTo(target.line);
    setPicked(new Set(target.token !== undefined ? [`${target.line}:${target.token}`] : []));
    setHintEdits({});
    setNotes('');
    setSide('front');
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
  const hints = runs.map((r, k) => hintEdits[runKeys[k]] ?? defaultHint(r, settings.hint));

  const fields = target
    ? buildFields({
        tokens,
        runs,
        hints,
        numbering: settings.numbering,
        translation,
        notes,
        videoId: transcript.videoId,
        videoTitle: transcript.title,
        start: lines[from]?.start ?? 0,
      })
    : null;

  const toggle = (key: string) =>
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(key)) n.delete(key);
      else n.add(key);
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

        {runs.map((r, k) => (
          <label key={runKeys[k]} className="field hint-field">
            <span>
              Hint for <b lang="zh">{r.text}</b>
              {settings.numbering === 'separate' && runs.length > 1 && <span className="muted"> (card {k + 1})</span>}
            </span>
            <input value={hints[k]} placeholder="No hint: shows […]" onChange={(e) => setHintEdits((h) => ({ ...h, [runKeys[k]]: e.target.value }))} />
          </label>
        ))}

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
            </div>
            <CardView layout={layout} fields={{ ...fields, Audio: '' }} side={side} />
            {side === 'back' && <p className="muted small center">The audio clip is added when you save.</p>}
          </div>
        )}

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
