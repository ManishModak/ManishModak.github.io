/**
 * Every shader in the city. Colours are linear light; the last pass turns them into sRGB.
 * What a shape is made of comes first in its inputs, then what differs from copy to copy.
 */

const CORNER = 'layout(location = 0) in vec2 aCorner;   // -0.5 to 0.5\n';
const OUT = 'out vec4 colourOut;\n';

// uMirror is 1 for the city and -1 for its reflection, which the street samples.
const COMMON = /* glsl */`
  uniform mat4 uCamera, uLens;   // world to camera, camera to screen
  uniform vec3 uEye;
  uniform float uMirror, uFogStart, uFog, uTime, uLamps;
  const vec3 SODIUM = vec3(1.0, 0.5, 0.17);
  float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  // City glow in the haze: a little sodium low down, black above.
  vec3 haze(float up) { return vec3(0.0108, 0.0068, 0.0043) * exp(-max(up, 0.0) * 6.5) * (0.35 + 0.65 * uLamps); }
  // Where the page has words, the city behind them stays dark.
  uniform vec4 uQuiet[5];
  float quiet(vec2 at) {
    float k = 1.0;
    for (int i = 0; i < 5; i++) {
      vec2 d = max(abs(at - uQuiet[i].xy) - uQuiet[i].zw, 0.0);
      k *= smoothstep(0.02, 0.17, length(d));
    }
    return k;
  }
  float fog(float d) { return 1.0 - exp(-max(0.0, d - uFogStart) * uFog); }
`;

const LAMPLIGHT = (count) => /* glsl */`
  uniform vec2 uLampAt[${count}];
  float lamplight(vec3 p) {
    float reach = smoothstep(34.0, 20.0, p.y);     // high walls never see the lamps
    if (reach == 0.0) return 0.0;
    float sum = 0.0;
    for (int i = 0; i < ${count}; i++) {
      vec3 d = p - vec3(uLampAt[i].x, 2.7, uLampAt[i].y);
      sum += 1.0 / (1.0 + dot(d, d) * 0.45);
    }
    return sum * uLamps * reach;
  }
`;

// Behind everything: drawn at the far end, only where nothing stands.
export const sky = {
  vertex: CORNER + COMMON + /* glsl */`
    out vec3 vDir;
    void main() {
      vec2 at = aCorner * 2.0;
      // The way the eye looks through this corner; uLens[2] holds the lens shift.
      vDir = transpose(mat3(uCamera)) * vec3((at + uLens[2].xy) / vec2(uLens[0].x, uLens[1].y), -1.0);
      gl_Position = vec4(at, 1.0, 1.0);
    }`,
  fragment: OUT + COMMON + /* glsl */`
    in vec3 vDir;
    void main() { colourOut = vec4(haze(abs(normalize(vDir).y) - 0.03), 1.0); }`
};

