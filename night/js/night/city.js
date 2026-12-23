/**
 * The night city behind the page. Every lit window is one real commit.
 *
 * The same lights appear twice: first spread over the dark city so that, from the opening
 * camera only, they spell the name in the page's own <h1>; then on the six towers. Scrolling
 * hands each light from one place to the other, walks the camera from tower to tower, plays
 * each project's footage across its windows until the facade is the screen, and finally puts
 * the lights out until one is left beside the email address.
 *
 * The page works without any of this: see html.has-city in css/style.css.
 */
import { openGL, toolkit } from './gl.js';
import { TOWERS, COMMITS, LAMPS, NAME_AT, buildings, letterBlock, towerWindows, window3d, random } from './plan.js';
import * as shaders from './shaders.js';

const root = document.documentElement;
const canvas = document.querySelector('#city');
const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const ramp = (v, from, to) => clamp((v - from) / (to - from || 1e-6));
const smooth = (t) => t * t * (3 - 2 * t);
const mix = (a, b, t) => a + (b - a) * t;

/* ---------- Scene ---------- */

const gl = openGL(canvas);
if (!gl) throw new Error('no WebGL 2');
const kit = toolkit(gl);
const paint = {
  facade: kit.program({ vertex: shaders.facade.vertex, fragment: shaders.facade.fragment(LAMPS.length) }),
  street: kit.program({ vertex: shaders.street.vertex, fragment: shaders.street.fragment(LAMPS.length) }),
  sky: kit.program(shaders.sky), windows: kit.program(shaders.windows), screen: kit.program(shaders.screen),
  points: kit.program(shaders.points), blur: kit.program(shaders.blur), develop: kit.program(shaders.develop)
};

// What the shaders read, by the names they use.
const QUIET = 5;     // places kept dark for words; the last is always the nav
const shared = {
  uCamera: new Float32Array(16), uLens: new Float32Array(16), uEye: [0, 0, 0], uMirror: 1, uFogStart: 100, uFog: 0.011,
  uTime: 0, uLamps: 1, uQuiet: new Float32Array(QUIET * 4), uLampAt: new Float32Array(LAMPS.flat()),
  uReflection: null, uStreaks: null, uPixels: [1, 1]
};
const film = {
  uFilm: kit.texture(), uFilmFit: [1, 1, 0, 0], uFilmOn: 0, uFilmMix: 0, uTower: -9,
  uResolve: 0, uFocus: 0, uSettled: 0, uShow: 0, uLastAt: [0, 0, 0], uScreenAt: [0, 0, 0, 0], uScreenSize: [1, 1]
};
gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));

