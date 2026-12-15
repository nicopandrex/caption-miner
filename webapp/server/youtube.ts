// Everything that talks to YouTube. This is the "unofficial" part: search and
// caption tracks come from YouTube's internal web API (via youtubei.js), with
// yt-dlp as a fallback if it is installed. Neither is a sanctioned API, so
// expect to update these packages now and then when YouTube changes things.
//
// YouTube refuses most of these calls from cloud/datacenter IPs ("Sign in to
// confirm you're not a bot"). Run this server from a home connection; if it is
// still refused, YT_COOKIE / YT_COOKIES_FILE pass your own login cookies.

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { Innertube, Log } from 'youtubei.js';
import { parseJson3, type Cue, type TrackInfo, isChinese } from './captions.ts';

const run = promisify(execFile);

Log.setLevel(Log.Level.NONE);

let ytPromise: Promise<Innertube> | null = null;
function yt(): Promise<Innertube> {
  ytPromise ??= Innertube.create({
    retrieve_player: false,
    cookie: process.env.YT_COOKIE || undefined,
  }).catch((e) => {
    ytPromise = null; // let the next request retry
    throw e;
  });
  return ytPromise;
}

// ------------------------------- search -----------------------------------

export interface VideoSummary {
  id: string;
  title: string;
  channel: string;
  duration: string;
  views: string;
  published: string;
  thumbnail: string;
}

// youtubei.js search objects carry their own continuation; keep recent ones
// so "Load more" can ask for the next page by an opaque token.
const continuations = new Map<string, any>();
let contSeq = 0;

function remember(search: any): string | null {
  if (!search?.has_continuation) return null;
  const key = `c${++contSeq}`;
  continuations.set(key, search);
  if (continuations.size > 100) continuations.delete(continuations.keys().next().value!);
  return key;
}

function summarize(results: any[]): VideoSummary[] {
  const out: VideoSummary[] = [];
  for (const r of results ?? []) {
    if (r?.type !== 'Video' || !r.id) continue;
    out.push({
      id: r.id,
      title: r.title?.toString() ?? '',
      channel: r.author?.name ?? '',
      duration: r.duration?.text ?? '',
      views: r.short_view_count?.toString() || r.view_count?.toString() || '',
      published: r.published?.toString() ?? '',
      thumbnail: `https://i.ytimg.com/vi/${r.id}/mqdefault.jpg`,
    });
  }
  return out;
}

export async function search(query: string, captionsOnly: boolean) {
  const client = await yt();
  const res: any = await client.search(query, {
    type: 'video',
    ...(captionsOnly ? { features: ['subtitles'] } : {}),
  } as any);
  return { videos: summarize(res.results), next: remember(res) };
}

export async function searchMore(token: string) {
  const prev = continuations.get(token);
  if (!prev) throw new Error('This page of results has expired. Search again.');
  continuations.delete(token);
  const res: any = await prev.getContinuation();
  return { videos: summarize(res.results), next: remember(res) };
}

export async function suggestions(query: string): Promise<string[]> {
  const client = await yt();
  return (await client.getSearchSuggestions(query)).slice(0, 8);
}

// ------------------------------- captions ---------------------------------

export interface RemoteTrack extends TrackInfo {
  fetchCues(): Promise<Cue[]>;
  /** Same track machine-translated to English by YouTube, if offered. */
  fetchEnglish?: () => Promise<Cue[]>;
}

export interface VideoCaptions {
  title: string;
  channel: string;
  tracks: RemoteTrack[];
  /** Separate human-made English track, if the video has one. */
  english?: () => Promise<Cue[]>;
  source: string;
}

async function fetchJson3(url: string, extra: Record<string, string> = {}): Promise<Cue[]> {
  const u = new URL(url);
  u.searchParams.set('fmt', 'json3');
  for (const [k, v] of Object.entries(extra)) u.searchParams.set(k, v);
  const res = await fetch(u, { headers: { 'Accept-Language': 'en-US,en;q=0.9' } });
  if (!res.ok) throw new Error(`timedtext ${res.status}`);
  const body = await res.text();
  // A timedtext URL that wants a proof-of-origin token answers 200 with an
  // empty body rather than an error; treat that as a failure.
  if (!body.trim()) throw new Error('empty caption response');
  return parseJson3(body);
}

// Clients tried in order. Mobile-app clients tend to hand out caption URLs
// that work without the proof-of-origin token the web client now needs.
const CLIENTS = ['IOS', 'ANDROID', 'MWEB', 'WEB', 'TV'] as const;