export const facade = {
  vertex: COMMON + /* glsl */`
    layout(location = 0) in vec3 aCorner;
    layout(location = 1) in vec3 aNormal;
    layout(location = 2) in vec4 aPlace;   // x, z of the front face, yaw, seed
    layout(location = 3) in vec3 aSize;
    layout(location = 4) in vec4 aGrid;    // cell width, cell height, columns, rows
    layout(location = 5) in vec3 aGlass;   // first floor height, window width and height as part of a cell
    out vec3 vWorld, vNormal, vLocal;
    out vec4 vGrid, vAt; out vec3 vGlass; out float vSeed;
    void main() {
      float c = cos(aPlace.z), s = sin(aPlace.z);
      vec3 p = vec3(aCorner.x * aSize.x, (aCorner.y + 0.5) * aSize.y, (aCorner.z - 0.5) * aSize.z);
      vLocal = vec3(abs(aNormal.x) > 0.5 ? p.z + aSize.z * 0.5 : p.x, p.y, aNormal.y);
      vWorld = vec3(aPlace.x + c * p.x + s * p.z, p.y, aPlace.y - s * p.x + c * p.z);
      vNormal = vec3(c * aNormal.x + s * aNormal.z, aNormal.y, -s * aNormal.x + c * aNormal.z);
      vGrid = aGrid; vGlass = aGlass; vSeed = aPlace.w;
      if (abs(aNormal.x) > 0.5) vGrid.z = floor((aSize.z - 0.6) / aGrid.x);
      gl_Position = uLens * uCamera * vec4(vWorld.x, vWorld.y * uMirror, vWorld.z, 1.0);
      vAt = gl_Position;
    }`,
  fragment: (lamps) => OUT + COMMON + LAMPLIGHT(lamps) + /* glsl */`
    in vec3 vWorld, vNormal, vLocal;
    in vec4 vGrid, vAt; in vec3 vGlass; in float vSeed;
    void main() {
      vec3 toEye = vec3(uEye.x, uEye.y * uMirror, uEye.z) - vWorld;
      float d = length(toEye); toEye /= d;
      vec3 n = normalize(vNormal);
      // Concrete in the dark: only the haze above and the lamps below touch it.
      float rough = uMirror < 0.0 ? 0.87 : 0.75 + 0.5 * noise(vLocal.xy * 1.7 + vSeed * 90.0) * noise(vLocal.xy * 9.0);
      vec3 colour = haze(0.1) * (0.06 + 0.22 * max(n.y, 0.0) + 0.05 * vSeed) * rough;
      float streetFacing = 0.35 + 0.65 * max(0.0, n.z);
      vec3 lamp = SODIUM * lamplight(vWorld) * 0.055 * streetFacing * step(n.y, 0.5);
      if (vGlass.y == 0.0) lamp *= quiet(vAt.xy / vAt.w);   // no lamp post through a word

      vec2 g = vec2(vLocal.x / vGrid.x + vGrid.z * 0.5, (vLocal.y - vGlass.x) / vGrid.y);
      vec2 inside = step(vec2(0.0), g) * step(g, vGrid.zw);
      vec2 f = abs(fract(g) - 0.5), w = fwidth(g) + 1e-4;
      vec2 pane = smoothstep(vGlass.yz * 0.5 + w, vGlass.yz * 0.5 - w, f);
      float glass = pane.x * pane.y * inside.x * inside.y * (1.0 - abs(vLocal.z));
      float sharp = 1.0 - smoothstep(0.25, 0.7, max(w.x, w.y));
      glass = mix(vGlass.y * vGlass.z * 0.8 * inside.x * inside.y, glass, sharp) * (1.0 - abs(vLocal.z));
      // Sills catch a little more light than the wall.
      float sill = smoothstep(0.045, 0.0, abs(fract(g.y) - 0.5 + vGlass.z * 0.5 + 0.05)) * step(f.x, vGlass.y * 0.5 + 0.06) * inside.x * inside.y;
      colour += lamp * rough * (0.7 + 1.1 * sill * sharp * (1.0 - abs(vLocal.z)));

      // Unlit glass is darker than the wall, with a trace of sky in it.
      float shine = pow(1.0 - abs(dot(n, toEye)), 3.0);
      float each = hash(floor(g) + vSeed * 57.0);
      vec3 dark = haze(0.05) * (0.05 + 0.45 * each * each + 1.2 * shine) + lamp * 0.12;
      colour = mix(colour, dark, glass);
      colourOut = vec4(mix(colour, haze(-toEye.y * 0.5), fog(d)), 1.0);
    }`
};

