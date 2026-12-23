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
import * as THREE from 'three';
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

const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.autoClear = false;
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(34, 1, 0.2, 2000);

const shared = {
  uEye: { value: camera.position }, uMirror: { value: 1 }, uFogStart: { value: 100 }, uFog: { value: 0.011 }, uTime: { value: 0 }, uLamps: { value: 1 },
  uQuiet: { value: [0, 1, 2, 3].map(() => new THREE.Vector4(9, 9, 0, 0)) }
};
const film = {
  uFilm: { value: null }, uFilmFit: { value: new THREE.Vector4(1, 1, 0, 0) }, uFilmOn: { value: 0 }, uTower: { value: -9 },
  uFilmMix: { value: 0 }, uResolve: { value: 0 }, uGain: { value: 1 }, uFocus: { value: 0 }, uSettled: { value: 0 }, uShow: { value: 0 }, uLastAt: { value: new THREE.Vector3() }
};
const lampSpots = { uLampAt: { value: LAMPS.map(([x, z]) => new THREE.Vector2(x, z)) } };

function material({ vertex, fragment }, uniforms, extra) {
  const source = typeof fragment === 'function' ? fragment(LAMPS.length) : fragment;
  return new THREE.ShaderMaterial({ vertexShader: vertex, fragmentShader: source, uniforms, side: THREE.DoubleSide, ...extra });
}
function add(geometry, mat, order) {
  const mesh = new THREE.Mesh(geometry, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = order;
  scene.add(mesh);
  return mesh;
}
function instanced(base, count, attributes) {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.index = base.index;
  Object.assign(geometry.attributes, base.attributes);
  geometry.instanceCount = count;
  Object.entries(attributes).forEach(([name, [data, size]]) => {
    geometry.setAttribute(name, new THREE.InstancedBufferAttribute(data instanceof Float32Array ? data : new Float32Array(data), size));
  });
  return geometry;
}
const quad = new THREE.PlaneGeometry(1, 1);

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
const boxes = (list) => ({
  aPlace: [list.flatMap((b) => [b.x, b.z, b.yaw, b.seed]), 4],
  aSize: [list.flatMap((b) => [b.w, b.h, b.d]), 3],
  aGrid: [list.flatMap((b) => [b.cell[0], b.cell[1], b.cols, b.rows]), 4],
  aGlass: [list.flatMap((b) => [b.base, b.win[0], b.win[1]]), 3]
});
const plain = { cell: [1, 1], cols: 0, rows: 0, base: 0, win: [0, 0], seed: 0.5 };
const solid = [...Array.from({ length: LETTERS }, () => ({ ...plain, x: 0, z: 0, yaw: 0, w: 0, h: 0, d: 0 })), ...blocks, ...clutter.map((c) => ({ ...plain, ...c }))];
const boxGeometry = instanced(new THREE.BoxGeometry(1, 1, 1), solid.length, boxes(solid));
add(boxGeometry, material(shaders.facade, { ...shared, ...lampSpots }), 1);
add(new THREE.SphereGeometry(1, 24, 16), material(shaders.sky, shared, { depthWrite: false }), 0);

const reflection = { uReflection: { value: null }, uStreaks: { value: null }, uPixels: { value: new THREE.Vector2() } };
const ground = new THREE.PlaneGeometry(1600, 1600).rotateX(-Math.PI / 2);
const street = add(ground, material(shaders.street, { ...shared, ...lampSpots, ...reflection }), 2);

/* ---------- Lights ---------- */

const rnd = random(5);
const threshold = Array.from({ length: COMMITS }, () => rnd());   // when light i leaves the name for its tower
const windowMaterial = material(shaders.windows, { ...shared, ...film });

// Two sets of the same lights. level is how lit each one is; dark(From|Until) is a switch being thrown.
function lightSet(count) {
  const data = {
    place: new Float32Array(count * 4), size: new Float32Array(count * 4), uv: new Float32Array(count * 4),
    seed: new Float32Array(count * 4), light: new Float32Array(count * 2)
  };
  const geometry = instanced(quad, count, {
    aPlace: [data.place, 4], aSize: [data.size, 4], aUv: [data.uv, 4], aSeed: [data.seed, 4], aLight: [data.light, 2]
  });
  geometry.attributes.aLight.setUsage(THREE.DynamicDrawUsage);
  add(geometry, windowMaterial, 3);
  const set = {
    count, geometry, data, list: [], onAt: new Float64Array(count).fill(-9), lit: new Uint8Array(count),
    darkFrom: new Float64Array(count), darkUntil: new Float64Array(count), busy: true
  };
  set.fill = (list) => {
    set.list = list;
    list.forEach((w, i) => {
      data.place.set([w.x, w.y, w.z, w.yaw], i * 4);
      data.size.set([w.w, w.h, w.cell[0], w.cell[1]], i * 4);
      data.uv.set([...w.uv, ...w.duv], i * 4);
      data.seed.set(w.seed, i * 4);
      data.light[i * 2 + 1] = w.tower;
    });
    Object.values(geometry.attributes).forEach((a) => { a.needsUpdate = true; });
  };
  return set;
}
const nameLights = lightSet(COMMITS), towerLights = lightSet(COMMITS);
{
  const list = towerWindows();
  towerLights.fill(list);
  // The last one on: a warm room, some way up the tallest tower.
  const last = list.findIndex((w) => w.tower === 0 && w.col === 19 && w.row === 21);
  towerLights.last = last;
  const home = list[last];
  towerLights.data.seed[last * 4] = 0.2;
  film.uLastAt.value.set(home.x, home.y, home.z);
  // Lights go out from the edges of the city towards it.
  towerLights.out = list.map((w, i) => (i === last ? 9 : clamp(
    0.62 * (1 - Math.min(1, Math.hypot(w.x - home.x, (w.y - home.y) * 1.2) / 70)) + 0.36 * w.seed[3])));
}

function flip(set, now, wantLit, dt) {
  const { light, seed } = set.data;
  let moving = false;
  for (let i = 0; i < set.count; i++) {
    const lit = wantLit(i) && !(now >= set.darkFrom[i] && now < set.darkUntil[i]) ? 1 : 0;
    if (lit && !set.lit[i]) set.onAt[i] = now;
    set.lit[i] = lit;
    if (now < set.darkUntil[i]) moving = true;
    let target = lit;
    const kind = seed[i * 4], since = now - set.onAt[i];
    const tube = kind > 0.86 && kind < 0.965;
    // Office tubes stutter before they catch; bulbs warm up and fade.
    if (lit && tube && since < 0.55) {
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
  if (moving) set.geometry.attributes.aLight.needsUpdate = true;
  return moving;
}

/* ---------- Footage ---------- */

const footage = TOWERS.map((tower) => {
  const video = document.querySelector(`[data-tower="${tower.id}"] video`);
  if (!video) return null;
  const texture = new THREE.VideoTexture(video);
  texture.colorSpace = THREE.NoColorSpace;
  texture.generateMipmaps = false;
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  return {
    video, texture,
    play() {
      video.preload = 'auto';
      if (video.paused) video.play().catch(() => {});
    },
    // Crop to the facade's shape, like object-fit: cover.
    fit(out) {
      const shape = video.videoWidth / video.videoHeight || tower.aspect;
      const sx = Math.min(1, tower.aspect / shape), sy = Math.min(1, shape / tower.aspect);
      out.set(sx, sy, (1 - sx) / 2, (1 - sy) / 2);
    }
  };
});

const screens = TOWERS.map((tower, i) => {
  if (!footage[i]) return null;
  const mesh = add(quad, material(shaders.screen, { ...shared, ...film }, { transparent: true, depthWrite: false }), 4);
  mesh.position.set(tower.centre[0] + tower.normal[0] * 0.06, tower.centre[1], tower.centre[2] + tower.normal[2] * 0.06);
  mesh.rotation.y = tower.yaw;
  mesh.scale.set(tower.width, tower.height, 1);
  mesh.visible = false;
  return mesh;
});

// Street lamps, then the red beacons on the tallest roofs. Neither is a window.
const beacons = [TOWERS[0], ...blocks.filter((b) => b.z < -50 && b.h > 58).filter((_, i) => i % 3 === 0)];
const ROOFS = [0, 3, 5];     // letters with a beacon on top
const points = [...LAMPS.map(([x, z]) => [x, 2.72, z, 0]), ...ROOFS.map(() => [0, -50, 0, 1]),
  ...beacons.map((b) => [b.x, (b.top || b.h) + 0.9, b.z - 2, 1])];
const pointGeometry = instanced(quad, points.length, { aAt: [points.flat(), 4] });
add(pointGeometry, material(shaders.lamp, shared, { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }), 5);

/* ---------- Darkroom: reflection, glow and grain ---------- */

const flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const paper = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
paper.frustumCulled = false;
const blurPass = material(shaders.blur, { uFrom: { value: null }, uStep: { value: new THREE.Vector2() } }, { depthTest: false, depthWrite: false });
const developPass = material(shaders.develop, {
  uScene: { value: null }, uNear: { value: null }, uWide: { value: null }, uGlow: { value: 1 }, uGrain: { value: 0 }
}, { depthTest: false, depthWrite: false });
let targets = null;

function target(w, h, options) {
  return new THREE.WebGLRenderTarget(Math.max(2, Math.round(w)), Math.max(2, Math.round(h)), {
    type: THREE.HalfFloatType, depthBuffer: false, ...options
  });
}
function pass(mat, to) {
  paper.material = mat;
  renderer.setRenderTarget(to);
  renderer.render(paper, flat);
}
function blurOnce(from, to, x, y) {
  blurPass.uniforms.uFrom.value = from.texture;
  blurPass.uniforms.uStep.value.set(x / to.width, y / to.height);
  pass(blurPass, to);
}
function blurInto(from, a, b) {
  blurOnce(from, a, 1, 0);
  blurOnce(a, b, 0, 1);
}

let quality = 1;
function resizeTargets(width, height) {
  // At most 2x, and never more pixels than a mid-range laptop can develop in a frame.
  const budget = 2.6e6 * quality;
  const ratio = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(budget / (width * height)));
  renderer.setPixelRatio(ratio);
  renderer.setSize(width, height, false);
  const w = canvas.width, h = canvas.height;
  if (targets) Object.values(targets).forEach((t) => t.dispose());
  targets = {
    scene: target(w, h, { samples: 4, depthBuffer: true }),
    mirror: target(w / 2, h / 2, { depthBuffer: true }),
    streakA: target(w / 4, h / 4), streakB: target(w / 4, h / 4),
    nearA: target(w / 4, h / 4), nearB: target(w / 4, h / 4),
    wideA: target(w / 16, h / 16), wideB: target(w / 16, h / 16)
  };
  reflection.uReflection.value = targets.mirror.texture;
  reflection.uStreaks.value = targets.streakB.texture;
  reflection.uPixels.value.set(w, h);
  Object.assign(developPass.uniforms, {
    uScene: { value: targets.scene.texture }, uNear: { value: targets.nearB.texture }, uWide: { value: targets.wideB.texture }
  });
}

function draw() {
  shared.uMirror.value = -1;
  street.visible = false;
  renderer.setRenderTarget(targets.mirror);
  renderer.clear();
  renderer.render(scene, camera);
  // Wet asphalt smears lights towards the eye.
  blurOnce(targets.mirror, targets.streakA, 0, 1.2);
  blurOnce(targets.streakA, targets.streakB, 0, 4);
  shared.uMirror.value = 1;
  street.visible = true;
  renderer.setRenderTarget(targets.scene);
  renderer.clear();
  renderer.render(scene, camera);
  blurInto(targets.scene, targets.nearA, targets.nearB);
  blurInto(targets.nearB, targets.wideA, targets.wideB);
  developPass.uniforms.uGrain.value = still ? 1 : (shared.uTime.value * 7.13) % 61;
  pass(developPass, null);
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

function aim(pose) {
  camera.position.set(pose.x, pose.y, pose.z);
  camera.rotation.set(pose.pitch, pose.yaw, 0, 'YXZ');
  camera.updateMatrixWorld();
  camera.updateProjectionMatrix();
  camera.projectionMatrix.elements[8] = -pose.sx;
  camera.projectionMatrix.elements[9] = -pose.sy;
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  shared.uFogStart.value = pose.focus;
  shared.uFog.value = 0.011 * (1 + Math.min(pose.focus, 160) / 90);     // more air in a longer view
}

/* ---------- The name ---------- */

/** The <h1> drawn as a mask, letter by letter where the page has put it. */
function nameMask() {
  const paint = document.createElement('canvas');
  paint.width = view.w;
  paint.height = view.h;
  const pen = paint.getContext('2d', { willReadFrequently: true });
  const box = { left: 1e9, top: 1e9, right: 0, bottom: 0 }, letterRects = [];
  document.querySelectorAll('.hero-name span').forEach((span, line) => {
    const style = getComputedStyle(span), text = span.firstChild;
    pen.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const letters = style.textTransform === 'uppercase' ? text.data.toUpperCase() : text.data;
    for (let i = 0; i < text.length; i++) {
      const range = document.createRange();
      range.setStart(text, i);
      range.setEnd(text, i + 1);
      const r = range.getBoundingClientRect(), m = pen.measureText(letters[i]);
      const baseline = r.top + window.scrollY + m.fontBoundingBoxAscent;
      pen.fillText(letters[i], r.left, baseline);
      letterRects.push({ line, x: r.left, w: r.width, y: baseline - m.actualBoundingBoxAscent, h: m.actualBoundingBoxAscent });
      box.left = Math.min(box.left, r.left);
      box.right = Math.max(box.right, r.right);
      box.top = Math.min(box.top, baseline - m.actualBoundingBoxAscent);
      box.bottom = Math.max(box.bottom, baseline + m.actualBoundingBoxDescent);
    }
  });
  const alpha = pen.getImageData(0, 0, paint.width, paint.height).data;
  const at = (x, y) => (x < 0 || y < 0 || x >= paint.width || y >= paint.height ? 0 : alpha[((y | 0) * paint.width + (x | 0)) * 4 + 3] / 255);
  return { at, letters: letterRects, rect: { x: box.left, y: box.top, w: box.right - box.left, h: box.bottom - box.top } };
}

/**
 * Give every letter a building of its own, at its own depth, then step back until the letters
 * cover exactly as many windows as there are commits. Only this camera sees a name in them.
 */
function writeName() {
  const mask = nameMask(), rnd2 = random(11);
  const extra = mask.letters.map(() => [rnd2(), rnd2()]);
  const pick = (distance) => {
    const pose = nameP(distance, mask.rect), found = [], homes = [];
    const lineTop = [0, 1].map((line) => Math.min(...mask.letters.filter((l) => l.line === line).map((l) => l.y)));
    mask.letters.forEach((l, i) => {
      // Upper line behind, lower line in front; outer letters further back, so nothing hides its neighbour.
      const off = Math.abs((l.x + l.w / 2) / view.w - 0.5);
      const z = (l.line ? -14 : -31) - off * 18 - extra[i][0] * 2.5, depth = pose.z - z;
      const unit = depth * 2 * view.tan / view.h;                     // world size of a page pixel out there
      const x = pose.x + (((l.x + l.w / 2) / view.w * 2 - 1) - pose.sx) * depth * view.tan * view.w / view.h;
      const top = pose.y + ((1 - lineTop[l.line] / view.h * 2) - pose.sy) * depth * view.tan;
      const b = letterBlock(i, x, z, l.w * unit, top + l.h * unit * (l.line ? 0.05 + 0.10 * extra[i][1] : 0.10 + 0.45 * extra[i][1]));
      homes.push(b);
      const pick1 = random(50 + i), mine = new Map();
      for (let r = 0; r < b.rows; r++) {
        for (let c = 0; c < b.cols; c++) {
          const w = window3d(b, c, r, -1, pick1);
          const [nx, ny] = project(pose, [w.x, w.y, w.z]);
          const px = (nx + 1) / 2 * view.w, py = (1 - ny) / 2 * view.h, half = b.cell[0] * 0.3 / unit;
          if (py < l.y - half || py > l.y + l.h + half) continue;
          const ink = (mask.at(px, py) * 2 + mask.at(px - half, py - half) + mask.at(px + half, py - half)
            + mask.at(px - half, py + half) + mask.at(px + half, py + half)) / 6;
          if (ink < 0.42) continue;
          w.ink = ink + 0.1 * w.seed[3];
          mine.set(c + ',' + r, w);
        }
      }
      // A window on its own looks like a slip of the pen.
      mine.forEach((w) => {
        const beside = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([c, r]) => mine.has((w.col + c) + ',' + (w.row + r))).length;
        if (beside > 1) found.push(w);
      });
    });
    return { pose, found, homes };
  };
  let near = 25, far = 900, best = null;
  for (let i = 0; i < 12; i++) {
    const middle = Math.sqrt(near * far), result = pick(middle);
    if (result.found.length >= COMMITS) { best = result; far = middle; } else near = middle;
  }
  best = best || pick(far);
  nameLights.fill(best.found.sort((a, b) => b.ink - a.ink).slice(0, COMMITS));
  Object.entries(boxes(best.homes)).forEach(([name, [data]]) => {
    boxGeometry.attributes[name].array.set(data);
    boxGeometry.attributes[name].needsUpdate = true;
  });
  ROOFS.forEach((letter, i) => {
    const b = best.homes[letter];
    pointGeometry.attributes.aAt.array.set([b.x + (i % 2 ? 1 : -1) * b.w * 0.2, b.h + 0.7, b.z - 1.5], (LAMPS.length + i) * 4);
  });
  pointGeometry.attributes.aAt.needsUpdate = true;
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
  camera.fov = tall ? 42 : 34;
  camera.aspect = view.w / view.h;
  view.tan = Math.tan(camera.fov * Math.PI / 360);
  resizeTargets(view.w, view.h);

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
  measureLabels();
}

function poseAt(y) {
  const { keys } = walk;
  if (y <= keys[0].y) return keys[0].pose;
  for (let i = 1; i < keys.length; i++) {
    if (y < keys[i].y) return blend(keys[i - 1].pose, keys[i].pose, smooth(ramp(y, keys[i - 1].y, keys[i].y)));
  }
  return keys[keys.length - 1].pose;
}

/* ---------- Skyline labels ---------- */

let labelsOn = false;
function measureLabels() { labels.forEach((l) => { l.width = l.node.offsetWidth; }); }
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
function hush() {
  const spots = shared.uQuiet.value;
  let n = 0;
  for (const node of words) {
    if (n === spots.length) break;
    if (node.tagName === 'OL' && !view.tall) continue;
    const r = node.getBoundingClientRect();
    if (r.bottom < 0 || r.top > view.h) continue;
    spots[n++].set((r.left + r.width / 2) / view.w * 2 - 1, 1 - (r.top + r.height / 2) / view.h * 2, r.width / view.w, r.height / view.h);
  }
  while (n < spots.length) spots[n++].set(9, 9, 0, 0);
}

/* ---------- Switches: the pointer, and the power cut ---------- */

const pointer = { trail: [] };
function eachLit(callback) {
  [nameLights, towerLights].forEach((set) => {
    if (set === towerLights && film.uResolve.value > 0.02) return;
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
window.addEventListener('racetick', (event) => { race = event.detail; });

function stage(y, dt) {
  const { sky, stops, end, vh } = walk;
  pose = poseAt(y);
  aim(pose);
  hush();

  const handed = ramp(y, vh * 0.1, sky.from - vh * 0.1);
  const out = ramp(y, end.from + (end.to - end.from) * 0.04, end.from + (end.to - end.from) * 0.66);
  shared.uLamps.value = 1 - smooth(ramp(out, 0.55, 1)) * 0.97;

  let focus = 0, active = null;
  stops.forEach((stop) => {
    const near = Math.min(ramp(y, stop.from - vh * 0.6, stop.from), 1 - ramp(y, stop.to + vh * 0.05, stop.to + vh * 0.5));
    if (near > 0) { focus = near; active = stop; }
  });
  const clip = active && footage[active.tower];
  footage.forEach((f, i) => { if (f && (!clip || i !== active.tower) && !f.video.paused) f.video.pause(); });
  screens.forEach((mesh) => { if (mesh) mesh.visible = false; });
  film.uFocus.value = 0.86 * smooth(focus);
  film.uSettled.value = smooth(ramp(focus, 0.55, 1));
  film.uTower.value = active ? active.tower : -9;
  film.uFilmOn.value = 0;
  film.uResolve.value = 0;
  if (clip) {
    clip.play();
    if (clip.video.readyState >= 2) {
      const resolve = Math.min(ramp(y, active.from - vh * 0.02, active.open), 1 - ramp(y, active.to + vh * 0.02, active.to + vh * 0.32));
      film.uFilm.value = clip.texture;
      clip.fit(film.uFilmFit.value);
      film.uFilmOn.value = 1;
      film.uFilmMix.value = Math.min(ramp(y, active.from - vh * 0.42, active.from - vh * 0.05), 1 - ramp(y, active.to + vh * 0.2, active.to + vh * 0.5));
      film.uResolve.value = resolve;
      film.uGain.value = active.tower === 3 ? 0.74 : 1;       // Black Box's footage is a white page
      film.uShow.value = smooth(ramp(resolve, 0.9, 1));
      screens[active.tower].visible = film.uShow.value > 0;
    }
  }
  developPass.uniforms.uGlow.value = 1 - 0.55 * film.uResolve.value;

  const woken = still ? 1 : (clock - wokeAt) / 0.95;
  const { seed } = towerLights.data, { out: outAt, list } = towerLights;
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
  return moving[0] || moving[1] || Boolean(clip) || seed.length === 0;
}

let before = 0, frameNo = 0, slow = 0, counted = 0;
function tick(now) {
  if (paused) return;
  requestAnimationFrame(tick);
  const dt = Math.min(0.05, (now - before) / 1000 || 0.016);
  const real = now - before;
  before = now;
  clock += dt;
  if (wokeAt < 0) wokeAt = clock + 0.05;
  const goal = window.scrollY;
  scrolled = Math.abs(goal - scrolled) < 0.3 ? goal : scrolled + (goal - scrolled) * (1 - Math.exp(-dt * 6.5));
  brush(clock);
  shared.uTime.value = clock;
  const moving = stage(scrolled, dt) || scrolled !== goal;
  frameNo++;
  // Nothing on the move: only TVs and puddles are, and they look right at a lower rate.
  if (!moving && frameNo % 4) return;
  draw();

  // Too slow for this machine? Develop fewer pixels rather than drop frames.
  if (moving && real < 200) {
    counted++;
    if (real > 22) slow++;
    if (counted === 90) {
      if (slow > 40 && quality > 0.45) {
        quality *= 0.7;
        resizeTargets(view.w, view.h);
      }
      counted = slow = 0;
    }
  }
}
function run() {
  before = performance.now();
  requestAnimationFrame(tick);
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
    const y = link && !event.metaKey && !event.ctrlKey ? destination(link.getAttribute('href')) : null;
    if (y === null) return;
    event.preventDefault();
    window.scrollTo({ top: y, behavior: 'smooth' });
  });
  // Tabbing into a project brings its tower to rest.
  document.addEventListener('focusin', (event) => {
    if (!event.target.matches(':focus-visible')) return;
    const section = event.target.closest('.station, .contact');
    const y = section && destination('#' + section.id);
    if (y != null && Math.abs(window.scrollY - y) > walk.vh * 0.3) window.scrollTo({ top: y, behavior: 'smooth' });
  });
  let width = window.innerWidth, height = window.innerHeight, timer = 0;
  window.addEventListener('resize', () => {
    // A phone's address bar sliding away is not a new layout.
    if (window.innerWidth === width && Math.abs(window.innerHeight - height) < 130) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      width = window.innerWidth;
      height = window.innerHeight;
      plan();
    }, 160);
  });
  new MutationObserver(() => {
    const open = document.body.classList.contains('detail-open');
    if (open === paused) return;
    paused = open;
    if (open) footage.forEach((f) => f && f.video.pause());
    else run();
  }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  paused = document.body.classList.contains('detail-open');
  if (!paused) run();
}

// Reduced motion: two photographs, the name and the last window, in place of the walk.
function photographs() {
  [[sections.hero, 0], [sections.contact, walk.end.to]].forEach(([section, y]) => {
    clock += 10;
    stage(y, 1);
    draw();
    const image = Object.assign(new Image(), { src: canvas.toDataURL('image/jpeg', 0.92), alt: '', className: 'photograph' });
    section.prepend(image);
  });
  renderer.dispose();
  renderer.forceContextLoss();
  canvas.remove();
}

async function begin() {
  // The windows trace the page's own letters, so they need the real typeface.
  const face = document.fonts.load('900 100px Overpass', 'Manish Modak');
  const late = await Promise.race([face.then(() => false, () => false), new Promise((done) => { setTimeout(done, 1500, true); })]);
  root.classList.add('has-city');
  if (still) root.classList.add('is-still');
  plan();
  if (still) photographs();
  else {
    initPage();
    if (late) face.then(plan, () => {});
  }
  root.classList.remove('waking');
}

if (renderer.capabilities.isWebGL2 && renderer.extensions.has('EXT_color_buffer_float')) begin();
else root.classList.remove('waking');
// If the browser takes the graphics away, the plain page carries on; if it gives them back, so does the city.
if (!still) {
  canvas.addEventListener('webglcontextlost', () => {
    root.classList.remove('has-city');
    paused = true;
  });
  canvas.addEventListener('webglcontextrestored', () => {
    root.classList.add('has-city');
    plan();
    paused = document.body.classList.contains('detail-open');
    if (!paused) run();
  });
}
