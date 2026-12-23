/**
 * Worker for room.js: turns drawn letters into a distance field, how far each pixel is from
 * the nearest edge in CSS px, positive inside. It is done here because a big word takes long
 * enough to make scrolling stutter.
 *
 * In: { id, pixels, w, h, scale }, RGBA pixels at `scale` pixels per CSS px.
 * Out: { id, w, h, field }, as half floats for the GPU.
 */
'use strict';

const REACH = 12; // CSS px; the lit edge is narrower than this, so nothing further matters

// Squared distance to the nearest zero, along one row or column (Felzenszwalb and Huttenlocher).
function transformLine(f, d, v, z, n) {
  let k = 0;
  v[0] = 0;
  z[0] = -1e20;
  z[1] = 1e20;
  for (let q = 1; q < n; q++) {
    let s;
    do {
      s = (f[q] + q * q - f[v[k]] - v[k] * v[k]) / (2 * (q - v[k]));
    } while (s <= z[k] && --k > -1);
    v[++k] = q;
    z[k] = s;
    z[k + 1] = 1e20;
  }
  for (let q = 0, i = 0; q < n; q++) {
    while (z[i + 1] < q) i++;
    d[q] = (q - v[i]) * (q - v[i]) + f[v[i]];
  }
}

function transform(grid, w, h) {
  const n = Math.max(w, h);
  const f = new Float64Array(n), d = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1);
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) f[y] = grid[y * w + x];
    transformLine(f, d, v, z, h);
    for (let y = 0; y < h; y++) grid[y * w + x] = d[y];
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) f[x] = grid[y * w + x];
    transformLine(f, d, v, z, w);
    for (let x = 0; x < w; x++) grid[y * w + x] = d[x];
  }
}

// One light blur, across then down: takes the pixel steps out of the curves.
function soften(field, w) {
  const copy = field.slice();
  [[1, field, copy], [w, copy, field]].forEach(([step, from, to]) => {
    for (let i = step * 2; i < from.length - step * 2; i++) {
      to[i] = (from[i - step * 2] + from[i + step * 2]) * 0.06 + (from[i - step] + from[i + step]) * 0.24 + from[i] * 0.4;
    }
  });
}

function toHalfFloats(field) {
  const bits = new Uint32Array(field.buffer), out = new Uint16Array(field.length);
  for (let i = 0; i < out.length; i++) {
    const b = bits[i], exponent = ((b >>> 23) & 255) - 112;
    out[i] = exponent <= 0 ? 0 : ((b >>> 16) & 0x8000) | (exponent << 10) | ((b >>> 13) & 0x3ff);
  }
  return out;
}

self.onmessage = ({ data: { id, pixels, w, h, scale } }) => {
  const outer = new Float64Array(w * h), inner = new Float64Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const a = pixels[i * 4 + 3] / 255;
    outer[i] = a === 1 ? 0 : a === 0 ? 1e20 : Math.max(0, 0.5 - a) ** 2;
    inner[i] = a === 1 ? 1e20 : a === 0 ? 0 : Math.max(0, a - 0.5) ** 2;
  }
  transform(outer, w, h);
  transform(inner, w, h);
  const field = new Float32Array(w * h);
  for (let i = 0; i < field.length; i++) {
    field[i] = Math.max(-REACH, Math.min(REACH, (Math.sqrt(inner[i]) - Math.sqrt(outer[i])) / scale));
  }
  soften(field, w);
  const half = toHalfFloats(field);
  self.postMessage({ id, w, h, field: half }, [half.buffer]);
};
