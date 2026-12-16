// Hash routing (#/watch/<id>): works when served from any path, needs no
// server rewrites, and survives iOS home-screen relaunches.

import { useSyncExternalStore } from 'react';

export type Route =
  | { name: 'search'; q?: string }
  | { name: 'watch'; id: string; t?: number }
  | { name: 'cards' }
  | { name: 'card'; id: string }
  | { name: 'layout' }
  | { name: 'review'; deck?: string }
  | { name: 'settings' };

export function parseHash(hash: string): Route {
  const [path, query = ''] = hash.replace(/^#/, '').split('?');
  const params = new URLSearchParams(query);
  const parts = path.split('/').filter(Boolean);
  if (parts[0] === 'watch' && parts[1]) {
    const t = Number(params.get('t'));
    return { name: 'watch', id: parts[1], t: Number.isFinite(t) && t > 0 ? t : undefined };
  }
  if (parts[0] === 'cards') return { name: 'cards' };
  if (parts[0] === 'card' && parts[1]) return { name: 'card', id: parts[1] };
  if (parts[0] === 'layout') return { name: 'layout' };
  if (parts[0] === 'review') return { name: 'review', deck: params.get('deck') ?? undefined };
  if (parts[0] === 'settings') return { name: 'settings' };
  return { name: 'search', q: params.get('q') ?? undefined };
}

export function href(route: Route): string {
  switch (route.name) {
    case 'watch':
      return `#/watch/${route.id}${route.t ? `?t=${Math.floor(route.t)}` : ''}`;
    case 'cards':
      return '#/cards';
    case 'card':
      return `#/card/${route.id}`;
    case 'layout':
      return '#/layout';
    case 'review':
      return route.deck ? `#/review?deck=${encodeURIComponent(route.deck)}` : '#/review';
    case 'settings':
      return '#/settings';
    default:
      return route.q ? `#/?q=${encodeURIComponent(route.q)}` : '#/';
  }
}

export function navigate(route: Route, replace = false) {
  const h = href(route);
  if (replace) history.replaceState(null, '', h);
  else location.hash = h;
  if (replace) window.dispatchEvent(new HashChangeEvent('hashchange'));
}

const subscribe = (cb: () => void) => {
  window.addEventListener('hashchange', cb);
  return () => window.removeEventListener('hashchange', cb);
};
export const useHash = () => useSyncExternalStore(subscribe, () => location.hash);
