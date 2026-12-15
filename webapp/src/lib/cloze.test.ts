import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ankiAddNoteUrl, backExtra, buildCloze, exportTsv, fmtTime, sentencePinyin } from './cloze.ts';
import { DEFAULT_SETTINGS } from './defaults.ts';
import type { Card, Token } from './types.ts';

const tokens: Token[] = [
  { w: '我', p: 'wǒ' },
  { w: '最', p: 'zuì' },
  { w: '喜欢', p: 'xǐ huan' },
  { w: '吃', p: 'chī' },
  { w: '饺子', p: 'jiǎo zi' },
  { w: '。', p: '' },
];
const dict = {
  喜欢: { p: 'xǐ huan', d: ['to like; to be fond of'] },
  吃: { p: 'chī', d: ['to eat'] },
  饺子: { p: 'jiǎo zi', d: ['dumpling (CL:個|个[ge4])'] },
};

test('separate runs get their own numbers; adjacent picks join one deletion', () => {
  const r = buildCloze(tokens, new Set([2, 3, 4]), dict, 'separate', 'none');
  assert.equal(r.cloze, '我最{{c1::喜欢吃饺子}}。');
  const r2 = buildCloze(tokens, new Set([2, 4]), dict, 'separate', 'none');
  assert.equal(r2.cloze, '我最{{c1::喜欢}}吃{{c2::饺子}}。');
  assert.deepEqual(r2.words.map((w) => w.w), ['喜欢', '饺子']);
});

test('together numbering and hints', () => {
  assert.equal(buildCloze(tokens, new Set([2, 4]), dict, 'together', 'none').cloze, '我最{{c1::喜欢}}吃{{c1::饺子}}。');
  assert.equal(buildCloze(tokens, new Set([2]), dict, 'separate', 'pinyin').cloze, '我最{{c1::喜欢::xǐhuan}}吃饺子。');
  assert.equal(buildCloze(tokens, new Set([4]), dict, 'separate', 'meaning').cloze, '我最喜欢吃{{c1::饺子::dumpling}}。');
});

test('sentence pinyin keeps punctuation tight', () => {
  assert.equal(sentencePinyin([...tokens.slice(0, 2), { w: '，', p: '' }, tokens[2]]), 'wǒ zuì， xǐhuan');
  assert.equal(sentencePinyin(tokens), 'wǒ zuì xǐhuan chī jiǎozi。');
});

const card: Card = {
  id: 'x',
  createdAt: 0,
  videoId: 'dQw4w9WgXcQ',
  videoTitle: 'A <b> & "c"',
  channel: 'ch',
  start: 75.6,
  end: 78,
  sentence: '我最喜欢吃饺子。',
  pinyin: 'wǒ zuì xǐhuan chī jiǎozi。',
  cloze: '我最{{c1::喜欢}}吃饺子。',
  words: [{ w: '喜欢', p: 'xǐ huan', d: ['to like'] }],
  en: 'I like dumplings most.',
  notes: '',
  sentAt: null,
};

test('back extra escapes HTML and links to the moment in the video', () => {
  const html = backExtra(card);
  assert.ok(html.includes('A &lt;b&gt; &amp; &quot;c&quot;'));
  assert.ok(html.includes('https://youtu.be/dQw4w9WgXcQ?t=75'));
  assert.ok(html.includes('1:15'));
});

test('AnkiMobile URL encodes field names and values', () => {
  const url = ankiAddNoteUrl(card, { ...DEFAULT_SETTINGS, ankiDeck: 'Chinese::Mining', ankiProfile: '' });
  assert.ok(url.startsWith('anki://x-callback-url/addnote?type=Cloze&deck=Chinese%3A%3AMining&fldText='));
  assert.ok(url.includes('fldBack%20Extra='));
  assert.ok(url.includes(encodeURIComponent('{{c1::喜欢}}')));
  assert.ok(!url.includes('profile='));
  const params = new URL(url.replace('anki://', 'https://')).searchParams;
  assert.equal(params.get('fldText'), card.cloze);
  assert.equal(params.get('tags'), DEFAULT_SETTINGS.ankiTags);
});

test('TSV export has Anki headers and one row per card', () => {
  const tsv = exportTsv([card, card], DEFAULT_SETTINGS).trim().split('\n');
  assert.equal(tsv[0], '#separator:tab');
  assert.equal(tsv.filter((l) => !l.startsWith('#')).length, 2);
  assert.equal(tsv.at(-1)!.split('\t').length, 3);
});

test('fmtTime', () => {
  assert.equal(fmtTime(5), '0:05');
  assert.equal(fmtTime(3725), '1:02:05');
});
