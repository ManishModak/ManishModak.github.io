/**
 * The page is one zoom. Every section is a "world": a frame the size of the window. Each
 * world has one doorway, and the next world's whole frame sits inside it, so what is behind
 * the doorway is the real next world and never a stand-in.
 *
 * Scroll position x maps to a world i and a progress s towards the next one (locate). The
 * camera then moves along the one spiral that carries world i exactly onto world i+1's frame
 * (camera), at a constant rate in log scale. Everything on screen is a function of x and the
 * footage's own clock, so scrolling back retraces it exactly.
 *
 * Artwork and footage are drawn on a canvas. Text is live HTML moved by the same matrix.
 * With reduced motion each world is drawn once, as a still, in a page that scrolls normally.
 */
(function () {
  'use strict';

  const SHAPES = window.SHAPES;
  const root = document.documentElement;
  const space = document.querySelector('.space');
  const sections = Array.from(space.querySelectorAll('.world'));
  const COUNT = sections.length;
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const TAU = Math.PI * 2;

  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const mix = (a, b, k) => a + (b - a) * k;
  const smooth = (k) => { k = clamp(k, 0, 1); return k * k * (3 - 2 * k); };

  root.classList.add(still ? 'still' : 'through');

  let W = 1, H = 1, screenH = 1, dpr = 1, wide = true;
  // A phone's browser bar hides as you scroll: H is the height with it, screenH without. A
  // doorway has to clear the whole screen, so frames are fitted to it at this height.
  let clearH = 1;
  let pointerX = 0, pointerY = 0; // -1 to 1, eased
  let turn = 0;                   // scroll-driven rotation of the stamp

  /* ---------- Maps: z -> a z + b with complex a, so zoom, roll and move in one ---------- */

  const IDENTITY = { ar: 1, ai: 0, bx: 0, by: 0 };

  const apply = (m, x, y) => [m.ar * x - m.ai * y + m.bx, m.ai * x + m.ar * y + m.by];

  const compose = (m, n) => {
    const [bx, by] = apply(m, n.bx, n.by);
    return { ar: m.ar * n.ar - m.ai * n.ai, ai: m.ar * n.ai + m.ai * n.ar, bx, by };
  };

  const invert = (m) => {
    const d = m.ar * m.ar + m.ai * m.ai, ar = m.ar / d, ai = -m.ai / d;
    return { ar, ai, bx: -(ar * m.bx - ai * m.by), by: -(ai * m.bx + ar * m.by) };
  };

  const scaleOf = (m) => Math.hypot(m.ar, m.ai);

  // The view that shows a world's own frame at s = 0 and exactly `inner` (the next world's
  // frame) at s = 1, turning about the point both share.
  function camera(inner, s) {
    if (s === 0) return IDENTITY;
    const dr = 1 - inner.ar, di = -inner.ai, d = dr * dr + di * di;
    const cx = (inner.bx * dr + inner.by * di) / d, cy = (inner.by * dr - inner.bx * di) / d;
    const grow = Math.pow(scaleOf(inner), -s), roll = -s * Math.atan2(inner.ai, inner.ar);
    const ar = grow * Math.cos(roll), ai = grow * Math.sin(roll);
    return { ar, ai, bx: cx - (ar * cx - ai * cy), by: cy - (ai * cx + ar * cy) };
  }

  // Puts the next frame's centre at (cx, cy), scaled by k and rolled by angle, so that at s = 1
  // it fits the window exactly. From further out it is held closer, on the part of the next
  // world worth seeing small (its subject), which has to fit in `reach` either side.
  function place(cx, cy, k, angle, depth, reach, next, s) {
    const subject = next && next.subject && next.subject();
    let fx = W / 2, fy = H / 2;
    if (subject && s < 1) {
      const near = Math.max(k, reach / Math.max(subject.w, subject.h) * 2), u = smooth(s / 0.9);
      k = near * Math.pow(k / near, u);
      fx = mix(subject.x, fx, u);
      fy = mix(subject.y, fy, u);
    }
    // Looking around: the pointer shifts what is behind a doorway a little, like a window.
    cx -= pointerX * depth;
    cy -= pointerY * depth;
    const ar = k * Math.cos(angle || 0), ai = k * Math.sin(angle || 0);
    return { ar, ai, bx: cx - (ar * fx - ai * fy), by: cy - (ai * fx + ar * fy) };
  }

  /* ---------- Doorway shapes ---------- */

  function ellipseDoor(cx, cy, rx, ry, angle, next, s) {
    const k = 0.95 / Math.hypot(W / 2 / rx, clearH / 2 / ry);
    return {
      inner: place(cx, cy, k, angle, Math.min(rx, ry) * 0.07, Math.min(rx, ry) * 1.1, next, s),
      path(ctx) { ctx.ellipse(cx, cy, rx, ry, 0, 0, TAU); },
      has: (x, y) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 < 0.998
    };
  }

  function rectDoor(x, y, w, h, r, next, s) {
    return {
      inner: place(x + w / 2, y + h / 2, 0.94 * Math.min(w / W, h / clearH), 0, Math.min(w, h) * 0.04, h * 0.9, next, s),
      path(ctx) { ctx.roundRect(x, y, w, h, r); },
      has(px, py) {
        const dx = Math.max(x + r - px, px - (x + w - r), 0), dy = Math.max(y + r - py, py - (y + h - r), 0);
        return px > x && px < x + w && py > y && py < y + h && Math.hypot(dx, dy) <= Math.max(r, 0.001);
      }
    };
  }

  function quadDoor(points, inner, alpha) {
    return {
      inner, alpha,
      path(ctx) { points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); },
      has: (x, y) => points.every(([ax, ay], i) => {
        const [bx, by] = points[(i + 1) % 4];
        return (bx - ax) * (y - ay) - (by - ay) * (x - ax) > 0;
      })
    };
  }

  /* ---------- Drawing helpers ---------- */

  // An image that is fetched when its world is near.
  function picture(url) {
    const image = new Image();
    image.onload = () => { wake(); if (still) drawStills(); };
    image.fetch = () => { if (!image.src) image.src = url; };
    return image;
  }

  const media = sections.map((section) => {
    const video = section.querySelector('.footage');
    if (!video) return null;
    const item = { video, poster: picture(video.poster), time: 0, playing: false };
    const seen = (now, frame) => { item.time = frame.mediaTime; wake(); video.requestVideoFrameCallback(seen); };
    if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(seen);
    else ['timeupdate', 'seeked'].forEach((type) => video.addEventListener(type, () => { item.time = video.currentTime; wake(); }));
    video.addEventListener('loadeddata', () => wake());
    return item;
  });

  // Footage has only so many pixels. Close to a doorway it falls into shadow, which leaves the
  // light to what is behind the doorway and keeps the enlarged picture from looking soft.
  const shadowAt = (zoom) => 0.86 * smooth((zoom - 1.15) / 2.4);

  // Footage, or its poster until the first frame has arrived.
  function drawFootage(ctx, item, x, y, w, h, zoom) {
    const ready = !still && item.video.readyState >= 2;
    drawPicture(ctx, ready ? item.video : item.poster, x, y, w, h, zoom);
  }

  function drawPicture(ctx, source, x, y, w, h, zoom) {
    if (source.naturalWidth === 0) return; // an image still on its way
    ctx.drawImage(source, x, y, w, h);
    ctx.fillStyle = `rgba(0, 0, 0, ${shadowAt(zoom)})`;
    if (zoom > 1.15) ctx.fillRect(x, y, w, h);
  }

  function drawType(ctx, line, x, y, size, hole) {
    line.path = line.path || new Path2D(line.d);
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(size, size);
    ctx.fillStyle = '#fff';
    ctx.fill(line.path);
    if (hole) {
      const [l, t, r, b] = line.doors[0].outer, [hw, hh] = hole;
      ctx.beginPath();
      ctx.ellipse((l + r) / 2, (t + b) / 2, (r - l) / 2, (b - t) / 2, 0, 0, TAU);
      ctx.ellipse((l + r) / 2, (t + b) / 2, hw, hh, 0, 0, TAU);
      ctx.fill('evenodd');
    }
    ctx.restore();
  }

  // Shade just inside a white letter, so white footage behind it does not run into the ink.
  function shadeHole(ctx, line, x, y, size, hole, s) {
    const [l, t, r, b] = line.doors[0].outer, [hw, hh] = hole;
    ctx.save();
    ctx.translate(x + size * (l + r) / 2, y + size * (t + b) / 2);
    ctx.scale(size * hw, size * hh);
    const shade = ctx.createRadialGradient(0, 0, 0.72, 0, 0, 1);
    shade.addColorStop(0, 'rgba(0,0,0,0)');
    shade.addColorStop(0.7, 'rgba(0,0,0,0.55)');
    shade.addColorStop(1, '#000');
    ctx.globalAlpha = 1 - smooth(s * 1.6);
    ctx.fillStyle = shade;
    ctx.beginPath();
    ctx.arc(0, 0, 1.004, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  // The round letters that are doorways are cut wider than the font's own counter.
  function typeDoor(line, x, y, size, hole, next, s) {
    const [l, t, r, b] = line.doors[0].outer;
    return ellipseDoor(x + size * (l + r) / 2, y + size * (t + b) / 2, size * hole[0], size * hole[1], 0, next, s);
  }

  function setType(section, lines, x, y, size, pitch) {
    const holder = section.querySelector('.big-type');
    holder.style.cssText = `font-size:${size}px;line-height:${pitch}em;left:${x}px;top:${y - size * (pitch / 2 + 0.34)}px`;
    return lines.map((line, i) => ({ line, x, y: y + i * size * pitch }));
  }

  const box = (section, selector) => {
    const el = section.querySelector(selector);
    let top = 0, left = 0, at = el;
    while (at && at !== section) { top += at.offsetTop; left += at.offsetLeft; at = at.offsetParent; }
    return { x: left, y: top, w: el.offsetWidth, h: el.offsetHeight };
  };

  // Where artwork may go in a tall window: under the top bar, above the text.
  function tallZone(section) {
    const top = 58, bottom = box(section, '.text').y - 26;
    return { y: top, h: Math.max(90, bottom - top), mid: (top + bottom) / 2 };
  }

  /* ---------- Worlds ---------- */

  // Each: layout(section) measures, art(ctx) draws it in frame coordinates, door() says
  // where the next world is.
  const gutter = () => clamp(W * 0.055, 22, 130);
  const LETTER_HOLE = [0.172, 0.165];
  const ZERO_HOLE = [0.178, 0.268];
  const SILVER = ['#ffffff', '#b4b8bf', '#6b7078', '#e4e7ec'], BRONZE = ['#f0b27f', '#b06a35', '#6d3a17', '#d99257'];

  // The doorway in his name: the o of Modak.
  const nameWorld = {
    layout(section) {
      const room = box(section, '.hero-foot').y - 58;
      const size = Math.max(24, Math.min((W - 2 * gutter()) / 2.835, room / 1.66));
      const pitch = 0.82, x = gutter() - 0.045 * size;
      this.lines = setType(section, SHAPES.name, x, 58 + (room - size * (pitch + 0.7)) / 2 + size * 0.69, size, pitch);
      this.size = size;
    },
    art(ctx) { this.lines.forEach(({ line, x, y }, i) => drawType(ctx, line, x, y, this.size, i && LETTER_HOLE)); },
    door(s) { const { line, x, y } = this.lines[1]; return typeDoor(line, x, y, this.size, LETTER_HOLE, ouroraWorld, s); },
    over(ctx, s) { const { line, x, y } = this.lines[1]; shadeHole(ctx, line, x, y, this.size, LETTER_HOLE, s); }
  };

  // The postcard tile on the phone's home screen (video pixels, 304 x 642).
  const ouroraWorld = {
    layout(section) {
      const z = wide ? { h: H * 0.86, mid: H * 0.515 } : tallZone(section);
      this.k = z.h / 642;
      this.x = (wide ? W * 0.665 : W / 2) - 152 * this.k;
      this.y = z.mid - z.h / 2;
    },
    art(ctx, s, arriving, zoom) {
      const { x, y, k } = this;
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(x + 2 * k, y + 2 * k, 300 * k, 638 * k, 40 * k);
      ctx.fillStyle = '#2a1630';
      ctx.fill();
      ctx.clip();
      drawFootage(ctx, media[1], x, y, 304 * k, 642 * k, zoom);
      ctx.restore();
      ctx.lineWidth = 2.5 * k;
      ctx.strokeStyle = '#4b4550';
      ctx.stroke();
    },
    subject() { return { x: this.x + 152 * this.k, y: this.y + 300 * this.k, w: 304 * this.k, h: 450 * this.k }; },
    door(s) { const { x, y, k } = this; return rectDoor(x + 16.5 * k, y + 325.5 * k, 271 * k, 132 * k, 16 * k, speedWorld, s); }
  };

  // The 0 of 2.07x.
  const speedWorld = {
    layout(section) {
      const x = wide ? W * 0.4 : gutter(), line = SHAPES.speed[0];
      const race = section.querySelector('.race');
      race.style.left = x + 'px';
      const room = wide ? H - 58 - race.offsetHeight - H * 0.1 : tallZone(section).h - race.offsetHeight - 8;
      this.size = Math.min((W - gutter() - x) / 2.34, Math.max(60, room) / 0.72);
      const height = this.size * 0.68;
      const top = wide ? (H + 40 - height - race.offsetHeight - H * 0.055) / 2 : 62;
      this.x = x - 0.019 * this.size;
      this.y = top + height;
      this.line = line;
      race.style.top = this.y + (wide ? H * 0.055 : 22) + 'px';
    },
    art(ctx) { drawType(ctx, this.line, this.x, this.y, this.size, ZERO_HOLE); },
    door(s) { return typeDoor(this.line, this.x, this.y, this.size, ZERO_HOLE, pairWorld, s); },
    over(ctx, s) { shadeHole(ctx, this.line, this.x, this.y, this.size, ZERO_HOLE, s); },
    // In a tall window the postcard it is seen through is much wider than its frame.
    subject() { return wide ? null : { x: W / 2, y: this.y - this.size * 0.2, w: this.size * 2.6, h: this.size * 1.5 }; }
  };

  // A pairing code. It is a real one, and leaves its middle free the way logos do.
  const pairWorld = {
    tilt: -0.14,
    layout(section) {
      const z = wide ? { y: H * 0.13, h: H * 0.77 } : tallZone(section);
      if (wide) {
        this.qr = Math.min(W * 0.36, H * 0.58);
        this.cx = W * 0.505;
        this.cy = H * 0.51;
        this.ph = z.h;
        this.px = gutter() * 0.9;
        this.py = z.y;
      } else {
        this.qr = Math.min(W * 0.68, z.h * 0.8);
        this.cx = W - gutter() - this.qr * 0.52;
        this.cy = z.y + this.qr * 0.57;
        this.ph = Math.min(z.h * 0.74, W * 0.75);
        this.px = gutter();
        this.py = z.y + z.h - this.ph;
      }
      if (!this.code) {
        this.code = new Path2D();
        const n = SHAPES.qr.length, clear = (i) => Math.abs(i - (n - 1) / 2) <= 6;
        SHAPES.qr.forEach((row, y) => {
          for (let x = 0; x < n; x++) {
            if (row[x] !== '1' || (clear(x) && clear(y))) continue;
            let run = 1;
            while (row[x + run] === '1' && !(clear(x + run) && clear(y))) run++;
            this.code.rect(x, y, run, 1.01);
            x += run - 1;
          }
        });
      }
    },
    art(ctx, s, arriving, zoom) {
      const unit = this.qr / 49;
      ctx.save();
      ctx.translate(this.cx, this.cy);
      ctx.rotate(this.tilt);
      ctx.scale(unit, unit);
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.roundRect(-24.5, -24.5, 49, 49, 2.4);
      ctx.fill();
      ctx.translate(-20.5, -20.5);
      ctx.fillStyle = '#000';
      ctx.fill(this.code);
      ctx.restore();
      const w = this.ph * 320 / 732;
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(this.px, this.py, w, this.ph, w * 0.1);
      ctx.fillStyle = '#0b0b0c';
      ctx.fill();
      ctx.save();
      ctx.clip();
      drawFootage(ctx, media[3], this.px, this.py, w, this.ph, zoom);
      ctx.restore();
      ctx.lineWidth = w * 0.022;
      ctx.strokeStyle = '#000';
      ctx.stroke();
      ctx.lineWidth = w * 0.009;
      ctx.strokeStyle = '#4a4a4e';
      ctx.stroke();
      ctx.restore();
    },
    subject() { return { x: this.cx, y: this.cy, w: this.qr * 1.12, h: this.qr * 1.12 }; },
    door(s) {
      const half = this.qr / 49 * 6, c = Math.cos(this.tilt), d = Math.sin(this.tilt);
      const points = [[-half, -half], [half, -half], [half, half], [-half, half]].map(([x, y]) => [this.cx + x * c - y * d, this.cy + x * d + y * c]);
      return quadDoor(points, place(this.cx, this.cy, 0.96 * 2 * half / Math.max(W, clearH), this.tilt, half * 0.06, half * 1.1, aircraftWorld, s));
    }
  };

  // The panel that tore on Southwest 812. The scroll unrolls the aircraft and opens it.
  const FLAT = SHAPES.panel[SHAPES.panel.length - 1][0], TURNED = 21, OPENING = SHAPES.panel[0][0] + 5;
  const flat = picture('../images/blackbox/unrolled-dark.webp');
  const aircraftWorld = {
    layout(section) {
      if (wide) {
        this.w = Math.min(W * 1.3, H * 0.8 / 0.378);
        this.x = W * 0.5 - this.w * 0.44;
        this.y = H * 0.05;
      } else {
        const z = tallZone(section);
        this.w = Math.min(W * 2, z.h / 0.378);
        this.x = W / 2 - this.w * 0.45;
        this.y = z.mid - this.w * 0.189;
      }
    },
    art(ctx, s, arriving, zoom) {
      const { x, y, w } = this, h = w * 484 / 1280;
      if (this.frame() === FLAT && flat.naturalWidth) drawPicture(ctx, flat, x, y, w, h, zoom);
      else drawFootage(ctx, media[4], x, y, w, h, zoom);
      // Unrolled, the skin runs past the footage's edge. Let it fall away into the dark.
      ctx.globalAlpha = smooth((this.frame() - 34) / 14);
      [[y - 1, y + h * 0.16], [y + h + 1, y + h * 0.84]].forEach(([from, to]) => {
        const fade = ctx.createLinearGradient(0, from, 0, to);
        fade.addColorStop(0, '#000');
        fade.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = fade;
        ctx.fillRect(x, Math.min(from, to), w, Math.abs(to - from));
      });
      ctx.globalAlpha = 1;
    },
    // The frame on screen, not the one asked for, so the doorway never leaves the panel. Once
    // it is flat a still takes over: a jump past here must not wait for the video to seek.
    frame() {
      if (still) return TURNED;
      return unrollFrame(place0) === FLAT ? FLAT : clamp(Math.floor(media[4].time * 30 + 0.01), 0, FLAT);
    },
    subject() { return { x: this.x + this.w * 0.4, y: this.y + this.w * 0.17, w: this.w * 0.46, h: this.w * 0.3 }; },
    panel() {
      const frame = this.frame(), rows = SHAPES.panel;
      const next = Math.max(1, rows.findIndex((row) => row[0] >= frame)), a = rows[next - 1], b = rows[next];
      const k = clamp((frame - a[0]) / (b[0] - a[0]), 0, 1), u = this.w / 1280;
      const at = a.map((v, i) => mix(v, b[i], k));
      const point = (i) => [this.x + at[i] * u, this.y + at[i + 1] * u];
      return { points: [point(1), point(3), point(5), point(7)], frame, label: at[9], u };
    },
    door() {
      const { points, frame } = this.panel(), [tl, tr, , bl] = points;
      const across = Math.hypot(tr[0] - tl[0], tr[1] - tl[1]), along = Math.atan2(tl[1] - bl[1], tl[0] - bl[0]);
      const k = 0.9 * across / Math.min(W, H), reach = k * Math.max(W, H) / 2 + across * 0.06;
      const cx = (tl[0] + tr[0]) / 2 - Math.cos(along) * reach, cy = (tl[1] + tr[1]) / 2 - Math.sin(along) * reach;
      return quadDoor(points, place(cx, cy, k, W > H ? along : along + Math.PI / 2, across * 0.04), smooth((frame - OPENING) / 10));
    },
    // The footage's own label crosses the doorway, so it goes back on top.
    over(ctx, s, zoom) {
      const { label, u, points, frame } = this.panel(), alpha = 1 - smooth((s - 0.45) * 5);
      // The panel's outline is redrawn as a line, so the edge you pass through stays sharp.
      ctx.beginPath();
      points.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
      ctx.closePath();
      ctx.globalAlpha = smooth((frame - OPENING) / 10);
      ctx.lineWidth = 1.8 * u;
      ctx.strokeStyle = '#fff';
      ctx.stroke();
      ctx.globalAlpha = 1;
      const source = this.frame() === FLAT ? flat : media[4].video;
      if (alpha <= 0 || (source === flat ? !flat.naturalWidth : source.readyState < 2)) return;
      ctx.globalAlpha = alpha * (1 - shadowAt(zoom));
      ctx.drawImage(source, 558, label, 200, 19, this.x + 558 * u, this.y + label * u, 200 * u, 19 * u);
      ctx.globalAlpha = 1;
    }
  };

  // The "Checked" stamp at the foot of every build, drawn large.
  const stampWorld = {
    layout(section) {
      const z = wide ? { y: H * 0.1, h: H * 0.82 } : tallZone(section);
      this.h = Math.min(z.h, wide ? W * 0.72 : W * 1.25);
      this.w = this.h * 760 / 1276;
      this.y = z.y;
      this.x = wide ? W * 0.765 - this.w / 2 : W - gutter() - this.w;
      this.r = wide ? Math.min(H * 0.205, W * 0.13) : Math.min(W * 0.25, z.h * 0.3);
      this.cx = wide ? this.x - this.r * 0.42 : gutter() + this.r * 0.96;
      this.cy = z.y + this.h * (wide ? 0.66 : 0.64);
      this.runes = this.runes || SHAPES.runes.map((d) => d && new Path2D(d));
    },
    art(ctx, s, arriving, zoom) {
      const { x, y, w, h, cx, cy, r } = this;
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, w * 0.05);
      ctx.fillStyle = '#0a1210';
      ctx.fill();
      ctx.clip();
      drawFootage(ctx, media[5], x, y, w, h, zoom);
      ctx.restore();
      ctx.lineWidth = w * 0.004;
      ctx.strokeStyle = '#2b4038';
      ctx.stroke();
      ctx.save();
      ctx.translate(cx, cy);
      ctx.fillStyle = '#0c1613';
      ctx.strokeStyle = '#7fd99a';
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, TAU);
      ctx.fill();
      ctx.lineWidth = r * 0.028;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.665, 0, TAU);
      ctx.setLineDash([r * 0.03, r * 0.05]);
      ctx.lineWidth = r * 0.018;
      ctx.stroke();
      ctx.rotate(turn);
      ctx.fillStyle = '#7fd99a';
      this.runes.forEach((rune) => {
        ctx.rotate(TAU / this.runes.length);
        if (!rune) return;
        ctx.save();
        ctx.translate(0, -r * 0.755);
        ctx.scale(r * 0.2, r * 0.2);
        ctx.fill(rune);
        ctx.restore();
      });
      ctx.restore();
    },
    door(s) { return ellipseDoor(this.cx, this.cy, this.r * 0.62, this.r * 0.62, 0.2, petWorld, s); }
  };

  // Necro-Pet's own 16 x 16 sprites, from its source: [x, y, w, h, colour, alpha, pulses].
  const G = '#00ff41', DARK = '#001a00', RED = '#ff4444', CRACK = '#003311', FADED = '#00d937';
  const PETS = [
    [[5, 2, 6, 2, G], [4, 4, 8, 2, G], [3, 6, 10, 4, G], [4, 10, 8, 2, G], [5, 12, 6, 2, G], [6, 3, 1, 3, CRACK], [7, 5, 2, 1, CRACK],
      [9, 6, 1, 4, CRACK], [8, 9, 1, 1, CRACK], [6, 7, 2, 2, '#00ff88', 1, 1]],
    [[2, 8, 3, 3, '#00dd33'], [4, 7, 3, 4, '#00ee44'], [6, 6, 4, 5, G], [9, 5, 4, 6, '#00ff55'], [11, 7, 2, 2, CRACK], [12, 7, 1, 1, RED, 1, 1],
      [12, 3, 1, 2, G], [13, 2, 1, 2, G], [14, 4, 1, 2, G], [3, 11, 1, 2, '#006622'], [5, 11, 1, 3, '#006622'], [7, 11, 1, 2, '#006622'],
      [9, 11, 1, 3, '#006622'], [1, 9, 1, 1, G, 1, 1], [14, 8, 1, 1, G, 1, 1]],
    [[2, 2, 12, 2, G], [1, 4, 14, 8, G], [2, 12, 12, 2, G], [3, 5, 4, 3, DARK], [9, 5, 4, 3, DARK], [4, 6, 2, 2, RED, 1, 1], [10, 6, 2, 2, RED, 1, 1],
      [7, 8, 2, 2, DARK], [4, 10, 8, 2, DARK], [5, 10, 1, 1, G], [7, 10, 1, 1, G], [9, 10, 1, 1, G], [6, 11, 1, 1, G], [8, 11, 1, 1, G],
      [10, 11, 1, 1, G], [1, 1, 2, 2, RED], [13, 1, 2, 2, RED], [0, 0, 1, 2, G], [15, 0, 1, 2, G]],
    [[4, 1, 8, 2, FADED], [3, 3, 10, 6, FADED], [4, 9, 8, 2, FADED], [4, 4, 3, 3, DARK], [9, 4, 3, 3, DARK], [5, 5, 1, 1, RED, 0.9, 1],
      [6, 8, 4, 2, DARK], [5, 11, 2, 2, G, 0.5, 1], [9, 11, 2, 2, G, 0.5, 1], [6, 13, 1, 2, G, 0.3, 1], [9, 13, 1, 2, G, 0.3, 1], [7, 14, 2, 1, G, 0.25]]
  ];
  // It lives out its life on the way in, and is a ghost by the time you arrive. The next
  // world is in the ghost's right eye.
  const petWorld = {
    layout(section) {
      const z = wide ? { h: H * 0.84, mid: H * 0.53 } : tallZone(section);
      const size = Math.min(z.h, wide ? W * 0.52 : W * 0.98);
      this.u = size / 15;
      this.x = (wide ? W * 0.345 : W / 2) - 8 * this.u;
      this.y = z.mid - 8 * this.u;
    },
    art(ctx, s, arriving) {
      const { x, y, u } = this, age = arriving > 0.86 ? 3 : arriving > 0.62 ? 2 : arriving > 0.36 ? 1 : 0;
      const beat = still ? 1 : 0.6 + 0.4 * Math.cos(clock / 320);
      const glow = ctx.createRadialGradient(x + 8 * u, y + 7 * u, u, x + 8 * u, y + 7 * u, 11 * u);
      glow.addColorStop(0, 'rgba(0, 120, 40, 0.34)');
      glow.addColorStop(1, 'rgba(0, 60, 20, 0)');
      ctx.fillStyle = glow;
      ctx.fillRect(x - 4 * u, y - 5 * u, 24 * u, 24 * u);
      const lift = this.lift();
      PETS[age].forEach(([px, py, w, h, colour, alpha, pulse]) => {
        ctx.globalAlpha = (alpha || 1) * (pulse ? beat : 1);
        ctx.fillStyle = colour;
        // The hair of overlap closes seams between neighbouring rects.
        ctx.fillRect(x + px * u, y + (py - lift) * u, w * u + u * 0.01, h * u + u * 0.01);
      });
      ctx.globalAlpha = 1;
    },
    subject() { return { x: this.x + 8 * this.u, y: this.y + 8 * this.u, w: 16 * this.u, h: 16 * this.u }; },
    // Hovers in whole pixels while you look at it, and holds still as you go in.
    lift: () => (still || place0.i !== 6 || place0.s > 0.02 ? 0 : Math.round(1.5 + 1.5 * Math.sin(clock / 700)) / 4),
    door(s, arriving) {
      const { x, y, u } = this;
      const door = rectDoor(x + 9 * u, y + (4 - this.lift()) * u, 3 * u, 3 * u, 0);
      door.alpha = arriving > 0.86 ? 1 : 0;
      return door;
    }
  };

  // One silver medal and three bronze: in a row, or two by two in a tall window. The doorway
  // is in the first bronze, so the silver keeps its face.
  const medalWorld = {
    layout(section) {
      const pitch = 2.14, across = wide ? 4 : 2;
      let left, middle;
      if (wide) {
        const roles = box(section, '.roles'), top = 74, room = roles.y - top - H * 0.05;
        this.r = Math.max(8, Math.min(room / 2.1, roles.w / (3 * pitch + 2)));
        left = roles.x + roles.w / 2;
        middle = top + room / 2 + 4;
      } else {
        const z = tallZone(section);
        this.r = Math.min(z.h * 0.94, W * 0.86) / (pitch + 2);
        left = W / 2;
        middle = z.mid;
      }
      this.spots = [0, 1, 2, 3].map((n) => ({
        cx: left + (n % across - (across - 1) / 2) * pitch * this.r,
        cy: middle + (Math.floor(n / across) - (4 / across - 1) / 2) * pitch * this.r
      }));
    },
    art(ctx) {
      const { r } = this;
      this.spots.forEach(({ cx, cy }, n) => {
        const tones = n ? BRONZE : SILVER;
        const metal = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
        tones.forEach((colour, i) => metal.addColorStop(i / 3, colour));
        const face = ctx.createLinearGradient(cx - r, cy + r, cx + r, cy - r);
        [1, 2, 1, 0].forEach((c, i) => face.addColorStop(i / 3, tones[c]));
        [[1, metal], [0.86, face], [0.835, metal]].forEach(([k, fill]) => {
          ctx.beginPath();
          ctx.arc(cx, cy, r * k, 0, TAU);
          ctx.fillStyle = fill;
          ctx.fill();
        });
        ctx.beginPath();
        for (let k = 0; k < 10; k++) {
          const a = -Math.PI / 2 + k * Math.PI / 5, reach = r * (k % 2 ? 0.2 : 0.48);
          ctx.lineTo(cx + Math.cos(a) * reach, cy + Math.sin(a) * reach);
        }
        ctx.fillStyle = face;
        ctx.fill();
      });
    },
    door() { const { cx, cy } = this.spots[1]; return ellipseDoor(cx, cy, this.r * 0.8, this.r * 0.8); }
  };

  // His email, set like the name. The first o leads back to the start.
  const emailWorld = {
    layout(section) {
      const lines = wide ? SHAPES.email : SHAPES.emailTall, pitch = wide ? 0.98 : 0.86;
      const width = Math.max(...lines.map((line) => line.box[2])), size = Math.min((W - 2 * gutter()) / width, H * (wide ? 0.31 : 0.15));
      const x = gutter() - size * 0.03;
      this.size = size;
      this.lines = setType(section, lines, x, wide ? H * 0.5 - size * 0.12 : H * 0.29 + size * 0.3, size, pitch);
      const last = this.lines[this.lines.length - 1];
      section.querySelector('h2').style.bottom = H - (this.lines[0].y - size * 0.72) + 26 + 'px';
      section.querySelector('.links').style.top = last.y + (wide ? size * 0.24 : 0) + Math.max(28, H * 0.05) + 'px';
      section.querySelectorAll('h2, .links').forEach((el) => { el.style.left = x + size * 0.03 + 'px'; });
    },
    art(ctx) { this.lines.forEach(({ line, x, y }, i) => drawType(ctx, line, x, y, this.size, !i && LETTER_HOLE)); },
    door() { const { line, x, y } = this.lines[0]; return typeDoor(line, x, y, this.size, LETTER_HOLE); }
  };

  const worlds = [nameWorld, ouroraWorld, speedWorld, pairWorld, aircraftWorld, stampWorld, petWorld, medalWorld, emailWorld];

  /* ---------- Scroll track ---------- */

  const STEPS = 160;
  let stops = [], legs = []; // stops[i]: scroll position where world i is at rest

  // Between two stops the camera idles, pulls away, falls, and settles.
  function buildTrack() {
    stops = [0];
    legs = worlds.map((world, i) => {
      const zoom = Math.log(1 / scaleOf(world.door(1, 1).inner));
      const rest = H * (i === 0 ? 0.04 : i === 4 ? 1.15 : 0.42), settle = H * 0.42;
      const fall = H * clamp(0.62 * zoom, 1, 2.1), length = Math.round(rest + fall + settle);
      const table = new Float32Array(STEPS + 1);
      for (let n = 1; n <= STEPS; n++) {
        const at = (n - 0.5) / STEPS * length, ramp = H * 0.5;
        table[n] = table[n - 1] + 0.02 + 0.98 * smooth((at - rest) / ramp) * smooth((length - settle - at) / ramp + 0.12);
      }
      const total = table[STEPS];
      table.forEach((v, n) => { table[n] = v / total; });
      stops.push(stops[i] + length);
      return { zoom, length, rest, table };
    });
    space.parentElement.style.height = still ? '' : stops[COUNT - 1] + screenH + 'px';
  }

  function locate(x) {
    x = clamp(x, 0, stops[COUNT]);
    let i = 0;
    while (i < COUNT - 1 && x >= stops[i + 1]) i++;
    const { length, table } = legs[i], at = clamp((x - stops[i]) / length, 0, 1) * STEPS, n = Math.min(STEPS - 1, Math.floor(at));
    return { i, s: mix(table[n], table[n + 1], at - n), into: x - stops[i] };
  }

  // Which frame of the unroll the scroll asks for: turning on the way in, unrolling at rest.
  function unrollFrame({ i, s, into }) {
    if (i < 3) return 0;
    if (i === 3) return Math.round(TURNED * smooth((s - 0.4) / 0.6));
    if (i > 4) return FLAT;
    return Math.round(mix(TURNED, FLAT, clamp((into / H - 0.14) / 0.95, 0, 1)));
  }

  /* ---------- Rendering ---------- */

  const canvas = document.createElement('canvas');
  canvas.className = 'space-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  const ctx = canvas.getContext('2d', { alpha: false });
  const nav = document.querySelector('.nav'), zoomLabel = nav.querySelector('.nav-zoom');
  const navLinks = Array.from(document.querySelectorAll('#nav-list a'));

  let x = 0, clock = 0, awake = true, place0 = { i: 0, s: 0, into: 0 };
  let views = [], doorway = null;

  function wake() { awake = true; }

  function covers(door, view) {
    const back = invert(view);
    return [[0, 0], [W, 0], [W, screenH], [0, screenH]].every(([px, py]) => door.has(...apply(back, px, py)));
  }

  // Draws world n and, through its doorway, everything further in that is big enough to see.
  function drawWorld(c, n, view, depth) {
    const i = n % COUNT, world = worlds[i];
    const ahead = n - place0.i;
    const arriving = ahead <= 0 ? 1 : ahead === 1 ? place0.s : 0, s = ahead === 0 ? place0.s : ahead < 0 ? 1 : 0;
    const door = world.door(s, arriving), alpha = door.alpha == null ? 1 : door.alpha;
    const next = compose(view, door.inner), size = scaleOf(next) * Math.max(W, H);
    const hidden = alpha === 1 && covers(door, view);
    if (!hidden) {
      setView(c, view);
      world.art(c, s, arriving, scaleOf(view));
    }
    // Held close, a world is only its subject; its text arrives as it settles into place.
    const text = hidden ? 0 : arriving < 1 && world.subject && world.subject() ? smooth((arriving - 0.64) / 0.24) : 1;
    if (views[i] === undefined) views[i] = { view, n, alpha: text };
    if (alpha === 0) return;
    c.save();
    setView(c, view);
    if (!hidden) {
      c.beginPath();
      door.path(c);
      c.globalAlpha = alpha;
      c.fillStyle = '#000';
      c.fill();
      c.clip();
    }
    if (size > 5 && depth < 5) {
      const before = Object.keys(views);
      drawWorld(c, n + 1, next, depth + 1);
      // A doorway that is still opening shows its text at the same strength.
      if (alpha < 1) Object.keys(views).forEach((key) => { if (!before.includes(key)) views[key].alpha *= alpha; });
    }
    c.restore();
    c.globalAlpha = 1;
    if (world.over && !hidden) {
      setView(c, view);
      world.over(c, s, scaleOf(view));
    }
  }

  function setView(c, m) { c.setTransform(dpr * m.ar, dpr * m.ai, -dpr * m.ai, dpr * m.ar, dpr * m.bx, dpr * m.by); }

  // Runs `write` only if `value` differs from last time: untouched elements cost no style work.
  const written = new Map([nav, ...sections].map((el) => [el, {}]));
  function changed(el, what, value, write) {
    const before = written.get(el);
    if (before[what] === value) return;
    before[what] = value;
    write();
  }

  function render() {
    place0 = locate(x);
    turn = x / H * 0.35;
    const { i, s } = place0;
    const view = camera(worlds[i].door(s, 1).inner, s);
    views = [];
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    // Rolling can uncover a corner of the world outside this one.
    let from = i, outer = view;
    if (i > 0) {
      const door = worlds[i - 1].door(1, 1);
      const around = compose(view, invert(door.inner));
      if (!covers(door, around)) { from = i - 1; outer = around; }
    }
    drawWorld(ctx, from, outer, 0);

    sections.forEach((section, n) => {
      const shown = views[n], scale = shown ? scaleOf(shown.view) : 0;
      const alpha = shown && scale > 0.012 && scale < 9 ? shown.alpha : 0;
      // A hidden section waits at full size, so keyboard focus can still reach its links.
      const m = alpha ? shown.view : IDENTITY;
      changed(section, 'opacity', alpha, () => { section.style.opacity = alpha; });
      const place = `matrix(${m.ar},${m.ai},${-m.ai},${m.ar},${m.bx},${m.by})`;
      changed(section, 'transform', place, () => { section.style.transform = place; });
      section.classList.toggle('is-here', alpha > 0 && scale > 0.6 && scale < 2.5);
    });
    doorway = s > 0.6 && i + 1 < COUNT ? { n: i + 1, view: compose(view, worlds[i].door(s, 1).inner) } : { n: i, view };

    if (worlds[2].onSeen && views[2] && scaleOf(views[2].view) > 0.45) worlds[2].onSeen();

    const here = i === COUNT - 1 ? i : Math.round(i + s);
    changed(nav, 'here', here, () => navLinks.forEach((link, n) => {
      if (n + 1 === here) link.setAttribute('aria-current', 'true');
      else link.removeAttribute('aria-current');
    }));
    let log = s * legs[i].zoom;
    for (let n = 0; n < i; n++) log += legs[n].zoom;
    const zoom = Math.exp(log), unit = Math.pow(10, Math.max(0, Math.floor(Math.log10(zoom)) - 2));
    const label = (zoom < 10 ? zoom.toFixed(1) : (Math.round(zoom / unit) * unit).toLocaleString('en')) + '\u00d7';
    changed(nav, 'label', label, () => { zoomLabel.textContent = label; });
    const shade = i ? 1 : smooth(s * 5).toFixed(2); // at rest the first world keeps clear of the nav
    changed(nav, 'shade', shade, () => nav.style.setProperty('--shade', shade));
  }

  /* ---------- Footage ---------- */

  // Only what can be seen plays. The next world in is fetched ahead of time, and pictures two ahead.
  function driveFootage() {
    media.forEach((item, n) => {
      if (!item) return;
      const ahead = n - place0.i;
      if (ahead >= -1 && ahead <= 2) {
        item.poster.fetch();
        if (n === 4) flat.fetch();
        if (ahead < 2 && item.video.preload !== 'auto') item.video.preload = 'auto';
      }
      if (n === 4) {
        const want = (unrollFrame(place0) + 0.5) / 30;
        if (views[4] && item.video.readyState >= 1 && !item.video.seeking && Math.abs(item.video.currentTime - want) > 0.02) item.video.currentTime = want;
        return;
      }
      const shown = views[n], size = shown ? scaleOf(shown.view) : 0;
      const play = size * W > (ahead < 2 ? 40 : 200) && size < 12;
      if (play === item.playing) return;
      item.playing = play;
      if (play) item.video.play().catch(() => { item.playing = false; });
      else item.video.pause();
    });
  }

  function stopFootage() {
    media.forEach((item) => {
      if (!item || !item.playing) return;
      item.playing = false;
      item.video.pause();
    });
  }

  /* ---------- Travel ---------- */

  let flight = null, last = 0, paused = false;

  function flyTo(target, ms, after) {
    if (still) { sections[stops.indexOf(target)].scrollIntoView(); if (after) after(); return; }
    flight = { from: x, to: target, start: performance.now(), ms, after };
  }

  function goTo(n, quick) {
    const target = stops[n], legsAway = Math.abs(n - place0.i - place0.s);
    flyTo(target, quick ? 420 : clamp(700 + 420 * legsAway, 900, 3000));
  }

  function frame(now) {
    requestAnimationFrame(frame);
    if (paused) { last = now; return; }
    const dt = Math.min(64, now - last);
    last = now;
    clock = now;
    const before = x;
    if (flight && flight.opening && window.scrollY > 1) flight = null; // already on the move
    if (flight) {
      const k = clamp((now - flight.start) / flight.ms, 0, 1);
      x = mix(flight.from, flight.to, flight.opening ? 1 - Math.pow(1 - k, 3) : k < 0.5 ? 2 * k * k : 1 - 2 * (1 - k) * (1 - k));
      if (!flight.opening) window.scrollTo(0, x);
      if (k === 1) { const { after } = flight; flight = null; if (after) after(); }
    } else {
      const goal = window.scrollY;
      x = Math.abs(goal - x) < 0.3 ? goal : mix(x, goal, 1 - Math.exp(-dt / 75));
    }
    if (Math.abs(eyeX - pointerX) + Math.abs(eyeY - pointerY) > 0.002) {
      pointerX = mix(pointerX, eyeX, 1 - Math.exp(-dt / 160));
      pointerY = mix(pointerY, eyeY, 1 - Math.exp(-dt / 160));
      wake();
    }
    if (x !== before || views[6]) wake();
    if (!awake) return;
    awake = false;
    render();
    driveFootage();
  }

  /* ---------- Input ---------- */

  let eyeX = 0, eyeY = 0;

  function overDoor(event) {
    const onLink = event.target.closest('a, button, .text, .race, .hero-foot');
    if (!doorway || (onLink && onLink.id !== 'email')) return false;
    return worlds[doorway.n].door(0, 1).has(...apply(invert(doorway.view), event.clientX, event.clientY));
  }

  function listen() {
    window.addEventListener('pointermove', (event) => {
      if (event.pointerType !== 'mouse') return;
      eyeX = event.clientX / W * 2 - 1;
      eyeY = event.clientY / H * 2 - 1;
      space.classList.toggle('over-door', overDoor(event));
    }, { passive: true });

    // Clicking a doorway goes through it. The one in the email comes out at the start.
    space.addEventListener('click', (event) => {
      if (event.detail === 0) return; // Enter on the email link still writes an email.
      if (!overDoor(event)) return;
      event.preventDefault();
      const next = doorway.n + 1;
      if (next < COUNT) goTo(next);
      else flyTo(stops[COUNT], 2600, () => { x = 0; window.scrollTo(0, 0); });
    });

    ['wheel', 'touchstart', 'pointerdown', 'keydown'].forEach((type) => window.addEventListener(type, (event) => {
      if (type === 'keydown' && !/^(Arrow|Page|Home|End| )/.test(event.key)) return;
      flight = null;
    }, { passive: true }));

    // Focus that lands on a link in another world brings you to that world.
    space.addEventListener('focusin', (event) => {
      const n = sections.indexOf(event.target.closest('.world'));
      if (n < 0 || (flight && Math.abs(flight.to - stops[n]) < 1)) return;
      if (Math.abs(place0.i + place0.s - n) > 0.12) goTo(n, true);
    });

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) stopFootage();
      else wake();
    });

    window.addEventListener('hashchange', () => { const n = hashWorld(); if (n >= 0) goTo(n); });
  }

  const hashWorld = () => sections.findIndex((section) => '#' + section.id === (window.location.hash === '#work' ? '#ourora' : window.location.hash));

  /* ---------- Size ---------- */

  function measure() {
    W = root.clientWidth;
    H = still ? Math.max(560, window.innerHeight) : space.clientHeight;
    screenH = still ? H : canvas.clientHeight || H;
    clearH = 2 * screenH - H;
    dpr = Math.min(2, window.devicePixelRatio || 1);
    wide = W >= 740 && W > H * 1.08;
    root.classList.toggle('wide', wide);
    root.style.setProperty('--w', W + 'px');
    root.style.setProperty('--h', H + 'px');
    root.style.setProperty('--u', wide ? clamp(Math.min(W / 1440, H / 860), 0.5, 1.5) : clamp(Math.min(W / 390, H / 800), 0.72, 1.7));
    worlds.forEach((world, i) => world.layout(sections[i]));
  }

  function resize() {
    if (root.clientWidth < 100) return; // a window with no size yet
    const launch = flight && flight.opening;
    const at = stops.length ? locate(x) : null, share = at && at.into / legs[at.i].length;
    measure();
    buildTrack();
    if (still) { drawStills(); return; }
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(screenH * dpr);
    ctx.imageSmoothingQuality = 'high';
    if (at) {
      x = stops[at.i] + share * legs[at.i].length;
      if (launch) { flight.from = legs[0].length * 0.62; wake(); return; }
      window.scrollTo(0, x);
      flight = null;
    }
    wake();
  }

  function drawStills() {
    if (!legs.length) return;
    media.forEach((item) => { if (item) item.poster.fetch(); });
    sections.forEach((section, n) => {
      let sheet = section.querySelector('canvas');
      if (!sheet) {
        sheet = document.createElement('canvas');
        sheet.setAttribute('aria-hidden', 'true');
        section.prepend(sheet);
      }
      sheet.width = Math.round(W * dpr);
      sheet.height = Math.round(H * dpr);
      place0 = { i: n, s: 0, into: 0 };
      views = [];
      drawWorld(sheet.getContext('2d'), n, IDENTITY, 0);
    });
  }

  /* ---------- Start ---------- */

  window.Through = {
    still,
    // Stops drawing and playback while a case study covers the page.
    pause(on) {
      paused = on;
      if (on) stopFootage();
      else wake();
    },
    show(id) {
      const n = sections.findIndex((section) => section.querySelector(`[data-detail-open="${id}"]`));
      if (n < 0) return;
      flight = null;
      x = stops[n];
      if (still) sections[n].scrollIntoView();
      else window.scrollTo(0, x);
      wake();
    },
    goTo: (hash) => { const n = sections.findIndex((section) => '#' + section.id === hash); if (n >= 0) goTo(n); return n >= 0; },
    whenRaceSeen(run) { worlds[2].onSeen = () => { worlds[2].onSeen = null; run(); }; }
  };

  if (!still) space.prepend(canvas);
  resize();
  window.addEventListener('resize', resize);
  if (document.fonts) document.fonts.ready.then(resize);
  if (!still) {
    const n = hashWorld();
    if (n > 0) window.scrollTo(0, stops[n]);
    x = window.scrollY;
    if (x < 2 && !window.location.hash) {
      // Opens already inside the o, then pulls back until the letter is part of a name.
      x = legs[0].length * 0.62;
      flight = { from: x, to: 0, ms: 1900, opening: true };
    }
    listen();
    // The opening counts from the first frame shown: the browser may have prepared the page earlier.
    requestAnimationFrame((now) => {
      last = now;
      if (flight && flight.opening) flight.start = now + 150;
      frame(now);
    });
  }
})();
