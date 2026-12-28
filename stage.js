// Draws what the mod draws (MobPicture, SpellPicture, SpellMovie), with the graphics card: the numbers are the mod's own.
// One hidden WebGL canvas for everything; each picture is copied from it to its own canvas.

const LIGHT = normalized([-0.45, 0.8, 0.55]);
const FACE = 22;
const VERTEX = 12;
const DEPTH = 1 / 200;

const VERTEX_SHADER = `
attribute vec3 at; attribute vec2 uv; attribute vec4 rect; attribute vec3 color;
varying vec2 vUv; varying vec4 vRect; varying vec3 vColor;
void main() { gl_Position = vec4(at, 1.0); vUv = uv; vRect = rect; vColor = color; }`;
// The texel as the mod picks it: never one of the texture beside it. A rect without a size is one color
const FRAGMENT_SHADER = `
precision highp float;
uniform sampler2D atlas; uniform vec2 size; uniform float low; uniform float high; uniform float solid;
varying vec2 vUv; varying vec4 vRect; varying vec3 vColor;
void main() {
  vec4 texel = vec4(1.0);
  if (vRect.z > 0.5) {
    vec2 at = clamp(floor(vUv * vRect.zw), vec2(0.0), vRect.zw - 1.0);
    texel = texture2D(atlas, (vRect.xy + at + 0.5) / size);
  }
  if (texel.a < low || texel.a >= high) { discard; }
  gl_FragColor = vec4(texel.rgb * vColor, mix(texel.a, 1.0, solid));
}`;

function normalized(v) {
  const length = Math.hypot(v[0], v[1], v[2]);
  return v.map(part => part / length);
}

/** A 3x3 matrix in rows: seen from `pitch` degrees above, turned by `yaw`. */
function turned(yaw, pitch) {
  const y = yaw * Math.PI / 180, x = pitch * Math.PI / 180;
  const cy = Math.cos(y), sy = Math.sin(y), cx = Math.cos(x), sx = Math.sin(x);
  return [cy, 0, sy, sx * sy, cx, -sx * cy, -cx * sy, sx, cx * cy];
}

function times(a, b) {
  const out = new Array(9);
  for (let row = 0; row < 9; row += 3) {
    for (let column = 0; column < 3; column++) {
      out[row + column] = a[row] * b[column] + a[row + 1] * b[column + 3] + a[row + 2] * b[column + 6];
    }
  }
  return out;
}

function determinant(m) {
  return m[0] * (m[4] * m[8] - m[5] * m[7]) - m[1] * (m[3] * m[8] - m[5] * m[6]) + m[2] * (m[3] * m[7] - m[4] * m[6]);
}

// ---- files ----

async function fetched(url) {
  const answer = await fetch(url);
  if (!answer.ok) {
    throw new Error(`${url}: ${answer.status}`);
  }
  return answer.arrayBuffer();
}

/** Models and their textures (WebCodex.Bundle says how the file is made). */
export async function bundle(url, version) {
  const picture = new Image();
  picture.src = `${url}.png?v=${version}`;
  const [bytes] = await Promise.all([fetched(`${url}.bin?v=${version}`), picture.decode()]);
  const length = new DataView(bytes).getInt32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 4, length)));
  return {...head, faces: new Float32Array(bytes, 4 + length), picture, texture: null};
}

/** The mod's recording of a weapon's skills (SpellMovie.read). */
export async function movies(url, version) {
  const bytes = new Uint8Array(await fetched(`${url}.movie?v=${version}`));
  const view = new DataView(bytes.buffer);
  let at = 0;
  const number = () => {
    let value = 0;
    for (let shift = 0; ; shift += 7) {
      const one = bytes[at++];
      value |= (one & 127) << shift;
      if (one < 128) {
        return value;
      }
    }
  };
  if (bytes[at++] !== 1) {
    throw new Error('another version');
  }
  const names = Array.from({length: number()}, () => {
    const length = view.getUint16(at);
    at += 2 + length;
    return new TextDecoder().decode(bytes.subarray(at - length, at));
  });
  const track = walker => {
    const model = walker ? '' : names[number()];
    const flags = walker ? 0 : bytes[at++];
    let colors = null;
    if (flags & 2) {
      colors = [view.getInt32(at), view.getInt32(at + 4)];
      at += 8;
    }
    let tick = number();
    const end = number();
    const now = new Array(walker ? 3 : 10).fill(0);
    const ticks = [], keys = [];
    for (let left = number(); left > 0; left--) {
      tick += number();
      const changed = bytes[at++];
      for (let i = 0; i < now.length; i++) {
        if (changed & (i < 3 ? 1 : i < 7 ? 2 : 4)) {
          const zigzag = number();
          now[i] += zigzag >>> 1 ^ -(zigzag & 1);
        }
      }
      ticks.push(tick);
      keys.push(now.map((value, i) => value / (i >= 3 && i < 7 ? 500 : 100)));
    }
    return {model, facesViewer: (flags & 1) !== 0, colors, end, ticks, keys};
  };
  return Array.from({length: bytes[at++]}, () => {
    if (bytes[at++] === 0) {
      return null;
    }
    const release = number(), end = number();
    const caster = track(true), target = track(true);
    return {release, end, caster, target, displays: Array.from({length: number()}, () => track(false))};
  });
}

