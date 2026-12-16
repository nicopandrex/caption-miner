// Cards and the card layout, kept in data/store.json on this computer, with
// each card's audio clip in data/media/. Writes go to a temp file that is
// then renamed over the old one, so a crash can't leave half a file.

import fs from 'node:fs';
import path from 'node:path';
import { normalizeLayout } from '../src/lib/layout.ts';
import { FIELD_NAMES, type Card, type Fields, type Layout, type NewCard } from '../src/lib/types.ts';
import { cutClip, friendly, MEDIA_DIR } from './media.ts';
import { DATA_DIR } from './tools.ts';

interface StoreFile {
  version: 1;
  cards: Card[];
  layout: Layout;
}

const FILE = path.join(DATA_DIR, 'store.json');

function load(): StoreFile {
  try {
    const raw = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    return { version: 1, cards: Array.isArray(raw.cards) ? raw.cards : [], layout: normalizeLayout(raw.layout) };
  } catch (e: any) {
    if (e.code !== 'ENOENT') {
      // Keep the unreadable file rather than overwrite it.
      const bad = `${FILE}.unreadable-${Date.now()}`;
      fs.copyFileSync(FILE, bad);
      console.error(`store.json could not be read (${e.message}); copied it to ${bad} and started empty.`);
    }
    return { version: 1, cards: [], layout: normalizeLayout(undefined) };
  }
}

let db: StoreFile = load();
// Audio jobs that were running when the server stopped never finished.
for (const c of db.cards) if (c.audio.state === 'pending') c.audio = { state: 'none' };

let saveTimer: NodeJS.Timeout | null = null;
function save() {
  if (saveTimer) return;
  saveTimer = setTimeout(flush, 200);
}
export function flush() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(db, null, 1));
  fs.renameSync(tmp, FILE);
}

const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

function cleanFields(f: Partial<Record<string, unknown>> | undefined, base?: Fields): Fields {
  const out = {} as Fields;
  for (const name of FIELD_NAMES) {
    const v = f?.[name];
    out[name] = typeof v === 'string' ? v : (base?.[name] ?? '');
  }
  return out;
}

const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

export const listCards = () => db.cards;
export const getCard = (id: string) => db.cards.find((c) => c.id === id);
export const getLayout = () => db.layout;

export function setLayout(raw: Partial<Layout>): Layout {
  db.layout = normalizeLayout(raw);
  save();
  return db.layout;
}

export function createCard(input: Partial<NewCard>, withAudio = true): Card {
  if (!input.videoId || typeof input.videoId !== 'string') throw new Error('videoId is required');
  const now = Date.now();
  const start = num(input.start, 0);
  const end = num(input.end, start + 3);
  const card: Card = {
    id: newId(),
    deck: (input.deck || 'Chinese Mining').trim(),
    createdAt: now,
    updatedAt: now,
    exportedAt: null,
    videoId: input.videoId,
    videoTitle: String(input.videoTitle ?? ''),
    channel: String(input.channel ?? ''),
    start,
    end,
    clipStart: num(input.clipStart, Math.max(0, start - 0.25)),
    clipEnd: num(input.clipEnd, end + 0.35),
    fields: cleanFields(input.fields),
    audio: { state: 'none' },
  };
  card.fields.Audio = '';
  db.cards.unshift(card);
  save();
  if (withAudio) makeAudio(card.id);
  return card;
}

/** Edit fields, deck or clip range. A changed clip range re-cuts the audio. */
export function updateCard(id: string, patch: Partial<Card>): Card {
  const card = getCard(id);
  if (!card) throw new Error('No such card');
  if (patch.fields) card.fields = cleanFields(patch.fields, card.fields);
  if (typeof patch.deck === 'string' && patch.deck.trim()) card.deck = patch.deck.trim();
  const clipChanged =
    (typeof patch.clipStart === 'number' && patch.clipStart !== card.clipStart) || (typeof patch.clipEnd === 'number' && patch.clipEnd !== card.clipEnd);
  card.clipStart = Math.max(0, num(patch.clipStart, card.clipStart));
  card.clipEnd = Math.max(card.clipStart + 0.3, num(patch.clipEnd, card.clipEnd));
  card.updatedAt = Date.now();
  save();
  if (clipChanged) makeAudio(id);
  return card;
}

export function deleteCard(id: string): boolean {
  const card = getCard(id);
  if (!card) return false;
  db.cards = db.cards.filter((c) => c.id !== id);
  if (card.audio.file) fs.rmSync(path.join(MEDIA_DIR, card.audio.file), { force: true });
  save();
  return true;
}

export function markExported(ids: string[]) {
  const set = new Set(ids);
  const now = Date.now();
  for (const c of db.cards) if (set.has(c.id)) c.exportedAt = now;
  save();
}

/**
 * Cut (or re-cut) a card's clip in the background. Each cut gets a new file
 * name: Anki keeps the first file it saw under a name, so reusing one would
 * leave the old audio on re-import.
 */
export function makeAudio(id: string): void {
  const card = getCard(id);
  if (!card) return;
  const version = Date.now().toString(36);
  const file = `cm-${card.id}-${version}.mp3`;
  card.audio = { ...card.audio, state: 'pending', error: undefined };
  save();
  cutClip(card.videoId, card.clipStart, card.clipEnd, path.join(MEDIA_DIR, file))
    .then(() => {
      const c = getCard(id);
      if (!c) return fs.rmSync(path.join(MEDIA_DIR, file), { force: true });
      if (c.audio.file && c.audio.file !== file) fs.rmSync(path.join(MEDIA_DIR, c.audio.file), { force: true });
      c.audio = { state: 'ready', file };
      c.fields.Audio = `[sound:${file}]`;
      c.updatedAt = Date.now();
      save();
    })
    .catch((e: Error) => {
      const c = getCard(id);
      if (!c) return;
      c.audio = { ...c.audio, state: 'error', error: friendly(e.message) };
      save();
    });
}

export const decks = () => [...new Set(db.cards.map((c) => c.deck))].sort();
