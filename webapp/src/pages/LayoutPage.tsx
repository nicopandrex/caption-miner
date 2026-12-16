import { useEffect, useState } from 'react';
import { CardView } from '../components/CardView';
import { cardsApi, useCardsState } from '../lib/cards';
import { DEFAULT_LAYOUT, FIELD_LABELS, layoutProblem, templatesFor } from '../lib/layout';
import { navigate } from '../lib/router';
import { FIELD_NAMES, type Block, type Fields, type Layout } from '../lib/types';

// A stand-in for the video frame in the preview.
const SAMPLE_IMAGE = `data:image/svg+xml,${encodeURIComponent(
  "<svg xmlns='http://www.w3.org/2000/svg' width='640' height='360'><defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'><stop offset='0' stop-color='#6b8fb5'/><stop offset='1' stop-color='#d9a066'/></linearGradient></defs><rect width='640' height='360' fill='url(#g)'/><text x='320' y='195' font-size='34' text-anchor='middle' fill='white' font-family='sans-serif'>Picture from the video</text></svg>",
)}`;

const SAMPLE: Fields = {
  Text: '我最{{c1::喜欢::to like; to be fond of}}吃妈妈做的饺子。',
  Word: '喜欢',
  Pinyin: 'xǐhuan',
  Meaning: 'to like; to be fond of',
  Sentence: '我最喜欢吃妈妈做的饺子。',
  SentencePinyin: 'wǒ zuì xǐhuan chī māma zuò de jiǎozi。',
  Translation: 'My favorite food is the dumplings my mom makes.',
  Audio: '[sound:sample.mp3]',
  Source: '<a href="https://youtu.be/">Sample video</a> · 0:42',
  Notes: '',
  Image: `<img src="${SAMPLE_IMAGE}">`,
};

const ALL_BLOCKS: Block[] = [...FIELD_NAMES, 'Divider'];

/**
 * What the cards show, for every card at once (it's the Anki note type's
 * template). Simple mode: pick and order fields for each side. HTML mode:
 * edit the Anki templates directly.
 */
export function LayoutPage({ onToast }: { onToast: (m: string) => void }) {
  const { layout: saved, cards } = useCardsState();
  const [layout, setLayout] = useState<Layout>(saved);
  const [side, setSide] = useState<'front' | 'back'>('front');
  const [showCss, setShowCss] = useState(false);
  useEffect(() => setLayout(saved), [saved]);

  const sample = cards.find((c) => c.audio.state === 'ready')?.fields ?? cards[0]?.fields ?? SAMPLE;
  const dirty = JSON.stringify(layout) !== JSON.stringify(saved);
  const problem = layoutProblem(layout);

  const save = async () => {
    try {
      await cardsApi.saveLayout(layout);
      onToast('Layout saved. It applies to every card, in the next export.');
    } catch (e: any) {
      onToast(e.message);
    }
  };

  const toHtml = () => {
    const t = templatesFor({ ...layout, custom: false });
    setLayout({ ...layout, custom: true, frontHtml: layout.frontHtml || t.qfmt, backHtml: layout.backHtml || t.afmt });
  };

  return (
    <div className="page layout-page">
      <div className="editor-head">
        <button className="icon-btn" aria-label="Back" onClick={() => (history.length > 1 ? history.back() : navigate({ name: 'cards' }))}>
          ‹
        </button>
        <h1>Card layout</h1>
      </div>
      <p className="muted small">What every card shows on the front and on the back. Changes apply to all cards, in the app and in your next Anki export.</p>

      <div className="preview">
        <div className="preview-tabs">
          <button className={side === 'front' ? 'on' : ''} onClick={() => setSide('front')}>
            Front
          </button>
          <button className={side === 'back' ? 'on' : ''} onClick={() => setSide('back')}>
            Back
          </button>
        </div>
        <CardView layout={layout} fields={sample} side={side} />
      </div>

      {problem && <div className="error-box">{problem}</div>}

      <div className="seg-btns wide">
        <button className={!layout.custom ? 'on' : ''} onClick={() => setLayout({ ...layout, custom: false })}>
          Simple
        </button>
        <button className={layout.custom ? 'on' : ''} onClick={toHtml}>
          HTML
        </button>
      </div>

      {!layout.custom ? (
        <>
          <BlockList title="Front" blocks={layout.front} onChange={(front) => setLayout({ ...layout, front })} onFocus={() => setSide('front')} />
          <BlockList title="Back" blocks={layout.back} onChange={(back) => setLayout({ ...layout, back })} onFocus={() => setSide('back')} />
        </>
      ) : (
        <>
          <label className="field">
            <span>Front template</span>
            <textarea className="code" rows={6} value={layout.frontHtml} onFocus={() => setSide('front')} onChange={(e) => setLayout({ ...layout, frontHtml: e.target.value })} />
          </label>
          <label className="field">
            <span>Back template</span>
            <textarea className="code" rows={10} value={layout.backHtml} onFocus={() => setSide('back')} onChange={(e) => setLayout({ ...layout, backHtml: e.target.value })} />
            <small className="muted">
              Anki template syntax: {'{{Field}}'}, {'{{cloze:Text}}'}, {'{{FrontSide}}'}, {'{{#Field}}…{{/Field}}'} (only if not empty). Fields: {FIELD_NAMES.join(', ')}.
            </small>
          </label>
        </>
      )}

      <button className="btn ghost small" onClick={() => setShowCss(!showCss)}>
        {showCss ? '▾' : '▸'} Styling (CSS)
      </button>
      {showCss && (
        <label className="field">
          <textarea className="code" rows={14} value={layout.css} onChange={(e) => setLayout({ ...layout, css: e.target.value })} />
        </label>
      )}

      <div className="save-bar">
        <button className="btn ghost" onClick={() => setLayout(DEFAULT_LAYOUT)}>
          Reset to default
        </button>
        <button className="btn primary" disabled={!dirty || !!problem?.startsWith('The front')} onClick={save}>
          {dirty ? 'Save layout' : 'Saved'}
        </button>
      </div>
    </div>
  );
}

function BlockList({ title, blocks, onChange, onFocus }: { title: string; blocks: Block[]; onChange: (b: Block[]) => void; onFocus: () => void }) {
  const move = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= blocks.length) return;
    const next = [...blocks];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
    onFocus();
  };
  const unused = ALL_BLOCKS.filter((b) => b === 'Divider' || !blocks.includes(b));
  return (
    <section className="group">
      <h2>{title}</h2>
      <ul className="blocks">
        {blocks.map((b, i) => (
          <li key={`${b}-${i}`} className={b === 'Divider' ? 'divider' : ''}>
            <span className="block-name">{FIELD_LABELS[b]}</span>
            <button className="icon-btn small" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}>
              ↑
            </button>
            <button className="icon-btn small" aria-label="Move down" disabled={i === blocks.length - 1} onClick={() => move(i, 1)}>
              ↓
            </button>
            <button
              className="icon-btn small"
              aria-label="Remove"
              onClick={() => {
                onChange(blocks.filter((_, k) => k !== i));
                onFocus();
              }}
            >
              ✕
            </button>
          </li>
        ))}
      </ul>
      <select
        value=""
        onChange={(e) => {
          if (!e.target.value) return;
          onChange([...blocks, e.target.value as Block]);
          onFocus();
        }}
      >
        <option value="">+ Add to {title.toLowerCase()}…</option>
        {unused.map((b) => (
          <option key={b} value={b}>
            {FIELD_LABELS[b]}
          </option>
        ))}
      </select>
    </section>
  );
}
