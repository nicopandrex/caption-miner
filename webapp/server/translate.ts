// A meaning for a phrase of several words, used as the hint when the user
// blanks out a set phrase (话不多说 → "without further ado") instead of gluing
// each word's dictionary sense together. CC-CEDICT is tried first; most set
// phrases aren't in it, so then a machine translation: Google's free web
// endpoint (unofficial, but works from home connections), with MyMemory's free
// API as the fallback. MyMemory's human translation memory sometimes has the
// idiomatic rendering (话不多说 → "cut to the chase") where Google is literal,
// and sometimes nonsense, so it is offered as alternatives rather than chosen.
// Results are cached in memory; failures return null and the app keeps its
// word-by-word hint.

import { lookup } from './chinese.ts';

export interface PhraseMeaning {
  text: string;
  meaning: string;
  source: 'dictionary' | 'google' | 'mymemory';
  /** Other renderings to offer as one-tap choices. */
  alternatives: string[];
}

const cache = new Map<string, PhraseMeaning | null>();
const TIMEOUT = 6000;

async function getJson(url: string): Promise<any> {
  const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT), headers: { 'user-agent': 'Mozilla/5.0' } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function google(q: string): Promise<string> {
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=zh-CN&tl=en&dt=t&q=${encodeURIComponent(q)}`;
  const j = await getJson(url);
  return (j?.[0] ?? []).map((part: any[]) => part?.[0] ?? '').join('');
}

/** MyMemory: its machine translation plus close human translation-memory matches. */
async function myMemory(q: string): Promise<string[]> {
  const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(q)}&langpair=zh-CN|en`;
  const j = await getJson(url);
  if (Number(j?.responseStatus) !== 200) throw new Error(j?.responseDetails || 'MyMemory failed');
  const out = [j.responseData?.translatedText ?? ''];
  for (const m of j.matches ?? []) if (Number(m.match) >= 0.95 && m.segment === q) out.push(m.translation ?? '');
  return out;
}

const decode = (s: string) =>
  s.replace(/&apos;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

/** "Cut to the chase." → "cut to the chase": hints read better without sentence case. */
export function tidy(s: string): string {
  // Cloze syntax inside a hint would end the blank early.
  let t = s.replace(/::|\{\{|\}\}/g, ' ').replace(/\s+/g, ' ').trim().replace(/[.。!！]+$/, '').trim();
  // Lower-case a leading capital unless it's "I" or an acronym/name-like word.
  if (/^[A-Z][a-z]/.test(t) && !/^I\b/.test(t)) t = t[0].toLowerCase() + t.slice(1);
  return t;
}

export async function phraseMeaning(text: string): Promise<PhraseMeaning | null> {
  const q = text.trim();
  if (!q) return null;
  if (cache.has(q)) return cache.get(q)!;

  const entry = lookup(q);
  const [g, mm] = await Promise.all([google(q).catch(() => ''), myMemory(q).catch(() => [] as string[])]);
  // Unique, tidied, and actually English (a "translation" that is the Chinese again is no use).
  const seen = new Set<string>();
  const clean = (list: string[]) =>
    list
      .map((x) => tidy(decode(x)))
      .filter((x) => x && x.length <= 60 && !/\p{Script=Han}/u.test(x) && !seen.has(x.toLowerCase()) && seen.add(x.toLowerCase()));

  let result: PhraseMeaning | null = null;
  if (entry?.d?.length) {
    const meaning = entry.d.slice(0, 2).join('; ');
    seen.add(meaning.toLowerCase());
    result = { text: q, meaning, source: 'dictionary', alternatives: clean([g, ...mm]).slice(0, 3) };
  } else {
    const gs = clean([g]);
    const ms = clean(mm);
    if (gs.length) result = { text: q, meaning: gs[0], source: 'google', alternatives: ms.slice(0, 3) };
    else if (ms.length) result = { text: q, meaning: ms[0], source: 'mymemory', alternatives: ms.slice(1, 4) };
  }

  cache.set(q, result);
  // Don't remember failures for long: the network may be back next time.
  if (!result) setTimeout(() => cache.delete(q), 60_000);
  if (cache.size > 2000) cache.delete(cache.keys().next().value!);
  return result;
}