/** A track's numbers at `tick`, null when it is not there. */
function moment(track, tick) {
  const {ticks, keys} = track;
  if (ticks.length === 0 || tick < ticks[0] || tick >= track.end) {
    return null;
  }
  let low = 0, high = ticks.length - 1;
  while (low < high) {
    const middle = low + high + 1 >> 1;
    if (ticks[middle] <= tick) {
      low = middle;
    } else {
      high = middle - 1;
    }
  }
  if (low === ticks.length - 1) {
    return keys[low];
  }
  const part = (tick - ticks[low]) / (ticks[low + 1] - ticks[low]);
  return keys[low].map((value, i) => value + (keys[low + 1][i] - value) * part);
}

// ---- the graphics card ----

let gl = null, program = null, places = null, buffer = null, indices = null, indexed = 0;

function start() {
  const canvas = document.createElement('canvas');
  gl = canvas.getContext('webgl', {alpha: false, antialias: true, depth: true, powerPreference: 'low-power'});
  if (!gl) {
    throw new Error('no WebGL');
  }
  // Taken away (another app needed it): all of it is made again with the next picture
  canvas.addEventListener('webglcontextlost', () => { gl = null; });
  program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX_SHADER], [gl.FRAGMENT_SHADER, FRAGMENT_SHADER]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
    throw new Error(gl.getProgramInfoLog(program) || 'no shader');
  }
  gl.useProgram(program);
  places = Object.fromEntries(['size', 'low', 'high', 'solid'].map(name => [name, gl.getUniformLocation(program, name)]));
  buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  let offset = 0;
  for (const [name, length] of [['at', 3], ['uv', 2], ['rect', 4], ['color', 3]]) {
    const place = gl.getAttribLocation(program, name);
    gl.enableVertexAttribArray(place);
    gl.vertexAttribPointer(place, length, gl.FLOAT, false, VERTEX * 4, offset * 4);
    offset += length;
  }
  indices = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices);
  indexed = 0;
  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LESS);
  gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
}

/** So many faces a draw: an index has 16 bits. */
const MOST = 16383;

function textured(from) {
  if (from.texture?.gl !== gl) {
    const made = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, made);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, from.picture);
    for (const [key, value] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) {
      gl.texParameteri(gl.TEXTURE_2D, key, value);
    }
    from.texture = {gl, made};
  }
  gl.bindTexture(gl.TEXTURE_2D, from.texture.made);
}

/** Gives a bundle's texture back. */
export function drop(from) {
  if (from.texture && from.texture.gl === gl && gl) {
    gl.deleteTexture(from.texture.made);
  }
  from.texture = null;
}

/** Faces to draw: numbers of its own, a place more each time there is no more room. */
class Faces {
  constructor() {
    this.numbers = new Float32Array(4 * VERTEX * 256);
    this.count = 0;
    this.far = [];
  }

  clear() {
    this.count = 0;
    this.far.length = 0;
  }