const QUAD = new Float32Array([-0.5, -0.5, 0.5, -0.5, 0.5, 0.5, -0.5, -0.5, 0.5, 0.5, -0.5, 0.5]);
// A unit box, each face wound to be seen from outside.
const boxCorners = [], boxNormals = [];
[[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].forEach((n) => {
  const u = n[1] ? [n[1], 0, 0] : [n[2], 0, -n[0]], v = n[1] ? [0, 0, -1] : [0, 1, 0];
  for (let i = 0; i < 12; i += 2) {
    boxCorners.push(...n.map((_, k) => n[k] / 2 + u[k] * QUAD[i] + v[k] * QUAD[i + 1]));
    boxNormals.push(...n);
  }
});

const blocks = buildings();
// Lamp posts and the rooftop clutter are boxes without windows.
const clutter = [];
{
  const rnd = random(7);
  LAMPS.forEach(([x, z]) => clutter.push({ x, z: z + 0.04, yaw: 0, w: 0.07, h: 2.66, d: 0.07 }));
  blocks.forEach((b) => {
    if (b.z < -40) return;
    const n = 1 + Math.floor(rnd() * 2);
    for (let i = 0; i < n; i++) {
      const w = b.w * (0.12 + rnd() * 0.22);
      clutter.push({ x: b.x + (rnd() - 0.5) * (b.w - w) * 0.8, z: b.z - b.d * 0.3, yaw: b.yaw, w, h: b.h + 0.5 + rnd() * 1.1, d: b.d * 0.3 });
    }
  });
}
const LETTERS = 11;   // buildings that carry the name, placed by writeName()
const boxes = (list) => [
  [(b) => [b.x, b.z, b.yaw, b.seed], 4], [(b) => [b.w, b.h, b.d], 3],
  [(b) => [b.cell[0], b.cell[1], b.cols, b.rows], 4], [(b) => [b.base, b.win[0], b.win[1]], 3]
].map(([row, size]) => [new Float32Array(list.flatMap(row)), size, 1]);
const plain = { cell: [1, 1], cols: 0, rows: 0, base: 0, win: [0, 0], seed: 0.5 };
const solid = [...Array.from({ length: LETTERS }, () => ({ ...plain, x: 0, z: 0, yaw: 0, w: 0, h: 0, d: 0 })), ...blocks, ...clutter.map((c) => ({ ...plain, ...c }))];
const boxShape = kit.shape([[new Float32Array(boxCorners), 3], [new Float32Array(boxNormals), 3], ...boxes(solid)], 36, solid.length);
const quad = kit.shape([[QUAD, 2]], 6, 1);     // the street, the sky, a tower's screen and every full-screen pass

/* ---------- Lights ---------- */

const rnd = random(5);
const threshold = Array.from({ length: COMMITS }, () => rnd());   // when light i leaves the name for its tower

// Two sets of the same lights. level is how lit each one is; dark(From|Until) is a switch being thrown.
function lightSet() {
  const data = {
    place: new Float32Array(COMMITS * 4), size: new Float32Array(COMMITS * 4), uv: new Float32Array(COMMITS * 4),
    seed: new Float32Array(COMMITS * 4), light: new Float32Array(COMMITS * 2)
  };
  const shape = kit.shape([[QUAD, 2], [data.place, 4, 1], [data.size, 4, 1], [data.uv, 4, 1], [data.seed, 4, 1], [data.light, 2, 1]], 6, COMMITS);
  const set = {
    data, shape, list: [], onAt: new Float64Array(COMMITS).fill(-9), lit: new Uint8Array(COMMITS),
    darkFrom: new Float64Array(COMMITS), darkUntil: new Float64Array(COMMITS)
  };
  set.fill = (list) => {
    set.list = list;
    data.size.fill(0);
    list.forEach((w, i) => {
      data.place.set([w.x, w.y, w.z, w.yaw], i * 4);
      data.size.set([w.w, w.h, w.cell[0], w.cell[1]], i * 4);
      data.uv.set([...w.uv, ...w.duv], i * 4);
      data.seed.set(w.seed, i * 4);
      data.light[i * 2 + 1] = w.tower;
    });
    Object.values(data).forEach((array, i) => shape.update(i + 1, array));
  };
  return set;
}
const nameLights = lightSet(), towerLights = lightSet();
{
  const list = towerWindows();
  // The last one on: a warm room, some way up the tallest tower.
  const last = list.findIndex((w) => w.tower === 0 && w.col === 19 && w.row === 21);
  towerLights.last = last;
  const home = list[last];
  home.seed[0] = 0.2;
  film.uLastAt = [home.x, home.y, home.z];
  towerLights.fill(list);
  // Lights go out from the edges of the city towards it.
  towerLights.out = list.map((w, i) => (i === last ? 9 : clamp(
    0.62 * (1 - Math.min(1, Math.hypot(w.x - home.x, (w.y - home.y) * 1.2) / 70)) + 0.36 * w.seed[3])));
}

function flip(set, now, wantLit, dt) {
  const { light, seed } = set.data;
  let moving = false;
  for (let i = 0; i < set.list.length; i++) {
    const lit = wantLit(i) && !(now >= set.darkFrom[i] && now < set.darkUntil[i]) ? 1 : 0;
    if (lit && !set.lit[i]) set.onAt[i] = now;
    set.lit[i] = lit;
    if (now < set.darkUntil[i]) moving = true;
    let target = lit;
    const kind = seed[i * 4], since = now - set.onAt[i];
    const tube = kind > 0.86 && kind < 0.965;
    // Office tubes stutter before they catch; bulbs warm up and fade.
    if (lit && tube && !still && since < 0.55) {
      target = Math.sin(since * 61 + seed[i * 4 + 1] * 40) > 0.25 ? 0.9 : 0.04;
      moving = true;
    }
    const level = light[i * 2];
    if (level === target) continue;
    const rate = still ? 1 : 1 - Math.exp(-dt / (tube ? 0.018 : target > level ? 0.085 : 0.06));
    const next = level + (target - level) * rate;
    light[i * 2] = Math.abs(next - target) < 0.004 ? target : next;
    moving = true;
  }
  if (moving) set.shape.update(5, light);
  return moving;
}

/* ---------- Footage ---------- */

const footage = TOWERS.map((tower) => {
  const video = document.querySelector(`[data-tower="${tower.id}"] video`);
  if (!video) return null;
  // data-hold: rest on the last frame this many seconds before starting over.
  const hold = Number(video.dataset.hold) || 0;
  let endedAt = 0;
  if (hold) {
    video.loop = false;
    video.addEventListener('ended', () => { endedAt = clock; });
  }
  const clip = {
    video, fresh: true, asked: false,
    play() {
      if (!video.paused || clip.asked || (video.ended && clock - endedAt < hold)) return;
      clip.asked = true;       // a phone saving power says no: ask again after the next touch, not every frame
      video.play().then(() => { clip.asked = false; }, () => {});
    },
    pause() {
      if (!video.paused) video.pause();
      clip.asked = false;
    },
    /** Hands the frame on show to the shaders; false if they already have it. */
    develop() {
      if (!clip.fresh && film.of === clip) return false;
      clip.fresh = !video.requestVideoFrameCallback;
      film.of = clip;
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, film.uFilm);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);
      // Crop to the facade's shape, like object-fit: cover.
      const shape = video.videoWidth / video.videoHeight || tower.aspect;
      const sx = Math.min(1, tower.aspect / shape), sy = Math.min(1, shape / tower.aspect);
      film.uFilmFit = [sx, sy, (1 - sx) / 2, (1 - sy) / 2];
      return true;
    }
  };
  if (video.requestVideoFrameCallback) {
    video.requestVideoFrameCallback(function next() {
      clip.fresh = true;
      video.requestVideoFrameCallback(next);
    });
  }
  return clip;
});
const pauseFootage = (except) => footage.forEach((clip) => { if (clip && clip !== except) clip.pause(); });

// Street lamps, then the red beacons on the tallest roofs. Neither is a window.
const beacons = [TOWERS[0], ...blocks.filter((b) => b.z < -50 && b.h > 58).filter((_, i) => i % 3 === 0)];
const ROOFS = [0, 3, 5];     // letters with a beacon on top
const points = [...LAMPS.map(([x, z]) => [x, 2.72, z, 0]), ...ROOFS.map(() => [0, -50, 0, 1]),
  ...beacons.map((b) => [b.x, (b.top || b.h) + 0.9, b.z - 2, 1])];
