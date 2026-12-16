import type { DictEntry, Token, Transcript, VideoSummary } from './types';

async function get<T>(path: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(path, { signal });
  let body: any = null;
  try {
    body = await res.json();
  } catch {
    /* non-JSON error page */
  }
  if (!res.ok) throw new Error(body?.error || `Request failed (${res.status})`);
  return body as T;
}

export interface SearchPage {
  videos: VideoSummary[];
  next: string | null;
}

export const api = {
  search: (q: string, captionsOnly: boolean, signal?: AbortSignal) =>
    get<SearchPage>(`/api/search?q=${encodeURIComponent(q)}&captions=${captionsOnly ? 1 : 0}`, signal),
  more: (token: string) => get<SearchPage>(`/api/search/more?token=${encodeURIComponent(token)}`),
  suggest: (q: string, signal?: AbortSignal) =>
    get<{ suggestions: string[] }>(`/api/suggest?q=${encodeURIComponent(q)}`, signal).then((r) => r.suggestions),
  transcript: (id: string, lang?: string, signal?: AbortSignal) =>
    get<Transcript>(`/api/transcript/${encodeURIComponent(id)}${lang ? `?lang=${encodeURIComponent(lang)}` : ''}`, signal),
  phrase: (q: string) =>
    get<{ phrase: { text: string; meaning: string; source: string; alternatives: string[] } | null }>(`/api/phrase?q=${encodeURIComponent(q)}`).then((r) => r.phrase),
  lookup: (w: string) => get<{ word: string; entry: DictEntry | null; tokens: Token[] }>(`/api/lookup?w=${encodeURIComponent(w)}`),
};

/** Same rules as the server's parseVideoId: bare id or any common YouTube URL. */
export function parseVideoId(input: string): string | null {
  const s = input.trim();
  if (/^[\w-]{11}$/.test(s) && /[A-Z0-9_-]/.test(s) && !/^[a-z]+$/.test(s)) return s;
  const m = /(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/|v\/))([\w-]{11})/.exec(s);
  return m ? m[1] : null;
}
