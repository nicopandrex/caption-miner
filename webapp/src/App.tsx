import { useCallback, useEffect, useRef, useState } from 'react';
import { CardsPage } from './pages/CardsPage';
import { SearchPage } from './pages/SearchPage';
import { SettingsPage } from './pages/SettingsPage';
import { WatchPage } from './pages/WatchPage';
import { href, parseHash, useHash } from './lib/router';
import { useCards } from './lib/store';

export function App() {
  const route = parseHash(useHash());
  const cards = useCards();
  const unsent = cards.filter((c) => !c.sentAt).length;

  const [toast, setToast] = useState<string | null>(null);
  const timer = useRef(0);
  const showToast = useCallback((m: string) => {
    setToast(m);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setToast(null), 2800);
  }, []);

  useEffect(() => {
    if (route.name !== 'watch') document.title = 'Caption Miner';
  }, [route.name]);

  return (
    <div className={`app ${route.name === 'watch' ? 'is-watch' : ''}`}>
      <main>
        {route.name === 'watch' && <WatchPage key={route.id} id={route.id} t={route.t} onToast={showToast} />}
        {route.name === 'search' && <SearchPage q={route.q} />}
        {route.name === 'cards' && <CardsPage onToast={showToast} />}
        {route.name === 'settings' && <SettingsPage onToast={showToast} />}
      </main>

      {route.name !== 'watch' && (
        <nav className="tabbar">
          <a className={route.name === 'search' ? 'on' : ''} href={href({ name: 'search' })}>
            <span className="tab-ico">⌕</span>Watch
          </a>
          <a className={route.name === 'cards' ? 'on' : ''} href={href({ name: 'cards' })}>
            <span className="tab-ico">▤</span>Cards{unsent > 0 && <span className="dot">{unsent}</span>}
          </a>
          <a className={route.name === 'settings' ? 'on' : ''} href={href({ name: 'settings' })}>
            <span className="tab-ico">⚙</span>Settings
          </a>
        </nav>
      )}

      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}
