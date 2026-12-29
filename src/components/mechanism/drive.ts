import { clamp, ease, fq, lamp, move, numericLight, pose, restPosition, route } from './transport';

export type Signal = {
  key: string;
  value: number | null;
  progress: number;
  channel: number;
  rewind: boolean;
  ready: boolean;
  received: number;
};
const attr = (node: Element, name: string, value: string | number) => {
  const next = String(value);
  if (node.getAttribute(name) !== next) node.setAttribute(name, next);
};
function mechanics(element: HTMLElement) {
  const all = (selector: string) => Array.from(element.querySelectorAll(selector));
  const strand = element.querySelector('#strand')!,
    stripes = all('.stripe'),
    coils = all('.winding'),
    packs = all('.pack');
  const rotors = all('[data-rotor]').map((node) => {
    const [x, y, base] = node.getAttribute('data-rotor')!.split(',').map(Number);
    return { node, base, offset: 'translate(' + x + ' ' + y + ')', index: y === 405 ? 2 : x < 500 ? 0 : 1 };
  });
  let last = -1,
    geometry = -1,
    offset = 0;
  return (position: number) => {
    if (last === position) return;
    last = position;
    const { s, radii, degrees } = pose(position);
    // Recompute the spiral only when a contact moves by a visible fraction of a pixel.
    if (Math.abs(geometry - position) > 0.002 || position === 0) {
      const ribbon = route(radii[0], radii[1]);
      attr(strand, 'd', ribbon.path);
      geometry = position;
      offset = ribbon.offset;
    }
    for (const stripe of stripes) attr(stripe, 'stroke-dashoffset', fq(-offset - s));
    for (const { node, base, offset, index } of rotors)
      attr(node, 'transform', offset + ' rotate(' + fq(base + degrees[index]) + ')');
    coils.forEach((coil, i) => {
      attr(packs[i], 'r', fq(radii[i] + 3.6));
      attr(
        coil,
        'transform',
        'translate(' +
          (i ? 744 : 256) +
          ' 257) rotate(' +
          fq(degrees[i]) +
          ') scale(' +
          (radii[i] / 121).toFixed(5) +
          ')',
      );
    });
  };
}
function illumination(node: Element, level: number) {
  // The stationary black surround and silver bevel stay opaque. Blend illuminated lens exposures.
  const [halo, , low, mid, high] = Array.from(node.children);
  attr(halo, 'opacity', level ? fq(0.3 + 0.31 * clamp((level - 0.71) / 0.29)) : 0);
  attr(low, 'opacity', level ? 1 : 0);
  attr(mid, 'opacity', fq(clamp((level - 0.72) / 0.141)));
  attr(high, 'opacity', fq(clamp((level - 0.861) / 0.139)));
}
export function drive(
  element: HTMLElement,
  signal: { current: Signal },
  position: { current: number },
  seed: number,
  steady: boolean,
) {
  const paint = mechanics(element);
  const lamps = Array.from(element.querySelectorAll('.indicator')),
    bars = Array.from(element.querySelectorAll('.meter'));
  const shoe = element.querySelector('#shoe')!,
    panel = element.closest('section') ?? element;
  const start = performance.now(),
    origin = position.current;
  let raf = 0,
    last = start,
    velocity = 0,
    level = 0,
    lit = -1,
    switched = start,
    previous = -Infinity,
    lastProbe = -1,
    key = '';
  function draw(now: number) {
    const dt = clamp((now - last) / 50) * 0.05;
    last = now;
    const p = signal.current;
    if (p.channel !== lit || key !== p.key) {
      lit = p.channel;
      key = p.key;
      switched = now;
      level = 0;
    }
    const age = (now - switched) / 1000;
    const transfer = lit === 1 || lit === 2;
    const fresh = transfer && p.value !== null && p.value > 0 && now - p.received < 530;
    if (p.rewind)
      position.current = steady ? restPosition : origin + (restPosition - origin) * ease((now - start) / 406);
    else if (p.ready) position.current = restPosition;
    else if (!steady && fresh) {
      const direction = lit === 1 ? 1 : -1;
      const target = direction * (0.073 + 0.028 * clamp(Math.log10(1 + p.value!) / 3));
      velocity += (target - velocity) * (1 - Math.exp(-dt * 17));
      position.current = move(position.current, velocity, dt);
    } else velocity = 0;
    paint(position.current);
    // Paint the latency lamp when a probe returns. Leave the interval between
    // observations free of changes to the SVG surface.
    const update = lit === 0 ? p.received !== lastProbe : now - previous >= 32;
    if (update || steady || switched === now) {
      lastProbe = p.received;
      previous = now;
      const dip = ease(age / 0.06) * Math.exp(-Math.max(0, age - 0.06) / 0.21);
      const power = steady ? 1 : lamp(now / 1000, lit, dip, seed);
      lamps.forEach((lens, i) => illumination(lens, lit === i ? power : 0));
      const brightness = String(fq(numericLight(now / 1000, seed, steady, power)));
      for (const target of panel.querySelectorAll<HTMLElement>('.strip, .readings, .advanced-key')) {
        target.style.setProperty('--brightness', brightness);
      }
      const target = transfer ? clamp(p.progress / 100) : 0;
      level = steady ? target : level + (target - level) * 0.33;
      bars.forEach((bar, i) => attr(bar, 'opacity', fq(ease((14 * level - i + 0.29) / 1.45))));
      attr(shoe, 'transform', 'translate(500 ' + (transfer ? 424 : 420) + ')');
      element
        .querySelector<SVGSVGElement>('.crt')
        ?.style.setProperty('--flow', String(fq(position.current * 36.34)));
    }
    if (!steady) raf = requestAnimationFrame(draw);
  }
  draw(start);
  return () => cancelAnimationFrame(raf);
}
