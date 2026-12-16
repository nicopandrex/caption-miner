// Building a card's fields from the words the user picked in a caption line.
// Pure functions (no DOM, no storage), used by the browser and tested in Node
// (card-fields.test.ts).

import type { ClozeHint, ClozeNumbering, DictEntry, Fields, Token } from './types';

/** A run of adjacent picked tokens: one blank on the card. */
export interface ClozeRun {
  from: number; // first token index
  to: number; // last token index (inclusive)
  text: string;
  pinyin: string; // per-word pinyin, words separated by spaces: "xǐhuan chī"
  meanings: { w: string; d: string[] }[];
}

export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function fmtTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`;
}

const wordPinyin = (p: string) => p.replace(/ /g, '');

/** Split the picked token indices into runs of adjacent tokens. */
export function clozeRuns(tokens: Token[], picked: Set<number>, dict: Record<string, DictEntry>): ClozeRun[] {
  const runs: ClozeRun[] = [];
  let i = 0;
  while (i < tokens.length) {
    if (!picked.has(i)) {
      i++;
      continue;
    }
    let j = i;
    while (j + 1 < tokens.length && picked.has(j + 1)) j++;
    const ts = tokens.slice(i, j + 1);
    runs.push({
      from: i,
      to: j,
      text: ts.map((t) => t.w).join(''),
      pinyin: ts.map((t) => wordPinyin(t.p)).filter(Boolean).join(' '),
      meanings: ts.filter((t) => dict[t.w]).map((t) => ({ w: t.w, d: dict[t.w].d })),
    });
    i = j + 1;
  }
  return runs;
}

/**
 * A dictionary definition trimmed for use as a hint: no classifier notes
 * ("CL:個|个[ge4]"), no pinyin cross-references ("[bai2 bai2]"), no leading
 * "(bound form)"-style asides, and nothing that would end a cloze early.
 */
export function cleanDefinition(d: string): string {
  return d
    .replace(/;?\s*\bCL:[^;]*/g, '')
    .replace(/\[[^\]]*\]/g, '')
    .replace(/^\s*\([^)]*\)\s*/, '')
    .replace(/::|\{\{|\}\}/g, ' ')
    .replace(/\s*;\s*$/, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/** The default hint for a blank: its English meaning (or pinyin, or none). */
export function defaultHint(run: ClozeRun, mode: ClozeHint): string {
  if (mode === 'pinyin') return run.pinyin;
  if (mode === 'none') return '';
  // One word: its first few senses, since CC-CEDICT doesn't list the common
  // one first (话 starts with "dialect"). Several words (when no phrase
  // meaning was found): the first sense of each, joined.
  if (run.meanings.length === 1) return firstSenses(run.meanings[0].d);
  const parts = run.meanings.map((m) => cleanDefinition(m.d[0] ?? '')).filter(Boolean);
  return parts.join(' + ');
}

/** Up to three senses, stopping before the hint gets longer than ~45 characters. */
export function firstSenses(senses: string[], max = 3, maxLen = 45): string {
  const out: string[] = [];
  // Some entries pack several senses into one ("to eat; to consume"): split them.
  for (const d of senses.flatMap((x) => cleanDefinition(x).split(/\s*;\s*/))) {
    const c = d.trim();
    if (!c || out.includes(c)) continue;
    if (out.length && (out.length >= max || [...out, c].join('; ').length > maxLen)) break;
    out.push(c);
  }
  return out.join('; ');
}

const safeHint = (s: string) => s.replace(/::|\{\{|\}\}/g, ' ').trim();

/**
 * The cloze sentence. Runs get c1, c2, … ("separate": one Anki card per
 * blank) or all c1 ("together": one card hides every blank). `hints[k]` is
 * the hint for run k; an empty hint leaves the blank as Anki's "[...]".
 */
export function clozeText(tokens: Token[], runs: ClozeRun[], hints: string[], numbering: ClozeNumbering): string {
  let out = '';
  let k = 0;
  for (let i = 0; i < tokens.length; i++) {
    const run = runs[k];
    if (run && i === run.from) {
      const n = numbering === 'together' ? 1 : k + 1;
      const h = safeHint(hints[k] ?? '');
      out += h ? `{{c${n}::${esc(run.text)}::${esc(h)}}}` : `{{c${n}::${esc(run.text)}}}`;
      i = run.to;
      k++;
      continue;
    }
    out += esc(tokens[i].w);
  }
  return out;
}

export function sentencePinyin(tokens: Token[]): string {
  return tokens
    .map((t) => (t.p ? wordPinyin(t.p) : t.w.trim()))
    .filter(Boolean)
    .join(' ')
    .replace(/ ([，。！？、；：,.!?;:）)」』”])/g, '$1');
}

export interface FieldInput {
  tokens: Token[];
  runs: ClozeRun[];
  hints: string[];
  /** A meaning for each run as a whole (set phrases), where one was found. */
  phrases?: (string | undefined)[];
  numbering: ClozeNumbering;
  translation: string;
  notes: string;
  videoId: string;
  videoTitle: string;
  start: number;
}

/** All of a new card's fields. Audio is left empty: the server fills it in. */
export function buildFields(x: FieldInput): Fields {
  const words = (run: ClozeRun) =>
    run.meanings.map((m) => (run.meanings.length > 1 ? `${esc(m.w)}: ` : '') + esc(firstSenses(m.d, 3, 60))).join('<br>');
  // A set phrase gets its own meaning first, then the word-by-word breakdown.
  const meanings = (run: ClozeRun, k: number) => {
    const phrase = x.phrases?.[k];
    return phrase ? `${esc(phrase)}<br><small>${words(run)}</small>` : words(run);
  };
  const t = Math.floor(x.start);
  return {
    Text: clozeText(x.tokens, x.runs, x.hints, x.numbering),
    Word: x.runs.map((r) => esc(r.text)).join('、'),
    Pinyin: x.runs.map((r) => esc(r.pinyin)).join(' / '),
    Meaning: x.runs.length > 1 ? x.runs.map((r, k) => `<b>${esc(r.text)}</b> ${meanings(r, k)}`).join('<br>') : x.runs[0] ? meanings(x.runs[0], 0) : '',
    Sentence: esc(x.tokens.map((tk) => tk.w).join('')),
    SentencePinyin: esc(sentencePinyin(x.tokens)),
    Translation: esc(x.translation.trim()),
    Audio: '',
    Source: `<a href="https://youtu.be/${x.videoId}?t=${t}">${esc(x.videoTitle || 'YouTube')}</a> · ${fmtTime(t)}`,
    Notes: esc(x.notes.trim()).replace(/\n/g, '<br>'),
    Image: '',
  };
}

/** Highest cloze number in a Text field (how many Anki cards the note makes). */
export function clozeCount(text: string): number {
  let max = 0;
  for (const m of text.matchAll(/\{\{c(\d+)::/g)) max = Math.max(max, Number(m[1]));
  return max;
}

/** A field's HTML as text to edit: line breaks kept, tags dropped. */
export function htmlToText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&');
}

/** Edited text back to field HTML. */
export const textToHtml = (text: string) => esc(text.trim()).replace(/\n/g, '<br>');
