// Client side of the card collection. The server (data/store.json on the
// PC) is the source of truth; this keeps a copy for rendering and refreshes
// it, polling while any card's audio is still being cut.

import { useEffect, useSyncExternalStore } from 'react';
import { DEFAULT_LAYOUT } from './layout';
import type { Card, Layout, NewCard } from './types';

async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  let data: any = null;
  try {
    data = await res.json();
  } catch {
    /* empty */
  }
  if (!res.ok) throw new Error(data?.error || `Request failed (${res.status})`);
  return data as T;
}

interface State {
  cards: Card[];
  decks: string[];
  layout: Layout;
  loaded: boolean;
  error: string | null;
}

let state: State = { cards: [], decks: [], layout: DEFAULT_LAYOUT, loaded: false, error: null };
const listeners = new Set<() => void>();
const set = (patch: Partial<State>) => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

let pollTimer = 0;
function schedulePoll() {
  clearTimeout(pollTimer);
  if (state.cards.some((c) => c.audio.state === 'pending' || c.image?.state === 'pending')) pollTimer = window.setTimeout(refresh, 1500);
}

export async function refresh() {
  try {
    const [{ cards, decks }, { layout }] = await Promise.all([
      req<{ cards: Card[]; decks: string[] }>('GET', '/api/cards'),
      req<{ layout: Layout }>('GET', '/api/layout'),
    ]);
    set({ cards, decks, layout, loaded: true, error: null });
  } catch (e: any) {
    set({ loaded: true, error: e.message });
  }
  schedulePoll();
}

const replaceCard = (card: Card) => {
  const has = state.cards.some((c) => c.id === card.id);
  const cards = has ? state.cards.map((c) => (c.id === card.id ? card : c)) : [card, ...state.cards];
  set({ cards, decks: [...new Set(cards.map((c) => c.deck))].sort() });
  schedulePoll();
  return card;
};

export const cardsApi = {
  create: async (c: NewCard) => replaceCard((await req<{ card: Card }>('POST', '/api/cards', c)).card),
  update: async (id: string, patch: Partial<Card>) => replaceCard((await req<{ card: Card }>('PUT', `/api/cards/${id}`, patch)).card),
  /** Take the picture again, at `time` seconds if given. */
  retakeImage: async (id: string, time?: number) => replaceCard((await req<{ card: Card }>('POST', `/api/cards/${id}/image`, { time })).card),
  removeImage: async (id: string) => replaceCard((await req<{ card: Card }>('DELETE', `/api/cards/${id}/image`)).card),
  recutAudio: async (id: string) => replaceCard((await req<{ card: Card }>('POST', `/api/cards/${id}/audio`)).card),
  remove: async (id: string) => {
    await req('DELETE', `/api/cards/${id}`);
    const cards = state.cards.filter((c) => c.id !== id);
    set({ cards, decks: [...new Set(cards.map((c) => c.deck))].sort() });
  },
  saveLayout: async (layout: Layout) => {
    const r = await req<{ layout: Layout }>('PUT', '/api/layout', layout);
    set({ layout: r.layout });
    return r.layout;
  },
};

export function useCardsState(): State {
  const s = useSyncExternalStore(subscribe, () => state);
  useEffect(() => {
    if (!state.loaded) refresh();
  }, []);
  return s;
}

export const mediaUrl = (file: string) => `/api/media/${encodeURIComponent(file)}`;

export interface ExportOptions {
  deck?: string;
  onlyNew?: boolean;
}

/**
 * Fetch an .apkg and hand it to the user: the share sheet where available
 * (HTTPS on iPhone: pick AnkiMobile), else a normal download.
 */
export async function exportDeck(opts: ExportOptions): Promise<{ notes: number; cards: number; missingAudio: number }> {
  const q = new URLSearchParams();
  if (opts.deck) q.set('deck', opts.deck);
  if (opts.onlyNew) q.set('only', 'new');
  const res = await fetch(`/api/export.apkg?${q}`);
  if (!res.ok) {
    const e = await res.json().catch(() => null);
    throw new Error(e?.error || `Export failed (${res.status})`);
  }
  const blob = await res.blob();
  const cd = res.headers.get('Content-Disposition') ?? '';
  const name = decodeURIComponent(/filename\*=UTF-8''([^;]+)/.exec(cd)?.[1] ?? 'Caption Miner.apkg');
  const file = new File([blob], name, { type: 'application/octet-stream' });
  let shared = false;
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      shared = true;
    } catch (e: any) {
      if (e.name === 'AbortError') shared = true;
    }
  }
  if (!shared) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 30_000);
  }
  refresh();
  return {
    notes: Number(res.headers.get('X-Export-Notes') ?? 0),
    cards: Number(res.headers.get('X-Export-Cards') ?? 0),
    missingAudio: Number(res.headers.get('X-Export-Missing-Audio') ?? 0),
  };
}

/**
 * Cards made by the first version of the app lived in this browser's
 * localStorage. Move them to the server once (they get audio when the card
 * editor's "Cut audio" is pressed), then drop the local copy.
 */
export async function migrateLegacyCards(): Promise<number> {
  const raw = localStorage.getItem('cm.cards');
  if (!raw) return 0;
  let old: any[] = [];
  try {
    old = JSON.parse(raw);
  } catch {
    localStorage.removeItem('cm.cards');
    return 0;
  }
  if (!Array.isArray(old) || !old.length) {
    localStorage.removeItem('cm.cards');
    return 0;
  }
  const esc = (s: string) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const cards = old.map((c) => ({
    deck: 'Chinese Mining',
    videoId: c.videoId,
    videoTitle: c.videoTitle,
    channel: c.channel,
    start: c.start,
    end: c.end,
    fields: {
      Text: c.cloze,
      Word: (c.words ?? []).map((w: any) => esc(w.w)).join('、'),
      Pinyin: (c.words ?? []).map((w: any) => esc(String(w.p).replace(/ /g, ''))).join(' / '),
      Meaning: (c.words ?? []).map((w: any) => esc((w.d ?? []).slice(0, 3).join('; '))).join('<br>'),
      Sentence: esc(c.sentence),
      SentencePinyin: esc(c.pinyin),
      Translation: esc(c.en),
      Source: `<a href="https://youtu.be/${c.videoId}?t=${Math.floor(c.start)}">${esc(c.videoTitle || 'YouTube')}</a>`,
      Notes: esc(c.notes),
    },
  }));
  const r = await req<{ imported: number }>('POST', '/api/cards/import', { cards });
  localStorage.setItem('cm.cards.migrated', raw);
  localStorage.removeItem('cm.cards');
  await refresh();
  return r.imported;
}
