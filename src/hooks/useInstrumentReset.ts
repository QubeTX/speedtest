import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { SpeedTestResult } from '../types/speedtest';

const REWIND_MS = 420;
const SETTLE_MS = 360;

interface Transition {
  stage: 'rewind' | 'settle';
  result: SpeedTestResult;
}

/** Clear the run immediately, retaining only its presentation for the rewind. */
export function useInstrumentReset(resetTest: () => void) {
  const instrumentRef = useRef<HTMLElement>(null);
  const busy = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const heightAnimation = useRef<Animation | null>(null);
  const previousKey = useRef<DOMRect>();
  const previousMeters = useRef<DOMRect>();
  const [transition, setTransition] = useState<Transition | null>(null);

  useEffect(
    () => () => {
      clearTimeout(timer.current);
      heightAnimation.current?.cancel();
    },
    [],
  );

  useLayoutEffect(() => {
    if (transition?.stage !== 'settle') return;
    const element = instrumentRef.current;
    if (!element) return;

    // The old box stays in the layout until the new contents have been
    // measured. Centre alignment and document scroll then change gradually.
    const before = element.getBoundingClientRect().height;
    const scroll = { left: window.scrollX, top: window.scrollY };
    element.style.height = 'auto';
    const after = element.getBoundingClientRect().height;
    element.style.height = `${before}px`;
    if (window.scrollY !== scroll.top) window.scrollTo({ ...scroll, behavior: 'instant' });

    let disposed = false;
    const finish = () => {
      if (disposed) return;
      element.style.height = '';
      element.style.overflowAnchor = '';
      heightAnimation.current?.cancel();
      heightAnimation.current = null;
      busy.current = false;
      setTransition(null);
    };

    if (
      typeof element.animate !== 'function' ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      finish();
      return;
    }

    // Keep the action under the user's hand as it changes row and width
    // on narrow screens. Measure before the outer height starts moving.
    const options = { duration: SETTLE_MS, easing: 'cubic-bezier(.22, 1, .36, 1)' };
    const move = (selector: string, old?: DOMRect, resize = false) => {
      const node = element.querySelector<HTMLElement>(selector);
      if (!node || !old) return;
      const box = node.getBoundingClientRect();
      const transform = `translate(${old.right - box.right}px, ${old.top - box.top}px)`;
      return node.animate(
        [
          { transform, ...(resize && { width: old.width + 'px' }) },
          { transform: 'translate(0,0)', ...(resize && { width: box.width + 'px' }) },
        ],
        options,
      );
    };
    const key = move('.transport-key', previousKey.current, true);
    const meters = move('.readings', previousMeters.current);
    const animation = element.animate([{ height: `${before}px` }, { height: `${after}px` }], {
      ...options,
      fill: 'forwards',
    });
    heightAnimation.current = animation;
    void animation.finished.then(finish, () => {});
    return () => {
      disposed = true;
      animation.cancel();
      key?.cancel();
      meters?.cancel();
    };
  }, [transition?.stage]);

  const beginReset = (result: SpeedTestResult) => {
    if (busy.current) return;
    const element = instrumentRef.current;
    if (!element || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      resetTest();
      return;
    }

    busy.current = true;
    element.style.height = `${element.getBoundingClientRect().height}px`;
    element.style.overflowAnchor = 'none';
    setTransition({ stage: 'rewind', result });
    resetTest();
    timer.current = setTimeout(() => {
      previousKey.current = element.querySelector('.transport-key')?.getBoundingClientRect();
      previousMeters.current = element.querySelector('.readings')?.getBoundingClientRect();
      setTransition((current) => (current ? { ...current, stage: 'settle' } : null));
    }, REWIND_MS);
  };

  return {
    instrumentRef,
    beginReset,
    resetting: transition !== null,
    resetStage: transition?.stage,
    retainedResult: transition?.stage === 'rewind' ? transition.result : null,
  };
}
