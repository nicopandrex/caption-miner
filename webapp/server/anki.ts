// .apkg export. An .apkg is a zip holding an Anki collection (SQLite,
// "collection.anki2", schema 11) plus the media files, numbered, with a
// "media" JSON mapping numbers to file names. AnkiMobile, AnkiDroid and
// desktop Anki all import it. The collection is built with sql.js (SQLite in
// WebAssembly), so there's nothing native to install.
//
// Re-exporting is safe: each note's guid is derived from the card's id, and
// the note type and decks have fixed ids, so Anki updates cards it already
// has instead of duplicating them (when the export is newer).

import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { zipSync } from 'fflate';
import initSqlJs from 'sql.js';
import { clozeCount } from '../src/lib/card-fields.ts';
import { templatesFor } from '../src/lib/layout.ts';
import { FIELD_NAMES, type Card, type Layout } from '../src/lib/types.ts';
import { MEDIA_DIR } from './media.ts';

const require = createRequire(import.meta.url);

// Fixed: changing it would make Anki create a second note type.
export const MODEL_ID = 1734567890123;
export const MODEL_NAME = 'Caption Miner Cloze';

/** Stable deck id from its name (Anki ids are positive 53-bit-safe ints). */
export function deckId(name: string): number {
  const h = crypto.createHash('sha1').update(`cm-deck:${name}`).digest();
  return 1_500_000_000_000 + (h.readUInt32BE(0) % 1_000_000_000);
}

/** Anki's guid: any unique string; derive it from our card id. */
export const noteGuid = (cardId: string) => `cm-${cardId}`;

const stripHtml = (s: string) =>
  s.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');

/** Anki's duplicate-check checksum: first 8 hex digits of sha1(sort field). */
export function fieldChecksum(sortField: string): number {
  return parseInt(crypto.createHash('sha1').update(stripHtml(sortField)).digest('hex').slice(0, 8), 16);
}

const SCHEMA = `
CREATE TABLE col (id integer primary key, crt integer not null, mod integer not null, scm integer not null, ver integer not null, dty integer not null, usn integer not null, ls integer not null, conf text not null, models text not null, decks text not null, dconf text not null, tags text not null);
CREATE TABLE notes (id integer primary key, guid text not null, mid integer not null, mod integer not null, usn integer not null, tags text not null, flds text not null, sfld integer not null, csum integer not null, flags integer not null, data text not null);
CREATE TABLE cards (id integer primary key, nid integer not null, did integer not null, ord integer not null, mod integer not null, usn integer not null, type integer not null, queue integer not null, due integer not null, ivl integer not null, factor integer not null, reps integer not null, lapses integer not null, left integer not null, odue integer not null, odid integer not null, flags integer not null, data text not null);
CREATE TABLE revlog (id integer primary key, cid integer not null, usn integer not null, ease integer not null, ivl integer not null, lastIvl integer not null, factor integer not null, time integer not null, type integer not null);
CREATE TABLE graves (usn integer not null, oid integer not null, type integer not null);
CREATE INDEX ix_notes_usn on notes (usn);
CREATE INDEX ix_cards_usn on cards (usn);
CREATE INDEX ix_revlog_usn on revlog (usn);
CREATE INDEX ix_cards_nid on cards (nid);
CREATE INDEX ix_cards_sched on cards (did, queue, due);
CREATE INDEX ix_revlog_cid on revlog (cid);
CREATE INDEX ix_notes_csum on notes (csum);
`;

function deckJson(id: number, name: string, mod: number) {
  return {
    id, name, mod, usn: -1, desc: '', dyn: 0, conf: 1, collapsed: false, browserCollapsed: false,
    extendNew: 0, extendRev: 0, newToday: [0, 0], revToday: [0, 0], lrnToday: [0, 0], timeToday: [0, 0],
  };
}

const DCONF = {
  1: {
    id: 1, name: 'Default', mod: 0, usn: 0, maxTaken: 60, autoplay: true, timer: 0, replayq: true, dyn: false,
    new: { bury: false, delays: [1, 10], initialFactor: 2500, ints: [1, 4, 0], order: 1, perDay: 20 },
    rev: { bury: false, ease4: 1.3, ivlFct: 1, maxIvl: 36500, perDay: 200, hardFactor: 1.2 },
    lapse: { delays: [10], leechAction: 1, leechFails: 8, minInt: 1, mult: 0 },
  },
};

export interface ExportResult {
  data: Uint8Array;
  notes: number;
  cards: number;
  media: number;
  missingAudio: number;
}

let SQL: Awaited<ReturnType<typeof initSqlJs>> | null = null;

