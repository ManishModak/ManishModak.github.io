/**
 * The city, as plain data: where every building stands and where its windows are.
 *
 * One unit is about one floor. The six towers face the wet street at z > 0; everything
 * behind them is unlit. A tower has exactly as many windows as its project has commits,
 * laid out in a grid the shape of its footage, so the facade can become the screen.
 */

export function random(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const deg = Math.PI / 180;

// commits: Manish's own, counted on GitHub. gaps: cells with a door instead of a window.
// aspect: the footage's shape (MobileSpec has none, so its own).
const TOWER_PLANS = [
  { id: 'ourora-connect', commits: 1152, cols: 24, rows: 48, width: 26, aspect: 9 / 16, x: -33, z: -5, yaw: 9, base: 2.6, side: 0.9, crown: 1.7, depth: 20 },
  { id: 'mobilespec', commits: 28, cols: 4, rows: 7, width: 5, aspect: 0.6, x: -8.5, z: 9, yaw: -5, base: 0.5, side: 0.55, crown: 0.8, depth: 6 },
  { id: 'parallax-connect', commits: 134, cols: 8, rows: 17, width: 8.4, aspect: 320 / 730, x: 5, z: -3, yaw: 7, base: 0.35, side: 0.6, crown: 1, depth: 9, gaps: [[3, 0], [4, 0]] },
  { id: 'black-box', commits: 44, cols: 11, rows: 4, width: 11.4, aspect: 16 / 9, x: 21.5, z: 6, yaw: -6, base: 1.3, side: 0.6, crown: 0.7, depth: 10 },
  { id: 'pcbuildsage', commits: 165, cols: 11, rows: 15, width: 11, aspect: 476 / 800, x: 38, z: -4, yaw: -10, base: 1.5, side: 0.7, crown: 1.2, depth: 11 },
  { id: 'necro-pet', commits: 40, cols: 8, rows: 5, width: 6.6, aspect: 1, x: 54, z: 6, yaw: -14, base: 0.55, side: 0.6, crown: 0.7, depth: 8 }
];

export const TOWERS = TOWER_PLANS.map((plan) => {
  const yaw = plan.yaw * deg;
  const height = plan.width / plan.aspect;
  const normal = [Math.sin(yaw), 0, Math.cos(yaw)];
  return {
    ...plan, yaw, height, normal,
    cell: [plan.width / plan.cols, height / plan.rows],
    // The middle of the window grid, on the facade.
    centre: [plan.x, plan.base + height / 2, plan.z],
    top: plan.base + height + plan.crown
  };
});

export const COMMITS = TOWERS.reduce((sum, tower) => sum + tower.commits, 0);

/** The district that spells the name stands to the left of the towers. */
export const NAME_AT = [-122, 21, -24];

/** Boxes: { x, z (of the front face), yaw, w, h, d, cell, cols, rows, base, win, seed } */
export function buildings() {
  const rnd = random(28);
  const list = TOWERS.map((t) => ({
    x: t.x, z: t.z, yaw: t.yaw, w: t.width + t.side * 2, h: t.top, d: t.depth,
    cell: t.cell, cols: t.cols, rows: t.rows, base: t.base, win: [0.66, 0.68], seed: rnd(), tower: true
  }));

  function block(x, z, w, h, d, yaw = 0) {
    const cw = 0.74 + rnd() * 0.16, ch = 0.82 + rnd() * 0.14;
    const cols = Math.max(1, Math.floor((w - 0.5) / cw)), rows = Math.max(1, Math.floor((h - 1.6) / ch));
    list.push({
      x, z, yaw, w, h, d, cell: [cw, ch], cols, rows, base: 1.1,
      win: [0.6 + rnd() * 0.16, 0.62 + rnd() * 0.16], seed: rnd(), tower: false
    });
  }
  // Dark blocks between and behind the towers, rising towards the back.
  function row(z, from, to, low, high, wide, gap, jitter) {
    let x = from;
    while (x < to) {
      const w = wide[0] + rnd() * (wide[1] - wide[0]);
      // The front rows leave room for the buildings that carry the name.
      if (z > -40 && Math.abs(x + w / 2 - NAME_AT[0]) < 56) { x += 4; continue; }
      // The city thins out towards its edges.
      const edge = Math.min(1, 0.35 + Math.min(x - from, to - x) / 60);
      const h = (low + rnd() * (high - low)) * edge;
      const front = z - rnd() * jitter;
      block(x + w / 2, front, w, h, 7 + rnd() * 5);
      if (rnd() < 0.4) block(x + w * (0.35 + rnd() * 0.3), front - 1.5, w * 0.4, h + 1 + rnd() * 3, 4);
      x += w + gap[0] + rnd() * (gap[1] - gap[0]);
    }
  }
  // Low neighbours beside the small towers, clear of every facade.
  [[-15.4, -4, 7, 9], [-2.2, -5, 5, 7.4], [13, -4, 5.6, 11], [29.6, -7, 4.6, 8], [47.2, -6, 5, 9.6], [62.6, 0, 7, 11],
    [70.8, -2, 8, 15], [-53, 0, 9, 14], [-63, -2, 8, 20], [-73, -3, 9, 12], [80, -4, 9, 10]]
    .forEach(([x, z, w, h]) => block(x, z, w, h, 7));
  row(-17, -205, 96, 22, 40, [7, 12], [0.6, 2.4], 5);
  row(-32, -215, 110, 38, 56, [8, 13], [0.3, 1.2], 6);
  row(-56, -235, 124, 50, 66, [9, 15], [0.2, 0.8], 7);
  row(-80, -255, 150, 50, 74, [10, 18], [1, 4], 10);
  return list;
}

/** One building of the name: as wide as its letter, at a given depth. */
export function letterBlock(i, x, z, w, h) {
  const rnd = random(900 + i);
  const cw = 0.80 + rnd() * 0.1, ch = 0.86 + rnd() * 0.1, cols = Math.max(1, Math.round(w / cw));
  return {
    x, z, yaw: 0, w: w + 0.5, h, d: 9, cell: [w / cols, ch], cols, rows: Math.floor((h - 1.8) / ch), base: 1.1,
    win: [0.66 + rnd() * 0.08, 0.68 + rnd() * 0.08], seed: rnd(), tower: false
  };
}

/** The windows each commit lights on its own tower. */
export function towerWindows() {
  const rnd = random(1563), list = [];
  TOWERS.forEach((t, tower) => {
    const missing = new Set((t.gaps || []).map(([c, r]) => c + ',' + r));
    for (let r = 0; r < t.rows; r++) {
      for (let c = 0; c < t.cols; c++) {
        if (missing.has(c + ',' + r)) continue;
        list.push(window3d(t, c, r, tower, rnd));
      }
    }
  });
  return list;
}

export function window3d(b, c, r, tower, rnd) {
  const u = (c + 0.5 - b.cols / 2) * b.cell[0];
  const win = b.win || [0.66, 0.68];
  return {
    x: b.x + Math.cos(b.yaw) * u, y: b.base + (r + 0.5) * b.cell[1], z: b.z - Math.sin(b.yaw) * u, yaw: b.yaw,
    w: b.cell[0] * win[0], h: b.cell[1] * win[1], cell: b.cell,
    uv: [(c + 0.5) / b.cols, (r + 0.5) / b.rows], duv: [1 / b.cols, 1 / b.rows],
    col: c, row: r, tower, seed: [rnd(), rnd(), rnd(), rnd()]
  };
}

// Street lamps stand on the pavement between the buildings, never in front of a facade.
export const LAMPS = [
  [-69, 9], [-57, 11], [-16.4, 13], [-2.6, 13], [11.4, 10.5], [30, 10.5], [47, 11], [61.5, 9.5], [75, 8], [88, 7], [-84, 4],
  [-98, 4], [-114, 5], [-130, 5], [-146, 4], [-162, 3]
];