const pointAt = new Float32Array(points.flat());
const pointShape = kit.shape([[QUAD, 2], [pointAt, 4, 1]], 6, points.length);

/* ---------- Darkroom: reflection, glow and grain ---------- */

let targets = null;

function pass(program, to, uniforms) {
  if (to) to.bind();
  else {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
  }
  kit.use(program, uniforms);
  quad.draw();
}
function blur(from, to, x, y) {
  pass(paint.blur, to, { uFrom: from.texture, uStep: [x / to.width, y / to.height] });
}
function blurInto(from, a, b) {
  blur(from, a, 1, 0);
  blur(a, b, 0, 1);
}

let quality = 1, blank = true;     // blank: a new size empties the picture
function resizeTargets() {
  // At most 2x, and never more pixels than a mid-range laptop can develop in a frame.
  const ratio = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(2.6e6 * quality / (view.w * view.h)));
  const w = Math.floor(view.w * ratio), h = Math.floor(view.h * ratio);
  if (targets && canvas.width === w && canvas.height === h) return;
  canvas.width = w;
  canvas.height = h;
  blank = true;
  if (targets) Object.values(targets).forEach((t) => t.dispose());
  const { target } = kit;
  targets = {
    scene: target(w, h, { samples: 4, depth: true, format: gl.RGBA16F }),
    mirror: target(w / 2, h / 2, { depth: true }),
    streakA: target(w / 4, h / 4), streakB: target(w / 4, h / 4),
    nearA: target(w / 4, h / 4), nearB: target(w / 4, h / 4),
    wideA: target(w / 16, h / 16), wideB: target(w / 16, h / 16)
  };
  shared.uReflection = targets.mirror.texture;
  shared.uStreaks = targets.streakB.texture;
  shared.uPixels = [w, h];
}

function drawCity(to, mirror) {
  shared.uMirror = mirror;
  to.bind();
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.enable(gl.DEPTH_TEST);
  gl.enable(gl.CULL_FACE);
  gl.frontFace(mirror > 0 ? gl.CCW : gl.CW);       // a reflection turns every face inside out
  kit.use(paint.facade, shared);
  boxShape.draw();
  gl.disable(gl.CULL_FACE);
  if (mirror > 0) {
    kit.use(paint.street, shared);
    quad.draw();
  }
  kit.use(paint.sky, shared);
  quad.draw();
  kit.use(paint.windows, shared, film);
  nameLights.shape.draw();
  towerLights.shape.draw();
  gl.enable(gl.BLEND);
  gl.depthMask(false);
  if (film.uShow > 0) {
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    kit.use(paint.screen, shared, film);
    quad.draw();
  }
  gl.blendFunc(gl.ONE, gl.ONE);
  kit.use(paint.points, shared);
  pointShape.draw();
  gl.depthMask(true);
  gl.disable(gl.BLEND);
  gl.disable(gl.DEPTH_TEST);
  to.resolve();
}

function draw() {
  blank = false;
  drawCity(targets.mirror, -1);
  // Wet asphalt smears lights towards the eye.
  blur(targets.mirror, targets.streakA, 0, 1.2);
  blur(targets.streakA, targets.streakB, 0, 4);
  drawCity(targets.scene, 1);
  blurInto(targets.scene, targets.nearA, targets.nearB);
  blurInto(targets.nearB, targets.wideA, targets.wideB);
  pass(paint.develop, null, {
    uScene: targets.scene.texture, uNear: targets.nearB.texture, uWide: targets.wideB.texture,
    uGlow: 1 - 0.55 * film.uResolve, uGrain: still ? 1 : (shared.uTime * 7.13) % 61
  });
}

/* ---------- Camera ---------- */

// A pose is a place, a direction and a lens shift: the shift slides the picture across the
// film the way an architect's camera does, so uprights stay upright and a facade seen
// head-on fills an exact rectangle of the page.
const view = { w: 1, h: 1, tan: 0.3 };

function project(pose, [x, y, z]) {
  const dx = x - pose.x, dy = y - pose.y, dz = z - pose.z;
  const c = Math.cos(pose.yaw), s = Math.sin(pose.yaw);
  const rx = c * dx - s * dz, rz = s * dx + c * dz;
  const cp = Math.cos(pose.pitch), sp = Math.sin(pose.pitch);
  const ry = cp * dy + sp * rz, depth = sp * dy - cp * rz;
  return [rx / (depth * view.tan * view.w / view.h) + pose.sx, ry / (depth * view.tan) + pose.sy, depth];
}

/** Camera that puts a w x h facade into rect {x, y, w, h} (page pixels). back > 1 stands further away. */
function frame(centre, yaw, w, h, rect, { back = 1, turn = 0, pitch = 0, slide = 0, eye = 1.1 } = {}) {
  const distance = back * Math.max(h / (rect.h / view.h * 2 * view.tan), w / (rect.w / view.h * 2 * view.tan));
  const at = yaw + turn;
  const pose = {
    x: centre[0] + Math.sin(at) * distance + Math.cos(yaw) * slide, y: eye,
    z: centre[2] + Math.cos(at) * distance - Math.sin(yaw) * slide,
    yaw: at, pitch, sx: 0, sy: 0, focus: distance
  };
  const [nx, ny] = project(pose, centre);
  pose.sx = (rect.x + rect.w / 2) / view.w * 2 - 1 - nx;
  pose.sy = 1 - (rect.y + rect.h / 2) / view.h * 2 - ny;
  return pose;
}

function blend(a, b, t) {
  const pose = {};
  Object.keys(a).forEach((key) => { pose[key] = mix(a[key], b[key], t); });
  return pose;
}

