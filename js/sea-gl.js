/**
 * The little bit of 3D js/sea.js needs: vectors, a scene of moving meshes, and a WebGL2
 * renderer for them. The names and the maths follow three.js, which this replaced
 * (170 KB of it for these few classes), so its documentation applies.
 *
 * Everything is opaque and double-sided. Shaders get position, normal, modelMatrix,
 * viewMatrix, projectionMatrix and cameraPosition; the last two passes' uniforms are
 * numbers, vectors, arrays of Vector4, or textures.
 */

export const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
export const lerp = (from, to, k) => (1 - k) * from + k * to;

/* ---------- Maths ---------- */

export class Vector2 {
  constructor(x = 0, y = 0) { this.set(x, y); }

  set(x, y) { this.x = x; this.y = y; return this; }

  toArray() { return [this.x, this.y]; }
}

export class Vector4 {
  constructor(x = 0, y = 0, z = 0, w = 1) { this.set(x, y, z, w); }

  set(x, y, z, w) { this.x = x; this.y = y; this.z = z; this.w = w; return this; }

  toArray() { return [this.x, this.y, this.z, this.w]; }
}

export class Vector3 {
  constructor(x = 0, y = 0, z = 0) { this.set(x, y, z); }

  set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }

  setScalar(s) { return this.set(s, s, s); }

  copy({ x, y, z }) { return this.set(x, y, z); }

  toArray() { return [this.x, this.y, this.z]; }

  multiply(v) { return this.set(this.x * v.x, this.y * v.y, this.z * v.z); }

  multiplyScalar(s) { return this.set(this.x * s, this.y * s, this.z * s); }

  addScaledVector(v, s) { return this.set(this.x + v.x * s, this.y + v.y * s, this.z + v.z * s); }

  lerp(v, k) { return this.set(this.x + (v.x - this.x) * k, this.y + (v.y - this.y) * k, this.z + (v.z - this.z) * k); }

  lengthSq() { return this.x * this.x + this.y * this.y + this.z * this.z; }

  distanceTo(v) {
    const dx = this.x - v.x, dy = this.y - v.y, dz = this.z - v.z;
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
  }

  normalize() { return this.multiplyScalar(1 / (Math.sqrt(this.lengthSq()) || 1)); }

  crossVectors(a, b) {
    return this.set(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
  }
}

export class Quaternion {
  constructor() { this.set(0, 0, 0, 1); }

  set(x, y, z, w) { this.x = x; this.y = y; this.z = z; this.w = w; return this; }

  setFromAxisAngle(axis, angle) {
    const s = Math.sin(angle / 2);
    return this.set(axis.x * s, axis.y * s, axis.z * s, Math.cos(angle / 2));
  }

  // The matrix must be a pure rotation.
  setFromRotationMatrix({ elements: e }) {
    const m11 = e[0], m12 = e[4], m13 = e[8], m21 = e[1], m22 = e[5], m23 = e[9], m31 = e[2], m32 = e[6], m33 = e[10];
    const trace = m11 + m22 + m33;
    if (trace > 0) {
      const s = 0.5 / Math.sqrt(trace + 1);
      return this.set((m32 - m23) * s, (m13 - m31) * s, (m21 - m12) * s, 0.25 / s);
    }
    if (m11 > m22 && m11 > m33) {
      const s = 2 * Math.sqrt(1 + m11 - m22 - m33);
      return this.set(0.25 * s, (m12 + m21) / s, (m13 + m31) / s, (m32 - m23) / s);
    }
    if (m22 > m33) {
      const s = 2 * Math.sqrt(1 + m22 - m11 - m33);
      return this.set((m12 + m21) / s, 0.25 * s, (m23 + m32) / s, (m13 - m31) / s);
    }
    const s = 2 * Math.sqrt(1 + m33 - m11 - m22);
    return this.set((m13 + m31) / s, (m23 + m32) / s, 0.25 * s, (m21 - m12) / s);
  }

  multiply({ x, y, z, w }) {
    const { x: ax, y: ay, z: az, w: aw } = this;
    return this.set(
      ax * w + aw * x + ay * z - az * y,
      ay * w + aw * y + az * x - ax * z,
      az * w + aw * z + ax * y - ay * x,
      aw * w - ax * x - ay * y - az * z
    );
  }
}

// Column by column, as WebGL wants it.
export class Matrix4 {
  constructor() { this.elements = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; }

  makeBasis(x, y, z) {
    this.elements = [x.x, x.y, x.z, 0, y.x, y.y, y.z, 0, z.x, z.y, z.z, 0, 0, 0, 0, 1];
    return this;
  }

