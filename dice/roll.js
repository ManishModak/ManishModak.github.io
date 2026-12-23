/**
 * The front door. A black die is thrown; its top face picks which design of the site you
 * get. Its pips are windows: the camera dives through one of them into that design.
 *
 * The die is one ray-marched rounded cube on a glossy floor. Its resting height comes from
 * its tilt, so it really does roll on its edges and never sinks into the floor.
 *
 * Links to a case study (#detail/<id>) skip the throw, as do reduced motion and browsers
 * without WebGL2: they go straight to a design.
 */
(function () {
  'use strict';

  const STYLES = window.SITE_STYLES;
  const canvas = document.getElementById('die');
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const ROLL = 1.7, REST = 0.35, DIVE = 0.95; // seconds

  /* ---------- Which design ---------- */

  function pick() {
    let last = '';
    try { last = localStorage.getItem('site-style') || ''; } catch (error) { /* private mode */ }
    const fresh = STYLES.filter((style) => style.id !== last);
    return fresh[Math.floor(Math.random() * fresh.length)];
  }

  const chosen = pick();
  const url = `${chosen.id}/${window.location.hash}`;
  let left = false;

  function enter() {
    if (left) return;
    left = true;
    try { localStorage.setItem('site-style', chosen.id); } catch (error) { /* private mode */ }
    window.location.replace(url);
  }

  const gl = !still && !window.location.hash.startsWith('#detail/')
    && canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'high-performance' });
  if (!gl) {
    enter();
    return;
  }

  // Load the design behind the die while it rolls: the whole page where the browser can
  // prepare one, otherwise its scripts, styles and fonts.
  function loadAhead() {
    if (HTMLScriptElement.supports && HTMLScriptElement.supports('speculationrules')) {
      const rules = document.createElement('script');
      rules.type = 'speculationrules';
      rules.textContent = JSON.stringify({ prerender: [{ urls: [url], eagerness: 'immediate' }] });
      document.head.append(rules);
    }
    fetch(url).then((response) => response.text()).then((html) => {
      const page = new DOMParser().parseFromString(html, 'text/html');
      page.querySelectorAll('script[src], link[rel="stylesheet"], link[rel="modulepreload"], link[as="font"]').forEach((node) => {
        const file = node.getAttribute('src') || node.getAttribute('href');
        const link = document.createElement('link');
        link.rel = 'preload';
        link.as = node.as || (node.rel === 'stylesheet' ? 'style' : 'script');
        if (link.as === 'font' || node.type === 'module' || node.rel === 'modulepreload') link.crossOrigin = 'anonymous';
        link.href = new URL(file, new URL(url, window.location.href)).href;
        document.head.append(link);
      });
    }).catch(() => {}); // it will load on arrival instead
  }
  loadAhead();

  const skip = document.getElementById('skip');
  skip.addEventListener('click', enter);
  window.addEventListener('keydown', (event) => { if (event.key === 'Escape') enter(); });

  /* ---------- The throw ---------- */

  // Matrices are arrays of three columns.
  const mul = (a, b) => b.map((c) => [0, 1, 2].map((r) => a[0][r] * c[0] + a[1][r] * c[1] + a[2][r] * c[2]));
  function spin([x, y, z], angle) {
    const c = Math.cos(angle), s = Math.sin(angle), k = 1 - c;
    return [
      [c + x * x * k, y * x * k + z * s, z * x * k - y * s],
      [x * y * k - z * s, c + y * y * k, z * y * k + x * s],
      [x * z * k + y * s, y * z * k - x * s, c + z * z * k]
    ];
  }

  // Opposite faces add up to seven, as on a real die. Each turns its own face to the top.
  const UP = {
    1: spin([1, 0, 0], 0),
    6: spin([1, 0, 0], Math.PI),
    2: spin([1, 0, 0], -Math.PI / 2),
    5: spin([1, 0, 0], Math.PI / 2),
    3: spin([0, 0, 1], Math.PI / 2),
    4: spin([0, 0, 1], -Math.PI / 2)
  };
  const ROUND = 0.2; // corner radius; the die is 2 across
  const from = Math.random() < 0.5 ? -1 : 1;
  const heading = [-from * 0.93, 0, 0.36]; // the way it travels, along the floor
  const axle = [heading[2], 0, -heading[0]].map((x) => x / Math.hypot(...heading));
  const DISTANCE = 9.5;
  const TURNS = 6; // quarter turns
  const settle = spin([0, 1, 0], (Math.random() - 0.5) * 0.7);
  const atRest = mul(settle, UP[chosen.pips]);

  function throwAt(seconds) {
    const u = Math.min(1, seconds / ROLL);
    const togo = Math.pow(1 - u, 1.9);
    // It loses speed on every edge: the turns come to a stop face down, never on a corner.
    const quarter = togo * TURNS, whole = Math.floor(quarter), part = quarter - whole;
    const tip = part * part * (3 - 2 * part);
    const turned = (whole + part + (tip - part) * Math.min(1, u * 1.15)) * (Math.PI / 2);
    const turn = mul(spin([0, 1, 0], togo * 1.6 * from), mul(spin(axle, -turned), atRest));
    // Lowest corner on the floor, plus the first bounces.
    const tall = (Math.abs(turn[0][1]) + Math.abs(turn[1][1]) + Math.abs(turn[2][1])) * (1 - ROUND) + ROUND;
    const hop = Math.abs(Math.cos(u * Math.PI * 2.5)) * Math.pow(1 - u, 2.6) * 4.6;
    return { turn, at: [-heading[0] * DISTANCE * togo, tall + hop, -heading[2] * DISTANCE * togo] };
  }

  /* ---------- Picture ---------- */

  const FRAGMENT = `#version 300 es
    precision highp float;
    uniform vec2 uSize;
    uniform vec3 uEye, uRight, uUp, uAhead;
    uniform float uLens; // tan of half the vertical view angle
    uniform mat3 uTurn; // die to world
    uniform vec3 uAt;
    uniform vec3 uGlow[7]; // colour of each face's pips
    uniform sampler2D uView; // the design behind the top face
    uniform vec2 uViewFit;
    uniform float uOpen; // 0 pips glow, 1 the top face's pips are windows
    uniform int uTop;
    uniform float uLight; // fades the room in
    out vec4 outColor;

    const float R = ${ROUND.toFixed(2)};

    float hash(vec2 p) {
      p = fract(p * vec2(123.34, 456.21));
      p += dot(p, p + 45.32);
      return fract(p.x * p.y);
    }
    // Which face a point on the die is on, and where on it.
    int faceAt(vec3 p, out vec2 q) {
      vec3 a = abs(p);
      if (a.y > a.x && a.y > a.z) { q = p.xz; return p.y > 0.0 ? 1 : 6; }
      if (a.z > a.x) { q = p.xy; return p.z > 0.0 ? 2 : 5; }
      q = p.zy;
      return p.x > 0.0 ? 3 : 4;
    }
    // Distance to the edge of the nearest pip: negative inside one.
    float pips(int face, vec2 q) {
      const float S = 0.48;
      float r = face == 1 ? 0.3 : 0.185, d = 9.0;
      if (face == 1 || face == 3 || face == 5) d = length(q);
      if (face >= 2) d = min(d, min(length(q - S), length(q + S)));
      if (face >= 4) d = min(d, min(length(q - vec2(S, -S)), length(q + vec2(S, -S))));
      if (face == 6) d = min(d, min(length(q - vec2(0, S)), length(q + vec2(0, S))));
      return d - r;
    }
    float die(vec3 p) {
      vec3 q = abs(p) - (1.0 - R);
      float d = length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0) - R;
      if (d > 0.12) return d;
      vec2 f;
      int face = faceAt(p, f);
      return d + 0.045 * smoothstep(0.03, -0.05, pips(face, f)); // pips are dished
    }
    // Ray against the die, in the die's own space. Returns distance or -1.
    float hit(vec3 o, vec3 d) {
      float b = dot(o, d), c = dot(o, o) - 2.75, h = b * b - c;
      if (h < 0.0) return -1.0;
      h = sqrt(h);
      float t = max(-b - h, 0.0), end = -b + h;
      for (int i = 0; i < 72; i++) {
        float s = die(o + d * t);
        if (s < 0.0008) return t;
        t += s * 0.9;
        if (t > end) return -1.0;
      }
      return t;
    }
    vec3 facing(vec3 p) {
      vec2 e = vec2(0.002, -0.002);
      return normalize(e.xyy * die(p + e.xyy) + e.yyx * die(p + e.yyx) + e.yxy * die(p + e.yxy) + e.xxx * die(p + e.xxx));
    }
    // A long softbox overhead and a strip behind: enough to draw the edges.
    vec3 studio(vec3 d) {
      float over = smoothstep(0.72, 0.98, d.y) * 0.16;
      float strip = smoothstep(0.16, 0.0, abs(d.y - 0.34)) * smoothstep(0.1, -0.9, d.z) * 1.5;
      float side = smoothstep(0.75, 1.0, abs(d.x)) * smoothstep(0.7, 0.1, abs(d.y)) * 0.35;
      return vec3(1.0, 0.97, 0.93) * (over + strip + side);
    }
    vec3 dieColor(vec3 p, vec3 d, vec2 screen, bool direct) {
      vec3 n = facing(p);
      vec2 f;
      int face = faceAt(p, f);
      float e = pips(face, f);
      float rim = pow(1.0 - max(dot(-d, n), 0.0), 4.0);
      vec3 c = studio(uTurn * reflect(d, n)) * (0.1 + 0.9 * rim) + 0.004;
      float aa = 0.006;
      vec3 pip = uGlow[face] * (0.75 + 0.35 * smoothstep(0.0, -0.2, e));
      if (direct && face == uTop) {
        vec3 view = texture(uView, (screen - 0.5) * uViewFit + 0.5).rgb;
        pip = mix(pip, pow(view, vec3(2.2)), uOpen);
      }
      c += uGlow[face] * exp(-max(e, 0.0) * 14.0) * 0.1 * (face == uTop ? 1.0 - uOpen : 1.0);
      return mix(pip, c, smoothstep(-aa, aa, e));
    }
    void main() {
      vec2 screen = gl_FragCoord.xy / uSize;
      vec2 s = (gl_FragCoord.xy * 2.0 - uSize) / uSize.y * uLens;
      vec3 d = normalize(uAhead + uRight * s.x + uUp * s.y);
      vec3 o = (uEye - uAt) * uTurn, od = d * uTurn; // times the transpose: world to die
      vec3 c = vec3(0.0);
      float t = hit(o, od);
      if (t >= 0.0) c = dieColor(o + od * t, od, screen, true);
      else if (d.y < -0.001) {
        vec3 p = uEye - d * (uEye.y / d.y);
        // Light from the pips pools on the floor.
        for (int f = 1; f <= 6; f++) {
          vec3 n = f == 1 ? vec3(0, 1, 0) : f == 6 ? vec3(0, -1, 0) : f == 2 ? vec3(0, 0, 1) : f == 5 ? vec3(0, 0, -1) : f == 3 ? vec3(1, 0, 0) : vec3(-1, 0, 0);
          vec3 w = uTurn * n, to = p - (uAt + w);
          float r2 = dot(to, to);
          c += uGlow[f] * max(dot(w, to / sqrt(r2)), 0.0) * (0.35 + 0.1 * float(f)) * 0.065 / (0.08 + r2);
        }
        c *= smoothstep(-0.05, 0.7, length(p.xz - uAt.xz) - 0.7 + uAt.y * 0.3);
        // And the floor is polished.
        vec3 up = normalize(vec3(d.x, -d.y, d.z) + (vec3(hash(gl_FragCoord.xy), 0.5, hash(gl_FragCoord.yx + 7.0)) - 0.5) * 0.035);
        vec3 ro = (p - uAt) * uTurn, rd = up * uTurn;
        float rt = hit(ro, rd);
        float shine = 0.05 + 0.5 * pow(1.0 - max(-d.y, 0.0), 4.0);
        if (rt >= 0.0) c += dieColor(ro + rd * rt, rd, screen, false) * shine * exp(-rt * 0.25);
        c += vec3(1.0, 0.97, 0.93) * 0.0035 * exp(-dot(p.xz, p.xz) * 0.02);
      }
      c *= uLight;
      c = mix(1.0 - exp(-c * 1.25), c, uOpen);
      c = pow(max(c, 0.0), vec3(1.0 / 2.2));
      c += (hash(gl_FragCoord.xy + uLight * 91.0) - 0.5) * 0.008 * (1.0 - uOpen);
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
  try {
    gl.attachShader(program, compile(gl.VERTEX_SHADER, `#version 300 es
      void main() {
        gl_Position = vec4(vec2((gl_VertexID << 1) & 2, gl_VertexID & 2) * 2.0 - 1.0, 0.0, 1.0);
      }`));
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, FRAGMENT));
  } catch (error) {
    enter();
    throw error;
  }
  gl.linkProgram(program);
  gl.useProgram(program);
  const at = (name) => gl.getUniformLocation(program, name);
  const uniform = Object.fromEntries(['uSize', 'uEye', 'uRight', 'uUp', 'uAhead', 'uLens', 'uTurn', 'uAt', 'uGlow', 'uViewFit', 'uOpen', 'uTop', 'uLight']
    .map((name) => [name, at(name)]));

  const glow = new Float32Array(21).fill(0.6);
  STYLES.forEach(({ pips, glow: color }) => glow.set(color, pips * 3));
  gl.uniform3fv(uniform.uGlow, glow);
  gl.uniform1i(uniform.uTop, chosen.pips);

  // The design as it will look on arrival, black until it loads.
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
  const view = new Image();
  view.onload = () => {
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, view);
    [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]
      .forEach(([key, value]) => gl.texParameteri(gl.TEXTURE_2D, key, value));
    fitView();
  };

  let width = 0, height = 0, quality = 1, viewFit = [1, 1];
  function fitView() {
    if (!view.naturalWidth) return;
    const mine = width / height, its = view.naturalWidth / view.naturalHeight;
    viewFit = [mine < its ? mine / its : 1, mine < its ? 1 : its / mine];
  }
  function resize() {
    const scale = Math.min((window.devicePixelRatio || 1) * 1.4, 2) * quality;
    width = canvas.width = Math.round(window.innerWidth * scale);
    height = canvas.height = Math.round(window.innerHeight * scale);
    gl.viewport(0, 0, width, height);
    fitView();
  }
  window.addEventListener('resize', resize);
  resize();
  view.src = `dice/${chosen.id}-${width > height ? 'wide' : 'tall'}.webp`;

  /* ---------- Camera ---------- */

  const norm = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const mix = (a, b, k) => a.map((x, i) => x + (b[i] - x) * k);
  const smooth = (k) => k * k * (3 - 2 * k);
  const clamp01 = (k) => Math.min(1, Math.max(0, k));

  // The pip the camera goes through: the middle one, or a corner when there is none.
  const corner = {
    1: [0, 1, 0], 2: [0.48, 0.48, 1], 3: [1, 0, 0], 4: [-1, 0.48, 0.48], 5: [0, 0, -1], 6: [0.48, -1, 0.48]
  }[chosen.pips];
  const door = mul(atRest, [corner])[0];
  door[1] = 2; // the top face

  function draw(seconds) {
    const { turn, at: where } = throwAt(seconds);
    const dive = clamp01((seconds - ROLL - REST) / DIVE);
    if (dive > 0) skip.classList.add('is-gone');
    const over = smooth(clamp01(dive * 1.5)); // swings above the pip first, then falls into it
    const wide = Math.min(1, width / height / 1.5);
    const far = 12 / (0.45 + 0.55 * wide);
    const lean = 0.62 + 0.94 * over; // angle above the floor
    const drop = Math.pow(dive, 2.4);
    const reach = Math.exp(Math.log(far) * (1 - drop) + Math.log(0.05) * drop);
    const target = mix([0, 0.75, 0], door, over);
    const look = [0, -Math.sin(lean), -Math.cos(lean)];
    const eye = target.map((x, i) => x - look[i] * reach);
    const right = norm(cross(look, [0, 1, -0.001 - over]));
    const upward = cross(right, look);
    gl.uniform2f(uniform.uSize, width, height);
    gl.uniform3fv(uniform.uEye, eye);
    gl.uniform3fv(uniform.uAhead, look);
    gl.uniform3fv(uniform.uRight, right);
    gl.uniform3fv(uniform.uUp, upward);
    gl.uniform1f(uniform.uLens, 0.3);
    gl.uniformMatrix3fv(uniform.uTurn, false, turn.flat());
    gl.uniform3fv(uniform.uAt, where);
    // The view settles as the camera nears it; .style-opening in switch.css takes over at 1.08.
    const zoom = 1.6 - 0.52 * dive;
    gl.uniform2f(uniform.uViewFit, viewFit[0] / zoom, viewFit[1] / zoom);
    gl.uniform1f(uniform.uOpen, smooth(clamp01((dive - 0.25) / 0.5)));
    gl.uniform1f(uniform.uLight, smooth(clamp01(seconds / 0.25)));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  let clock = 0, last = 0, slow = 0;
  function frame(now) {
    const gap = last ? (now - last) / 1000 : 0;
    last = now;
    // Two long frames in a row: draw fewer pixels.
    slow = gap > 0.026 ? slow + 1 : 0;
    if (slow > 2 && quality > 0.4) {
      quality *= 0.7;
      slow = 0;
      resize();
    }
    clock += Math.min(0.05, gap);
    draw(clock);
    if (clock >= ROLL + REST + DIVE) enter();
    else if (!left) requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  // Coming back with the browser's Back button throws it again.
  window.addEventListener('pageshow', (event) => { if (event.persisted) window.location.reload(); });
})();
