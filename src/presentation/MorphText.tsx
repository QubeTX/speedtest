import { PureComponent, createRef } from 'react';

type Letter = { glyph: string; x: number; y: number };
type Layout = { letters: Letter[]; originX: number; originY: number };
type Props = { children: string; centered?: boolean };

// Read the browser's actual line breaks and kerning before and after React
// changes the label. The continuous text remains the accessible, selectable
// copy. Only the temporary, decorative layer is split into letters.
export default class MorphText extends PureComponent<Props, {}, Layout | null> {
  private copy = createRef<HTMLSpanElement>();
  private layer = createRef<HTMLSpanElement>();
  private animations: Animation[] = [];

  private measure(): Layout | null {
    const copy = this.copy.current!;
    const node = copy.firstChild;
    if (
      !node ||
      !Intl.Segmenter ||
      copy.offsetWidth < 2 ||
      matchMedia('(prefers-reduced-motion: reduce)').matches ||
      typeof copy.animate !== 'function'
    )
      return null;
    const box = copy.getBoundingClientRect();
    const range = document.createRange();
    const letters: Letter[] = [];
    let rowTop: number | undefined;
    for (const { segment, index } of new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(
      node.textContent!,
    )) {
      if (!segment.trim()) continue;
      range.setStart(node, index);
      range.setEnd(node, index + segment.length);
      const rect = range.getBoundingClientRect();
      rowTop ??= rect.top;
      letters.push({ glyph: segment, x: rect.left - box.left, y: rect.top - rowTop });
    }
    // Button text moves with the button, while headings follow the panel.
    return {
      letters,
      originX: this.props.centered ? -box.width / 2 : box.left,
      originY: this.props.centered
        ? 0
        : box.top - (copy.closest('.test-page')?.getBoundingClientRect().top ?? 0),
    };
  }

  getSnapshotBeforeUpdate() {
    return this.measure();
  }

  private clear = () => {
    window.removeEventListener('resize', this.clear);
    this.animations.forEach((a) => a.cancel());
    this.animations = [];
    this.layer.current?.replaceChildren();
    if (this.copy.current) this.copy.current.style.opacity = '';
  };

  componentWillUnmount() {
    this.clear();
  }

  componentDidUpdate(_props: Props, _state: {}, before: Layout | null) {
    this.clear();
    const after = before && this.measure();
    if (!before || !after) return;
    const remaining = before.letters.map(({ glyph, x, y }) => ({
      glyph,
      x: x + before.originX - after.originX,
      y: y + before.originY - after.originY,
    }));
    const draw = ({ glyph, x, y }: Letter, frames: Keyframe[], duration: number, delay = 0) => {
      const span = document.createElement('span');
      span.dataset.glyph = glyph;
      span.style.left = x + 'px';
      span.style.top = y + 'px';
      this.layer.current!.append(span);
      this.animations.push(
        span.animate(frames, { duration, delay, easing: 'cubic-bezier(.22,.8,.24,1)', fill: 'both' }),
      );
    };
    let next = 0;
    for (const [i, letter] of after.letters.entries()) {
      // Match in reading order so letters never cross. Distant matches
      // fade instead of flying through an unrelated word.
      const index = remaining.findIndex(
        (p, j) => j >= next && p.glyph === letter.glyph && Math.abs(p.x - letter.x) < 80,
      );
      if (index !== -1) {
        const [match] = remaining.splice(index, 1);
        next = index;
        draw(
          letter,
          [
            { transform: `translate(${match.x - letter.x}px,${match.y - letter.y}px)` },
            { transform: 'translate(0,0)' },
          ],
          340,
        );
      } else {
        draw(
          letter,
          [
            { opacity: 0, transform: 'translateY(.28em)' },
            { opacity: 1, transform: 'translateY(0)' },
          ],
          215,
          48 + i * 3,
        );
      }
    }
    for (const old of remaining)
      draw(
        old,
        [
          { opacity: 1, transform: 'translateY(0)' },
          { opacity: 0, transform: 'translateY(-.24em)' },
        ],
        145,
      );
    this.copy.current!.style.opacity = '0';
    window.addEventListener('resize', this.clear);
    const active = this.animations;
    void Promise.all(active.map((a) => a.finished)).then(
      () => {
        if (this.animations === active) this.clear();
      },
      () => {},
    );
  }

  render() {
    return (
      <span className="morph-text">
        <span ref={this.copy}>{this.props.children}</span>
        <span ref={this.layer} aria-hidden="true" />
      </span>
    );
  }
}