export async function buildApkg(cards: Card[], layout: Layout, tags = 'caption-miner'): Promise<ExportResult> {
  SQL ??= await initSqlJs({ locateFile: (f: string) => require.resolve(`sql.js/dist/${f}`) });
  const db = new SQL.Database();
  db.run(SCHEMA);

  const nowMs = Date.now();
  const now = Math.floor(nowMs / 1000);
  const { qfmt, afmt, css } = templatesFor(layout);

  const deckNames = [...new Set(cards.map((c) => c.deck || 'Default'))];
  const decks: Record<string, unknown> = { 1: deckJson(1, 'Default', now) };
  for (const n of deckNames) decks[deckId(n)] = deckJson(deckId(n), n, now);
  const firstDeck = deckNames.length ? deckId(deckNames[0]) : 1;

  const model = {
    id: MODEL_ID,
    name: MODEL_NAME,
    type: 1, // cloze
    mod: now, // newer than what Anki has, so a re-import updates the templates
    usn: -1,
    sortf: 0,
    did: firstDeck,
    tmpls: [{ name: 'Cloze', ord: 0, qfmt, afmt, did: null, bqfmt: '', bafmt: '' }],
    flds: FIELD_NAMES.map((name, ord) => ({ name, ord, sticky: false, rtl: false, font: 'Arial', size: 20, media: [] })),
    css,
    latexPre: '\\documentclass[12pt]{article}\n\\special{papersize=3in,5in}\n\\usepackage[utf8]{inputenc}\n\\usepackage{amssymb,amsmath}\n\\pagestyle{empty}\n\\setlength{\\parindent}{0in}\n\\begin{document}\n',
    latexPost: '\\end{document}',
    latexsvg: false,
    req: [[0, 'any', [0]]],
    tags: [],
    vers: [],
  };
  const conf = { activeDecks: [1], curDeck: 1, newSpread: 0, collapseTime: 1200, timeLim: 0, estTimes: true, dueCounts: true, curModel: String(MODEL_ID), nextPos: cards.length + 1, sortType: 'noteFld', sortBackwards: false, addToCur: true };

  db.run('INSERT INTO col VALUES (1, ?, ?, ?, 11, 0, 0, 0, ?, ?, ?, ?, ?)', [
    now, nowMs, nowMs, JSON.stringify(conf), JSON.stringify({ [MODEL_ID]: model }), JSON.stringify(decks), JSON.stringify(DCONF), '{}',
  ]);

  const usedIds = new Set<number>();
  const uniqueId = (want: number) => {
    let id = want;
    while (usedIds.has(id)) id++;
    usedIds.add(id);
    return id;
  };
  const tagStr = ` ${tags.trim().split(/\s+/).filter(Boolean).join(' ')} `.replace(/^ {2}$/, '');

  const media: Record<string, string> = {};
  const files: Record<string, Uint8Array> = {};
  let mediaN = 0;
  let cardCount = 0;
  let missingAudio = 0;

  cards.forEach((card, i) => {
    const flds = FIELD_NAMES.map((n) => card.fields[n] ?? '');
    const nid = uniqueId(card.createdAt);
    db.run('INSERT INTO notes VALUES (?, ?, ?, ?, -1, ?, ?, ?, ?, 0, ?)', [
      nid, noteGuid(card.id), MODEL_ID, Math.floor(card.updatedAt / 1000), tagStr, flds.join('\x1f'), stripHtml(flds[0]), fieldChecksum(flds[0]), '',
    ]);
    // A cloze note makes one card per cloze number (c1 → ord 0, …).
    const n = Math.max(1, clozeCount(card.fields.Text));
    for (let ord = 0; ord < n; ord++) {
      const cid = uniqueId(card.createdAt * 10 + ord);
      db.run('INSERT INTO cards VALUES (?, ?, ?, ?, ?, -1, 0, 0, ?, 0, 0, 0, 0, 0, 0, 0, 0, ?)', [
        cid, nid, deckId(card.deck || 'Default'), ord, now, i + 1, '',
      ]);
      cardCount++;
    }
    // Media: every [sound:x] and <img src="x"> in any field (local files
    // only; a pasted web image stays a link).
    for (const f of flds) {
      const refs = [...f.matchAll(/\[sound:([^\]]+)\]/g), ...f.matchAll(/<img[^>]*\ssrc=["']?([^"'\s>]+)/gi)].map((m) => m[1]);
      for (const ref of refs) {
        if (/^(https?:|data:)/i.test(ref)) continue;
        const name = path.basename(ref);
        if (Object.values(media).includes(name)) continue;
        const p = path.join(MEDIA_DIR, name);
        if (!fs.existsSync(p)) continue;
        files[String(mediaN)] = fs.readFileSync(p);
        media[String(mediaN)] = name;
        mediaN++;
      }
    }
    if (!/\[sound:/.test(card.fields.Audio)) missingAudio++;
  });

  const collection = db.export();
  db.close();
  const zip = zipSync(
    {
      'collection.anki2': collection,
      media: new TextEncoder().encode(JSON.stringify(media)),
      ...files,
    },
    { level: 6 },
  );
  return { data: zip, notes: cards.length, cards: cardCount, media: mediaN, missingAudio };
}