export const windows = {
  vertex: CORNER + COMMON + /* glsl */`
    layout(location = 1) in vec4 aPlace;   // position, yaw
    layout(location = 2) in vec4 aSize;    // window, cell
    layout(location = 3) in vec4 aUv;      // cell centre and size on the facade
    layout(location = 4) in vec4 aSeed;
    layout(location = 5) in vec2 aLight;   // how lit it is now, which tower
    uniform sampler2D uFilm;
    uniform float uFilmOn, uTower, uFilmMix, uResolve, uFocus, uSettled;
    uniform vec4 uFilmFit; uniform vec3 uLastAt;
    out vec2 vQ, vFilmUv; out vec4 vSeed, vSize; out vec3 vRay, vMean;
    out float vLevel, vMix, vOpen, vDist, vHere, vLast, vName;
    vec3 film(vec2 uv) { return pow(texture(uFilm, uv * uFilmFit.xy + uFilmFit.zw).rgb, vec3(2.2)); }
    void main() {
      float here = uFilmOn * step(abs(aLight.y - uTower), 0.5);
      vHere = step(abs(aLight.y - uTower), 0.5);
      vMix = here * smoothstep(0.0, 1.0, uFilmMix * 1.8 - aSeed.x * 0.8);
      float open = here * smoothstep(0.0, 1.0, uResolve * 2.2 - aSeed.y * 0.7 - length(aUv.xy - 0.5) * 0.7);
      vOpen = open;
      vName = step(aLight.y, -0.5);
      vec2 size = mix(aSize.xy, aSize.zw * 1.01, open);
      vec2 q = aCorner * size;
      float c = cos(aPlace.w), s = sin(aPlace.w);
      vec3 world = aPlace.xyz + vec3(c * q.x, q.y, -s * q.x) + vec3(s, 0.0, c) * 0.03;
      vQ = aCorner + 0.5;
      vFilmUv = aUv.xy + aCorner * size / aSize.zw * aUv.zw;
      vSeed = aSeed; vSize = vec4(size, aSize.zw);
      vec3 ray = world - vec3(uEye.x, uEye.y * uMirror, uEye.z);
      vDist = length(ray);
      vRay = vec3(c * ray.x - s * ray.z, ray.y, -(s * ray.x + c * ray.z));
      vMean = vec3(0.0);
      if (vMix > 0.0) {
        for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) vMean += film(aUv.xy + vec2(i, j) * 0.32 * aUv.zw);
        vMean /= 9.0;
      }
      vLevel = aLight.x * mix(1.0, vHere, uFocus);
      gl_Position = uLens * uCamera * vec4(world.x, world.y * uMirror, world.z, 1.0);
      vLast = 1.0 - step(0.01, distance(aPlace.xyz, uLastAt));
      // Not the tower on show, nor the last window once the street is dark.
      vLevel *= max(quiet(gl_Position.xy / gl_Position.w), max(vHere * uSettled, vLast * (1.0 - uLamps)));
      if (vLevel < 0.002) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    }`,
  fragment: OUT + COMMON + /* glsl */`
    uniform sampler2D uFilm;
    uniform float uResolve;
    uniform vec4 uFilmFit;
    in vec2 vQ, vFilmUv; in vec4 vSeed, vSize; in vec3 vRay, vMean;
    in float vLevel, vMix, vOpen, vDist, vHere, vLast, vName;

    // The bulbs of a real street: tungsten, sodium, warm and cool white, and the odd TV.
    vec3 bulb(float k) {
      if (k < 0.40) return vec3(1.0, 0.60, 0.27);
      if (k < 0.62) return vec3(1.0, 0.71, 0.42);
      if (k < 0.74) return vec3(1.0, 0.49, 0.16);
      if (k < 0.86) return vec3(1.0, 0.86, 0.68);
      if (k < 0.965) return vec3(0.80, 0.92, 1.0);
      return vec3(0.52, 0.68, 1.0);
    }
    float box(vec2 p, vec2 c, vec2 r) { vec2 d = abs(p - c) - r; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0); }

    // A room behind the glass, found by following the eye's ray into a box.
    vec3 room(vec2 q, vec3 light, float cool, float soft) {
      vec3 ray = normalize(vRay);
      vec3 half3 = vec3(vSize.zw * 0.5, 0.0);
      float deep = vSize.w * (1.0 + 0.5 * vSeed.z);
      vec3 p0 = vec3((q - 0.5) * vSize.xy, 0.0);
      vec3 t3 = (vec3(sign(ray.xy) * half3.xy, deep) - p0) / (ray + sign(ray) * 1e-4);
      float t = min(t3.x, min(t3.y, t3.z));
      vec3 p = p0 + ray * t;
      vec3 r = p / vec3(vSize.zw, deep) + vec3(0.5, 0.5, 0.0);
      vec3 lamp = vec3((vSeed.w - 0.5) * 0.4 * vSize.z, vSize.w * mix(0.12, 0.40, cool), deep * 0.55);
      vec3 to = lamp - p;
      float glow = 0.16 + 0.17 / (0.12 + dot(to, to) / (vSize.w * vSize.w));
      vec3 paint = mix(vec3(0.95, 0.88, 0.78), vec3(0.9), vSeed.x);
      if (t == t3.y) paint = ray.y > 0.0 ? vec3(1.05) : vec3(0.34, 0.24, 0.17);
      else if (t == t3.z) {
        // Something on the back wall: a picture, a shelf or a door.
        float pic = smoothstep(soft, -soft, box(r.xy, vec2(0.3 + 0.4 * vSeed.y, 0.56), vec2(0.10, 0.13)));
        float door = smoothstep(soft, -soft, box(r.xy, vec2(0.2 + 0.6 * vSeed.z, 0.3), vec2(0.11, 0.34)));
        paint *= vSeed.x < 0.4 ? 1.0 - 0.6 * pic : vSeed.x < 0.7 ? 1.0 - 0.5 * door : 1.0;
      }
      vec3 colour = light * paint * glow;
      // The lamp itself: a hanging shade, or a strip light in an office.
      vec3 at = p0 + ray * (lamp.z / max(ray.z, 1e-3));
      vec2 toLamp = (at.xy - lamp.xy) / vSize.w;
      float shade = cool > 0.5 ? box(toLamp, vec2(0.0), vec2(0.26, 0.014)) : length(toLamp * vec2(1.0, 1.25)) - 0.075;
      float seen = max(step(0.55, fract(vSeed.y * 9.7)), cool);
      colour = mix(colour, light * 2.6, smoothstep(soft, -soft, shade) * seen);
      if (cool < 0.5 && seen > 0.5) colour *= 1.0 - 0.8 * smoothstep(0.006 + soft, 0.006, abs(toLamp.x)) * step(0.07, toLamp.y);
      return colour;
    }

    // The last window: his room. A shelf, a desk lamp, and somebody still at the laptop.
    vec3 hisRoom(vec2 q, float soft) {
      vec3 ray = normalize(vRay);
      vec2 r = q + ray.xy / max(ray.z, 0.2) * 0.55;            // the back wall slides behind the glass
      vec2 m = q + ray.xy / max(ray.z, 0.2) * 0.16;            // the desk, nearer
      vec2 lampAt = vec2(0.205, 0.50);
      float far = length((m - lampAt) * vec2(1.09, 1.0));
      vec3 warm = vec3(1.0, 0.56, 0.24);
      vec3 c = warm * (0.055 + 0.085 / (0.055 + far * far));
      c *= 0.62; c *= 0.86 + 0.14 * smoothstep(0.0, 0.6, r.y);
      // Shelf of books.
      float shelf = smoothstep(soft, -soft, box(r, vec2(0.74, 0.665), vec2(0.20, 0.010)));
      float n = floor((r.x - 0.56) / 0.030), book = 0.075 + 0.055 * hash(vec2(n, 3.0));
      float books = step(0.56, r.x) * step(r.x, 0.90) * step(hash(vec2(n, 9.0)), 0.86)
        * smoothstep(soft, -soft, box(vec2(fract((r.x - 0.56) / 0.030) * 0.030, r.y), vec2(0.015, 0.675 + book * 0.5), vec2(0.0125, book * 0.5)));
      vec3 spine = mix(vec3(0.55, 0.22, 0.12), vec3(0.30, 0.34, 0.30), hash(vec2(n, 5.0)));
      c = mix(c, c * spine, books); c *= 1.0 - 0.75 * shelf;
      // Him: head, shoulders, rim-lit from the lamp, breathing.
      float breath = sin(uTime * 1.5) * 0.0025;
      vec2 b = m - vec2(0.585, breath);
      float head = (length((b - vec2(-0.010, 0.462)) / vec2(0.060, 0.080)) - 1.0) * 0.060;
      head = min(head, (length((b - vec2(0.002, 0.492)) / vec2(0.066, 0.064)) - 1.0) * 0.064);     // hair
      float neck = box(b, vec2(0.004, 0.375), vec2(0.024, 0.03)) - 0.008;
      float body = (length((b - vec2(0.004, 0.120)) / vec2(0.168, 0.262)) - 1.0) * 0.168;
      float him = min(min(head, neck), body);
      float mask = smoothstep(soft, -soft, him);
      float rim = smoothstep(-0.012, 0.0, him) * smoothstep(0.03, -0.08, b.x);
      float screenLight = smoothstep(0.17, 0.0, length(b - vec2(-0.03, 0.33)));
      vec3 dark = vec3(0.010, 0.006, 0.005) + warm * rim * 0.42 + vec3(0.55, 0.72, 1.0) * screenLight * 0.022;
      c = mix(c, dark, mask);
      // The laptop's lid, the desk, the lamp.
      float lid = box(vec2(m.x - 0.565 + (m.y - 0.2) * 0.05, m.y), vec2(0.0, 0.225), vec2(0.128, 0.078));
      c = mix(c, vec3(0.030, 0.020, 0.014) + warm * 0.05 * smoothstep(0.7, 0.4, m.x), smoothstep(soft, -soft, lid));
      c = mix(c, vec3(0.05, 0.026, 0.012) + warm * 0.12 / (0.1 + far * far * 6.0) * step(0.128, m.y), step(m.y, 0.145));
      float arm = box(m, vec2(0.205, 0.30), vec2(0.006, 0.17));
      c = mix(c, vec3(0.02, 0.012, 0.008), smoothstep(soft, -soft, arm));
      vec2 h = m - lampAt;
      float shade = max(abs(h.x) - mix(0.092, 0.048, clamp((h.y + 0.055) / 0.11, 0.0, 1.0)), abs(h.y) - 0.055);
      c = mix(c, vec3(1.0, 0.66, 0.34) * (1.25 - 3.0 * h.y), smoothstep(soft, -soft, shade));
      // The window's own frame and a sill with a mug on it.
      float mug = box(q, vec2(0.86, 0.085), vec2(0.026, 0.040));
      c = mix(c, vec3(0.012, 0.007, 0.004), smoothstep(soft, -soft, mug));
      c *= mix(0.04, 1.0, smoothstep(0.010, 0.010 + soft, abs(q.x - 0.40)));
      return c * 1.15;
    }

    void main() {
      vec2 q = vQ;
      float k = vSeed.x, cool = step(0.86, k) * step(k, 0.965), tv = step(0.965, k);
      vec3 light = bulb(k);
      float power = mix(0.07, 0.42, vName) + mix(2.1, 1.3, vName) * vSeed.y * vSeed.y * vSeed.y + 0.25 * vSeed.w;
      if (tv > 0.5) power *= 0.35 + 1.1 * noise(vec2(uTime * 2.3, vSeed.z * 60.0)) * noise(vec2(uTime * 7.0, vSeed.w * 60.0));
      float px = max(fwidth(q.x), fwidth(q.y));          // window size on screen decides the detail
      float detail = smoothstep(0.075, 0.03, px);
      vec3 colour = light * 0.62;

      if (detail > 0.0 && vMix < 1.0) {
        float soft = px * 1.5;
        vec3 inside = room(q, light, cool, soft);
        // Curtains, half-drawn blinds, and now and then somebody's plant or cat.
        float kind = fract(vSeed.z * 7.13);
        if (cool < 0.5 && kind < 0.55) {
          float drawn = 0.08 + 0.24 * vSeed.w + (kind < 0.09 ? 0.3 : 0.0);
          float side = min(q.x, 1.0 - q.x);
          float fold = 0.72 + 0.28 * sin(side * 70.0 + vSeed.x * 20.0);
          inside = mix(inside, light * 0.36 * fold * (0.6 + 0.5 * q.y), smoothstep(drawn + soft, drawn - soft, side));
        } else if (kind > 0.72) {
          float down = 1.0 - (0.15 + 0.6 * vSeed.w);
          float slat = 0.55 + 0.35 * smoothstep(0.2, 0.5, abs(fract(q.y * 17.0) - 0.5));
          inside = mix(inside, light * 0.42 * slat, smoothstep(down - soft, down + soft, q.y));
        }
        float who = fract(vSeed.w * 13.7);
        float shape = 1.0;
        if (who < 0.16) {                                 // a plant on the sill
          vec2 p = q - vec2(0.25 + 0.5 * vSeed.x, 0.0);
          shape = box(p, vec2(0.0, 0.06), vec2(0.055, 0.06));
          for (int i = -2; i <= 2; i++) {
            float a = float(i) * 0.42; vec2 dir = vec2(sin(a), cos(a));
            vec2 e = p - vec2(0.0, 0.12) - dir * 0.13; e = vec2(dot(e, vec2(dir.y, -dir.x)), dot(e, dir));
            shape = min(shape, (length(e / vec2(0.028, 0.14)) - 1.0) * 0.028);
          }
        } else if (who > 0.93) {                          // a cat, watching the street
          vec2 p = q - vec2(0.3 + 0.4 * vSeed.x, 0.0);
          shape = (length((p - vec2(0.0, 0.12)) / vec2(0.085, 0.15)) - 1.0) * 0.085;
          shape = min(shape, length(p - vec2(0.02, 0.29)) - 0.06);
          shape = min(shape, box(p, vec2(-0.012, 0.345), vec2(0.012, 0.028)));
          shape = min(shape, box(p, vec2(0.052, 0.345), vec2(0.012, 0.028)));
        }
        inside *= mix(0.05, 1.0, smoothstep(-soft, soft, shape));
        // Glazing bars.
        float bars = min(abs(q.x - 0.5), vSeed.z > 0.5 ? abs(q.y - 0.68) * vSize.y / vSize.x : 1.0);
        inside *= mix(0.06, 1.0, smoothstep(0.012, 0.012 + soft, bars));
        float edge = min(min(q.x, 1.0 - q.x), min(q.y, 1.0 - q.y) * vSize.y / vSize.x);
        inside *= mix(0.12, 1.0, smoothstep(0.02, 0.02 + soft, edge));
        if (vLast > 0.5) inside = hisRoom(q, soft) * mix(0.05, 1.0, smoothstep(0.022, 0.022 + soft, edge));
        colour = mix(colour, inside, detail);
      }
      colour *= mix(power * 1.7, mix(1.9, 1.0, detail), vLast);

      if (vMix > 0.0) {
        vec3 sharp = pow(texture(uFilm, vFilmUv * uFilmFit.xy + uFilmFit.zw).rgb, vec3(2.2));
        // As pixels the footage is a little brighter than life, so a dark frame still reads as windows.
        vec3 pixel = vMean * 1.35 * mix(vec3(1.0), light * 1.15, 0.45) + light * 0.008;
        colour = mix(colour, mix(pixel, sharp, vOpen), vMix);
      }
      colour *= vLevel;
      colour = mix(colour, haze(0.0), fog(vDist) * 0.55 * (1.0 - vMix));
      colourOut = vec4(colour, 1.0);
    }`
};

