// Turns a video's caption tracks into what the app renders: lines with
// timings, tokens (word + contextual pinyin), an English line where one can be
// found, and a dictionary of every word that appears.

import { alignTranslations, chooseTrack, isChinese, mergeFragments, type Cue, type TrackInfo } from './captions.ts';
import { dictionaryFor, tokenize, type DictEntry, type Token } from './chinese.ts';
import { getVideoCaptions, type VideoCaptions } from './youtube.ts';
import fixture from './fixtures/demo-captions.json' with { type: 'json' };

export interface Line {
  start: number;
  end: number;
  text: string;
  tokens: Token[];
  en: string;
}

export interface Transcript {
  videoId: string;
  title: string;
  channel: string;
  tracks: TrackInfo[];
  track: TrackInfo;
  lines: Line[];
  dict: Record<string, DictEntry>;
  source: string;
  /** 'pinyin': the only Chinese captions are written in pinyin, not characters. */
  notice?: 'pinyin';
}

const HAN = /\p{Script=Han}/u;

/**
 * Some channels upload pinyin under a "Chinese" track and burn the characters
 * into the picture. Such a track has (next to) no Han characters at all.
 */
export function isPinyinOnly(cues: Cue[]): boolean {
  const withText = cues.filter((c) => c.text.trim());
  if (!withText.length) return false;
  const han = withText.filter((c) => HAN.test(c.text)).length;
  return han / withText.length < 0.2 && withText.some((c) => /[a-zü]/i.test(c.text));
}

export function buildLines(cues: Cue[], english: Cue[] | null, auto: boolean): Line[] {
  const merged = auto ? mergeFragments(cues) : cues;
  const en = english?.length ? alignTranslations(merged, english) : [];
  return merged.map((c, i) => ({ start: c.start, end: c.end, text: c.text, tokens: tokenize(c.text), en: en[i] ?? '' }));
}

const cache = new Map<string, { at: number; value: Transcript }>();
const TTL = 6 * 60 * 60 * 1000;

export async function getTranscript(videoId: string, lang?: string): Promise<Transcript> {
  const key = `${videoId}|${lang ?? ''}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.value;

  const video: VideoCaptions = process.env.CM_FAKE_CAPTIONS ? fakeVideo() : await getVideoCaptions(videoId);
  let track = chooseTrack(video.tracks, lang)!;
  let cues = await track.fetchCues();
  let notice: Transcript['notice'];

  // A "Chinese" track that is really pinyin: try the video's other Chinese
  // tracks (another upload, or YouTube's automatic one) for real characters.
  if (isChinese(track.code) && isPinyinOnly(cues)) {
    let found = false;
    for (const other of video.tracks) {
      if (other === track || !isChinese(other.code)) continue;
      try {
        const c = await other.fetchCues();
        if (c.length && !isPinyinOnly(c)) {
          track = other;
          cues = c;
          found = true;
          break;
        }
      } catch {
        /* try the next one */
      }
    }
    if (!found) notice = 'pinyin';
  }

  // English for each line: a human-made English track beats YouTube's machine
  // translation of the Chinese track. Translation is a nice-to-have; failures
  // just leave the English blank.
  let english: Cue[] | null = null;
  if (isChinese(track.code)) {
    for (const get of [video.english, track.fetchEnglish]) {
      if (!get) continue;
      try {
        english = await get();
        if (english.length) break;
      } catch {
        /* try the next source */
      }
    }
  }

  const lines = buildLines(cues, english, track.auto);
  const value: Transcript = {
    videoId,
    title: video.title,
    channel: video.channel,
    tracks: video.tracks.map(({ code, name, auto }) => ({ code, name, auto })),
    track: { code: track.code, name: track.name, auto: track.auto },
    lines,
    dict: dictionaryFor(lines.flatMap((l) => l.tokens)),
    source: video.source,
    ...(notice ? { notice } : {}),
  };
  cache.set(key, { at: Date.now(), value });
  if (cache.size > 200) cache.delete(cache.keys().next().value!);
  return value;
}

// CM_FAKE_CAPTIONS=1 serves a canned transcript for every video, so the app
// can be developed and tested where YouTube refuses caption requests.
function fakeVideo(): VideoCaptions {
  return {
    title: fixture.title,
    channel: fixture.channel,
    tracks: [
      {
        code: 'zh-Hans',
        name: 'Chinese (Simplified) — demo',
        auto: false,
        fetchCues: async () => fixture.cues,
        fetchEnglish: async () => fixture.english,
      },
    ],
    source: 'fake',
  };
}
