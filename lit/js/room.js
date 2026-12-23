/**
 * The room: a black wall with the big words standing out of it, lit only by the screens
 * on the page. Each [data-lamp] (a clip, or a lane of the MobileSpec race) gives off a few
 * coloured points of light that change with its picture (js/light.js), so the room takes on
 * the colours of whatever is playing.
 *
 * Each [data-relief] element is drawn once and turned into a distance field by a worker
 * (js/carve.js): how far each pixel is from the edge of its letter. That makes the letters
 * thick black slabs whose edges catch the light. The shader walks their height towards each
 * lamp for the shadows.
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
  const hand = document.getElementById('hand'); // the phone
  const dock = document.getElementById('dock');
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const MAX_LAMPS = 4;
  const POINTS = 8; // light points per lamp, in a grid that suits its shape
  const PAD = 48; // px of wall around a relief, so its shadows and edges have room
  const LAMP_Z = 74; // px the screens float above the wall

  const pointer = { x: 0, y: 0, at: -1e9, seen: false };
  let gl = null, width = 0, height = 0, scale = 1, quality = 1;
  let reliefs = [], lamps = [];
  let rafId = 0, last = 0, clock = 0; // clock: ms the room has been running

  // No lighting: the words stay text and the first project's film goes straight into its place.
  function plainPage() {
    if (root.classList.contains('no-room')) return;
    root.classList.add('no-room');
    root.classList.remove('waking');
    const film = hand.querySelector('[data-film]');
    film.controls = true;
    dock.append(film);
  }

  function resize() {
    width = root.clientWidth;
    height = window.innerHeight;
    canvas.width = Math.round(width * Math.min(window.devicePixelRatio || 1, 2) * quality);
    canvas.height = Math.round(height * canvas.width / width);
    scale = canvas.width / width;
    if (gl) gl.viewport(0, 0, canvas.width, canvas.height);
  }

  resize(); // before there is a context, which would have to be resized with it
  // Drawing this in software would crawl, so those machines get the plain page as well.
  gl = canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'high-performance', failIfMajorPerformanceCaveat: true });
  if (!gl) {
    plainPage();
    return;
  }

  /* ---------- Reliefs ---------- */

  function drawText(ctx, el, box) {
    const style = getComputedStyle(el);
    ctx.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    if ('letterSpacing' in ctx) ctx.letterSpacing = style.letterSpacing;
    const m = ctx.measureText('Hx');
    el.querySelectorAll('span').forEach((line) => {
      const r = line.getBoundingClientRect();
      const middle = r.top - box.top + r.height / 2;
      const baseline = middle + (m.fontBoundingBoxAscent - m.fontBoundingBoxDescent) / 2;
      ctx.fillText(line.textContent, r.left - box.left, baseline);
    });
  }

  // Four medals on ribbons: his silver, then his bronzes. Their metal is in the shader.
  const MEDALS = 4, MEDAL_PITCH = 2.3; // in radii
  const medalSize = (box) => Math.min(box.width / (MEDAL_PITCH * (MEDALS - 1) + 2), box.height / 3.7);
  function drawMedals(ctx, el, box) {
    const r = medalSize(box), cy = box.height / 2 + r * 0.8;
    for (let i = 0; i < MEDALS; i++) {
      const cx = r + i * r * MEDAL_PITCH;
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

  const isMedals = ({ el }) => el.dataset.relief === 'medals';
  const fromMiddle = (box) => Math.abs(box.top + box.height / 2 - height / 2);
  const sheet = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  let carver = null, carving = null;

  // Hands the worker one relief at a time, the nearest first.
  function carveNext() {
    if (carving) return;
    const [next] = reliefs.filter((relief) => relief.stale)
      .map((relief) => ({ relief, box: relief.el.getBoundingClientRect() }))
      .sort((a, b) => fromMiddle(a.box) - fromMiddle(b.box));
    if (!next) return;
    const { relief, box } = next;
    const detail = width < 700 ? Math.min(2, window.devicePixelRatio || 1) : 1; // small letters need finer edges
    const w = Math.ceil((box.width + PAD * 2) * detail), h = Math.ceil((box.height + PAD * 2) * detail);
    sheet.canvas.width = w; // also clears it
    sheet.canvas.height = h;
    sheet.setTransform(detail, 0, 0, detail, PAD * detail, PAD * detail);
    (isMedals(relief) ? drawMedals : drawText)(sheet, relief.el, box);
    const { data } = sheet.getImageData(0, 0, w, h);
    Object.assign(relief, { stale: false, width: box.width, height: box.height });
    carving = relief;
    carver.postMessage({ pixels: data, w, h, scale: detail }, [data.buffer]);
  }

  function onCarved({ data: { w, h, field } }) {
    const relief = carving;
    carving = null;
    relief.texture = relief.texture || gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, relief.texture);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 2);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, w, h, 0, gl.RED, gl.HALF_FLOAT, field);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    awake();
    if (!uniform) return;
    relief.el.classList.add('is-carved'); // its text turns transparent
    if (still) updateRunState();
    setTimeout(carveNext, 30); // leave room for a frame in between
  }

  function awake() {
    if (!uniform && !startShader()) {
      plainPage();
      return;
    }
    root.classList.remove('waking');
    updateRunState();
  }

  /* ---------- Lamps ---------- */

  // The light each clip gives off, in linear light, from the bytes in js/light.js.
  const { rate, clips } = window.LIT_LIGHT;
  const tracks = {}, LUMA = [0.3, 0.59, 0.11];
  function trackOf(video) {
    const name = video.getAttribute('src').replace('../images/', '');
    if (!tracks[name] && clips[name]) {
      const bytes = atob(clips[name].data);
      const light = Float32Array.from(bytes, (byte) => (byte.charCodeAt(0) / 255) ** 2.2);
      tracks[name] = { cols: clips[name].cols, light, samples: light.length / (POINTS * 3) };
    }
    return tracks[name];
  }

  function makeLamp(el) {
    return {
      el,
      home: el === hand ? dock : el.dataset.lamp === 'lane' ? el : el.parentElement, // stays put while the lamp moves
      videos: Array.from(el.querySelectorAll('video')).reverse(),
      cols: 2,
      colors: new Float32Array(POINTS * 3), // what it gives off now
      aims: new Float32Array(POINTS * 3), // what it is easing towards
      lean: { x: 0, y: 0, vx: 0, vy: 0 },
      drag: null
    };
  }

  function readLamp(lamp) {
    const { aims, el } = lamp;
    if (lamp.home === lamp.el) {
      // A race lane brightens as its answer gets written.
      const glow = 0.16 + 0.84 * Number(el.dataset.progress || 0);
      for (let i = 0; i < POINTS; i++) aims.set([glow, glow * 0.95, glow * 0.86], i * 3);
      return;
    }
    const video = lamp.videos.find((v) => !v.classList.contains('is-off'));
    const track = trackOf(video);
    if (!track || (video.readyState < 2 && !video.poster)) {
      aims.fill(0);
      return;
    }
    lamp.cols = track.cols;
    const { light, samples } = track, at = video.currentTime * rate, size = POINTS * 3;
    const a = (Math.floor(at) % samples) * size, b = ((Math.floor(at) + 1) % samples) * size, k = at % 1;
    let mean = 0;
    for (let i = 0; i < size; i++) {
      aims[i] = light[a + i] + (light[b + i] - light[a + i]) * k;
      mean += aims[i] * LUMA[i % 3] / POINTS;
    }
    // Eyes adjust: a dim film still lights the room, a white page doesn't blind it.
    const gain = Math.pow(0.34 / Math.max(mean, 0.004), 0.72);
    for (let i = 0; i < size; i++) aims[i] = aims[i] * gain + 0.012;
  }

  /* ---------- Moving the screens ---------- */

  const handAt = { x: 0, y: 0, placed: false };
  const hero = document.getElementById('top');
  const about = document.getElementById('about');
  const contact = document.getElementById('contact');
  const ease3 = (t) => t * t * (3 - 2 * t);
  const clamp01 = (t) => Math.min(1, Math.max(0, t));

  // The words the phone may roam over, never the text people came to read.
  const roamOver = new Map([hero, about, contact].map((el) => [el, el.querySelector('[data-relief]')]));
  function roamArea() {
    const el = contact.getBoundingClientRect().top < height * 0.55 ? contact : about.getBoundingClientRect().top < height * 0.6 ? about : hero;
    return { place: el, box: roamOver.get(el).getBoundingClientRect() };
  }

  // Both of these take where things belong, and return where the lamp is now.
  function moveHand(slot, dt, now) {
    const { place, box } = roamArea();
    const w = Math.min(width * 0.2 + 12, height * 0.24) * (place === about ? 0.62 : 1), h = (w * 16) / 9;
    const top = hero.getBoundingClientRect();
    // 0 in the hand, 1 docked in the first project.
    const docked = place === hero ? ease3(clamp01(-top.top / (top.height * 0.62))) : 0;

    const inside = pointer.seen && now - pointer.at < 3200
      && pointer.y > box.top - 60 && pointer.y < box.bottom + 40 && pointer.x > box.left - 60 && pointer.x < box.right + 60;
    // With nobody holding it, it drifts by itself: across his name, and otherwise where the
    // words stay readable (over the top of small ones and of the medals, beside the last line).
    const t = still ? 1.4 : clock / 1000;
    const swayX = Math.sin(t * 0.42 + 0.6), swayY = Math.sin(t * 0.63 + 1.1);
    let x = 0.5 + 0.4 * swayX, y = 0.5 + 0.2 * swayY; // in the words' box
    if (place === about) y = (0.06 * swayY - 0.16) * h / box.height;
    else if (width < 700) y = (0.1 * swayY - 0.56) * h / box.height;
    else if (place === contact) [x, y] = [0.86 + 0.07 * swayX, 0.28 + 0.12 * swayY];
    const tx = inside ? pointer.x : box.left + box.width * x;
    const ty = inside ? pointer.y : box.top + box.height * y;
    if (!handAt.placed) Object.assign(handAt, { x: still ? tx : width * 1.15, y: ty, placed: true });
    const pull = still ? 1 : 1 - Math.exp(-dt * (inside ? 9 : 2.2));
    handAt.x += (tx - handAt.x) * pull;
    handAt.y += (ty - handAt.y) * pull;

    const cx = handAt.x + (slot.left + slot.width / 2 - handAt.x) * docked;
    const cy = handAt.y + (slot.top + slot.height / 2 - handAt.y) * docked;
    const hw = w + (slot.width - w) * docked, hh = h + (slot.height - h) * docked;
    const rect = { left: cx - hw / 2, top: cy - hh / 2, width: hw, height: hh };
    if (hw !== handAt.width) {
      handAt.width = hw;
      hand.style.width = hw + 'px';
      hand.style.height = hh + 'px';
    }
    hand.style.transform = `translate(${rect.left}px, ${rect.top}px)`;
    const reel = docked < 0.45 ? 'on' : 'off';
    if (hand.dataset.reel !== reel) hand.dataset.reel = reel; // js/main.js changes the clip
    return rect;
  }

  // Docked screens lean towards the pointer, and follow it exactly while dragged.
  function moveScreen({ el, lean, drag }, box, dt) {
    let tx = 0, ty = 0;
    if (drag) {
      tx = drag.x;
      ty = drag.y;
    } else if (pointer.seen && !still) {
      tx = Math.max(-1, Math.min(1, (pointer.x - box.left - box.width / 2) / width)) * 70;
      ty = Math.max(-1, Math.min(1, (pointer.y - box.top - box.height / 2) / height)) * 50;
    }
    const stiff = drag ? 420 : 60, damp = drag ? 38 : 11;
    lean.vx += ((tx - lean.x) * stiff - lean.vx * damp) * dt;
    lean.vy += ((ty - lean.y) * stiff - lean.vy * damp) * dt;
    lean.x += lean.vx * dt;
    lean.y += lean.vy * dt;
    el.style.transform = `translate(${lean.x.toFixed(2)}px, ${lean.y.toFixed(2)}px)`;
    return { left: box.left + lean.x, top: box.top + lean.y, width: box.width, height: box.height };
  }

  /* ---------- Shader ---------- */

  const FRAGMENT = `#version 300 es
    precision highp float;
    precision highp sampler2D;
    uniform vec2 uSize; // CSS px
    uniform float uScale; // canvas px per CSS px
    uniform float uTime, uScroll;
    uniform sampler2D uFieldA, uFieldB;
    uniform vec4 uRectA, uRectB; // left, top, width, height on screen, CSS px
    uniform vec3 uMedals; // where silver ends and bronze begins, top, bottom
    uniform int uLamps;
    uniform vec4 uLamp[${MAX_LAMPS}]; // centre x, y, z, reach
    uniform vec3 uPoint[${MAX_LAMPS * POINTS}];
    uniform vec3 uColor[${MAX_LAMPS * POINTS}];
    uniform float uDepth, uBevel; // how thick the letters are, and how wide their lit edge is
    out vec4 outColor;

    const vec3 SILVER = vec3(2.3, 2.3, 2.35), BRONZE = vec3(1.35, 0.72, 0.36);

    float hash(vec2 p) {
      p = fract(p * vec2(123.34, 456.21));
      p += dot(p, p + 45.32);
      return fract(p.x * p.y);
    }
    // Which way smooth noise leans at a point.
    vec2 lean(vec2 p) {
      vec2 i = floor(p), f = fract(p);
      float a = hash(i), b = hash(i + vec2(1, 0)), c = hash(i + vec2(0, 1)), d = hash(i + vec2(1, 1));
      vec2 u = f * f * (3.0 - 2.0 * f);
      return 6.0 * f * (1.0 - f) * vec2(mix(b - a, d - c, u.y), mix(c - a, d - b, u.x));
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
    bool crosses(vec4 rect, vec2 from, vec2 to) {
      return all(lessThan(rect.xy, max(from, to))) && all(greaterThan(rect.xy + rect.zw, min(from, to)));
    }

    void main() {
      vec2 p = vec2(gl_FragCoord.x, uSize.y * uScale - gl_FragCoord.y) / uScale;
      vec2 wall = p + vec2(0.0, uScroll); // the plaster scrolls with the page
      float h = tall(p);
      float e = 1.1;
      vec2 slope = vec2(tall(p + vec2(e, 0)) - tall(p - vec2(e, 0)), tall(p + vec2(0, e)) - tall(p - vec2(0, e))) / (2.0 * e);
      float raised = smoothstep(0.0, 0.9, h);
      vec2 rough = lean(wall * 0.013) * 0.034 + lean(wall * 0.45) * 0.045;
      vec3 n = normalize(vec3(-slope - rough * mix(1.0, 0.16, raised), 1.0));
      vec3 tint = vec3(1.0);
      if (p.y > uMedals.y && p.y < uMedals.z) tint = mix(tint, p.x < uMedals.x ? SILVER : BRONZE, raised);
      float grain = hash(gl_FragCoord.xy + fract(uTime) * 61.0);

      vec3 lit = vec3(0.0);
      vec3 at = vec3(p, h);
      for (int l = 0; l < uLamps; l++) {
        vec4 lamp = uLamp[l];
        vec2 to = lamp.xy - p;
        float away = length(to);
        float near = 1.0 - smoothstep(3.0, 5.0, away / lamp.w); // so its light has no edge
        if (near == 0.0) continue;
        // Shadow: is anything taller than the line from here to the lamp?
        float clear = 1.0;
        float reach = min(away, 300.0);
        vec2 dir = to / max(away, 1.0);
        float climb = (lamp.z - h) / max(away, 1.0);
        vec2 end = p + dir * (reach + 4.0);
        bool blocked = crosses(uRectA, p, end) || crosses(uRectB, p, end);
        for (int i = 0; blocked && i < 18; i++) {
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
        lit += (diffuse * mix(0.05, 0.2, raised) * tint + shine * mix(0.02, 1.6, raised) * mix(vec3(1.0), tint, 0.6)) * mix(0.03, 1.0, clear) * near;
      }
      // A trace of light from nowhere, so a word is never wholly lost.
      lit += tint * raised * 0.0032 * (0.5 + 0.9 * max(dot(n, normalize(vec3(-0.5, -0.7, 0.5))), 0.0));

      vec3 c = 1.0 - exp(-lit * 2.1);
      c = pow(c, vec3(1.0 / 2.2));
      c += (grain - 0.5) * 0.016 * smoothstep(0.0, 0.12, c.r + c.g + c.b);
      outColor = vec4(c, 1.0);
    }`;

  const compile = (type, source) => {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    return shader;
  };

  const program = gl.createProgram();
  gl.attachShader(program, compile(gl.VERTEX_SHADER, `#version 300 es
    void main() {
      vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
      gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
    }`));
  gl.attachShader(program, compile(gl.FRAGMENT_SHADER, FRAGMENT));
  gl.linkProgram(program); // the browser compiles while the first word is carved

  let uniform = null;
  function startShader() {
    // A lost context fails here too, but js/shared.js starts the page again for that.
    if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
      console.warn(gl.getProgramInfoLog(program));
      return false;
    }
    gl.useProgram(program);
    uniform = {};
    ['uSize', 'uScale', 'uTime', 'uScroll', 'uFieldA', 'uFieldB', 'uRectA', 'uRectB', 'uMedals', 'uLamps', 'uLamp', 'uPoint', 'uColor', 'uDepth', 'uBevel']
      .forEach((name) => { uniform[name] = gl.getUniformLocation(program, name); });
    gl.uniform1i(uniform.uFieldA, 0);
    gl.uniform1i(uniform.uFieldB, 1);
    return true;
  }

  const lampData = new Float32Array(MAX_LAMPS * 4);
  const pointData = new Float32Array(MAX_LAMPS * POINTS * 3);
  const colorData = new Float32Array(MAX_LAMPS * POINTS * 3);
  const NOWHERE = [0, -99999, 1, 1];

  function draw(dt, now) {
    const homes = lamps.map((lamp) => lamp.home.getBoundingClientRect()); // all reads before any writes
    // The two reliefs nearest the middle of the screen; more never fit.
    const seen = reliefs
      .filter((relief) => relief.texture)
      .map((relief) => ({ relief, box: relief.el.getBoundingClientRect() }))
      .filter(({ box }) => box.bottom > -PAD * 6 && box.top < height + PAD * 6)
      .sort((a, b) => fromMiddle(a.box) - fromMiddle(b.box))
      .slice(0, 2);
    let medals = NOWHERE;
    ['A', 'B'].forEach((slot, i) => {
      const { relief, box } = seen[i] || {};
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, relief ? relief.texture : null);
      gl.uniform4fv(uniform['uRect' + slot], box ? [box.left - PAD, box.top - PAD, box.width + PAD * 2, box.height + PAD * 2] : NOWHERE);
      if (relief && isMedals(relief)) medals = [box.left + medalSize(box) * (1 + MEDAL_PITCH / 2), box.top, box.bottom];
    });
    gl.uniform3f(uniform.uMedals, medals[0], medals[1], medals[2]);

    const ease = still ? 1 : 1 - Math.exp(-dt * 7);
    const near = [];
    lamps.forEach((lamp, i) => {
      const home = homes[i];
      const rect = lamp.el === hand ? moveHand(home, dt, now) : fromMiddle(home) > height * 1.3 ? home
        : lamp.home === lamp.el ? home : moveScreen(lamp, home, dt);
      const distance = fromMiddle(rect);
      if (distance > height * 1.1) return;
      readLamp(lamp);
      for (let k = 0; k < lamp.colors.length; k++) lamp.colors[k] += (lamp.aims[k] - lamp.colors[k]) * ease;
      near.push({ lamp, rect, distance });
    });
    near.sort((a, b) => a.distance - b.distance).length = Math.min(near.length, MAX_LAMPS);
    near.forEach(({ lamp, rect }, l) => {
      const { cols } = lamp, rows = POINTS / cols;
      const reach = 130 * Math.min(1, width / 1000) + Math.sqrt(rect.width * rect.height) * 0.62;
      lampData.set([rect.left + rect.width / 2, rect.top + rect.height / 2, LAMP_Z, reach], l * 4);
      for (let i = 0; i < POINTS; i++) {
        pointData.set([
          rect.left + rect.width * (((i % cols) + 0.5) / cols),
          rect.top + rect.height * ((Math.floor(i / cols) + 0.5) / rows),
          LAMP_Z
        ], (l * POINTS + i) * 3);
      }
      colorData.set(lamp.colors, l * POINTS * 3);
    });
    gl.uniform2f(uniform.uSize, width, height);
    gl.uniform1f(uniform.uScale, scale);
    gl.uniform1f(uniform.uTime, clock / 1000);
    gl.uniform1f(uniform.uScroll, window.scrollY);
    gl.uniform1i(uniform.uLamps, near.length);
    gl.uniform1f(uniform.uDepth, Math.max(10, Math.min(38, width * 0.026)));
    gl.uniform1f(uniform.uBevel, Math.max(2.2, Math.min(5.5, width * 0.0036)));
    gl.uniform4fv(uniform.uLamp, lampData);
    gl.uniform3fv(uniform.uPoint, pointData);
    gl.uniform3fv(uniform.uColor, colorData);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /* ---------- Running ---------- */

  // Lowers the resolution a step when frames run long, so slower machines stay smooth. If that
  // makes no difference, the browser is what holds the rate down (to save power), so the
  // full picture comes back.
  let frames = 0, spent = 0, slowest = 0, watching = true;
  function watchPace(gap) {
    if (!watching || gap > 0.25) return;
    spent += gap;
    if (++frames < 45) return;
    const mean = spent / frames;
    frames = spent = 0;
    if (mean < 0.021) return;
    slowest = Math.max(slowest, mean);
    if (quality < 0.7 && mean > slowest * 0.92) {
      quality = 1;
      watching = false;
    } else if (quality > 0.5) quality *= 0.8;
    else watching = false;
    resize();
  }

  function frame(now) {
    rafId = requestAnimationFrame(frame);
    const gap = Math.max(0, (now - last) / 1000);
    last = now;
    watchPace(gap);
    const dt = Math.min(0.033, gap);
    clock += dt * 1000;
    draw(dt, now);
  }

  function updateRunState() {
    const run = uniform && !document.hidden && !document.body.classList.contains('detail-open');
    if (still) {
      if (run) draw(0, 0);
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
      if (el === hand || lamp.home === lamp.el) return;
      el.addEventListener('pointerdown', (event) => {
        if (event.pointerType !== 'mouse' || event.button) return;
        event.preventDefault();
        el.setPointerCapture(event.pointerId);
        lamp.drag = { x: lamp.lean.x, y: lamp.lean.y, fromX: event.clientX - lamp.lean.x, fromY: event.clientY - lamp.lean.y };
      });
      el.addEventListener('pointermove', (event) => {
        if (!lamp.drag) return;
        lamp.drag.x = event.clientX - lamp.drag.fromX;
        lamp.drag.y = event.clientY - lamp.drag.fromY;
      });
      const drop = () => { lamp.drag = null; };
      el.addEventListener('pointerup', drop);
      el.addEventListener('pointercancel', drop);
    });
  }

  function onResize() {
    resize();
    reliefs.forEach((relief) => {
      const box = relief.el.getBoundingClientRect();
      if (Math.abs(box.width - relief.width) + Math.abs(box.height - relief.height) > 0.5) relief.stale = true;
    });
    if (carver) carveNext();
    if (still) updateRunState();
  }

  function listen() {
    window.addEventListener('pointermove', (event) => {
      if (event.pointerType !== 'mouse' && window.scrollY > height) return;
      Object.assign(pointer, { x: event.clientX, y: event.clientY, at: performance.now(), seen: true });
    }, { passive: true });

    let timer = 0;
    window.addEventListener('resize', () => {
      clearTimeout(timer);
      timer = setTimeout(onResize, 120);
    }, { passive: true });
    if (still) {
      window.addEventListener('scroll', () => requestAnimationFrame(updateRunState), { passive: true });
      document.querySelectorAll('main video, #hand video').forEach((video) => video.addEventListener('loadeddata', updateRunState));
    }
    document.addEventListener('visibilitychange', updateRunState);
    new MutationObserver(updateRunState).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  }

  // Carves the words once their own typeface is here. Until then, or without it, they are
  // plain text: never slabs in some other face.
  async function carveWords() {
    setTimeout(awake, 1500);
    const faces = await document.fonts.load('900 100px Onest').catch(() => []);
    if (!faces.length) reliefs = reliefs.filter(isMedals);
    carver = new Worker('js/carve.js');
    carver.onmessage = onCarved;
    carver.onerror = awake;
    carveNext();
  }

  reliefs = Array.from(document.querySelectorAll('[data-relief]'), (el) => ({ el, texture: null, stale: true, width: 0, height: 0 }));
  lamps = Array.from(document.querySelectorAll('[data-lamp]'), makeLamp);
  watchDrags();
  listen();
  carveWords();
})();