// The finished picture, once every window has opened.
export const screen = {
  vertex: CORNER + COMMON + /* glsl */`
    uniform vec4 uScreenAt; uniform vec2 uScreenSize;   // middle and yaw; width and height
    out vec2 vUv;
    void main() {
      vUv = aCorner + 0.5;
      vec2 q = aCorner * uScreenSize;
      float c = cos(uScreenAt.w), s = sin(uScreenAt.w);
      vec3 world = uScreenAt.xyz + vec3(c * q.x, q.y, -s * q.x) + vec3(s, 0.0, c) * 0.06;
      gl_Position = uLens * uCamera * vec4(world.x, world.y * uMirror, world.z, 1.0);
    }`,
  fragment: OUT + /* glsl */`
    uniform sampler2D uFilm; uniform vec4 uFilmFit; uniform float uShow;
    in vec2 vUv;
    void main() { colourOut = vec4(pow(texture(uFilm, vUv * uFilmFit.xy + uFilmFit.zw).rgb, vec3(2.2)), uShow); }`
};

// Points of light in the air: sodium street lamps, and red beacons that breathe on tall roofs.
export const points = {
  vertex: CORNER + COMMON + /* glsl */`
    layout(location = 1) in vec4 aAt;      // position, 0 for a lamp or 1 for a beacon
    out vec2 vQ; out vec3 vColour; out float vRed;
    void main() {
      vQ = aCorner * 2.0; vRed = aAt.w;
      vec4 p = uCamera * vec4(aAt.x, aAt.y * uMirror, aAt.z, 1.0), at = uLens * p;
      float on = at.w > 0.0 ? quiet(at.xy / at.w) : 0.0;
      float pulse = 0.25 + 0.75 * smoothstep(0.1, 0.9, 0.5 + 0.5 * sin(uTime * 1.9 + aAt.x));
      vColour = mix(SODIUM * uLamps, vec3(1.0, 0.055, 0.02) * pulse * (0.15 + 0.85 * uLamps), aAt.w) * on;
      vColour *= 1.0 - fog(length(aAt.xyz - uEye)) * 0.6 * (1.0 - aAt.w);
      p.xy += aCorner * mix(3.4, max(2.2, -p.z * 0.022), aAt.w);
      gl_Position = uLens * p;
    }`,
  fragment: OUT + /* glsl */`
    in vec2 vQ; in vec3 vColour; in float vRed;
    void main() {
      float r = length(vQ);
      float core = mix(smoothstep(0.055, 0.03, length(vQ * vec2(1.0, 1.9))), smoothstep(0.16, 0.08, r) * 0.45, vRed);
      float glow = 0.012 / (r * r + 0.02) * smoothstep(1.0, 0.1, r);
      colourOut = vec4(vColour * (core * 3.0 + glow * 0.42), 1.0);
    }`
};