const NEAR = 0.2, FAR = 2000;
function aim(pose) {
  const c = Math.cos(pose.yaw), s = Math.sin(pose.yaw), cp = Math.cos(pose.pitch), sp = Math.sin(pose.pitch);
  const rows = [[c, 0, -s], [sp * s, cp, sp * c], [cp * s, -sp, cp * c]];
  rows.forEach((row, r) => {
    row.forEach((v, column) => { shared.uCamera[column * 4 + r] = v; });
    shared.uCamera[12 + r] = -(row[0] * pose.x + row[1] * pose.y + row[2] * pose.z);
  });
  shared.uCamera[15] = 1;
  shared.uLens[0] = view.h / (view.tan * view.w);
  shared.uLens[5] = 1 / view.tan;
  shared.uLens[8] = -pose.sx;
  shared.uLens[9] = -pose.sy;
  shared.uLens[10] = -(FAR + NEAR) / (FAR - NEAR);
  shared.uLens[11] = -1;
  shared.uLens[14] = -2 * FAR * NEAR / (FAR - NEAR);
  shared.uEye = [pose.x, pose.y, pose.z];
  shared.uFogStart = pose.focus;
  shared.uFog = 0.011 * (1 + Math.min(pose.focus, 160) / 90);     // more air in a longer view
}

/* ---------- The name ---------- */

/** The <h1> drawn as a mask, letter by letter where the page has put it, in page pixels from its top left. */
function nameMask() {
  const heading = document.querySelector('.hero-name'), style = getComputedStyle(heading);
  const stretch = Number(style.getPropertyValue('--stretch')), size = parseFloat(style.fontSize);
  const pen = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const font = `${style.fontWeight} ${size}px ${style.fontFamily}`;
  pen.font = font;
  const letters = [];
  heading.querySelectorAll('span').forEach((span, line) => {
    const text = span.firstChild, capitals = text.data.toUpperCase();
    for (let i = 0; i < text.length; i++) {
      const range = document.createRange();
      range.setStart(text, i);
      range.setEnd(text, i + 1);
      const r = range.getBoundingClientRect(), m = pen.measureText(capitals[i]);
      const baseline = r.top + window.scrollY + m.fontBoundingBoxAscent * stretch;
      letters.push({
        line, text: capitals[i], baseline, x: r.left, w: r.width,
        y: baseline - m.actualBoundingBoxAscent * stretch, h: m.actualBoundingBoxAscent * stretch
      });
    }
  });
  const x = Math.min(...letters.map((l) => l.x)), y = Math.min(...letters.map((l) => l.y));
  const w = Math.max(...letters.map((l) => l.x + l.w)) - x, h = Math.max(...letters.map((l) => l.y + l.h)) - y;
  const { canvas: sheet } = pen;
  sheet.width = Math.ceil(w);
  sheet.height = Math.ceil(h);
  // Taller letters keep their weight: the uprights are inked a little wider to match the crossbars.
  const heavier = (stretch - 1) * size * 0.014;
  pen.font = font;
  letters.forEach((l) => {
    pen.setTransform(1, 0, 0, stretch, l.x - x, l.baseline - y);
    [-heavier, 0, heavier].forEach((shift) => pen.fillText(l.text, shift, 0));
  });
  const alpha = pen.getImageData(0, 0, sheet.width, sheet.height).data;
  const at = (px, py) => {
    const c = Math.floor(px - x), r = Math.floor(py - y);
    return c < 0 || r < 0 || c >= sheet.width || r >= sheet.height ? 0 : alpha[(r * sheet.width + c) * 4 + 3] / 255;
  };
  return { at, letters, rect: { x, y, w, h } };
}

/**
 * Give every letter a building of its own, at its own depth, then step back until the letters
 * cover exactly as many windows as there are commits. Only this camera sees a name in them.
 */
