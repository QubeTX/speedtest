import { useRef, useLayoutEffect } from 'react';
import { useAppearance } from '../../presentation/Appearance';
import { lamp, numericLight } from './transport';

export function usePanel() {
  const ref = useRef<HTMLDivElement>(null);
  const { dark, steady, seed } = useAppearance();
  useLayoutEffect(() => {
    const node = ref.current!;
    const pilots = node.querySelectorAll<SVGElement>('.pilot'),
      signal = node.querySelector<SVGElement>('.signal');
    let raf = 0,
      stamp = -Infinity;
    function pulse(now: number) {
      if (now - stamp > 32) {
        stamp = now;
        const value = steady ? 1 : lamp(now / 1000, 3, 0, seed);
        pilots.forEach((el) => (el.style.opacity = value.toFixed(3)));
        if (signal) signal.style.opacity = numericLight(now / 1000, seed, steady, value).toFixed(3);
      }
      if (!steady) raf = requestAnimationFrame(pulse);
    }
    pulse(performance.now());
    return () => cancelAnimationFrame(raf);
  }, [dark, steady, seed]);
  return { ref, dark, steady };
}
