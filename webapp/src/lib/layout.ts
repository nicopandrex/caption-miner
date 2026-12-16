// Card layouts: turning the front/back field lists into Anki templates, and
// rendering a template the way Anki does, for the in-app preview. Shared by
// the browser and the server (the .apkg export uses templatesFor()).

import { FIELD_NAMES, type Block, type FieldName, type Fields, type Layout } from './types';

/** Styling for the video frame, also added to layouts saved before images existed. */
export const IMAGE_CSS = `.cm-image img { display: block; max-width: 100%; max-height: 40vh; margin: 0 auto 6px; border-radius: 10px; }
`;

/** The word-by-word breakdown under a phrase's meaning, small and grey. */
export const MEANING_CSS = `.cm-meaning small { display: block; font-size: 14px; color: #888; margin-top: 2px; }
`;

export const DEFAULT_CSS = `.card {
  font-family: -apple-system, "PingFang SC", "Noto Sans CJK SC", "Microsoft YaHei", sans-serif;
  font-size: 22px;
  line-height: 1.5;
  text-align: center;
  color: #1d1d1f;
  background: #ffffff;
  padding: 12px;
}
.nightMode.card, .night_mode .card { color: #f2f2f2; background: #1e1e1e; }
.cm-text { font-size: 30px; margin: 10px 0; }
.cloze { color: #2a6be0; font-weight: bold; }
.nightMode .cloze, .night_mode .cloze { color: #7fb0ff; }
.cm-word { font-size: 44px; margin-top: 8px; }
.cm-pinyin { font-size: 22px; color: #c47f00; }
.cm-meaning { font-size: 17px; margin-top: 6px; }
.cm-sentence { font-size: 26px; }
.cm-sentencepinyin { font-size: 16px; color: #888; }
.cm-translation { font-size: 18px; color: #666; margin-top: 12px; }
.nightMode .cm-translation, .night_mode .cm-translation { color: #aaa; }
.cm-source { font-size: 13px; color: #999; margin-top: 16px; }
.cm-notes { font-size: 15px; margin-top: 10px; }
${IMAGE_CSS}${MEANING_CSS}`;

// The default card: a frame from the video above the sentence, where the
// picked word is the blank with its English meaning as the hint; the back
// reveals it, adds the word, its pinyin and its English meaning, plays the
// sentence audio and shows the English for the whole sentence.
export const DEFAULT_LAYOUT: Layout = {
  front: ['Image', 'Text'],
  back: ['Image', 'Text', 'Divider', 'Word', 'Pinyin', 'Meaning', 'Audio', 'Translation', 'Source'],
  css: DEFAULT_CSS,
  custom: false,
  frontHtml: '',
  backHtml: '',
};

export const FIELD_LABELS: Record<Block, string> = {
  Text: 'Sentence with blank',
  Word: 'Word',
  Pinyin: 'Word pinyin',
  Meaning: 'Word meaning',
  Sentence: 'Sentence (no blank)',
  SentencePinyin: 'Sentence pinyin',
  Translation: 'Sentence English',
  Audio: 'Audio',
  Source: 'Video link',
  Notes: 'Notes',
  Image: 'Picture from the video',
  Divider: '── Divider ──',
};

function blockHtml(b: Block): string {
  switch (b) {
    case 'Divider':
      return '<hr id="answer">';
    case 'Text':
      return '<div class="cm-text">{{cloze:Text}}</div>';
    case 'Audio':
      return '{{Audio}}';
    default:
      return `{{#${b}}}<div class="cm-${b.toLowerCase()}">{{${b}}}</div>{{/${b}}}`;
  }
}

/** Anki templates for a layout: question format, answer format and CSS. */
export function templatesFor(layout: Layout): { qfmt: string; afmt: string; css: string } {
  if (layout.custom) return { qfmt: layout.frontHtml, afmt: layout.backHtml, css: layout.css };
  return {
    qfmt: layout.front.map(blockHtml).join('\n'),
    afmt: layout.back.map(blockHtml).join('\n'),
    css: layout.css,
  };
}

/**
 * Anki needs the cloze field on the front, or the note makes no cards. Returns
 * a problem to show the user, or null.
 */
export function layoutProblem(layout: Layout): string | null {
  const { qfmt, afmt } = templatesFor(layout);
  if (!/\{\{cloze:Text\}\}/.test(qfmt)) return 'The front must include "Sentence with blank" ({{cloze:Text}}), or Anki makes no cards.';
  if (!/\{\{cloze:Text\}\}/.test(afmt)) return 'The back should include "Sentence with blank" too, so the answer shows the word in its sentence.';
  return null;
}

// Earlier defaults, to recognise a layout nobody has changed (and bring it
// up to the current default) without touching one the user made.
const PAST_DEFAULTS: { front: string[]; back: string[] }[] = [
  { front: ['Text'], back: ['Text', 'Divider', 'Word', 'Pinyin', 'Audio', 'Translation', 'Source'] },
  { front: ['Image', 'Text'], back: ['Image', 'Text', 'Divider', 'Word', 'Pinyin', 'Audio', 'Translation', 'Source'] },
];

