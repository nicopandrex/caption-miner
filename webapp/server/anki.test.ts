import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

// Isolate data/ before the modules that create it load.
process.env.CM_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'cm-test-'));
const { buildApkg, deckId, fieldChecksum, MODEL_ID, noteGuid } = await import('./anki.ts');
const { MEDIA_DIR } = await import('./media.ts');
const { DEFAULT_LAYOUT } = await import('../src/lib/layout.ts');
const { unzipSync } = await import('fflate');
const initSqlJs = (await import('sql.js')).default;
const require = createRequire(import.meta.url);

const card = (id: string, deck: string, text: string, audio = '', image = '') => ({
  id,
  deck,
  createdAt: 1_700_000_000_000 + id.length,
  updatedAt: 1_700_000_100_000,
  exportedAt: null,
  videoId: 'abcdefghijk',
  videoTitle: 't',
  channel: 'c',
  start: 1,
  end: 2,
  clipStart: 0.75,
  clipEnd: 2.35,
  fields: { Text: text, Word: '喜欢', Pinyin: 'xǐhuan', Meaning: '', Sentence: '', SentencePinyin: '', Translation: '', Audio: audio, Source: '', Notes: '', Image: image },
  audio: { state: audio ? ('ready' as const) : ('none' as const) },
});

test('stable ids and Anki checksum', () => {
  assert.equal(deckId('Chinese Mining'), deckId('Chinese Mining'));
  assert.notEqual(deckId('A'), deckId('B'));
  assert.equal(noteGuid('x1'), 'cm-x1');
  // sha1("hello") = aaf4c61d…
  assert.equal(fieldChecksum('<b>hello</b>'), 0xaaf4c61d);
});

test('apkg holds the collection, one card per cloze, the audio and the picture', async () => {
  fs.writeFileSync(path.join(MEDIA_DIR, 'cm-a.mp3'), Buffer.from('ID3fake'));
  fs.writeFileSync(path.join(MEDIA_DIR, 'cm-a.jpg'), Buffer.from('JPEGfake'));
  const r = await buildApkg(
    [
      card('a', 'Deck A', '{{c1::喜欢::to like}} {{c2::吃}}', '[sound:cm-a.mp3]', '<img src="cm-a.jpg">'),
      card('bb', 'Deck B', '{{c1::好}}', '', '<img src="https://example.com/x.png">'),
    ],
    DEFAULT_LAYOUT,
  );
  assert.equal(r.notes, 2);
  assert.equal(r.cards, 3);
  assert.equal(r.media, 2);
  assert.equal(r.missingAudio, 1);

  const files = unzipSync(r.data);
  assert.deepEqual(JSON.parse(new TextDecoder().decode(files.media)), { 0: 'cm-a.mp3', 1: 'cm-a.jpg' });
  assert.equal(new TextDecoder().decode(files['0']), 'ID3fake');
  assert.equal(new TextDecoder().decode(files['1']), 'JPEGfake');

  const SQL = await initSqlJs({ locateFile: (f: string) => require.resolve(`sql.js/dist/${f}`) });
  const db = new SQL.Database(files['collection.anki2']);
  const models = JSON.parse(db.exec('select models from col')[0].values[0][0] as string);
  const m = models[MODEL_ID];
  assert.equal(m.type, 1);
  assert.equal(m.flds.length, 11);
  assert.equal(m.flds[10].name, 'Image');
  assert.match(m.tmpls[0].qfmt, /\{\{cloze:Text\}\}/);
  const decks = JSON.parse(db.exec('select decks from col')[0].values[0][0] as string);
  assert.deepEqual(Object.values(decks).map((d: any) => d.name).sort(), ['Deck A', 'Deck B', 'Default']);
  const cards = db.exec('select ord, did from cards order by nid, ord')[0].values;
  assert.deepEqual(cards, [[0, deckId('Deck A')], [1, deckId('Deck A')], [0, deckId('Deck B')]]);
  const notes = db.exec('select guid, flds from notes order by id')[0].values;
  assert.equal(notes[0][0], 'cm-a');
  assert.equal((notes[0][1] as string).split('\x1f').length, 11);
});
