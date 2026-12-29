import { restPosition } from '../components/mechanism/transport';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';

type Finish = 'System' | 'Light' | 'Dark';
const key = 'speedqx-finish';
function initial(): Finish {
  try {
    const pref = localStorage.getItem(key);
    if (pref === 'Light' || pref === 'Dark') return pref;
  } catch {}
  return 'System';
}
function useMedia(query: string) {
  const [value, set] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const media = matchMedia(query);
    const changed = () => set(media.matches);
    changed();
    media.addEventListener('change', changed);
    return () => media.removeEventListener('change', changed);
  }, [query]);
  return value;
}
function useAppearanceState() {
  const [finish, set] = useState(initial);
  const systemDark = useMedia('(prefers-color-scheme: dark)');
  const reduced = useMedia('(prefers-reduced-motion: reduce)');
  const [hidden, setHidden] = useState(document.hidden);
  const position = useRef(restPosition);
  const seed = useRef((Math.random() * 4294967296) >>> 0);
  useEffect(() => {
    const sync = () => setHidden(document.hidden);
    document.addEventListener('visibilitychange', sync);
    return () => document.removeEventListener('visibilitychange', sync);
  }, []);
  const dark = finish === 'System' ? systemDark : finish === 'Dark';
  useLayoutEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#131617' : '#faf8f2');
  }, [dark]);
  const change = useCallback((value: Finish) => {
    set(value);
    try {
      localStorage.setItem(key, value);
    } catch {}
  }, []);
  return { dark, finish, change, steady: reduced || hidden, position, seed: seed.current };
}
const Appearance = createContext<ReturnType<typeof useAppearanceState> | null>(null);
export const useAppearance = () => useContext(Appearance)!;
export function AppearanceProvider({ children }: { children: ReactNode }) {
  return <Appearance.Provider value={useAppearanceState()}>{children}</Appearance.Provider>;
}