  compose(position, { x, y, z, w }, scale) {
    const x2 = x + x, y2 = y + y, z2 = z + z;
    const xx = x * x2, xy = x * y2, xz = x * z2, yy = y * y2, yz = y * z2, zz = z * z2, wx = w * x2, wy = w * y2, wz = w * z2;
    const { x: sx, y: sy, z: sz } = scale;
    this.elements = [
      (1 - (yy + zz)) * sx, (xy + wz) * sx, (xz - wy) * sx, 0,
      (xy - wz) * sy, (1 - (xx + zz)) * sy, (yz + wx) * sy, 0,
      (xz + wy) * sz, (yz - wx) * sz, (1 - (xx + yy)) * sz, 0,
      position.x, position.y, position.z, 1
    ];
    return this;
  }

  multiplyMatrices({ elements: a }, { elements: b }) {
    const out = new Array(16);
    for (let c = 0; c < 16; c += 4) {
      for (let r = 0; r < 4; r++) out[c + r] = a[r] * b[c] + a[r + 4] * b[c + 1] + a[r + 8] * b[c + 2] + a[r + 12] * b[c + 3];
    }
    this.elements = out;
    return this;
  }
}

export class Box3 {
  constructor() {
    this.min = new Vector3(Infinity, Infinity, Infinity);
    this.max = new Vector3(-Infinity, -Infinity, -Infinity);
  }

  copy({ min, max }) {
    this.min.copy(min);
    this.max.copy(max);
    return this;
  }

  // The box around this one once it has been moved, turned and scaled (no perspective).
  applyMatrix4({ elements: e }) {
    const from = [this.min.toArray(), this.max.toArray()], low = [0, 0, 0], high = [0, 0, 0];
    for (let r = 0; r < 3; r++) {
      low[r] = high[r] = e[12 + r];
      for (let c = 0; c < 3; c++) {
        const a = e[c * 4 + r] * from[0][c], b = e[c * 4 + r] * from[1][c];
        low[r] += Math.min(a, b);
        high[r] += Math.max(a, b);
      }
    }
    this.min.set(...low);
    this.max.set(...high);
    return this;
  }
}

// What a camera can see: six planes facing inwards.
export class Frustum {
  constructor() { this.planes = []; }

  setFromProjectionMatrix({ elements: e }) {
    this.planes = [[0, -1], [0, 1], [1, 1], [1, -1], [2, -1], [2, 1]]
      .map(([row, sign]) => [0, 4, 8, 12].map((c) => e[c + 3] + sign * e[c + row]));
    return this;
  }

  intersectsBox({ min, max }) {
    return this.planes.every(([x, y, z, w]) =>
      x * (x > 0 ? max.x : min.x) + y * (y > 0 ? max.y : min.y) + z * (z > 0 ? max.z : min.z) + w >= 0);
  }
}

/* ---------- Scene ---------- */

export class Group {
  constructor() {
    this.position = new Vector3();
    this.quaternion = new Quaternion();
    this.scale = new Vector3(1, 1, 1);
    this.visible = true;
    this.children = [];
    this.matrix = new Matrix4();
    this.matrixWorld = this.matrix; // its own until it has a parent that moves
  }

  add(child) { this.children.push(child); }

  remove(child) { this.children = this.children.filter((other) => other !== child); }

  updateMatrixWorld(parent) {
    this.matrix.compose(this.position, this.quaternion, this.scale);
    this.matrixWorld = parent ? new Matrix4().multiplyMatrices(parent, this.matrix) : this.matrix;
    this.children.forEach((child) => child.updateMatrixWorld(this.matrixWorld));
  }
}

export class Mesh extends Group {
  constructor(geometry, material) {
    super();
    this.geometry = geometry;
    this.material = material;
  }
}

// Looks along -z from its position; it never turns.
export class PerspectiveCamera {
  constructor(fov, aspect, near, far) {
    Object.assign(this, { fov, aspect, near, far });
    this.position = new Vector3();
    this.projectionMatrix = new Matrix4();
    this.matrixWorldInverse = new Matrix4();
    this.updateProjectionMatrix();
  }

  updateProjectionMatrix() {
    const { near, far } = this, y = 1 / Math.tan(this.fov * Math.PI / 360);
    this.projectionMatrix.elements = [
      y / this.aspect, 0, 0, 0,
      0, y, 0, 0,
      0, 0, -(far + near) / (far - near), -1,
      0, 0, -2 * far * near / (far - near), 0
    ];
  }

  updateMatrixWorld() {
    const { x, y, z } = this.position;
    this.matrixWorldInverse.elements = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -x, -y, -z, 1];
  }
}

