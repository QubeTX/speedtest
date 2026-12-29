import { useLayoutEffect } from 'react';
import { BrowserRouter, Routes, Route, Link, NavLink, useLocation } from 'react-router-dom';
import { SpeedTestProvider, useSpeedTestContext } from './store/SpeedTestContext';
import { AppearanceProvider, useAppearance } from './presentation/Appearance';
import { Icon } from './presentation/Controls';
import AppStoreBadge from './components/layout/AppStoreBadge';
import MainTestView from './views/MainTestView';
import SettingsView from './views/SettingsView';
import TechnicalReportView from './views/TechnicalReportView';
import { guide } from './presentation/method';

function Site() {
  const { dark, change } = useAppearance();
  const { phase, stopTest } = useSpeedTestContext();
  const { pathname } = useLocation();
  const live = !['idle', 'complete', 'error'].includes(phase);
  useLayoutEffect(() => {
    document.title =
      'SpeedQX · ' +
      (pathname === '/settings' ? 'Settings' : pathname === '/how-it-works' ? 'Method' : 'Network speed test');
    window.scrollTo(0, 0);
  }, [pathname]);
  return (
    <>
      <div className="head">
        <header>
          <Link className="brand" to="/" aria-label="Back to test">
            <svg viewBox="0 0 32 26" fill="currentColor" aria-hidden="true">
              <path d="M0 21 8 5h6L6 21zm9 0 8-16h6l-8 16zm9 0 8-16h6l-8 16z" />
            </svg>
            SpeedQX
          </Link>
          <nav aria-label="Main">
            <NavLink to="/" end>
              Test
            </NavLink>
            <NavLink to="/how-it-works">Method</NavLink>
            <NavLink to="/settings">Settings</NavLink>
            <button
              className="ring"
              aria-label={'Switch to ' + (dark ? 'light' : 'dark') + ' mode'}
              onClick={() => change(dark ? 'Light' : 'Dark')}
            >
              <Icon name={dark ? 'sun' : 'moon'} />
            </button>
          </nav>
        </header>
      </div>
      {live && pathname !== '/' && (
        <div className="running">
          <Link to="/">Return to running test</Link>
          <button aria-label="stop speed test" onClick={stopTest}>
            ■ Stop
          </button>
        </div>
      )}
      <main>
        <Routes>
          <Route path="/" element={<MainTestView />} />
          <Route path="/settings" element={<SettingsView />} />
          <Route path="/how-it-works" element={<TechnicalReportView />} />
          <Route path="*" element={<MainTestView />} />
        </Routes>
      </main>
      <footer className="study">
        <span className="signature">
          <span className="lockup" aria-label="SHAUGHV" role="img" />
          © 2026 QubeTX
        </span>
        <AppStoreBadge />
        <Link to="/how-it-works">{guide.version}</Link>
      </footer>
    </>
  );
}
export default function App() {
  return (
    <SpeedTestProvider>
      <AppearanceProvider>
        <BrowserRouter>
          <Site />
        </BrowserRouter>
      </AppearanceProvider>
    </SpeedTestProvider>
  );
}
