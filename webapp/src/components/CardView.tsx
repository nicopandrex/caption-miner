import { useEffect, useMemo, useRef } from 'react';
import { mediaUrl } from '../lib/cards';
import { renderCard } from '../lib/layout';
import type { Fields, Layout } from '../lib/types';

/**
 * One side of a card, rendered from the layout the same way Anki will show
 * it. The layout's CSS is scoped to this preview. [sound:x] becomes a play
 * button; on the back the first sound plays by itself, as in Anki.
 */
export function CardView({ layout, fields, side, ord = 1, autoplay = false }: { layout: Layout; fields: Partial<Fields>; side: 'front' | 'back'; ord?: number; autoplay?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const audio = useRef<HTMLAudioElement | null>(null);

  const html = useMemo(() => {
    const r = renderCard(layout, fields, ord);
    return (side === 'front' ? r.front : r.back)
      .replace(
        /\[sound:([^\]]+)\]/g,
        (_m, f) => `<button type="button" class="cm-play" data-sound="${f.replace(/"/g, '&quot;')}" aria-label="Play audio">▶</button>`,
      )
      // Card pictures are plain file names (as Anki stores them); in the app
      // they're served from the media folder.
      .replace(/(<img\b[^>]*\ssrc=)(["']?)(?!https?:|data:|\/)([^"'\s>]+)\2/gi, (_m, pre, q, f) => `${pre}"${mediaUrl(f)}"`);
  }, [layout, fields, side, ord]);

  // Scope the layout's CSS: ".card" → this preview, everything else nested in it.
  const css = useMemo(() => scopeCss(layout.css), [layout.css]);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const play = (file: string) => {
      audio.current?.pause();
      audio.current = new Audio(mediaUrl(file));
      audio.current.play().catch(() => {});
    };
    const onClick = (e: MouseEvent) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-sound]');
      if (b) {
        e.preventDefault();
        play(b.dataset.sound!);
      }
      // Links (the video source) open outside the app.
      const a = (e.target as HTMLElement).closest('a');
      if (a) a.setAttribute('target', '_blank');
    };
    el.addEventListener('click', onClick);
    if (autoplay) {
      const first = el.querySelector<HTMLElement>('[data-sound]');
      if (first) play(first.dataset.sound!);
    }
    return () => {
      el.removeEventListener('click', onClick);
      audio.current?.pause();
    };
  }, [html, autoplay]);

  return (
    <div className="card-view">
      <style>{css}</style>
      <div ref={box} className="card cm-preview-root" dangerouslySetInnerHTML={{ __html: html }} />
    </div>
  );
}

function scopeCss(css: string): string {
  // Small and forgiving: prefix each selector of each rule.
  return css.replace(/(^|\})\s*([^{}@]+)\{/g, (_m, close, sel: string) => {
    const scoped = sel
      .split(',')
      .map((s) => {
        const t = s.trim();
        if (!t) return t;
        if (/^\.card\b/.test(t)) return t.replace(/^\.card/, '.card-view .card');
        if (/^\.(nightMode|night_mode)/.test(t)) return `.card-view .__never ${t}`; // preview is light
        return `.card-view ${t}`;
      })
      .join(', ');
    return `${close}\n${scoped} {`;
  });
}
