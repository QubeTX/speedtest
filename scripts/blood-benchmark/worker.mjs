let compute;
let e, ptr, out, input, output;
self.onmessage = async ({ data: { mode, packed, rows, n, draws, count } }) => {
  if (mode !== 'worker' && !e) {
    const { instance } = await WebAssembly.instantiate(
      await (await fetch('/' + mode + '.wasm')).arrayBuffer(),
    );
    e = instance.exports;
    e.__wasm_call_ctors?.();
    ptr = e.blood_alloc(packed.byteLength, 16);
    out = e.blood_alloc(32, 16);
    input = new Float64Array(e.memory.buffer, ptr, packed.length);
    output = new Float64Array(e.memory.buffer, out, 4);
  } else if (mode === 'worker' && !input) {
    compute = (await import('./kernel.js')).compute;
    input = new Float64Array(packed.length);
    output = new Float64Array(4);
  }
  const start = performance.now();
  for (let i = 0; i < count; i++) {
    input.set(packed);
    if (e) e.compute(ptr, packed.length, rows, n, draws, out, 4);
    else compute(input, rows, n, draws, output);
  }
  self.postMessage({
    result: Array.from(output),
    inside: (performance.now() - start) / count,
    memory: e?.memory.buffer.byteLength,
  });
};
