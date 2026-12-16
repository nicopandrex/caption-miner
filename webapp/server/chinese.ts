// Chinese text processing for caption lines: word segmentation, contextual
// pinyin and CC-CEDICT lookups. Runs on the server so the phone never has to
// download the ~20 MB dictionary: each transcript comes back pre-tokenised,
// with a compact dictionary of just the words it contains.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cut } from 'jieba-wasm';
import { pinyin as pinyinPro } from 'pinyin-pro';

export interface DictEntry {
  /** Dictionary pinyin with tone marks (CC-CEDICT's reading). */
  p: string;
  /** Definitions. */
  d: string[];
}

export interface Token {
  /** The token's text, exactly as it appears in the line. */
  w: string;
  /** Contextual pinyin with tone marks; "" for punctuation / non-Chinese. */
  p: string;
}

const here = path.dirname(fileURLToPath(import.meta.url));

// The extension already ships CC-CEDICT converted to JSON (word -> {pinyin,
// definitions}, simplified and traditional keys). Reuse that file instead of
// keeping a second 20 MB copy in the repo. CEDICT_PATH overrides it.
const DEFAULT_CEDICT = path.resolve(here, '../../extension/public/cedict.json');

let dict: Map<string, DictEntry> | null = null;
let maxWordLen = 1;

export function loadDictionary(file = process.env.CEDICT_PATH || DEFAULT_CEDICT): number {
  if (dict) return dict.size;
  const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, { pinyin: string; definitions: string[] }>;
  dict = new Map();
  for (const [word, entry] of Object.entries(raw)) {
    dict.set(word, { p: numberedToMarks(entry.pinyin), d: entry.definitions });
    if (word.length > maxWordLen) maxWordLen = word.length;
  }
  // Cap the forward-max-match window; CEDICT has a few very long entries
  // (idioms, proper names) that only slow matching down.
  maxWordLen = Math.min(maxWordLen, 8);
  return dict.size;
}

/** Test hook: install a small in-memory dictionary. */
export function setDictionaryForTests(entries: Record<string, { pinyin: string; definitions: string[] }>) {
  dict = new Map();
  maxWordLen = 1;
  for (const [word, entry] of Object.entries(entries)) {
    dict.set(word, { p: numberedToMarks(entry.pinyin), d: entry.definitions });
    maxWordLen = Math.max(maxWordLen, word.length);
  }
}

export function lookup(word: string): DictEntry | null {
  return dict?.get(word) ?? null;
}

const HAN = /\p{Script=Han}/u;
export const isHan = (s: string) => HAN.test(s);

/**
 * Segment a caption line into tokens.
 *
 * jieba gives good word boundaries, but it happily invents words CC-CEDICT
 * doesn't have (names, HMM-guessed compounds). A token the user can't look up
 * is useless here, so any Chinese token missing from the dictionary is re-split
 * by forward maximum matching against the dictionary, down to single
 * characters if need be. Every Chinese token that comes out is therefore
 * either a dictionary word or a single character.
 */
export function segment(text: string): string[] {
  let pieces: string[];
  try {
    pieces = cut(text, true);
  } catch {
    pieces = [text];
  }
  const out: string[] = [];
  for (const piece of pieces) {
    if (!piece) continue;
    if (!isHan(piece) || piece.length === 1 || !dict || dict.has(piece)) {
      out.push(piece);
      continue;
    }
    out.push(...forwardMaxMatch(piece));
  }
  return mergeNonHan(out);
}

function forwardMaxMatch(s: string): string[] {
  const chars = Array.from(s);
  const out: string[] = [];
  let i = 0;
  while (i < chars.length) {
    let len = Math.min(maxWordLen, chars.length - i);
    for (; len > 1; len--) {
      if (dict!.has(chars.slice(i, i + len).join(''))) break;
    }
    out.push(chars.slice(i, i + len).join(''));
    i += len;
  }
  return out;
}

