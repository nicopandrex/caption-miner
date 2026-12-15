// Card building: cloze text from the tokens the user picked, the "Back Extra"
// HTML, the AnkiMobile add-note link, and a text export for desktop Anki.
// Pure functions (no DOM, no storage), tested in cloze.test.ts.

import type { Card, CardWord, ClozeHint, ClozeNumbering, DictEntry, Settings, Token } from './types';

export interface ClozeResult {
  cloze: string;
  words: CardWord[];
}

const firstMeaning = (d: string[] | undefined) =>
  (d?.[0] ?? '')
    .replace(/\(.*?\)|\[.*?\]/g, '') // drop "(bound form)", "[pin1 yin1]" asides
    .split(/[;,]/)[0]
    .trim();

// "::" and "}}" would end a cloze early; a hint must not contain them.
const safeHint = (s: string) => s.replace(/::|}}|{{/g, ' ').trim();

/**
 * Turn the picked tokens into a cloze sentence. A run of adjacent picked
 * tokens is one deletion ("喜欢吃" stays together). With "separate" each run
 * gets its own number, so Anki makes one card per run; with "together" every
 * run is c1, so one card hides them all at once.
 */
export function buildCloze(
  tokens: Token[],
  picked: Set<number>,
  dict: Record<string, DictEntry>,
  numbering: ClozeNumbering,
  hint: ClozeHint,
): ClozeResult {
  let out = '';
  let n = 0;
  const words: CardWord[] = [];
  let i = 0;
  while (i < tokens.length) {
    if (!picked.has(i)) {
      out += tokens[i].w;
      i++;
      continue;
    }
    let j = i;
    while (j < tokens.length && picked.has(j)) j++;
    const run = tokens.slice(i, j);
    const text = run.map((t) => t.w).join('');
    n++;
    const num = numbering === 'together' ? 1 : n;
    let h = '';
    if (hint === 'pinyin') h = run.map((t) => t.p.replace(/ /g, '')).filter(Boolean).join(' ');
    if (hint === 'meaning') h = run.map((t) => firstMeaning(dict[t.w]?.d)).filter(Boolean).join(' ');
    out += h ? `{{c${num}::${text}::${safeHint(h)}}}` : `{{c${num}::${text}}}`;
    for (const t of run) {
      if (!words.some((w) => w.w === t.w)) words.push({ w: t.w, p: t.p, d: dict[t.w]?.d ?? [] });
    }
    i = j;
  }
  return { cloze: out, words };
}

export function sentencePinyin(tokens: Token[]): string {
  return tokens
    .map((t) => (t.p ? t.p.replace(/ /g, '') : t.w.trim()))
    .filter(Boolean)
    .join(' ')
    .replace(/ ([，。！？、；：,.!?;:）)」』”])/g, '$1');
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function fmtTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`;
}

/** HTML for the card's back: pinyin, English, word meanings, source link. */
export function backExtra(card: Pick<Card, 'pinyin' | 'en' | 'words' | 'notes' | 'videoId' | 'videoTitle' | 'start'>): string {
  const parts: string[] = [];
  if (card.pinyin) parts.push(`<div class="cm-pinyin">${esc(card.pinyin)}</div>`);
  if (card.en) parts.push(`<div class="cm-en">${esc(card.en)}</div>`);
  if (card.words.length) {
    const items = card.words
      .map((w) => `<li><b>${esc(w.w)}</b> ${esc(w.p)} — ${esc(w.d.slice(0, 3).join('; ') || '—')}</li>`)
      .join('');
    parts.push(`<ul class="cm-words">${items}</ul>`);
  }
  if (card.notes) parts.push(`<div class="cm-notes">${esc(card.notes).replace(/\n/g, '<br>')}</div>`);
  const t = Math.floor(card.start);
  parts.push(
    `<div class="cm-src"><a href="https://youtu.be/${card.videoId}?t=${t}">${esc(card.videoTitle || 'YouTube')}</a> · ${fmtTime(t)}</div>`,
  );
  return parts.join('');
}

/**
 * AnkiMobile's add-note link (anki://x-callback-url/addnote). Opening it makes
 * AnkiMobile add the note to the given deck/note type. Field parameters are
 * "fld" + the field's exact name, so the names must match the note type.
 * dupes=1 allows a sentence to be mined twice (e.g. with different words).
 */
export function ankiAddNoteUrl(card: Card, s: Settings): string {
  const params: [string, string][] = [];
  if (s.ankiProfile.trim()) params.push(['profile', s.ankiProfile.trim()]);
  params.push(['type', s.ankiNoteType.trim() || 'Cloze']);
  params.push(['deck', s.ankiDeck.trim() || 'Default']);
  params.push([`fld${s.ankiTextField.trim() || 'Text'}`, card.cloze]);
  if (s.ankiExtraField.trim()) params.push([`fld${s.ankiExtraField.trim()}`, backExtra(card)]);
  if (s.ankiTags.trim()) params.push(['tags', s.ankiTags.trim()]);
  params.push(['dupes', '1']);
  const q = params.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
  return `anki://x-callback-url/addnote?${q}`;
}

/**
 * Tab-separated export for desktop Anki's File → Import. The "#" header lines
 * (Anki 2.1.55+) set the separator, note type, deck and tags column, so the
 * import needs no manual field mapping.
 */
export function exportTsv(cards: Card[], s: Settings): string {
  const clean = (v: string) => v.replace(/[\t\r\n]+/g, ' ');
  const head = [
    '#separator:tab',
    '#html:true',
    `#notetype:${s.ankiNoteType || 'Cloze'}`,
    `#deck:${s.ankiDeck || 'Default'}`,
    '#tags column:3',
  ];
  const rows = cards.map((c) => [clean(c.cloze), clean(backExtra(c)), clean(s.ankiTags)].join('\t'));
  return [...head, ...rows].join('\n') + '\n';
}
