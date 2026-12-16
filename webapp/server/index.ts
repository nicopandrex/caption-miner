// Caption Miner web app server: the JSON API under /api and, in production,
// the built front end from dist/. Listens on all interfaces so a phone on the
// same Wi-Fi can open it at http://<this computer's IP>:8787.

import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import Fastify from 'fastify';
import compress from '@fastify/compress';
import fastifyStatic from '@fastify/static';
import { loadDictionary, lookup, tokenize } from './chinese.ts';
import { parseVideoId } from './captions.ts';
import { getTranscript } from './transcript.ts';
import { CaptionsUnavailable, search, searchMore, suggestions } from './youtube.ts';
import { buildApkg } from './anki.ts';
import { cacheSize, clearCache, getVideoStatus, MEDIA_DIR, prepareVideo, VIDEO_DIR, videoFile } from './media.ts';
import * as store from './store.ts';
import { DATA_DIR, ytDlpPath } from './tools.ts';
import { phraseMeaning } from './translate.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '0.0.0.0';

const app = Fastify({ logger: { level: process.env.LOG_LEVEL || 'info' } });
await app.register(compress);

const t0 = Date.now();
const words = loadDictionary();
tokenize('预热分词器'); // load jieba's wasm now, not on the first request
app.log.info(`dictionary: ${words} entries, ready in ${Date.now() - t0} ms`);

const fail = (reply: any, status: number, message: string) => reply.code(status).send({ error: message });

app.get('/api/health', async () => ({ ok: true, fakeCaptions: !!process.env.CM_FAKE_CAPTIONS }));

app.get<{ Querystring: { q?: string; captions?: string } }>('/api/search', async (req, reply) => {
  const q = (req.query.q ?? '').trim();
  if (!q) return fail(reply, 400, 'Missing search text');
  try {
    return await search(q, req.query.captions !== '0');
  } catch (e: any) {
    req.log.warn(e, 'search failed');
    return fail(reply, 502, `YouTube search failed: ${e.message}`);
  }
});

app.get<{ Querystring: { token?: string } }>('/api/search/more', async (req, reply) => {
  if (!req.query.token) return fail(reply, 400, 'Missing token');
  try {
    return await searchMore(req.query.token);
  } catch (e: any) {
    return fail(reply, 502, e.message);
  }
});

app.get<{ Querystring: { q?: string } }>('/api/suggest', async (req) => {
  const q = (req.query.q ?? '').trim();
  if (!q) return { suggestions: [] };
  try {
    return { suggestions: await suggestions(q) };
  } catch {
    return { suggestions: [] };
  }
});

app.get<{ Params: { id: string }; Querystring: { lang?: string } }>('/api/transcript/:id', async (req, reply) => {
  const id = parseVideoId(req.params.id);
  if (!id) return fail(reply, 400, 'Not a YouTube video id');
  try {
    return await getTranscript(id, req.query.lang || undefined);
  } catch (e: any) {
    req.log.warn({ err: e.message, id }, 'transcript failed');
    return fail(reply, e instanceof CaptionsUnavailable ? 502 : 500, e.message);
  }
});

// Lookups for text that isn't one of a transcript's tokens (e.g. a phrase the
// user joined in the card builder).
app.get<{ Querystring: { w?: string } }>('/api/lookup', async (req, reply) => {
  const w = (req.query.w ?? '').trim();
  if (!w || w.length > 40) return fail(reply, 400, 'Missing word');
  return { word: w, entry: lookup(w), tokens: tokenize(w) };
});

// A meaning for a multi-word blank (dictionary, else machine translation).
app.get<{ Querystring: { q?: string } }>('/api/phrase', async (req, reply) => {
  const q = (req.query.q ?? '').trim();
  if (!q || q.length > 60) return fail(reply, 400, 'Missing phrase');
  return { phrase: await phraseMeaning(q) };
});

// ------------------------------- cards ------------------------------------

app.get('/api/cards', async () => ({ cards: store.listCards(), decks: store.decks() }));

app.post<{ Body: any }>('/api/cards', async (req, reply) => {
  try {
    return { card: store.createCard(req.body ?? {}) };
  } catch (e: any) {
    return fail(reply, 400, e.message);
  }
});

app.put<{ Params: { id: string }; Body: any }>('/api/cards/:id', async (req, reply) => {
  try {
    return { card: store.updateCard(req.params.id, req.body ?? {}) };
  } catch (e: any) {
    return fail(reply, 404, e.message);
  }
});

// (Re-)cut a card's audio from its clip range.
app.post<{ Params: { id: string } }>('/api/cards/:id/audio', async (req, reply) => {
  if (!store.getCard(req.params.id)) return fail(reply, 404, 'No such card');
  store.makeAudio(req.params.id);
  return { card: store.getCard(req.params.id) };
});

// (Re-)take a card's picture, at a new time if one is given.
app.post<{ Params: { id: string }; Body: { time?: number } }>('/api/cards/:id/image', async (req, reply) => {
  const card = store.getCard(req.params.id);
  if (!card) return fail(reply, 404, 'No such card');
  const t = req.body?.time;
  if (typeof t === 'number' && Number.isFinite(t) && t !== card.imageTime) store.updateCard(card.id, { imageTime: t });
  else store.makeImage(card.id);
  return { card: store.getCard(req.params.id) };
});

app.delete<{ Params: { id: string } }>('/api/cards/:id/image', async (req, reply) => {
  try {
    return { card: store.removeImage(req.params.id) };
  } catch (e: any) {
    return fail(reply, 404, e.message);
  }
});

app.delete<{ Params: { id: string } }>('/api/cards/:id', async (req) => ({ ok: store.deleteCard(req.params.id) }));