// positions and index are plain arrays. Write to `position`, then set `moved`.
export class Geometry {
  constructor(positions, index) {
    this.position = Float32Array.from(positions);
    this.normal = new Float32Array(this.position.length);
    this.index = this.position.length / 3 > 65535 ? Uint32Array.from(index) : Uint16Array.from(index);
    this.moved = true;
    this.boundingBox = new Box3();
    this.uploads = new Map(); // WebGL context -> what it holds of this
  }

  computeVertexNormals() {
    const { position: p, normal: n, index } = this;
    n.fill(0);
    for (let i = 0; i < index.length; i += 3) {
      const a = index[i] * 3, b = index[i + 1] * 3, c = index[i + 2] * 3;
      const ux = p[c] - p[b], uy = p[c + 1] - p[b + 1], uz = p[c + 2] - p[b + 2];
      const vx = p[a] - p[b], vy = p[a + 1] - p[b + 1], vz = p[a + 2] - p[b + 2];
      const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
      n[a] += x; n[a + 1] += y; n[a + 2] += z;
      n[b] += x; n[b + 1] += y; n[b + 2] += z;
      n[c] += x; n[c + 1] += y; n[c + 2] += z;
    }
    for (let i = 0; i < n.length; i += 3) {
      const k = 1 / (Math.sqrt(n[i] * n[i] + n[i + 1] * n[i + 1] + n[i + 2] * n[i + 2]) || 1);
      n[i] *= k; n[i + 1] *= k; n[i + 2] *= k;
    }
    this.moved = true;
  }

  computeBoundingBox() {
    const p = this.position, low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < p.length; i += 3) {
      for (let k = 0; k < 3; k++) {
        const v = p[i + k];
        if (v < low[k]) low[k] = v;
        if (v > high[k]) high[k] = v;
      }
    }
    this.boundingBox.min.set(...low);
    this.boundingBox.max.set(...high);
  }

  dispose() {
    this.uploads.forEach(({ vao, buffers }, gl) => {
      gl.deleteVertexArray(vao);
      buffers.forEach((buffer) => gl.deleteBuffer(buffer));
    });
    this.uploads.clear();
  }
}

// A ball of radius 1, `around` by `down` faces.
export function sphere(around, down) {
  const positions = [], index = [];
  for (let j = 0; j <= down; j++) {
    const polar = (j / down) * Math.PI;
    for (let i = 0; i <= around; i++) {
      const turn = (i / around) * Math.PI * 2;
      positions.push(-Math.cos(turn) * Math.sin(polar), Math.cos(polar), Math.sin(turn) * Math.sin(polar));
      if (i === around || j === down) continue;
      const a = j * (around + 1) + i + 1, b = a - 1, c = b + around + 1, d = c + 1;
      if (j > 0) index.push(a, b, d);
      if (j < down - 1) index.push(b, c, d);
    }
  }
  const geometry = new Geometry(positions, index);
  geometry.normal.set(geometry.position); // on a unit ball they are the same
  return geometry;
}

/* ---------- Drawing ---------- */

