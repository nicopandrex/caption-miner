import { memo } from 'react';
import type { DictEntry, Token } from '../lib/types';

const HAN = /\p{Script=Han}/u;

/**
 * A caption line as tappable words, with pinyin above each word (ruby) when
 * enabled. Only words that are in the dictionary are buttons; punctuation and
 * Latin text are plain spans.
 */
export const LineText = memo(function LineText({
  tokens,
  dict,
  showPinyin,
  onWord,
  className = '',
}: {
  tokens: Token[];
  dict: Record<string, DictEntry>;
  showPinyin: boolean;
  onWord?: (index: number) => void;
  className?: string;
}) {
  return (
    <span className={`line-text ${className}`} lang="zh">
      {tokens.map((t, i) => {
        const word = HAN.test(t.w) && !!dict[t.w];
        if (!word || !onWord) {
          return (
            <span key={i} className="tok plain">
              {t.w}
            </span>
          );
        }
        return (
          <button
            key={i}
            type="button"
            className="tok"
            onClick={(e) => {
              e.stopPropagation();
              onWord(i);
            }}
          >
            {showPinyin && t.p ? (
              <ruby>
                {t.w}
                <rt>{t.p.replace(/ /g, '')}</rt>
              </ruby>
            ) : (
              t.w
            )}
          </button>
        );
      })}
    </span>
  );
});
