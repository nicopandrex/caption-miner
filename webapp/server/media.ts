// Audio clips for cards, and whole videos for the app's own player (for
// videos whose owners block embedding). Both come from yt-dlp and are cached
// under data/cache/, so a video is downloaded at most once:
//   data/cache/audio/<id>.<ext>   the soundtrack, for cutting clips
//   data/cache/video/<id>.mp4     the video, for local playback (and clips)
// Clips are written to data/media/ as small mp3s.

import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, ffmpeg, ytDlp } from './tools.ts';

export const AUDIO_DIR = path.join(DATA_DIR, 'cache', 'audio');
export const VIDEO_DIR = path.join(DATA_DIR, 'cache', 'video');
export const MEDIA_DIR = path.join(DATA_DIR, 'media');
for (const d of [AUDIO_DIR, VIDEO_DIR, MEDIA_DIR]) fs.mkdirSync(d, { recursive: true });

const fake = () => !!process.env.CM_FAKE_CAPTIONS;
const watchUrl = (id: string) => `https://www.youtube.com/watch?v=${id}`;

export function findCached(dir: string, id: string): string | null {
  // Only finished files: "<id>.<ext>". In-progress downloads are named
  // "<id>.<ext>.part", "<id>.f137.mp4", "<id>.temp.mp4", "<id>.tmp.m4a".
  const re = new RegExp(`^${id.replace(/[-]/g, '\\-')}\\.[a-z0-9]+$`, 'i');
  const hit = fs.readdirSync(dir).find((f) => re.test(f));
  return hit ? path.join(dir, hit) : null;
}

// --------------------------------- audio ----------------------------------

const audioJobs = new Map<string, Promise<string>>();

/**
 * A local file with the video's sound: the downloaded video if there is one,
 * else the soundtrack, downloading it if needed (concurrent callers share one
 * download).
 */
export function ensureAudio(id: string): Promise<string> {
  const running = audioJobs.get(id);
  if (running) return running;
  const have = findCached(VIDEO_DIR, id) ?? findCached(AUDIO_DIR, id);
  if (have) return Promise.resolve(have);
  let job = audioJobs.get(id);
  if (!job) {
    job = (async () => {
      if (fake()) {
        // Fake mode (testing without YouTube): ten minutes of a quiet tone.
        const out = path.join(AUDIO_DIR, `${id}.m4a`);
        const tmp = path.join(AUDIO_DIR, `${id}.tmp.m4a`);
        await ffmpeg(['-f', 'lavfi', '-i', 'sine=frequency=330:duration=600', '-c:a', 'aac', '-b:a', '64k', tmp]);
        fs.renameSync(tmp, out);
        return out;
      }
      await ytDlp(['-f', 'ba[ext=m4a]/ba/b', '-o', path.join(AUDIO_DIR, '%(id)s.%(ext)s'), watchUrl(id)]);
      const got = findCached(AUDIO_DIR, id);
      if (!got) throw new Error('yt-dlp finished but no audio file was written');
      return got;
    })().finally(() => audioJobs.delete(id));
    audioJobs.set(id, job);
  }
  return job;
}

/** Cut [start, end] seconds of a video's sound into an mp3 at `out`. */
export async function cutClip(id: string, start: number, end: number, out: string): Promise<void> {
  const src = await ensureAudio(id);
  const s = Math.max(0, start);
  const dur = Math.max(0.3, end - s);
  const fadeOut = Math.max(0, dur - 0.08).toFixed(2);
  await ffmpeg([
    '-ss', s.toFixed(3), '-i', src, '-t', dur.toFixed(3),
    '-vn', '-ac', '1', '-ar', '44100', '-b:a', '96k',
    // Short fades so the clip doesn't start or end with a click.
    '-af', `afade=t=in:d=0.04,afade=t=out:st=${fadeOut}:d=0.08`,
    out,
  ]);
}

// --------------------------------- video ----------------------------------

export interface VideoStatus {
  state: 'idle' | 'downloading' | 'ready' | 'error';
  /** 0-100 for the part being downloaded. */
  progress: number;
  /** What is downloading: "video", "audio" or "merging". */
  phase: string;
  error?: string;
}

