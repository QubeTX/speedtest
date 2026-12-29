export const PI = Math.PI,
  DEG = 180 / PI,
  cos = Math.cos,
  sin = Math.sin,
  clamp = (x: number) => Math.min(1, Math.max(0, x)),
  ease = (x: number) => clamp(x) ** 2 * (3 - 2 * clamp(x)),
  fq = (x: number) => +x.toFixed(3);
const L = 256,
  R = 744,
  Y = 257,
  G = 108,
  H = 405,
  roll = 23,
  travel = 1580,
  rHigh = 121,
  rLow = 73,
  k = (rHigh * rHigh - rLow * rLow) / travel;
export function route(r1: number, r2: number) {
  // Common, exterior tangent between each changing tape pack and its roller.
  const dx = L - G,
    dy = H - Y,
    hypot = Math.hypot(dx, dy);
  function side(r: number, sign: number) {
    const theta = Math.atan2(dy, sign * dx) - sign * Math.acos((r - roll) / hypot),
      nx = cos(theta),
      ny = sin(theta);
    const x = sign === 1 ? R : L,
      guide = sign === 1 ? 1000 - G : G;
    const a = [x + r * nx, Y + r * ny],
      b = [guide + roll * nx, H + roll * ny];
    const len = Math.hypot(a[0] - b[0], a[1] - b[1]) + roll * Math.abs(PI / 2 - theta);
    return { x, guide, r, a, b, theta, len };
  }
  const l = side(r1, -1),
    r = side(r2, 1),
    point = (a: number[]) => a.map(fq).join(' ');
  const arc = (radius: number, x: number, y: number) =>
    ' A' + fq(radius) + ' ' + fq(radius) + ' 0 0 0 ' + fq(x) + ' ' + fq(y);
  // Run the outside turn around both hubs. Bury the inner ends in another
  // winding instead of drawing a line terminating at a spoke.
  function wrap(s: ReturnType<typeof side>, left: boolean) {
    const theta = s.theta,
      rad = s.r,
      vector = left ? 1 : -1;
    let list = [];
    for (let i = 0; i <= 97; i++) {
      const a = theta + vector * 2 * i * ((2 * PI) / 172),
        rr = rad - 7.05 * ease((2 * i - 4) / 168) - 6 * ease((2 * i - 160) / 32);
      list.push([s.x + rr * cos(a), Y + rr * sin(a)]);
    }
    return left ? list.reverse() : list;
  }
  const p = wrap(l, true),
    q = wrap(r, false);
  const path =
    'M' +
    p.map(point).join(' L') +
    ' L' +
    point(l.b) +
    arc(roll, G, H + roll) +
    ' H' +
    (1000 - G) +
    arc(roll, r.b[0], r.b[1]) +
    ' L' +
    q.map(point).join(' L');
  const prefix = p.slice(1).reduce((sum, v, i) => sum + Math.hypot(v[0] - p[i][0], v[1] - p[i][1]), 0);
  return { path, l, r, offset: prefix + l.len };
}

function driveSample(seed: number, n: number, lane: number) {
  let u = (seed ^ Math.imul(lane + 19, 0x9e3779b1) ^ Math.imul(n, 0x6ac690c5)) | 0;
  u = Math.imul(u ^ (u >>> 16), 0x7feb352d);
  u = Math.imul(u ^ (u >>> 15), 0x846ca68b);
  return ((u ^ (u >>> 16)) >>> 0) / 4294967296;
}
export function lamp(clock: number, channel: number, load: number, seed: number) {
  const draw = (n: number, j: number) => driveSample(seed, n, j);
  function drift(rate: number, lane: number) {
    const u = clock * rate,
      n = Math.floor(u),
      m = ease(u - n);
    return (1 - m) * (draw(n, lane) * 2 - 1) + m * (draw(n + 1, lane) * 2 - 1);
  }
  // Unequal attack and recovery of the imagined supply. Some windows are quiet.
  let sag = 0,
    cell = Math.floor(clock / 1.03);
  for (let n = cell - 3; n <= cell; n++) {
    if (draw(n, 7) < 0.18) continue;
    const age = clock - (n + 0.09 + 0.78 * draw(n, 9)) * 1.03;
    if (age < 0) continue;
    const attack = 0.051 + 0.052 * draw(n, 10),
      recovery = 0.106 + 0.186 * draw(n, 11);
    sag += (0.075 + 0.09 * draw(n, 12)) * ease(age / attack) * Math.exp(-Math.max(0, age - attack) / recovery);
  }
  const current =
    0.935 +
    0.034 * drift(0.87, 1) +
    0.035 * drift(3.27, 2) +
    0.024 * drift(6.13, 17 + channel) -
    sag -
    0.124 * load;
  return Math.min(1, Math.max(0.712, current));
}
// The glass and the number share one supply. The readout smooths the faster
// changes and can only lose a little output. No values or positions change.
export function numericLight(clock: number, seed: number, steady: boolean, rail?: number) {
  if (steady) return 1;
  const pick = (t: number) => lamp(t, 6, 0, seed);
  const drive = 0.63 * (rail ?? pick(clock)) + 0.25 * pick(clock - 0.034) + 0.12 * pick(clock - 0.086);
  const dip = clamp((1 - drive) / 0.268);
  return 1 - 0.05 * (0.34 * dip + 0.66 * ease(dip));
}

// Integrating dθ = ds / radius analytically keeps both hubs in phase even after a dropped frame.
export function pose(position: number) {
  const s = travel * clamp(position);
  const a = Math.sqrt(rHigh ** 2 - k * s),
    b = Math.sqrt(rLow ** 2 + k * s);
  return {
    s,
    radii: [a, b],
    degrees: [(2 * (a - rHigh) * DEG) / k, (-2 * (b - rLow) * DEG) / k, (-s * DEG) / roll],
  };
}

export function move(position: number, velocity: number, dt: number) {
  const room = velocity >= 0 ? 1 - position : position;
  return clamp(position + velocity * dt * clamp(room * 2.4));
}

// Leave a few turns on the take-up hub so an upload-only run can move immediately.
export const restPosition = 0.115;
