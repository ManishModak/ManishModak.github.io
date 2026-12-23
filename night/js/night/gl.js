/**
 * The small part of WebGL 2 the city needs: programs, shapes and render targets.
 * Shaders are GLSL 3.00 and number their inputs with layout(location), in the order a
 * shape lists its attributes.
 */
const HEAD = '#version 300 es\nprecision highp float;\nprecision highp sampler2D;\n';

/** Null where the city can't be drawn: no WebGL 2, or no floating point targets. */
export function openGL(canvas) {
  const gl = canvas.getContext('webgl2', { alpha: false, depth: false, antialias: false, powerPreference: 'high-performance' });
  return gl && gl.getExtension('EXT_color_buffer_float') ? gl : null;
}

export function toolkit(gl) {
  const parallel = gl.getExtension('KHR_parallel_shader_compile');
  const programs = [];
  const setters = {
    [gl.FLOAT]: (at, v) => gl.uniform1f(at, v),
    [gl.FLOAT_VEC2]: (at, v) => gl.uniform2fv(at, v),
    [gl.FLOAT_VEC3]: (at, v) => gl.uniform3fv(at, v),
    [gl.FLOAT_VEC4]: (at, v) => gl.uniform4fv(at, v),
    [gl.FLOAT_MAT4]: (at, v) => gl.uniformMatrix4fv(at, false, v)
  };

  /** Starts compiling; the program can be used after ready(). */
  function program({ vertex, fragment }) {
    const handle = gl.createProgram();
    [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]].forEach(([type, source]) => {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, HEAD + source);
      gl.compileShader(shader);
      gl.attachShader(handle, shader);
    });
    gl.linkProgram(handle);
    const made = { handle, uniforms: [] };
    programs.push(made);
    return made;
  }

  /** Waits for the driver without holding up the page. */
  async function ready() {
    const done = ({ handle }) => gl.getProgramParameter(handle, parallel.COMPLETION_STATUS_KHR);
    while (parallel && !programs.every(done)) await new Promise((next) => { setTimeout(next, 8); });
    programs.forEach(({ handle, uniforms }) => {
      if (!gl.getProgramParameter(handle, gl.LINK_STATUS)) {
        throw new Error(gl.getAttachedShaders(handle).map((s) => gl.getShaderInfoLog(s)).join('\n') || 'The graphics were lost');
      }
      let unit = 0;
      for (let i = 0; i < gl.getProgramParameter(handle, gl.ACTIVE_UNIFORMS); i++) {
        const { name, type } = gl.getActiveUniform(handle, i);
        const uniform = { name: name.replace('[0]', ''), at: gl.getUniformLocation(handle, name), set: setters[type] };
        if (type === gl.SAMPLER_2D) uniform.unit = unit++;
        uniforms.push(uniform);
      }
    });
  }

  /** Switches to a program, taking each uniform from the first of `sources` that has it. */
  function use({ handle, uniforms }, ...sources) {
    gl.useProgram(handle);
    uniforms.forEach(({ name, at, set, unit }) => {
      const value = sources.find((source) => name in source)[name];
      if (unit === undefined) {
        set(at, value);
        return;
      }
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, value);
      gl.uniform1i(at, unit);
    });
  }

  /** attributes: [data, size, 1 if it moves on once per copy instead of once per corner] */
  function shape(attributes, corners, copies) {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const buffers = attributes.map(([data, size, perCopy = 0], at) => {
      const buffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, data, perCopy ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
      gl.enableVertexAttribArray(at);
      gl.vertexAttribPointer(at, size, gl.FLOAT, false, 0, 0);
      gl.vertexAttribDivisor(at, perCopy);
      return buffer;
    });
    gl.bindVertexArray(null);
    return {
      update(at, data) {
        gl.bindBuffer(gl.ARRAY_BUFFER, buffers[at]);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, data);
      },
      draw() {
        gl.bindVertexArray(vao);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, corners, copies);
      }
    };
  }

  function texture() {
    const made = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, made);
    [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER].forEach((name) => gl.texParameteri(gl.TEXTURE_2D, name, gl.LINEAR));
    [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T].forEach((name) => gl.texParameteri(gl.TEXTURE_2D, name, gl.CLAMP_TO_EDGE));
    return made;
  }

  /** Something to draw into and then read as a texture. With samples, resolve() before reading. */
  function target(width, height, { format = gl.R11F_G11F_B10F, depth = false, samples = 0 } = {}) {
    const w = Math.max(2, Math.round(width)), h = Math.max(2, Math.round(height));
    const image = texture(), buffers = [], frames = [gl.createFramebuffer()];
    gl.texStorage2D(gl.TEXTURE_2D, 1, format, w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, frames[0]);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, image, 0);
    const store = (kind, attachment) => {
      const buffer = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, buffer);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, kind, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, attachment, gl.RENDERBUFFER, buffer);
      buffers.push(buffer);
    };
    if (samples) {
      frames.push(gl.createFramebuffer());
      gl.bindFramebuffer(gl.FRAMEBUFFER, frames[1]);
      store(format, gl.COLOR_ATTACHMENT0);
    }
    if (depth) store(gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT);
    return {
      width: w, height: h, texture: image,
      bind() {
        gl.bindFramebuffer(gl.FRAMEBUFFER, frames[frames.length - 1]);
        gl.viewport(0, 0, w, h);
      },
      resolve() {
        if (samples) {
          gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, frames[0]);
          gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
        }
        gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, samples ? [gl.COLOR_ATTACHMENT0, gl.DEPTH_ATTACHMENT] : [gl.DEPTH_ATTACHMENT]);
      },
      dispose() {
        frames.forEach((frame) => gl.deleteFramebuffer(frame));
        buffers.forEach((buffer) => gl.deleteRenderbuffer(buffer));
        gl.deleteTexture(image);
      }
    };
  }

  return { program, ready, use, shape, texture, target };
}