  /** Four corners seen from `matrix` and `offset`; skipped when it is seen from behind. `rect`: null for one color. */
  add(source, face, matrix, offset, mirrored, view, rect, r, g, b, shaded) {
    const x = [0, 0, 0, 0], y = [0, 0, 0, 0], z = [0, 0, 0, 0];
    for (let i = 0; i < 4; i++) {
      const cx = source[face + i * 3] - view.origin, cy = source[face + i * 3 + 1] - view.origin, cz = source[face + i * 3 + 2] - view.origin;
      x[i] = matrix[0] * cx + matrix[1] * cy + matrix[2] * cz + offset[0];
      y[i] = matrix[3] * cx + matrix[4] * cy + matrix[5] * cz + offset[1];
      z[i] = matrix[6] * cx + matrix[7] * cy + matrix[8] * cz + offset[2];
    }
    const ax = x[1] - x[0], ay = y[1] - y[0], az = z[1] - z[0], bx = x[2] - x[0], by = y[2] - y[0], bz = z[2] - z[0];
    const sign = mirrored ? -1 : 1;
    const nx = (ay * bz - az * by) * sign, ny = (az * bx - ax * bz) * sign, nz = (ax * by - ay * bx) * sign;
    if (!(nz > 1e-9)) {
      return;
    }
    const shade = shaded ? 0.6 + 0.45 * Math.max(0, (nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2]) / Math.hypot(nx, ny, nz)) : 1;
    if ((this.count + 1) * 4 * VERTEX > this.numbers.length) {
      const more = new Float32Array(this.numbers.length * 2);
      more.set(this.numbers);
      this.numbers = more;
    }
    let at = this.count * 4 * VERTEX;
    for (let i = 0; i < 4; i++) {
      this.numbers[at++] = x[i] * view.scaleX + view.x;
      this.numbers[at++] = y[i] * view.scaleY + view.y;
      this.numbers[at++] = -z[i] * DEPTH;
      this.numbers[at++] = rect ? source[face + 12 + i * 2] : 0;
      this.numbers[at++] = rect ? source[face + 13 + i * 2] : 0;
      this.numbers[at++] = rect ? rect[0] : 0;
      this.numbers[at++] = rect ? rect[1] : 0;
      this.numbers[at++] = rect ? rect[2] : 0;
      this.numbers[at++] = rect ? rect[3] : 0;
      this.numbers[at++] = r * shade;
      this.numbers[at++] = g * shade;
      this.numbers[at++] = b * shade;
    }
    this.far.push((z[0] + z[1] + z[2] + z[3]) / 4);
    this.count++;
  }

  /** The farthest first. */
  sort() {
    const order = this.far.map((_, i) => i).sort((a, b) => this.far[a] - this.far[b]);
    const sorted = new Float32Array(this.numbers.length);
    order.forEach((from, to) => sorted.set(this.numbers.subarray(from * 4 * VERTEX, (from + 1) * 4 * VERTEX), to * 4 * VERTEX));
    this.numbers = sorted;
  }

  draw(low, high, solid) {
    gl.uniform1f(places.low, low / 255 - 0.001);
    gl.uniform1f(places.high, high / 255 - 0.001);
    gl.uniform1f(places.solid, solid ? 1 : 0);
    gl.depthMask(solid);
    if (solid) {
      gl.disable(gl.BLEND);
    } else {
      gl.enable(gl.BLEND);
    }
    for (let from = 0; from < this.count; from += MOST) {
      const count = Math.min(MOST, this.count - from);
      gl.bufferData(gl.ARRAY_BUFFER, this.numbers.subarray(from * 4 * VERTEX, (from + count) * 4 * VERTEX), gl.STREAM_DRAW);
      if (count > indexed) {
        const all = new Uint16Array(count * 6);
        for (let i = 0; i < count; i++) {
          all.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
        }
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, all, gl.STATIC_DRAW);
        indexed = count;
      }
      gl.drawElements(gl.TRIANGLES, count * 6, gl.UNSIGNED_SHORT, 0);
    }
  }
}

/** Where a texture's frame is: x, y, width, height. */
function frame(from, face, tick) {
  const [x, y, width, height, frames, ticks] = from.textures[from.faces[face + 20]];
  return [x, y + (frames > 1 ? Math.floor(tick / ticks) % frames : 0) * height, width, height];
}

/** Clears the hidden canvas for a picture as large as `to` is on the screen; `ground`: 0 to 1 three times. */
function begin(to, ground, from) {
  if (!gl) {
    start();
  }
  const more = Math.min(window.devicePixelRatio || 1, 2);
  const width = Math.max(1, Math.round(to.clientWidth * more)), height = Math.max(1, Math.round(to.clientHeight * more));
  if (to.width !== width || to.height !== height) {
    to.width = width;
    to.height = height;
  }
  // Only ever larger: making it anew for every picture is slow
  if (gl.canvas.width < width || gl.canvas.height < height) {
    gl.canvas.width = Math.max(gl.canvas.width, width);
    gl.canvas.height = Math.max(gl.canvas.height, height);
  }
  gl.viewport(0, gl.canvas.height - height, width, height);
  gl.clearColor(...ground, 1);
  gl.depthMask(true);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  textured(from);
  gl.uniform2f(places.size, from.size[0], from.size[1]);
  return {width, height};
}