export const street = {
  vertex: CORNER + COMMON + /* glsl */`
    out vec3 vWorld;
    void main() {
      vWorld = vec3(aCorner.x, 0.0, aCorner.y) * 1600.0;
      gl_Position = uLens * uCamera * vec4(vWorld, 1.0);
    }`,
  fragment: (lamps) => OUT + COMMON + LAMPLIGHT(lamps) + /* glsl */`
    uniform sampler2D uReflection, uStreaks; uniform vec2 uPixels;
    in vec3 vWorld;
    void main() {
      vec2 uv = gl_FragCoord.xy / uPixels;
      vec3 toEye = uEye - vWorld; float d = length(toEye); toEye /= d;
      vec2 p = vWorld.xz;
      float near = exp(-d * 0.012);
      float puddle = smoothstep(0.42, 0.62, noise(p * 0.19 + 7.0) * 0.65 + noise(p * 0.7) * 0.35);
      float grain = noise(p * 14.0) * near + 0.5 * (1.0 - near);
      // Rough asphalt drags the lights towards you; a puddle holds them still.
      vec2 ripple = vec2(noise(p * vec2(9.0, 5.0)), noise(p * vec2(9.0, 5.0) + 40.0 + uTime * 0.25)) - 0.5;
      ripple *= vec2(0.0035, 0.020) * mix(1.0, 0.25, puddle) * near;
      vec2 at = clamp(uv + ripple, 0.002, 0.998);
      vec3 seen = mix(texture(uStreaks, at).rgb, texture(uReflection, at).rgb, puddle * 0.85);
      float graze = pow(1.0 - max(toEye.y, 0.0), 4.0);
      vec3 colour = seen * mix(0.04, 0.62, graze) * mix(0.40, 0.95, puddle);
      colour += SODIUM * lamplight(vec3(p.x, 0.0, p.y)) * 0.030 * (0.45 + grain) * (1.0 - 0.6 * puddle);
      colour *= mix(0.03, 1.0, quiet(uv * 2.0 - 1.0));
      colourOut = vec4(mix(colour, haze(0.0), fog(d) * 0.8), 1.0);
    }`
};

