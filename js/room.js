/**
 * The room: a black wall with the big words standing out of it, lit only by the screens
 * on the page. Each [data-lamp] (a playing video, or a lane of the MobileSpec race) is
 * averaged down to a few coloured points, and those points light the wall, so the room
 * takes on the colours of whatever is playing.
 *
 * Each [data-relief] element is drawn into a distance field: how far each pixel is from
 * the edge of its letter. That makes them thick black slabs whose edges catch the light. The shader walks their height towards each lamp for the shadows.
 *
 * In the hero and at the end the phone (#hand) is in the reader's hand and follows the
 * pointer; in between it docks in the first project. Other screens lean towards the
 * pointer and can be dragged about.
 *
 * Without WebGL2 the words are ordinary text. With reduced motion the light stays put.
 */
(function () {
  'use strict';

  const canvas = document.getElementById('room');
  const root = document.documentElement;
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'high-performance' });
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!gl) {
    root.classList.add('no-room');
    // No lighting: the first project's film goes straight into its place.
    const film = document.querySelector('#hand [data-film]');
    film.controls = true;
    document.getElementById('dock').append(film);
    return;
  }

  const MAX_LAMPS = 4;
  const POINTS = 8; // light points per lamp, in a grid that suits its shape
  const PAD = 48; // px of wall around a relief, so its shadows and edges have room
  const FIELD_SCALE = 1; // distance field pixels per CSS pixel
  const LAMP_Z = 74; // px the screens float above the wall

  const hand = document.getElementById('hand'); // the phone
  const dock = document.getElementById('dock');
  const pointer = { x: 0, y: 0, at: -1e9, seen: false };
  let width = 0, height = 0, scale = 1, quality = 1;
  let reliefs = [], lamps = [];
  let rafId = 0, last = 0;

  /* ---------- Reliefs ---------- */

  function drawText(ctx, el, box) {
    const style = getComputedStyle(el);
    ctx.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    if ('fontStretch' in ctx) ctx.fontStretch = 'normal';
    if ('letterSpacing' in ctx) ctx.letterSpacing = style.letterSpacing;
    ctx.textBaseline = 'alphabetic';
    const m = ctx.measureText('Hx');
    const lines = el.querySelectorAll('span');
    (lines.length ? Array.from(lines) : [el]).forEach((line) => {
      const r = line.getBoundingClientRect();
      const middle = r.top - box.top + r.height / 2;
      const baseline = middle + (m.fontBoundingBoxAscent - m.fontBoundingBoxDescent) / 2;
      ctx.fillText(line.textContent, r.left - box.left, baseline);
    });
  }

  // Three medals on ribbons.
  function drawMedals(ctx, box) {
    const r = Math.min(box.width / 7, box.height * 0.27), cy = box.height - r * 1.05;
    for (let i = 0; i < 3; i++) {
      const cx = box.width / 2 + (i - 1) * r * 2.4;
      [-1, 1].forEach((side) => {
        ctx.beginPath();
        ctx.moveTo(cx - side * r * 0.24, cy - r * 1.06);
        ctx.lineTo(cx + side * r * 0.34, cy - r * 1.06);
        ctx.lineTo(cx + side * r * 1.0, cy - r * 2.6);
        ctx.lineTo(cx + side * r * 0.36, cy - r * 2.6);
        ctx.fill();
      });
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.arc(cx, cy, r * 0.76, Math.PI * 2, 0, true);
      ctx.fill();
      ctx.beginPath();
      for (let k = 0; k < 10; k++) {
        const a = -Math.PI / 2 + (k * Math.PI) / 5, q = r * (k % 2 ? 0.27 : 0.62);
        ctx.lineTo(cx + Math.cos(a) * q, cy + Math.sin(a) * q);
      }
      ctx.fill();
    }
  }

  // Squared distance transform of one row or column (Felzenszwalb and Huttenlocher).
  function transform1d(f, d, v, z, n) {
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

  function transform2d(grid, w, h) {
    const n = Math.max(w, h);
    const f = new Float64Array(n), d = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1);
    for (let x = 0; x < w; x++) {
      for (let y = 0; y < h; y++) f[y] = grid[y * w + x];
      transform1d(f, d, v, z, h);
      for (let y = 0; y < h; y++) grid[y * w + x] = d[y];
    }
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) f[x] = grid[y * w + x];
      transform1d(f, d, v, z, w);
      for (let x = 0; x < w; x++) grid[y * w + x] = d[x];
    }
  }

  // One light blur, across then down: takes the pixel steps out of the curves.
  function soften(field, w, h) {
    const copy = new Float32Array(field.length);
    [[1, field, copy], [w, copy, field]].forEach(([step, from, to]) => {
      for (let i = 0; i < from.length; i++) {
        const a = from[i - step * 2] ?? from[i], b = from[i - step] ?? from[i], c = from[i + step] ?? from[i], d = from[i + step * 2] ?? from[i];
        to[i] = (a + d) * 0.06 + (b + c) * 0.24 + from[i] * 0.4;
      }
    });
  }

  // Distance in CSS px to the letters' edge: positive inside, negative outside.
  function buildRelief(relief) {
    const { el } = relief;
    const box = el.getBoundingClientRect();
    const w = Math.max(8, Math.ceil((box.width + PAD * 2) * FIELD_SCALE));
    const h = Math.max(8, Math.ceil((box.height + PAD * 2) * FIELD_SCALE));
    const sheet = document.createElement('canvas');
    sheet.width = w;
    sheet.height = h;
    const ctx = sheet.getContext('2d', { willReadFrequently: true });
    ctx.scale(FIELD_SCALE, FIELD_SCALE);
    ctx.translate(PAD, PAD);
    ctx.fillStyle = '#fff';
    if (el.dataset.relief === 'medals') drawMedals(ctx, box);
    else drawText(ctx, el, box);
    const pixels = ctx.getImageData(0, 0, w, h).data;
    const outer = new Float64Array(w * h), inner = new Float64Array(w * h);
    for (let i = 0; i < w * h; i++) {
      const a = pixels[i * 4 + 3] / 255;
      outer[i] = a === 1 ? 0 : a === 0 ? 1e20 : Math.max(0, 0.5 - a) ** 2;
      inner[i] = a === 1 ? 1e20 : a === 0 ? 0 : Math.max(0, a - 0.5) ** 2;
    }
    transform2d(outer, w, h);
    transform2d(inner, w, h);
    const field = new Float32Array(w * h);
    for (let i = 0; i < field.length; i++) field[i] = (Math.sqrt(inner[i]) - Math.sqrt(outer[i])) / FIELD_SCALE;

    soften(field, w, h);

    relief.texture = relief.texture || gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, relief.texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, w, h, 0, gl.RED, gl.FLOAT, field);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    relief.built = true;
  }

  /* ---------- Lamps ---------- */

  const probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  probe.canvas.width = 32;
  probe.canvas.height = 32;

  function makeLamp(el) {
    return {
      el,
      colors: new Float32Array(POINTS * 3), // what it gives off now
      aims: new Float32Array(POINTS * 3), // what it is easing towards
      readAt: 0,
      power: 0,
      lean: { x: 0, y: 0, vx: 0, vy: 0 },
      drag: null
    };
  }

  const wide = (rect) => rect.width > rect.height * 1.15;

  // Average the current frame into the lamp's grid of points.
  function readLamp(lamp, rect, now) {
    if (now - lamp.readAt < 45) return;
    lamp.readAt = now;
    const cols = wide(rect) ? 4 : 2, rows = POINTS / cols;
    const { aims, el } = lamp;
    if (el.dataset.lamp === 'lane') {
      // A race lane brightens as its answer gets written.
      const glow = 0.16 + 0.84 * Number(el.dataset.progress || 0);
      for (let i = 0; i < POINTS; i++) aims.set([glow, glow * 0.95, glow * 0.86], i * 3);
      return;
    }
    const video = Array.from(el.querySelectorAll('video')).filter((v) => v.readyState >= 2 && v.style.opacity !== '0').pop();
    if (!video) return;
    try {
      probe.drawImage(video, 0, 0, 32, 32);
    } catch (error) {
      return;
    }
    const pixels = probe.getImageData(0, 0, 32, 32).data;
    const cw = 32 / cols, ch = 32 / rows;
    let total = 0;
    for (let i = 0; i < POINTS; i++) {
      const cx = (i % cols) * cw, cy = Math.floor(i / cols) * ch;
      let r = 0, g = 0, b = 0;
      for (let y = 0; y < ch; y++) {
        for (let x = 0; x < cw; x++) {
          const o = ((cy + y) * 32 + cx + x) * 4;
          r += (pixels[o] / 255) ** 2.2;
          g += (pixels[o + 1] / 255) ** 2.2;
          b += (pixels[o + 2] / 255) ** 2.2;
        }
      }
      const n = cw * ch;
      aims[i * 3] = r / n;
      aims[i * 3 + 1] = g / n;
      aims[i * 3 + 2] = b / n;
      total += (r * 0.3 + g * 0.59 + b * 0.11) / n;
    }
    // Eyes adjust: a dim film still lights the room, a white page doesn't blind it.
    const mean = total / POINTS;
    const gain = Math.pow(0.34 / Math.max(mean, 0.004), 0.72);
    for (let i = 0; i < aims.length; i++) aims[i] = aims[i] * gain + 0.012;
  }

  /* ---------- Moving the screens ---------- */

  const handAt = { x: 0, y: 0, placed: false };
  const hero = document.getElementById('top');
  const about = document.getElementById('about');
  const contact = document.getElementById('contact');
  const ease3 = (t) => t * t * (3 - 2 * t);
  const clamp01 = (t) => Math.min(1, Math.max(0, t));

  // Where the phone may roam: over the words, never over the text people came to read.
  function roamArea() {
    const el = contact.getBoundingClientRect().top < height * 0.55 ? contact : about.getBoundingClientRect().top < height * 0.6 ? about : hero;
    const box = el.querySelector('[data-relief]').getBoundingClientRect();
    return { el, box };
  }

  function moveHand(dt, now) {
    const { el: place, box } = roamArea();
    const w = Math.min(width * 0.2 + 12, height * 0.24) * (place === about ? 0.62 : 1), h = (w * 16) / 9;
    const top = hero.getBoundingClientRect();
    const slot = dock.getBoundingClientRect();
    // 0 in the hand, 1 docked in the first project.
    const docked = place === hero ? ease3(clamp01(-top.top / (top.height * 0.62))) : 0;

    const t = still ? 1.4 : now / 1000;
    const inside = pointer.seen && now - pointer.at < 3200
      && pointer.y > box.top - 60 && pointer.y < box.bottom + 40 && pointer.x > box.left - 60 && pointer.x < box.right + 60;
    // With nobody holding it, it drifts across the words by itself.
    const tx = inside ? pointer.x : box.left + box.width * (0.5 + 0.4 * Math.sin(t * 0.42 + 0.6));
    const ty = inside ? pointer.y : box.top + box.height * (0.5 + 0.2 * Math.sin(t * 0.63 + 1.1));
    if (!handAt.placed) Object.assign(handAt, { x: still ? tx : width * 1.15, y: ty, placed: true });
    const pull = still ? 1 : 1 - Math.exp(-dt * (inside ? 9 : 2.2));
    handAt.x += (tx - handAt.x) * pull;
    handAt.y += (ty - handAt.y) * pull;

    const cx = handAt.x + (slot.left + slot.width / 2 - handAt.x) * docked;
    const cy = handAt.y + (slot.top + slot.height / 2 - handAt.y) * docked;
    const hw = w + (slot.width - w) * docked, hh = h + (slot.height - h) * docked;
    hand.style.width = hw + 'px';
    hand.style.height = hh + 'px';
    hand.style.transform = `translate(${cx - hw / 2}px, ${cy - hh / 2}px)`;
    hand.dataset.reel = docked < 0.45 ? 'on' : 'off';
  }

  // Docked screens lean towards the pointer, and follow it exactly while dragged.
  function moveScreen(lamp, dt) {
    const { el, lean, drag } = lamp;
    if (el === hand || el.dataset.lamp === 'lane') return;
    let tx = 0, ty = 0;
    if (drag) {
      tx = drag.x;
      ty = drag.y;
    } else if (pointer.seen && !still) {
      const box = el.parentElement.getBoundingClientRect();
      tx = Math.max(-1, Math.min(1, (pointer.x - box.left - box.width / 2) / width)) * 70;
      ty = Math.max(-1, Math.min(1, (pointer.y - box.top - box.height / 2) / height)) * 50;
    }
    const stiff = drag ? 420 : 60, damp = drag ? 38 : 11;
    lean.vx += ((tx - lean.x) * stiff - lean.vx * damp) * dt;
    lean.vy += ((ty - lean.y) * stiff - lean.vy * damp) * dt;
    lean.x += lean.vx * dt;
    lean.y += lean.vy * dt;
    el.style.transform = `translate(${lean.x.toFixed(2)}px, ${lean.y.toFixed(2)}px)`;
  }

  /* ---------- Shader ---------- */

  const FRAGMENT = `#version 300 es
    precision highp float;
    precision highp sampler2D;
    uniform vec2 uSize; // CSS px
    uniform float uScale; // canvas px per CSS px
    uniform float uTime;
    uniform sampler2D uFieldA, uFieldB;
    uniform vec4 uRectA, uRectB; // left, top, width, height on screen, CSS px
    uniform vec3 uTintA, uTintB;
    uniform int uLamps;
    uniform vec4 uLamp[${MAX_LAMPS}]; // centre x, y, z, reach
    uniform vec3 uPoint[${MAX_LAMPS * POINTS}];
    uniform vec3 uColor[${MAX_LAMPS * POINTS}];
    uniform float uDepth, uBevel; // how thick the letters are, and how wide their lit edge is
    out vec4 outColor;

    float hash(vec2 p) {
      p = fract(p * vec2(123.34, 456.21));
      p += dot(p, p + 45.32);
      return fract(p.x * p.y);
    }
    float noise(vec2 p) {
      vec2 i = floor(p), f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
    }
    // Height of the letters over the wall.
    float tall(vec2 p) {
      vec2 a = (p - uRectA.xy) / uRectA.zw, b = (p - uRectB.xy) / uRectB.zw;
      float d = -50.0;
      if (a.y > 0.0 && a.y < 1.0 && a.x > 0.0 && a.x < 1.0) d = texture(uFieldA, a).r;
      if (b.y > 0.0 && b.y < 1.0 && b.x > 0.0 && b.x < 1.0) d = max(d, texture(uFieldB, b).r);
      float edge = 1.0 - clamp(d / uBevel, 0.0, 1.0);
      return d <= 0.0 ? 0.0 : uDepth * sqrt(max(0.0, 1.0 - edge * edge));
    }
    float plaster(vec2 p) {
      return noise(p * 0.013) * 2.6 + noise(p * 0.45) * 0.16;
    }

    void main() {
      vec2 p = vec2(gl_FragCoord.x, uSize.y * uScale - gl_FragCoord.y) / uScale;
      vec2 wallP = p - vec2(0.0, uRectA.y); // the wall scrolls with the page
      float h = tall(p);
      float e = 1.1;
      vec2 slope = vec2(tall(p + vec2(e, 0)) - tall(p - vec2(e, 0)), tall(p + vec2(0, e)) - tall(p - vec2(0, e))) / (2.0 * e);
      float raised = smoothstep(0.0, 0.9, h);
      vec2 rough = vec2(plaster(wallP + vec2(1.5, 0)) - plaster(wallP - vec2(1.5, 0)), plaster(wallP + vec2(0, 1.5)) - plaster(wallP - vec2(0, 1.5))) / 3.0;
      vec3 n = normalize(vec3(-slope - rough * mix(1.0, 0.16, raised), 1.0));
      bool inB = p.y > uRectB.y && p.y < uRectB.y + uRectB.w;
      vec3 tint = mix(vec3(1.0), inB ? uTintB : uTintA, raised);
      float grain = hash(gl_FragCoord.xy + fract(uTime) * 61.0);

      vec3 lit = vec3(0.0);
      vec3 at = vec3(p, h);
      for (int l = 0; l < uLamps; l++) {
        vec4 lamp = uLamp[l];
        vec2 to = lamp.xy - p;
        float away = length(to);
        if (away > lamp.w * 5.0) continue;
        // Shadow: is anything taller than the line from here to the lamp?
        float clear = 1.0;
        float reach = min(away, 300.0);
        vec2 dir = to / max(away, 1.0);
        float climb = (lamp.z - h) / max(away, 1.0);
        for (int i = 0; i < 18; i++) {
          float t = (float(i) + grain) / 18.0;
          t = t * t * reach + 4.0;
          float over = tall(p + dir * t) - (h + climb * t) - 1.2;
          clear = min(clear, 1.0 - over / (1.0 + t * 0.09));
        }
        clear = clamp(clear, 0.0, 1.0);
        vec3 diffuse = vec3(0.0), shine = vec3(0.0);
        for (int i = 0; i < ${POINTS}; i++) {
          int k = l * ${POINTS} + i;
          vec3 ray = uPoint[k] - at;
          float r = length(ray);
          ray /= r;
          float fall = 1.0 / (1.0 + pow(r / lamp.w, 2.0) * 5.0);
          float facing = max(dot(n, ray), 0.0);
          diffuse += uColor[k] * facing * fall;
          float glint = pow(max(dot(n, normalize(ray + vec3(0, 0, 1))), 0.0), 30.0);
          shine += uColor[k] * glint * fall;
        }
        lit += (diffuse * mix(0.05, 0.2, raised) * tint + shine * mix(0.02, 1.6, raised) * mix(vec3(1.0), tint, 0.6)) * mix(0.03, 1.0, clear);
      }
      // A trace of light from nowhere, so a word is never wholly lost.
      lit += tint * raised * 0.0032 * (0.5 + 0.9 * max(dot(n, normalize(vec3(-0.5, -0.7, 0.5))), 0.0));

      vec3 c = 1.0 - exp(-lit * 2.1);
      c = pow(c, vec3(1.0 / 2.2));
      c += (grain - 0.5) * 0.016 * smoothstep(0.0, 0.12, c.r + c.g + c.b);
      outColor = vec4(c, 1.0);
    }`;

  function compile(type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
    return shader;
  }

  const program = gl.createProgram();
  gl.attachShader(program, compile(gl.VERTEX_SHADER, `#version 300 es
    void main() {
      vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
      gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
    }`));
  gl.attachShader(program, compile(gl.FRAGMENT_SHADER, FRAGMENT));
  gl.linkProgram(program);
  gl.useProgram(program);
  const uniform = {};
  ['uSize', 'uScale', 'uTime', 'uFieldA', 'uFieldB', 'uRectA', 'uRectB', 'uTintA', 'uTintB', 'uLamps', 'uLamp', 'uPoint', 'uColor', 'uDepth', 'uBevel']
    .forEach((name) => { uniform[name] = gl.getUniformLocation(program, name); });
  gl.uniform1i(uniform.uFieldA, 0);
  gl.uniform1i(uniform.uFieldB, 1);

  const lampData = new Float32Array(MAX_LAMPS * 4);
  const pointData = new Float32Array(MAX_LAMPS * POINTS * 3);
  const colorData = new Float32Array(MAX_LAMPS * POINTS * 3);
  const NOWHERE = [0, -99999, 1, 1];

  function draw(now, dt) {
    // The two reliefs nearest the middle of the screen; more never fit.
    const seen = reliefs
      .map((relief) => ({ relief, box: relief.el.getBoundingClientRect() }))
      .filter(({ box }) => box.bottom > -PAD * 6 && box.top < height + PAD * 6)
      .sort((a, b) => Math.abs(a.box.top + a.box.height / 2 - height / 2) - Math.abs(b.box.top + b.box.height / 2 - height / 2))
      .slice(0, 2);
    ['A', 'B'].forEach((slot, i) => {
      const item = seen[i];
      gl.activeTexture(gl.TEXTURE0 + i); // first: building a relief binds its texture here
      if (item && !item.relief.built) buildRelief(item.relief);
      gl.bindTexture(gl.TEXTURE_2D, item ? item.relief.texture : reliefs[0].texture);
      const box = item && item.box;
      gl.uniform4fv(uniform['uRect' + slot], box ? [box.left - PAD, box.top - PAD, box.width + PAD * 2, box.height + PAD * 2] : NOWHERE);
      gl.uniform3fv(uniform['uTint' + slot], item ? item.relief.tint : [1, 1, 1]);
    });

    const ease = still ? 1 : 1 - Math.exp(-dt * 7);
    const near = [];
    for (const lamp of lamps) {
      moveScreen(lamp, dt);
      const rect = lamp.el.getBoundingClientRect();
      const cy = rect.top + rect.height / 2;
      if (!rect.width || cy < -height * 0.6 || cy > height * 1.6) continue;
      readLamp(lamp, rect, now);
      for (let i = 0; i < lamp.colors.length; i++) lamp.colors[i] += (lamp.aims[i] - lamp.colors[i]) * ease;
      near.push({ lamp, rect, distance: Math.abs(cy - height / 2) });
    }
    near.sort((a, b) => a.distance - b.distance).length = Math.min(near.length, MAX_LAMPS);
    near.forEach(({ lamp, rect }, l) => {
      const cols = wide(rect) ? 4 : 2, rows = POINTS / cols;
      const reach = 130 * Math.min(1, width / 1000) + Math.sqrt(rect.width * rect.height) * 0.62;
      lampData.set([rect.left + rect.width / 2, rect.top + rect.height / 2, LAMP_Z, reach], l * 4);
      for (let i = 0; i < POINTS; i++) {
        const o = (l * POINTS + i) * 3;
        pointData[o] = rect.left + rect.width * (((i % cols) + 0.5) / cols);
        pointData[o + 1] = rect.top + rect.height * ((Math.floor(i / cols) + 0.5) / rows);
        pointData[o + 2] = LAMP_Z;
        colorData[o] = lamp.colors[i * 3];
        colorData[o + 1] = lamp.colors[i * 3 + 1];
        colorData[o + 2] = lamp.colors[i * 3 + 2];
      }
    });
    gl.uniform2f(uniform.uSize, width, height);
    gl.uniform1f(uniform.uScale, scale);
    gl.uniform1f(uniform.uTime, still ? 0 : now / 1000);
    gl.uniform1i(uniform.uLamps, near.length);
    gl.uniform1f(uniform.uDepth, Math.max(10, Math.min(38, width * 0.026)));
    gl.uniform1f(uniform.uBevel, Math.max(2.2, Math.min(5.5, width * 0.0036)));
    gl.uniform4fv(uniform.uLamp, lampData);
    gl.uniform3fv(uniform.uPoint, pointData);
    gl.uniform3fv(uniform.uColor, colorData);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /* ---------- Running ---------- */

  function resize() {
    width = root.clientWidth;
    height = window.innerHeight;
    scale = Math.min(window.devicePixelRatio || 1, 2) * quality;
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    scale = canvas.width / width;
    gl.viewport(0, 0, canvas.width, canvas.height);
  }

  // Drops the resolution a step when frames run long, so slower machines stay smooth.
  let slow = 0, frames = 0;
  function watchPace(dt) {
    if (++frames < 60) return;
    slow = slow * 0.95 + (dt > 0.021 ? 1 : 0) * 0.05;
    if (slow > 0.5 && quality > 0.5) {
      quality *= 0.8;
      slow = 0;
      frames = 0;
      resize();
    }
  }

  function frame(now) {
    rafId = requestAnimationFrame(frame);
    const gap = (now - last) / 1000;
    last = now;
    watchPace(gap);
    const dt = Math.min(0.033, gap);
    moveHand(dt, now);
    draw(now, dt);
  }

  function drawStill() {
    moveHand(0.03, performance.now());
    lamps.forEach((lamp) => { lamp.readAt = 0; });
    draw(1000, 0.03);
  }

  function updateRunState() {
    const run = !document.hidden && !document.body.classList.contains('detail-open');
    if (still) {
      if (run) drawStill();
    } else if (run && !rafId) {
      last = performance.now();
      rafId = requestAnimationFrame(frame);
    } else if (!run && rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  }

  function watchDrags() {
    lamps.forEach((lamp) => {
      const { el } = lamp;
      if (el === hand || el.dataset.lamp === 'lane') return;
      let moved = false;
      el.addEventListener('pointerdown', (event) => {
        if (event.pointerType !== 'mouse' || event.button) return;
        event.preventDefault();
        el.setPointerCapture(event.pointerId);
        moved = false;
        lamp.drag = { x: lamp.lean.x, y: lamp.lean.y, fromX: event.clientX - lamp.lean.x, fromY: event.clientY - lamp.lean.y };
      });
      el.addEventListener('pointermove', (event) => {
        if (!lamp.drag) return;
        lamp.drag.x = event.clientX - lamp.drag.fromX;
        lamp.drag.y = event.clientY - lamp.drag.fromY;
        if (Math.hypot(event.movementX, event.movementY) > 1) moved = true;
      });
      const drop = () => { lamp.drag = null; };
      el.addEventListener('pointerup', drop);
      el.addEventListener('pointercancel', drop);
      // A drag is not a click on the case study.
      el.addEventListener('click', (event) => {
        if (!moved) return;
        event.preventDefault();
        event.stopPropagation();
      }, true);
    });
  }

  async function start() {
    const names = new Set(Array.from(document.querySelectorAll('[data-relief]'), (el) => {
      const style = getComputedStyle(el);
      return `${style.fontWeight} 100px ${style.fontFamily}`;
    }));
    await Promise.race([
      Promise.all(Array.from(names, (name) => document.fonts.load(name).catch(() => {}))),
      new Promise((resolve) => setTimeout(resolve, 2500))
    ]);
    root.classList.add('has-room');
    resize();
    reliefs = Array.from(document.querySelectorAll('[data-relief]'), (el) => ({
      el, tint: (el.dataset.tint || '1 1 1').split(' ').map(Number), texture: null, built: false
    }));
    lamps = Array.from(document.querySelectorAll('[data-lamp]'), makeLamp);
    buildRelief(reliefs[0]);
    watchDrags();

    window.addEventListener('pointermove', (event) => {
      if (event.pointerType !== 'mouse' && window.scrollY > height) return;
      Object.assign(pointer, { x: event.clientX, y: event.clientY, at: performance.now(), seen: true });
    }, { passive: true });

    let timer = 0;
    window.addEventListener('resize', () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const reshaped = root.clientWidth !== width;
        resize();
        if (reshaped || !/Mobi/.test(navigator.userAgent)) reliefs.forEach((relief) => { relief.built = false; });
        if (still) drawStill();
      }, 120);
    }, { passive: true });
    if (still) {
      window.addEventListener('scroll', () => requestAnimationFrame(drawStill), { passive: true });
      document.querySelectorAll('video').forEach((video) => video.addEventListener('loadeddata', drawStill));
    }
    document.addEventListener('visibilitychange', updateRunState);
    new MutationObserver(updateRunState).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    updateRunState();
  }

  start();
})();