function writeName() {
  const mask = nameMask(), rnd2 = random(11);
  const extra = mask.letters.map(() => [rnd2(), rnd2()]);
  const lineTop = [0, 1].map((line) => Math.min(...mask.letters.filter((l) => l.line === line).map((l) => l.y)));

  const from = (distance) => {
    const pose = nameP(distance, mask.rect);
    let count = 0;
    const homes = mask.letters.map((l, i) => {
      // Upper line behind, lower line in front; outer letters further back, so nothing hides its neighbour.
      const middle = l.x + l.w / 2, off = Math.abs(middle / view.w - 0.5);
      const z = (l.line ? -14 : -31) - off * 18 - extra[i][0] * 2.5, depth = pose.z - z;
      const unit = depth * 2 * view.tan / view.h;                     // world size of a page pixel out there
      const x = pose.x + ((middle / view.w * 2 - 1) - pose.sx) * depth * view.tan * view.w / view.h;
      const top = pose.y + ((1 - lineTop[l.line] / view.h * 2) - pose.sy) * depth * view.tan;
      const b = letterBlock(i, x, z, l.w * unit, top + l.h * unit * (l.line ? 0.05 + 0.10 * extra[i][1] : 0.10 + 0.45 * extra[i][1]));

      // How much ink each window covers. The camera looks straight on, so rows and columns stay straight.
      const ink = new Float32Array(b.rows * b.cols), half = b.cell[0] * 0.3 / unit;
      for (let r = 0; r < b.rows; r++) {
        const py = lineTop[l.line] - (b.base + (r + 0.5) * b.cell[1] - top) / unit;
        if (py < l.y - half || py > l.y + l.h + half) continue;
        for (let c = 0; c < b.cols; c++) {
          const px = middle + (c + 0.5 - b.cols / 2) * b.cell[0] / unit;
          const covered = (mask.at(px, py) * 2 + mask.at(px - half, py - half) + mask.at(px + half, py - half)
            + mask.at(px - half, py + half) + mask.at(px + half, py + half)) / 6;
          if (covered >= 0.42) ink[r * b.cols + c] = covered;
        }
      }
      // A window on its own looks like a slip of the pen.
      const lit = (c, r) => (c >= 0 && c < b.cols && r >= 0 && r < b.rows && ink[r * b.cols + c] > 0 ? 1 : 0);
      const windows = [];
      for (let r = 0; r < b.rows; r++) {
        for (let c = 0; c < b.cols; c++) {
          if (lit(c, r) && lit(c + 1, r) + lit(c - 1, r) + lit(c, r + 1) + lit(c, r - 1) > 1) windows.push([c, r, ink[r * b.cols + c]]);
        }
      }
      count += windows.length;
      return { b, windows };
    });
    return { pose, homes, count };
  };

  // Twice as far is four times the windows, so a few steps find the nearest place with enough.
  let near = 0, far = Infinity, best = null;
  for (let i = 0, distance = 120; i < 9 || (!best && i < 40); i++) {
    const result = from(distance);
    if (result.count >= COMMITS) { best = result; far = distance; } else near = distance;
    const guess = distance * Math.sqrt(COMMITS * 1.002 / Math.max(result.count, 20));
    distance = guess > near && guess < far ? guess : far < Infinity ? (near + far) / 2 : near * 1.02;
  }

  const found = best.homes.flatMap(({ b, windows }, i) => {
    const each = random(50 + i);
    return windows.map(([c, r, ink]) => {
      const w = window3d(b, c, r, -1, each);
      w.ink = ink + 0.1 * w.seed[3];
      return w;
    });
  });
  nameLights.fill(found.sort((a, b) => b.ink - a.ink).slice(0, COMMITS));
  const homes = best.homes.map(({ b }) => b);
  boxes(homes).forEach(([data], i) => boxShape.update(i + 2, data));
  ROOFS.forEach((letter, i) => {
    const b = homes[letter];
    pointAt.set([b.x + (i % 2 ? 1 : -1) * b.w * 0.2, b.h + 0.7, b.z - 1.5], (LAMPS.length + i) * 4);
  });
  pointShape.update(1, pointAt);
  return best.pose;
}
function nameP(distance, rect) {
  // frame() works from sizes; here the distance is the unknown.
  const h = rect.h / view.h * 2 * view.tan * distance;
  return frame(NAME_AT, 0, 0.001, h, rect, { eye: 11 });
}

/* ---------- The walk ---------- */

const sections = {
  hero: document.querySelector('.hero'), skyline: document.querySelector('.skyline'),
  stations: TOWERS.map((t) => document.querySelector(`.station[data-tower="${t.id}"]`)),
  about: document.querySelector('.about'), contact: document.querySelector('.contact')
};
const order = Array.from(document.querySelectorAll('.station')).map((s) => TOWERS.findIndex((t) => t.id === s.dataset.tower));
const labels = Array.from(document.querySelectorAll('.skyline [data-label]')).map((node) => ({
  node, tower: TOWERS.find((t) => t.id === node.dataset.label)
}));
let walk = null;

/** Where a sticky section starts and stops holding still, and where its parts sit while it does. */
function held(section) {
  const hold = section.querySelector('.hold');
  const outer = section.getBoundingClientRect(), inner = hold.getBoundingClientRect();
  const top = outer.top + window.scrollY, stick = Math.min(0, window.innerHeight - inner.height);
  hold.style.top = stick + 'px';
  const from = top - stick, to = Math.max(from + 1, top + outer.height - inner.height - stick);
  const rect = (selector) => {
    const r = section.querySelector(selector).getBoundingClientRect(), now = hold.getBoundingClientRect();
    return { x: r.left, y: r.top - now.top + stick, w: r.width, h: r.height };
  };
  return { top, from, to, rect };
}

/** The contact section scrolls normally: its last screen is the end of the page. */
function arrival(section) {
  const from = section.getBoundingClientRect().top + window.scrollY, to = Math.max(from + 1, root.scrollHeight - window.innerHeight);
  const r = section.querySelector('.last-window').getBoundingClientRect();
  return { top: from, from, to, window: { x: r.left, y: r.top + window.scrollY - to, w: r.width, h: r.height } };
}