const FULL = CORNER + /* glsl */`out vec2 vUv; void main() { vUv = aCorner + 0.5; gl_Position = vec4(aCorner * 2.0, 0.0, 1.0); }`;

export const blur = {
  vertex: FULL,
  fragment: OUT + /* glsl */`
    uniform sampler2D uFrom; uniform vec2 uStep; in vec2 vUv;
    void main() {
      vec3 c = min(texture(uFrom, vUv).rgb, 4.0) * 0.227;
      c += min(texture(uFrom, vUv + uStep * 1.385).rgb, 4.0) * 0.316 + min(texture(uFrom, vUv - uStep * 1.385).rgb, 4.0) * 0.316;
      c += min(texture(uFrom, vUv + uStep * 3.231).rgb, 4.0) * 0.0705 + min(texture(uFrom, vUv - uStep * 3.231).rgb, 4.0) * 0.0705;
      colourOut = vec4(c, 1.0);
    }`
};

export const develop = {
  vertex: FULL,
  fragment: OUT + /* glsl */`
    uniform sampler2D uScene, uNear, uWide; uniform float uGlow, uGrain; in vec2 vUv;
    float hash(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
    void main() {
      vec3 c = texture(uScene, vUv).rgb;
      c += (texture(uNear, vUv).rgb * 0.22 + texture(uWide, vUv).rgb * 0.27) * uGlow;
      // Straight up to a bright grey, then a soft shoulder, so footage keeps its own colours.
      c = mix(c, 0.72 + 0.28 * (1.0 - exp(-(c - 0.72) / 0.28)), step(0.72, c));
      c = mix(c * 12.92, 1.055 * pow(max(c, 0.0), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
      // Film grain, which also keeps the dark gradients from banding.
      float g = hash(vec3(gl_FragCoord.xy, uGrain)) + hash(vec3(gl_FragCoord.yx + 71.0, uGrain)) - 1.0;
      colourOut = vec4(c + g * (0.011 + 0.014 * c), 1.0);
    }`
};