async function viaInnertube(id: string): Promise<VideoCaptions> {
  const client = await yt();
  const errors: string[] = [];
  for (const c of CLIENTS) {
    try {
      const info: any = await client.getBasicInfo(id, { client: c } as any);
      const status = info.playability_status?.status;
      const raw: any[] = info.captions?.caption_tracks ?? [];
      if (!raw.length) {
        errors.push(`${c}: ${status === 'OK' ? 'no caption tracks' : status}`);
        continue;
      }
      const tracks: RemoteTrack[] = raw.map((t) => ({
        code: t.language_code,
        name: t.name?.toString() || t.language_code,
        auto: t.kind === 'asr',
        fetchCues: () => fetchJson3(t.base_url),
        fetchEnglish: t.is_translatable === false ? undefined : () => fetchJson3(t.base_url, { tlang: 'en' }),
      }));
      // Probe one track: if its URL is refused, try the next client.
      const probe = tracks.find((t) => isChinese(t.code)) ?? tracks[0];
      try {
        const cues = await probe.fetchCues();
        probe.fetchCues = async () => cues;
      } catch (e: any) {
        errors.push(`${c}: ${e.message}`);
        continue;
      }
      const en = raw.find((t) => /^en/.test(t.language_code) && t.kind !== 'asr');
      return {
        title: info.basic_info?.title ?? '',
        channel: info.basic_info?.author ?? '',
        tracks,
        english: en ? () => fetchJson3(en.base_url) : undefined,
        source: `innertube:${c}`,
      };
    } catch (e: any) {
      errors.push(`${c}: ${e.message?.split('\n')[0]}`);
    }
  }
  throw new Error(errors.join('; '));
}

// The transcript panel's endpoint ("Show transcript" on youtube.com).
async function viaTranscript(id: string): Promise<VideoCaptions> {
  const client = await yt();
  const info: any = await client.getInfo(id);
  const transcript: any = await info.getTranscript();
  const segs: any[] = transcript?.transcript?.content?.body?.initial_segments ?? [];
  const cues: Cue[] = segs
    .filter((s) => s.snippet)
    .map((s) => ({ start: Number(s.start_ms) / 1000, end: Number(s.end_ms) / 1000, text: s.snippet.toString().trim() }))
    .filter((c) => c.text);
  if (!cues.length) throw new Error('empty transcript');
  const code = transcript.selectedLanguage || 'zh';
  return {
    title: info.basic_info?.title ?? '',
    channel: info.basic_info?.author ?? '',
    tracks: [{ code, name: code, auto: /auto/i.test(code), fetchCues: async () => cues }],
    source: 'innertube:transcript',
  };
}

let ytDlpAvailable: boolean | null = null;

async function viaYtDlp(id: string): Promise<VideoCaptions> {
  if (ytDlpAvailable === false) throw new Error('yt-dlp not installed');
  const args = ['-J', '--skip-download', '--no-warnings', '--no-playlist'];
  if (process.env.YT_COOKIES_FILE) args.push('--cookies', process.env.YT_COOKIES_FILE);
  args.push(`https://www.youtube.com/watch?v=${id}`);
  let stdout: string;
  try {
    ({ stdout } = await run(process.env.YT_DLP || 'yt-dlp', args, { maxBuffer: 64 * 1024 * 1024, timeout: 60_000 }));
    ytDlpAvailable = true;
  } catch (e: any) {
    if (e.code === 'ENOENT') ytDlpAvailable = false;
    throw new Error(`yt-dlp: ${(e.stderr || e.message || '').toString().trim().split('\n').pop()}`);
  }
  const meta = JSON.parse(stdout);
  const json3 = (list: any[] | undefined) => list?.find((f) => f.ext === 'json3')?.url as string | undefined;
  const tracks: RemoteTrack[] = [];
  for (const [code, list] of Object.entries<any[]>(meta.subtitles ?? {})) {
    const url = json3(list);
    if (url && code !== 'live_chat') tracks.push({ code, name: list[0]?.name || code, auto: false, fetchCues: () => fetchJson3(url) });
  }
  // automatic_captions lists every machine translation too; the original
  // speech-recognition track is the one suffixed "-orig".
  const auto = meta.automatic_captions ?? {};
  for (const [code, list] of Object.entries<any[]>(auto)) {
    if (!code.endsWith('-orig')) continue;
    const url = json3(list);
    if (url) tracks.push({ code: code.replace(/-orig$/, ''), name: `${code.replace(/-orig$/, '')} (auto)`, auto: true, fetchCues: () => fetchJson3(url) });
  }
  if (!tracks.length) throw new Error('yt-dlp: video has no captions');
  const enManual = Object.keys(meta.subtitles ?? {}).find((c) => /^en/.test(c));
  const enUrl = enManual ? json3(meta.subtitles[enManual]) : json3(auto.en);
  return {
    title: meta.title ?? '',
    channel: meta.uploader ?? meta.channel ?? '',
    tracks,
    english: enUrl ? () => fetchJson3(enUrl) : undefined,
    source: 'yt-dlp',
  };
}

export class CaptionsUnavailable extends Error {}

export async function getVideoCaptions(id: string): Promise<VideoCaptions> {
  const errors: string[] = [];
  for (const [name, fn] of [
    ['innertube', viaInnertube],
    ['transcript', viaTranscript],
    ['yt-dlp', viaYtDlp],
  ] as const) {
    try {
      return await fn(id);
    } catch (e: any) {
      errors.push(`${name} → ${e.message}`);
    }
  }
  const blocked = errors.some((e) => /LOGIN_REQUIRED|not a bot|429/i.test(e));
  throw new CaptionsUnavailable(
    blocked
      ? 'YouTube is blocking caption requests from this server ("confirm you\'re not a bot"). Run the server on your home internet, or set YT_COOKIES_FILE (see README).'
      : `Couldn't get captions for this video. Details: ${errors.join(' | ')}`,
  );
}