function plan() {
  view.w = canvas.clientWidth;
  view.h = canvas.clientHeight;
  const tall = view.w / view.h < 0.8;
  view.tall = view.w <= 860;
  view.tan = Math.tan((tall ? 42 : 34) * Math.PI / 360);
  resizeTargets();

  const vh = view.h, keys = [];
  const key = (y, pose) => keys.push({ y, pose });
  const hero = writeName();
  key(0, hero);
  key(vh * 0.12, hero);

  // The whole skyline, both ends inside the page.
  const sky = held(sections.skyline);
  sky.from = Math.max(sky.from, vh * 0.5);          // reduced motion has no skyline section
  sky.to = Math.max(sky.to, sky.from + 1);
  const all = (o) => {
    const box = tall ? { x: view.w * 0.03, y: vh * 0.16, w: view.w * 0.94, h: vh * 0.42 } : { x: view.w * 0.05, y: vh * 0.2, w: view.w * 0.9, h: vh * 0.6 };
    return frame([6, 25.5, 0], 0, 110, 51, box, o);
  };
  key(sky.from, all({ slide: -16, eye: 5 }));
  key(sky.to, all({ slide: 8, eye: 3.6, back: 0.94 }));

  const stops = order.map((i, n) => {
    const t = TOWERS[i], h = held(sections.stations[i]), rect = h.rect('.facade');
    const side = rect.x + rect.w / 2 < view.w / 2 ? 1 : -1, length = h.to - h.from;
    const small = t.height < 14, giant = i === 0;
    const far = tall ? 0.6 : 1;
    // Arrive low and from the side, then square up until the facade is the screen.
    key(h.from - vh * 0.12, giant
      ? frame(t.centre, t.yaw, t.width, t.height, { ...rect, y: rect.y - vh * 0.05 }, { back: 0.8, turn: 0.42 * far, pitch: 0.42, eye: 1.2 })
      : frame(t.centre, t.yaw, t.width, t.height, rect, { back: small ? 1.35 : 1.25, turn: side * 0.36 * far, pitch: small ? 0.05 : 0.2, eye: 0.7 }));
    key(h.from + length * 0.42, frame(t.centre, t.yaw, t.width, t.height, rect, { slide: side * t.width * 0.45 * far, eye: giant ? 9 : small ? 1.2 : 2.4 }));
    key(h.to, frame(t.centre, t.yaw, t.width, t.height, rect, { slide: side * t.width * 0.12, eye: giant ? 13 : small ? 1.5 : 3.6 }));
    return { tower: i, from: h.from, to: h.to, open: h.from + length * 0.46 };
  });

  // Up over the roofs into plain night sky for About; the city then rises with the page.
  const last = towerLights.list[towerLights.last], end = arrival(sections.contact);
  const below = all({ eye: 7 });
  const risen = { ...below, sy: below.sy - 2.1 };
  key(Math.max(stops[5].to + vh * 0.9, end.top - vh * 1.05), risen);
  key(end.from, below);
  const close = (o) => frame([last.x, last.y, last.z], last.yaw, last.w, last.h, end.window, { eye: last.y - 0.25, ...o });
  key(end.to - 2, close({ slide: 0.4 }));

  walk = { keys, stops, sky, end, vh };
  hushedAt = NaN;
}

function poseAt(y) {
  const { keys } = walk;
  if (y <= keys[0].y) return keys[0].pose;
  for (let i = 1; i < keys.length; i++) {
    if (y < keys[i].y) return blend(keys[i - 1].pose, keys[i].pose, smooth(ramp(y, keys[i - 1].y, keys[i].y)));
  }
  return keys[keys.length - 1].pose;
}

/** A scroll position as steps along the walk, which mean the same on a page of any size. */
function placeAt(y) {
  const { keys } = walk, i = keys.findIndex((k) => y < k.y);
  return i < 1 ? (i ? keys.length - 1 : 0) : i - 1 + ramp(y, keys[i - 1].y, keys[i].y);
}
function scrollOf(place) {
  const { keys } = walk, i = Math.min(Math.floor(place), keys.length - 2);
  return mix(keys[i].y, keys[i + 1].y, place - i);
}

/* ---------- Skyline labels ---------- */

let labelsOn = false;
function placeLabels(pose, y) {
  const on = y > walk.sky.from - walk.vh * 0.25 && y < walk.sky.to + walk.vh * 0.35;
  if (on !== labelsOn) sections.skyline.classList.toggle('is-lit', labelsOn = on);
  if (!on) return;
  labels.forEach(({ node, tower }) => {
    const [nx, ny] = project(pose, [tower.x, tower.top, tower.z]);
    node.style.setProperty('--x', ((nx + 1) / 2 * view.w).toFixed(1) + 'px');
    node.style.setProperty('--y', ((1 - ny) / 2 * view.h).toFixed(1) + 'px');
  });
}

/* ---------- Words ---------- */

const words = Array.from(document.querySelectorAll('.hero-foot p, .skyline ol, .station-text, .race-lane, .race-again, .about, .contact-text'));
const nav = document.querySelector('.nav nav');
let hushedAt = NaN;
function hush(y) {
  if (y === hushedAt) return;
  hushedAt = y;
  let n = 0;
  const keep = (node) => {
    const r = node.getBoundingClientRect();
    if (r.bottom < 0 || r.top > view.h) return;
    shared.uQuiet.set([(r.left + r.width / 2) / view.w * 2 - 1, 1 - (r.top + r.height / 2) / view.h * 2, r.width / view.w, r.height / view.h], n++ * 4);
  };
  for (const node of words) {
    if (n === QUIET - 1) break;
    if (node.tagName !== 'OL' || view.tall) keep(node);
  }
  keep(nav);
  while (n < QUIET) shared.uQuiet.set([9, 9, 0, 0], n++ * 4);
}

/* ---------- Switches: the pointer, and the power cut ---------- */