const videoStatus = new Map<string, VideoStatus>();

export function videoFile(id: string): string | null {
  const f = path.join(VIDEO_DIR, `${id}.mp4`);
  return fs.existsSync(f) ? f : null;
}

export function getVideoStatus(id: string): VideoStatus {
  if (videoFile(id)) return { state: 'ready', progress: 100, phase: 'done' };
  return videoStatus.get(id) ?? { state: 'idle', progress: 0, phase: '' };
}

/**
 * Start downloading a video for local playback (no-op if it's running or
 * done). Picks H.264 + AAC in an mp4, up to 720p, which iPhones play
 * natively; falls back to whatever mp4 exists.
 */
export function prepareVideo(id: string): VideoStatus {
  const now = getVideoStatus(id);
  if (now.state === 'ready' || now.state === 'downloading') return now;
  const status: VideoStatus = { state: 'downloading', progress: 0, phase: 'video' };
  videoStatus.set(id, status);
  (async () => {
    const out = path.join(VIDEO_DIR, `${id}.mp4`);
    if (fake()) {
      const tmp = path.join(VIDEO_DIR, `${id}.tmp.mp4`);
      await ffmpeg(
        ['-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=25:duration=90', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=90',
          '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'ultrafast', '-c:a', 'aac', '-shortest', '-movflags', '+faststart', tmp],
        300_000,
      );
      fs.renameSync(tmp, out);
      return;
    }
    let downloads = 0;
    await ytDlp(
      [
        '--newline', '--progress',
        '-f', 'bv*[height<=720][vcodec^=avc1]+ba[ext=m4a]/b[ext=mp4][height<=720]/b[ext=mp4]/18',
        '--merge-output-format', 'mp4',
        // Put the index at the front so playback can start before the end loads.
        '--postprocessor-args', 'Merger+ffmpeg:-movflags +faststart',
        '-o', path.join(VIDEO_DIR, '%(id)s.%(ext)s'),
        watchUrl(id),
      ],
      (line) => {
        if (/^\[download\] Destination:/.test(line)) {
          downloads++;
          status.phase = downloads > 1 ? 'audio' : 'video';
          status.progress = 0;
        }
        const m = /^\[download\]\s+([\d.]+)%/.exec(line);
        if (m) status.progress = Math.min(100, Number(m[1]));
        if (/^\[Merger\]/.test(line)) status.phase = 'merging';
      },
    );
    if (!videoFile(id)) throw new Error('yt-dlp finished but no mp4 was written');
  })()
    .then(() => videoStatus.set(id, { state: 'ready', progress: 100, phase: 'done' }))
    .catch((e: Error) => videoStatus.set(id, { state: 'error', progress: 0, phase: '', error: friendly(e.message) }));
  return status;
}

export function friendly(msg: string): string {
  if (/not a bot|LOGIN_REQUIRED|Sign in to confirm/i.test(msg)) {
    return 'YouTube is asking this computer to sign in ("confirm you\'re not a bot"). Set YT_COOKIES_FILE (see README) or try again later.';
  }
  if (/Private video|Video unavailable|This video is not available/i.test(msg)) return 'This video is unavailable.';
  return msg;
}

/** Disk used by the download cache, in bytes. */
export function cacheSize(): number {
  let total = 0;
  for (const d of [AUDIO_DIR, VIDEO_DIR]) for (const f of fs.readdirSync(d)) total += fs.statSync(path.join(d, f)).size;
  return total;
}

export function clearCache(): void {
  for (const d of [AUDIO_DIR, VIDEO_DIR]) {
    for (const f of fs.readdirSync(d)) {
      const id = f.split('.')[0];
      if (videoStatus.get(id)?.state === 'downloading' || audioJobs.has(id)) continue;
      fs.rmSync(path.join(d, f), { force: true });
    }
  }
  for (const [id, s] of videoStatus) if (s.state !== 'downloading') videoStatus.delete(id);
}