// A renderer for one canvas. render(scene, camera) draws the meshes into an offscreen
// target; pass(fragment, uniforms) then covers the canvas using that target's texture.
export function createRenderer(canvas) {
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: false, depth: false, powerPreference: 'low-power' });
  gl.clearColor(0, 0, 0, 0);

  const programs = new Map();
  function program(vertex, fragment) {
    const key = vertex + fragment;
    if (programs.has(key)) return programs.get(key);
    const handle = gl.createProgram();
    const head = '#version 300 es\nprecision highp float;\nprecision highp int;\nuniform mat4 viewMatrix;\nuniform vec3 cameraPosition;\n';
    [[gl.VERTEX_SHADER, 'uniform mat4 modelMatrix;\nuniform mat4 projectionMatrix;\nin vec3 position;\nin vec3 normal;\n' + vertex],
      [gl.FRAGMENT_SHADER, 'out vec4 outColor;\n' + fragment]].forEach(([type, source]) => {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, head + source);
      gl.compileShader(shader);
      gl.attachShader(handle, shader);
    });
    gl.bindAttribLocation(handle, 0, 'position');
    gl.bindAttribLocation(handle, 1, 'normal');
    gl.linkProgram(handle);
    if (!gl.getProgramParameter(handle, gl.LINK_STATUS)) {
      throw new Error(gl.getAttachedShaders(handle).map((shader) => gl.getShaderInfoLog(shader)).join('\n') + gl.getProgramInfoLog(handle));
    }
    const uniforms = {};
    for (let i = gl.getProgramParameter(handle, gl.ACTIVE_UNIFORMS) - 1; i >= 0; i--) {
      const { name, type } = gl.getActiveUniform(handle, i);
      uniforms[name.replace('[0]', '')] = { at: gl.getUniformLocation(handle, name), type };
    }
    programs.set(key, { handle, uniforms });
    return programs.get(key);
  }

  function setUniforms({ uniforms }, values) {
    let unit = 0;
    Object.entries(values).forEach(([name, value]) => {
      if (!uniforms[name]) return;
      const { at, type } = uniforms[name];
      if (type === gl.FLOAT) gl.uniform1f(at, value);
      else if (type === gl.INT) gl.uniform1i(at, value);
      else if (type === gl.FLOAT_VEC2) gl.uniform2fv(at, value.toArray());
      else if (type === gl.FLOAT_VEC3) gl.uniform3fv(at, value.toArray());
      else if (type === gl.FLOAT_VEC4) gl.uniform4fv(at, value.flatMap((v) => v.toArray()));
      else if (type === gl.FLOAT_MAT4) gl.uniformMatrix4fv(at, false, value.elements);
      else {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, value);
        gl.uniform1i(at, unit++);
      }
    });
  }

  function bind(geometry) {
    let held = geometry.uploads.get(gl);
    if (!held) {
      const vao = gl.createVertexArray(), buffers = [0, 1, 2].map(() => gl.createBuffer());
      gl.bindVertexArray(vao);
      [geometry.position, geometry.normal].forEach((data, i) => {
        gl.bindBuffer(gl.ARRAY_BUFFER, buffers[i]);
        gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW);
        gl.enableVertexAttribArray(i);
        gl.vertexAttribPointer(i, 3, gl.FLOAT, false, 0, 0);
      });
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffers[2]);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, geometry.index, gl.STATIC_DRAW);
      held = { vao, buffers };
      geometry.uploads.set(gl, held);
      geometry.moved = true;
    }
    gl.bindVertexArray(held.vao);
    if (geometry.moved) {
      [geometry.position, geometry.normal].forEach((data, i) => {
        gl.bindBuffer(gl.ARRAY_BUFFER, held.buffers[i]);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, data);
      });
      geometry.moved = false;
    }
  }

  function texture(filter) {
    const handle = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, handle);
    [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]].forEach(([name, value]) => gl.texParameteri(gl.TEXTURE_2D, name, value));
    return handle;
  }

  const target = { texture: texture(gl.LINEAR), depth: gl.createRenderbuffer(), frame: gl.createFramebuffer(), width: 0, height: 0 };
  const everything = gl.createVertexArray(); // one triangle over the whole canvas, made in the shader
  const COVER = 'void main() { gl_Position = vec4(vec2(gl_VertexID % 2, gl_VertexID / 2) * 4.0 - 1.0, 0.0, 1.0); }';

  function meshes(thing, found = []) {
    if (!thing.visible) return found;
    if (thing.geometry) found.push(thing);
    thing.children.forEach((child) => meshes(child, found));
    return found;
  }

  return {
    target: target.texture,

    setSize(width, height, targetWidth, targetHeight) {
      canvas.width = width;
      canvas.height = height;
      Object.assign(target, { width: targetWidth, height: targetHeight });
      gl.bindTexture(gl.TEXTURE_2D, target.texture);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, targetWidth, targetHeight, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindRenderbuffer(gl.RENDERBUFFER, target.depth);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, targetWidth, targetHeight);
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.frame);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target.texture, 0);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, target.depth);
    },

    // A canvas as a texture with hard pixels. Pass the last one to replace it.
    texture(image, old) {
      if (old) gl.deleteTexture(old);
      const handle = texture(gl.NEAREST);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
      return handle;
    },

    render(scene, camera) {
      scene.updateMatrixWorld();
      camera.updateMatrixWorld();
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.frame);
      gl.viewport(0, 0, target.width, target.height);
      gl.enable(gl.DEPTH_TEST);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      let current = null;
      meshes(scene).forEach(({ geometry, material, matrixWorld }) => {
        const wanted = program(material.vertex, material.fragment);
        if (wanted !== current) {
          current = wanted;
          gl.useProgram(current.handle);
          setUniforms(current, { viewMatrix: camera.matrixWorldInverse, projectionMatrix: camera.projectionMatrix, cameraPosition: camera.position });
        }
        setUniforms(current, { modelMatrix: matrixWorld, ...material.uniforms });
        bind(geometry);
        gl.drawElements(gl.TRIANGLES, geometry.index.length, geometry.index.BYTES_PER_ELEMENT === 4 ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT, 0);
      });
    },

    pass(fragment, uniforms) {
      const cover = program(COVER, fragment);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.disable(gl.DEPTH_TEST);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(cover.handle);
      setUniforms(cover, uniforms);
      gl.bindVertexArray(everything);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
  };
}