const pointer = { trail: [] };
/** Calls back with every lit window and where it is on the page. */
function eachLit(callback) {
  [nameLights, towerLights].forEach((set) => {
    if (set === towerLights && film.uResolve > 0.02) return;
    set.list.forEach((w, i) => {
      if (set.data.light[i * 2] < 0.05 && !set.lit[i]) return;
      const [nx, ny, depth] = project(pose, [w.x, w.y, w.z]);
      if (depth > 0) callback(set, i, (nx + 1) / 2 * view.w, (1 - ny) / 2 * view.h, w.h / (depth * 2 * view.tan) * view.h);
    });
  });
}
// A hand along the switches: every window you pass goes dark, then whoever lives there turns it back on.
function brush(now) {
  if (pointer.trail.length < 2) return;
  const trail = pointer.trail.splice(0);
  const reach = clamp(view.w * 0.026, 16, 40);
  eachLit((set, i, x, y, size) => {
    const radius = Math.max(reach, size * 0.55);
    for (let k = 1; k < trail.length; k++) {
      const [ax, ay] = trail[k - 1], [bx, by] = trail[k];
      const dx = bx - ax, dy = by - ay, t = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1));
      const gap = Math.hypot(x - ax - dx * t, y - ay - dy * t);
      if (gap > radius * (0.7 + 0.5 * set.data.seed[i * 4 + 2])) continue;
      set.darkFrom[i] = now;
      set.darkUntil[i] = now + 0.5 + 2.1 * Math.pow(Math.random(), 1.5);
      return;
    }
  });
  pointer.trail.push(trail[trail.length - 1]);
}
function powerCut(px, py, now) {
  eachLit((set, i, x, y) => {
    const gap = Math.hypot(x - px, y - py);
    set.darkFrom[i] = now + gap / 1500;
    set.darkUntil[i] = now + gap / 1500 + 0.75 + gap / 2400 + Math.random() * 0.5;
  });
}
if (!still) {
  window.addEventListener('pointermove', (event) => {
    if (event.pointerType !== 'touch') pointer.trail.push([event.clientX, event.clientY]);
  }, { passive: true });
  document.addEventListener('pointerleave', () => { pointer.trail.length = 0; });
  document.addEventListener('click', (event) => {
    if (!paused && !event.target.closest('a, button, .detail-page, [data-detail-open]')) powerCut(event.clientX, event.clientY, clock);
  });
}

/* ---------- Every frame ---------- */

let clock = 0, wokeAt = -1, scrolled = window.scrollY, pose = null, paused = false;
let race = { stock: 1, spec: 1 };
window.addEventListener('racetick', ({ detail }) => { race = detail; });

function stage(y, dt) {
  const { sky, stops, end, vh } = walk;
  pose = poseAt(y);
  aim(pose);
  hush(y);

  const handed = ramp(y, vh * 0.1, sky.from - vh * 0.1);
  const out = ramp(y, end.from + (end.to - end.from) * 0.04, end.from + (end.to - end.from) * 0.66);
  shared.uLamps = 1 - smooth(ramp(out, 0.55, 1)) * 0.97;

  let focus = 0, active = null;
  stops.forEach((stop) => {
    const near = Math.min(ramp(y, stop.from - vh * 0.6, stop.from), 1 - ramp(y, stop.to + vh * 0.05, stop.to + vh * 0.5));
    if (near > 0) { focus = near; active = stop; }
  });
  const clip = active && footage[active.tower];
  pauseFootage(clip);
  film.uFocus = 0.86 * smooth(focus);
  film.uSettled = smooth(ramp(focus, 0.55, 1));
  film.uTower = active ? active.tower : -9;
  film.uFilmOn = film.uResolve = film.uShow = 0;
  let newFrame = false;
  if (clip) {
    clip.play();
    if (clip.video.readyState >= 2) {
      const { centre, yaw, width, height } = TOWERS[active.tower];
      newFrame = clip.develop();
      film.uFilmOn = 1;
      film.uFilmMix = Math.min(ramp(y, active.from - vh * 0.42, active.from - vh * 0.05), 1 - ramp(y, active.to + vh * 0.2, active.to + vh * 0.5));
      film.uResolve = Math.min(ramp(y, active.from - vh * 0.02, active.open), 1 - ramp(y, active.to + vh * 0.02, active.to + vh * 0.32));
      film.uShow = smooth(ramp(film.uResolve, 0.9, 1));
      film.uScreenAt = [...centre, yaw];
      film.uScreenSize = [width, height];
    }
  }
  // A clip starts loading once its tower is next, not before.
  const next = y > vh * 0.5 && stops.find((stop) => stop.from > y && stop.from - y < vh * 2 && footage[stop.tower]);
  if (next) footage[next.tower].video.preload = 'auto';

  const woken = still ? 1 : (clock - wokeAt) / 0.95;
  const { out: outAt, list } = towerLights;
  const racing = active && active.tower === 1;
  const moving = [
    flip(nameLights, clock, (i) => threshold[i] >= handed && nameLights.data.seed[i * 4 + 3] < woken, dt),
    flip(towerLights, clock, (i) => {
      if (threshold[i] >= handed || outAt[i] < out) return false;
      if (!racing || list[i].tower !== 1) return true;
      // MobileSpec's tower keeps time with the race: left half stock, right half MobileSpec.
      const { col, row } = list[i];
      return (row * 2 + (col % 2) + 1) / 14 <= (col < 2 ? race.stock : race.spec) + 1e-6;
    }, dt)
  ];
  placeLabels(pose, y);
  return moving[0] || moving[1] || newFrame;
}

let before = 0, frameNo = 0, nextTick = 0;
function tick(now) {
  nextTick = requestAnimationFrame(tick);
  const real = now - before, dt = Math.min(0.05, real / 1000 || 0.016);
  before = now;
  clock += dt;
  if (wokeAt < 0) wokeAt = clock + (root.classList.contains('from-die') ? -1 : 0.05); // its picture had them lit
  const goal = window.scrollY, from = scrolled;
  scrolled = Math.abs(goal - scrolled) < 0.3 ? goal : scrolled + (goal - scrolled) * (1 - Math.exp(-dt * 6.5));
  brush(clock);
  shared.uTime = clock;
  const moving = stage(scrolled, dt) || scrolled !== from;
  if (moving) keepPace(real);
  // Nothing on the move: only TVs and puddles are, and they look right at a lower rate.
  if (moving || blank || ++frameNo % 4 === 0) draw();
}

