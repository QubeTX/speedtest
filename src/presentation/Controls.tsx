import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { icons } from './icons';
export function Icon({ name }: { name: keyof typeof icons }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={icons[name]} />
    </svg>
  );
}
export function Options({
  options,
  label,
  choose,
  index,
  style = '',
}: {
  options: ReactNode[];
  label: string;
  choose: (index: number) => void;
  index: number;
  style?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = ref.current!,
      seat = box.querySelector('i')!,
      button = box.querySelectorAll('button')[index];
    function align() {
      if (!button.offsetWidth) return;
      const first = !seat.style.width;
      if (first) seat.style.transition = 'none';
      seat.style.width = button.offsetWidth + 'px';
      seat.style.transform = 'translateX(' + button.offsetLeft + 'px)';
      if (first) {
        void seat.offsetWidth;
        seat.style.transition = '';
      }
    }
    align();
    const observer = new ResizeObserver(align);
    observer.observe(box);
    observer.observe(button);
    return () => observer.disconnect();
  }, [index]);
  return (
    <div role="group" ref={ref} className={'choices ' + style} aria-label={label}>
      <i className="seat" />
      {options.map((option, i) => (
        <button key={i} aria-pressed={index === i} onClick={() => choose(i)}>
          {option}
        </button>
      ))}
    </div>
  );
}
export function Toggle({
  checked,
  label,
  change,
}: {
  checked: boolean;
  label: string;
  change: (value: boolean) => void;
}) {
  return (
    <button
      className="toggle"
      role="switch"
      aria-label={label}
      aria-checked={checked}
      onClick={() => change(!checked)}
    >
      <span className="lever" />
    </button>
  );
}
export const policy = (
  <a href="https://www.measurementlab.net/tests/ndt/" target="_blank" rel="noreferrer">
    M-Lab policy
  </a>
);
export function Dialog({
  name,
  close,
  children,
  wide = false,
}: {
  name: string;
  close: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const node = ref.current!,
      prior = document.activeElement,
      overflow = document.documentElement.style.overflow;
    node.showModal();
    document.documentElement.style.overflow = 'hidden';
    return () => {
      node.close();
      document.documentElement.style.overflow = overflow;
      if (prior instanceof HTMLElement) prior.focus({ preventScroll: true });
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className={wide ? 'advanced' : ''}
      aria-labelledby="dialog-title"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className="dialog-bar">
        <h2 id="dialog-title">{name}</h2>
        <button onClick={close}>
          Close <span aria-hidden="true">×</span>
        </button>
      </div>
      <div className="dialog-body">{children}</div>
    </dialog>
  );
}
