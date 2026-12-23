/**
 * The shoal: a few thousand small fish that spell the name in the hero, then follow
 * the reader down the page. At each [data-shoal] element they swim into that shape;
 * on a project's stage they hold it for a moment, then part to circle the real footage.
 *
 * One orange fish is the odd one out. It has a place in every shape (the dot on the
 * "i", the decimal point, the big fish's eye) and swims over to a moving cursor while
 * every other fish flees it. Sharks from js/sea.js (window.SEA_THREATS) scatter them too.
 *
 * Fish live in screen pixels. Scrolling carries them with the page, so a formed shape
 * stays put on it. Movement runs on the CPU; WebGL2 draws every fish in one call.
 *
 * Without WebGL2 the hero name is ordinary text and stages simply show their media.
 * With reduced motion the shapes are drawn still.
 */
(function () {
  'use strict';

  const canvas = document.getElementById('shoal');
  const gl = canvas && canvas.getContext('webgl2', { alpha: true, antialias: false, premultipliedAlpha: true });
  const root = document.documentElement;
  if (!gl) {
    root.classList.add('no-shoal');
    root.classList.remove('waking');
    return;
  }

  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const TAU = Math.PI * 2;
  const HOLD_MS = 2900; // how long a stage's shape shows before it opens onto the footage
  const HEAD_START_MS = 600; // how far in the die's picture is (dice/shoal-*.webp)
  const SWITCH_MS = 140; // a place must stay nearest this long, so a fast scroll skips it
  const POINTER_REACH = 120;
  const FRAME_BAND = 34; // px the ring of fish around footage thins out over
  const FISH_COLOR = [1, 1, 1];
  const LEADER_COLOR = [1, 0.48, 0.1];

  const small = Math.min(window.innerWidth, window.innerHeight) < 600;
  const COUNT = small ? 1900 : 4800;
  const LEADER = COUNT; // the orange fish is the last one, drawn on top
  const TOTAL = COUNT + 1;

  const f32 = () => new Float32Array(TOTAL);
  const x = f32(), y = f32(), vx = f32(), vy = f32(), angle = f32();
  const offX = f32(), offY = f32(); // place in the shape, from the anchor's top left
  const lane = f32(), along = f32(); // place in the ring around footage
  const size = f32(), alpha = f32(), alphaTo = f32(), wake = f32(), rnd = f32(), phase = f32();
  const buffer = new Float32Array(TOTAL * 6); // x, y, angle, size, alpha, wag

  let width = 0, height = 0, dpr = 1;
  let anchors = [];
  let anchor = null; // the element the shoal is at
  let ring = false; // circling footage rather than holding a shape
  let candidate = null, candidateAt = 0, arrivedAt = 0;
  let fishSize = 11, homeX = 0, homeY = 0, leaderSize = 30;
  let lastScroll = window.scrollY, last = 0, rafId = 0, frames = 0;
  const pointer = { x: 0, y: 0, active: false, at: -1e9 };
  let splash = null; // a click or tap: everything nearby bolts

  /* ---------- Shapes: each fills a w x h box and returns where the orange fish goes ---------- */

  function font(px) {
    return `800 ${px}px "Mona Sans", sans-serif`;
  }

  const SHAPES = {
    // Drawn from the real heading, so the fish land exactly on its letters.
    name(ctx, w, h, el) {
      const style = getComputedStyle(el);
      const px = parseFloat(style.fontSize);
      ctx.font = font(px);
      ctx.fontStretch = 'expanded';
      ctx.letterSpacing = style.letterSpacing;
      ctx.textBaseline = 'alphabetic';
      const box = el.getBoundingClientRect();
      const home = [0, 0];
      el.querySelectorAll('span').forEach((line, i) => {
        const r = line.getBoundingClientRect();
        const left = r.left - box.left;
        const m = ctx.measureText('M');
        const base = r.top - box.top + r.height / 2 + m.actualBoundingBoxAscent / 2;
        // A dotless i: the orange fish is the dot.
        ctx.fillText(line.textContent.replace('i', '\u0131'), left, base);
        if (i === 0) {
          home[0] = left + ctx.measureText('Man').width + ctx.measureText('\u0131').width / 2;
          home[1] = base - m.actualBoundingBoxAscent * 0.98;
        }
      });
      return home;
    },

    heart(ctx, w, h) {
      const s = Math.min(w, h * 1.08) * 0.92, cx = w / 2, top = (h - s * 0.9) / 2;
      ctx.beginPath();
      ctx.moveTo(cx, top + s * 0.24);
      ctx.bezierCurveTo(cx - s * 0.1, top - s * 0.04, cx - s * 0.5, top - s * 0.04, cx - s * 0.5, top + s * 0.3);
      ctx.bezierCurveTo(cx - s * 0.5, top + s * 0.56, cx - s * 0.2, top + s * 0.72, cx, top + s * 0.9);
      ctx.bezierCurveTo(cx + s * 0.2, top + s * 0.72, cx + s * 0.5, top + s * 0.56, cx + s * 0.5, top + s * 0.3);
      ctx.bezierCurveTo(cx + s * 0.5, top - s * 0.04, cx + s * 0.1, top - s * 0.04, cx, top + s * 0.24);
      ctx.fill();
      return [cx, top + s * 0.42];
    },

    // 2.07x, with the orange fish as the decimal point.
    speed(ctx, w, h) {
      let px = 100;
      const gap = 0.3;
      const measure = () => {
        ctx.font = font(px);
        ctx.fontStretch = 'expanded';
        return ctx.measureText('2').width + ctx.measureText('07\u00d7').width + gap * px;
      };
      px = Math.min((px * w * 0.98) / measure(), h * 0.8);
      const total = measure();
      const left = (w - total) / 2, base = h / 2 + px * 0.36, first = ctx.measureText('2').width;
      ctx.fillText('2', left, base);
      ctx.fillText('07\u00d7', left + first + gap * px, base);
      return [left + first + (gap * px) / 2, base - px * 0.07];
    },

    // A house with a phone cut out of it.
    house(ctx, w, h) {
      const s = Math.min(w, h) * 0.94, l = (w - s) / 2, t = (h - s) / 2;
      ctx.beginPath();
      ctx.moveTo(l + s * 0.5, t);
      ctx.lineTo(l + s, t + s * 0.44);
      ctx.lineTo(l + s * 0.88, t + s * 0.44);
      ctx.lineTo(l + s * 0.88, t + s);
      ctx.lineTo(l + s * 0.12, t + s);
      ctx.lineTo(l + s * 0.12, t + s * 0.44);
      ctx.lineTo(l, t + s * 0.44);
      ctx.fill();
      ctx.fillRect(l + s * 0.72, t + s * 0.04, s * 0.12, s * 0.24);
      cut(ctx, () => ctx.roundRect(l + s * 0.35, t + s * 0.36, s * 0.3, s * 0.52, s * 0.05));
      return [l + s * 0.5, t + s * 0.62];
    },

    // A jet from above, climbing to the right. The orange fish is the spot to look at.
    plane(ctx, w, h) {
      const s = Math.min(w, h) * 1.02;
      ctx.translate(w / 2, h / 2);
      ctx.rotate(Math.PI / 4);
      const mirror = (points) => [1, -1].forEach((side) => {
        ctx.beginPath();
        points.forEach(([px, py]) => ctx.lineTo(px * s * side, py * s));
        ctx.fill();
      });
      ctx.beginPath();
      ctx.moveTo(0, -s * 0.56);
      ctx.bezierCurveTo(s * 0.075, -s * 0.5, s * 0.075, -s * 0.4, s * 0.075, -s * 0.3);
      ctx.lineTo(s * 0.065, s * 0.32);
      ctx.lineTo(0, s * 0.54);
      ctx.lineTo(-s * 0.065, s * 0.32);
      ctx.lineTo(-s * 0.075, -s * 0.3);
      ctx.bezierCurveTo(-s * 0.075, -s * 0.4, -s * 0.075, -s * 0.5, 0, -s * 0.56);
      ctx.fill();
      mirror([[0.05, -0.17], [0.55, 0.16], [0.55, 0.25], [0.05, 0.12]]);
      mirror([[0.03, 0.32], [0.22, 0.45], [0.22, 0.52], [0.02, 0.46]]);
      const c = Math.SQRT1_2, spot = -s * 0.24;
      return [w / 2 - spot * c, h / 2 + spot * c];
    },

    chip(ctx, w, h) {
      const s = Math.min(w, h) * 0.94, l = (w - s) / 2, t = (h - s) / 2;
      ctx.beginPath();
      ctx.roundRect(l + s * 0.15, t + s * 0.15, s * 0.7, s * 0.7, s * 0.06);
      for (let i = 0; i < 5; i++) {
        const p = 0.2 + i * 0.133;
        ctx.rect(l + s * p, t, s * 0.066, s);
        ctx.rect(l, t + s * p, s, s * 0.066);
      }
      ctx.fill();
      cut(ctx, () => ctx.roundRect(l + s * 0.34, t + s * 0.34, s * 0.32, s * 0.32, s * 0.03));
      return [l + s * 0.5, t + s * 0.5];
    },

    ghost(ctx, w, h) {
      const s = Math.min(w * 1.1, h) * 0.94, bw = s * 0.8, l = (w - bw) / 2, t = (h - s) / 2;
      ctx.beginPath();
      ctx.moveTo(l, t + s * 0.94);
      ctx.lineTo(l, t + bw / 2);
      ctx.arc(l + bw / 2, t + bw / 2, bw / 2, Math.PI, 0);
      ctx.lineTo(l + bw, t + s * 0.94);
      for (let i = 0; i < 6; i++) ctx.lineTo(l + bw * (1 - (i + 1) / 6), t + s * (i % 2 ? 0.98 : 0.82));
      ctx.fill();
      cut(ctx, () => {
        ctx.ellipse(l + bw * 0.32, t + s * 0.4, bw * 0.105, bw * 0.15, 0, 0, TAU);
        ctx.ellipse(l + bw * 0.68, t + s * 0.4, bw * 0.105, bw * 0.15, 0, 0, TAU);
      });
      return [l + bw * 0.68, t + s * 0.4];
    },

    // One silver and three bronze; the orange fish is in the silver.
    medals(ctx, w, h) {
      const r = Math.min(w / 9.6, h * 0.27), cy = h - r * 1.08;
      [-1.5, -0.5, 0.5, 1.5].forEach((i) => {
        const cx = w / 2 + i * r * 2.4;
        [-1, 1].forEach((side) => {
          ctx.beginPath();
          ctx.moveTo(cx - side * r * 0.3, cy - r * 0.8);
          ctx.lineTo(cx + side * r * 0.4, cy - r * 0.8);
          ctx.lineTo(cx + side * r * 1.02, cy - r * 2.5);
          ctx.lineTo(cx + side * r * 0.32, cy - r * 2.5);
          ctx.fill();
        });
        cut(ctx, () => ctx.arc(cx, cy, r * 1.12, 0, TAU));
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, TAU);
        ctx.fill();
        cut(ctx, () => {
          ctx.arc(cx, cy, r * 0.78, 0, TAU);
          ctx.arc(cx, cy, r * 0.6, 0, TAU, true);
        });
      });
      return [w / 2 - r * 3.6, cy];
    },

    // Every small fish as one big one. The orange fish is its eye.
    fish(ctx, w, h) {
      const s = Math.min(w, h * 2.1) * 0.98, cx = w / 2, cy = h / 2, k = s / 2;
      ctx.beginPath();
      ctx.moveTo(cx + k, cy);
      ctx.bezierCurveTo(cx + k * 0.72, cy - k * 0.44, cx - k * 0.02, cy - k * 0.56, cx - k * 0.5, cy - k * 0.1);
      ctx.lineTo(cx - k, cy - k * 0.42);
      ctx.quadraticCurveTo(cx - k * 0.74, cy, cx - k, cy + k * 0.42);
      ctx.lineTo(cx - k * 0.5, cy + k * 0.1);
      ctx.bezierCurveTo(cx - k * 0.02, cy + k * 0.56, cx + k * 0.72, cy + k * 0.44, cx + k, cy);
      ctx.fill();
      cut(ctx, () => ctx.arc(cx + k * 0.6, cy - k * 0.1, k * 0.085, 0, TAU));
      return [cx + k * 0.6, cy - k * 0.1];
    }
  };

  function cut(ctx, path) {
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.beginPath();
    path();
    ctx.fill();
    ctx.restore();
  }

  // Evenly spaced points inside a shape: a slightly loose hexagonal grid, as fine as
  // the number of fish allows.
  function samplePoints(el) {
    const w = Math.max(1, Math.round(el.offsetWidth)), h = Math.max(1, Math.round(el.offsetHeight));
    const sheet = document.createElement('canvas');
    sheet.width = w;
    sheet.height = h;
    const ctx = sheet.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#fff';
    const home = SHAPES[el.dataset.shoal](ctx, w, h, el);
    const pixels = ctx.getImageData(0, 0, w, h).data;
    let area = 0;
    for (let i = 3; i < pixels.length; i += 16) if (pixels[i] > 127) area += 4;
    const gap = Math.max(small ? 4 : 6.4, Math.sqrt(area / (COUNT * 0.93 * 0.866)));
    const points = [];
    for (let row = 0, py = gap / 2; py < h; py += gap * 0.866, row++) {
      for (let px = row % 2 ? gap : gap / 2; px < w; px += gap) {
        if (pixels[(Math.floor(py) * w + Math.floor(px)) * 4 + 3] <= 127) continue;
        points.push([px + (Math.random() - 0.5) * gap * 0.35, py + (Math.random() - 0.5) * gap * 0.35]);
      }
    }
    return { points, home, gap, w, h };
  }

  /* ---------- Where everyone goes ---------- */

  // Swim to an element's shape. Fish and places are paired left to right, with some
  // disorder, so the shoal pours across the screen instead of passing through itself.
  function form(el) {
    const { points, home, gap, w, h } = samplePoints(el);
    const now = performance.now() / 1000;
    const jumble = Math.max(60, w * 0.12);
    const places = points.map((p) => ({ p, key: p[0] + Math.random() * jumble })).sort((a, b) => a.key - b.key);
    const order = Array.from({ length: COUNT }, (_, i) => i).sort((a, b) => x[a] - x[b]);
    // Spread the fish left without a place evenly through the line.
    const spare = COUNT - places.length;
    fishSize = Math.min(small ? 9 : 15, gap * 1.5);
    let next = 0;
    order.forEach((i, n) => {
      const placed = spare <= 0 || Math.floor(((n + 1) * places.length) / COUNT) > Math.floor((n * places.length) / COUNT);
      if (placed && next < places.length) {
        [offX[i], offY[i]] = places[next++].p;
        alphaTo[i] = 0.82 + rnd[i] * 0.18;
      } else {
        // Stragglers: a few loiter near the shape, the rest slip out of sight.
        const a = rnd[i] * TAU;
        offX[i] = w / 2 + Math.cos(a) * w * (0.45 + 0.5 * Math.random());
        offY[i] = h / 2 + Math.sin(a) * h * (0.45 + 0.5 * Math.random());
        alphaTo[i] = Math.random() < 24 / spare ? 0.5 : 0;
      }
      wake[i] = now + (rnd[i] * 0.25 + (n / COUNT) * 0.2);
    });
    [homeX, homeY] = home;
    leaderSize = Math.max(small ? 20 : 30, fishSize * 2.6);
    if (el.dataset.shoal === 'name') leaderSize = parseFloat(getComputedStyle(el).fontSize) * 0.27;
    if (el.dataset.shoal === 'fish') leaderSize = w * 0.075;
    wake[LEADER] = now + (el.dataset.shoal === 'fish' ? 1.6 : 0.25); // the eye arrives last
  }

  // Part around the footage: a slow ring of fish, thinning outwards.
  function openRing(el) {
    ring = true;
    if (!el.classList.contains('is-open')) {
      el.classList.add('is-open');
      el.dispatchEvent(new Event('shoalopen')); // main.js starts the footage
    }
    const media = el.firstElementChild;
    const perimeter = 2 * (media.offsetWidth + media.offsetHeight);
    const room = Math.min(COUNT, (perimeter * FRAME_BAND) / (fishSize * fishSize * 0.62));
    for (let i = 0; i < COUNT; i++) {
      along[i] = rnd[i] * 7919 % 1;
      lane[i] = 12 - Math.log(1 - Math.random() * 0.94) * FRAME_BAND * 0.45;
      alphaTo[i] = i < room ? Math.max(0.35, 1 - lane[i] / (FRAME_BAND * 3)) : 0;
      wake[i] = 0;
    }
    along[LEADER] = 0.1;
    lane[LEADER] = 20;
    leaderSize = small ? 22 : 32;
  }

  // A point `d` px along a rounded rectangle, `out` px outside it. Writes to spot.
  const spot = { x: 0, y: 0, a: 0 };
  function ringSpot(box, d, out) {
    const r = 26 + out, w = box.width + out * 2 - r * 2, h = box.height + out * 2 - r * 2;
    const arc = (Math.PI / 2) * r, total = 2 * (w + h) + 4 * arc;
    let s = (d % 1) * total;
    const l = box.left - out, t = box.top - out, R = l + w + r * 2, B = t + h + r * 2;
    const corner = (cx, cy, from) => {
      const a = from + s / r;
      spot.x = cx + Math.cos(a) * r;
      spot.y = cy + Math.sin(a) * r;
      spot.a = a + Math.PI / 2;
    };
    if (s < w) { spot.x = l + r + s; spot.y = t; spot.a = 0; return; }
    if ((s -= w) < arc) return corner(R - r, t + r, -Math.PI / 2);
    if ((s -= arc) < h) { spot.x = R; spot.y = t + r + s; spot.a = Math.PI / 2; return; }
    if ((s -= h) < arc) return corner(R - r, B - r, 0);
    if ((s -= arc) < w) { spot.x = R - r - s; spot.y = B; spot.a = Math.PI; return; }
    if ((s -= w) < arc) return corner(l + r, B - r, Math.PI / 2);
    if ((s -= arc) < h) { spot.x = l; spot.y = B - r - s; spot.a = -Math.PI / 2; return; }
    s -= h;
    corner(l + r, t + r, Math.PI);
  }

  function goTo(el, now) {
    anchor = el;
    arrivedAt = now;
    ring = false;
    // Footage that is already open stays open: circle it instead of covering it.
    if (el.classList.contains('is-open')) openRing(el);
    else form(el);
  }

  function nearestAnchor() {
    let best = null, bestDistance = Infinity;
    for (const el of anchors) {
      const box = el.getBoundingClientRect();
      const distance = Math.abs(box.top + box.height / 2 - height / 2);
      if (distance < bestDistance) [best, bestDistance] = [el, distance];
    }
    return best;
  }

  /* ---------- Swimming ---------- */

  function step(dt, now) {
    const t = now / 1000;
    const box = anchor.getBoundingClientRect();
    const media = ring ? anchor.firstElementChild.getBoundingClientRect() : null;
    const threats = window.SEA_THREATS || [];
    const scared = pointer.active && now - pointer.at < 2500;
    const grip = 1 - Math.exp(-dt * 8);
    const turn = 1 - Math.exp(-dt * 9);
    const fade = 1 - Math.exp(-dt * 3.5);
    const ringSpeed = media ? 34 / (2 * (media.width + media.height)) : 0;

    for (let i = 0; i < TOTAL; i++) {
      const leads = i === LEADER;
      if (alpha[i] < 0.01 && !alphaTo[i]) { // out of sight: wait where it is
        alpha[i] = 0;
        continue;
      }
      let restAngle = 0, tx, ty;
      if (ring) {
        along[i] = (along[i] + ringSpeed * dt * (leads ? 2.6 : 0.8 + rnd[i] * 0.5)) % 1;
        ringSpot(media, along[i], lane[i]);
        tx = spot.x; ty = spot.y; restAngle = spot.a;
      } else {
        tx = box.left + (leads ? homeX : offX[i]);
        ty = box.top + (leads ? homeY : offY[i]);
      }
      tx += Math.sin(t * 1.1 + phase[i]) * 1.3;
      ty += Math.cos(t * 0.9 + phase[i] * 1.7) * 1.1;

      const greets = leads && scared && now - pointer.at < 1600;
      if (greets) {
        const away = Math.atan2(y[i] - pointer.y, x[i] - pointer.x);
        tx = pointer.x + Math.cos(away + 0.5) * 38;
        ty = pointer.y + Math.sin(away + 0.5) * 38;
      }

      const dx = tx - x[i], dy = ty - y[i], distance = Math.sqrt(dx * dx + dy * dy); // much faster than hypot
      if (t > wake[i] || greets) {
        const top = (leads ? 1250 : 1000 + rnd[i] * 700);
        const speed = Math.min(top, distance * 5.5);
        // Far from home they swim in curves, not straight lines.
        const bend = Math.sin(t * 2.1 + phase[i]) * 0.75 * Math.min(1, distance / 260);
        const c = Math.cos(bend), s = Math.sin(bend), k = distance > 0.01 ? speed / distance : 0;
        vx[i] += ((dx * c - dy * s) * k - vx[i]) * grip;
        vy[i] += ((dx * s + dy * c) * k - vy[i]) * grip;
      } else {
        vx[i] *= 1 - dt * 0.8;
        vy[i] *= 1 - dt * 0.8;
      }

      if (!leads) {
        if (scared) flee(i, pointer.x, pointer.y, POINTER_REACH, 1, 11000 * dt);
        if (splash) flee(i, splash.x, splash.y, 300, 1, 26000 * dt * splash.force);
      }
      for (const shark of threats) flee(i, shark.x + shark.dir * shark.r * 0.25, shark.y, shark.r * 1.05, 2.1, (leads ? 5000 : 12000) * dt);

      x[i] += vx[i] * dt;
      y[i] += vy[i] * dt;

      const pace = Math.sqrt(vx[i] * vx[i] + vy[i] * vy[i]);
      const heading = pace > 26 ? Math.atan2(vy[i], vx[i]) : restAngle;
      const swing = heading - angle[i];
      angle[i] += (swing - TAU * Math.round(swing / TAU)) * turn;
      phase[i] += dt * Math.min(16, pace * 0.03);
      alpha[i] += (alphaTo[i] - alpha[i]) * fade;
      size[i] += ((leads ? leaderSize : fishSize * (0.86 + rnd[i] * 0.3)) - size[i]) * fade;
    }
    if (splash && (splash.force -= dt * 4) <= 0) splash = null;
  }

  // squash > 1 makes the danger zone wider than it is tall, for a shark side on.
  function flee(i, fromX, fromY, reach, squash, push) {
    const dx = x[i] - fromX;
    if (dx > reach || dx < -reach) return;
    const dy = (y[i] - fromY) * squash;
    const distance = Math.sqrt(dx * dx + dy * dy) || 1;
    if (distance >= reach) return;
    const k = ((1 - distance / reach) * push) / distance;
    vx[i] += dx * k;
    vy[i] += dy * k;
  }

  function frame(now) {
    rafId = requestAnimationFrame(frame);
    const dt = Math.min(0.04, (now - last) / 1000);
    last = now;

    // Ride along with the page, but wait just past the edge rather than be left behind.
    const scroll = window.scrollY - lastScroll;
    lastScroll = window.scrollY;
    if (scroll) {
      const shift = Math.max(-height * 1.2, Math.min(height * 1.2, scroll));
      for (let i = 0; i < TOTAL; i++) {
        y[i] = Math.max(-height * 0.2, Math.min(height * 1.2, y[i] - shift));
      }
    }

    const near = nearestAnchor();
    if (near !== candidate) [candidate, candidateAt] = [near, now];
    if (candidate && candidate !== anchor && now - candidateAt > SWITCH_MS) goTo(candidate, now);
    if (!anchor) return;
    if (!ring && anchor.classList.contains('stage') && now - arrivedAt > HOLD_MS) openRing(anchor);

    step(dt, now);
    draw(now);
    if (++frames === 2) root.classList.remove('waking');
  }

  // Arriving through the die, the fish are already on their way in, as in its picture.
  function headStart(now) {
    anchor = candidate = nearestAnchor();
    arrivedAt = now;
    form(anchor);
    for (let i = 0; i < TOTAL; i++) wake[i] -= HEAD_START_MS / 1000;
    for (let ms = HEAD_START_MS; ms > 0; ms -= 25) step(0.025, now - ms);
  }

  /* ---------- Drawing ---------- */

  const program = (() => {
    const compile = (type, source) => {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
      return shader;
    };
    const p = gl.createProgram();
    gl.attachShader(p, compile(gl.VERTEX_SHADER, `#version 300 es
      layout(location = 0) in vec4 fish; // x, y, angle, size
      layout(location = 1) in vec2 look; // alpha, wag
      uniform vec3 view; // css width, css height, dpr
      uniform int leader;
      out vec2 turn; out float wag; out float fade; out float px; flat out int leads;
      void main() {
        gl_Position = vec4(fish.x / view.x * 2.0 - 1.0, 1.0 - fish.y / view.y * 2.0, 0.0, 1.0);
        px = fish.w * view.z * 1.15;
        gl_PointSize = look.x < 0.01 ? 0.0 : px;
        turn = vec2(cos(fish.z), sin(fish.z));
        wag = look.y; fade = look.x;
        leads = gl_VertexID == leader ? 1 : 0;
      }`));
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, `#version 300 es
      precision highp float;
      in vec2 turn; in float wag; in float fade; in float px; flat in int leads;
      uniform vec3 color; uniform vec3 leaderColor;
      out vec4 outColor;
      void main() {
        if (fade < 0.01) discard;
        vec2 p = gl_PointCoord - 0.5;
        p = vec2(p.x * turn.x + p.y * turn.y, -p.x * turn.y + p.y * turn.x); // nose towards +x
        p.y += sin(wag + p.x * 5.0) * 0.07 * smoothstep(0.25, -0.5, p.x);
        float edge = 1.0 / px;
        float along = (p.x - 0.12) / 0.36;
        float body = 0.2 * (1.0 - along * along) - abs(p.y);
        float tail = min(min((-0.1 - p.x) * 0.72 - abs(p.y), p.x + 0.46), 0.2);
        float cover = smoothstep(-edge, edge, max(body, tail));
        vec3 c = color;
        if (leads == 1) {
          c = leaderColor;
          float eye = length(p - vec2(0.27, -0.05));
          c = mix(vec3(0.0), c, smoothstep(0.03, 0.03 + edge * 2.0, eye));
        }
        float a = cover * fade;
        outColor = vec4(c * a, a);
      }`));
    gl.linkProgram(p);
    return p;
  })();
  gl.useProgram(program);
  const uView = gl.getUniformLocation(program, 'view');
  gl.uniform1i(gl.getUniformLocation(program, 'leader'), LEADER);
  gl.uniform3fv(gl.getUniformLocation(program, 'color'), FISH_COLOR);
  gl.uniform3fv(gl.getUniformLocation(program, 'leaderColor'), LEADER_COLOR);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, buffer.byteLength, gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 24, 0);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 24, 16);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  function draw(now) {
    const t = now / 1000;
    for (let i = 0, o = 0; i < TOTAL; i++) {
      buffer[o++] = x[i];
      buffer[o++] = y[i];
      buffer[o++] = angle[i];
      buffer[o++] = size[i];
      buffer[o++] = alpha[i];
      buffer[o++] = still ? 0 : t * 5 + phase[i] * 3;
    }
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, buffer);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.POINTS, 0, TOTAL);
  }

  /* ---------- Setup ---------- */

  function resize() {
    width = window.innerWidth;
    height = window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform3f(uView, width, height, dpr);
  }

  // Reduced motion: place the fish straight into the nearest shape and draw once.
  function drawStill() {
    const near = nearestAnchor();
    if (near !== anchor) {
      anchor = near;
      form(near);
    }
    const box = anchor.getBoundingClientRect();
    for (let i = 0; i < TOTAL; i++) {
      x[i] = box.left + (i === LEADER ? homeX : offX[i]);
      y[i] = box.top + (i === LEADER ? homeY : offY[i]);
      alpha[i] = alphaTo[i];
      size[i] = i === LEADER ? leaderSize : fishSize;
    }
    draw(0);
  }

  function updateRunState() {
    const run = !document.hidden && !document.body.classList.contains('detail-open');
    if (still) {
      if (run) drawStill();
      root.classList.remove('waking');
    } else if (run && !rafId) {
      last = performance.now();
      lastScroll = window.scrollY;
      if (!anchor && root.classList.contains('from-die')) headStart(last);
      rafId = requestAnimationFrame(frame);
    } else if (!run && rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  }

  async function start() {
    // The name is drawn in the page's own face, so wait for it (but not for ever).
    await Promise.race([
      document.fonts.load('800 100px "Mona Sans"').catch(() => {}),
      new Promise((resolve) => setTimeout(resolve, 2500))
    ]);
    resize();
    // Stages keep their footage open when nothing is going to move.
    anchors = Array.from(document.querySelectorAll(still ? '[data-shoal]:not(.stage)' : '[data-shoal]'));
    for (let i = 0; i < TOTAL; i++) {
      rnd[i] = Math.random();
      phase[i] = Math.random() * TAU;
      // They come in from both sides of the screen.
      const side = i % 2 ? 1 : -1;
      x[i] = width / 2 + side * width * (0.55 + Math.random() * 0.5);
      y[i] = height * (0.15 + Math.random() * 0.8);
      vx[i] = -side * 200;
      angle[i] = side > 0 ? Math.PI : 0;
      size[i] = small ? 7 : 11;
    }
    alphaTo[LEADER] = 1;
    root.classList.add('has-shoal');

    window.addEventListener('pointermove', (event) => {
      Object.assign(pointer, { x: event.clientX, y: event.clientY, active: true, at: performance.now() });
    }, { passive: true });
    window.addEventListener('pointerdown', (event) => {
      splash = { x: event.clientX, y: event.clientY, force: 1 };
    }, { passive: true });
    const release = (event) => { if (event.pointerType !== 'mouse') pointer.active = false; };
    window.addEventListener('pointerup', release, { passive: true });
    window.addEventListener('pointercancel', release, { passive: true });
    root.addEventListener('mouseleave', () => { pointer.active = false; });

    let timer = 0;
    window.addEventListener('resize', () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        // A phone's address bar hiding changes only the height: no need to re-form.
        const reshaped = window.innerWidth !== width;
        resize();
        if (still) { anchor = null; drawStill(); } else if (anchor && !ring && reshaped) form(anchor);
      }, 120);
    }, { passive: true });
    if (still) window.addEventListener('scroll', () => requestAnimationFrame(drawStill), { passive: true });

    document.addEventListener('visibilitychange', updateRunState);
    new MutationObserver(updateRunState).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    updateRunState();
  }

  start();
})();
