import { useCallback, useEffect, useRef, useState } from 'react';
import { CardEditPage } from './pages/CardEditPage';
import { CardsPage } from './pages/CardsPage';
import { LayoutPage } from './pages/LayoutPage';
import { ReviewPage } from './pages/ReviewPage';
import { SearchPage } from './pages/SearchPage';
import { SettingsPage } from './pages/SettingsPage';
import { WatchPage } from './pages/WatchPage';
import { migrateLegacyCards, useCardsState } from './lib/cards';
import { href, parseHash, useHash } from './lib/router';

export function App() {
  const route = parseHash(useHash());
  const { cards } = useCardsState();
  const notExported = cards.filter((c) => !c.exportedAt).length;

  const [toast, setToast] = useState<string | null>(null);
  const timer = useRef(0);
  const showToast = useCallback((m: string) => {
    setToast(m);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setToast(null), 3000);
  }, []);

  // Cards from the first version of the app move from this phone to the server.
  useEffect(() => {
    migrateLegacyCards()
      .then((n) => n && showToast(`Moved ${n} earlier card${n === 1 ? '' : 's'} to your computer`))
      .catch(() => {});
  }, [showToast]);

  useEffect(() => {
    if (route.name !== 'watch') document.title = 'Caption Miner';
  }, [route.name]);

  const tab = route.name === 'search' ? 'search' : route.name === 'settings' ? 'settings' : route.name === 'watch' ? null : 'cards';

  return (
    <div className={`app ${route.name === 'watch' ? 'is-watch' : ''}`}>
      <main>
        {route.name === 'watch' && <WatchPage key={route.id} id={route.id} t={route.t} onToast={showToast} />}
        {route.name === 'search' && <SearchPage q={route.q} />}
        {route.name === 'cards' && <CardsPage onToast={showToast} />}
        {route.name === 'card' && <CardEditPage key={route.id} id={route.id} onToast={showToast} />}
        {route.name === 'layout' && <LayoutPage onToast={showToast} />}
        {route.name === 'review' && <ReviewPage deck={route.deck} />}
        {route.name === 'settings' && <SettingsPage onToast={showToast} />}
      </main>

      {tab && (
        <nav className="tabbar">
          <a className={tab === 'search' ? 'on' : ''} href={href({ name: 'search' })}>
            <span className="tab-ico">⌕</span>Watch
          </a>
          <a className={tab === 'cards' ? 'on' : ''} href={href({ name: 'cards' })}>
            <span className="tab-ico">▤</span>Cards{notExported > 0 && <span className="dot">{notExported}</span>}
          </a>
          <a className={tab === 'settings' ? 'on' : ''} href={href({ name: 'settings' })}>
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