// Too slow for this machine? Develop fewer pixels rather than drop frames. If that changes
// nothing, the limit isn't ours (a phone saving power gives every page 30): put them back.
const pace = { frames: 0, time: 0, slow: 0, settled: false };
function keepPace(real) {
  if (pace.settled || real > 200) return;
  pace.time += real;
  if (++pace.frames < 90) return;
  const average = pace.time / pace.frames;
  pace.frames = pace.time = 0;
  if (pace.slow && average > pace.slow * 0.9) {
    quality /= 0.7;
    pace.settled = true;
  } else if (average > 20 && quality > 0.45) {
    quality *= 0.7;
    pace.slow = average;
  } else {
    pace.slow = 0;
    return;
  }
  resizeTargets();
}

function run() {
  cancelAnimationFrame(nextTick);
  before = performance.now();
  nextTick = requestAnimationFrame(tick);
}
function rest() {
  cancelAnimationFrame(nextTick);
  pauseFootage();
}

/* ---------- Page ---------- */

/** Where to scroll to see what a link on this page points at. */
function destination(hash) {
  if (hash === '#top') return 0;
  if (hash === '#work') return walk.sky.from + (walk.sky.to - walk.sky.from) * 0.3;
  if (hash === '#contact') return walk.end.to;
  const stop = walk.stops.find(({ tower }) => '#' + sections.stations[tower].id === hash);
  return stop ? stop.open + (stop.to - stop.open) * 0.25 : null;
}
function initPage() {
  document.addEventListener('click', (event) => {
    const link = event.target.closest('a[href^="#"]');
    const y = link && !event.metaKey && !event.ctrlKey && !event.shiftKey ? destination(link.hash) : null;
    if (y === null) return;
    event.preventDefault();
    window.scrollTo({ top: y, behavior: 'smooth' });
    // The next Tab carries on from there.
    const target = document.querySelector(link.hash);
    target.tabIndex = -1;
    target.focus({ preventScroll: true });
  });
  // A link straight to a project opens on its tower, not on the walk up to it.
  const [visit] = performance.getEntriesByType('navigation'), start = destination(window.location.hash);
  if (start !== null && visit && visit.type === 'navigate') {
    window.scrollTo({ top: start, behavior: 'instant' });
    scrolled = start;
  }
  // Tabbing into a project brings its tower to rest.
  document.addEventListener('focusin', (event) => {
    if (!event.target.matches('a:focus-visible, button:focus-visible')) return;
    const section = event.target.closest('.station, .contact');
    const y = section && destination('#' + section.id);
    if (y != null && Math.abs(window.scrollY - y) > walk.vh * 0.3) window.scrollTo({ top: y, behavior: 'smooth' });
  });
  let width = window.innerWidth, height = window.innerHeight, timer = 0, place = null;
  window.addEventListener('resize', () => {
    // A phone's address bar sliding away is not a new layout.
    if (window.innerWidth === width && Math.abs(window.innerHeight - height) < 130) return;
    if (place === null) place = placeAt(scrolled);
    clearTimeout(timer);
    timer = setTimeout(() => {
      width = window.innerWidth;
      height = window.innerHeight;
      plan();
      // Turning a phone keeps you at the same tower.
      scrolled = scrollOf(place);
      place = null;
      window.scrollTo({ top: scrolled, behavior: 'instant' });
    }, 160);
  });
  new MutationObserver(() => {
    const open = document.body.classList.contains('detail-open');
    if (open === paused) return;
    paused = open;
    if (open) rest();
    else run();
  }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  document.addEventListener('visibilitychange', () => { if (document.hidden) pauseFootage(); });
  document.addEventListener('pointerdown', () => footage.forEach((clip) => { if (clip) clip.asked = false; }));
  paused = document.body.classList.contains('detail-open');
  if (!paused) run();
}

// Reduced motion: two photographs, the name and the last window, in place of the walk.
function photographs() {
  const photos = [[sections.hero, 0], [sections.contact, walk.end.to]].map(([section, y]) => {
    clock += 10;
    stage(y, 1);
    draw();
    const photo = Object.assign(new Image(), { src: canvas.toDataURL('image/jpeg', 0.92), alt: '', className: 'photograph' });
    section.prepend(photo);
    return photo;
  });
  canvas.remove();
  const loss = gl.getExtension('WEBGL_lose_context');
  if (loss) loss.loseContext();
  // They fit the page they were taken of. In a new shape the plain page takes over.
  const width = window.innerWidth;
  window.addEventListener('resize', function reshape() {
    if (window.innerWidth === width) return;
    window.removeEventListener('resize', reshape);
    photos.forEach((photo) => photo.remove());
    root.classList.remove('has-city', 'is-still');
  });
}

/** Done once the city is drawing. main.js shows the plain page if it can't. */
async function begin() {
  // The windows trace the page's own letters, so they need the real typeface.
  const face = document.fonts.load('900 100px Overpass', 'Manish Modak');
  const [late] = await Promise.all([
    Promise.race([face.then(() => false, () => false), new Promise((done) => { setTimeout(done, 1500, true); })]),
    kit.ready()
  ]);
  gl.clearColor(0, 0, 0, 1);
  gl.depthFunc(gl.LEQUAL);
  root.classList.add('has-city');
  if (still) root.classList.add('is-still');
  plan();
  if (still) photographs();
  else {
    initPage();
    if (late) face.then(plan, () => {});       // the plain letters stood in until now
  }
  root.classList.remove('waking');
}
export const started = begin();
