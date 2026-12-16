// The two command-line tools the server drives: ffmpeg (bundled through the
// ffmpeg-static npm package, so nothing to install) and yt-dlp (used from
// PATH or YT_DLP if installed, otherwise downloaded once from yt-dlp's GitHub
// releases into webapp/bin/).

import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import ffmpegStatic from 'ffmpeg-static';

const run = promisify(execFile);
const here = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(here, '..');
export const DATA_DIR = path.resolve(process.env.CM_DATA_DIR || path.join(ROOT, 'data'));

export const ffmpegPath = (): string => {
  const p = process.env.FFMPEG || (ffmpegStatic as unknown as string | null);
  if (!p) throw new Error('ffmpeg not found. Install it, or set FFMPEG to its path.');
  return p;
};

// ------------------------------- yt-dlp -----------------------------------

function releaseAsset(): string {
  if (process.platform === 'win32') return 'yt-dlp.exe';
  if (process.platform === 'darwin') return 'yt-dlp_macos';
  return process.arch === 'arm64' ? 'yt-dlp_linux_aarch64' : 'yt-dlp_linux';
}

let ytDlpPromise: Promise<string> | null = null;
/** Whether the chosen yt-dlp understands --js-runtimes (2025.11 and later). */
let hasJsRuntimes = true;

/**
 * Does this yt-dlp run, and is it new enough? YouTube changes often, and
 * versions from before late 2025 can neither take --js-runtimes nor get most
 * videos any more, so an old copy on PATH is passed over for our own.
 */
async function check(cmd: string): Promise<'ok' | 'old' | 'missing'> {
  try {
    const { stdout } = await run(cmd, ['--help'], { timeout: 30_000, maxBuffer: 8 * 1024 * 1024 });
    return stdout.includes('--js-runtimes') ? 'ok' : 'old';
  } catch {
    return 'missing';
  }
}

async function download(dest: string): Promise<void> {
  const url = `https://github.com/yt-dlp/yt-dlp/releases/latest/download/${releaseAsset()}`;
  console.log(`Downloading yt-dlp from ${url}`);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Couldn't download yt-dlp (${res.status}). Install a current version yourself: https://github.com/yt-dlp/yt-dlp#installation`);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const tmp = `${dest}.part`;
  fs.writeFileSync(tmp, Buffer.from(await res.arrayBuffer()));
  fs.chmodSync(tmp, 0o755);
  fs.renameSync(tmp, dest);
  console.log(`yt-dlp saved to ${dest}`);
}

/** Path of a working, current yt-dlp, downloading the standalone build if needed. */
export function ytDlpPath(): Promise<string> {
  ytDlpPromise ??= (async () => {
    const own = path.join(ROOT, 'bin', releaseAsset());
    const old: string[] = [];
    for (const c of [process.env.YT_DLP, 'yt-dlp'].filter(Boolean) as string[]) {
      const r = await check(c);
      if (r === 'ok') return c;
      if (r === 'old') old.push(c);
    }
    if (old.length) console.log(`The yt-dlp on this computer (${old[0]}) is too old for YouTube; using the app's own copy instead.`);
    if (fs.existsSync(own)) {
      // Keep our copy current: YouTube breaks old versions every few weeks.
      await runTool(own, ['-U'], undefined, 120_000).catch((e) => console.log(`yt-dlp update check failed: ${e.message}`));
      if ((await check(own)) === 'ok') return own;
    }
    try {
      await download(own);
      if ((await check(own)) === 'ok') return own;
    } catch (e) {
      // No internet to GitHub: an old yt-dlp is better than none.
      if (!old.length) throw e;
      console.log(`${(e as Error).message}. Falling back to ${old[0]}.`);
    }
    if (!old.length) throw new Error("The downloaded yt-dlp doesn't run. Install it yourself: https://github.com/yt-dlp/yt-dlp#installation");
    hasJsRuntimes = false;
    return old[0];
  })().catch((e) => {
    ytDlpPromise = null;
    throw e;
  });
  return ytDlpPromise;
}

/**
 * Options every yt-dlp call gets. YouTube now needs a JavaScript runtime to
 * unlock most formats; Node is already running this server, so hand yt-dlp
 * this same node binary.
 */
export function ytDlpBaseArgs(): string[] {
  const args = ['--no-warnings', '--no-playlist', '--no-progress'];
  if (hasJsRuntimes) args.push('--js-runtimes', `node:${process.execPath}`);
  args.push('--ffmpeg-location', ffmpegPath());
  if (process.env.YT_COOKIES_FILE) args.push('--cookies', process.env.YT_COOKIES_FILE);
  return args;
}

export interface RunResult {
  stdout: string;
  stderr: string;
}

/**
 * Run a tool, streaming stdout lines to `onLine` (for progress). Rejects with
 * the last line of stderr, which is where yt-dlp and ffmpeg put the reason.
 */
export function runTool(cmd: string, args: string[], onLine?: (line: string) => void, timeoutMs = 30 * 60_000): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { windowsHide: true });
    let stdout = '';
    let stderr = '';
    let buf = '';
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, timeoutMs);
    child.stdout.on('data', (d: Buffer) => {
      const s = d.toString();
      stdout += s;
      if (!onLine) return;
      buf += s;
      const lines = buf.split(/\r?\n|\r/);
      buf = lines.pop() ?? '';
      lines.forEach(onLine);
    });
    child.stderr.on('data', (d: Buffer) => {
      stderr += d.toString();
      if (stderr.length > 200_000) stderr = stderr.slice(-100_000);
    });
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve({ stdout, stderr });
      else if (timedOut) reject(new Error(`${path.basename(cmd)} took too long (over ${Math.round(timeoutMs / 1000)} s) and was stopped`));
      else {
        const last = stderr.trim().split('\n').filter((l) => !/^\s*$/.test(l)).pop() || `exit code ${code}`;
        reject(new Error(last.replace(/^ERROR:\s*/, '')));
      }
    });
  });
}

export async function ytDlp(args: string[], onLine?: (l: string) => void, timeoutMs?: number) {
  const cmd = await ytDlpPath();
  return runTool(cmd, [...ytDlpBaseArgs(), ...args], onLine, timeoutMs);
}

export const ffmpeg = (args: string[], timeoutMs = 120_000) => runTool(ffmpegPath(), ['-hide_banner', '-loglevel', 'error', '-y', ...args], undefined, timeoutMs);