function finish(to, {width, height}) {
  to.getContext('2d', {alpha: false}).drawImage(gl.canvas, 0, 0, width, height, 0, 0, width, height);
}

const NOWHERE = [0, 0, 0];
const UNCHANGED = [1, 0, 0, 0, 1, 0, 0, 0, 1];

// ---- a creature ----

/** One look of a creature that turns: draw(canvas, yaw). It keeps its size while it turns. */
export class Body {
  constructor(from, look) {
    this.from = from;
    this.parts = [[from.models[look], true], [from.models[look === 'body' ? 'body_glow' : `${look}_glow`], false]].filter(([part]) => part);
    this.faces = new Faces();
    const bounds = this.parts.map(([[first, count]]) => {
      const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
      for (let face = first * FACE; face < (first + count) * FACE; face += FACE) {
        for (let i = 0; i < 12; i++) {
          const value = from.faces[face + i];
          box[i % 3] = Math.min(box[i % 3], value);
          box[i % 3 + 3] = Math.max(box[i % 3 + 3], value);
        }
      }
      return box;
    });
    const [body, glow] = bounds[0][0] < Infinity ? bounds : [bounds[1], null];
    const middle = [(body[0] + body[3]) / 2, (body[2] + body[5]) / 2];
    const reach = box => Math.hypot(Math.max(box[3] - middle[0], middle[0] - box[0]), Math.max(box[5] - middle[1], middle[1] - box[2]));
    let radius = reach(body), low = body[1], high = body[4];
    if (glow && glow[0] < Infinity) {
      // What shines (a crown, but also rays far around it) makes the body only a little smaller
      const more = Math.max(radius * 2, high - low) * 0.15;
      radius = Math.min(Math.max(radius, reach(glow)), radius + more);
      low = Math.max(Math.min(low, glow[1]), low - more);
      high = Math.min(Math.max(high, glow[4]), high + more);
    }
    this.middle = [middle[0], (low + high) / 2, middle[1]];
    this.radius = radius;
    this.high = high - low;
  }

  draw(to, yaw) {
    const picture = begin(to, [28 / 255, 28 / 255, 32 / 255], this.from);
    const pitch = 18, matrix = turned(yaw, pitch);
    const tall = this.high * Math.cos(pitch * Math.PI / 180) + 2 * this.radius * Math.sin(pitch * Math.PI / 180);
    const scale = 2 * 0.92 / Math.max(tall, 2 * this.radius);
    const offset = [0, 3, 6].map(row => -(matrix[row] * this.middle[0] + matrix[row + 1] * this.middle[1] + matrix[row + 2] * this.middle[2]));
    const view = {scaleX: scale, scaleY: scale, x: 0, y: 0, origin: 0};
    this.faces.clear();
    for (const [[first, count], shaded] of this.parts) {
      for (let face = first * FACE; face < (first + count) * FACE; face += FACE) {
        this.faces.add(this.from.faces, face, matrix, offset, false, view, frame(this.from, face, 0), 1, 1, 1, shaded);
      }
    }
    this.faces.draw(250, 1000, true);
    this.faces.draw(26, 250, false);
    finish(to, picture);
  }
}

// ---- a skill ----

const ASPECT = 16 / 9;
const FLOOR_A = [0x2C / 255, 0x30 / 255, 0x3A / 255];
const FLOOR_B = [0x38 / 255, 0x3D / 255, 0x4A / 255];
const FLOOR_SIDE = [0x1C / 255, 0x1F / 255, 0x26 / 255];
const FLOOR_THICK = 0.35;

