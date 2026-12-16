import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildFields, cleanDefinition, clozeCount, clozeRuns, clozeText, defaultHint, fmtTime, sentencePinyin } from './card-fields.ts';
import { DEFAULT_LAYOUT, layoutProblem, normalizeLayout, renderCard, renderCloze, renderTemplate, templatesFor } from './layout.ts';
import type { Token } from './types.ts';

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
  吃: { p: 'chī', d: ['to eat', 'to consume'] },
  饺子: { p: 'jiǎo zi', d: ['dumpling; potsticker; CL:個|个[ge4],隻|只[zhi1]'] },
};

test('runs group adjacent picks; default hint is the English meaning', () => {
  const runs = clozeRuns(tokens, new Set([2, 4]), dict);
  assert.deepEqual(runs.map((r) => [r.from, r.to, r.text, r.pinyin]), [[2, 2, '喜欢', 'xǐhuan'], [4, 4, '饺子', 'jiǎozi']]);
  assert.equal(defaultHint(runs[0], 'meaning'), 'to like; to be fond of');
  assert.equal(defaultHint(runs[1], 'meaning'), 'dumpling; potsticker');
  assert.equal(defaultHint(runs[0], 'pinyin'), 'xǐhuan');
  assert.equal(defaultHint(runs[0], 'none'), '');
  const joined = clozeRuns(tokens, new Set([2, 3]), dict);
  assert.equal(joined.length, 1);
  const eat = clozeRuns(tokens, new Set([3]), dict);
  assert.equal(defaultHint(eat[0], 'meaning'), 'to eat; to consume');
  assert.equal(defaultHint(joined[0], 'meaning'), 'to like; to be fond of + to eat');
});

test('cleanDefinition drops asides, classifiers and cloze syntax', () => {
  assert.equal(cleanDefinition('(bound form) row; line'), 'row; line');
  assert.equal(cleanDefinition('bye-bye (alternative for 拜拜[bai2 bai2])'), 'bye-bye (alternative for 拜拜)');
  assert.equal(cleanDefinition('a::b}}c'), 'a b c');
});

test('cloze text: hints, numbering, escaping', () => {
  const runs = clozeRuns(tokens, new Set([2, 4]), dict);
  assert.equal(clozeText(tokens, runs, ['to like', ''], 'separate'), '我最{{c1::喜欢::to like}}吃{{c2::饺子}}。');
  assert.equal(clozeText(tokens, runs, ['a', 'b'], 'together'), '我最{{c1::喜欢::a}}吃{{c1::饺子::b}}。');
  assert.equal(clozeText(tokens, runs, ['x < y', ''], 'separate').includes('x &lt; y'), true);
  assert.equal(clozeCount('{{c1::a}} {{c3::b}}'), 3);
});

test('buildFields fills every field for the default card', () => {
  const runs = clozeRuns(tokens, new Set([2]), dict);
  const f = buildFields({ tokens, runs, hints: ['to like'], numbering: 'separate', translation: 'I like dumplings most.', notes: '', videoId: 'abcdefghijk', videoTitle: 'Vlog <1>', start: 75.4 });
  assert.equal(f.Text, '我最{{c1::喜欢::to like}}吃饺子。');
  assert.equal(f.Word, '喜欢');
  assert.equal(f.Pinyin, 'xǐhuan');
  assert.equal(f.Meaning, 'to like; to be fond of');
  assert.equal(f.Sentence, '我最喜欢吃饺子。');
  assert.equal(f.SentencePinyin, 'wǒ zuì xǐhuan chī jiǎozi。');
  assert.equal(f.Translation, 'I like dumplings most.');
  assert.equal(f.Audio, '');
  assert.equal(f.Source, '<a href="https://youtu.be/abcdefghijk?t=75">Vlog &lt;1&gt;</a> · 1:15');
  assert.equal(sentencePinyin(tokens.slice(0, 2)), 'wǒ zuì');
  assert.equal(fmtTime(3725), '1:02:05');
});

test('renderCloze matches Anki: hint on the front, word on the back, other blanks shown', () => {
  const t = '我最{{c1::喜欢::to like}}吃{{c2::饺子}}。';
  assert.equal(renderCloze(t, 1, 'front'), '我最<span class="cloze">[to like]</span>吃饺子。');
  assert.equal(renderCloze(t, 2, 'front'), '我最喜欢吃<span class="cloze">[...]</span>。');
  assert.equal(renderCloze(t, 1, 'back'), '我最<span class="cloze">喜欢</span>吃饺子。');
});

test('renderTemplate: fields, conditionals, FrontSide', () => {
  const fields = { Word: '喜欢', Notes: '', Translation: 'hi' };
  assert.equal(renderTemplate('{{Word}}|{{#Notes}}N{{/Notes}}|{{^Notes}}empty{{/Notes}}', fields, { side: 'back', ord: 1 }), '喜欢||empty');
  assert.equal(renderTemplate('{{FrontSide}}<hr>{{text:Word}}', fields, { side: 'back', ord: 1, frontSide: 'F' }), 'F<hr>喜欢');
});

