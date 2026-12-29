// The same packed-array kernel as bench.blood. Validation and eligibility
// precede this calculation in all three arms of the experiment.
export function compute(a: Float64Array, rows: number, n: number, draws: number, out: Float64Array) {
  const stride = rows * n;
  let speed = 0,
    ping = 0,
    jitter = 0,
    variance = 0,
    seed = 41;
  for (let row = 0; row < rows; row++) {
    const k = row * n,
      lat = stride * 2 + k;
    let bytes = 0,
      time = 0;
    for (let i = 0; i < n; i++) {
      bytes += a[k + i];
      time += a[stride + k + i];
      const value = a[lat + i];
      let j = i;
      while (j > 0 && a[lat + j - 1] > value) {
        a[lat + j] = a[lat + j - 1];
        j--;
      }
      a[lat + j] = value;
    }
    const pct = (p: number) => {
      const pos = (n - 1) * p,
        lo = Math.floor(pos),
        hi = Math.min(lo + 1, n - 1);
      return a[lat + lo] + (pos - lo) * (a[lat + hi] - a[lat + lo]);
    };
    const m = pct(0.5),
      rate = (bytes * 0.008) / time;
    ping += m;
    jitter += pct(0.95) - m;
    speed += rate;
    for (let draw = 0; draw < draws; draw++) {
      let sum = 0,
        dt = 0,
        i = 0;
      while (i < n) {
        seed = (seed * 48271) % 2147483647;
        const start = seed % n;
        for (let j = 0; j < 4 && i < n; j++, i++) {
          const index = k + ((start + j) % n);
          sum += a[index];
          dt += a[stride + index];
        }
      }
      const delta = (sum * 0.008) / dt - rate;
      variance += delta * delta;
    }
  }
  out.set([speed / rows, ping / rows, jitter / rows, draws ? variance / (rows * draws) : 0]);
}