/** A weapon's skill as SpellPicture draws it: draw(canvas, tick). `view`: scale, x, y, the platform's first tile (x, z), its side. */
export class Spell {
  constructor(from, movie, view) {
    this.from = from;
    this.movie = movie;
    this.turn = turned(62, 24);
    const [scale, x, y, floorX, floorZ, side] = view;
    this.view = {scaleX: 2 * scale / ASPECT, scaleY: 2 * scale, x: 2 * x / ASPECT - 1, y: 1 - 2 * y, origin: 0};
    this.solid = new Faces();
    this.light = new Faces();
    this.tiles = [];
    for (let tileX = floorX; tileX < floorX + side; tileX++) {
      for (let tileZ = floorZ; tileZ < floorZ + side; tileZ++) {
        this.tile((tileX + tileZ & 1) === 0 ? FLOOR_A : FLOOR_B, tileX - 0.5, 0, tileZ - 0.5, tileX - 0.5, 0, tileZ + 0.5, tileX + 0.5, 0, tileZ + 0.5);
      }
    }
    const x0 = floorX - 0.5, z0 = floorZ - 0.5, x1 = x0 + side, z1 = z0 + side, low = -FLOOR_THICK;
    this.tile(FLOOR_SIDE, x0, 0, z1, x0, low, z1, x1, low, z1);
    this.tile(FLOOR_SIDE, x1, 0, z0, x1, low, z0, x0, low, z0);
    this.tile(FLOOR_SIDE, x0, 0, z0, x0, low, z0, x0, low, z1);
    this.tile(FLOOR_SIDE, x1, 0, z1, x1, low, z1, x1, low, z0);
  }

  tile(color, x0, y0, z0, x1, y1, z1, x2, y2, z2) {
    this.tiles.push([[x0, y0, z0, x1, y1, z1, x2, y2, z2, x0 + x2 - x1, y0 + y2 - y1, z0 + z2 - z1], color]);
  }

  figure(name, track, tick) {
    const at = moment(track, Math.min(tick, track.end - 1));
    if (!at) {
      return;
    }
    const hit = name === 'target';
    // The one that is hit: a mob's place is where it stands, a block above the floor on the test server
    const y = hit ? Math.max(0, at[1] - 1) : at[1];
    const matrix = hit ? times(this.turn, [-1, 0, 0, 0, 1, 0, 0, 0, -1]) : this.turn;
    const offset = this.moved(at[0], y, at[2]);
    const [first, count] = this.from.models[name];
    for (let face = first * FACE; face < (first + count) * FACE; face += FACE) {
      this.solid.add(this.from.faces, face, matrix, offset, false, this.view, frame(this.from, face, 0), 1, 1, 1, true);
    }
  }

  moved(x, y, z) {
    return [0, 3, 6].map(row => this.turn[row] * x + this.turn[row + 1] * y + this.turn[row + 2] * z);
  }

  display(track, tick) {
    const model = this.from.models[track.model];
    const now = model && model[1] > 0 ? moment(track, tick) : null;
    if (!now) {
      return;
    }
    const length = Math.hypot(now[3], now[4], now[5], now[6]);
    const x = now[3] / length, y = now[4] / length, z = now[5] / length, w = now[6] / length;
    const turn = [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w),
      2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w),
      2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)];
    // What faces the viewer is turned back against the view: nothing of the view is left
    const matrix = track.facesViewer ? turn : times(this.turn, turn);
    // Its scale, and an item display's own half turn
    for (let row = 0; row < 9; row += 3) {
      matrix[row] *= -now[7];
      matrix[row + 1] *= now[8];
      matrix[row + 2] *= -now[9];
    }
    const volume = determinant(matrix);
    if (!Number.isFinite(volume) || Math.abs(volume) < 1e-10) {
      return;
    }
    const offset = this.moved(now[0], now[1], now[2]);
    const view = {...this.view, origin: 0.5};
    for (let face = model[0] * FACE; face < (model[0] + model[1]) * FACE; face += FACE) {
      const tint = this.from.faces[face + 21];
      const color = track.colors && tint >= 0 && tint < track.colors.length ? track.colors[tint] : 0xFFFFFF;
      this.light.add(this.from.faces, face, matrix, offset, volume < 0, view, frame(this.from, face, tick),
        (color >> 16 & 255) / 255, (color >> 8 & 255) / 255, (color & 255) / 255, false);
    }
  }

  draw(to, tick) {
    const picture = begin(to, [0x14 / 255, 0x16 / 255, 0x1A / 255], this.from);
    this.solid.clear();
    this.light.clear();
    for (const [corners, color] of this.tiles) {
      this.solid.add(corners, 0, times(this.turn, UNCHANGED), NOWHERE, false, this.view, null, ...color, false);
    }
    this.figure('caster', this.movie.caster, tick);
    this.figure('target', this.movie.target, tick);
    this.movie.displays.forEach(track => this.display(track, tick));
    this.light.sort();
    this.solid.draw(12, 1000, true);
    this.light.draw(12, 1000, false);
    finish(to, picture);
  }
}
