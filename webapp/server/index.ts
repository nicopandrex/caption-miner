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

const dist = path.resolve(here, '../dist');
if (fs.existsSync(dist)) {
  await app.register(fastifyStatic, {
    root: dist,
    // The service worker must never be cached, or updates never arrive.
    setHeaders: (reply, file) => {
      if (file.endsWith('sw.js') || file.endsWith('.html')) reply.header('Cache-Control', 'no-cache');
    },
  });
  app.setNotFoundHandler((req, reply) => {
    if (req.url.startsWith('/api/')) return fail(reply, 404, 'Not found');
    return reply.sendFile('index.html');
  });
} else {
  app.log.warn('dist/ not found: run `npm run build` to serve the app from this server (or use `npm run dev`).');
}

await app.listen({ port: PORT, host: HOST });

const lan = Object.values(os.networkInterfaces())
  .flat()
  .filter((a) => a && a.family === 'IPv4' && !a.internal)
  .map((a) => `http://${a!.address}:${PORT}`);
console.log(`\nCaption Miner is running.\n  On this computer: http://localhost:${PORT}\n${lan.map((u) => `  On your phone (same Wi-Fi): ${u}`).join('\n')}\n`);
if (process.env.CM_FAKE_CAPTIONS) console.log('  CM_FAKE_CAPTIONS is on: every video gets the demo transcript.\n');
