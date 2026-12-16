// Pure caption helpers: parse YouTube's json3 timed-text format, choose a
// track, and line up an English track against the Chinese one. No network
// here, so all of it is unit-tested (captions.test.ts).

export interface Cue {
  start: number; // seconds
  end: number; // seconds
  text: string;
}

export interface TrackInfo {
  code: string; // language code, e.g. "zh-Hans", "zh-TW"
  name: string; // human label
  auto: boolean; // YouTube speech-recognition track
}

interface Json3 {
  events?: Array<{
    tStartMs?: number;
    dDurationMs?: number;
    aAppend?: number;
    segs?: Array<{ utf8?: string }>;
  }>;
}

/**
 * json3 → cues. Manual tracks give one event per caption. Auto-generated
 * tracks give one event per rolling caption plus `aAppend` events holding just
 * a newline; dropping blank events leaves one cue per spoken chunk.
 * Overlaps are clipped so exactly one cue is "current" at any time.
 */
export function parseJson3(data: Json3 | string): Cue[] {
  const doc: Json3 = typeof data === 'string' ? JSON.parse(data) : data;
  const cues: Cue[] = [];
  for (const ev of doc.events ?? []) {
    if (!ev.segs || ev.aAppend) continue;
    const text = ev.segs.map((s) => s.utf8 ?? '').join('').replace(/\s*\n\s*/g, ' ').trim();
    if (!text) continue;
    const start = (ev.tStartMs ?? 0) / 1000;
    const end = start + (ev.dDurationMs ?? 2000) / 1000;
    cues.push({ start, end, text });
  }
  cues.sort((a, b) => a.start - b.start);
  for (let i = 0; i < cues.length - 1; i++) {
    if (cues[i].end > cues[i + 1].start) cues[i].end = Math.max(cues[i].start + 0.05, cues[i + 1].start);
  }
  return cues;
}

const ZH_PREFERENCE = ['zh-Hans', 'zh-CN', 'zh', 'zh-SG', 'zh-Hant', 'zh-TW', 'zh-HK'];

export const isChinese = (code: string) => /^zh/i.test(code) || /^cmn/i.test(code) || /^yue/i.test(code);

/**
 * Pick the track to show: the one the user asked for if it exists, else the
 * best Chinese track — human-made before auto-generated, simplified before
 * traditional — else whatever comes first.
 */
export function chooseTrack<T extends TrackInfo>(tracks: T[], wanted?: string): T | undefined {
  if (wanted) {
    const exact = tracks.find((t) => t.code === wanted);
    if (exact) return exact;
  }
  const rank = (t: T) => {
    const pref = ZH_PREFERENCE.findIndex((p) => t.code.toLowerCase() === p.toLowerCase());
    const zh = isChinese(t.code);
    return (zh ? 0 : 1000) + (t.auto ? 100 : 0) + (pref < 0 ? 50 : pref);
  };
  return [...tracks].sort((a, b) => rank(a) - rank(b))[0];
}

/**
 * Attach a translation to each cue: every translated cue goes to the
 * original cue it overlaps most, and each original cue's share is joined in
 * time order. Timings of two tracks of one video rarely match exactly, so
 * matching on overlap (not equality) is what makes this work.
 */
export function alignTranslations(cues: Cue[], translated: Cue[]): string[] {
  const buckets: string[][] = cues.map(() => []);
  let j = 0;
  for (const t of translated) {
    let best = -1;
    let bestOverlap = 0;
    // cues are sorted; start scanning near the last match.
    while (j > 0 && cues[j].start > t.start) j--;
    for (let i = j; i < cues.length && cues[i].start < t.end; i++) {
      const overlap = Math.min(cues[i].end, t.end) - Math.max(cues[i].start, t.start);
      if (overlap > bestOverlap) {
        bestOverlap = overlap;
        best = i;
      }
    }
    if (best >= 0) {
      buckets[best].push(t.text);
      j = best;
    }
  }
  return buckets.map((b) => b.join(' '));
}

/**
 * Auto-generated Chinese tracks come in tiny fragments with no punctuation.
 * Merge consecutive fragments into lines of a readable size, breaking on a
 * pause between them or once a line is long enough. Manual tracks are left
 * alone (their line breaks are the subtitler's).
 */
export function mergeFragments(cues: Cue[], maxChars = 18, maxGap = 0.6): Cue[] {
  const out: Cue[] = [];
  for (const c of cues) {
    const last = out[out.length - 1];
    if (last && c.start - last.end <= maxGap && Array.from(last.text + c.text).length <= maxChars) {
      last.text = joinText(last.text, c.text);
      last.end = c.end;
    } else {
      out.push({ ...c });
    }
  }
  return out;
}

// Join without a space between Chinese characters, with one otherwise.
function joinText(a: string, b: string): string {
  const han = /\p{Script=Han}/u;
  const lastA = Array.from(a).pop() ?? '';
  const firstB = Array.from(b)[0] ?? '';
  return han.test(lastA) && han.test(firstB) ? a + b : `${a} ${b}`;
}

/** Accept a bare id, watch/shorts/youtu.be/embed URLs. */
export function parseVideoId(input: string): string | null {
  const s = input.trim();
  if (/^[\w-]{11}$/.test(s)) return s;
  const m =
    /(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/|v\/))([\w-]{11})/.exec(s);
  return m ? m[1] : null;
}