// Cards made by the first version of the app (kept in the phone's
// localStorage) are sent here once; they get no audio until asked.
app.post<{ Body: { cards?: any[] } }>('/api/cards/import', async (req) => {
  let n = 0;
  for (const c of req.body?.cards ?? []) {
    try {
      store.createCard(c, false);
      n++;
    } catch {
      /* skip malformed */
    }
  }
  return { imported: n };
});

app.get('/api/layout', async () => ({ layout: store.getLayout() }));
app.put<{ Body: any }>('/api/layout', async (req) => ({ layout: store.setLayout(req.body ?? {}) }));

app.get<{ Params: { file: string } }>('/api/media/:file', async (req, reply) => {
  const file = path.basename(req.params.file);
  if (!fs.existsSync(path.join(MEDIA_DIR, file))) return fail(reply, 404, 'No such file');
  return reply.header('Cache-Control', 'public, max-age=31536000, immutable').sendFile(file, MEDIA_DIR);
});

// .apkg for Anki. ?deck=<name> limits to one deck, ?only=new to cards never
// exported, ?ids=a,b to specific cards; exported cards are marked unless
// ?mark=0.
app.get<{ Querystring: { deck?: string; only?: string; ids?: string; mark?: string } }>('/api/export.apkg', async (req, reply) => {
  let cards = store.listCards();
  if (req.query.deck) cards = cards.filter((c) => c.deck === req.query.deck);
  if (req.query.only === 'new') cards = cards.filter((c) => !c.exportedAt);
  if (req.query.ids) {
    const ids = new Set(req.query.ids.split(','));
    cards = cards.filter((c) => ids.has(c.id));
  }
  if (!cards.length) return fail(reply, 400, 'No cards to export');
  const pending = cards.filter((c) => c.audio.state === 'pending').length;
  const result = await buildApkg([...cards].reverse(), store.getLayout());
  if (req.query.mark !== '0') store.markExported(cards.map((c) => c.id));
  const name = `${req.query.deck || 'Caption Miner'} ${new Date().toISOString().slice(0, 10)}.apkg`.replace(/[\\/:*?"<>|]/g, '-');
  return reply
    .header('Content-Type', 'application/octet-stream')
    .header('Content-Disposition', `attachment; filename="${name.replace(/[^\x20-\x7e]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name)}`)
    .header('X-Export-Notes', String(result.notes))
    .header('X-Export-Cards', String(result.cards))
    .header('X-Export-Missing-Audio', String(result.missingAudio + pending))
    .header('Access-Control-Expose-Headers', 'X-Export-Notes, X-Export-Cards, X-Export-Missing-Audio')
    .send(Buffer.from(result.data));
});

// ----------------------- local playback (yt-dlp) ---------------------------

app.post<{ Params: { id: string } }>('/api/video/:id/prepare', async (req, reply) => {
  const id = parseVideoId(req.params.id);
  if (!id) return fail(reply, 400, 'Not a YouTube video id');
  return prepareVideo(id);
});

app.get<{ Params: { id: string } }>('/api/video/:id/status', async (req, reply) => {
  const id = parseVideoId(req.params.id);
  if (!id) return fail(reply, 400, 'Not a YouTube video id');
  return getVideoStatus(id);
});

// Served with Range support (iOS Safari won't play video without it).
app.get<{ Params: { id: string } }>('/api/video/:id/file', async (req, reply) => {
  const id = parseVideoId(req.params.id);
  if (!id || !videoFile(id)) return fail(reply, 404, 'Video not downloaded');
  return reply.sendFile(`${id}.mp4`, VIDEO_DIR);
});

app.get('/api/cache', async () => ({ bytes: cacheSize() }));
app.delete('/api/cache', async () => {
  clearCache();
  return { bytes: cacheSize() };
});

// ------------------------------- front end ----------------------------------

const dist = path.resolve(here, '../dist');
const haveDist = fs.existsSync(dist);
// Registered either way: sendFile() above needs it.
await app.register(fastifyStatic, {
  root: haveDist ? dist : DATA_DIR,
  serve: haveDist,
  // The service worker and the page must never be cached, or updates never arrive.
  setHeaders: (reply, file) => {
    if (file.endsWith('sw.js') || file.endsWith('.html')) reply.header('Cache-Control', 'no-cache');
  },
});
if (haveDist) {
  app.setNotFoundHandler((req, reply) => {
    if (req.url.startsWith('/api/')) return fail(reply, 404, 'Not found');
    return reply.sendFile('index.html');
  });
} else {
  app.log.warn('dist/ not found: run `npm run build` to serve the app from this server (or use `npm run dev`).');
}

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => {
    store.flush();
    process.exit(0);
  });
}

// Find (or fetch) yt-dlp now, so the first card doesn't wait for it.
ytDlpPath()
  .then((p) => app.log.info(`yt-dlp: ${p}`))
  .catch((e) => app.log.warn(`yt-dlp unavailable: ${e.message}. Audio clips and local playback need it.`));

await app.listen({ port: PORT, host: HOST });

const lan = Object.values(os.networkInterfaces())
  .flat()
  .filter((a) => a && a.family === 'IPv4' && !a.internal)
  .map((a) => `http://${a!.address}:${PORT}`);
console.log(`\nCaption Miner is running. Cards are saved in ${DATA_DIR}`);
console.log(`  On this computer: http://localhost:${PORT}\n${lan.map((u) => `  On your phone (same Wi-Fi): ${u}`).join('\n')}\n`);
if (process.env.CM_FAKE_CAPTIONS) console.log('  CM_FAKE_CAPTIONS is on: every video gets the demo transcript.\n');