test('default layout: front is the blank with its hint; back has word, pinyin, audio, English', () => {
  const fields = { Text: '我最{{c1::喜欢::to like}}吃饺子。', Word: '喜欢', Pinyin: 'xǐhuan', Audio: '[sound:a.mp3]', Translation: 'I like…', Source: '', Meaning: 'x' };
  const { front, back } = renderCard(DEFAULT_LAYOUT, fields);
  // No picture: the Image block leaves nothing behind.
  assert.equal(front.trim(), '<div class="cm-text">我最<span class="cloze">[to like]</span>吃饺子。</div>');
  const pic = renderCard(DEFAULT_LAYOUT, { ...fields, Image: '<img src="cm-x.jpg">' });
  assert.equal(pic.front, '<div class="cm-image"><img src="cm-x.jpg"></div>\n<div class="cm-text">我最<span class="cloze">[to like]</span>吃饺子。</div>');
  assert.ok(pic.back.startsWith('<div class="cm-image"><img src="cm-x.jpg"></div>'));
  for (const part of ['<span class="cloze">喜欢</span>', 'cm-word">喜欢', 'cm-pinyin">xǐhuan', '[sound:a.mp3]', 'cm-translation">I like…', '<hr id="answer">']) {
    assert.ok(back.includes(part), part);
  }
  assert.ok(!back.includes('cm-source'), 'empty Source is skipped');
  assert.ok(back.includes('cm-meaning">x'), 'the word meaning is on the default back');
  assert.equal(layoutProblem(DEFAULT_LAYOUT), null);
  assert.match(layoutProblem({ ...DEFAULT_LAYOUT, front: ['Word'] })!, /front must include/);
});

test('custom templates and layout normalisation', () => {
  const custom = { ...DEFAULT_LAYOUT, custom: true, frontHtml: '{{cloze:Text}}', backHtml: '{{FrontSide}}{{Word}}' };
  assert.deepEqual(templatesFor(custom), { qfmt: '{{cloze:Text}}', afmt: '{{FrontSide}}{{Word}}', css: DEFAULT_LAYOUT.css });
  const n = normalizeLayout({ front: ['Text', 'Bogus' as any], back: undefined });
  assert.deepEqual(n.front, ['Text']);
  assert.deepEqual(n.back, DEFAULT_LAYOUT.back);
});

test('a set phrase puts its own meaning before the word breakdown', () => {
  const tokens = [{ w: '话', p: 'huà' }, { w: '不', p: 'bù' }, { w: '说', p: 'shuō' }];
  const dict = { 话: { p: 'huà', d: ['speech'] }, 不: { p: 'bù', d: ['not'] }, 说: { p: 'shuō', d: ['to say'] } };
  const runs = clozeRuns(tokens, new Set([0, 1, 2]), dict);
  const f = buildFields({ tokens, runs, hints: ['without further ado'], phrases: ['without further ado'], numbering: 'separate', translation: '', notes: '', videoId: 'x', videoTitle: 't', start: 0 });
  assert.equal(f.Text, '{{c1::话不说::without further ado}}');
  assert.ok(f.Meaning.startsWith('without further ado<br><small>话: speech'));
});

test('a single word hint takes its first few senses, kept short', async () => {
  const { firstSenses } = await import('./card-fields.ts');
  assert.equal(firstSenses(['dialect', 'language', 'spoken words', 'speech', 'talk']), 'dialect; language; spoken words');
  assert.equal(firstSenses(['to persuade', 'to speak', 'to say']), 'to persuade; to speak; to say');
  assert.equal(firstSenses(['a very long first definition that goes on and on', 'second']), 'a very long first definition that goes on and on');
  assert.equal(firstSenses(['short', 'a rather long second sense of the word here']), 'short');
  assert.equal(firstSenses(['CL:個|个[ge4]', 'to begin']), 'to begin');
});

test('layouts saved at earlier revisions: an untouched default becomes the current one', async () => {
  const { upgradeLayout, IMAGE_CSS, MEANING_CSS } = await import('./layout.ts');
  const rev1 = { ...DEFAULT_LAYOUT, front: ['Text'], back: ['Text', 'Divider', 'Word', 'Pinyin', 'Audio', 'Translation', 'Source'], css: '.card {}' } as typeof DEFAULT_LAYOUT;
  const rev2 = { ...rev1, front: ['Image', 'Text'], back: ['Image', ...rev1.back] } as typeof DEFAULT_LAYOUT;
  for (const old of [rev1, rev2]) {
    const up = upgradeLayout(old);
    assert.deepEqual(up.front, DEFAULT_LAYOUT.front);
    assert.deepEqual(up.back, DEFAULT_LAYOUT.back);
    assert.ok(up.css.includes(IMAGE_CSS.trim()) && up.css.includes(MEANING_CSS.trim()));
    assert.equal(upgradeLayout(up).css, up.css);
  }
  // A layout the user changed keeps its blocks (and only gains the CSS).
  const mine = { ...rev1, front: ['Text', 'Translation'] } as typeof DEFAULT_LAYOUT;
  assert.deepEqual(upgradeLayout(mine).front, ['Text', 'Translation']);
  assert.deepEqual(upgradeLayout(mine).back, rev1.back);
});

test('meaning text round-trips between field HTML and the edit box', async () => {
  const { htmlToText, textToHtml } = await import('./card-fields.ts');
  assert.equal(htmlToText('cut to the chase<br><small>话: speech &amp; talk</small>'), 'cut to the chase\n话: speech & talk');
  assert.equal(textToHtml('to like\n<b>x</b>'), 'to like<br>&lt;b&gt;x&lt;/b&gt;');
});