// jieba splits Latin text into single words and spaces; glue runs of
// non-Chinese pieces back together so "hello world" stays one inert token.
function mergeNonHan(tokens: string[]): string[] {
  const out: string[] = [];
  for (const t of tokens) {
    const prev = out[out.length - 1];
    if (prev !== undefined && !isHan(prev) && !isHan(t) && !/^\p{P}+$/u.test(t) && !/^\p{P}+$/u.test(prev)) {
      out[out.length - 1] = prev + t;
    } else {
      out.push(t);
    }
  }
  return out;
}

/**
 * Tokenise a line and attach contextual pinyin. pinyin-pro is run over the
 * whole line (not token by token) so polyphones are read in context —
 * 银行 → yín háng, 行走 → xíng zǒu — then its per-character readings are
 * handed out to tokens by character offset.
 */
export function tokenize(text: string): Token[] {
  const words = segment(text);
  const perChar = pinyinPro(text, { type: 'all', toneType: 'symbol' }) as Array<{ origin: string; pinyin: string; isZh: boolean }>;
  const tokens: Token[] = [];
  let ci = 0;
  for (const w of words) {
    const n = Array.from(w).length;
    const readings = perChar.slice(ci, ci + n).filter((c) => c.isZh).map((c) => c.pinyin);
    ci += n;
    // For a multi-character dictionary word, CC-CEDICT's reading is the
    // better one: pinyin-pro misses some neutral tones (饺子 → "jiǎo zǐ").
    // Single characters keep pinyin-pro's reading, which is chosen from the
    // sentence around them (行 háng/xíng); CEDICT here has one reading each.
    const entry = n > 1 ? lookup(w) : null;
    if (entry && entry.p.split(' ').length === n && /^[\p{L} ]+$/u.test(entry.p)) {
      tokens.push({ w, p: entry.p.toLowerCase() });
      continue;
    }
    tokens.push({ w, p: readings.join(' ') });
  }
  return tokens;
}

/** Collect dictionary entries for every distinct Chinese token. */
export function dictionaryFor(tokens: Iterable<Token>): Record<string, DictEntry> {
  const out: Record<string, DictEntry> = {};
  for (const t of tokens) {
    if (out[t.w] || !isHan(t.w)) continue;
    const e = lookup(t.w);
    if (e) out[t.w] = e;
  }
  return out;
}

// ---- numbered pinyin -> tone marks (CC-CEDICT uses "xue2 xi2", "lu:4") ----

const TONES: Record<string, string[]> = {
  a: ['ā', 'á', 'ǎ', 'à'],
  e: ['ē', 'é', 'ě', 'è'],
  i: ['ī', 'í', 'ǐ', 'ì'],
  o: ['ō', 'ó', 'ǒ', 'ò'],
  u: ['ū', 'ú', 'ǔ', 'ù'],
  ü: ['ǖ', 'ǘ', 'ǚ', 'ǜ'],
};

export function numberedToMarks(s: string): string {
  return s
    .split(' ')
    .map((syl) => {
      const m = /^([a-zA-ZüÜ:]+)([1-5])$/.exec(syl);
      if (!m) return syl.replace(/u:/g, 'ü').replace(/U:/g, 'Ü');
      let base = m[1].replace(/u:/g, 'ü').replace(/U:/g, 'Ü').replace(/v/g, 'ü');
      const tone = Number(m[2]);
      if (tone === 5) return base;
      const lower = base.toLowerCase();
      // Standard placement: a or e takes the mark; in "ou" the o does;
      // otherwise the last vowel.
      let idx = lower.search(/[ae]/);
      if (idx < 0) idx = lower.indexOf('ou');
      if (idx < 0) {
        for (let i = lower.length - 1; i >= 0; i--) {
          if ('iouü'.includes(lower[i])) { idx = i; break; }
        }
      }
      if (idx < 0) return base;
      const v = lower[idx];
      let marked = TONES[v][tone - 1];
      if (base[idx] !== v) marked = marked.toUpperCase();
      return base.slice(0, idx) + marked + base.slice(idx + 1);
    })
    .join(' ');
}
