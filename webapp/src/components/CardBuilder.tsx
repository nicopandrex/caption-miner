import { useEffect, useMemo, useState } from 'react';
import { ankiAddNoteUrl, buildCloze, fmtTime, sentencePinyin } from '../lib/cloze';
import { addCard, newId, updateSettings, useSettings } from '../lib/store';
import type { Card, ClozeHint, Token, Transcript } from '../lib/types';
import { Sheet } from './Sheet';

const HAN = /\p{Script=Han}/u;

export interface BuilderTarget {
  line: number;
  /** Token index within that line to pre-pick (the word the user tapped). */
  token?: number;
}

/**
 * The cloze builder. Shows the sentence as word chips; tapping a chip hides
 * it on the card. Adjacent hidden chips become one deletion. Captions often
 * cut a sentence in two, so the range can grow by a line either way.
 */
export function CardBuilder({ transcript, target, onClose, onToast }: { transcript: Transcript; target: BuilderTarget | null; onClose: () => void; onToast: (msg: string) => void }) {
  const settings = useSettings();
  const [from, setFrom] = useState(0);
  const [to, setTo] = useState(0);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [en, setEn] = useState('');
  const [notes, setNotes] = useState('');

  useEffect(() => {
    if (!target) return;
    setFrom(target.line);
    setTo(target.line);
    setPicked(new Set(target.token !== undefined ? [`${target.line}:${target.token}`] : []));
    setNotes('');
  }, [target]);

  const lines = transcript.lines;
  // Flatten the chosen lines into one token list, remembering where each
  // token came from so picks survive growing/shrinking the range.
  const flat = useMemo(() => {
    const out: { key: string; t: Token }[] = [];
    for (let l = from; l <= to && l < lines.length; l++) {
      lines[l].tokens.forEach((t, i) => out.push({ key: `${l}:${i}`, t }));
    }
    return out;
  }, [from, to, lines]);

  useEffect(() => {
    if (!target) return;
    setEn(lines.slice(from, to + 1).map((l) => l.en).filter(Boolean).join(' '));
  }, [from, to, lines, target]);

  const tokens = flat.map((f) => f.t);
  const pickedIdx = new Set(flat.map((f, i) => (picked.has(f.key) ? i : -1)).filter((i) => i >= 0));
  const result = buildCloze(tokens, pickedIdx, transcript.dict, settings.numbering, settings.hint);

  const toggle = (key: string) =>
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(key)) n.delete(key);
      else n.add(key);
      return n;
    });

  const makeCard = (): Card => ({
    id: newId(),
    createdAt: Date.now(),
    videoId: transcript.videoId,
    videoTitle: transcript.title,
    channel: transcript.channel,
    start: lines[from].start,
    end: lines[to].end,
    sentence: tokens.map((t) => t.w).join(''),
    pinyin: sentencePinyin(tokens),
    cloze: result.cloze,
    words: result.words,
    en: en.trim(),
    notes: notes.trim(),
    sentAt: null,
  });

  const save = (send: boolean) => {
    const card = makeCard();
    if (send) card.sentAt = Date.now();
    addCard(card);
    onClose();
    if (send) {
      // Hands the note to AnkiMobile, which adds it and stays open; swipe
      // back (or tap "◀ Caption Miner" top-left) to return.
      window.location.href = ankiAddNoteUrl(card, settings);
    } else {
      onToast('Card saved. Send it to Anki from the Cards tab.');
    }
  };

  if (!target) return null;

  return (
    <Sheet open onClose={onClose} title={<span>New cloze card · {fmtTime(lines[from].start)}</span>}>
      <div className="builder">
        <p className="muted small">Tap the words to hide. Words next to each other become one blank.</p>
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

        <div className="opts">
          <label className="seg">
            <span>Blanks</span>
            <select value={settings.numbering} onChange={(e) => updateSettings({ numbering: e.target.value as any })}>
              <option value="separate">Separate cards</option>
              <option value="together">One card</option>
            </select>
          </label>
          <label className="seg">
            <span>Hint</span>
            <select value={settings.hint} onChange={(e) => updateSettings({ hint: e.target.value as ClozeHint })}>
              <option value="none">None</option>
              <option value="pinyin">Pinyin</option>
              <option value="meaning">Meaning</option>
            </select>
          </label>
        </div>

        <div className="preview">
          <div className="preview-label">Card front</div>
          <ClozePreview cloze={result.cloze} />
        </div>

        <label className="field">
          <span>English</span>
          <textarea rows={2} value={en} onChange={(e) => setEn(e.target.value)} placeholder="Translation (optional)" />
        </label>
        <label className="field">
          <span>Notes</span>
          <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Anything else for the back of the card" />
        </label>

        <div className="actions">
          <button className="btn" disabled={!pickedIdx.size} onClick={() => save(false)}>
            Save
          </button>
          <button className="btn primary" disabled={!pickedIdx.size} onClick={() => save(true)}>
            Save &amp; send to Anki
          </button>
        </div>
        {!pickedIdx.size && <p className="muted small center">Pick at least one word to hide.</p>}
      </div>
    </Sheet>
  );
}

/** Renders {{c1::word::hint}} as a numbered blank, the way Anki shows it. */
export function ClozePreview({ cloze, reveal = false }: { cloze: string; reveal?: boolean }) {
  const parts: React.ReactNode[] = [];
  const re = /\{\{c(\d+)::(.*?)(?:::(.*?))?\}\}/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(cloze))) {
    if (m.index > last) parts.push(cloze.slice(last, m.index));
    parts.push(
      <span key={m.index} className={`blank ${reveal ? 'revealed' : ''}`}>
        <sup>{m[1]}</sup>
        {reveal ? m[2] : `[${m[3] || '…'}]`}
      </span>,
    );
    last = re.lastIndex;
  }
  if (last < cloze.length) parts.push(cloze.slice(last));
  return (
    <div className="cloze-preview" lang="zh">
      {parts}
    </div>
  );
}