/** The current layout revision; store.json records which one it has seen. */
export const LAYOUT_REV = 3;

/**
 * Bring a layout saved at an earlier revision up to date: an unchanged
 * default becomes the current default (picture: rev 2, word meaning on the
 * back: rev 3), and any layout gets the CSS the new blocks need.
 */
export function upgradeLayout(l: Layout): Layout {
  const same = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);
  const out = { ...l };
  if (!out.custom && PAST_DEFAULTS.some((d) => same(out.front, d.front) && same(out.back, d.back))) {
    out.front = [...DEFAULT_LAYOUT.front];
    out.back = [...DEFAULT_LAYOUT.back];
  }
  if (!out.css.includes('.cm-image')) out.css = `${out.css.trimEnd()}\n${IMAGE_CSS}`;
  if (!out.css.includes('.cm-meaning small')) out.css = `${out.css.trimEnd()}\n${MEANING_CSS}`;
  return out;
}

export function normalizeLayout(raw: Partial<Layout> | undefined): Layout {
  const ok = (bs: unknown): Block[] | null =>
    Array.isArray(bs) ? (bs.filter((b) => b === 'Divider' || (FIELD_NAMES as readonly string[]).includes(b)) as Block[]) : null;
  return {
    front: ok(raw?.front) ?? DEFAULT_LAYOUT.front,
    back: ok(raw?.back) ?? DEFAULT_LAYOUT.back,
    css: typeof raw?.css === 'string' ? raw.css : DEFAULT_CSS,
    custom: !!raw?.custom,
    frontHtml: typeof raw?.frontHtml === 'string' ? raw.frontHtml : '',
    backHtml: typeof raw?.backHtml === 'string' ? raw.backHtml : '',
  };
}

// ---------------------- Anki-style template rendering ----------------------

/** Anki's cloze rendering for card number `ord` (1-based). */
export function renderCloze(text: string, ord: number, side: 'front' | 'back'): string {
  return text.replace(/\{\{c(\d+)::([\s\S]*?)(?:::([\s\S]*?))?\}\}/g, (_m, n, body, hint) => {
    if (Number(n) !== ord) return body;
    return side === 'front' ? `<span class="cloze">[${hint || '...'}]</span>` : `<span class="cloze">${body}</span>`;
  });
}

const stripHtml = (s: string) => s.replace(/<[^>]*>/g, '');

/**
 * Render a template with a note's fields, enough like Anki for a faithful
 * preview: {{Field}}, {{cloze:Field}}, {{text:Field}}, {{FrontSide}},
 * {{#Field}}…{{/Field}} and {{^Field}}…{{/Field}}. [sound:x] is left in place
 * for the caller to turn into a player.
 */
export function renderTemplate(tpl: string, fields: Partial<Fields>, opts: { side: 'front' | 'back'; ord: number; frontSide?: string }): string {
  const val = (name: string) => (fields as Record<string, string>)[name.trim()] ?? '';
  let out = tpl;
  // Sections, innermost first, until none are left.
  const section = /\{\{([#^])\s*([^}]+?)\s*\}\}([\s\S]*?)\{\{\/\s*\2\s*\}\}/;
  for (let guard = 0; guard < 100 && section.test(out); guard++) {
    out = out.replace(section, (_m, kind, name, inner) => {
      // As in Anki, a field holding only a picture or a sound still counts.
      const filled = stripHtml(val(name)).trim() !== '' || /\[sound:|<img\b/i.test(val(name));
      return (kind === '#') === filled ? inner : '';
    });
  }
  return out.replace(/\{\{([^}]+)\}\}/g, (_m, expr: string) => {
    const e = expr.trim();
    if (e === 'FrontSide') return opts.frontSide ?? '';
    const [filter, name] = e.includes(':') ? [e.slice(0, e.lastIndexOf(':')), e.slice(e.lastIndexOf(':') + 1)] : ['', e];
    if (filter === 'cloze') return renderCloze(val(name), opts.ord, opts.side);
    if (filter === 'text') return stripHtml(val(name));
    return val(name);
  });
}

/** Render both sides of card `ord` of a note. */
export function renderCard(layout: Layout, fields: Partial<Fields>, ord = 1) {
  const { qfmt, afmt } = templatesFor(layout);
  const front = renderTemplate(qfmt, fields, { side: 'front', ord });
  const back = renderTemplate(afmt, fields, { side: 'back', ord, frontSide: front });
  return { front, back };
}

export const soundFiles = (html: string) => [...html.matchAll(/\[sound:([^\]]+)\]/g)].map((m) => m[1]);
export const isFieldName = (s: string): s is FieldName => (FIELD_NAMES as readonly string[]).includes(s);
