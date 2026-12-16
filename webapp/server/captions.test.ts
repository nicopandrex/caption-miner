import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alignTranslations, chooseTrack, mergeFragments, parseJson3, parseVideoId } from './captions.ts';
import { numberedToMarks, segment, setDictionaryForTests, tokenize, dictionaryFor } from './chinese.ts';
import { buildLines } from './transcript.ts';

test('parseJson3 drops append/blank events, joins segs and clips overlaps', () => {
  const cues = parseJson3({
    events: [
      { tStartMs: 0, dDurationMs: 5000 }, // window definition, no segs
      { tStartMs: 1000, dDurationMs: 3000, segs: [{ utf8: '我们' }, { utf8: '今天' }] },
      { tStartMs: 2500, dDurationMs: 10, aAppend: 1, segs: [{ utf8: '\n' }] },
      { tStartMs: 3000, dDurationMs: 2000, segs: [{ utf8: '去\n市场' }] },
      { tStartMs: 6000, dDurationMs: 1000, segs: [{ utf8: '  ' }] },
    ],
  });
  assert.deepEqual(cues, [
    { start: 1, end: 3, text: '我们今天' },
    { start: 3, end: 5, text: '去 市场' },
  ]);
});

test('chooseTrack prefers manual simplified Chinese, honours an explicit pick', () => {
  const tracks = [
    { code: 'en', name: 'English', auto: false },
    { code: 'zh-Hans', name: 'Chinese (auto)', auto: true },
    { code: 'zh-TW', name: 'Chinese (Taiwan)', auto: false },
    { code: 'zh-CN', name: 'Chinese (China)', auto: false },
  ];
  assert.equal(chooseTrack(tracks)!.code, 'zh-CN');
  assert.equal(chooseTrack(tracks, 'zh-TW')!.code, 'zh-TW');
  assert.equal(chooseTrack(tracks, 'xx')!.code, 'zh-CN');
  assert.equal(chooseTrack([{ code: 'ja', name: 'ja', auto: false }])!.code, 'ja');
});

test('alignTranslations assigns by largest overlap', () => {
  const zh = [
    { start: 0, end: 2, text: 'a' },
    { start: 2, end: 5, text: 'b' },
    { start: 5, end: 6, text: 'c' },
  ];
  const en = [
    { start: 0.1, end: 1.9, text: 'A' },
    { start: 1.8, end: 3, text: 'B1' },
    { start: 3, end: 4.9, text: 'B2' },
  ];
  assert.deepEqual(alignTranslations(zh, en), ['A', 'B1 B2', '']);
});

test('mergeFragments joins close auto-caption fragments up to a length', () => {
  const out = mergeFragments(
    [
      { start: 0, end: 1, text: '我们今天' },
      { start: 1.1, end: 2, text: '去市场' },
      { start: 4, end: 5, text: '买菜' },
    ],
    18,
    0.6,
  );
  assert.deepEqual(out, [
    { start: 0, end: 2, text: '我们今天去市场' },
    { start: 4, end: 5, text: '买菜' },
  ]);
});

test('parseVideoId handles ids and the common URL shapes', () => {
  for (const s of [
    'dQw4w9WgXcQ',
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10',
    'https://youtu.be/dQw4w9WgXcQ?si=x',
    'https://m.youtube.com/shorts/dQw4w9WgXcQ',
    'https://www.youtube.com/embed/dQw4w9WgXcQ',
    'https://www.youtube.com/watch?feature=share&v=dQw4w9WgXcQ',
  ]) {
    assert.equal(parseVideoId(s), 'dQw4w9WgXcQ', s);
  }
  assert.equal(parseVideoId('hello world'), null);
});

test('numberedToMarks places tone marks and handles ü', () => {
  assert.equal(numberedToMarks('xue2 xi2'), 'xué xí');
  assert.equal(numberedToMarks('lu:4 se4'), 'lǜ sè');
  assert.equal(numberedToMarks('le5'), 'le');
  assert.equal(numberedToMarks('gou3 xiu4'), 'gǒu xiù');
  assert.equal(numberedToMarks('Bei3 jing1'), 'Běi jīng');
});

test('segment re-splits words missing from the dictionary; tokens get contextual pinyin', () => {
  setDictionaryForTests({
    我们: { pinyin: 'wo3 men5', definitions: ['we'] },
    银行: { pinyin: 'yin2 hang2', definitions: ['bank'] },
    张: { pinyin: 'Zhang1', definitions: ['surname Zhang'] },
    去: { pinyin: 'qu4', definitions: ['to go'] },
  });
  const toks = segment('我们去银行');
  assert.deepEqual(toks, ['我们', '去', '银行']);
  // jieba keeps 张三丰 as one name; it is not in this dictionary, so it is
  // split by forward max match into characters.
  assert.deepEqual(segment('张三丰'), ['张', '三', '丰']);
  const t = tokenize('我们去银行，OK?');
  assert.deepEqual(
    t.map((x) => [x.w, x.p]),
    [['我们', 'wǒ men'], ['去', 'qù'], ['银行', 'yín háng'], ['，', ''], ['OK', ''], ['?', '']],
  );
  assert.deepEqual(Object.keys(dictionaryFor(t)), ['我们', '去', '银行']);
});

test('multi-character words take the dictionary reading (neutral tones)', () => {
  setDictionaryForTests({ 饺子: { pinyin: 'jiao3 zi5', definitions: ['dumpling'] }, 吃: { pinyin: 'chi1', definitions: ['eat'] } });
  assert.deepEqual(tokenize('吃饺子').map((t) => [t.w, t.p]), [['吃', 'chī'], ['饺子', 'jiǎo zi']]);
});

test('buildLines tokenises lines and attaches English', () => {
  setDictionaryForTests({ 你好: { pinyin: 'ni3 hao3', definitions: ['hello'] } });
  const lines = buildLines([{ start: 0, end: 1, text: '你好' }], [{ start: 0, end: 1, text: 'Hello' }], false);
  assert.equal(lines[0].en, 'Hello');
  assert.deepEqual(lines[0].tokens, [{ w: '你好', p: 'nǐ hǎo' }]);
});

test('a pinyin-only "Chinese" track is recognised', async () => {
  const { isPinyinOnly } = await import('./transcript.ts');
  const cue = (text: string) => ({ start: 0, end: 1, text });
  assert.equal(isPinyinOnly([cue('hā lóu ， dà jiā hǎo'), cue('wǒ shì chē lí zi')]), true);
  assert.equal(isPinyinOnly([cue('大家好'), cue('我是车厘子')]), false);
  assert.equal(isPinyinOnly([cue('OK'), cue('我是车厘子'), cue('大家好')]), false);
});

test('machine translations are tidied into hints', async () => {
  const { tidy } = await import('./translate.ts');
  assert.equal(tidy('Cut to the chase.'), 'cut to the chase');
  assert.equal(tidy('I see!'), 'I see');
  assert.equal(tidy('a {{c1::b}}'), 'a c1 b');
});
