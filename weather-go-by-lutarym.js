/**
 * weather-go-by-lutarym.js
 * Version 1.7.0
 * Lovelace Custom Card for Home Assistant: "is the weather right for X?"
 *
 * Fetches an hourly forecast from Open-Meteo (DWD ICON, no API key) for the
 * 06:00-18:00 window of today (or tomorrow, after 18:00) and rates rain,
 * wind and temperature against activity specific ideal ranges.
 *
 * Each activity gets its own animated scene (for example a cyclist who
 * rides along a road) and the expected weather plays in that scene: rain
 * or snow by amount, clouds by probability, wind moves trees, clouds and
 * rain, the sun shines when it is dry, breath clouds show when it is cold.
 *
 * All activities are drawn as real 3D scenes by the card's own small
 * 3D engine (L3D, further down in this file). The card contains no
 * third-party code. Without WebGL 2 it falls back to the 2D scenes.
 *
 * INSTALLATION
 *   1. Copy the file to /config/www/weather-go-by-lutarym.js
 *   2. Settings > Dashboards > Resources > Add resource:
 *        URL:  /local/weather-go-by-lutarym.js
 *        Type: JavaScript Module
 *   3. Clear your browser cache (Ctrl+F5)
 *
 * CONFIGURATION
 *   type: custom:weather-go-by-lutarym
 *   activity: bike                    # bike | running | walking | boating | sailing | football | bbq
 *   lat: 52.52                        # optional, default: 52.52 (Berlin, placeholder)
 *   lon: 13.405                       # optional, default: 13.405 (Berlin, placeholder)
 *   title: My Title                   # optional, overrides the activity's default question
 *   rain_prob_ideal_max: 20           # optional, %
 *   rain_prob_tolerance: 10           # optional, %
 *   rain_amount_ideal_max: 0.5        # optional, mm
 *   rain_amount_tolerance: 0.5        # optional, mm
 *   wind_ideal_max: 20                # optional, km/h
 *   wind_ideal_min: 10                # optional, km/h, only for wind range activities (sailing)
 *   wind_tolerance: 5                 # optional, km/h
 *   temp_ideal_min: 15                # optional, °C
 *   temp_ideal_max: 30                # optional, °C
 *   temp_tolerance: 2                 # optional, °C
 *   height: 220                       # optional, card height in px (100 to 800), default automatic
 *   demo: true                        # optional, sample weather that changes by itself
 *   demo_interval: 20                 # optional, seconds between weather changes in demo mode
 */

/* ================================================================== *
 *  L3D: the card's own small 3D engine (WebGL 2), written for this card.
 *  No third-party code. It has just what the scenes below need:
 *    maths      Vec3, Quat, Mat4, Color
 *    scene      Node, Mesh, Swarm (many copies of one shape), Billboard,
 *               Dots, Strokes, Camera
 *    shapes     box, ball, tube, cone, capsule, ring, disc, sheet, lathe ...
 *    Renderer   sun with soft shadow, sky light, fog, tone curve
 *  Conventions: x right, y up, z towards the viewer; angles in radians;
 *  matrices column by column; colours are kept in linear light.
 * ================================================================== */
const L3D = (() => {
const DOUBLE = 2;   // material side: draw front and back
const TAU = Math.PI * 2;

/* ------------------------------ maths ------------------------------ */

class Vec3 {
  constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }

  set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }

  setScalar(s) { return this.set(s, s, s); }

  copy(v) { return this.set(v.x, v.y, v.z); }

  clone() { return new Vec3(this.x, this.y, this.z); }

  add(v) { return this.addVectors(this, v); }

  sub(v) { return this.subVectors(this, v); }

  addVectors(a, b) { return this.set(a.x + b.x, a.y + b.y, a.z + b.z); }

  subVectors(a, b) { return this.set(a.x - b.x, a.y - b.y, a.z - b.z); }

  addScaledVector(v, s) { return this.set(this.x + v.x * s, this.y + v.y * s, this.z + v.z * s); }

  multiplyScalar(s) { return this.set(this.x * s, this.y * s, this.z * s); }

  dot(v) { return this.x * v.x + this.y * v.y + this.z * v.z; }

  cross(a, b) { return this.set(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x); }

  lengthSq() { return this.dot(this); }

  length() { return Math.sqrt(this.dot(this)); }

  normalize() { return this.multiplyScalar(1 / (this.length() || 1)); }

  lerp(v, f) { return this.lerpVectors(this, v, f); }

  lerpVectors(a, b, f) {
    return this.set(a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f, a.z + (b.z - a.z) * f);
  }

  /** As a point: turned, scaled and moved by the matrix. */
  apply(mat4) {
    const m = mat4.m;
    const { x, y, z } = this;
    return this.set(m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]);
  }
}

/** Rotation as a unit quaternion. onChange tells a Node's angles about it. */
class Quat {
  constructor(x = 0, y = 0, z = 0, w = 1) {
    this.x = x; this.y = y; this.z = z; this.w = w;
    this.onChange = null;
  }

  set(x, y, z, w) {
    this.x = x; this.y = y; this.z = z; this.w = w;
    if (this.onChange) this.onChange();
    return this;
  }

  copy(q) { return this.set(q.x, q.y, q.z, q.w); }

  /** this = a, then seen from outside b: the product a * b. */
  product(a, b) {
    return this.set(
      a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
      a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
      a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
      a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
    );
  }

  multiply(q) { return this.product(this, q); }

  premultiply(q) { return this.product(q, this); }

  setFromAxisAngle(axis, angle) {
    const s = Math.sin(angle / 2);
    return this.set(axis.x * s, axis.y * s, axis.z * s, Math.cos(angle / 2));
  }

  /** The shortest turn from direction a to direction b (unit vectors). */
  setFromUnitVectors(a, b) {
    const w = 1 + a.dot(b);
    if (w < 1e-7) {
      // Opposite directions: half a turn around any axis across a.
      const n = Math.abs(a.x) > Math.abs(a.z) ? new Vec3(-a.y, a.x, 0) : new Vec3(0, -a.z, a.y);
      n.normalize();
      return this.set(n.x, n.y, n.z, 0);
    }
    const c = new Vec3().cross(a, b);
    const k = 1 / Math.sqrt(c.dot(c) + w * w);
    return this.set(c.x * k, c.y * k, c.z * k, w * k);
  }
}

class Mat4 {
  constructor() {
    this.m = new Float32Array(16);
    this.m[0] = 1; this.m[5] = 1; this.m[10] = 1; this.m[15] = 1;
  }

  copy(o) { this.m.set(o.m); return this; }

  makeScale(x, y, z) {
    this.m.fill(0);
    this.m[0] = x; this.m[5] = y; this.m[10] = z; this.m[15] = 1;
    return this;
  }

  /** Scale by s, turn by q, move to p. */
  compose(p, q, s) {
    const m = this.m;
    const { x, y, z, w } = q;
    m[0] = (1 - 2 * (y * y + z * z)) * s.x;
    m[1] = 2 * (x * y + z * w) * s.x;
    m[2] = 2 * (x * z - y * w) * s.x;
    m[3] = 0;
    m[4] = 2 * (x * y - z * w) * s.y;
    m[5] = (1 - 2 * (x * x + z * z)) * s.y;
    m[6] = 2 * (y * z + x * w) * s.y;
    m[7] = 0;
    m[8] = 2 * (x * z + y * w) * s.z;
    m[9] = 2 * (y * z - x * w) * s.z;
    m[10] = (1 - 2 * (x * x + y * y)) * s.z;
    m[11] = 0;
    m[12] = p.x; m[13] = p.y; m[14] = p.z; m[15] = 1;
    return this;
  }

  /** this = a * b (this must be neither of them). */
  product(a, b) {
    const A = a.m;
    const B = b.m;
    const o = this.m;
    for (let c = 0; c < 16; c += 4) {
      const b0 = B[c];
      const b1 = B[c + 1];
      const b2 = B[c + 2];
      const b3 = B[c + 3];
      o[c] = A[0] * b0 + A[4] * b1 + A[8] * b2 + A[12] * b3;
      o[c + 1] = A[1] * b0 + A[5] * b1 + A[9] * b2 + A[13] * b3;
      o[c + 2] = A[2] * b0 + A[6] * b1 + A[10] * b2 + A[14] * b3;
      o[c + 3] = A[3] * b0 + A[7] * b1 + A[11] * b2 + A[15] * b3;
    }
    return this;
  }

  /**
   * Cofactors of the upper 3x3 part into out (9 numbers, by columns) and
   * its determinant as the result. Cofactors divided by the determinant
   * are the matrix for normals (inverse, transposed).
   */
  cofactors(out) {
    const m = this.m;
    out[0] = m[5] * m[10] - m[6] * m[9];
    out[1] = m[6] * m[8] - m[4] * m[10];
    out[2] = m[4] * m[9] - m[5] * m[8];
    out[3] = m[2] * m[9] - m[1] * m[10];
    out[4] = m[0] * m[10] - m[2] * m[8];
    out[5] = m[1] * m[8] - m[0] * m[9];
    out[6] = m[1] * m[6] - m[2] * m[5];
    out[7] = m[2] * m[4] - m[0] * m[6];
    out[8] = m[0] * m[5] - m[1] * m[4];
    return m[0] * out[0] + m[1] * out[1] + m[2] * out[2];
  }

  /** this = inverse of a matrix that only moves, turns and scales. */
  inverseOf(a) {
    const c = new Array(9);
    const k = 1 / (a.cofactors(c) || 1);
    const [x, y, z] = [a.m[12], a.m[13], a.m[14]];
    const o = this.m;
    for (let r = 0; r < 3; r += 1) {
      const i = c[r * 3] * k;
      const j = c[r * 3 + 1] * k;
      const l = c[r * 3 + 2] * k;
      o[r] = i; o[r + 4] = j; o[r + 8] = l;
      o[r + 12] = -(i * x + j * y + l * z);
      o[r * 4 + 3] = 0;
    }
    o[15] = 1;
    return this;
  }

  /** The largest scale along one of the axes. */
  maxScale() {
    const m = this.m;
    return Math.sqrt(Math.max(m[0] * m[0] + m[1] * m[1] + m[2] * m[2], m[4] * m[4] + m[5] * m[5] + m[6] * m[6], m[8] * m[8] + m[9] * m[9] + m[10] * m[10]));
  }
}

/** Screen value (0..1) to linear light and back. */
const toLinear = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const toScreen = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

class Color {
  constructor(c = '#FFFFFF') { this.set(c); }

  /** From '#RRGGBB' or another Color. */
  set(c) {
    if (c instanceof Color) return this.copy(c);
    const n = parseInt(c.slice(1), 16);
    this.r = toLinear((n >> 16) / 255);
    this.g = toLinear(((n >> 8) & 255) / 255);
    this.b = toLinear((n & 255) / 255);
    return this;
  }

  copy(c) { this.r = c.r; this.g = c.g; this.b = c.b; return this; }

  clone() { return new Color(this); }

  lerp(c, f) {
    this.r += (c.r - this.r) * f;
    this.g += (c.g - this.g) * f;
    this.b += (c.b - this.b) * f;
    return this;
  }

  multiplyScalar(s) { this.r *= s; this.g *= s; this.b *= s; return this; }

  /** Hue, saturation and lightness, each 0..1. */
  setHSL(h, s, l) {
    const chroma = (1 - Math.abs(2 * l - 1)) * s;
    const part = (shift) => {
      const k = (((h * 6 + shift) % 6) + 6) % 6;
      return l + chroma * (Math.min(1, Math.max(0, Math.abs(k - 3) - 1)) - 0.5);
    };
    this.r = part(0);
    this.g = part(4);
    this.b = part(2);
    return this;
  }

  offsetHSL(dh, ds, dl) {
    const { r, g, b } = this;
    const hi = Math.max(r, g, b);
    const lo = Math.min(r, g, b);
    const d = hi - lo;
    const l = (hi + lo) / 2;
    let h = 0;
    if (d > 0) {
      if (hi === r) h = (g - b) / d;
      else if (hi === g) h = 2 + (b - r) / d;
      else h = 4 + (r - g) / d;
    }
    const s = d > 0 ? d / (1 - Math.abs(2 * l - 1)) : 0;
    const unit = (v) => Math.min(1, Math.max(0, v));
    return this.setHSL(h / 6 + dh, unit(s + ds), unit(l + dl));
  }

  getHexString() {
    return [this.r, this.g, this.b]
      .map((v) => Math.round(Math.min(1, Math.max(0, toScreen(v))) * 255).toString(16).padStart(2, '0')).join('');
  }
}

/* ------------------------------ shapes ------------------------------ */

/** One kind of data per corner (position, normal, colour), n numbers each. */
class Attr {
  constructor(array, size) {
    this.array = array instanceof Float32Array ? array : new Float32Array(array);
    this.size = size;
    this.version = 1;
  }

  get count() { return this.array.length / this.size; }

  /** Set to true after changing values: they are sent to the GPU again. */
  set needsUpdate(v) { if (v) this.version += 1; }

  getX(i) { return this.array[i * this.size]; }

  getY(i) { return this.array[i * this.size + 1]; }

  getZ(i) { return this.array[i * this.size + 2]; }

  setY(i, v) { this.array[i * this.size + 1] = v; }

  setZ(i, v) { this.array[i * this.size + 2] = v; }

  setXYZ(i, x, y, z) {
    const k = i * this.size;
    this.array[k] = x; this.array[k + 1] = y; this.array[k + 2] = z;
  }
}

/** Middle and radius of a ball around all points. */
function ballAround(pos) {
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i += 1) {
    const a = i % 3;
    if (pos[i] < lo[a]) lo[a] = pos[i];
    if (pos[i] > hi[a]) hi[a] = pos[i];
  }
  const c = new Vec3((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2);
  let r = 0;
  for (let i = 0; i < pos.length; i += 3) r = Math.max(r, Math.hypot(pos[i] - c.x, pos[i + 1] - c.y, pos[i + 2] - c.z));
  return { center: c, radius: r };
}

/** A surface of triangles. */
class Geometry {
  constructor() {
    this.attributes = {};
    this.index = null;
    this.seams = [];     // groups of corners at the same place that share a normal
    this.ball = null;
  }

  /** Sets position, normal or color (three numbers per corner). */
  put(name, array) { this.attributes[name] = new Attr(array, 3); return this; }

  setIndex(list) { this.index = list; return this; }

  /** The ball around the shape, to skip it when out of view. */
  bounds() {
    if (!this.ball) this.ball = ballAround(this.attributes.position.array);
    return this.ball;
  }

  /** Normals from the triangles, soft wherever triangles share a corner. */
  smoothNormals() {
    const p = this.attributes.position.array;
    if (!this.attributes.normal) this.put('normal', new Float32Array(p.length));
    const n = this.attributes.normal.array;
    n.fill(0);
    const ix = this.index;
    const count = ix ? ix.length : p.length / 3;
    for (let i = 0; i < count; i += 3) {
      const a = (ix ? ix[i] : i) * 3;
      const b = (ix ? ix[i + 1] : i + 1) * 3;
      const c = (ix ? ix[i + 2] : i + 2) * 3;
      const ux = p[b] - p[a];
      const uy = p[b + 1] - p[a + 1];
      const uz = p[b + 2] - p[a + 2];
      const vx = p[c] - p[a];
      const vy = p[c + 1] - p[a + 1];
      const vz = p[c + 2] - p[a + 2];
      const nx = uy * vz - uz * vy;
      const ny = uz * vx - ux * vz;
      const nz = ux * vy - uy * vx;
      n[a] += nx; n[a + 1] += ny; n[a + 2] += nz;
      n[b] += nx; n[b + 1] += ny; n[b + 2] += nz;
      n[c] += nx; n[c + 1] += ny; n[c + 2] += nz;
    }
    this.seams.forEach((group) => {
      for (let k = 0; k < 3; k += 1) {
        const sum = group.reduce((s, i) => s + n[i * 3 + k], 0);
        group.forEach((i) => { n[i * 3 + k] = sum; });
      }
    });
    for (let i = 0; i < n.length; i += 3) {
      const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1;
      n[i] /= l; n[i + 1] /= l; n[i + 2] /= l;
    }
    this.attributes.normal.needsUpdate = true;
    return this;
  }

  /** The same surface with three corners of its own for every triangle. */
  unshared() {
    if (!this.index) return this;
    const out = new Geometry();
    Object.entries(this.attributes).forEach(([name, at]) => {
      const a = new Float32Array(this.index.length * 3);
      this.index.forEach((v, i) => { for (let k = 0; k < 3; k += 1) a[i * 3 + k] = at.array[v * 3 + k]; });
      out.put(name, a);
    });
    return out;
  }

  /** Moves all corners by a matrix. */
  transform(mat4) {
    const v = new Vec3();
    const p = this.attributes.position;
    for (let i = 0; i < p.count; i += 1) {
      v.set(p.getX(i), p.getY(i), p.getZ(i)).apply(mat4);
      p.setXYZ(i, v.x, v.y, v.z);
    }
    const n = this.attributes.normal;
    if (n) {
      const c = new Array(9);
      const s = mat4.cofactors(c) < 0 ? -1 : 1;
      for (let i = 0; i < n.count; i += 1) {
        const [x, y, z] = [n.getX(i) * s, n.getY(i) * s, n.getZ(i) * s];
        v.set(c[0] * x + c[3] * y + c[6] * z, c[1] * x + c[4] * y + c[7] * z, c[2] * x + c[5] * y + c[8] * z).normalize();
        n.setXYZ(i, v.x, v.y, v.z);
      }
    }
    this.ball = null;
    return this;
  }

  place(p, q, s) { return this.transform(new Mat4().compose(p, q, s)); }

  translate(x, y, z) { return this.place(new Vec3(x, y, z), new Quat(), new Vec3(1, 1, 1)); }

  scale(x, y, z) { return this.place(new Vec3(), new Quat(), new Vec3(x, y, z)); }

  applyQuaternion(q) { return this.place(new Vec3(), q, new Vec3(1, 1, 1)); }

  rotateX(a) { return this.applyQuaternion(new Quat().setFromAxisAngle(new Vec3(1, 0, 0), a)); }

  rotateY(a) { return this.applyQuaternion(new Quat().setFromAxisAngle(new Vec3(0, 1, 0), a)); }

  rotateZ(a) { return this.applyQuaternion(new Quat().setFromAxisAngle(new Vec3(0, 0, 1), a)); }
}

/**
 * A surface over a grid of (cols + 1) x (rows + 1) corners. at(i, j) gives
 * [x, y, z, nx, ny, nz]. Outside is where i, j and the normal form a right
 * hand. Triangles without area (at a pole) are left out.
 */
function gridShape(cols, rows, at) {
  const g = new Geometry();
  const pos = [];
  const nor = [];
  const idx = [];
  for (let j = 0; j <= rows; j += 1) {
    for (let i = 0; i <= cols; i += 1) {
      const [x, y, z, nx, ny, nz] = at(i, j);
      const l = Math.hypot(nx, ny, nz) || 1;
      pos.push(x, y, z);
      nor.push(nx / l, ny / l, nz / l);
    }
  }
  const same = (a, b) => Math.hypot(pos[a * 3] - pos[b * 3], pos[a * 3 + 1] - pos[b * 3 + 1], pos[a * 3 + 2] - pos[b * 3 + 2]) < 1e-6;
  const w = cols + 1;
  for (let j = 0; j < rows; j += 1) {
    for (let i = 0; i < cols; i += 1) {
      const a = j * w + i;
      const b = a + 1;
      const c = a + w;
      const d = c + 1;
      if (!same(a, b)) idx.push(a, b, d);
      if (!same(c, d)) idx.push(a, d, c);
    }
  }
  for (let j = 0; j <= rows; j += 1) {
    const r = j * w;
    if (same(r, r + 1)) g.seams.push(Array.from({ length: w }, (_, i) => r + i));
    else if (same(r, r + cols)) g.seams.push([r, r + cols]);
  }
  return g.put('position', pos).put('normal', nor).setIndex(idx);
}

/** Turns a profile around the y axis. profile: [radius, y, nr, ny], bottom up. */
function spin(profile, seg) {
  return gridShape(seg, profile.length - 1, (i, j) => {
    const [r, y, nr, ny] = profile[j];
    const s = Math.sin((i / seg) * TAU);
    const c = Math.cos((i / seg) * TAU);
    return [r * s, y, r * c, nr * s, ny, nr * c];
  });
}

/** Several shapes as one, corners and triangles side by side. */
function join(list) {
  const g = new Geometry();
  const pos = [];
  const nor = [];
  const idx = [];
  list.forEach((s) => {
    const base = pos.length / 3;
    s.attributes.position.array.forEach((v) => pos.push(v));
    s.attributes.normal.array.forEach((v) => nor.push(v));
    s.index.forEach((v) => idx.push(v + base));
    s.seams.forEach((q) => g.seams.push(q.map((v) => v + base)));
  });
  return g.put('position', pos).put('normal', nor).setIndex(idx);
}

/** Flat sheet in the x-y plane, seen from +z. */
function sheet(w, h, nx = 1, ny = 1) {
  return gridShape(nx, ny, (i, j) => [(i / nx - 0.5) * w, (j / ny - 0.5) * h, 0, 0, 0, 1]);
}

function box(w, h, d) {
  const H = Math.PI / 2;
  return join([
    sheet(w, h).translate(0, 0, d / 2),
    sheet(w, h).rotateY(Math.PI).translate(0, 0, -d / 2),
    sheet(d, h).rotateY(H).translate(w / 2, 0, 0),
    sheet(d, h).rotateY(-H).translate(-w / 2, 0, 0),
    sheet(w, d).rotateX(-H).translate(0, h / 2, 0),
    sheet(w, d).rotateX(H).translate(0, -h / 2, 0),
  ]);
}

/**
 * Ball, or a part of it: around the y axis from angle a0 (0 = towards -x,
 * turning over +z) over the angle a, and from the top (0) down from b0 over b.
 */
function ball(r, seg, rows, a0 = 0, a = TAU, b0 = 0, b = Math.PI) {
  return gridShape(seg, rows, (i, j) => {
    const u = a0 + (i / seg) * a;
    const v = b0 + (1 - j / rows) * b;
    const n = [-Math.cos(u) * Math.sin(v), Math.cos(v), Math.sin(u) * Math.sin(v)];
    // Exactly on the axis at a pole, so that its corners are one point.
    if (Math.abs(n[0]) + Math.abs(n[2]) < 1e-9) { n[0] = 0; n[2] = 0; }
    return [n[0] * r, n[1] * r, n[2] * r, ...n];
  });
}

/** Disc in the x-y plane, seen from +z. */
function disc(r, seg) {
  return gridShape(seg, 1, (i, j) => {
    const a = -(i / seg) * TAU;
    return [Math.cos(a) * r * j, Math.sin(a) * r * j, 0, 0, 0, 1];
  });
}

/** Upright tube, radius r1 at the top and r0 at the bottom. */
function tube(r1, r0, h, seg, open = false) {
  const parts = [spin([[r0, -h / 2, h, r0 - r1], [r1, h / 2, h, r0 - r1]], seg)];
  if (!open) {
    if (r1 > 0) parts.push(disc(r1, seg).rotateX(-Math.PI / 2).translate(0, h / 2, 0));
    if (r0 > 0) parts.push(disc(r0, seg).rotateX(Math.PI / 2).translate(0, -h / 2, 0));
  }
  return join(parts);
}

const cone = (r, h, seg) => tube(0, r, h, seg);

/** Upright rod of the given length with half balls at both ends. */
function capsule(r, len, capRows, seg) {
  const profile = [];
  [[-Math.PI / 2, -len / 2], [0, len / 2]].forEach(([from, y]) => {
    for (let i = 0; i <= capRows; i += 1) {
      const a = from + (i / capRows) * (Math.PI / 2);
      const c = Math.abs(a) > 1.5707 ? 0 : Math.cos(a);
      profile.push([r * c, y + r * Math.sin(a), c, Math.sin(a)]);
    }
  });
  return spin(profile, seg);
}

/** Ring (or an arc of it) around the z axis, starting at +x. */
function ring(R, r, segTube, seg, arc = TAU) {
  return gridShape(seg, segTube, (i, j) => {
    const u = (i / seg) * arc;
    const v = (j / segTube) * TAU;
    const n = [Math.cos(v) * Math.cos(u), Math.cos(v) * Math.sin(u), Math.sin(v)];
    return [R * Math.cos(u) + r * n[0], R * Math.sin(u) + r * n[1], r * n[2], ...n];
  });
}

/** Turned shape from a list of [radius, y]. */
function lathe(pts, seg) {
  return spin(pts.map(([r, y]) => [r, y, 1, 0]), seg).smoothNormals();
}

/**
 * Body with equal triangles from its corners: every three corners that are
 * neighbours (nearest to each other) are a face.
 */
function facets(corners, r) {
  const v = corners.map((c) => new Vec3(...c).normalize().multiplyScalar(r));
  const dist = (a, b) => v[a].clone().sub(v[b]).length();
  const edge = Math.min(...v.slice(1).map((_, i) => dist(0, i + 1))) * 1.01;
  const pos = [];
  for (let a = 0; a < v.length; a += 1) {
    for (let b = a + 1; b < v.length; b += 1) {
      for (let c = b + 1; c < v.length; c += 1) {
        if (dist(a, b) > edge || dist(b, c) > edge || dist(a, c) > edge) continue;
        const n = new Vec3().cross(v[b].clone().sub(v[a]), v[c].clone().sub(v[a]));
        (n.dot(v[a]) > 0 ? [a, b, c] : [a, c, b]).forEach((i) => pos.push(v[i].x, v[i].y, v[i].z));
      }
    }
  }
  return new Geometry().put('position', pos).smoothNormals();
}

const pyramid = (r) => facets([[1, 1, 1], [-1, -1, 1], [-1, 1, -1], [1, -1, -1]], r);

function pebble(r) {
  const g = (1 + Math.sqrt(5)) / 2;
  const c = [];
  [-1, 1].forEach((a) => [-g, g].forEach((b) => c.push([0, a, b], [a, b, 0], [b, 0, a])));
  return facets(c, r);
}

/** Outline in the x-y plane from lines and curves, as a list of points. */
class Outline {
  constructor(steps = 10) { this.steps = steps; this.pts = []; }

  moveTo(x, y) { this.pts.push([x, y]); }

  lineTo(x, y) { this.pts.push([x, y]); }

  /** Curve to (x, y), pulled towards (cx, cy). */
  quadraticCurveTo(cx, cy, x, y) {
    const [ax, ay] = this.pts[this.pts.length - 1];
    for (let i = 1; i <= this.steps; i += 1) {
      const t = i / this.steps;
      const s = 1 - t;
      this.pts.push([s * s * ax + 2 * s * t * cx + t * t * x, s * s * ay + 2 * s * t * cy + t * t * y]);
    }
  }

  /** The points without repeats, counter-clockwise. */
  points() {
    const p = this.pts.filter((a, i, l) => {
      const b = l[(i + 1) % l.length];
      return Math.hypot(a[0] - b[0], a[1] - b[1]) > 1e-6;
    });
    const area = p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0);
    return area < 0 ? p.reverse() : p;
  }
}

/** Cuts a simple outline into triangles, one corner ("ear") after the other. */
function cutOutline(p) {
  const left = p.map((_, i) => i);
  const out = [];
  const turn = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  while (left.length > 3) {
    const n = left.length;
    let ear = left.findIndex((_, k) => {
      const [a, b, c] = [left[(k + n - 1) % n], left[k], left[(k + 1) % n]];
      if (turn(p[a], p[b], p[c]) <= 0) return false;
      return !left.some((q) => q !== a && q !== b && q !== c
        && turn(p[a], p[b], p[q]) >= 0 && turn(p[b], p[c], p[q]) >= 0 && turn(p[c], p[a], p[q]) >= 0);
    });
    if (ear < 0) ear = 0;
    out.push([left[(ear + n - 1) % n], left[ear], left[(ear + 1) % n]]);
    left.splice(ear, 1);
  }
  out.push(left);
  return out;
}

/** The inside of an outline as a flat shape, seen from +z. */
function flatShape(outline) {
  const p = outline.points();
  const pos = [];
  cutOutline(p).forEach((t) => t.forEach((i) => pos.push(p[i][0], p[i][1], 0)));
  return new Geometry().put('position', pos).smoothNormals();
}

/**
 * An outline as a solid body from z = 0 to depth, with rounded edges that
 * stand out by `bevel` on all sides.
 */
function extrude(outline, depth, bevel, bevelSteps = 3) {
  const p = outline.points();
  const n = p.length;
  // Which way each corner moves when the outline grows by one.
  const grow = p.map((b, i) => {
    const a = p[(i + n - 1) % n];
    const c = p[(i + 1) % n];
    const l1 = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const l2 = Math.hypot(c[0] - b[0], c[1] - b[1]);
    const n1 = [(b[1] - a[1]) / l1, (a[0] - b[0]) / l1];
    const n2 = [(c[1] - b[1]) / l2, (b[0] - c[0]) / l2];
    const k = 1 / Math.max(0.5, 1 + n1[0] * n2[0] + n1[1] * n2[1]);
    return [(n1[0] + n2[0]) * k, (n1[1] + n2[1]) * k];
  });
  const layers = [];
  for (let i = 0; i <= bevelSteps; i += 1) {
    const a = (i / bevelSteps) * (Math.PI / 2);
    layers.push([-Math.cos(a) * bevel, Math.sin(a) * bevel]);
  }
  for (let i = bevelSteps; i >= 0; i -= 1) layers.push([depth - layers[i][0], layers[i][1]]);
  const pos = [];
  const put = (i, k) => { const [z, o] = layers[k]; pos.push(p[i][0] + grow[i][0] * o, p[i][1] + grow[i][1] * o, z); };
  for (let k = 0; k < layers.length - 1; k += 1) {
    for (let i = 0; i < n; i += 1) {
      const j = (i + 1) % n;
      put(i, k); put(j, k); put(j, k + 1);
      put(i, k); put(j, k + 1); put(i, k + 1);
    }
  }
  cutOutline(p).forEach(([a, b, c]) => {
    put(a, 0); put(c, 0); put(b, 0);
    const e = layers.length - 1;
    put(a, e); put(b, e); put(c, e);
  });
  return new Geometry().put('position', pos).smoothNormals();
}

/* ------------------------------ scene ------------------------------ */

/** Three angles of a Node. Turned in the given order of axes. */
class Angles {
  constructor(quat) {
    this.q = quat;
    this.order = 'XYZ';
    this.v = [0, 0, 0];
    this.stale = false;
    quat.onChange = () => { if (!this.busy) this.stale = true; };
  }

  /** Angles again from the rotation, after that was set directly. */
  read() {
    if (!this.stale) return this.v;
    this.stale = false;
    const m = new Mat4().compose(new Vec3(), this.q, new Vec3(1, 1, 1)).m;
    const safe = (s) => Math.asin(Math.min(1, Math.max(-1, s)));
    if (this.order === 'YZX') this.v = [Math.atan2(-m[9], m[5]), Math.atan2(-m[2], m[0]), safe(m[1])];
    else this.v = [Math.atan2(-m[9], m[10]), safe(m[8]), Math.atan2(-m[4], m[0])];
    return this.v;
  }

  set(x, y, z) {
    this.v = [x, y, z];
    this.stale = false;
    const { q } = this;
    this.busy = true;
    q.set(0, 0, 0, 1);
    const turn = new Quat();
    [...this.order].forEach((axis) => {
      const i = axis.charCodeAt(0) - 88;
      if (this.v[i]) q.multiply(turn.setFromAxisAngle({ x: +(i === 0), y: +(i === 1), z: +(i === 2) }, this.v[i]));
    });
    this.busy = false;
    return this;
  }

  get x() { return this.read()[0]; }

  get y() { return this.read()[1]; }

  get z() { return this.read()[2]; }

  set x(a) { const v = this.read(); this.set(a, v[1], v[2]); }

  set y(a) { const v = this.read(); this.set(v[0], a, v[2]); }

  set z(a) { const v = this.read(); this.set(v[0], v[1], a); }
}

/** Something in the scene with a place, a rotation, a size and children. */
class Node {
  constructor() {
    this.position = new Vec3();
    this.quaternion = new Quat();
    this.rotation = new Angles(this.quaternion);
    this.scale = new Vec3(1, 1, 1);
    this.visible = true;
    this.castShadow = false;
    this.receiveShadow = false;
    this.renderOrder = 0;
    this.userData = {};
    this.parent = null;
    this.children = [];
    this.local = new Mat4();
    this.world = new Mat4();
  }

  add(child) {
    if (child.parent) child.parent.children.splice(child.parent.children.indexOf(child), 1);
    child.parent = this;
    this.children.push(child);
    return this;
  }

  traverse(fn) {
    fn(this);
    this.children.forEach((c) => c.traverse(fn));
  }

  /** A new, empty object of the same kind (for clone). */
  blank() { return new Node(); }

  /** Copy with all children; shapes and materials are shared. */
  clone() {
    const o = this.blank();
    o.position.copy(this.position);
    o.rotation.order = this.rotation.order;
    o.quaternion.copy(this.quaternion);
    o.scale.copy(this.scale);
    ['visible', 'castShadow', 'receiveShadow', 'renderOrder'].forEach((k) => { o[k] = this[k]; });
    this.children.forEach((c) => o.add(c.clone()));
    return o;
  }

  place() {
    this.local.compose(this.position, this.quaternion, this.scale);
    if (this.parent) this.world.product(this.parent.world, this.local);
    else this.world.copy(this.local);
  }

  /** World matrix of this object, after bringing all its parents up to date. */
  worldNow() {
    if (this.parent) this.parent.worldNow();
    this.place();
    return this.world;
  }

  localToWorld(v) { return v.apply(this.worldNow()); }

  worldToLocal(v) { return v.apply(new Mat4().inverseOf(this.worldNow())); }

  getWorldPosition(v) { return v.set(0, 0, 0).apply(this.worldNow()); }
}

class Mesh extends Node {
  constructor(geometry, material) {
    super();
    this.isMesh = true;
    this.geometry = geometry;
    this.material = material;
    this.cull = true;    // skip when out of view
  }

  blank() { return new Mesh(this.geometry, this.material); }

  bounds() { return this.geometry.bounds(); }
}

/** Many copies of one shape, each with its own matrix and colour. */
class Swarm extends Mesh {
  constructor(geometry, material, count) {
    super(geometry, material);
    this.count = count;
    this.matrices = new Attr(new Float32Array(count * 16), 16);
    this.colors = null;
    this.ball = null;
  }

  setMatrixAt(i, mat4) { this.matrices.array.set(mat4.m, i * 16); }

  setColorAt(i, c) {
    if (!this.colors) this.colors = new Attr(new Float32Array(this.matrices.count * 3).fill(1), 3);
    this.colors.setXYZ(i, c.r, c.g, c.b);
  }

  /** The ball around all copies as they are now. */
  bounds() {
    if (this.ball) return this.ball;
    const one = this.geometry.bounds();
    const m = new Mat4();
    const v = new Vec3();
    const mid = [];
    const rad = [];
    for (let i = 0; i < this.count; i += 1) {
      m.m.set(this.matrices.array.subarray(i * 16, i * 16 + 16));
      v.copy(one.center).apply(m);
      mid.push(v.x, v.y, v.z);
      rad.push(one.radius * m.maxScale());
    }
    this.ball = ballAround(mid);
    const c = this.ball.center;
    this.ball.radius = rad.reduce((r, s, i) => Math.max(r, s + Math.hypot(mid[i * 3] - c.x, mid[i * 3 + 1] - c.y, mid[i * 3 + 2] - c.z)), 0);
    return this.ball;
  }
}

/** Picture that always faces the camera; material.rotation turns it. */
class Billboard extends Mesh {
  constructor(material) {
    super(Billboard.quad, material);
    this.isMesh = false;
    this.isBillboard = true;
  }

  blank() { return new Billboard(this.material); }
}
Billboard.quad = sheet(1, 1);

/** Round dots at the corners of a shape. material.size in world units. */
class Dots extends Mesh {
  constructor(geometry, material) { super(geometry, material); this.isMesh = false; this.isDots = true; }
}

/** Thin lines, each from one corner to the next (pairs). */
class Strokes extends Mesh {
  constructor(geometry, material) { super(geometry, material); this.isMesh = false; this.isStrokes = true; }
}

class Camera extends Node {
  constructor(fov, near, far) {
    super();
    Object.assign(this, { fov, near, far, aspect: 1 });
  }

  /** Turns the camera (which sits directly in the scene) towards a point. */
  lookAt(p) {
    const z = this.position.clone().sub(p).normalize();
    const x = new Vec3().cross(new Vec3(0, 1, 0), z).normalize();
    // First around y, then up or down: the horizon stays level.
    const yaw = Math.atan2(z.x, z.z);
    this.quaternion.setFromAxisAngle(new Vec3(0, 1, 0), yaw).premultiply(new Quat().setFromAxisAngle(x, -Math.asin(z.y)));
  }

  projection() {
    const f = 1 / Math.tan((this.fov * Math.PI) / 360);
    const out = new Mat4();
    const m = out.m;
    m[0] = f / this.aspect;
    m[5] = f;
    m[10] = (this.far + this.near) / (this.near - this.far);
    m[11] = -1;
    m[14] = (2 * this.far * this.near) / (this.near - this.far);
    m[15] = 0;
    return out;
  }
}

/** Picture from a canvas. raw: shown as it is, without light or tone curve. */
class CanvasTexture {
  constructor(canvas, raw = false) { this.canvas = canvas; this.raw = raw; this.version = 1; }

  set needsUpdate(v) { if (v) this.version += 1; }
}

/**
 * How a surface looks. lit: takes light and shadow (roughness, metalness,
 * emissive); otherwise the plain colour, or a picture (map).
 */
class Material {
  constructor(o = {}) {
    Object.assign(this, {
      lit: false, map: null, roughness: 1, metalness: 0, emissiveIntensity: 1, opacity: 1, transparent: false,
      depthTest: true, depthWrite: true, side: 0, facets: false, vertexColors: false, additive: false, fog: true,
      size: 1, rotation: 0,
    }, o);
    this.color = new Color(o.color);
    this.emissive = new Color(o.emissive || '#000000');
  }
}

const lit = (o) => new Material({ ...o, lit: true });
const plain = (o) => new Material(o);

/* ------------------------------ shaders ------------------------------ */

const VERT = `
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNor;
layout(location=2) in vec3 aCol;
layout(location=3) in mat4 aInst;
layout(location=7) in vec3 aInstCol;
uniform mat4 uWorld, uView, uProj, uShadowM;
uniform mat3 uNormalM;
uniform float uDotSize, uNormalBias;
uniform vec4 uTurn;
out vec3 vPos, vNor, vCol, vShadow;
out vec2 vUv;
out float vDepth;
void main() {
  vCol = vec3(1.0);
#ifdef COLORS
  vCol *= aCol;
#endif
#ifdef SWARM_COLORS
  vCol *= aInstCol;
#endif
  vec3 n = aNor;
#ifdef BILLBOARD
  // The corner is moved on the picture plane; uTurn: cos, sin, width, height.
  vec2 c = aPos.xy * uTurn.zw;
  c = vec2(uTurn.x * c.x - uTurn.y * c.y, uTurn.y * c.x + uTurn.x * c.y);
  vec4 p = vec4(uWorld[3].xyz, 1.0);
  vec4 v = uView * p + vec4(c, 0.0, 0.0);
  vUv = aPos.xy + 0.5;
#else
#ifdef SWARM
  vec4 p = uWorld * aInst * vec4(aPos, 1.0);
  mat3 im = mat3(aInst);
  n = im * (n / max(vec3(dot(im[0], im[0]), dot(im[1], im[1]), dot(im[2], im[2])), vec3(1e-12)));
#else
  vec4 p = uWorld * vec4(aPos, 1.0);
#endif
  vec4 v = uView * p;
#endif
  vPos = p.xyz;
  vNor = uNormalM * n;
  vDepth = -v.z;
#ifdef LIT
  vec4 s = uShadowM * vec4(p.xyz + normalize(vNor + vec3(0.0, 1e-9, 0.0)) * uNormalBias, 1.0);
  vShadow = s.xyz * 0.5 + 0.5;
#endif
  gl_Position = uProj * v;
#ifdef DOTS
  gl_PointSize = uDotSize / max(vDepth, 1e-3);
#endif
}`;

const FRAG = `
uniform vec3 uColor, uEmissive, uEye, uSunDir, uSunCol, uSkyCol, uGroundCol, uFogCol;
uniform float uOpacity, uRough, uMetal, uExposure, uReceive, uShadowBias, uShadowStep;
uniform vec2 uFog;
uniform sampler2D uMap;
uniform highp sampler2DShadow uShadowMap;
in vec3 vPos, vNor, vCol, vShadow;
in vec2 vUv;
in float vDepth;
out vec4 outColor;

/* Share of the sun that arrives: five soft looks into the shadow map. */
float sunlight() {
  if (uReceive < 0.5) return 1.0;
  if (any(lessThan(vShadow, vec3(0.0))) || any(greaterThan(vShadow, vec3(1.0)))) return 1.0;
  vec3 s = vec3(vShadow.xy, vShadow.z - uShadowBias);
  float o = uShadowStep;
  float l = texture(uShadowMap, s) * 2.0;
  l += texture(uShadowMap, s + vec3(o, o * 0.4, 0.0));
  l += texture(uShadowMap, s + vec3(-o * 0.4, o, 0.0));
  l += texture(uShadowMap, s + vec3(-o, -o * 0.4, 0.0));
  l += texture(uShadowMap, s + vec3(o * 0.4, -o, 0.0));
  return l / 6.0;
}

/* Bright light to what a screen can show: soft shoulder, and very bright
   colours lose a little of their colour, like on film. */
vec3 tone(vec3 c) {
  c = max(mix(c, vec3(dot(c, vec3(0.25, 0.6, 0.15))), 0.08), 0.0) * uExposure;
  c = pow(c, vec3(1.7));
  return 0.925 * c / (c + 0.177);
}

vec3 toScreen(vec3 c) {
  return mix(c * 12.92, 1.055 * pow(max(c, 1e-6), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}

void main() {
  vec3 base = uColor * vCol;
  float alpha = uOpacity;
#ifdef MAP
#ifdef DOTS
  vec4 t = texture(uMap, gl_PointCoord);
#else
  vec4 t = texture(uMap, vUv);
#endif
  base *= t.rgb;
  alpha *= t.a;
#endif
  vec3 col = base;
#ifdef LIT
#ifdef FACETS
  vec3 n = normalize(cross(dFdx(vPos), dFdy(vPos)));
#else
  vec3 n = normalize(vNor);
#ifdef DOUBLE
  if (!gl_FrontFacing) n = -n;
#endif
#endif
  vec3 toEye = normalize(uEye - vPos);
  vec3 matte = base * (1.0 - uMetal) / 3.14159265;
  vec3 shine = mix(vec3(0.04), base, uMetal);
  col = matte * mix(uGroundCol, uSkyCol, 0.5 + 0.5 * n.y) + uEmissive;
  float nl = dot(n, uSunDir);
  if (nl > 0.0) {
    // Gloss: microfacets (GGX), wide on rough and narrow on smooth surfaces.
    vec3 h = normalize(uSunDir + toEye);
    float nh = max(dot(n, h), 0.0);
    float nv = max(dot(n, toEye), 1e-3);
    float a = max(uRough, 0.06);
    a *= a;
    float a2 = a * a;
    float d = nh * nh * (a2 - 1.0) + 1.0;
    d = a2 / (3.14159265 * d * d);
    float g = 0.5 / (nl * sqrt(nv * nv * (1.0 - a2) + a2) + nv * sqrt(nl * nl * (1.0 - a2) + a2));
    vec3 f = shine + (1.0 - shine) * pow(1.0 - max(dot(toEye, h), 0.0), 5.0);
    col += (matte + f * (d * g)) * uSunCol * (nl * sunlight());
  }
#endif
  col = toScreen(tone(col));
#ifdef FOG
  col = mix(col, uFogCol, smoothstep(uFog.x, uFog.y, vDepth));
#endif
  outColor = vec4(col, alpha);
}`;

const SKY_VERT = `
out vec2 vUv;
void main() {
  // One triangle over the whole picture, behind everything.
  vUv = vec2(gl_VertexID == 1 ? 2.0 : 0.0, gl_VertexID == 2 ? 2.0 : 0.0);
  gl_Position = vec4(vUv * 2.0 - 1.0, 1.0, 1.0);
}`;
const SKY_FRAG = `
uniform sampler2D uMap;
in vec2 vUv;
out vec4 outColor;
void main() { outColor = vec4(texture(uMap, vUv).rgb, 1.0); }`;
const EMPTY_FRAG = 'void main() {}';

/* ------------------------------ renderer ------------------------------ */

const SHADOW_SIZE = 2048;

class Renderer {
  constructor(canvas, pixelRatio) {
    this.canvas = canvas;
    this.pixelRatio = pixelRatio;
    this.exposure = 1;
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'low-power' });
    if (!gl) throw new Error('WebGL 2 is not available');
    this.gl = gl;
    this.lost = false;
    this.view = new Mat4();
    this.viewProj = new Mat4();
    this.lightView = new Mat4();
    this.lightProj = new Mat4();
    this.lightAll = new Mat4();
    this.normalM = new Float32Array(9);
    // The browser may take the GPU away (e.g. a tablet waking up). Then
    // everything on it is gone and is sent again when it comes back.
    this.onLost = (e) => { e.preventDefault(); this.lost = true; };
    this.onBack = () => { this.lost = false; this.setup(); if (this.last) this.render(...this.last); };
    canvas.addEventListener('webglcontextlost', this.onLost);
    canvas.addEventListener('webglcontextrestored', this.onBack);
    this.setup();
  }

  /** Empty caches, the shadow map, and one shader to be sure that it works. */
  setup() {
    const { gl } = this;
    this.programs = new Map();
    this.buffers = new Map();
    this.indexes = new Map();
    this.layouts = new Map();
    this.textures = new Map();
    this.frame = 0;
    this.shadowTex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.shadowTex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, SHADOW_SIZE, SHADOW_SIZE);
    [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE], [gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL],
    ].forEach(([k, v]) => gl.texParameteri(gl.TEXTURE_2D, k, v));
    this.shadowTarget = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowTarget);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.shadowTex, 0);
    gl.drawBuffers([gl.NONE]);
    gl.readBuffer(gl.NONE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    this.emptyLayout = gl.createVertexArray();
    this.program('LIT FOG');
  }

  /** Size in CSS pixels. */
  setSize(w, h) {
    const W = Math.max(1, Math.floor(w * this.pixelRatio));
    const H = Math.max(1, Math.floor(h * this.pixelRatio));
    if (this.canvas.width !== W) this.canvas.width = W;
    if (this.canvas.height !== H) this.canvas.height = H;
  }

  /** Shader for a set of features (words, see #ifdef above), made once. */
  program(features, vert = VERT, frag = FRAG) {
    const key = vert === VERT ? `${features}${frag === FRAG ? '' : ' DEPTH'}` : 'SKY';
    let p = this.programs.get(key);
    if (p) return p;
    const { gl } = this;
    const head = `#version 300 es\nprecision highp float;\n${features.split(' ').filter(Boolean).map((f) => `#define ${f}\n`).join('')}`;
    const id = gl.createProgram();
    const parts = [[gl.VERTEX_SHADER, vert], [gl.FRAGMENT_SHADER, frag]].map(([type, src]) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, head + src);
      gl.compileShader(s);
      gl.attachShader(id, s);
      return s;
    });
    gl.linkProgram(id);
    if (!gl.getProgramParameter(id, gl.LINK_STATUS) && !gl.isContextLost()) {
      throw new Error(`Shader (${key}): ${gl.getProgramInfoLog(id) || ''} ${parts.map((s) => gl.getShaderInfoLog(s) || '').join(' ')}`);
    }
    parts.forEach((s) => gl.deleteShader(s));
    p = { id, u: {}, frame: -1, material: null, order: this.programs.size };
    const n = gl.getProgramParameter(id, gl.ACTIVE_UNIFORMS) || 0;
    for (let i = 0; i < n; i += 1) {
      const { name } = gl.getActiveUniform(id, i);
      p.u[name] = gl.getUniformLocation(id, name);
    }
    gl.useProgram(id);
    if (p.u.uMap) gl.uniform1i(p.u.uMap, 0);
    if (p.u.uShadowMap) gl.uniform1i(p.u.uShadowMap, 1);
    this.current = p;
    this.programs.set(key, p);
    return p;
  }

  use(p) {
    if (this.current === p) return;
    this.gl.useProgram(p.id);
    this.current = p;
  }

  /** GPU copy of an Attr, sent again when its version has changed. */
  buffer(attr) {
    const { gl } = this;
    let b = this.buffers.get(attr);
    if (!b) {
      b = { id: gl.createBuffer(), version: attr.version };
      gl.bindBuffer(gl.ARRAY_BUFFER, b.id);
      gl.bufferData(gl.ARRAY_BUFFER, attr.array, gl.STATIC_DRAW);
      this.buffers.set(attr, b);
    } else if (b.version !== attr.version) {
      b.version = attr.version;
      gl.bindBuffer(gl.ARRAY_BUFFER, b.id);
      gl.bufferData(gl.ARRAY_BUFFER, attr.array, gl.DYNAMIC_DRAW);
    }
    return b.id;
  }

  /** Binds the data of an object and brings it up to date. */
  bindShape(o) {
    const { gl } = this;
    const g = o.geometry;
    const own = o.matrices ? o : g;
    let l = this.layouts.get(own);
    if (l) {
      l.attrs.forEach((a) => this.buffer(a));
      gl.bindVertexArray(l.id);
      return;
    }
    l = { id: gl.createVertexArray(), attrs: [] };
    this.layouts.set(own, l);
    gl.bindVertexArray(l.id);
    const link = (attr, loc, size, offset, stride, each) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer(attr));
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride, offset);
      gl.vertexAttribDivisor(loc, each);
      if (!l.attrs.includes(attr)) l.attrs.push(attr);
    };
    ['position', 'normal', 'color'].forEach((name, loc) => { if (g.attributes[name]) link(g.attributes[name], loc, 3, 0, 0, 0); });
    if (o.matrices) {
      for (let c = 0; c < 4; c += 1) link(o.matrices, 3 + c, 4, c * 16, 64, 1);
      if (o.colors) link(o.colors, 7, 3, 0, 0, 1);
    }
    if (g.index) {
      let ix = this.indexes.get(g);
      if (!ix) {
        ix = gl.createBuffer();
        this.indexes.set(g, ix);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ix);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(g.index), gl.STATIC_DRAW);
      } else gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ix);
    }
  }

  bindTexture(tex) {
    const { gl } = this;
    let t = this.textures.get(tex);
    gl.activeTexture(gl.TEXTURE0);
    if (!t) {
      t = { id: gl.createTexture(), version: 0 };
      this.textures.set(tex, t);
    }
    gl.bindTexture(gl.TEXTURE_2D, t.id);
    if (t.version === tex.version) return;
    t.version = tex.version;
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, tex.raw ? gl.RGBA8 : gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, tex.canvas);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, tex.raw ? gl.LINEAR : gl.LINEAR_MIPMAP_LINEAR);
    if (!tex.raw) gl.generateMipmap(gl.TEXTURE_2D);
  }

  /** Is the ball around the object inside the space of a view matrix? */
  inView(o, m) {
    if (!o.cull) return true;
    const b = o.bounds();
    const c = this.mid || (this.mid = new Vec3());
    c.copy(b.center).apply(o.world);
    const r = b.radius * o.world.maxScale();
    // The six sides of the visible space are sums of the matrix rows.
    for (let row = 0; row < 3; row += 1) {
      for (let s = -1; s <= 1; s += 2) {
        const x = m[3] + s * m[row];
        const y = m[7] + s * m[row + 4];
        const z = m[11] + s * m[row + 8];
        const w = m[15] + s * m[row + 12];
        if (x * c.x + y * c.y + z * c.z + w < -r * Math.sqrt(x * x + y * y + z * z)) return false;
      }
    }
    return true;
  }

  drawShape(o) {
    const { gl } = this;
    this.bindShape(o);
    const mode = o.isStrokes ? gl.LINES : o.isDots ? gl.POINTS : gl.TRIANGLES;
    const { index } = o.geometry;
    const n = index ? index.length : o.geometry.attributes.position.count;
    if (o.matrices) {
      if (index) gl.drawElementsInstanced(mode, n, gl.UNSIGNED_INT, 0, o.count);
      else gl.drawArraysInstanced(mode, 0, n, o.count);
    } else if (index) gl.drawElements(mode, n, gl.UNSIGNED_INT, 0);
    else gl.drawArrays(mode, 0, n);
  }

  /**
   * World matrices of all visible objects, and lists of what to draw.
   */
  collect(node, lists) {
    if (!node.visible) return;
    node.place();
    if (node.geometry && node.material.opacity > 0 && node.count !== 0) {
      if (node.castShadow) lists.shadow.push(node);
      if (this.inView(node, this.viewProj.m)) {
        const c = this.mid.copy(node.bounds().center).apply(node.world);
        const v = this.view.m;
        node.depth = -(v[2] * c.x + v[6] * c.y + v[10] * c.z + v[14]);
        (node.material.transparent ? lists.clear : lists.solid).push(node);
      }
    }
    for (let i = 0; i < node.children.length; i += 1) this.collect(node.children[i], lists);
  }

  /** View of the sun, for the shadow map. */
  aimSun(sun) {
    const { box: b } = sun;
    const z = sun.position.clone().sub(sun.target).normalize();
    const x = new Vec3().cross(new Vec3(0, 1, 0), z).normalize();
    const y = new Vec3().cross(z, x);
    // In whole steps of the shadow map, so that shadow edges do not flicker
    // while the view moves along.
    const sx = (b.right - b.left) / SHADOW_SIZE;
    const sy = (b.top - b.bottom) / SHADOW_SIZE;
    const m = this.lightView.m;
    [x, y, z].forEach((a, r) => { m[r] = a.x; m[r + 4] = a.y; m[r + 8] = a.z; m[r + 12] = -a.dot(sun.position); });
    m[12] = Math.round(m[12] / sx) * sx;
    m[13] = Math.round(m[13] / sy) * sy;
    m[15] = 1;
    const p = this.lightProj.m;
    p.fill(0);
    p[0] = 2 / (b.right - b.left);
    p[5] = 2 / (b.top - b.bottom);
    p[10] = -2 / (b.far - b.near);
    p[12] = -(b.right + b.left) / (b.right - b.left);
    p[13] = -(b.top + b.bottom) / (b.top - b.bottom);
    p[14] = -(b.far + b.near) / (b.far - b.near);
    p[15] = 1;
    this.lightAll.product(this.lightProj, this.lightView);
    this.sunDir = z;
  }

  /** Which sides of the triangles are drawn. */
  sides(o, back) {
    const { gl } = this;
    if (o.material.side === DOUBLE || o.isBillboard) { gl.disable(gl.CULL_FACE); return; }
    gl.enable(gl.CULL_FACE);
    gl.cullFace(back ? gl.FRONT : gl.BACK);
  }

  drawShadows(list) {
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowTarget);
    gl.viewport(0, 0, SHADOW_SIZE, SHADOW_SIZE);
    gl.depthMask(true);
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    ['', 'SWARM'].forEach((f) => {
      const p = this.program(f, VERT, EMPTY_FRAG);
      this.use(p);
      gl.uniformMatrix4fv(p.u.uView, false, this.lightView.m);
      gl.uniformMatrix4fv(p.u.uProj, false, this.lightProj.m);
      list.forEach((o) => {
        if (!!o.matrices !== !!f || !this.inView(o, this.lightAll.m)) return;
        gl.uniformMatrix4fv(p.u.uWorld, false, o.world.m);
        // The far sides throw the shadow: no stripes on lit surfaces.
        this.sides(o, true);
        this.drawShape(o);
      });
    });
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, this.shadowTex);
  }

  features(o) {
    const m = o.material;
    return [m.lit && 'LIT', m.facets && 'FACETS', m.side === DOUBLE && 'DOUBLE', m.fog && 'FOG', m.map && 'MAP',
      m.vertexColors && 'COLORS', o.matrices && 'SWARM', o.colors && 'SWARM_COLORS', o.isBillboard && 'BILLBOARD', o.isDots && 'DOTS']
      .filter(Boolean).join(' ');
  }

  /** What is the same for the whole picture. */
  setFrame(p, scene, camera) {
    if (p.frame === this.frame) return;
    p.frame = this.frame;
    p.material = null;
    const { gl } = this;
    const { u } = p;
    const { sun, hemi, fog } = scene;
    const color = (loc, c, k) => gl.uniform3f(loc, c.r * k, c.g * k, c.b * k);
    gl.uniformMatrix4fv(u.uView, false, this.view.m);
    gl.uniformMatrix4fv(u.uProj, false, this.proj.m);
    if (u.uExposure) gl.uniform1f(u.uExposure, this.exposure);
    if (u.uFogCol) {
      gl.uniform3f(u.uFogCol, toScreen(fog.color.r), toScreen(fog.color.g), toScreen(fog.color.b));
      gl.uniform2f(u.uFog, fog.near, fog.far);
    }
    if (u.uDotSize) p.dots = (this.canvas.height / 2);
    if (!u.uSunDir) return;
    gl.uniform3f(u.uEye, camera.world.m[12], camera.world.m[13], camera.world.m[14]);
    gl.uniform3f(u.uSunDir, this.sunDir.x, this.sunDir.y, this.sunDir.z);
    color(u.uSunCol, sun.color, sun.intensity);
    color(u.uSkyCol, hemi.color, hemi.intensity);
    color(u.uGroundCol, hemi.ground, hemi.intensity);
    gl.uniformMatrix4fv(u.uShadowM, false, this.lightAll.m);
    gl.uniform1f(u.uShadowBias, sun.bias);
    gl.uniform1f(u.uNormalBias, sun.normalBias);
    gl.uniform1f(u.uShadowStep, 0.9 / SHADOW_SIZE);
  }

  setMaterial(p, m) {
    if (p.material === m) return;
    p.material = m;
    const { gl } = this;
    const { u } = p;
    gl.uniform3f(u.uColor, m.color.r, m.color.g, m.color.b);
    gl.uniform1f(u.uOpacity, m.transparent ? m.opacity : 1);
    if (u.uDotSize) gl.uniform1f(u.uDotSize, m.size * p.dots);
    if (!m.lit) return;
    const k = m.emissiveIntensity;
    gl.uniform3f(u.uEmissive, m.emissive.r * k, m.emissive.g * k, m.emissive.b * k);
    gl.uniform1f(u.uRough, m.roughness);
    gl.uniform1f(u.uMetal, m.metalness);
  }

  draw(o, scene, camera) {
    const { gl } = this;
    const m = o.material;
    // Features never change for one object after its first picture.
    const p = this.program(o.features || (o.features = this.features(o)));
    this.use(p);
    this.setFrame(p, scene, camera);
    this.setMaterial(p, m);
    if (m.map) this.bindTexture(m.map);
    const { u } = p;
    gl.uniformMatrix4fv(u.uWorld, false, o.world.m);
    if (u.uNormalM) {
      const det = o.world.cofactors(this.normalM);
      if (det < 0) for (let i = 0; i < 9; i += 1) this.normalM[i] = -this.normalM[i];
      // Length does not matter (the shader sets it to one), but keep it sane.
      const k = 1 / (Math.cbrt(Math.abs(det)) ** 2 || 1);
      for (let i = 0; i < 9; i += 1) this.normalM[i] *= k;
      gl.uniformMatrix3fv(u.uNormalM, false, this.normalM);
    }
    if (u.uReceive) gl.uniform1f(u.uReceive, o.receiveShadow ? 1 : 0);
    if (o.isBillboard) {
      const w = o.world.m;
      gl.uniform4f(u.uTurn, Math.cos(m.rotation), Math.sin(m.rotation), Math.hypot(w[0], w[1], w[2]), Math.hypot(w[4], w[5], w[6]));
    }
    this.sides(o, false);
    if (m.transparent) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, m.additive ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA);
    } else gl.disable(gl.BLEND);
    if (m.depthTest) gl.enable(gl.DEPTH_TEST);
    else gl.disable(gl.DEPTH_TEST);
    gl.depthMask(m.depthWrite);
    this.drawShape(o);
  }

  /**
   * Draws one picture. scene is a Node with sun { position, target, color,
   * intensity, box, bias, normalBias }, hemi { color, ground, intensity },
   * fog { color, near, far } and sky (a raw CanvasTexture).
   */
  render(scene, camera) {
    this.last = [scene, camera];
    if (this.lost) return;
    const { gl } = this;
    this.frame += 1;
    this.view.inverseOf(camera.worldNow());
    this.proj = camera.projection();
    this.viewProj.product(this.proj, this.view);
    const lists = { shadow: [], solid: [], clear: [] };
    this.mid = this.mid || new Vec3();
    this.collect(scene, lists);
    this.aimSun(scene.sun);
    this.drawShadows(lists.shadow);

    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.depthMask(true);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    // Solid things from near to far: what is hidden costs little.
    lists.solid.sort((a, b) => a.depth - b.depth).forEach((o) => this.draw(o, scene, camera));
    // The sky wherever nothing solid is.
    const sky = this.program('', SKY_VERT, SKY_FRAG);
    this.use(sky);
    this.bindTexture(scene.sky);
    gl.bindVertexArray(this.emptyLayout);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    // Everything see-through from far to near.
    lists.clear.sort((a, b) => a.renderOrder - b.renderOrder || b.depth - a.depth).forEach((o) => this.draw(o, scene, camera));
    gl.bindVertexArray(null);
  }

  /** Gives the GPU back. */
  dispose() {
    this.canvas.removeEventListener('webglcontextlost', this.onLost);
    this.canvas.removeEventListener('webglcontextrestored', this.onBack);
    this.lost = true;
    const { gl } = this;
    this.buffers.forEach((b) => gl.deleteBuffer(b.id));
    this.indexes.forEach((b) => gl.deleteBuffer(b));
    this.layouts.forEach((l) => gl.deleteVertexArray(l.id));
    this.textures.forEach((t) => gl.deleteTexture(t.id));
    this.programs.forEach((p) => gl.deleteProgram(p.id));
    gl.deleteFramebuffer(this.shadowTarget);
    gl.deleteTexture(this.shadowTex);
    const ext = gl.getExtension('WEBGL_lose_context');
    if (ext) ext.loseContext();
  }
}

return {
  DOUBLE, Vec3, Quat, Mat4, Color, Geometry, Outline, Node, Mesh, Swarm, Billboard, Dots, Strokes, Camera, CanvasTexture,
  Renderer, lit, plain, box, ball, tube, cone, capsule, ring, disc, sheet, lathe, pyramid, pebble, flatShape, extrude, gridShape,
};
})();

/* ================================================================== *
 *  3D scenes of all activities. Kept in their own scope.
 * ================================================================== */
const LWG3D = (() => {
/* ------------------------------------------------------------------ *
 *  3D scenes for Weather Go by Lutarym.
 *  Rendering with the card's own engine L3D (above).
 *
 *  Poses are still worked out in a side view plane, in "figure units"
 *  (1 unit = 2 cm): x forward, y down, ground at y = 0. The 3D rigs turn
 *  these poses into real bodies with depth, light and shadow.
 * ------------------------------------------------------------------ */
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, f) => a + (b - a) * f;
const lerpPt = (a, b, f) => [lerp(a[0], b[0], f), lerp(a[1], b[1], f)];
const ease = (f) => {
  const x = clamp(f, 0, 1);
  return x * x * (3 - 2 * x);
};
const wrap = (v, a, b) => {
  const r = b - a;
  return ((((v - a) % r) + r) % r) + a;
};
const rnd = (a, b) => a + Math.random() * (b - a);
const RAD = Math.PI / 180;

/** Deterministic pseudo random number 0..1 for an integer seed. */
function hash1(n) {
  const v = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
}

/** Two bone inverse kinematics in the side plane. side picks the bend. */
function ik(a, b, l1, l2, side) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const d = clamp(Math.hypot(dx, dy), Math.abs(l1 - l2) + 0.01, l1 + l2 - 0.01);
  const base = Math.atan2(dy, dx);
  const c = clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
  const ang = base - side * Math.acos(c);
  return [a[0] + Math.cos(ang) * l1, a[1] + Math.sin(ang) * l1];
}

/** Rotates p around c; positive degrees turn clockwise on screen (y down). */
function rotAround(p, c, d) {
  const r = d * RAD;
  const dx = p[0] - c[0];
  const dy = p[1] - c[1];
  return [c[0] + dx * Math.cos(r) - dy * Math.sin(r), c[1] + dx * Math.sin(r) + dy * Math.cos(r)];
}

/** Slow, irregular motion in about -1..1, used for gusts and sway. */
function wobble(t, seed = 0) {
  return (Math.sin(t * 1.3 + seed) + 0.6 * Math.sin(t * 2.7 + seed * 1.9) + 0.35 * Math.sin(t * 4.9 + seed * 0.6)) / 1.95;
}

/** Fine, uneven shivering in about -1..1. */
function tremor(t, seed = 0) {
  return 0.55 * Math.sin(t * 47 + seed) + 0.3 * Math.sin(t * 61 + seed * 2.3) + 0.15 * Math.sin(t * 83 + seed * 0.4);
}

const polar = (p, len, ang) => [p[0] + Math.cos(ang) * len, p[1] + Math.sin(ang) * len];

/** Interpolates between key poses: keys = [[time, value], ...] sorted. */
function keyed(keys, time, mixFn) {
  if (time <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i += 1) {
    if (time <= keys[i][0]) {
      const f = ease((time - keys[i - 1][0]) / (keys[i][0] - keys[i - 1][0]));
      return mixFn(keys[i - 1][1], keys[i][1], f);
    }
  }
  return keys[keys.length - 1][1];
}

/** Leans the upper body around the hip. */
function leanPose(P, d) {
  ['shoulder', 'head', 'elbow', 'hand', 'elbow2', 'hand2'].forEach((k) => {
    if (P[k]) P[k] = rotAround(P[k], P.hip, d);
  });
  return P;
}

/** The reason that shapes the pose; rain first, it is the most visible. */
function moodReason(mood) {
  if (!mood) return null;
  return ['rain', 'cold', 'wind', 'hot'].find((k) => mood[k] >= 1) || null;
}

/** Fades a reaction in and out over about half a second. */
function moodBlend(fig, mood, dt, active) {
  const reason = active ? moodReason(mood) : null;
  if (reason) fig.moodLast = reason;
  fig.moodW = lerp(fig.moodW || 0, reason ? 1 : 0, Math.min(1, dt * 2.2));
  if (fig.moodW < 0.01 && !reason) fig.moodLast = null;
  return { reason: fig.moodLast || null, w: ease(clamp(fig.moodW, 0, 1)) };
}

/**
 * Pose for a reason, built from a copy of the normal pose.
 *   o.arm            [upper arm, forearm] lengths, elbows follow by IK
 *   o.keepNear/Far   that arm holds something (umbrella, handlebar)
 *   o.standing       the feet may step on the spot
 *   o.handsToMouth   blow into the hands instead of rubbing the arms
 */
function reactionPose(P0, reason, t, o) {
  const P = { ...P0 };
  const [ua, fa] = o.arm;
  const setNear = (hand, side) => {
    if (o.keepNear) return;
    P.hand = hand;
    P.elbow = ik(P.shoulder, hand, ua, fa, side);
  };
  const setFar = (hand, side) => {
    if (o.keepFar) return;
    P.hand2 = hand;
    P.elbow2 = ik(P.shoulder, hand, ua, fa, side);
  };
  P.lean = 0;
  P.headTilt = P0.headTilt || 0;
  if (reason === 'cold') {
    const tr = tremor(t) * 0.45;
    const tr2 = tremor(t, 2) * 0.4;
    P.lean = 4;
    P.shoulder = [P.shoulder[0] + tr, P.shoulder[1] - 1.2 + tr2];
    P.head = [P.head[0] - 0.4 + tr * 0.6, P.head[1] + 1.8 + tr2 * 0.6];
    P.headTilt = 9;
    const sh = P.shoulder;
    const hd = P.head;
    if (o.handsToMouth) {
      const rub = Math.sin(t * 13) * 0.9;
      setNear([hd[0] + 7.5 + rub, hd[1] + 5.5], -1);
      setFar([hd[0] + 6.2 - rub, hd[1] + 6.5], -1);
      P.handsMouth = true;
    } else {
      const rub = Math.sin(t * 5.6) * 2.6;
      setNear([sh[0] - 2.5 + tr, sh[1] + 6 + rub], 1);
      setFar([sh[0] + 3.5 + tr2, sh[1] + 7 - rub], 1);
    }
  } else if (reason === 'rain') {
    P.head = [P.head[0] + 1, P.head[1] + 2.2];
    P.headTilt = 14;
    const hd = P.head;
    P.lean = 6;
    setNear([hd[0] + 3, hd[1] - 7.5], -1);
    setFar([hd[0] - 4, hd[1] - 8], 1);
    P.handsHead = true;
  } else if (reason === 'wind') {
    const g = 0.5 + 0.5 * wobble(t * 1.1, 1);
    P.lean = 5 + 7 * g;
    P.headTilt = 11;
    const sh = P.shoulder;
    const hd = P.head;
    setNear([hd[0] + 8.5, hd[1] - 0.5 + wobble(t * 3, 4) * 0.8], -1);
    setFar([sh[0] - 10 - 4 * g, sh[1] + 21], 1);
    P.handEyes = true;
  } else if (reason === 'hot') {
    const breathe = Math.sin(t * 2.4) * 0.6;
    P.lean = 2;
    P.shoulder = [P.shoulder[0], P.shoulder[1] + 1 + breathe];
    P.head = [P.head[0], P.head[1] + 1.2 + breathe];
    P.headTilt = 6;
    const sh = P.shoulder;
    const hd = P.head;
    const tau = t % 5;
    const fan = tau > 2.2 ? Math.sin((tau - 2.2) * 12) * 3.2 : 0;
    const hand = keyed([
      [0, [hd[0] + 11, hd[1] + 7]],
      [0.7, [hd[0] + 8, hd[1] - 4]],
      [1.5, [hd[0] - 2.5, hd[1] - 5]],
      [2.2, [hd[0] + 11, hd[1] + 6]],
      [5, [hd[0] + 11, hd[1] + 7]],
    ], tau, lerpPt);
    setNear([hand[0], hand[1] + fan], -1);
    setFar([sh[0] + 1.5, sh[1] + 25], -1);
    P.handFace = true;
  }
  if (P.lean) leanPose(P, P.lean);
  return P;
}

/* ------------------------------------------------------------------ *
 *  Gait: walking and running from joint angle curves, as measured in
 *  human gait analysis. Phase 0 is heel strike of the near leg.
 *    hip   thigh angle from vertical, positive = forward
 *    knee  knee flexion, 0 = straight
 *    foot  sole angle, positive = toes down
 *  The hip height follows from the foot on the ground, so the body rises
 *  over the straight stance leg and dips when both feet touch. A planted
 *  foot never slides: the stride sets the step rate.
 * ------------------------------------------------------------------ */
const LEG = { thigh: 21.5, shin: 21.5, ankle: 3, heel: 3, toe: 8.5, torso: 24 };
const STAND_HIP = LEG.thigh + LEG.shin + LEG.ankle - 0.4;

/** Smooth periodic interpolation through [phase, value] keys. */
function curve(keys, p) {
  const q = ((p % 1) + 1) % 1;
  for (let i = 1; i < keys.length; i += 1) {
    if (q <= keys[i][0]) {
      const a = keys[i - 1];
      const b = keys[i];
      const f = (q - a[0]) / (b[0] - a[0] || 1);
      return a[1] + (b[1] - a[1]) * (0.5 - 0.5 * Math.cos(f * Math.PI));
    }
  }
  return keys[keys.length - 1][1];
}

const GAITS = {
  walk: {
    stance: 0.6,
    hip: [[0, 22], [0.5, -10], [0.62, -8], [0.88, 25], [1, 22]],
    knee: [[0, 3], [0.14, 16], [0.38, 3], [0.6, 38], [0.72, 62], [0.86, 28], [0.96, 2], [1, 3]],
    foot: [[0, -14], [0.08, 0], [0.42, 0], [0.6, 26], [0.7, 14], [0.86, -2], [0.96, -12], [1, -14]],
    bump: 0,
    lean: 3,
    hipMean: 7,
    arm: { swing: 17, elbow: 12, extra: 12 },
  },
  run: {
    stance: 0.36,
    hip: [[0, 30], [0.34, -14], [0.44, -16], [0.7, 30], [0.86, 40], [1, 30]],
    knee: [[0, 16], [0.12, 38], [0.32, 20], [0.45, 60], [0.62, 118], [0.78, 80], [0.92, 22], [1, 16]],
    foot: [[0, -6], [0.07, 0], [0.24, 4], [0.38, 34], [0.58, 42], [0.78, 10], [0.93, -8], [1, -6]],
    bump: 3.2,
    lean: 9,
    hipMean: 10,
    arm: { swing: 34, elbow: 88, extra: 14 },
  },
};

function rot(v, a) {
  const r = (a * Math.PI) / 180;
  return [v[0] * Math.cos(r) - v[1] * Math.sin(r), v[0] * Math.sin(r) + v[1] * Math.cos(r)];
}

/** One leg relative to the hip at (0, 0); amp scales the motion. */
function legFK(g, p, amp) {
  const th = curve(g.hip, p) * amp;
  const kn = curve(g.knee, p) * (0.25 + 0.75 * amp);
  const ft = curve(g.foot, p) * amp;
  const t1 = (th * Math.PI) / 180;
  const t2 = ((th - kn) * Math.PI) / 180;
  const knee = [Math.sin(t1) * LEG.thigh, Math.cos(t1) * LEG.thigh];
  const ankle = [knee[0] + Math.sin(t2) * LEG.shin, knee[1] + Math.cos(t2) * LEG.shin];
  const h = rot([-LEG.heel, LEG.ankle], ft);
  const tt = rot([LEG.toe, LEG.ankle], ft);
  const heel = [ankle[0] + h[0], ankle[1] + h[1]];
  const toe = [ankle[0] + tt[0], ankle[1] + tt[1]];
  return { knee, ankle, foot: ft, low: Math.max(heel[1], toe[1]), heelX: heel[0] };
}

/** How far the body travels in one full cycle, from the planted foot. */
function strideOf(g, amp) {
  const a = legFK(g, 0, amp);
  const b = legFK(g, g.stance, amp);
  return Math.max(4, (a.ankle[0] - b.ankle[0]) / g.stance);
}

/**
 * Pose for a phase. Returns hip height above the ground and both legs,
 * relative to the hip. In flight (running) the hip follows an arc between
 * take off and landing.
 */
function gaitFrame(g, p, amp) {
  const L = [legFK(g, p, amp), legFK(g, p + 0.5, amp)];
  const inStance = (q) => (((q % 1) + 1) % 1) < g.stance;
  const stanceLow = [];
  if (inStance(p)) stanceLow.push(L[0].low);
  if (inStance(p + 0.5)) stanceLow.push(L[1].low);
  let hipH;
  if (stanceLow.length) {
    hipH = Math.max(...stanceLow);
  } else {
    // Flight: from toe off of one leg to the landing of the other.
    const qq = (((p % 0.5) + 0.5) % 0.5);
    const f = clamp((qq - g.stance) / (0.5 - g.stance), 0, 1);
    hipH = lerp(legFK(g, g.stance, amp).low, legFK(g, 0, amp).low, f) + Math.sin(f * Math.PI) * g.bump * amp;
  }
  return { hipH, legs: L };
}

/**
 * Builds a full person pose (in figure units, ground at y = 0) from a gait
 * phase. w blends between standing (0) and the gait (1).
 */
function gaitPose(g, p, amp, w, extraLean = 0) {
  const fr = gaitFrame(g, p, amp);
  const hipH = lerp(STAND_HIP, fr.hipH, w);
  const hip = [0, -hipH];
  const P = { hip };
  const leg = (i, standX) => {
    const l = fr.legs[i];
    const sk = [standX * 0.4, LEG.thigh - 0.2];
    const sa = [standX, LEG.thigh + LEG.shin - 0.4];
    const knee = lerpPt(sk, l.knee, w);
    const ankle = lerpPt(sa, l.ankle, w);
    return { knee: [knee[0], knee[1] - hipH], ankle: [ankle[0], ankle[1] - hipH], foot: l.foot * w };
  };
  const a = leg(0, 1.5);
  const b = leg(1, -1.5);
  P.knee = a.knee; P.ankle = a.ankle; P.footAng = a.foot;
  P.knee2 = b.knee; P.ankle2 = b.ankle; P.footAng2 = b.foot;
  P.foot = [a.ankle[0], a.ankle[1] + LEG.ankle];
  P.foot2 = [b.ankle[0], b.ankle[1] + LEG.ankle];

  const lean = (g.lean * w + extraLean) * (Math.PI / 180);
  P.shoulder = [hip[0] + Math.sin(lean) * LEG.torso, hip[1] - Math.cos(lean) * LEG.torso];
  P.head = [P.shoulder[0] + Math.sin(lean) * 10 + 1.2, P.shoulder[1] - Math.cos(lean) * 10.5];
  P.headTilt = 0;

  // Arms swing against the legs; elbows bend more on the forward swing.
  const arm = (q) => {
    const fwd = (curve(g.hip, q + 0.5) - g.hipMean) / 30;
    const ang = g.arm.swing * fwd * amp * w;
    const flex = lerp(8, g.arm.elbow, w) + Math.max(0, ang) * (g.arm.extra / 20);
    const e = [P.shoulder[0] + Math.sin((ang * Math.PI) / 180) * 14, P.shoulder[1] + Math.cos((ang * Math.PI) / 180) * 14];
    const fa = ((ang + flex) * Math.PI) / 180;
    return [e, [e[0] + Math.sin(fa) * 13, e[1] + Math.cos(fa) * 13]];
  };
  [P.elbow, P.hand] = arm(p);
  [P.elbow2, P.hand2] = arm(p + 0.5);
  return P;
}

/** Knee for a person whose foot stands at a given point (ground contact). */
function legTo(hip, foot) {
  return ik(hip, [foot[0], foot[1] - LEG.ankle], LEG.thigh, LEG.shin, 1);
}

/** Copy of a pose, so changes do not leak between frames. */
function clonePose(P) {
  const o = {};
  Object.keys(P).forEach((k) => { o[k] = Array.isArray(P[k]) ? P[k].slice() : P[k]; });
  return o;
}

/** A limb end between two places: swings around its joint, always past the front. */
function swingMix(ja, a, jb, b, j, f) {
  const u = [a[0] - ja[0], a[1] - ja[1]];
  const w = [b[0] - jb[0], b[1] - jb[1]];
  const line = lerpPt(a, b, f);
  const k = ease((Math.hypot(b[0] - a[0], b[1] - a[1]) - 6) / 14);
  if (k <= 0) return line;
  const r = lerp(Math.hypot(u[0], u[1]), Math.hypot(w[0], w[1]), f);
  // An arm goes back only past the hip, never over the top.
  const turn = (q) => { const g = Math.atan2(q[1], q[0]); return g < -2.4 ? g + Math.PI * 2 : g; };
  const g = lerp(turn(u), turn(w), f);
  return lerpPt(line, [j[0] + Math.cos(g) * r, j[1] + Math.sin(g) * r], k);
}

/** Blends two poses. Trunk, head and arms turn in their joints, so no bone shrinks on the way. */
function mixPose(A, B, f) {
  const o = {};
  mixPoints(o, A, B, f);
  if (!(A.hip && B.hip && A.shoulder && B.shoulder)) return o;
  const about = (key, joint) => {
    if (A[key] && B[key]) o[key] = swingMix(A[joint], A[key], B[joint], B[key], o[joint], f);
  };
  about('shoulder', 'hip');
  about('head', 'shoulder');
  about('hand', 'shoulder');
  about('hand2', 'shoulder');
  if (o.hand) o.elbow = ik(o.shoulder, o.hand, 14, 13, -1);
  if (o.hand2) o.elbow2 = ik(o.shoulder, o.hand2, 14, 13, -1);
  if (o.ankle) o.knee = ik(o.hip, o.ankle, LEG.thigh, LEG.shin, 1);
  if (o.ankle2) o.knee2 = ik(o.hip, o.ankle2, LEG.thigh, LEG.shin, 1);
  return o;
}

function mixPoints(o, A, B, f) {
  Object.keys(B).forEach((key) => {
    const a = A[key];
    const b = B[key];
    if (Array.isArray(b) && Array.isArray(a)) o[key] = lerpPt(a, b, f);
    else if (typeof b === 'number' && typeof a === 'number') o[key] = lerp(a, b, f);
    else o[key] = b;
  });
}

/**
 * Bend of an arm or a leg in space. Both bones keep their length; pole says
 * where elbow or knee points to. Returns the middle joint.
 */
function limbJoint(a, b, l1, l2, pole) {
  const u = V3().subVectors(b, a);
  const d = Math.max(1e-4, u.length());
  u.multiplyScalar(1 / d);
  const p = pole.clone().addScaledVector(u, -pole.dot(u));
  const pl = p.length();
  if (pl > 1e-5) p.multiplyScalar(1 / pl);
  const c = clamp((l1 * l1 + d * d - l2 * l2) / (2 * d), -l1, l1);
  return a.clone().addScaledVector(u, c).addScaledVector(p, Math.sqrt(Math.max(0, l1 * l1 - c * c)));
}

/** Piecewise keys [time, value, ease into this key]. */
function keyAt(keys, x) {
  if (x <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i += 1) {
    if (x <= keys[i][0]) {
      const a = keys[i - 1];
      const b = keys[i];
      let f = (x - a[0]) / (b[0] - a[0] || 1);
      if (b[2]) f = ease(f);
      return a[1] + (b[1] - a[1]) * f;
    }
  }
  return keys[keys.length - 1][1];
}

/* ------------------------------------------------------------------ *
 *  Small helpers for the engine
 * ------------------------------------------------------------------ */
const V3 = (x = 0, y = 0, z = 0) => new L3D.Vec3(x, y, z);
const UP = V3(0, 1, 0);
const _tmpV = V3();
const _tmpQ = new L3D.Quat();

const MAT_CACHE = new Map();
/** Soft matte material, shared per colour and options. */
function mat(color, o = {}) {
  const key = `${color}|${o.rough ?? 0.78}|${o.metal ?? 0}|${o.emissive || ''}|${o.opacity ?? 1}|${o.side || 0}|${o.flat ? 1 : 0}`;
  if (!o.unique && MAT_CACHE.has(key)) return MAT_CACHE.get(key);
  const m = L3D.lit({
    color,
    roughness: o.rough ?? 0.78,
    metalness: o.metal ?? 0,
    facets: !!o.flat,
  });
  if (o.emissive) { m.emissive.set(o.emissive); m.emissiveIntensity = o.emissiveIntensity ?? 1; }
  if (o.opacity !== undefined && o.opacity < 1) { m.transparent = true; m.opacity = o.opacity; m.depthWrite = false; }
  if (o.side) m.side = o.side;
  if (!o.unique) MAT_CACHE.set(key, m);
  return m;
}

const GEO_CACHE = new Map();
function geo(key, make) {
  if (!GEO_CACHE.has(key)) GEO_CACHE.set(key, make());
  return GEO_CACHE.get(key);
}
const sphereGeo = () => geo('sphere', () => L3D.ball(1, 24, 16));
const lowSphereGeo = () => geo('sphere-low', () => L3D.ball(1, 14, 10));

/** A mesh that casts and receives shadows. */
function mesh(g, m, shadow = true) {
  const o = new L3D.Mesh(g, m);
  o.castShadow = shadow;
  o.receiveShadow = shadow;
  return o;
}

/** Ellipsoid from the shared unit sphere. */
function blob(color, sx, sy, sz, o = {}) {
  const m = mesh(o.low ? lowSphereGeo() : sphereGeo(), o.material || mat(color, o), o.shadow !== false);
  m.scale.set(sx, sy, sz);
  return m;
}

/** Places a capsule (built along +y, length len) between two points. */
function boneTo(o, a, b, len) {
  _tmpV.subVectors(b, a);
  const d = _tmpV.length();
  if (d < 1e-6) return;
  o.position.copy(a).addScaledVector(_tmpV, 0.5);
  _tmpV.multiplyScalar(1 / d);
  o.quaternion.setFromUnitVectors(UP, _tmpV);
  o.scale.set(1, d / len, 1);
}

/** One geometry from several (non indexed, positions and normals). */
function mergeGeos(list) {
  const pos = [];
  const nor = [];
  list.forEach((g0) => {
    const g = g0.index ? g0.unshared() : g0;
    if (!g.attributes.normal) g.smoothNormals();
    pos.push(...g.attributes.position.array);
    nor.push(...g.attributes.normal.array);
  });
  const out = new L3D.Geometry();
  out.put('position', pos);
  out.put('normal', nor);
  return out;
}

/** Cylinder from a to b (radius r, at b r1) as a geometry. */
function tubeGeo(a, b, r, seg = 8, r1 = r) {
  const d = new L3D.Vec3().subVectors(b, a);
  const len = d.length();
  const g = L3D.tube(r1, r, len, seg);
  const q = new L3D.Quat().setFromUnitVectors(UP, d.clone().normalize());
  g.applyQuaternion(q);
  const m = new L3D.Vec3().addVectors(a, b).multiplyScalar(0.5);
  g.translate(m.x, m.y, m.z);
  return g;
}
/** Canvas based texture (for sprites and the sky). */
function canvasTex(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  return new L3D.CanvasTexture(c);
}

/** Soft round dot, used for snow, puffs and glows. */
function dotTex() {
  return geo('dot-tex', () => canvasTex(64, 64, (g, w, h) => {
    const r = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    r.addColorStop(0, 'rgba(255,255,255,1)');
    r.addColorStop(0.45, 'rgba(255,255,255,0.85)');
    r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r;
    g.fillRect(0, 0, w, h);
  }));
}

/** Text sprite, e.g. the Z of a nap. */
function textSprite(text, color = '#E8EDF4', px = 64) {
  const tex = canvasTex(px, px, (g, w, h) => {
    g.font = `800 ${Math.round(px * 0.8)}px Roboto, Arial, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineWidth = px * 0.08;
    g.strokeStyle = 'rgba(11,16,23,0.8)';
    g.strokeText(text, w / 2, h / 2);
    g.fillStyle = color;
    g.fillText(text, w / 2, h / 2);
  });
  const s = new L3D.Billboard(L3D.plain({ map: tex, transparent: true, depthWrite: false }));
  return s;
}

/* ------------------------------------------------------------------ *
 *  Person3D: a soft, stylised person built from rounded body parts.
 *  Faces +x, up is +y, the near side (towards the camera) is +z.
 *  apply(P) takes a side view pose (figure units, y down) and sets every
 *  part; the near limbs sit at +z, the far limbs at -z.
 * ------------------------------------------------------------------ */
const SKIN3 = '#E8BE98';
const HIP_W = 4.4;     // half distance between the hip joints
const SHO_W = 9.4;     // half distance between the shoulder joints

/** Torso as a lathe: radius along the height, from the hip (0) upwards. */
function torsoGeo(kind) {
  return geo(`torso-${kind}`, () => {
    const pts = kind === 'woman'
      ? [[0, -4], [6.8, -3.4], [8.2, -1], [8.3, 2], [7.2, 6.5], [6.6, 9], [7.8, 14], [8.3, 17.5], [8.1, 21], [7.1, 24.2], [4.8, 26.2], [0, 27]]
      : [[0, -4], [7.4, -3.2], [8.8, -0.5], [8.9, 3], [8.5, 7.5], [8.9, 12], [9.6, 17], [9.6, 21], [8.6, 24.4], [5.6, 26.6], [0, 27.4]];
    return L3D.lathe(pts, 28);
  });
}

/** Skirt: an open bell that hangs from the waist (local -y). */
function skirtGeo() {
  return geo('skirt', () => {
    const pts = [[7.6, 0.5], [8.2, -1], [9.6, -5], [11.4, -10], [12.6, -13.4], [12.4, -14]];
    return L3D.lathe(pts, 28);
  });
}

/** Shoe: rounded toe cap, flat sole. Ankle at the origin, toes towards +x. */
function shoeGeo() {
  return geo('shoe', () => {
    const g = L3D.capsule(2.7, 7.4, 6, 14);
    g.rotateZ(Math.PI / 2);
    g.scale(1, 0.78, 1.02);
    g.translate(2.6, -1.25, 0);
    // Flatten the sole a little.
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i += 1) if (p.getY(i) < -2.9) p.setY(i, -2.9 + (p.getY(i) + 2.9) * 0.25);
    g.smoothNormals();
    return g;
  });
}

/** Head: one soft egg shape with a narrower jaw and a small chin. */
function headGeo() {
  return geo('head', () => {
    const g = L3D.ball(1, 36, 26);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i += 1) {
      let x = p.getX(i);
      const y = p.getY(i);
      let z = p.getZ(i);
      if (y < 0) {
        z *= 1 - 0.16 * -y;
        x += 0.07 * -y * Math.max(0, x);
      } else {
        x -= 0.05 * y * y;
      }
      p.setXYZ(i, x * 0.98, y * 1.06, z * 0.93);
    }
    g.smoothNormals();
    return g;
  });
}

function capGeo(r, len) {
  return geo(`cap-${r}-${len}`, () => L3D.capsule(r, len, 6, 14));
}

/** Arc used for the mouth: a bent tube in the y-z plane (facing +x). */
function arcGeo(radius, tube, arc, key) {
  return geo(`arc-${key}`, () => {
    const g = L3D.ring(radius, tube, 6, 16, arc);
    g.rotateZ(-Math.PI / 2 - arc / 2); // centre of the arc points down: a smile
    g.rotateY(Math.PI / 2);            // face +x
    return g;
  });
}

/** Time step of the running picture; snap: a still, without transitions. */
const BODY = { dt: 0.016, snap: false };

class Person3D {
  /**
   * o = { kind: 'man'|'woman', skin, shirt, sleeves: 'long'|'short', pants,
   *       legs ('pants'|'skin'), shoes, hair, skirt, scale }
   */
  constructor(o) {
    this.o = o;
    this.kind = o.kind;
    this.root = new L3D.Node();          // placed in the world by the scene
    this.body = new L3D.Node();          // scaled body, poses in figure units
    this.body.scale.setScalar(o.scale || 1);
    this.root.add(this.body);
    const skin = mat(o.skin || SKIN3, { rough: 0.62 });
    // Clothes get their own materials, so they can darken when wet.
    this.mShirt = mat(o.shirt, { unique: true, rough: 0.85 });
    this.mPants = mat(o.pants, { rough: 0.85 });
    this.mShoes = mat(o.shoes, { rough: 0.5 });
    this.mSkin = skin;
    this.shirtColor = new L3D.Color(o.shirt);
    this.wetColor = new L3D.Color(o.shirt).multiplyScalar(0.55);

    const B = this.body;
    const add = (m) => { B.add(m); return m; };

    // Torso and neck.
    this.torso = new L3D.Node();
    this.torsoMesh = mesh(torsoGeo(o.kind), this.mShirt);
    this.torsoMesh.scale.set(o.kind === 'woman' ? 0.66 : 0.64, 1, 1);
    this.torso.add(this.torsoMesh);
    add(this.torso);
    this.neck = add(mesh(capGeo(2.7, 5), skin));

    // Legs: thigh, shin, shoe for near (n) and far (f).
    const legM = o.legs === 'skin' ? skin : this.mPants;
    const thighM = o.skirt ? skin : this.mPants;
    this.leg = {};
    ['n', 'f'].forEach((s) => {
      this.leg[s] = {
        thigh: add(mesh(capGeo(o.kind === 'woman' ? 3.5 : 4.0, LEG.thigh), thighM)),
        shin: add(mesh(capGeo(o.kind === 'woman' ? 2.6 : 3.1, LEG.shin), legM)),
        shoe: add(mesh(shoeGeo(), this.mShoes)),
      };
    });

    // Arms: upper arm, forearm, hand. Short sleeves show skin below.
    const longSleeves = o.sleeves !== 'short';
    this.arm = {};
    ['n', 'f'].forEach((s) => {
      const a = {
        upper: add(mesh(capGeo(o.kind === 'woman' ? 2.2 : 2.65, 14), longSleeves ? this.mShirt : skin)),
        fore: add(mesh(capGeo(o.kind === 'woman' ? 1.9 : 2.3, 13), longSleeves ? this.mShirt : skin)),
        hand: add(blob(SKIN3, 2.2, 2.7, 1.7, { material: skin })),
      };
      if (!longSleeves) a.sleeve = add(mesh(capGeo(2.9, 4.2), this.mShirt));
      this.arm[s] = a;
    });

    // Skirt over the thighs.
    if (o.skirt) {
      this.skirt = new L3D.Node();
      const sk = mesh(skirtGeo(), mat(o.skirt, { side: L3D.DOUBLE, rough: 0.9 }));
      this.skirt.add(sk);
      add(this.skirt);
    }

    this._buildHead(o, skin);
  }

  _buildHead(o, skin) {
    const H = new L3D.Node();
    H.rotation.order = 'YZX';
    this.head = H;
    this.body.add(H);
    const R = 8.6;
    this.headR = R;
    const skull = mesh(headGeo(), skin);
    skull.scale.setScalar(R);
    H.add(skull);
    // Ears.
    [1, -1].forEach((sd) => {
      const ear = blob(SKIN3, 1.4, 2.3, 1.0, { material: skin });
      ear.position.set(-0.6, 0.2, sd * R * 0.9);
      H.add(ear);
    });
    // Nose.
    this.nose = blob(SKIN3, 1.5, 1.7, 1.4, { material: skin });
    this.nose.position.set(R * 0.97, -0.6, 0);
    H.add(this.nose);
    // Eyes with a small highlight; brows above.
    const eyeM = mat('#1A1F27', { rough: 0.3 });
    const hiM = mat('#FFFFFF', { rough: 0.2, emissive: '#FFFFFF', emissiveIntensity: 0.6 });
    this.eyes = [];
    this.brows = [];
    [1, -1].forEach((sd) => {
      const e = new L3D.Node();
      const ball = blob('#1A1F27', 1.05, 1.3, 0.9, { material: eyeM, shadow: false });
      const hl = blob('#FFFFFF', 0.32, 0.32, 0.32, { material: hiM, shadow: false });
      hl.position.set(0.55, 0.45, sd * 0.25);
      e.add(ball);
      e.add(hl);
      e.position.set(R * 0.83, 1.7, sd * 3.0);
      H.add(e);
      this.eyes.push(e);
      const b = mesh(capGeo(0.42, 2.2), mat(o.brow || o.hair || '#4A3426'), false);
      b.rotation.x = Math.PI / 2;
      const bg = new L3D.Node();
      bg.add(b);
      bg.position.set(R * 0.86, 4.1, sd * 3.1);
      H.add(bg);
      this.brows.push({ g: bg, sd });
    });
    // Mouths: one shape per expression, only one is visible.
    const lipM = mat('#9C4A3C', { rough: 0.5 });
    const inM = mat('#5A1F1F', { rough: 0.7 });
    this.mouths = {};
    const mouthAt = (m) => { m.position.set(R * 0.9, -3.1, 0); H.add(m); return m; };
    this.mouths.calm = mouthAt(mesh(arcGeo(1.5, 0.3, Math.PI * 0.55, 'calm'), lipM, false));
    this.mouths.smile = mouthAt(mesh(arcGeo(2.0, 0.34, Math.PI * 0.85, 'smile'), lipM, false));
    const frown = mesh(arcGeo(1.7, 0.32, Math.PI * 0.7, 'frown'), lipM, false);
    frown.rotation.x = Math.PI;
    frown.position.y = -0.8;
    this.mouths.frown = mouthAt(frown);
    frown.position.y = -3.9;
    const laugh = new L3D.Node();
    const lg = geo('laugh', () => {
      const g = L3D.ball(1, 16, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2);
      return g;
    });
    const lm = mesh(lg, inM, false);
    lm.scale.set(1.2, 2.2, 2.6);
    laugh.add(lm);
    const teeth = blob('#FFFFFF', 0.5, 0.45, 1.8, { shadow: false });
    teeth.position.set(0.6, -0.25, 0);
    laugh.add(teeth);
    this.mouths.laugh = mouthAt(laugh);
    laugh.position.set(R * 0.86, -2.6, 0);
    const open = blob('#5A1F1F', 0.9, 1.35, 1.1, { material: inM, shadow: false });
    this.mouths.open = mouthAt(open);
    open.position.set(R * 0.93, -3.3, 0);
    this.setMouth('smile');

    // Cheeks (blush when cold or hot).
    this.blushM = mat('#FF6F7A', { unique: true, opacity: 0.0001 });
    this.blush = [];
    [1, -1].forEach((sd) => {
      const c = blob('#FF6F7A', 0.6, 1.5, 2.0, { material: this.blushM, shadow: false });
      c.position.set(R * 0.74, -1.6, sd * 4.9);
      H.add(c);
      this.blush.push(c);
    });

    // Hair.
    const hairM = mat(o.hair, { rough: 0.9 });
    if (o.kind === 'man' && o.hairStyle === 'short') {
      // Short hair: a cap over the top, down to the neck at the back.
      const top = mesh(L3D.ball(R * 1.045, 28, 10, 0, Math.PI * 2, 0, 0.98), hairM);
      top.scale.set(1, 1.03, 0.95);
      H.add(top);
      const back = mesh(L3D.ball(R * 1.04, 28, 10, -1.75, 3.5, 0.9, 0.85), hairM);
      back.scale.set(1, 1.03, 0.95);
      H.add(back);
      this.toupee = new L3D.Node();
      H.add(this.toupee);
      this.redNose = blob('#FF2A1F', 1.9, 1.9, 1.9, { material: mat('#FF2A1F', { unique: true, emissive: '#FF2A1F', emissiveIntensity: 0.6, rough: 0.35 }) });
      this.redNose.position.copy(this.nose.position);
      this.redNose.visible = false;
      H.add(this.redNose);
    } else if (o.kind === 'man') {
      // A ring of hair at the sides and back, the top is bald ...
      const ring = mesh(L3D.ball(R * 1.04, 28, 12, -1.5, 3.0, 0.92, 0.78), hairM);
      ring.scale.set(1, 1.04, 0.95);
      H.add(ring);
      // ... under a toupee that the wind can take.
      this.toupee = new L3D.Node();
      const tp = blob(o.toupee || '#4A3426', 6.6, 2.2, 6.2, { material: mat(o.toupee || '#4A3426', { rough: 0.95 }) });
      tp.position.set(0.6, 0, 0);
      const fringe = blob(o.toupee || '#4A3426', 2.4, 1.6, 5.2, { material: mat(o.toupee || '#4A3426', { rough: 0.95 }) });
      fringe.position.set(5.6, -0.6, 0);
      this.toupee.add(tp);
      this.toupee.add(fringe);
      this.toupee.position.set(0, R * 0.9, 0);
      this.toupee.rotation.z = -0.12;
      H.add(this.toupee);
      // Red nose for the cold, with a glow.
      this.redNose = blob('#FF2A1F', 1.9, 1.9, 1.9, { material: mat('#FF2A1F', { unique: true, emissive: '#FF2A1F', emissiveIntensity: 0.6, rough: 0.35 }) });
      this.redNose.position.copy(this.nose.position);
      this.redNose.visible = false;
      H.add(this.redNose);
    } else {
      // Hair cap over top and back, side bangs, and a ponytail.
      const cap = mesh(L3D.ball(R * 1.07, 30, 16, -2.25, 4.5, 0, 1.9), hairM);
      cap.scale.set(1, 1.04, 0.96);
      H.add(cap);
      const bang = mesh(L3D.ball(R * 1.08, 20, 8, 2.35, 1.6, 0.25, 0.62), hairM);
      bang.scale.set(1, 1.02, 0.96);
      H.add(bang);
      this.pony = new L3D.Node();
      this.pony.position.set(-R * 0.82, 2.2, 0);
      const tie = blob('#22E07A', 1.3, 1.3, 1.3, { shadow: false });
      this.pony.add(tie);
      const p1 = blob(o.hair, 2.6, 4.6, 2.6, { material: hairM });
      p1.position.set(-1.6, -3.6, 0);
      const p2 = blob(o.hair, 2.0, 3.6, 2.0, { material: hairM });
      p2.position.set(-2.4, -8.6, 0);
      this.pony.add(p1);
      this.pony.add(p2);
      H.add(this.pony);
    }
  }

  setMouth(kind) {
    if (this._mouth === kind) return;
    this._mouth = kind;
    Object.entries(this.mouths).forEach(([k, m]) => { m.visible = k === kind; });
  }

  /** Brows: 0 neutral, >0 raised/surprised, <0 angry. sad: inner ends up. */
  setBrows(lift = 0, angle = 0) {
    this.brows.forEach(({ g, sd }) => {
      g.position.y = 4.1 + lift;
      g.rotation.x = sd * angle;
    });
  }

  setEyes(open = 1) {
    this.eyes.forEach((e) => { e.scale.y = clamp(open, 0.08, 1.2); });
  }

  setBlush(v) {
    this.blushM.opacity = clamp(v, 0, 1) * 0.55;
    this.blush.forEach((b) => { b.visible = v > 0.02; });
  }

  setWet(v) {
    this.mShirt.color.copy(this.shirtColor).lerp(this.wetColor, clamp(v, 0, 1));
  }

  /**
   * Nobody jumps from one posture into the next: where a new pose does not
   * go on from the last picture, the difference is worked off softly.
   */
  _soften(P, x) {
    const now = {
      hip: [...P.hip], shoulder: [...P.shoulder], head: [...P.head],
      hand: [...P.hand, x.handZ ?? SHO_W + 0.6], hand2: [...P.hand2, x.hand2Z ?? -SHO_W - 0.6],
      ankle: [...P.ankle, x.footZ ?? HIP_W], ankle2: [...P.ankle2, x.foot2Z ?? -HIP_W],
      turn: [P.headTilt || 0, x.headYaw || 0, x.headLean || 0, x.chestYaw || 0],
      feet: [P.footAng || 0, P.footAng2 || 0, x.footYaw || 0, x.foot2Yaw || 0],
    };
    const dt = Math.max(1e-3, BODY.dt);
    const M = BODY.snap ? null : this._last;
    const next = {};
    Object.keys(now).forEach((k) => {
      const raw = now[k];
      let off = raw.map(() => 0);
      let v = raw.map(() => 0);
      const m = M && M[k];
      let out = raw;
      if (m) {
        const q = dt / m.dt;
        // Where the last movement would lead, against where the pose is.
        const jump = Math.hypot(...raw.map((r, i) => r - m.raw[i] - (m.raw[i] - m.raw0[i]) * q));
        off = m.off;
        v = m.v;
        // A quick stride is no jump: the faster it already goes, the more is allowed.
        const was = Math.hypot(...raw.map((r, i) => m.raw[i] - m.raw0[i])) * q;
        const is = Math.hypot(...raw.map((r, i) => r - m.raw[i]));
        if (jump > (k === 'turn' || k === 'feet' ? 9 : 3.2) + was + is * 0.5) {
          off = raw.map((r, i) => m.out[i] - r);
          v = raw.map(() => 0);
        }
        // Critically damped way back to the pose, about a third of a second.
        const w = 13;
        const e = Math.exp(-w * dt);
        const o2 = off.map((o, i) => (o + (v[i] + w * o) * dt) * e);
        v = off.map((o, i) => (v[i] - w * (v[i] + w * o) * dt) * e);
        off = o2;
        out = raw.map((r, i) => r + off[i]);
        if (k === 'hand' || k === 'hand2') {
          // No hand is faster than this, seen from its shoulder.
          const s = next.shoulder.out.map((q2, i) => q2 - M.shoulder.out[i]);
          const go = out.map((o, i) => o - m.out[i] - (s[i] || 0));
          const len = Math.hypot(...go);
          const most = 270 * dt;
          if (len > most) {
            out = go.map((g, i) => m.out[i] + (s[i] || 0) + g * (most / len));
            off = out.map((o, i) => o - raw[i]);
          }
        }
      }
      next[k] = { raw, raw0: m ? m.raw : raw, dt, off, v, out };
      now[k] = out;
    });
    this._last = next;
    ['hip', 'shoulder', 'head'].forEach((k) => { P[k] = now[k]; });
    [['hand', 'handZ'], ['hand2', 'hand2Z'], ['ankle', 'footZ'], ['ankle2', 'foot2Z']].forEach(([k, z]) => {
      P[k] = now[k].slice(0, 2);
      x[z] = now[k][2];
    });
    [P.headTilt, x.headYaw, x.headLean, x.chestYaw] = now.turn;
    [P.footAng, P.footAng2, x.footYaw, x.foot2Yaw] = now.feet;
  }

  /** Hips sink when a leg would be too short, the trunk bends towards a hand that is too far away. */
  _reach(P, x) {
    const move = (keys, dx, dy) => keys.forEach((k) => { P[k] = [P[k][0] + dx, P[k][1] + dy]; });
    const leg = LEG.thigh + LEG.shin - 0.15;
    for (let i = 0; i < 2; i += 1) {
      [['ankle', 'footZ', 1], ['ankle2', 'foot2Z', -1]].forEach(([k, z, sd]) => {
        const r = [P[k][0] - P.hip[0], P[k][1] - P.hip[1], x[z] - sd * HIP_W];
        const d = Math.hypot(...r);
        const m = Math.min(6, d - leg);
        if (m > 0) move(['hip', 'shoulder', 'head'], (r[0] / d) * m, (r[1] / d) * m);
      });
    }
    const most = 28.6;
    const need = (g) => {
      const s = rotAround(P.shoulder, P.hip, g);
      let n = 0;
      [['hand', 'handZ', 1], ['hand2', 'hand2Z', -1]].forEach(([k, z, sd]) => {
        const low = clamp((P[k][1] - P.shoulder[1]) / 6, 0, 1);
        n = Math.max(n, (Math.hypot(P[k][0] - s[0], P[k][1] - s[1] - 1.2, x[z] - sd * SHO_W) - most) * low);
      });
      return n;
    };
    const n0 = need(0);
    const sd = need(1) <= need(-1) ? 1 : -1;
    let a = 0;
    let best = n0;
    for (let g = 2; n0 > 0.01 && g <= (sd > 0 ? 46 : 12); g += 2) {
      const n = need(g * sd);
      if (n >= best) break;
      best = n;
      a = g;
      if (n <= 0) break;
    }
    if (a && best <= 0) {
      let lo = a - 2;
      for (let i = 0; i < 6; i += 1) { const m = (lo + a) / 2; if (need(m * sd) > 0) lo = m; else a = m; }
    }
    this._bow = BODY.snap || this._bow === undefined ? a * sd : lerp(this._bow, a * sd, Math.min(1, BODY.dt * 9));
    if (Math.abs(this._bow) < 0.05) return;
    P.shoulder = rotAround(P.shoulder, P.hip, this._bow);
    P.head = rotAround(P.head, P.hip, this._bow);
  }

  /**
   * Sets the body from a side view pose. Extra options:
   *   headYaw     degrees, turns the head (looking back etc.)
   *   handZ/hand2Z   lateral position of near/far hand (default: at the side)
   *   footZ/foot2Z   lateral position of the feet
   */
  apply(P, x = {}) {
    this._soften(P, x);
    this._reach(P, x);
    const v = (p, z) => V3(p[0], -p[1], z);
    const hip = v(P.hip, 0);
    const sh = v(P.shoulder, 0);
    // Torso: from the hip towards the shoulders.
    this.torso.position.copy(hip);
    _tmpV.subVectors(sh, hip);
    const tl = _tmpV.length();
    this.torso.rotation.set(0, 0, -Math.atan2(_tmpV.x, _tmpV.y));
    this.torsoMesh.scale.y = tl / LEG.torso;
    this.torsoMesh.rotation.y = (x.chestYaw || 0) * RAD;

    // Legs.
    const legSide = (s, kneeK, ankleK, angK, zSign, zOver) => {
      const L = this.leg[s];
      const z = zOver ?? zSign * HIP_W;
      const h = V3(hip.x, hip.y, zSign * HIP_W);
      const a = v(P[ankleK], z);
      // A knee only bends forward, and a leg does not grow.
      const u = V3().subVectors(a, h);
      const far = (LEG.thigh + LEG.shin) * 1.02;
      if (u.length() > far) a.copy(h).addScaledVector(u, far / u.length());
      u.normalize();
      const k = limbJoint(h, a, LEG.thigh, LEG.shin, V3(-u.y, u.x, zSign * 0.08));
      boneTo(L.thigh, h, k, LEG.thigh);
      boneTo(L.shin, k, a, LEG.shin);
      L.shoe.position.copy(a);
      L.shoe.rotation.set(0, (x[s === 'n' ? 'footYaw' : 'foot2Yaw'] || 0) * RAD, -(P[angK] || 0) * RAD);
      return { h, k };
    };
    const ln = legSide('n', 'knee', 'ankle', 'footAng', 1, x.footZ);
    const lf = legSide('f', 'knee2', 'ankle2', 'footAng2', -1, x.foot2Z);

    // Arms. The pose says where the hands are, the elbows follow from how an
    // arm is built: back when it hangs, down when it reaches forward, to the
    // front and outwards when it is raised.
    const up = V3().subVectors(sh, hip).normalize();
    const fw = V3(up.y, -up.x, 0);
    const depth = (p, rx, rz) => {
      // How deep a point is inside the trunk: [0..1, forward part].
      const q = V3().subVectors(p, hip);
      const h = q.dot(up);
      const f = q.dot(fw);
      const e = Math.hypot(f / rx, p.z / rz);
      const ends = clamp((h + 3) / 4, 0, 1) * clamp((LEG.torso + 2 - h) / 4, 0, 1);
      return [Math.max(0, 1 - e) * ends, f, ends];
    };
    const armSide = (s, elbowK, handK, zSign, zOver) => {
      const A = this.arm[s];
      const shoulder = V3(sh.x, sh.y - 1.2, zSign * SHO_W);
      const elbowOf = (S, H) => {
        const u = V3().subVectors(H, S).normalize();
        const over = Math.max(0, u.dot(up));
        const across = clamp(-u.z * zSign, 0, 1);
        const pole = V3(u.y, -u.x, 0).multiplyScalar(1 - across * 0.6)
          .addScaledVector(up, -0.2 - 0.6 * across)
          .addScaledVector(fw, -0.08 + 0.75 * across);
        pole.z += zSign * (0.3 + 0.6 * over);
        const [deep] = depth(limbJoint(S, H, 14, 13, pole), 8.5, 11);
        pole.z += zSign * deep * 3;
        // The elbow swings round to its new side, it does not flip.
        const across2 = (q) => q.addScaledVector(u, -q.dot(u)).normalize();
        across2(pole);
        const was = !BODY.snap && this._pole && this._pole[s];
        if (was) {
          const p = across2(was.clone());
          const b = V3(u.y * p.z - u.z * p.y, u.z * p.x - u.x * p.z, u.x * p.y - u.y * p.x);
          const g = Math.atan2(pole.dot(b), pole.dot(p));
          const most = BODY.dt * 10;
          const go = clamp(g * (1 - Math.exp(-BODY.dt * 18)), -most, most);
          pole.copy(p).multiplyScalar(Math.cos(go)).addScaledVector(b, Math.sin(go));
        }
        (this._pole || (this._pole = {}))[s] = pole.clone();
        return limbJoint(S, H, 14, 13, pole);
      };
      const hz = zOver ?? zSign * (SHO_W + 0.6);
      const hand = v(P[handK], hz);
      // Hands stay outside of the trunk.
      const [deep, f, ends] = depth(hand, 8, 9);
      if (deep > 0) {
        const rim = 8 * Math.sqrt(Math.max(0, 1 - (hand.z / 9) ** 2));
        hand.addScaledVector(fw, ((f < -2.5 ? -rim : rim) - f) * ends);
      }
      // The shoulder gives a little when the arm reaches far, then it is out.
      const r = V3().subVectors(hand, shoulder);
      let d = r.length();
      if (d < 1e-3) { r.copy(fw); d = 1; }
      r.multiplyScalar(1 / d);
      // An arm swings round, it does not jump to the other side of the body.
      const old = !BODY.snap && this._aim && this._aim[s];
      if (old) {
        const c = clamp(r.dot(old.r), -1, 1);
        const turn = Math.acos(c);
        const most = BODY.dt * 17;
        if (turn > most) {
          const side = r.clone().addScaledVector(old.r, -c);
          if (side.length() < 1e-3) side.set(old.r.z, 0, -old.r.x);
          side.normalize();
          r.copy(old.r).multiplyScalar(Math.cos(most)).addScaledVector(side, Math.sin(most));
        }
        d = clamp(d, old.d - BODY.dt * 260, old.d + BODY.dt * 260);
      }
      (this._aim || (this._aim = {}))[s] = { r: r.clone(), d };
      const give = clamp((d - 21) * 0.4, 0, 2.6);
      shoulder.addScaledVector(r, give);
      hand.copy(shoulder).addScaledVector(r, clamp(d - give, 7, 26.8));
      const elbow = elbowOf(shoulder, hand);
      // Whatever the hand holds goes where the hand really is.
      P[handK] = [hand.x, -hand.y];
      P[elbowK] = [elbow.x, -elbow.y];
      if (zOver !== undefined && zOver !== null) x[s === 'n' ? 'handZ' : 'hand2Z'] = hand.z;
      boneTo(A.upper, shoulder, elbow, 14);
      boneTo(A.fore, elbow, hand, 13);
      A.hand.position.copy(hand);
      A.hand.quaternion.copy(A.fore.quaternion);
      if (A.sleeve) {
        const e2 = V3().lerpVectors(shoulder, elbow, 0.42);
        boneTo(A.sleeve, shoulder, e2, 4.2);
        A.sleeve.scale.y = Math.max(0.6, A.sleeve.scale.y);
      }
    };
    armSide('n', 'elbow', 'hand', 1, x.handZ);
    armSide('f', 'elbow2', 'hand2', -1, x.hand2Z);

    // Neck and head.
    const hd = v(P.head, 0);
    const neckTop = V3().lerpVectors(sh, hd, 0.55);
    boneTo(this.neck, V3(sh.x, sh.y - 1, 0), neckTop, 5);
    this.head.position.copy(hd);
    this.head.rotation.set(0, (x.headYaw || 0) * RAD, -(P.headTilt || 0) * RAD - (x.headLean || 0) * RAD);

    // Skirt follows the thighs.
    if (this.skirt) {
      const waist = V3().lerpVectors(hip, sh, 0.2);
      const kneeMid = V3().lerpVectors(ln.k, lf.k, 0.5);
      kneeMid.z = 0;
      _tmpV.subVectors(kneeMid, waist);
      const len = _tmpV.length();
      _tmpV.normalize();
      this.skirt.position.copy(waist);
      this.skirt.quaternion.setFromUnitVectors(V3(0, -1, 0), _tmpV.lerp(V3(0, -1, 0), 0.25).normalize());
      const spread = Math.abs(ln.k.x - lf.k.x);
      this.skirt.scale.set(0.92 + spread / 60, (len * 0.82) / 14, 0.92);
    }
  }

  /** World position of a point given in this person's figure units. */
  toWorld(p, z = 0) {
    return this.body.localToWorld(V3(p[0], -p[1], z));
  }
}

/* ------------------------------------------------------------------ *
 *  Props: small 3D objects for the scenes. All in figure units.
 * ------------------------------------------------------------------ */
/**
 * Boat hull from a side profile (x, y), extruded across (z) and narrowed
 * towards the bow (-x). Centred on z = 0.
 */
function hullGeo(key, pts, depth, bowFrom, bowTo, bevel = 2.5) {
  return geo(key, () => {
    const sh = new L3D.Outline();
    sh.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i += 1) {
      const p = pts[i];
      if (p.length === 4) sh.quadraticCurveTo(p[2], p[3], p[0], p[1]);
      else sh.lineTo(p[0], p[1]);
    }
    const g = L3D.extrude(sh, depth, bevel);
    g.translate(0, 0, -depth / 2);
    const pp = g.attributes.position;
    for (let i = 0; i < pp.count; i += 1) {
      const x = pp.getX(i);
      if (x < bowFrom) {
        const f = clamp((bowFrom - x) / (bowFrom - bowTo), 0, 1);
        pp.setZ(i, pp.getZ(i) * (1 - f * f * 0.9));
      }
    }
    g.smoothNormals();
    return g;
  });
}

const PROPS = {
  /** Park bench, seat front edge along +z, length along x. */
  bench() {
    const g = new L3D.Node();
    const wood = mat('#9A6E48', { rough: 0.8 });
    const wood2 = mat('#875F3D', { rough: 0.8 });
    const metal = mat('#2E3440', { rough: 0.5, metal: 0.4 });
    const box = (w, h, d, m, x, y, z, rx = 0) => {
      const b = mesh(geo(`box-${w}-${h}-${d}`, () => L3D.box(w, h, d)), m);
      b.position.set(x, y, z);
      b.rotation.x = rx;
      g.add(b);
      return b;
    };
    // Seat planks (top at y = 21), backrest leaning back.
    [0, 1, 2].forEach((i) => box(80, 1.6, 5.2, i % 2 ? wood2 : wood, 0, 20.2, 7 - i * 6.2));
    [0, 1].forEach((i) => box(80, 5.4, 1.6, i % 2 ? wood2 : wood, 0, 30 + i * 8.5, -9.5 - i * 1.4, -0.16));
    // Legs and arm rests.
    [-34, 34].forEach((x) => {
      box(2.4, 20, 2.4, metal, x, 10, 7);
      box(2.4, 20, 2.4, metal, x, 10, -9);
      box(2.4, 22, 2.4, metal, x, 32, -11.5, -0.16);
      box(2.4, 2.4, 18, metal, x, 19, -1);
      box(2.6, 2.4, 16, metal, x, 27, -1);
      box(2.4, 8, 2.4, metal, x, 23.5, 6.5);
    });
    return g;
  },

  /** A gnarly root lying across the path (along z). */
  root() {
    const g = new L3D.Node();
    const m = mat('#6B4A33', { rough: 0.95 });
    const pts = [[-1, -52], [2, -38], [-2, -24], [1.5, -10], [-1, 4], [2, 18], [0, 30]];
    for (let i = 0; i < pts.length - 1; i += 1) {
      const a = V3(pts[i][0], 0.6 + Math.sin(i * 1.7) * 0.7, pts[i][1]);
      const b = V3(pts[i + 1][0], 0.6 + Math.sin((i + 1) * 1.7) * 0.7, pts[i + 1][1]);
      const r = 2.4 - i * 0.18;
      const c = mesh(capGeo(r, 14), m);
      boneTo(c, a, b, 14);
      g.add(c);
    }
    // Small side shoots.
    [[0, -38, 1], [0, 4, -1]].forEach(([x, z, sd]) => {
      const c = mesh(capGeo(1.1, 6), m);
      boneTo(c, V3(x, 0.8, z), V3(x + sd * 6, 0.4, z + 3), 6);
      g.add(c);
    });
    return g;
  },

  /** Flat puddle. */
  puddle() {
    const m = new L3D.Mesh(geo('puddle', () => {
      const c = L3D.disc(1, 32);
      c.rotateX(-Math.PI / 2);
      return c;
    }), L3D.lit({ color: '#6F98C8', roughness: 0.08, metalness: 0.35, transparent: true, opacity: 0.85 }));
    m.scale.set(17, 1, 9);
    m.receiveShadow = true;
    return m;
  },

  /** Umbrella: origin at the handle grip, shaft up along +y. */
  umbrella() {
    const g = new L3D.Node();
    const shaft = mesh(geo('umb-shaft', () => {
      const c = L3D.tube(0.45, 0.45, 40, 6);
      c.translate(0, 20, 0);
      return c;
    }), mat('#2A3445', { rough: 0.4 }));
    g.add(shaft);
    const hook = mesh(geo('umb-hook', () => L3D.ring(2.2, 0.55, 6, 12, Math.PI)), mat('#2A3445', { rough: 0.4 }));
    hook.rotation.set(0, 0, Math.PI);
    hook.position.set(-2.2, 0, 0);
    g.add(hook);
    const canopy = new L3D.Node();
    canopy.position.y = 33;
    const cg = geo('umb-canopy', () => {
      const s = L3D.ball(28, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.42);
      s.scale(1, 0.5, 1);
      // Scalloped rim between the ribs.
      const p = s.attributes.position;
      for (let i = 0; i < p.count; i += 1) {
        const x = p.getX(i);
        const z = p.getZ(i);
        const a = Math.atan2(z, x);
        const r = Math.hypot(x, z) / 28;
        p.setY(i, p.getY(i) + Math.abs(Math.sin(a * 4)) * r * r * 2.4);
      }
      s.smoothNormals();
      return s;
    });
    const top = mesh(cg, mat('#FF7A1A', { side: L3D.DOUBLE, rough: 0.6 }));
    top.position.y = -4;
    canopy.add(top);
    const tip = blob('#2A3445', 0.9, 2.2, 0.9);
    tip.position.y = 11;
    canopy.add(tip);
    g.add(canopy);
    g.userData.canopy = canopy;
    return g;
  },

  /** Ice cream cone; origin where the hand holds it, scoop up. */
  iceCream() {
    const g = new L3D.Node();
    const cone = mesh(geo('cone', () => {
      const c = L3D.cone(2.4, 9, 12);
      c.rotateX(Math.PI);
      c.translate(0, 1.5, 0);
      return c;
    }), mat('#D9A45A', { rough: 0.9 }));
    g.add(cone);
    const scoop = blob('#FF9BB3', 3.1, 2.8, 3.1, { rough: 0.55 });
    scoop.position.y = 7.4;
    g.add(scoop);
    g.userData.scoop = scoop;
    return g;
  },

  /** Phone, screen facing -x (towards the person holding it up). */
  phone() {
    const g = new L3D.Node();
    const b = mesh(geo('phone', () => L3D.box(0.9, 8.4, 4.4)), mat('#11161D', { rough: 0.35 }));
    g.add(b);
    const scr = mesh(geo('phone-s', () => L3D.box(0.1, 7.2, 3.6)), mat('#3D8BFF', { emissive: '#3D8BFF', emissiveIntensity: 0.7 }), false);
    scr.position.x = -0.5;
    g.add(scr);
    return g;
  },

  /** Sailboat; waterline at y = 0, bow towards -x (it sails to the left). */
  sailboat() {
    const g = new L3D.Node();
    const profile = [[44, 10], [42, -1], [-24, -4, 10, -5], [-58, 11, -50, -2], [-60, 13], [44, 12]];
    const hull = mesh(hullGeo('hull-s', profile, 22, -14, -62), mat('#1F3A5F', { rough: 0.45 }));
    g.add(hull);
    const band = mesh(hullGeo('band-s', [[45, 8.5], [-52, 8.5, -10, 7], [-55, 10.5], [45, 10.5]], 22.6, -14, -62, 2.6), mat('#F2F6FB', { rough: 0.5 }));
    g.add(band);
    const deck = mesh(geo('deck-s', () => L3D.box(80, 1.2, 20)), mat('#D9C7A4', { rough: 0.8 }));
    deck.position.set(-2, 12.6, 0);
    g.add(deck);
    const mast = mesh(geo('mast', () => {
      const c = L3D.tube(1, 1.2, 150, 6);
      c.translate(0, 75, 0);
      return c;
    }), mat('#E8EDF4', { rough: 0.4 }));
    mast.position.set(4, 12, 0);
    g.add(mast);
    const tri = (a, b, c, color, key) => {
      const geom = geo(key, () => {
        const t = new L3D.Geometry();
        t.put('position', [...a, ...b, ...c]);
        t.smoothNormals();
        return t;
      });
      const m = mesh(geom, mat(color, { side: L3D.DOUBLE, rough: 0.7 }));
      m.receiveShadow = false;
      g.add(m);
      return m;
    };
    tri([5, 20, 0], [5, 158, 0], [52, 22, 0], '#F6F8FB', 'sail-main');
    tri([3, 22, 0], [3, 140, 0], [-48, 18, 0], '#FFC9A0', 'sail-jib');
    return g;
  },

  /** Motorboat; waterline at y = 0, bow towards -x. */
  motorboat() {
    const g = new L3D.Node();
    const profile = [[42, 9], [41, -1], [-26, -3, 8, -4], [-60, 9, -52, -2], [-62, 11], [42, 11]];
    const hull = mesh(hullGeo('hull-m', profile, 26, -18, -64), mat('#F4F6F8', { rough: 0.3 }));
    g.add(hull);
    const stripe = mesh(hullGeo('stripe-m', [[43, 4], [-48, 4, -8, 3], [-54, 6.4], [43, 6.4]], 26.6, -18, -64, 2.6), mat('#FF5F52', { rough: 0.5 }));
    g.add(stripe);
    const cabin = mesh(geo('cabin', () => L3D.box(24, 10, 20)), mat('#DCE4EE', { rough: 0.5 }));
    cabin.position.set(10, 17, 0);
    g.add(cabin);
    const glass = mesh(geo('glass', () => L3D.box(2, 10, 19)), mat('#3D8BFF', { rough: 0.15, metal: 0.3 }));
    glass.position.set(-4, 17, 0);
    glass.rotation.z = -0.6;
    g.add(glass);
    const roof = mesh(geo('roof-m', () => L3D.box(28, 1.4, 22)), mat('#2A3445', { rough: 0.5 }));
    roof.position.set(9, 22.6, 0);
    g.add(roof);
    // Wake: soft white stripes behind (towards +x).
    const wm = L3D.plain({ color: '#F4FAFF', transparent: true, opacity: 0.7, depthWrite: false });
    const wake = new L3D.Node();
    [-1, 1].forEach((sd) => {
      const w = new L3D.Mesh(geo('wake', () => {
        const pl = L3D.sheet(1, 1, 8, 1);
        pl.rotateX(-Math.PI / 2);
        pl.translate(0.5, 0, 0);
        return pl;
      }), wm);
      w.scale.set(150, 1, 6);
      w.rotation.y = sd * 0.18;
      w.position.set(60, 0.6, sd * 14);
      wake.add(w);
    });
    g.add(wake);
    g.userData.wake = wake;
    return g;
  },
};

/** Small drops (splashes, drips, sweat) in world space. */
class Drops3D {
  constructor(scene, n = 40, color = '#9CC3F0') {
    this.m = new L3D.Swarm(lowSphereGeo(), L3D.lit({ color, roughness: 0.2, metalness: 0.1, transparent: true, opacity: 0.9 }), n);
    this.m.cull = false;
    this.list = Array.from({ length: n }, () => ({ age: 1, p: V3(), v: V3(), life: 1, size: 1, ground: 0 }));
    this.m4 = new L3D.Mat4();
    this.q = new L3D.Quat();
    scene.add(this.m);
  }

  emit(p, v, life = 0.7, size = 1, ground = -1e9) {
    const d = this.list.find((q) => q.age >= 1);
    if (!d) return;
    d.age = 0;
    d.p.copy(p);
    d.v.copy(v);
    d.life = life;
    d.size = size;
    d.ground = ground;
  }

  /** Moves all drops sideways (new round of the route). */
  shift(dx) {
    this.list.forEach((d) => { d.p.x += dx; });
  }

  step(dt) {
    this.list.forEach((d, i) => {
      if (d.age >= 1) {
        this.m4.makeScale(0, 0, 0);
        this.m.setMatrixAt(i, this.m4);
        return;
      }
      d.age += dt / d.life;
      d.v.y -= 380 * dt;
      d.p.addScaledVector(d.v, dt);
      if (d.p.y < d.ground) { d.p.y = d.ground; d.v.set(0, 0, 0); }
      const s = d.size * (1 - d.age * 0.5);
      this.m4.compose(d.p, this.q, V3(s * 0.8, s * 1.2, s * 0.8));
      this.m.setMatrixAt(i, this.m4);
    });
    this.m.matrices.needsUpdate = true;
  }
}

/* ------------------------------------------------------------------ *
 *  Dino3D: a friendly green dinosaur. Faces +x, feet on y = 0.
 *  pose(o) takes the same angles as the side view version:
 *    lean, head, jaw, tail, arm in degrees (positive = clockwise in the
 *    side view, i.e. nose down / jaw open / tail up / arm down)
 *    brow 'angry' | 'surprised' | 'sad', pupil size, tear 0..1 or -1
 *    legs: { near: [hip, knee, ankle, footAng], far: [...] } side view points
 * ------------------------------------------------------------------ */
class Dino3D {
  constructor() {
    const G = '#58A846';
    const GD = '#3E7F33';
    const BELLY = '#D4E59A';
    const mG = mat(G, { rough: 0.7 });
    const mGD = mat(GD, { rough: 0.75 });
    this.root = new L3D.Node();
    this.body = new L3D.Node();
    this.root.add(this.body);

    // Legs (near +z, far -z).
    this.legs = {};
    [['near', 8.5, mG], ['far', -8.5, mGD]].forEach(([k, z, m]) => {
      const L = {
        z,
        thigh: mesh(geo('dthigh', () => L3D.capsule(6.2, 13, 6, 14)), m),
        shin: mesh(capGeo(3.6, 20), m),
        foot: new L3D.Node(),
      };
      const f = mesh(geo('dfoot', () => {
        const g = L3D.capsule(3.2, 9, 4, 10);
        g.rotateZ(Math.PI / 2);
        g.scale(1, 0.7, 1.25);
        g.translate(4.5, -1, 0);
        return g;
      }), m);
      L.foot.add(f);
      [-2.2, 0, 2.2].forEach((dz) => {
        const c = mesh(geo('dclaw', () => {
          const g = L3D.cone(0.9, 3, 6);
          g.rotateZ(-Math.PI / 2);
          return g;
        }), mat('#F2F6FB', { rough: 0.4 }), false);
        c.position.set(11.6, -2.2, dz);
        L.foot.add(c);
      });
      this.body.add(L.thigh);
      this.body.add(L.shin);
      this.body.add(L.foot);
      this.legs[k] = L;
    });

    // Upper body: pivots around the hip (0, 38).
    this.up = new L3D.Node();
    this.up.position.set(0, 38, 0);
    this.body.add(this.up);
    const U = new L3D.Node();
    U.position.set(0, -38, 0);
    this.up.add(U);
    const torso = blob(G, 27, 19, 16.5, { material: mG });
    torso.position.set(-2, 50, 0);
    torso.rotation.z = 0.25;
    U.add(torso);
    const belly = blob(BELLY, 15, 15, 12.5, { material: mat(BELLY, { rough: 0.8 }) });
    belly.position.set(10, 47, 0);
    belly.rotation.z = 0.35;
    U.add(belly);
    // Spots and back spikes.
    [[-12, 64, 9, 3], [-2, 68, 10, 2.6], [-20, 54, 12, 2.2], [-8, 58, -13, 2.8], [4, 63, -11, 2.2]].forEach(([x, y, z, r]) => {
      const s = blob(GD, r, r * 0.7, r, { material: mGD, shadow: false });
      s.position.set(x, y, z);
      U.add(s);
    });
    [[-30, 62, 0.9], [-20, 68, 0.75], [-9, 72, 0.6], [2, 73, 0.4], [-40, 56, 1.1]].forEach(([x, y, rz]) => {
      const sp = mesh(geo('dspike', () => L3D.cone(3.2, 8, 6)), mGD);
      sp.position.set(x, y, 0);
      sp.rotation.z = rz;
      U.add(sp);
    });
    // Tail: three segments, the pivot at the back of the body.
    this.tail = new L3D.Node();
    this.tail.position.set(-16, 52, 0);
    U.add(this.tail);
    let parent = this.tail;
    this.tailSegs = [];
    [[13, 22], [9, 20], [5.5, 18], [3, 14]].forEach(([r, len], i) => {
      const seg = new L3D.Node();
      if (i > 0) seg.position.set(-[22, 20, 18][i - 1], -2.5, 0);
      const m = mesh(capGeo(r, len), i % 2 ? mGD : mG);
      m.rotation.z = Math.PI / 2 + 0.12;
      m.position.set(-len / 2, -1.2, 0);
      m.scale.set(1, 1, 0.85);
      seg.add(m);
      parent.add(seg);
      parent = seg;
      this.tailSegs.push(seg);
    });
    // Little arms.
    this.arms = [];
    [9, -9].forEach((z) => {
      const a = new L3D.Node();
      a.position.set(16, 52, z);
      const up = mesh(capGeo(2.2, 6), z > 0 ? mG : mGD);
      up.rotation.z = -1.1;
      up.position.set(3, -2, 0);
      a.add(up);
      [-0.8, 0.8].forEach((dz) => {
        const c = mesh(geo('dclaw', () => null), mat('#F2F6FB', { rough: 0.4 }), false);
        c.position.set(7.5, -5.4, dz);
        c.rotation.z = -0.6;
        a.add(c);
      });
      U.add(a);
      this.arms.push(a);
    });

    // Neck and head: the head pivots at (16, 68).
    this.head = new L3D.Node();
    this.head.position.set(16, 68, 0);
    U.add(this.head);
    const Hd = new L3D.Node();
    Hd.position.set(-16, -68, 0);
    this.head.add(Hd);
    const neck = mesh(capGeo(8.5, 14), mG);
    neck.position.set(16, 70, 0);
    neck.rotation.z = -0.9;
    Hd.add(neck);
    const skull = blob(G, 21, 11.5, 12, { material: mG });
    skull.position.set(32, 82, 0);
    skull.rotation.z = -0.08;
    Hd.add(skull);
    const brow = blob(G, 9, 6, 11.5, { material: mG });
    brow.position.set(30, 88, 0);
    Hd.add(brow);
    // Upper teeth.
    const tm = mat('#FBFBF5', { rough: 0.3 });
    const tooth = geo('dtooth', () => {
      const g = L3D.cone(1.1, 3.4, 5);
      g.rotateX(Math.PI);
      return g;
    });
    for (let i = 0; i < 7; i += 1) {
      [1, -1].forEach((sd) => {
        const tt = mesh(tooth, tm, false);
        const x = 30 + i * 3.4;
        tt.position.set(x, 74.2 - i * 0.1, sd * (9.2 - i * 0.7));
        Hd.add(tt);
      });
    }
    // Mouth inside, visible when the jaw opens.
    const inside = blob('#7A2430', 18, 5.5, 9.5, { material: mat('#7A2430', { rough: 0.8 }), shadow: false });
    inside.position.set(33, 73.5, 0);
    Hd.add(inside);
    // Jaw (pivot at 16, 70).
    this.jaw = new L3D.Node();
    this.jaw.position.set(16, 72, 0);
    Hd.add(this.jaw);
    const J = new L3D.Node();
    J.position.set(-16, -72, 0);
    this.jaw.add(J);
    const jawM = blob(G, 19.5, 5, 10.5, { material: mG });
    jawM.position.set(33, 69.5, 0);
    J.add(jawM);
    const chin = blob(BELLY, 15, 3, 8.5, { material: mat(BELLY, { rough: 0.8 }), shadow: false });
    chin.position.set(34, 66.8, 0);
    J.add(chin);
    const tooth2 = geo('dtooth2', () => L3D.cone(1, 3, 5));
    for (let i = 0; i < 6; i += 1) {
      [1, -1].forEach((sd) => {
        const tt = mesh(tooth2, tm, false);
        tt.position.set(32 + i * 3.4, 74.5, sd * (8.2 - i * 0.7));
        J.add(tt);
      });
    }
    // Eyes, brows, nostrils, tear.
    this.pupils = [];
    this.browsD = [];
    [1, -1].forEach((sd) => {
      const eye = blob('#FFFFFF', 3.4, 3.8, 3.0, { material: mat('#FFFFFF', { rough: 0.3 }), shadow: false });
      eye.position.set(37, 86.5, sd * 8.6);
      Hd.add(eye);
      const pu = blob('#11161D', 1.6, 2.0, 1.4, { material: mat('#11161D', { rough: 0.2 }), shadow: false });
      pu.position.set(39.6, 86.6, sd * 9.8);
      Hd.add(pu);
      this.pupils.push(pu);
      const b = new L3D.Node();
      b.position.set(37, 91.2, sd * 8.8);
      const bm = mesh(capGeo(0.9, 6), mat('#2C5A26'), false);
      bm.rotation.z = Math.PI / 2;
      b.add(bm);
      Hd.add(b);
      this.browsD.push(b);
      const n = blob('#2C5A26', 0.9, 0.7, 0.7, { shadow: false });
      n.position.set(52.4, 84.5, sd * 3.5);
      Hd.add(n);
    });
    this.tear = blob('#8FC4F5', 1.1, 1.6, 1.1, { material: mat('#8FC4F5', { unique: true, opacity: 0.9, rough: 0.1 }), shadow: false });
    this.tear.position.set(36, 82, 11.5);
    this.tear.visible = false;
    Hd.add(this.tear);
    // Roar: rings in front of the mouth.
    this.roarM = L3D.plain({ color: '#F2F6FB', transparent: true, opacity: 0, depthWrite: false, side: L3D.DOUBLE });
    this.roar = new L3D.Node();
    [0, 1, 2].forEach((i) => {
      const r = new L3D.Mesh(geo(`roar${i}`, () => {
        const g = L3D.ring(6 + i * 5, 0.7, 4, 20, Math.PI * 0.8);
        g.rotateZ(-Math.PI * 0.4);
        g.rotateY(Math.PI / 2);
        return g;
      }), this.roarM);
      r.position.set(58 + i * 7, 76, 0);
      this.roar.add(r);
    });
    Hd.add(this.roar);
    this.root.traverse((m) => { if (m.isMesh && m.material === this.roarM) m.castShadow = false; });
  }

  pose(o) {
    this.up.rotation.z = -(o.lean || 0) * RAD;
    this.up.position.y = 38 + (o.bob || 0);
    this.head.rotation.z = -(o.head || 0) * RAD;
    this.jaw.rotation.z = -(o.jaw || 0) * RAD;
    const tl = -(o.tail || 0) * RAD;
    this.tail.rotation.z = tl;
    this.tailSegs.forEach((s, i) => { if (i > 0) s.rotation.z = tl * 0.35 + Math.sin((o.t || 0) * 3 + i) * 0.04; });
    this.arms.forEach((a) => { a.rotation.z = -(o.arm || 0) * RAD; });
    const brow = o.brow || 'angry';
    this.browsD.forEach((b, i) => {
      // Brow tilt around the axis across the head.
      const sd = i === 0 ? 1 : -1;
      if (brow === 'angry') { b.rotation.set(0, 0, -0.35); b.position.y = 90.6; }
      else if (brow === 'surprised') { b.rotation.set(0, 0, 0); b.position.y = 93; }
      else { b.rotation.set(0, 0, 0.35); b.position.y = 91.4; }
      b.rotation.x = sd * 0.05;
    });
    this.pupils.forEach((p) => p.scale.set((o.pupil || 2) * 0.8, (o.pupil || 2), (o.pupil || 2) * 0.7));
    this.tear.visible = o.tear >= 0;
    if (o.tear >= 0) {
      this.tear.position.y = 82 - o.tear * 14;
      this.tear.material.opacity = 0.9 * (1 - o.tear);
    }
    this.roarM.opacity = o.roar || 0;
    this.roar.scale.setScalar(1 + (o.roar || 0) * 0.15 * Math.sin((o.t || 0) * 30));
    // Legs from side view points.
    ['near', 'far'].forEach((k) => {
      const L = this.legs[k];
      const [hip, knee, ankle, ang] = o.legs[k];
      const h = V3(hip[0], -hip[1], L.z);
      const kn = V3(knee[0], -knee[1], L.z);
      const an = V3(ankle[0], -ankle[1], L.z);
      boneTo(L.thigh, h, kn, 13 + 6.2);
      boneTo(L.shin, kn, an, 20);
      L.foot.position.copy(an);
      L.foot.rotation.set(0, 0, -(ang || 0) * RAD);
    });
  }
}

/* ------------------------------------------------------------------ *
 *  World3D: renderer, camera, light, sky, weather and a landscape along
 *  a looping route. The route runs along +x; the path is at z = 0, the
 *  camera looks from +z. Everything is periodic over the route length,
 *  so the loop restarts without a visible jump.
 *
 *  route = {
 *    length          route length in figure units
 *    height(x)       path height at x (periodic)
 *    beach(x)        0..1, how much the land at x opens to the sea
 *    style           'path' (default), 'road', 'lawn' (no way, flat ground
 *                    between z0 and z1) or 'water' (open sea)
 *    land(x, z)      optional, own ground height everywhere (the coast)
 *    paint(x, z, c)  optional, changes the ground colour c
 *    treeZ           optional, where the trees begin
 *  }
 * ------------------------------------------------------------------ */
const PATH_Z0 = -40;   // back edge of the path
const PATH_Z1 = 24;    // front edge of the path
const SEA_Y = -16;
const MOUNT_P = 20 * 620; // the mountains repeat after this distance
const NEAR_W = 2600;   // fine water of the open sea: width,
const NEAR_Z0 = -480;  // from here
const NEAR_Z1 = 420;   // to here,
const NEAR_STEP = 20;  // spacing of its grid

/**
 * Bare branches of a leaf tree in winter, in trunk units (trunk top at
 * y = 70). Shared by all leaf trees; each one is turned a little.
 */
function bareCrownGeo() {
  return geo('bare-crown', () => {
    const parts = [];
    const twig = (a, b, r0, r1, seg) => {
      const d = new L3D.Vec3().subVectors(b, a);
      const g = L3D.tube(r1, r0, d.length(), seg, true);
      g.applyQuaternion(new L3D.Quat().setFromUnitVectors(UP, d.clone().normalize()));
      const m = new L3D.Vec3().addVectors(a, b).multiplyScalar(0.5);
      g.translate(m.x, m.y, m.z);
      parts.push(g);
    };
    const main = [
      [[0, 56, 0], [-34, 104, 8], 2.6],
      [[0, 62, 0], [32, 110, -6], 2.6],
      [[0, 64, 0], [3, 132, 2], 3.0],
      [[0, 58, 0], [-10, 98, -28], 2.0],
      [[0, 60, 0], [12, 100, 28], 2.0],
    ];
    main.forEach(([a0, b0, r], i) => {
      const a = V3(...a0);
      const b = V3(...b0);
      twig(a, b, r, r * 0.42, 5);
      const d = b.clone().sub(a).normalize();
      const h = V3(d.x, 0, d.z);
      if (h.lengthSq() < 0.01) h.set(hash1(i) - 0.5, 0, 0.5);
      h.normalize();
      // Side twig from the middle, two at the tip.
      const m = a.clone().lerp(b, 0.5);
      twig(m, m.clone().add(V3(h.x * 18 + (hash1(i * 3) - 0.5) * 10, 16, h.z * 18 + (hash1(i * 5) - 0.5) * 12)), r * 0.45, r * 0.14, 4);
      twig(b, b.clone().add(V3(h.x * 11 + 7, 13, h.z * 11 - 5)), r * 0.4, r * 0.12, 4);
      twig(b, b.clone().add(V3(h.x * 11 - 7, 11, h.z * 11 + 6)), r * 0.38, r * 0.12, 4);
    });
    return mergeGeos(parts);
  });
}

class World3D {
  constructor(canvas, route) {
    this.canvas = canvas;
    this.route = route;
    this.L = route.length;
    // The way: a footpath (default) or a road with markings.
    this.style = route.style || 'path';
    this.z0 = route.z0 ?? PATH_Z0;
    this.z1 = route.z1 ?? PATH_Z1;
    this.t = 0;
    this.look = { cloud: 0.3, rain: 0, snow: false, wind: 6, hot: 0, cold: 0 };
    this.mood = {};

    this.renderer = new L3D.Renderer(canvas, Math.min(window.devicePixelRatio || 1, 2));
    const s = new L3D.Node();
    this.scene = s;
    this.camera = new L3D.Camera(30, 5, 9000);
    s.add(this.camera);
    s.fog = { color: new L3D.Color('#9CC6EA'), near: 900, far: 5200 };

    // Light: soft sky light plus the sun with shadows. box: how far the
    // shadows reach around the point the sun looks at.
    this.hemi = { color: new L3D.Color('#CFE6FF'), ground: new L3D.Color('#4A5A3A'), intensity: 1.15 };
    s.hemi = this.hemi;
    this.sun = {
      color: new L3D.Color('#FFF4E0'),
      intensity: 2.4,
      position: V3(),
      target: V3(),
      box: { left: -300, right: 300, top: 260, bottom: -200, near: 10, far: 2400 },
      bias: 0.0004,
      normalBias: 0.6,
    };
    s.sun = this.sun;

    this._ground();
    this._sea();
    this._trees();
    this._details();
    this._mountains();
    this._clouds();
    this._sunSprite();
    this._precip();
    this._puffs();
    this._leaves();
    this.camPos = null;
    // A new round of the route moves x back by one length. xOff keeps the
    // far things (clouds, mountains, waves) running on without a jump, and
    // onWrap tells the scene to move what it keeps in world positions.
    this.xOff = 0;
    this.onWrap = [];
    this.setLook(this.look, {});
  }

  /* ------------------------------ landscape ------------------------------ */

  /** Ground height at (x, z). */
  heightAt(x, z) {
    const R = this.route;
    const xw = wrap(x, 0, this.L);
    if (R.land) return R.land(xw, z);
    const p = R.height(xw);
    const L = this.L;
    const tau = Math.PI * 2;
    const z0 = this.z0;
    const z1 = this.z1;
    if (z >= z0 && z <= z1) return p;
    if (z > z1) {
      const zf = z - z1;
      return p - zf * 0.08 - Math.max(0, zf - 140) * 0.35 + Math.sin((tau * 9 * xw) / L + zf * 0.02) * Math.min(1, zf / 60) * 2.5;
    }
    const zz = z0 - z;
    const b = R.beach(xw);
    // Meadow: rises into soft hills behind the path, falls to the sea far away.
    let y = p * Math.exp(-zz / 420)
      + 80 * (1 - Math.exp(-Math.max(0, zz - 60) / 320))
      + 34 * Math.sin((tau * 3 * xw) / L + zz * 0.004) * clamp(zz / 220, 0, 1)
      + 16 * Math.sin((tau * 8 * xw) / L + 1.3 + zz * 0.007) * clamp(zz / 300, 0, 1)
      - Math.max(0, zz - 760) * 0.55;
    // Ridge right behind the path edge.
    y += Math.sin(zz * 0.08) * 1.4 * clamp(zz / 30, 0, 1) * clamp((120 - zz) / 60, 0, 1);
    if (b > 0) {
      // Beach: sand slopes down into the sea.
      const sand = p - zz * 0.06 - Math.max(0, zz - 72) * 0.9;
      y = lerp(y, Math.max(sand, SEA_Y - 40), b);
    }
    return y;
  }

  _ground() {
    const L = this.L;
    // The land is built for one round of the route (0..L) and shown again
    // one, two... rounds to each side, so even a very wide card never sees
    // where it stops, and a new round starts without any jump. The grid
    // spacing fits L exactly, so all copies match down to every vertex.
    const cols = Math.round(L / 8);
    const step = L / cols;
    const x0 = 0;
    const z0 = this.z0;
    const z1 = this.z1;
    const back = [-1500, -1200, -1000, -860, -760, -660, -560, -470, -390, -320, -260, -210, -170, -135, -110, -90, -74, -62, -52, -46]
      .map((z) => z + (z0 - PATH_Z0)).filter((z) => z < z0 - 3);
    const front = [z1 + 6, 40, 60, 85, 115, 150, 200, 260, 330].map((z) => z + (z1 - PATH_Z1)).filter((z) => z > z1 + 3);
    const zs = [...back, z0 - 2, z0, (z0 + z1) / 2, z1 - 4, z1, ...front];
    const rows = zs.length;
    const pos = new Float32Array((cols + 1) * rows * 3);
    const col = new Float32Array((cols + 1) * rows * 3);
    const idx = [];
    let k = 0;
    for (let i = 0; i <= cols; i += 1) {
      const x = i === cols ? L : x0 + i * step;
      for (let j = 0; j < rows; j += 1) {
        const z = zs[j];
        pos[k] = x; pos[k + 1] = this.heightAt(x, z); pos[k + 2] = z;
        k += 3;
      }
    }
    for (let i = 0; i < cols; i += 1) {
      for (let j = 0; j < rows - 1; j += 1) {
        const a = i * rows + j;
        const b = (i + 1) * rows + j;
        idx.push(a, a + 1, b, b, a + 1, b + 1);
      }
    }
    const g = new L3D.Geometry();
    g.put('position', pos);
    g.put('color', col);
    g.setIndex(idx);
    g.smoothNormals();
    // First and last column are the same place one round apart: same normal.
    const nr = g.attributes.normal;
    for (let j = 0; j < rows; j += 1) {
      const a = j;
      const b = cols * rows + j;
      const n = V3(nr.getX(a) + nr.getX(b), nr.getY(a) + nr.getY(b), nr.getZ(a) + nr.getZ(b)).normalize();
      nr.setXYZ(a, n.x, n.y, n.z);
      nr.setXYZ(b, n.x, n.y, n.z);
    }
    this.groundGeo = g;
    this.groundZ = zs;
    this.gStep = step;
    this.gCols = cols;
    // Drawn in pieces of about 900 units (each a view on the same data, so
    // painting the land once paints all): pieces out of view are skipped.
    const gm = L3D.lit({ vertexColors: true, roughness: 0.95, metalness: 0 });
    const np = Math.max(1, Math.round(cols / 110));
    const K = Math.ceil(4300 / L);
    const nor = g.attributes.normal.array;
    this.groundPieces = [];
    for (let q = 0; q < np; q += 1) {
      const c0 = Math.round((q * cols) / np);
      const c1 = Math.round(((q + 1) * cols) / np);
      const v0 = c0 * rows * 3;
      const v1 = (c1 + 1) * rows * 3;
      const pg = new L3D.Geometry();
      pg.put('position', pos.subarray(v0, v1));
      pg.put('normal', nor.subarray(v0, v1));
      pg.put('color', col.subarray(v0, v1));
      const pi = [];
      for (let i = 0; i < c1 - c0; i += 1) {
        for (let j = 0; j < rows - 1; j += 1) {
          const a = i * rows + j;
          const b = (i + 1) * rows + j;
          pi.push(a, a + 1, b, b, a + 1, b + 1);
        }
      }
      pg.setIndex(pi);
      this.groundPieces.push(pg);
      for (let r = -K; r <= K; r += 1) {
        const piece = new L3D.Mesh(pg, gm);
        piece.position.x = r * L;
        piece.receiveShadow = true;
        this.scene.add(piece);
      }
    }

    if (this.style === 'lawn' || this.style === 'water') { this._paintGround(); return; }

    // The path: its own strip on top, so its edges stay crisp.
    const x1 = L + 1800;
    const step6 = L / Math.round(L / 6);
    this.pStep = step6;
    this.pCols = Math.round(L / 6);
    const px0 = Math.floor(-2500 / step6) * step6;
    const pc = Math.ceil((x1 - px0) / step6);
    const pz = this.style === 'road'
      ? [z0 + 1, z0 + 4, (z0 + z1) / 2, z1 - 4, z1 - 1]
      : [z0 + 2, z0 + 6, (z0 + z1) / 2, z1 - 6, z1 - 2];
    const pp = new Float32Array((pc + 1) * pz.length * 3);
    const pcol = new Float32Array((pc + 1) * pz.length * 3);
    const pidx = [];
    k = 0;
    for (let i = 0; i <= pc; i += 1) {
      const x = px0 + i * step6;
      for (let j = 0; j < pz.length; j += 1) {
        const edge = j === 0 || j === pz.length - 1;
        pp[k] = x; pp[k + 1] = this.route.height(wrap(x, 0, L)) + (edge ? 0.25 : 0.45); pp[k + 2] = pz[j];
        k += 3;
      }
    }
    for (let i = 0; i < pc; i += 1) {
      for (let j = 0; j < pz.length - 1; j += 1) {
        const a = i * pz.length + j;
        const b = (i + 1) * pz.length + j;
        pidx.push(a, a + 1, b, b, a + 1, b + 1);
      }
    }
    const pg = new L3D.Geometry();
    pg.put('position', pp);
    pg.put('color', pcol);
    pg.setIndex(pidx);
    pg.smoothNormals();
    this.pathGeo = pg;
    this.path = new L3D.Mesh(pg, L3D.lit({ vertexColors: true, roughness: 0.9, metalness: 0 }));
    this.path.receiveShadow = true;
    this.scene.add(this.path);

    if (this.style === 'road') this._roadMarks(px0, x1, step6);
    // Pebbles in the path, fixed in the world.
    const n = this.style === 'road' ? 0 : Math.floor(L / 7);
    const peb = new L3D.Swarm(geo('pebble', () => L3D.pebble(1)), L3D.lit({ color: '#FFFFFF', roughness: 0.9, facets: true }), n * 3);
    const m4 = new L3D.Mat4();
    const q = new L3D.Quat();
    let c = 0;
    for (let rep = -1; rep <= 1; rep += 1) {
      for (let i = 0; i < n; i += 1) {
        const x = i * 7 + (hash1(i) - 0.5) * 6 + rep * L;
        if (x < px0 || x > x1) continue;
        if (this.route.beach(wrap(x, 0, L)) > 0.4) continue;
        const z = lerp(z0 + 5, z1 - 5, hash1(i * 7 + 3));
        const r = 0.7 + hash1(i * 3 + 1) * 1.1;
        q.setFromAxisAngle(UP, hash1(i * 5) * 6.28);
        m4.compose(V3(x, this.route.height(wrap(x, 0, L)) + 0.3, z), q, V3(r * 1.3, r * 0.45, r));
        peb.setMatrixAt(c, m4);
        peb.setColorAt(c, new L3D.Color().setHSL(0.08, 0.12, 0.42 + hash1(i * 11) * 0.22));
        c += 1;
      }
    }
    peb.count = c;
    peb.receiveShadow = true;
    this.pebbles = peb;
    this.scene.add(peb);
    this._paintGround();
  }

  /** Road: dashed centre line, edge lines and roadside posts. */
  _roadMarks(x0, x1, step6) {
    const L = this.L;
    const H = (x) => this.route.height(wrap(x, 0, L));
    const lineGeo = (z, w) => {
      const n = Math.ceil((x1 - x0) / step6);
      const pos = [];
      const idx = [];
      for (let i = 0; i <= n; i += 1) {
        const x = x0 + i * step6;
        const y = H(x) + 0.55;
        pos.push(x, y, z - w / 2, x, y, z + w / 2);
        if (i < n) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
      }
      const g = new L3D.Geometry();
      g.put('position', pos);
      g.setIndex(idx);
      g.smoothNormals();
      return g;
    };
    const lm = L3D.lit({ color: '#F2F4F6', roughness: 0.6 });
    const edges = [this.z0 + 4, this.z1 - 4].map((z) => {
      const m = new L3D.Mesh(lineGeo(z, 2.2), lm);
      m.receiveShadow = true;
      this.scene.add(m);
      return m;
    });
    // Dashes: 3 m paint, 6 m gap (in figure units 150 and 300), fixed in the world.
    // Spacing fits the route length exactly, so a new round starts seamlessly.
    const cz = (this.z0 + this.z1) / 2;
    const dashSp = L / Math.max(1, Math.round(L / 120));
    const dash = new L3D.Swarm(geo('dash', () => L3D.box(1, 0.3, 2.4)), L3D.lit({ color: '#F2F4F6', roughness: 0.6 }), Math.ceil((x1 - x0) / dashSp) + 3);
    const m4 = new L3D.Mat4();
    const q = new L3D.Quat();
    let c = 0;
    for (let i = Math.floor(x0 / dashSp); i * dashSp < x1; i += 1) {
      const x = i * dashSp;
      const xa = x;
      const xb = x + 70;
      const ya = H(xa);
      const yb = H(xb);
      q.setFromAxisAngle(V3(0, 0, 1), Math.atan2(yb - ya, xb - xa));
      m4.compose(V3((xa + xb) / 2, (ya + yb) / 2 + 0.6, cz), q, V3(70, 1, 1));
      dash.setMatrixAt(c, m4);
      c += 1;
    }
    dash.count = c;
    dash.receiveShadow = true;
    this.scene.add(dash);
    // Roadside posts (white with a black band and a reflector).
    const posts = new L3D.Node();
    const pw = mat('#EEF1F4', { rough: 0.5 });
    const pb = mat('#1B2230', { rough: 0.5 });
    const pr = mat('#FF7A1A', { rough: 0.3, emissive: '#FF7A1A', emissiveIntensity: 0.25 });
    const postSp = L / Math.max(1, Math.round(L / 400));
    for (let i = Math.floor(x0 / postSp); i * postSp < x1; i += 1) {
      const x = i * postSp - 200;
      [this.z0 - 10].forEach((z) => {
        const k = 1;
        const p = new L3D.Node();
        const body = mesh(geo('post', () => L3D.box(3.4, 46, 4)), pw);
        body.position.y = 23;
        const band = mesh(geo('post-b', () => L3D.box(3.6, 10, 4.2)), pb);
        band.position.y = 38;
        const refl = mesh(geo('post-r', () => L3D.box(3.7, 4, 1)), pr, false);
        refl.position.set(0, 38, k ? 2.2 : -2.2);
        p.add(body);
        p.add(band);
        p.add(refl);
        p.position.set(x + (k ? 200 : 0), this.heightAt(x + (k ? 200 : 0), z), z);
        posts.add(p);
      });
    }
    this.scene.add(posts);
    this.marks = [edges[0], dash];
    this.marksAll = { edges, dash, posts };
  }

  /** Colours for grass, path, sand and snow. */
  _paintGround() {
    const L = this.L;
    const snowy = this.snowy || 0;
    const wet = this.wet || 0;
    // In the cold the meadow loses its fresh green: olive, straw coloured.
    const dry = (this.fall || 0) * 0.7;
    const grass = new L3D.Color('#4E8A3E').lerp(new L3D.Color('#968E5A'), dry);
    const grassDark = new L3D.Color('#356B32').lerp(new L3D.Color('#6E6844'), dry);
    const sand = new L3D.Color('#E2C48E');
    const wetSand = new L3D.Color('#B39466');
    const snow = new L3D.Color('#EEF3F8');
    const c = new L3D.Color();
    const p = this.groundGeo.attributes.position;
    const col = this.groundGeo.attributes.color;
    for (let i = 0; i < p.count; i += 1) {
      const x = p.getX(i);
      const y = p.getY(i);
      const z = p.getZ(i);
      const b = this.route.beach(wrap(x, 0, L));
      // Noise per grid column, repeating with the route.
      const n = hash1((Math.round(x / this.gStep) % this.gCols) * 31 + Math.floor(z));
      c.copy(grass).lerp(grassDark, 0.25 + n * 0.35 + clamp(-z / 1400, 0, 0.3));
      if (z > this.z0 - 4 && z < this.z1 + 4) c.lerp(grassDark, 0.35);
      const sandK = b * clamp((-z - 30) / 20, 0, 1) + clamp((SEA_Y + 6 - y) / 8, 0, 1) * 0.9;
      if (sandK > 0) c.lerp(y < SEA_Y + 2 ? wetSand : sand, clamp(sandK, 0, 1));
      if (this.route.paint) this.route.paint(x, z, c);
      if (wet > 0) c.multiplyScalar(1 - wet * 0.25);
      if (snowy > 0) c.lerp(snow, snowy * (0.85 + n * 0.15));
      col.setXYZ(i, c.r, c.g, c.b);
    }
    col.needsUpdate = true;
    this.groundPieces.forEach((pg) => { pg.attributes.color.needsUpdate = true; });
    if (!this.pathGeo) return;
    const road = this.style === 'road';
    const pathC = new L3D.Color(road ? '#5A606A' : '#A88E6E');
    const pathEdge = new L3D.Color(road ? '#4E545D' : '#7F6A52');
    const pp = this.pathGeo.attributes.position;
    const pcol = this.pathGeo.attributes.color;
    for (let i = 0; i < pp.count; i += 1) {
      const x = pp.getX(i);
      const z = pp.getZ(i);
      const edge = z < this.z0 + 3 || z > this.z1 - 3;
      const b = this.route.beach(wrap(x, 0, L));
      c.copy(edge ? pathEdge : pathC).lerp(sand, b);
      const pc6 = this.pCols;
      c.offsetHSL(0, 0, (hash1((((Math.round(x / this.pStep) % pc6) + pc6) % pc6) * 7 + Math.floor(z)) - 0.5) * 0.04);
      if (wet > 0) c.multiplyScalar(1 - wet * 0.35);
      if (snowy > 0) c.lerp(snow, snowy * 0.9);
      pcol.setXYZ(i, c.r, c.g, c.b);
    }
    pcol.needsUpdate = true;
    this.path.material.roughness = (road ? 0.75 : 0.9) - wet * 0.5;
    if (this.marks) this.marks.forEach((m) => { m.material.color.set(snowy ? '#C9D3DD' : '#F2F4F6'); });
  }

  _sea() {
    // On the open sea the sheet reaches up to the viewer.
    const open = this.style === 'water';
    this.seaZ = open ? -1580 : -1780;
    const g = open ? L3D.sheet(7000, 3900, 70, 39) : L3D.sheet(7000, 3440, 70, 34);
    g.rotateX(-Math.PI / 2);
    this.seaBase = g.attributes.position.array.slice();
    this.seaGeo = g;
    this.seaMat = L3D.lit({ color: '#2F6EA6', roughness: 0.28, metalness: 0.15 });
    this.seaMesh = new L3D.Mesh(g, this.seaMat);
    this.seaMesh.receiveShadow = true;
    this.scene.add(this.seaMesh);
    if (open) this._nearSea();
    // Foam along the beach.
    this.foamMat = L3D.plain({ color: '#F4FAFF', transparent: true, opacity: 0.7, depthWrite: false });
    const fg = L3D.sheet(1, 1, 60, 1);
    fg.rotateX(-Math.PI / 2);
    this.foam = new L3D.Mesh(fg, this.foamMat);
    this.foam.visible = false;
    this.scene.add(this.foam);
  }

  /** Open sea: a finer sheet of water around the viewer. */
  _nearSea() {
    const nz = Math.round((NEAR_Z1 - NEAR_Z0) / NEAR_STEP);
    const g = L3D.sheet(NEAR_W, NEAR_Z1 - NEAR_Z0, NEAR_W / NEAR_STEP, nz);
    g.rotateX(-Math.PI / 2);
    g.translate(0, 0, (NEAR_Z0 + NEAR_Z1) / 2);
    this.nearGeo = g;
    this.nearMesh = new L3D.Mesh(g, this.seaMat);
    this.nearMesh.receiveShadow = true;
    this.nearMesh.cull = false;
    this.scene.add(this.nearMesh);
  }

  /**
   * Waves of the open sea: [height above SEA_Y, slope in x, slope in z] at
   * a place that does not jump with a new round. fine: 0..1, small waves.
   */
  _waves(x, z, fine, out) {
    const t = this.t;
    const wind = clamp((this.L2 || this.look).wind || 0, 0, 80);
    const A = 1.6 + wind * 0.08;
    const B = (1 + wind * 0.1) * fine;
    let y = 0;
    let dx = 0;
    let dz = 0;
    const add = (h, kx, kz, a) => {
      y += Math.sin(a) * h;
      const c = Math.cos(a) * h;
      dx += c * kx;
      dz += c * kz;
    };
    add(A * 0.6, 0.012, 0, x * 0.012 + t * 1.3);
    add(A * 0.5, 0.004, 0.02, z * 0.02 - t * 1.7 + x * 0.004);
    if (B > 0) {
      add(B * 0.55, 0.031, 0.009, x * 0.031 + z * 0.009 + t * 1.9);
      add(B * 0.32, 0.046, -0.037, x * 0.046 - z * 0.037 + t * 2.5);
      add(B * 0.24, 0.019, 0.058, x * 0.019 + z * 0.058 + t * 2.2);
    }
    out[0] = y;
    out[1] = dx;
    out[2] = dz;
    return out;
  }

  /** Height of the open sea at a place in the scene. */
  waterAt(x, z) {
    return SEA_Y + this._waves(x + this.xOff, z, 1, this.wv || (this.wv = [0, 0, 0]))[0];
  }

  _stepNearSea(cxc) {
    const sx = Math.round(cxc / NEAR_STEP) * NEAR_STEP;
    this.nearMesh.position.set(sx - this.xOff, SEA_Y, 0);
    const p = this.nearGeo.attributes.position;
    const n = this.nearGeo.attributes.normal;
    const w = [0, 0, 0];
    for (let i = 0; i < p.count; i += 1) {
      const lx = p.getX(i);
      const z = p.getZ(i);
      // Towards its edges it calms down to the coarse water around it.
      const fine = clamp((z - NEAR_Z0) / 160, 0, 1) * clamp((NEAR_W / 2 - Math.abs(lx)) / 200, 0, 1);
      this._waves(lx + sx, z, fine, w);
      p.setY(i, w[0]);
      const l = 1 / Math.hypot(w[1], 1, w[2]);
      n.setXYZ(i, -w[1] * l, l, -w[2] * l);
    }
    p.needsUpdate = true;
    n.needsUpdate = true;
  }

  /**
   * Instanced meshes cut into pieces about `width` long in x: pieces out of
   * view are not drawn. items: [{ x, m, c }] with matrix and optional colour;
   * each item gets .mesh and .k (its instance) for later changes. copies:
   * every piece is also shown that many rounds of the route to each side,
   * sharing its data. Returns the pieces (the originals; copies are in
   * piece.userData.copies).
   */
  _pieces(g, material, items, width, copies = 0, o = {}) {
    const groups = new Map();
    items.forEach((it) => {
      const key = Math.floor(it.x / width);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(it);
    });
    const out = [];
    groups.forEach((list) => {
      const im = new L3D.Swarm(g, material, list.length);
      list.forEach((it, k) => {
        im.setMatrixAt(k, it.m);
        if (it.c) im.setColorAt(k, it.c);
        it.mesh = im;
        it.k = k;
      });
      im.castShadow = !!o.cast;
      im.receiveShadow = !!o.receive;
      im.bounds().radius += o.pad || 0;
      this.scene.add(im);
      im.userData.copies = [];
      for (let r = -copies; r <= copies; r += 1) {
        if (!r) continue;
        const c = new L3D.Swarm(g, material, list.length);
        c.matrices = im.matrices;
        c.colors = im.colors;
        c.castShadow = im.castShadow;
        c.receiveShadow = im.receiveShadow;
        c.ball = im.ball;
        c.position.x = r * this.L;
        this.scene.add(c);
        im.userData.copies.push(c);
      }
      out.push(im);
    });
    return out;
  }

  /**
   * Trees behind the path; their crowns sway with the wind. Built for one
   * round of the route and shown again one round to each side, like the
   * land, in pieces that are only drawn when in view.
   */
  _trees() {
    const L = this.L;
    const list = [];
    const n = Math.round(L / 58);
    for (let i = 0; i < n; i += 1) {
      const x = (i + hash1(i * 13) * 0.8) * (L / n);
      const z = (this.route.treeZ ?? -150) - Math.pow(hash1(i * 17 + 2), 1.3) * 650;
      const s = 0.6 + hash1(i * 5 + 1) * 0.45;
      if (this.route.beach(x) > 0.05) continue;
      if (this.route.clear && this.route.clear(x, z)) continue;
      if (this.route.land && this.heightAt(x, z) < SEA_Y + 14) continue;
      list.push({ id: i, x, z, s, y: this.heightAt(x, z) - 2, ph: hash1(i * 3) * 6.28, kind: hash1(i * 29) < 0.3 ? 1 : 0 });
    }
    this.treeList = list;
    const K = Math.ceil(2600 / L);
    const W = 700;
    const q0 = new L3D.Quat();
    const trunks = list.map((t) => ({ x: t.x, m: new L3D.Mat4().compose(V3(t.x, t.y, t.z), q0, V3(t.s, t.s * (t.kind ? 1.3 : 1), t.s)) }));
    this._pieces(geo('trunk', () => {
      const g = L3D.tube(3.2, 4.8, 70, 8);
      g.translate(0, 35, 0);
      return g;
    }), mat('#5A4232', { rough: 0.95 }), trunks, W, K, { cast: true });
    // Crowns: four soft balls per tree. Colour by the tree itself, so its
    // copy one round away looks the same.
    this.crownParts = [];
    list.forEach((t) => {
      const parts = t.kind
        ? [[0, 108, 0, 30, 46, 30], [0, 140, 0, 22, 34, 22], [0, 82, 0, 33, 26, 33], [0, 166, 0, 12, 20, 12]]
        : [[0, 92, 0, 42, 36, 40], [-24, 76, 8, 28, 24, 26], [24, 80, -6, 30, 26, 28], [4, 118, 2, 28, 24, 26]];
      parts.forEach((p, j) => {
        const c = new L3D.Color(t.kind ? '#2E6B3A' : '#3F7F3A').offsetHSL((hash1(t.id * 7 + j) - 0.5) * 0.04, 0, (hash1(t.id * 3 + j) - 0.5) * 0.12 + (j === 3 ? 0.06 : 0));
        const m = new L3D.Mat4().compose(V3(t.x + p[0] * t.s, t.y + p[1] * t.s, t.z + p[2] * t.s), q0, V3(p[3] * t.s, p[4] * t.s, p[5] * t.s));
        this.crownParts.push({ x: t.x, tree: t, p, y: t.y, j, base: c, m, c });
      });
    });
    this.crownMeshes = this._pieces(geo('crown', () => L3D.ball(1, 13, 9)), L3D.lit({ roughness: 0.9, metalness: 0 }), this.crownParts, W, K, { cast: true, receive: true, pad: 30 });
    // Bare branches of the leaf trees, seen when the leaves fall in the cold.
    this.bareTrees = list.filter((t) => !t.kind).map((t) => {
      const ry = hash1(t.id * 41) * 6.28;
      const m = new L3D.Mat4().compose(V3(t.x, t.y, t.z), new L3D.Quat().setFromAxisAngle(UP, ry), V3(t.s, t.s, t.s));
      return { x: t.x, tree: t, y: t.y, ry, m };
    });
    this.branchMeshes = this._pieces(bareCrownGeo(), L3D.lit({ color: '#5B4636', roughness: 0.95, metalness: 0 }), this.bareTrees, W, K, { cast: true, receive: true, pad: 30 });
    this.branchesOn = false;
    this.branchMeshes.forEach((m) => [m, ...m.userData.copies].forEach((c) => { c.visible = false; }));
    this._crowns(0, 0);
    this._tintCrowns();
  }

  _crowns(t, wind) {
    const m4 = new L3D.Mat4();
    const q = new L3D.Quat();
    const Z = V3(0, 0, 1);
    const lean = -wind * 0.0035;
    this.crownParts.forEach((c) => {
      const tr = c.tree;
      const sway = Math.sin(t * (1.3 + wind * 0.03) + tr.ph) * (0.012 + wind * 0.0016);
      const a = lean + sway;
      const s = tr.s;
      const px = c.p[0] * s;
      const py = c.p[1] * s;
      // Rotate the crown part around the trunk base (bending tree).
      const x = tr.x + px * Math.cos(a) - py * Math.sin(a);
      const y = c.y + px * Math.sin(a) + py * Math.cos(a);
      q.setFromAxisAngle(Z, a);
      // Leaf trees lose their leaves in the cold (leaf 1 = full, 0 = bare).
      const lk = tr.kind ? 1 : this.leaf ?? 1;
      m4.compose(V3(x, y, tr.z + c.p[2] * s), q, V3(c.p[3] * s * lk, c.p[4] * s * lk, c.p[5] * s * lk));
      c.mesh.setMatrixAt(c.k, m4);
    });
    this.crownMeshes.forEach((m) => { m.matrices.needsUpdate = true; });
    if (this.branchesOn) {
      const qy = new L3D.Quat();
      this.bareTrees.forEach((b) => {
        const tr = b.tree;
        const a = lean + Math.sin(t * (1.3 + wind * 0.03) + tr.ph) * (0.012 + wind * 0.0016);
        q.setFromAxisAngle(Z, a);
        qy.setFromAxisAngle(UP, b.ry);
        m4.compose(V3(tr.x, b.y, tr.z), q.multiply(qy), V3(tr.s, tr.s, tr.s));
        b.mesh.setMatrixAt(b.k, m4);
      });
      this.branchMeshes.forEach((m) => { m.matrices.needsUpdate = true; });
    }
  }

  _tintCrowns() {
    const snowy = this.snowy || 0;
    const fall = this.fall || 0;
    const white = new L3D.Color('#F2F6FA');
    const autumn = ['#D9B23C', '#E0902F', '#C9642B', '#B8862F'].map((v) => new L3D.Color(v));
    const brown = new L3D.Color('#7D5A3A');
    const c = new L3D.Color();
    this.crownParts.forEach((p) => {
      c.copy(p.base);
      // Leaf trees turn yellow, orange and rust in the cold, then brown.
      if (!p.tree.kind && fall > 0) {
        c.lerp(autumn[Math.floor(hash1(p.tree.id * 11 + p.j) * autumn.length)], clamp(fall * 1.6, 0, 1));
        if (fall > 0.6) c.lerp(brown, ((fall - 0.6) / 0.4) * 0.55);
      }
      if (snowy > 0) c.lerp(white, snowy * (p.j === 3 ? 0.85 : 0.45));
      p.mesh.setColorAt(p.k, c);
    });
    this.crownMeshes.forEach((m) => { if (m.colors) m.colors.needsUpdate = true; });
  }

  /** Grass, bushes, flowers and blowing leaves for the season and snow. */
  _tintDetails() {
    const snowy = this.snowy || 0;
    const fall = this.fall || 0;
    const straw = new L3D.Color('#B3A464');
    const brown = new L3D.Color('#77593F');
    const frost = new L3D.Color('#E9EEF2');
    const c = new L3D.Color();
    this.tuftItems.forEach((it) => {
      c.copy(it.base).lerp(straw, fall * 0.8);
      if (snowy) c.lerp(frost, 0.3);
      it.mesh.setColorAt(it.k, c);
    });
    this.bushItems.forEach((it) => {
      c.copy(it.base).lerp(brown, fall * 0.85);
      if (snowy) c.lerp(frost, 0.5);
      it.mesh.setColorAt(it.k, c);
    });
    [...this.tufts, ...this.bushes].forEach((m) => { if (m.colors) m.colors.needsUpdate = true; });
    const bloom = !snowy && fall < 0.35;
    this.flowers.forEach((m) => { m.visible = bloom; });
    const dead = ['#B07A35', '#8A6440'];
    this.leaves.forEach((l, i) => {
      if (l.m.userData.green) l.m.material.color.set(fall > 0.4 ? dead[i % 2] : ['#9BB34A', '#6F9A3A'][(i >> 1) % 2]);
    });
  }

  /** Grass tufts, flowers and bushes near the path (in pieces, see _pieces). */
  _details() {
    const L = this.L;
    const n = Math.round(L / 5);
    const tuftGeo = geo('tuft', () => {
      // A small clump of three soft blades.
      const parts = [];
      [[-0.9, 0.25], [0.8, -0.2], [0, 0.4]].forEach(([dx, tilt], i) => {
        const b = L3D.cone(0.75, 4.6 + i * 0.8, 4);
        b.translate(0, 2.3 + i * 0.4, 0);
        b.rotateZ(tilt);
        b.translate(dx, 0, (i - 1) * 0.6);
        parts.push(b);
      });
      const g = new L3D.Geometry();
      const pos = [];
      const nor = [];
      parts.forEach((b) => {
        const nb = b.unshared();
        pos.push(...nb.attributes.position.array);
        nb.smoothNormals();
        nor.push(...nb.attributes.normal.array);
      });
      g.put('position', pos);
      g.put('normal', nor);
      return g;
    });
    const q = new L3D.Quat();
    const colors = ['#F6F1E4', '#FFD84A', '#FF8FB1', '#B79CFF'];
    const tufts = [];
    const flowers = [];
    const bushes = [];
    for (let rep = -1; rep <= 1; rep += 1) {
      for (let i = 0; i < n; i += 1) {
        const x = i * 5 + (hash1(i * 3) - 0.5) * 5 + rep * L;
        if (x < -1200 || x > L + 800) continue;
        const front = hash1(i * 7 + 1) < 0.5;
        const z = front ? this.z1 + 2 + Math.pow(hash1(i * 11), 2) * 120 : this.z0 - 2 - Math.pow(hash1(i * 13), 2) * 140;
        const b = this.route.beach(wrap(x, 0, L));
        if (b > 0.3 && !front) continue;
        if (this.route.clear && this.route.clear(wrap(x, 0, L), z)) continue;
        const y = this.heightAt(x, z);
        if (y < SEA_Y + 3) continue;
        q.setFromAxisAngle(UP, hash1(i) * 6);
        const s = 0.7 + hash1(i * 5) * 0.8;
        const tc = new L3D.Color('#6AA84F').offsetHSL((hash1(i * 17) - 0.5) * 0.05, 0, (hash1(i * 19) - 0.5) * 0.12);
        tufts.push({ x, m: new L3D.Mat4().compose(V3(x, y - 0.5, z), q, V3(s, s * (0.8 + hash1(i * 9) * 0.6), s)), c: tc, base: tc });
        if (i % 3 === 0 && b < 0.3) {
          const fz = z + (hash1(i * 23) - 0.5) * 8;
          flowers.push({ x, m: new L3D.Mat4().compose(V3(x + 2, this.heightAt(x + 2, fz) + 2.5, fz), q, V3(1.2, 1.2, 1.2)), c: new L3D.Color(colors[Math.floor(hash1(i * 29) * colors.length)]) });
        }
        if (i % 12 === 0 && front && b < 0.2) {
          const bz = this.z1 + 60 + hash1(i * 31) * 80;
          const bs = 9 + hash1(i * 37) * 9;
          const bc = new L3D.Color('#3D7536').offsetHSL(0, 0, (hash1(i * 41) - 0.5) * 0.1);
          bushes.push({ x, m: new L3D.Mat4().compose(V3(x, this.heightAt(x, bz) + bs * 0.4, bz), q, V3(bs * 1.3, bs, bs)), c: bc, base: bc });
        }
      }
    }
    this.tuftItems = tufts;
    this.bushItems = bushes;
    this.tufts = this._pieces(tuftGeo, L3D.lit({ color: '#FFFFFF', roughness: 0.9 }), tufts, 400, 0, { receive: true, pad: 8 });
    this.flowers = this._pieces(geo('flower', () => L3D.pebble(1)), L3D.lit({ roughness: 0.7 }), flowers, 400, 0, { receive: true, pad: 4 });
    this.bushes = this._pieces(geo('crown', () => L3D.ball(1, 13, 9)), L3D.lit({ roughness: 0.9 }), bushes, 600, 0, { cast: true, receive: true, pad: 20 });
  }

  _mountains() {
    const g = new L3D.Node();
    const m = mat('#6F8FAE', { rough: 1 });
    this.mountainMat = m;
    // A ring of 20 that repeats every MOUNT_P around the camera (see step).
    for (let i = 0; i < 20; i += 1) {
      const blobM = mesh(L3D.ball(1, 20, 12), m, false);
      blobM.scale.set(500 + hash1(i * 3) * 600, 260 + hash1(i * 5) * 420, 300);
      blobM.position.set((i - 7) * 620 + hash1(i) * 200, SEA_Y - 60, -3600 - hash1(i * 7) * 600);
      blobM.userData.mx = blobM.position.x;
      g.add(blobM);
    }
    this.mountains = g;
    this.scene.add(g);
  }

  _clouds() {
    this.clouds = [];
    this.cloudMat = L3D.lit({ color: '#FFFFFF', roughness: 1, metalness: 0, emissive: '#FFFFFF', emissiveIntensity: 0.25, transparent: true, opacity: 1, depthWrite: false, fog: false });
    for (let i = 0; i < 12; i += 1) {
      const c = new L3D.Node();
      const parts = 4 + Math.floor(hash1(i * 3) * 3);
      for (let j = 0; j < parts; j += 1) {
        const b = new L3D.Mesh(lowSphereGeo(), this.cloudMat);
        const r = 60 + hash1(i * 7 + j) * 70;
        b.scale.set(r * 1.25, r * 0.8, r);
        b.position.set((j - parts / 2) * 75 + hash1(j + i) * 30, (hash1(i + j * 5) - 0.3) * 40, hash1(j * 3 + i) * 50);
        c.add(b);
      }
      c.userData = { x: (i - 6) * 520 + hash1(i * 9) * 200, y: 520 + hash1(i * 11) * 420, z: -2400 - hash1(i * 13) * 900, s: 0.8 + hash1(i * 17) * 0.6 };
      this.clouds.push(c);
      this.scene.add(c);
    }
  }

  _sunSprite() {
    const glow = canvasTex(256, 256, (g, w, h) => {
      const r = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
      r.addColorStop(0, 'rgba(255,248,220,1)');
      r.addColorStop(0.16, 'rgba(255,236,170,1)');
      r.addColorStop(0.22, 'rgba(255,214,120,0.55)');
      r.addColorStop(0.55, 'rgba(255,200,110,0.15)');
      r.addColorStop(1, 'rgba(255,200,110,0)');
      g.fillStyle = r;
      g.fillRect(0, 0, w, h);
    });
    const rays = canvasTex(256, 256, (g, w, h) => {
      g.translate(w / 2, h / 2);
      for (let i = 0; i < 12; i += 1) {
        g.rotate(Math.PI / 6);
        const lg = g.createLinearGradient(0, 30, 0, 120);
        lg.addColorStop(0, 'rgba(255,220,140,0.55)');
        lg.addColorStop(1, 'rgba(255,220,140,0)');
        g.fillStyle = lg;
        g.beginPath();
        g.moveTo(-7, 34);
        g.lineTo(7, 34);
        g.lineTo(2, 120);
        g.lineTo(-2, 120);
        g.closePath();
        g.fill();
      }
    });
    this.sunGlow = new L3D.Billboard(L3D.plain({ map: glow, transparent: true, depthWrite: false, fog: false }));
    this.sunRays = new L3D.Billboard(L3D.plain({ map: rays, transparent: true, depthWrite: false, fog: false, additive: true }));
    this.scene.add(this.sunGlow);
    this.scene.add(this.sunRays);
  }

  _precip() {
    const N = 900;
    this.rainN = N;
    const rp = new Float32Array(N * 6);
    const rg = new L3D.Geometry();
    rg.put('position', rp);
    this.rain = new L3D.Strokes(rg, L3D.plain({ color: '#A9CCF2', transparent: true, opacity: 0.55, depthWrite: false }));
    this.rain.cull = false;
    this.scene.add(this.rain);
    const sp = new Float32Array(N * 3);
    const sg = new L3D.Geometry();
    sg.put('position', sp);
    this.snow = new L3D.Dots(sg, L3D.plain({ color: '#FFFFFF', size: 3.4, map: dotTex(), transparent: true, depthWrite: false, opacity: 0.95 }));
    this.snow.cull = false;
    this.scene.add(this.snow);
    this.drops = Array.from({ length: N }, (_, i) => ({ x: rnd(-400, 400), y: rnd(-20, 460), z: rnd(-320, 230), ph: rnd(0, 6), s: rnd(0.7, 1.3), i }));
  }

  _puffs() {
    // Breath clouds and other small soft puffs.
    this.puffs = Array.from({ length: 24 }, () => {
      const s = new L3D.Billboard(L3D.plain({ map: dotTex(), color: '#EAF4FF', transparent: true, opacity: 0, depthWrite: false }));
      s.visible = false;
      this.scene.add(s);
      return { s, age: 1, v: V3(), p: V3(), size: 1 };
    });
  }

  /** A breath cloud (or similar puff) from a world position. */
  puff(at, vel, size = 1, life = 1.8, opacity = 0.55, color = '#EAF4FF') {
    const p = this.puffs.find((q) => q.age >= 1);
    if (!p) return;
    p.age = 0;
    p.p.copy(at);
    p.v.copy(vel);
    p.size = size;
    p.life = life;
    p.op = opacity;
    p.s.material.color.set(color);
    p.s.visible = true;
  }

  _leaves() {
    const g = geo('leaf', () => {
      const s = new L3D.Outline();
      s.moveTo(0, -2.4);
      s.quadraticCurveTo(2.2, 0, 0, 2.4);
      s.quadraticCurveTo(-2.2, 0, 0, -2.4);
      return L3D.flatShape(s);
    });
    this.leaves = Array.from({ length: 26 }, (_, i) => {
      const m = new L3D.Mesh(g, mat(['#C98A2E', '#9BB34A', '#D9692E', '#6F9A3A'][i % 4], { side: L3D.DOUBLE, unique: true }));
      m.userData.green = i % 2 === 1;
      m.visible = false;
      this.scene.add(m);
      return { m, x: rnd(-400, 400), y: rnd(10, 160), z: rnd(-200, 160), r: V3(rnd(0, 6), rnd(0, 6), rnd(0, 6)), s: rnd(0.8, 1.4) };
    });
  }

  /* ------------------------------ weather ------------------------------ */

  setLook(look, mood) {
    this.look = look;
    this.mood = mood || {};
    const L = {
      ...look,
      cold: Math.max(look.cold, (this.mood.cold || 0) * 0.75),
      hot: Math.max(look.hot, this.mood.hot || 0),
    };
    this.L2 = L;
    const cl = clamp(L.cloud, 0, 1);
    const C = (a) => new L3D.Color(a);
    // Sky: deep blue, grey with clouds, warm when hot, pale when cold.
    const top = C('#2C6FB8').lerp(C('#4A5462'), cl).lerp(C('#4F82B8'), L.hot * 0.25 * (1 - cl)).lerp(C('#6E95BF'), L.cold * 0.3 * (1 - cl));
    const bot = C('#A9D3F2').lerp(C('#8994A2'), cl).lerp(C('#F4C88E'), L.hot * 0.55 * (1 - cl)).lerp(C('#DCEBF7'), L.cold * 0.45);
    this.skyTop = top;
    this.skyBot = bot;
    if (!this.skyTex) {
      this.skyCanvas = document.createElement('canvas');
      this.skyCanvas.width = 4;
      this.skyCanvas.height = 256;
      this.skyTex = new L3D.CanvasTexture(this.skyCanvas, true);
      this.scene.sky = this.skyTex;
    }
    const g = this.skyCanvas.getContext('2d');
    const lg = g.createLinearGradient(0, 0, 0, 256);
    lg.addColorStop(0, `#${top.getHexString()}`);
    lg.addColorStop(0.62, `#${bot.getHexString()}`);
    lg.addColorStop(1, `#${bot.clone().lerp(C('#FFFFFF'), 0.15).getHexString()}`);
    g.fillStyle = lg;
    g.fillRect(0, 0, 4, 256);
    this.skyTex.needsUpdate = true;
    this.scene.fog.color.copy(bot);
    this.scene.fog.near = lerp(900, 420, clamp(L.rain + cl * 0.4, 0, 1));
    this.scene.fog.far = lerp(5200, 2600, clamp(L.rain + cl * 0.3, 0, 1));
    this.mountainMat.color.copy(bot).lerp(C('#3B5878'), 0.45);

    // Light: bright sun on a clear day, soft and grey under clouds.
    const sunK = clamp(1 - cl * 1.05, 0, 1);
    this.sun.intensity = lerp(0.55, 2.5, sunK) * (1 + L.hot * 0.15);
    this.sun.color.set('#FFF4E0').lerp(C('#FFD9A0'), L.hot * 0.6).lerp(C('#E2EEFF'), L.cold * 0.5);
    this.hemi.intensity = lerp(1.35, 1.0, sunK);
    this.hemi.color.copy(top).lerp(C('#FFFFFF'), 0.45);
    this.sunGlow.material.opacity = sunK;
    this.sunRays.material.opacity = sunK * (0.55 + L.hot * 0.45);
    this.sunGlow.visible = sunK > 0.02;
    this.sunRays.visible = sunK > 0.02;

    // Clouds: more and darker with rain.
    const visible = 3 + Math.round(cl * 9);
    this.cloudMat.color.set('#FFFFFF').lerp(C('#6F7988'), clamp(cl * 0.8 + L.rain * 0.6, 0, 1));
    this.cloudMat.emissive.copy(this.cloudMat.color);
    this.cloudMat.opacity = 0.75 + cl * 0.25;
    this.clouds.forEach((c, i) => { c.visible = i < visible; });

    // Sea: blue, greyer under clouds and rain.
    this.seaMat.color.set('#2C78B8').lerp(C('#56718C'), cl * 0.45).lerp(C('#46596C'), L.rain * 0.45).lerp(C('#6A9CC4'), L.cold * 0.25);

    const snowy = L.snow && (L.rain > 0 || L.cold > 0.6) ? 1 : 0;
    const wet = !L.snow ? clamp(L.rain * 1.4, 0, 1) : 0;
    // Season from the temperature of the day (not from the activity):
    // below about 6 degrees the leaves turn, from about 3 degrees they fall,
    // around freezing the leaf trees are bare. Firs stay green.
    const wc = clamp(look.cold || 0, 0, 1);
    const fall = Math.round(clamp(wc / 0.45, 0, 1) * 20) / 20;
    const leaf = Math.round((1 - clamp((wc - 0.3) / 0.35, 0, 1)) * 20) / 20;
    if (snowy !== this.snowy || wet !== this.wet || fall !== this.fall || leaf !== this.leaf) {
      this.snowy = snowy;
      this.wet = wet;
      this.fall = fall;
      this.leaf = leaf;
      this._paintGround();
      this._tintCrowns();
      this._tintDetails();
      this.branchesOn = leaf < 0.97;
      this.branchMeshes.forEach((m) => [m, ...m.userData.copies].forEach((c) => { c.visible = this.branchesOn; }));
      this._crowns(this.t, clamp(L.wind || 0, 0, 80));
    }
    this.activeDrops = Math.round(L.rain * this.rainN);
    this.rain.visible = !L.snow && this.activeDrops > 0;
    this.snow.visible = !!L.snow && this.activeDrops > 0;
    this.renderer.exposure = lerp(1.08, 0.92, clamp(L.rain + cl * 0.3, 0, 1));
  }

  /* ------------------------------ frame ------------------------------ */

  /**
   * Camera for this frame. f describes what has to be in the picture:
   *   x, z    the figures: they stay in the middle of the picture,
   *   y       the height to look at,
   *   lz      the depth to look at (default z),
   *   lo, hi  world x range that must be visible (default just x).
   * camOff is the camera position seen from the point it looks at.
   * Sideways the camera follows the figures exactly, so they never drift
   * off centre at speed, whatever the width of the card. Only the framing
   * eases: a pan when lo..hi does not fit around the figures, and a zoom
   * out when it does not fit at all (narrow cards).
   */
  _camera(dt, f, camOff) {
    const len = this.L;
    const init = !this.camPos;
    if (!init && this.lastX !== undefined) {
      const jump = Math.round((f.x - this.lastX) / len) * len;
      if (jump) this._shift(jump);
    }
    this.lastX = f.x;
    // Picture right on the ground (the camera's x axis).
    const back = camOff.clone().normalize();
    const rn = Math.hypot(back.x, back.z) || 1;
    const rx = back.z / rn;
    const rz = -back.x / rn;
    // Half the visible width at the distance of the point looked at.
    const hw = camOff.length() * Math.tan((this.camera.fov * Math.PI) / 360) * this.camera.aspect;
    const m = Math.min(14, hw * 0.12);
    const a = Math.min(0, ((f.lo ?? f.x) - f.x) * rx);
    const b = Math.max(0, ((f.hi ?? f.x) - f.x) * rx);
    // Zoom out as little as possible: enough for lo..hi, and so that the
    // figures never move further than 40 % of half the width off centre.
    const cap = 1.4;
    const zoomT = Math.max(1, ((b - a) / 2 + m) / hw, (m - a) / (cap * hw), (b + m) / (cap * hw));
    const hz = hw * zoomT;
    const p0 = b - hz + m;
    const p1 = a + hz - m;
    const panT = p0 > p1 ? (a + b) / 2 : clamp(0, p0, p1);
    const lzT = f.lz ?? f.z;
    if (init) {
      this.pan = panT;
      this.zoom = zoomT;
      this.lookY = f.y;
      this.lookZ = lzT;
    } else {
      const k = (rate) => 1 - Math.exp(-dt * rate);
      this.pan += (panT - this.pan) * k(6);
      this.zoom += (zoomT - this.zoom) * k(zoomT > this.zoom ? 6 : 1.5);
      this.lookY += (f.y - this.lookY) * k(3.2);
      this.lookZ += (lzT - this.lookZ) * k(3.2);
    }
    // The figures (at their own depth) sit at -pan from the middle.
    const lookX = f.x + ((f.z - this.lookZ) * rz + this.pan) / rx;
    this.camLook = V3(lookX, this.lookY, this.lookZ);
    this.camPos = this.camLook.clone().addScaledVector(camOff, this.zoom);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);
  }

  /** The route started a new round: move what is kept in world positions. */
  _shift(dx) {
    this.xOff -= dx;
    this.puffs.forEach((p) => { p.p.x += dx; });
    this.onWrap.forEach((fn) => fn(dx));
  }

  /** One frame. f: what the camera has to show (see _camera). dt in seconds. */
  step(dt, f, camOff) {
    this.t += dt;
    const t = this.t;
    const L = this.L2 || this.look;
    const wind = clamp(L.wind || 0, 0, 80);

    this._camera(dt, f, camOff);
    const cx = this.camLook.x;
    // The same without the jumps of a new round, for things far away.
    const cxc = cx + this.xOff;
    this.mountains.children.forEach((mt) => { mt.position.x = cx + wrap(mt.userData.mx - cxc, -MOUNT_P / 2, MOUNT_P / 2); });

    // Sun and its shadow box follow the action.
    this.sun.target.copy(this.camLook);
    this.sun.position.copy(this.camLook).add(V3(320, 620, 420));
    const sunDir = V3(0.42, 0.36, -0.83).normalize();
    const sunAt = this.camera.position.clone().addScaledVector(sunDir, 3200);
    this.sunGlow.position.copy(sunAt);
    this.sunRays.position.copy(sunAt);
    const pulse = 1 + (L.hot || 0) * 0.12 * Math.sin(t * 2.2);
    this.sunGlow.scale.setScalar((760 + (L.hot || 0) * 380) * pulse);
    this.sunRays.scale.setScalar((1500 + (L.hot || 0) * 500) * pulse);
    this.sunRays.material.rotation = t * 0.12;

    // Sea follows the camera in steps of its grid, waves in world space.
    const stepX = 100;
    const sx = Math.round(cxc / stepX) * stepX;
    this.seaMesh.position.set(sx - this.xOff, SEA_Y, this.seaZ);
    const sp = this.seaGeo.attributes.position;
    const base = this.seaBase;
    const amp = 1.6 + wind * 0.08;
    for (let i = 0; i < sp.count; i += 1) {
      const x = base[i * 3] + sx;
      const z = base[i * 3 + 2] + this.seaZ;
      sp.setY(i, Math.sin(x * 0.012 + t * 1.3) * amp * 0.6 + Math.sin(z * 0.02 - t * 1.7 + x * 0.004) * amp * 0.5);
      // Under the fine water near the viewer the coarse one stays below.
      if (this.nearGeo && z > NEAR_Z0 + 60 && Math.abs(x - cxc) < NEAR_W / 2 - 160) sp.setY(i, -40);
    }
    sp.needsUpdate = true;
    this.seaGeo.smoothNormals();
    if (this.nearGeo) this._stepNearSea(cxc);

    // Beach foam along the waterline.
    if (this.route.beachCenter !== undefined) {
      const bc = this.route.beachCenter;
      let near = null;
      [bc - this.L, bc, bc + this.L].forEach((b) => { if (Math.abs(b - cx) < 1500) near = b; });
      this.foam.visible = near !== null;
      if (near !== null) {
        const half = this.route.beachHalf - 80;
        const zLine = this.route.shoreZ;
        this.foam.position.set(near, SEA_Y + 1.1, zLine + Math.sin(t * 0.9) * 3);
        this.foam.scale.set(half * 2, 1, 7 + Math.sin(t * 1.3) * 2);
        this.foamMat.opacity = 0.55 + Math.sin(t * 1.6) * 0.15;
      }
    }

    // Trees.
    this._crowns(t, wind);

    // Clouds drift with the wind (from +x).
    this.clouds.forEach((c) => {
      const u = c.userData;
      u.x -= (4 + wind * 1.4) * dt;
      const rel = wrap(u.x - cxc, -3200, 3200);
      c.position.set(cx + rel, u.y + this.camLook.y, u.z + this.camLook.z);
      c.scale.setScalar(u.s);
    });

    // Rain or snow in a box around the camera target.
    const n = this.activeDrops || 0;
    if (n > 0) {
      const vx = -(wind * 4.5);
      const snow = !!L.snow;
      const vy = snow ? -48 : -620;
      const arr = snow ? this.snow.geometry.attributes.position : this.rain.geometry.attributes.position;
      const base0 = this.camLook;
      for (let i = 0; i < this.rainN; i += 1) {
        const d = this.drops[i];
        if (i >= n) {
          if (snow) arr.setXYZ(i, 0, -9999, 0);
          else { arr.setXYZ(i * 2, 0, -9999, 0); arr.setXYZ(i * 2 + 1, 0, -9999, 0); }
          continue;
        }
        d.y += vy * dt * d.s;
        d.x += (snow ? vx * 0.45 + Math.sin(t * 1.7 + d.ph) * 16 : vx) * dt;
        if (d.y < -30) { d.y = rnd(380, 470); d.x = rnd(-420, 420); d.z = rnd(-320, 230); }
        const x = base0.x + wrap(d.x, -420, 420);
        const y = base0.y - 60 + d.y;
        const z = d.z;
        if (snow) arr.setXYZ(i, x, y, z);
        else {
          const k = 0.022;
          arr.setXYZ(i * 2, x, y, z);
          arr.setXYZ(i * 2 + 1, x - vx * k, y - vy * k, z);
        }
      }
      arr.needsUpdate = true;
    }

    // Puffs.
    this.puffs.forEach((p) => {
      if (p.age >= 1) { p.s.visible = false; return; }
      p.age += dt / (p.life || 1.8);
      p.v.multiplyScalar(Math.exp(-dt * 2.2));
      p.p.addScaledVector(p.v, dt);
      p.p.x -= wind * 0.25 * dt;
      p.p.y += 5 * dt;
      p.s.position.copy(p.p);
      p.s.scale.setScalar((2 + p.age * 9) * p.size);
      const fade = p.age < 0.12 ? p.age / 0.12 : (1 - p.age) / 0.88;
      p.s.material.opacity = (p.op ?? 0.55) * fade;
    });

    // Leaves in strong wind.
    const windy = Math.max(this.mood.wind || 0, clamp((wind - 35) / 20, 0, 1));
    this.leaves.forEach((l) => {
      l.m.visible = windy > 0.05;
      if (!l.m.visible) return;
      l.x -= (140 + wind * 5) * l.s * dt;
      if (l.x < -420) { l.x = rnd(420, 700); l.y = rnd(10, 170); l.z = rnd(-220, 170); }
      l.r.x += 6 * dt * l.s;
      l.r.y += 4 * dt;
      l.m.position.set(cx + l.x, this.camLook.y - 60 + l.y + Math.sin(t * 3 + l.x * 0.02) * 12, l.z);
      l.m.rotation.set(l.r.x, l.r.y, l.r.z);
      l.m.scale.setScalar(l.s * 1.4);
    });
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }

  resize(w, h) {
    if (!w || !h) return;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
  }

  dispose() { this.renderer.dispose(); }
}

/* ------------------------------------------------------------------ *
 *  Walking in 3D: a couple out for a walk, hand in hand, over gentle
 *  hills. About a minute and a half per round at full pace: he trips over
 *  a root, a dinosaur chases them (he runs off, she stops and tells it
 *  off until it shrinks and slinks away), they rest on a bench where he
 *  nods off, they take a selfie, and at a beach they sit down in the sand
 *  and watch the boats go by.
 *  When the weather says no, a little comedy plays instead:
 *    storm  his toupee flies away; the wind brings it back, slightly askew
 *    rain   he holds the umbrella over her and gets soaked, then steps
 *           back into a puddle
 *    cold   they huddle and shiver; his nose starts to glow red
 *    heat   he fans her so hard that her ice cream lands in his face
 * ------------------------------------------------------------------ */
const WK = {
  K: 1.32,          // route units per figure unit
  HK: 1.5,          // hills a little higher in 3D
  ZM: -8,           // path centre (where the couple walks)
  FX: 6,            // woman relative to the man: a little ahead ...
  FZ: -26,          // ... and beside him, on his left
  FS: 0.92,         // she is a bit smaller
  DS: 1.15,         // dinosaur size
  BENCH_Z: -62,     // bench seat centre
  BENCH_T0: 2.9,    // time to get to the bench
  BEACH_T0: 2.2,    // time to walk down to the water
  SELFIE_T0: 0.7,
};

class WalkScene3D {
  constructor(canvas) {
    this.speed = 64;
    this.PLAN = [
      { len: 320, v: 1 },
      { ev: 'trip', dur: 3.6 },
      { len: 400, v: 0.85, rise: 30 },
      { ev: 'dino', dur: 13.6 },
      { len: 400, v: 1.05, rise: -30 },
      { ev: 'bench', dur: WK.BENCH_T0 + 11.4 },
      { len: 320, v: 1 },
      { ev: 'balloon', dur: 11.4 },
      { len: 320, v: 1 },
      { ev: 'selfie', dur: WK.SELFIE_T0 + 5.7 },
      { len: 640, v: 1 },
      { ev: 'beach', dur: WK.BEACH_T0 + 15.9 },
      { len: 640, v: 1, gum: true },
    ];
    this.GAG = { wind: 12.5, rain: 12, cold: 11, hot: 11 };
    this.ACT = { wind: 'poppins', rain: 'shower', cold: 'snowball', hot: 'eggbald' };
    this.DINO = {
      x: [[0, -330], [1.6, -150, 1], [2.6, -115, 1], [6.9, -82], [7.5, -68, 1], [8.3, -68], [9.6, -46, 1], [10.55, -46], [12.8, -380, 1]],
      size: [[0, 1], [8.4, 1], [9.6, 0.4, 1], [10.55, 0.4], [12.8, 0.45, 1]],
      man: [[0, 0], [3.1, 0], [6.9, 60], [7.95, 112, 1], [10.55, 112], [12.6, 0, 1], [14, 0]],
    };
    // Where the couple stands during an event: z of their midpoint and the
    // direction they face (degrees, 0 = along the path, 90 = towards the
    // back, -90 = towards the camera).
    const B = WK.BENCH_T0;
    const S = WK.BEACH_T0;
    this.STAGE = {
      bench: {
        z: [[0, WK.ZM], [0.9, WK.ZM], [2.1, -44, 1], [B, -59, 1], [B + 8.7, -59], [B + 10.3, WK.ZM, 1]],
        yaw: [[0, 0], [0.9, 90, 1], [2.1, 90], [B, -90, 1], [B + 10.3, -90], [B + 11.4, 0, 1]],
      },
      beach: {
        z: [[0, WK.ZM], [0.8, WK.ZM], [S, -88, 1], [S + 12.7, -88], [S + 13.5, -88], [S + 15.1, WK.ZM, 1]],
        yaw: [[0, 0], [0.8, 90, 1], [S + 12.7, 90], [S + 13.5, -90, 1], [S + 15.1, -90], [S + 15.9, 0, 1]],
      },
      balloon: {
        z: [[0, WK.ZM]],
        yaw: [[0, 0], [0.7, -35, 1], [10.6, -35], [11.3, 0, 1]],
      },
      selfie: {
        z: [[0, WK.ZM]],
        yaw: [[0, 0], [WK.SELFIE_T0, -70, 1], [WK.SELFIE_T0 + 5, -70], [WK.SELFIE_T0 + 5.7, 0, 1]],
      },
    };
    this._initPlan();

    // Route for the landscape (figure units).
    const K = WK.K;
    const L3 = this.L / K;
    const beachEv = this.events.find((e) => e.ev === 'beach');
    const bc = beachEv.at / K;
    const benchX = this.events.find((e) => e.ev === 'bench').at / K;
    this.route = {
      length: L3,
      height: (x) => (this.terrain(x * K) * WK.HK) / K,
      beach: (x) => clamp((430 - Math.abs(wrap(x - bc, -L3 / 2, L3 / 2))) / 90, 0, 1),
      beachCenter: bc,
      beachHalf: 430,
      shoreZ: -125,
      clear: (x, z) => Math.abs(wrap(x - benchX, -L3 / 2, L3 / 2)) < 70 && z > -110 && z < PATH_Z0 + 1,
    };
    this.world = new World3D(canvas, this.route);
    const W = this.world;

    // The couple. The frame turns around their midpoint.
    this.couple = new L3D.Node();
    W.scene.add(this.couple);
    this.man = new Person3D({ kind: 'man', shirt: '#2A62B8', pants: '#3A4A66', shoes: '#5A3A22', hair: '#5E4E40', toupee: '#4A3426', brow: '#4A3426', sleeves: 'long' });
    this.woman = new Person3D({ kind: 'woman', shirt: '#FF7A1A', pants: SKIN3, legs: 'skin', skirt: '#1F8A5B', shoes: '#C0392B', hair: '#6B3A1E', brow: '#4A2A16', sleeves: 'short', scale: WK.FS });
    this.couple.add(this.man.root);
    this.couple.add(this.woman.root);
    this.manBase = V3(-WK.FX / 2, 0, -WK.FZ / 2);
    this.womanBase = V3(WK.FX / 2, 0, WK.FZ / 2);

    // Props in the world.
    const rootEv = this.events.find((e) => e.ev === 'trip');
    this.periodic(PROPS.root(), rootEv.at / K - WK.FX / 2 + 9, WK.ZM);
    this.periodic(PROPS.bench(), benchX, WK.BENCH_Z);

    // Props that move with the couple.
    this.umbrella = PROPS.umbrella();
    this.umbrella.visible = false;
    this.couple.add(this.umbrella);
    this.puddle = PROPS.puddle();
    this.puddle.visible = false;
    W.scene.add(this.puddle);
    this.ice = PROPS.iceCream();
    this.ice.visible = false;
    W.scene.add(this.ice);
    this.flyScoop = blob('#FF9BB3', 3.1, 2.8, 3.1, { rough: 0.55 });
    this.flyScoop.visible = false;
    W.scene.add(this.flyScoop);
    this.phone = PROPS.phone();
    this.phone.scale.setScalar(1.5);
    this.phone.visible = false;
    W.scene.add(this.phone);
    this.flyToupee = this.man.toupee.clone();
    this.flyToupee.visible = false;
    this.couple.add(this.flyToupee);
    // Cream on his face and the tongue that licks it off.
    this.cream = blob('#FF9BB3', 3.4, 3.0, 4.2, { rough: 0.55, shadow: false });
    this.cream.position.set(8.2, -1.2, 0);
    this.cream.visible = false;
    this.man.head.add(this.cream);
    this.tongue = mesh(capGeo(0.9, 2.2), mat('#E2577A'), false);
    this.tongue.position.set(8.6, -4.6, 0);
    this.tongue.visible = false;
    this.man.head.add(this.tongue);
    this.noseGlow = new L3D.Billboard(L3D.plain({ map: dotTex(), color: '#FF3B30', transparent: true, opacity: 0, depthWrite: false, additive: true }));
    this.noseGlow.position.set(8.6, -0.6, 0);
    this.noseGlow.scale.setScalar(9);
    this.man.head.add(this.noseGlow);
    this.zzz = [0, 1, 2].map(() => {
      const s = textSprite('Z');
      s.visible = false;
      W.scene.add(s);
      return s;
    });
    // Flash of the selfie: a white sheet in front of the camera.
    this.flash = new L3D.Mesh(L3D.sheet(400, 400), L3D.plain({ color: '#FFFFFF', transparent: true, opacity: 0, depthTest: false, depthWrite: false }));
    this.flash.position.set(0, 0, -8);
    this.flash.renderOrder = 999;
    this.flash.visible = false;
    W.camera.add(this.flash);

    this.dino = new Dino3D();
    this.dino.root.visible = false;
    W.scene.add(this.dino.root);
    this.sail = PROPS.sailboat();
    this.motor = PROPS.motorboat();
    this.sail.visible = false;
    this.motor.visible = false;
    W.scene.add(this.sail);
    W.scene.add(this.motor);
    this.drops = new Drops3D(W.scene, 48);
    W.onWrap.push((dx) => this.drops.shift(dx));

    this.look = { cloud: 0.3, rain: 0, snow: false, wind: 6, hot: 0, cold: 0 };
    this.mood = {};
    this.pace = 0;
    this.paceTarget = 0;
    this.t = 0;
    this.cz = WK.ZM;
    this.cyaw = 0;
    this.localSpeed = 0;
    this.lang = 'en';
    this.acts = new Acts3D(this);
    this.extras = new Extras3D(this, { z: -80, r: 230 });
  }

  /** Adds an object to the world at x (and its copies one round away). */
  periodic(obj, x, z) {
    const L3 = this.route.length;
    [-L3, 0, L3].forEach((o, i) => {
      const xx = x + o;
      if (xx < -900 || xx > L3 + 900) return;
      const m = i === 1 ? obj : obj.clone();
      m.position.set(xx, this.world.heightAt(xx, z), z);
      m.traverse((c) => { if (c.isMesh) { c.castShadow = true; c.receiveShadow = true; } });
      this.world.scene.add(m);
    });
  }

  /* ------------------------------ plan ------------------------------ */

  _initPlan() {
    let s = 0;
    let e = 0;
    this.segs = [];
    this.events = [];
    this.PLAN.forEach((g) => {
      if (g.ev) {
        const ev = { ...g, at: s };
        this.events.push(ev);
        if (g.ev === 'dino') {
          // The chase covers ground: it gets a flat stretch of its own.
          let len = 0;
          for (let x = 0; x < g.dur; x += 1 / 240) len += this._dinoSpeed(x) / 240;
          ev.travel = len;
          this.segs.push({ len, v: 1, s0: s, e0: e, s1: s + len });
          s += len;
        }
        return;
      }
      this.segs.push({ ...g, s0: s, e0: e, s1: s + g.len });
      s += g.len;
      e += g.rise || 0;
    });
    this.L = s;
    this.s = 0;
    this.vel = 0;
    this.ev = null;
    this.evT = 0;
    this.done = new Set();
    this.phM = 0;
    this.phF = 0.3;
    this.dPh = 0;
    this.gag = null;
    this.gagT = 0;
    this.wet = 0;
  }

  _seg(s) {
    const q = wrap(s, 0, this.L);
    return this.segs.find((g) => q >= g.s0 && q < g.s1) || this.segs[this.segs.length - 1];
  }

  terrain(s) {
    const q = wrap(s, 0, this.L);
    const g = this._seg(q);
    if (!g.rise) return g.e0;
    return g.e0 + g.rise * ease(clamp((q - g.s0) / g.len, 0, 1));
  }

  /** World speed during the chase: walk, stop, run, stop, walk on. */
  _dinoSpeed(et) {
    const V = this.speed * 0.85;
    const R = this.speed * 2.7;
    const k = (a, b) => ease(clamp((et - a) / (b - a), 0, 1));
    if (et < 0.9) return V;
    if (et < 1.6) return V * (1 - k(0.9, 1.6));
    if (et < 2.6) return 0;
    if (et < 3.1) return R * k(2.6, 3.1);
    if (et < 6.9) return R;
    if (et < 7.5) return R * (1 - k(6.9, 7.5));
    if (et < 12.9) return 0;
    return V * k(12.9, 13.6);
  }

  /** Speed for this frame; slows down into each stop. */
  plan(dt, pace) {
    if (this.ev) {
      const ev = this.ev;
      this.evT += dt;
      if (ev.ev === 'dino') {
        this.vel = this._dinoSpeed(this.evT);
        // Blend from the speed they came with, so nothing jerks.
        if (this.evT < 0.6 && ev.v0 !== undefined) this.vel = lerp(ev.v0, this.vel, ease(this.evT / 0.6));
        this.s = Math.min(ev.at + ev.travel, this.s + this.vel * dt);
      } else this.vel = 0;
      if (this.evT >= ev.dur || pace < 0.02) {
        this.done.add(ev.ev);
        this.ev = null;
      }
      return this.vel;
    }
    const g = this._seg(this.s);
    let vt = g.v * this.speed * pace;
    const next = this.events.find((x) => !this.done.has(x.ev) && x.at >= this.s - 0.5);
    if (next && pace > 0.02) {
      const dp = next.at - this.s;
      // Tripping and the dinosaur happen at full walking speed, the others brake gently.
      if (next.ev !== 'trip' && next.ev !== 'dino' && dp < 120) vt = Math.min(vt, Math.sqrt(2 * 40 * Math.max(0, dp)));
      if (next.ev === 'dino') {
        if (dp <= this.vel * dt) {
          const v = dp / Math.max(dt, 1e-3);
          this.s = next.at; this.ev = next; this.evT = 0; this.ev.v0 = this.vel;
          return v;
        }
      } else if (dp <= Math.max(this.vel * dt, next.ev === 'trip' ? 1.2 : 0.05)) {
        const v = dp / Math.max(dt, 1e-3);
        this.s = next.at; this.vel = 0; this.ev = next; this.evT = 0;
        return v;
      }
    }
    const acc = vt > this.vel ? 40 : 90;
    this.vel += clamp(vt - this.vel, -acc * dt, acc * dt);
    this.s += this.vel * dt;
    if (this.s >= this.L) { this.s -= this.L; this.done.clear(); }
    return this.vel;
  }

  /* ------------------------------ helpers ------------------------------ */

  _arm(P, near, hand, side) {
    if (near) { P.hand = hand; P.elbow = ik(P.shoulder, hand, 14, 13, side); } else { P.hand2 = hand; P.elbow2 = ik(P.shoulder, hand, 14, 13, side); }
  }

  /** Knee that always bends forward. */
  _knee(hip, ankle) {
    const a = ik(hip, ankle, LEG.thigh, LEG.shin, 1);
    const b = ik(hip, ankle, LEG.thigh, LEG.shin, -1);
    const mx = (hip[0] + ankle[0]) / 2;
    return a[0] - mx >= b[0] - mx ? a : b;
  }

  // Between the man's and the woman's side view frames.
  _toF(p) { return [(p[0] - WK.FX) / WK.FS, p[1] / WK.FS]; }
  _fromF(p) { return [WK.FX + p[0] * WK.FS, p[1] * WK.FS]; }
  _zToF(z) { return (z - WK.FZ) / WK.FS; }

  /** Shaking with laughter: shoulders and head bounce, hand to the mouth. */
  _laugh(P, X, t, k, near = true) {
    const b = Math.abs(Math.sin(t * 16)) * 1.4 * k;
    P.shoulder = [P.shoulder[0], P.shoulder[1] + b];
    P.head = [P.head[0] - 0.6 * k, P.head[1] + b * 1.2];
    P.headTilt = lerp(P.headTilt || 0, -10, k);
    if (near) {
      this._arm(P, true, lerpPt(P.hand, [P.head[0] + 6, P.head[1] + 6], k), -1);
      X.handZ = lerp(X.handZ ?? SHO_W + 0.6, 2.5, k);
    }
    this._arm(P, false, lerpPt(P.hand2, [P.shoulder[0] + 7, P.shoulder[1] + 18], k), -1);
    X.hand2Z = lerp(X.hand2Z ?? -(SHO_W + 0.6), -4, k);
    X.eyes = lerp(1, 0.35, k);
  }

  _sit(P, k, lean = -4) {
    const hip = [-2, -24.6];
    const H = lerpPt(P.hip, hip, k);
    const dx = H[0] - P.hip[0];
    const dy = H[1] - P.hip[1];
    P.hip = H;
    P.shoulder = rotAround([P.shoulder[0] + dx, P.shoulder[1] + dy], H, lean * k);
    P.head = rotAround([P.head[0] + dx, P.head[1] + dy], H, lean * k);
    P.ankle = lerpPt(P.ankle, [18, -3], k);
    P.ankle2 = lerpPt(P.ankle2, [14, -3], k);
    P.footAng = lerp(P.footAng || 0, 0, k);
    P.footAng2 = lerp(P.footAng2 || 0, 0, k);
    P.foot = [P.ankle[0], 0];
    P.foot2 = [P.ankle2[0], 0];
    P.knee = this._knee(P.hip, P.ankle);
    P.knee2 = this._knee(P.hip, P.ankle2);
    this._arm(P, true, lerpPt(P.hand, [H[0] + 15, H[1] - 3], k), -1);
    this._arm(P, false, lerpPt(P.hand2, [H[0] + 13, H[1] - 2], k), -1);
  }

  /** Sitting in the sand: knees up, one hand behind on the ground. */
  _sitSand(P, X, k, lean = -8) {
    const kneeUp = (hip, ankle) => {
      const a = ik(hip, ankle, LEG.thigh, LEG.shin, 1);
      const b = ik(hip, ankle, LEG.thigh, LEG.shin, -1);
      return a[1] <= b[1] ? a : b;
    };
    const H = lerpPt(P.hip, [-1, -9.5], k);
    const dx = H[0] - P.hip[0];
    const dy = H[1] - P.hip[1];
    P.hip = H;
    P.shoulder = rotAround([P.shoulder[0] + dx, P.shoulder[1] + dy], H, lean * k);
    P.head = rotAround([P.head[0] + dx, P.head[1] + dy], H, lean * k);
    P.ankle = lerpPt(P.ankle, [25, -3], k);
    P.ankle2 = lerpPt(P.ankle2, [21, -3], k);
    P.footAng = lerp(P.footAng || 0, -14, k);
    P.footAng2 = lerp(P.footAng2 || 0, -14, k);
    P.foot = [P.ankle[0], 0];
    P.foot2 = [P.ankle2[0], 0];
    P.knee = k > 0.5 ? kneeUp(P.hip, P.ankle) : this._knee(P.hip, P.ankle);
    P.knee2 = k > 0.5 ? kneeUp(P.hip, P.ankle2) : this._knee(P.hip, P.ankle2);
    this._arm(P, true, lerpPt(P.hand, [P.knee[0] - 1, P.knee[1] - 1], k), -1);
    this._arm(P, false, lerpPt(P.hand2, [H[0] - 12, -1.5], k), 1);
    X.footZ = lerp(X.footZ ?? HIP_W, HIP_W + 1.5, k);
    X.foot2Z = lerp(X.foot2Z ?? -HIP_W, -HIP_W - 1.5, k);
    X.hand2Z = lerp(X.hand2Z ?? -(SHO_W + 0.6), -SHO_W - 3, k);
  }

  /** Pose from a gait at a given ground speed, with its own phase. */
  _gait(key, run, ground, dt, lean = 0) {
    const g = run ? GAITS.run : GAITS.walk;
    const amp = run ? clamp(0.55 + ground / 160, 0.6, 1.05) : clamp(0.62 + ground / 110, 0.62, 1.0);
    this[key] = (this[key] || 0) + (ground * dt) / strideOf(g, amp);
    return gaitPose(g, this[key], amp, clamp(ground / (run ? 25 : 12), 0, 1), lean);
  }

  /** Head turn (degrees) of a person towards a world point, limited. */
  _lookAt(rig, p, limit = 100) {
    const local = rig.body.worldToLocal(p.clone());
    const hd = rig.head.position;
    return clamp(Math.atan2(-(local.z - hd.z), local.x - hd.x) / RAD, -limit, limit);
  }

  /* ------------------------------ frame ------------------------------ */

  setLook(look, pace, mood) {
    this.look = look;
    this.paceTarget = pace;
    this.mood = mood || {};
    this.world.setLook(look, this.mood);
  }

  /** Single still frame at the final pace, for reduced motion. */
  still() {
    this.pace = this.paceTarget;
    BODY.snap = true;
    this.step(0.016);
    BODY.snap = false;
  }

  step(dt) {
    this.t += dt;
    BODY.dt = dt;
    this.pace += (this.paceTarget - this.pace) * Math.min(1, dt * 1.5);
    this.plan(dt, this.pace);
    this.extras.step(dt, !!this.ev);
    this.gumOn = !!this._seg(this.s).gum && !this.ev;
    this.update(dt);
    const W = this.world;
    W.step(dt, this._frame(), V3(70, 32, 325));
    this.drops.step(dt);
    W.render();
  }

  /**
   * What the camera keeps in the picture: the couple in the middle (the
   * point between the two, also when he runs off), both of them in view,
   * and while the dinosaur matters its head as well.
   */
  _frame() {
    const c = this.couple.position;
    const pm = this.man.root.getWorldPosition(V3());
    const pf = this.woman.root.getWorldPosition(V3());
    const mid = pm.clone().add(pf).multiplyScalar(0.5);
    // Arms and legs reach about 22 units from the body while running.
    let lo = Math.min(pm.x, pf.x) - 22;
    let hi = Math.max(pm.x, pf.x) + 22;
    const d = this.dino.root;
    if (this.ev && this.ev.ev === 'dino') {
      const et = this.evT;
      const D = this.DINO;
      // He runs off fast: also frame where he is a moment later.
      const ahead = keyAt(D.man, et + 0.3) - keyAt(D.man, et);
      hi = Math.max(hi, pm.x + ahead + 22);
      lo = Math.min(lo, pm.x + ahead - 22);
      // The dinosaur's head, from its roar until she has told it off (it
      // turns round at 10.55), also a moment ahead.
      const w = ease(clamp((et - 1.3) / 0.6, 0, 1)) * (1 - ease(clamp((et - 10.0) / 0.55, 0, 1)));
      if (w > 0 && d.visible) {
        const s = d.scale.x * (Math.cos(d.rotation.y) < 0 ? -1 : 1);
        const dx = keyAt(D.x, et + 0.3) - keyAt(D.x, et);
        const hs = [5, 55].flatMap((u) => [d.position.x + u * s, d.position.x + dx + u * s]);
        lo = lerp(lo, Math.min(lo, ...hs), w);
        hi = lerp(hi, Math.max(hi, ...hs), w);
      }
    }
    const k = this.duoView || 0;
    return { x: mid.x, z: mid.z, y: c.y + 50 + 26 * k, lz: lerp(WK.ZM, this.cz, 0.45), lo: lo - 66 * k, hi: hi + 66 * k };
  }

  resize(w, h) { this.world.resize(w, h); }

  /** Draws the current frame again (after a resize while paused). */
  redraw() { this.world.render(); }

  dispose() { this.world.dispose(); }

  update(dt) {
    const t = this.t;
    const W = this.world;
    const look = W.L2 || this.look;
    const ev = this.ev ? this.ev.ev : null;
    const et = this.evT;
    const K = WK.K;
    const XM = {};
    const XF = {};
    let hold = true;
    let mouthM = 'calm';
    let mouthF = 'smile';

    // Stand-still comedy for bad weather.
    const standing = this.vel < 5 && !ev;
    let reason = standing ? moodReason(this.mood) : null;
    // In snow they huddle together instead of fighting over the umbrella.
    if (reason && look.snow) reason = 'cold';
    gagStep(this, reason, dt);
    const gag = this.gag;
    const gt = this.gagT;

    // Where the couple stands and which way they face.
    const st = ev && this.STAGE[ev];
    const pz = this.cz;
    const pyaw = this.cyaw;
    if (st) {
      this.cz = keyAt(st.z, et);
      this.cyaw = keyAt(st.yaw, et);
    } else {
      const k = 1 - Math.exp(-dt * 2.5);
      this.cz += (WK.ZM - this.cz) * k;
      this.cyaw += ((gag ? -35 : 0) - this.cyaw) * k;
    }
    // Stepping speed while they move or turn on the spot.
    const moveSp = dt > 0 ? (Math.abs(this.cz - pz) + Math.abs(this.cyaw - pyaw) * RAD * 13) / dt : 0;
    this.localSpeed += (moveSp - this.localSpeed) * Math.min(1, dt * 10);

    // Base poses: walking at the speed of the path (plus stepping).
    const g = GAITS.walk;
    const ground = this.vel / K + this.localSpeed;
    const ampM = clamp(0.62 + ground / 110, 0.62, 1.0);
    const ampF = clamp(0.62 + ground / 100, 0.62, 1.0);
    this.phM += (ground * dt) / strideOf(g, ampM);
    this.phF += ((ground / WK.FS) * dt) / strideOf(g, ampF);
    const wW = clamp(ground / 12, 0, 1);
    // Uphill they lean forward a little, downhill back.
    const slope = (this.terrain(this.s + 8) - this.terrain(this.s - 8)) * WK.HK;
    const lean = clamp(slope * 0.35, -3, 5);
    const M = gaitPose(g, this.phM, ampM, wW, lean);
    const F = gaitPose(g, this.phF, ampF, wW, lean);

    // ---------- holding hands ----------
    const HZ = (-SHO_W + (WK.FZ + SHO_W * WK.FS)) / 2;
    const handsMeet = (k = 1) => {
      const fsh = this._fromF(F.shoulder);
      const H = [(M.shoulder[0] + fsh[0]) / 2, M.hip[1] - 3 + Math.sin(this.phM * Math.PI * 2) * 1.2 * wW];
      this._arm(M, false, lerpPt(M.hand2, H, k), -1);
      XM.hand2Z = lerp(XM.hand2Z ?? -(SHO_W + 0.6), HZ, k);
      this._arm(F, true, lerpPt(F.hand, this._toF(H), k), -1);
      XF.handZ = lerp(XF.handZ ?? SHO_W + 0.6, this._zToF(HZ), k);
    };
    let holdK = 1;

    // ---------- trip over the root ----------
    if (ev === 'trip') {
      hold = false;
      const k = (x0, x1) => ease(clamp((et - x0) / (x1 - x0), 0, 1));
      const pitch = et < 0.3 ? 30 * k(0, 0.3) : et < 1.1 ? 30 - 8 * Math.sin((et - 0.3) * 9) : 30 * (1 - k(1.1, 1.6));
      // Stumbling steps forward, then feet together again.
      const stepA = et > 0.3 && et < 1.1 ? Math.max(0, Math.sin((et - 0.3) * 11)) * 5 : 0;
      const stepB = et > 0.3 && et < 1.1 ? Math.max(0, -Math.sin((et - 0.3) * 11)) * 5 : 0;
      const fwd = Math.sin(clamp(et / 1.2, 0, 1) * Math.PI) * 7;
      const tk = k(0, 0.25);
      M.hip = [M.hip[0] + fwd, M.hip[1] + 1.5 * k(0, 0.3) * (1 - k(1.1, 1.6))];
      M.ankle = lerpPt(M.ankle, [9 + fwd * 1.4, -3 - stepA], tk);
      M.ankle2 = lerpPt(M.ankle2, [-4 + fwd * 0.8, -3 - stepB], tk);
      M.footAng = lerp(M.footAng, 0, tk); M.footAng2 = lerp(M.footAng2, 0, tk);
      M.foot = [M.ankle[0], 0]; M.foot2 = [M.ankle2[0], 0];
      M.knee = this._knee(M.hip, M.ankle);
      M.knee2 = this._knee(M.hip, M.ankle2);
      M.shoulder = rotAround([M.hip[0] + 1, M.hip[1] - LEG.torso], M.hip, pitch);
      M.head = rotAround([M.hip[0] + 2.2, M.hip[1] - LEG.torso - 10.5], M.hip, pitch);
      // Arms windmill, blended in and out.
      const wm = k(0.2, 0.4) * (1 - k(1.25, 1.5));
      if (wm > 0) {
        const a = -et * 15;
        this._arm(M, true, lerpPt(M.hand, [M.shoulder[0] + Math.cos(a) * 20, M.shoulder[1] + Math.sin(a) * 20], wm), -1);
        this._arm(M, false, lerpPt(M.hand2, [M.shoulder[0] + Math.cos(a + 2.4) * 20, M.shoulder[1] + Math.sin(a + 2.4) * 20], wm), -1);
        XM.handZ = SHO_W + 6 * wm;
        XM.hand2Z = -SHO_W - 6 * wm;
        mouthM = 'open';
      }
      const sc = k(1.55, 1.8) * (1 - k(2.9, 3.2));
      if (sc > 0) {
        // Scratches the back of his head, embarrassed.
        M.headTilt = 10 * sc;
        this._arm(M, true, lerpPt(M.hand, [M.head[0] - 3 + Math.sin(t * 14) * 1.2, M.head[1] - 6], sc), 1);
        XM.handZ = lerp(SHO_W + 0.6, 6, sc);
        mouthM = 'frown';
      }
      if (et < 0.5) mouthF = 'open';
      else if (et < 3.2) { this._laugh(F, XF, t, k(0.5, 0.8) * (1 - k(2.9, 3.3))); mouthF = 'laugh'; }
    }

    // ---------- a dinosaur chases them ----------
    const dWorld = this.vel / K;
    let manOff = 0;
    let manFlip = false;
    let femFlip = false;
    let lookM = false;
    let lookF = false;
    let jump = 0;
    if (ev === 'dino') {
      const D = this.DINO;
      manOff = keyAt(D.man, et);
      const dMan = (keyAt(D.man, et + 0.02) - keyAt(D.man, et - 0.02)) / 0.04;
      manFlip = et > 10.55 && et < 12.6;
      // They keep holding hands until the roar, and take hands again at the end.
      const kk = (a, b) => ease(clamp((et - a) / (b - a), 0, 1));
      holdK = et < 7 ? 1 - kk(1.9, 2.35) : kk(13.1, 13.55);
      hold = holdK > 0.001;
      // They hear it, look back, jump with fright and run.
      jump = Math.sin(clamp((et - 2.25) / 0.35, 0, 1) * Math.PI) * 6;
      const into = ease(clamp((et - 2.6) / 0.3, 0, 1));
      if (et > 2.6 && et < 7.95) Object.assign(M, mixPose(clonePose(M), this._gait('phMr', true, dWorld + dMan, dt), into));
      else if (manFlip) Object.assign(M, this._gait('phMb', false, Math.abs(dMan), dt));
      if (et > 2.6 && et < 7.55) Object.assign(F, mixPose(clonePose(F), this._gait('phFr', true, dWorld / WK.FS, dt), into));
      if (et > 1.9 && et < 2.45) { lookM = true; lookF = true; }
      if (et > 3.6 && et < 4.3) lookM = true;
      if (et > 1.9 && et < 7.95) mouthM = 'open';
      if (et > 1.9 && et < 7.6) mouthF = 'open';
      if (et >= 7.95 && et < 10.55) {
        // He has run on far ahead and peeks back, trembling.
        lookM = true;
        const tr = tremor(t) * 0.5;
        M.shoulder = [M.shoulder[0] + tr, M.shoulder[1] + 1];
        M.head = [M.head[0] + tr, M.head[1] + 1.2];
        M.headTilt = 6;
        this._arm(M, true, [M.head[0] + 6, M.head[1] + 9], -1);
        this._arm(M, false, [M.head[0] + 4, M.head[1] + 10], -1);
        XM.handZ = 3;
        XM.hand2Z = -3;
        mouthM = et < 10 ? 'open' : 'calm';
      }
      if (manFlip) mouthM = 'smile';
      if (et >= 12.6 && et < 13.3) {
        // Back with her, a little embarrassed.
        M.headTilt = 10;
        this._arm(M, true, [M.head[0] - 3 + Math.sin(t * 14) * 1.2, M.head[1] - 6], 1);
        XM.handZ = 6;
        mouthM = 'smile';
      }
      femFlip = et >= 7.6 && et < 10.5;
      if ((et >= 7.7 && et < 8.3) || (et >= 10.5 && et < 13.1)) {
        this._arm(F, true, [F.hip[0] + 6, F.hip[1] - 2], 1);
        this._arm(F, false, [F.hip[0] - 5, F.hip[1] - 2], -1);
        XF.handZ = SHO_W + 1;
        XF.hand2Z = -SHO_W - 1;
        F.headTilt = -6;
        mouthF = 'frown';
      }
      if (et >= 8.3 && et < 10.5) {
        // She tells the dinosaur off, wagging her finger; as it shrinks she
        // looks and points down at it.
        leanPose(F, 6);
        const down = ease(clamp((et - 8.6) / 1.0, 0, 1));
        this._arm(F, true, [F.shoulder[0] + 21 - down * 3, F.shoulder[1] - 5 + down * 13 + Math.sin(t * 14) * 3], -1);
        this._arm(F, false, [F.hip[0] - 5, F.hip[1] - 2], -1);
        XF.handZ = 6;
        XF.hand2Z = -SHO_W - 1;
        F.headTilt = lerp(-10, 14, down);
        mouthF = Math.sin(t * 11) > 0 ? 'open' : 'frown';
      }
      if (et >= 13.3) mouthF = 'smile';
    }
    this._dino(ev === 'dino' ? et : -1, dWorld, dt, t);

    // ---------- bench: sit, he nods off, she pokes him ----------
    let zzz = 0;
    let eyesM = 1;
    if (ev === 'bench') {
      hold = false;
      const e = et - WK.BENCH_T0;
      const k = (x0, x1) => ease(clamp((e - x0) / (x1 - x0), 0, 1));
      const sit = k(0.2, 1.3) * (1 - k(7.6, 8.7));
      this._sit(M, sit);
      this._sit(F, sit);
      const lean2 = k(1.5, 2.4) * (1 - k(5.6, 6.0));
      XF.roll = 13 * lean2 * sit;
      F.headTilt = 6 * lean2;
      if (sit > 0.4) {
        // His arm around her shoulders, blended in as they sit.
        const sh = this._fromF(F.shoulder);
        const a = ease(clamp((sit - 0.4) / 0.5, 0, 1));
        this._arm(M, false, lerpPt(M.hand2, [sh[0] - 1, sh[1] + 2], a), -1);
        XM.hand2Z = lerp(-(SHO_W + 0.6), WK.FZ + SHO_W * WK.FS * 0.4, a);
        mouthF = 'smile';
      }
      if (e > 2.6 && e < 5.6) {
        // Nods off.
        const nod = k(2.6, 3.4);
        M.headTilt = 24 * nod + Math.sin(t * 2) * 3 * nod;
        M.head = [M.head[0] + 1.5 * nod, M.head[1] + 2.5 * nod];
        zzz = nod;
        eyesM = lerp(1, 0.08, nod);
        mouthM = 'open';
      }
      if (e >= 5.2 && e < 5.8) {
        // She pokes him.
        this._arm(F, true, this._toF([M.shoulder[0] + 4, M.shoulder[1] + 6]), -1);
        XF.handZ = this._zToF(-SHO_W + 2);
        mouthF = 'frown';
      }
      if (e >= 5.6 && e < 6.2) {
        // He startles.
        const j = Math.sin(clamp((e - 5.6) / 0.5, 0, 1) * Math.PI);
        M.hip = [M.hip[0], M.hip[1] - 4 * j];
        M.shoulder = [M.shoulder[0], M.shoulder[1] - 5 * j];
        M.head = [M.head[0], M.head[1] - 5 * j];
        M.headTilt = -6;
        mouthM = 'open';
        M.knee = this._knee(M.hip, M.ankle);
        M.knee2 = this._knee(M.hip, M.ankle2);
      }
      if (e >= 6.2 && e < 7.6) mouthF = 'laugh';
    }
    this.zzz.forEach((s, i) => {
      s.visible = zzz > 0.02;
      if (!s.visible) return;
      const hp = this.man.head.localToWorld(V3(2, 10, 0));
      const rise = ((t * 0.6 + i / 3) % 1);
      s.position.set(hp.x + 4 + i * 2 + rise * 6, hp.y + 4 + rise * 16, hp.z + 6);
      s.scale.setScalar(4 + rise * 4);
      s.material.opacity = zzz * Math.sin(rise * Math.PI);
    });

    // ---------- beach: sit in the sand and watch the boats ----------
    const be = ev === 'beach' ? et - WK.BEACH_T0 : -1;
    const bc = this.route.beachCenter;
    const sailX = be >= 0 ? lerp(300, -260, be / 13) : 400;
    const motX = be >= 4 ? lerp(330, -330, clamp((be - 4) / 4.2, 0, 1)) : 450;
    this.sail.visible = ev === 'beach';
    this.motor.visible = ev === 'beach' && be >= 4 && be < 8.4;
    const near = (x) => {
      const cx = this.couple.position.x;
      return cx + wrap(x - cx, -this.route.length / 2, this.route.length / 2);
    };
    this.sail.position.set(near(bc + sailX), SEA_Y + Math.sin(t * 1.4) * 0.8, -440);
    this.sail.rotation.set(Math.sin(t * 1.1) * 0.03, 0, Math.sin(t * 0.9) * 0.04);
    this.motor.position.set(near(bc + motX), SEA_Y + Math.sin(t * 5) * 0.5, -230);
    this.motor.scale.setScalar(1.25);
    this.motor.rotation.set(0, 0, Math.sin(t * 5) * 0.02);
    if (ev === 'beach') {
      hold = false;
      const e = be;
      const k = (a, b) => ease(clamp((e - a) / (b - a), 0, 1));
      const sit = k(0.3, 1.5) * (1 - k(11.4, 12.7));
      this._sitSand(M, XM, sit, -8);
      this._sitSand(F, XF, sit, -8);
      mouthM = 'smile';
      mouthF = 'smile';
      if (e > 1.5 && e < 11.2) {
        // Heads follow the boats.
        const target = this.motor.visible ? this.motor.position : this.sail.position;
        XM.headYaw = this._lookAt(this.man, target, 70) * k(1.5, 2.2);
        XF.headYaw = this._lookAt(this.woman, target, 70) * k(1.5, 2.2);
      }
      if (e > 3.6 && e < 5.2) {
        // He points at the sailboat.
        const pk = k(3.6, 3.9) * (1 - k(4.9, 5.2));
        this._arm(M, true, lerpPt(M.hand, [M.shoulder[0] + 20, M.shoulder[1] - 13], pk), -1);
        XM.handZ = lerp(XM.handZ ?? SHO_W, SHO_W + 8, pk);
        mouthM = 'laugh';
      }
      const lean2 = k(5.0, 5.9) * (1 - k(10.2, 10.8));
      if (lean2 > 0) {
        // She leans her head on his shoulder, his arm around her.
        XF.roll = 14 * lean2;
        XF.headLean = 0;
        F.headTilt = 8 * lean2;
        const sh = this._fromF(F.shoulder);
        this._arm(M, false, lerpPt(M.hand2, [sh[0] - 1, sh[1] + 2], lean2), -1);
        XM.hand2Z = lerp(XM.hand2Z ?? -SHO_W, WK.FZ + SHO_W * WK.FS * 0.4, lean2);
      }
      if (e > 5.9 && e < 7.1) {
        // He waves at the motorboat.
        const wk = k(5.9, 6.1) * (1 - k(6.9, 7.1));
        this._arm(M, true, lerpPt(M.hand, [M.shoulder[0] + 8 + Math.sin(t * 12) * 4, M.shoulder[1] - 20], wk), -1);
        XM.handZ = SHO_W + 4;
        mouthM = 'laugh';
      }
    }

    // ---------- selfie ----------
    let flash = 0;
    let phoneOn = false;
    if (ev === 'selfie') {
      const e = et - WK.SELFIE_T0;
      const k = (x0, x1) => ease(clamp((e - x0) / (x1 - x0), 0, 1));
      const up = k(0.2, 0.9) * (1 - k(4.2, 4.9));
      hold = true;
      // Heads together.
      XM.roll = -9 * up;
      XF.roll = 11 * up;
      M.headTilt = 4 * up;
      F.headTilt = -6 * up;
      const ph = e < 3.1 ? [M.shoulder[0] + 16, M.shoulder[1] - 16] : [M.head[0] + 12, M.head[1] + 8];
      this._arm(M, true, lerpPt(M.hand, ph, up), -1);
      XM.handZ = lerp(SHO_W + 0.6, 2, up);
      phoneOn = up > 0.3;
      if (e > 2.4 && e < 2.7) flash = 1 - (e - 2.4) / 0.3;
      mouthM = e > 1 && e < 3 ? 'smile' : 'calm';
      mouthF = e > 1 && e < 3 ? 'laugh' : 'smile';
    }

    // ---------- weather comedy ----------
    // Storm: the toupee.
    let toupeeOn = true;
    let tpFly = null;
    let toupeeRot = 0;
    if (gag === 'wind') {
      hold = false;
      const k = (x0, x1) => ease(clamp((gt - x0) / (x1 - x0), 0, 1));
      const gst = 0.5 + 0.5 * wobble(t * 1.1, 1);
      M.shoulder = rotAround(M.shoulder, M.hip, 6 + 5 * gst);
      M.head = rotAround(M.head, M.hip, 6 + 5 * gst);
      F.shoulder = rotAround(F.shoulder, F.hip, 6 + 5 * gst);
      F.head = rotAround(F.head, F.hip, 6 + 5 * gst);
      if (gt < 2.4) toupeeRot = -Math.abs(Math.sin(t * 9)) * 30 * (gt / 2.4);
      if (gt >= 2.4) toupeeOn = false;
      if (gt >= 2.4 && gt < 4.4) {
        const f = (gt - 2.4) / 2;
        tpFly = [M.head[0] - f * f * 300, M.head[1] - 10 - f * 70 + Math.sin(f * 12) * 6, -f * 900];
      }
      if (gt >= 2.5 && gt < 8.6) {
        // Both hands on the bald head.
        const hk = k(2.5, 2.8) * (1 - k(8.4, 8.6));
        const h = [M.head[0] + 1, M.head[1] - 9];
        this._arm(M, true, lerpPt(M.hand, [h[0] + 3, h[1]], hk), -1);
        this._arm(M, false, lerpPt(M.hand2, [h[0] - 3, h[1]], hk), 1);
        XM.handZ = lerp(SHO_W, 4, hk);
        XM.hand2Z = lerp(-SHO_W, -4, hk);
        M.headTilt = 12;
        mouthM = gt < 3.2 ? 'open' : 'frown';
      }
      if (gt > 2.7 && gt < 6.5) { this._laugh(F, XF, t, k(2.7, 3.0) * (1 - k(6.2, 6.5))); mouthF = 'laugh'; }
      if (gt >= 6.8 && gt < 8.6) {
        // The wind turns and blows it back.
        const f = (gt - 6.8) / 1.8;
        tpFly = [lerp(-240, M.head[0] + 0.5, ease(f)), lerp(-120, M.head[1] - 1, f) - Math.sin(f * Math.PI) * 40, (1 - f) * 720 + 24];
      }
      if (gt >= 8.6) { toupeeOn = true; toupeeRot = gt < 9.6 ? 24 : 24 * (1 - k(9.6, 10.4)); }
      if (gt >= 8.6 && gt < 9.4) { M.headTilt = -8; mouthM = 'open'; }
      if (gt >= 9.5 && gt < 10.4) { this._arm(M, true, [M.head[0] + 2, M.head[1] - 9], -1); XM.handZ = 4; mouthM = 'smile'; }
      if (gt >= 8.6 && gt < 9.8) mouthF = 'laugh';
    }
    this.man.toupee.visible = toupeeOn;
    this.man.toupee.rotation.z = -0.12 - toupeeRot * RAD;
    this.flyToupee.visible = !!tpFly;
    if (tpFly) {
      const mb = this.manBase;
      this.flyToupee.position.set(mb.x + tpFly[0], -tpFly[1], mb.z + Math.sin(tpFly[2] * 0.01) * 6);
      this.flyToupee.rotation.set(tpFly[2] * RAD * 0.3, 0, -tpFly[2] * RAD);
    }

    // Rain: the gentleman and the puddle.
    let umb = null;
    let soaked = gag === 'rain2' ? 1 : 0;
    this.puddle.visible = gag === 'rain';
    if (gag === 'rain') {
      hold = false;
      const k = (x0, x1) => ease(clamp((gt - x0) / (x1 - x0), 0, 1));
      // Umbrella over her; tilted to himself for a moment.
      const self = k(4.4, 5.2) * (1 - k(6.2, 6.6));
      const hand = [M.shoulder[0] + 9 - 3 * self, M.shoulder[1] - 3 - 5 * self];
      this._arm(M, false, hand, -1);
      XM.hand2Z = lerp(-17, -6, self);
      umb = { hand, z: XM.hand2Z, tilt: lerp(18, -12, self), far: true };
      soaked = 1 - self;
      F.headTilt = 4;
      mouthM = self > 0.5 ? 'smile' : 'frown';
      mouthF = self > 0.5 ? 'frown' : 'smile';
      if (self > 0.3) {
        // Arms crossed, cross look.
        this._arm(F, true, [F.shoulder[0] + 5, F.shoulder[1] + 9], -1);
        this._arm(F, false, [F.shoulder[0] + 5, F.shoulder[1] + 10], -1);
        XF.handZ = -3;
        XF.hand2Z = 3;
        F.headTilt = -8;
      }
      if (gt >= 7 && gt < 9.8) {
        // Steps back into the puddle, then shakes his foot.
        const back = k(7, 7.5);
        M.ankle = [M.ankle[0] - 11 * back, M.ankle[1]];
        M.foot = [M.ankle[0], 0];
        if (gt > 7.5 && !this.splashed) {
          this.splashed = true;
          const at = this.man.toWorld([M.ankle[0], 0], HIP_W);
          for (let i = 0; i < 16; i += 1) this.drops.emit(at, V3(rnd(-60, 60), rnd(60, 130), rnd(-60, 60)), rnd(0.5, 0.8), rnd(0.8, 1.3), at.y);
        }
        if (gt > 8.0) {
          const sh = Math.sin(t * 22) * 2;
          M.ankle = [M.ankle[0] + sh, -3 - 5 * Math.sin(clamp((gt - 8) / 1.8, 0, 1) * Math.PI)];
          M.footAng = 10 + sh * 4;
        }
        M.knee = this._knee(M.hip, M.ankle);
        mouthM = 'open';
        if (gt > 8.0) mouthF = 'laugh';
      }
      if (gt < 7) this.splashed = false;
      const pa = this.man.toWorld([-12, 0], HIP_W + 2);
      this.puddle.position.set(pa.x, this.world.heightAt(pa.x, pa.z) + 0.5, pa.z);
    } else if (look.rain > 0 && !look.snow && ev !== 'bench' && ev !== 'trip' && ev !== 'dino' && ev !== 'beach' && ev !== 'balloon' && !(gag && gag.endsWith('2'))) {
      // Light rain on the way: he holds the umbrella over both of them,
      // she holds on to his arm.
      const hand = [M.shoulder[0] + 7, M.shoulder[1] + 3];
      this._arm(M, false, hand, -1);
      XM.hand2Z = -12;
      umb = { hand, z: -12, tilt: 4 + Math.sin(t * 3) * 2 + clamp(look.wind, 0, 40) * 0.15, far: true };
      hold = false;
      this._arm(F, true, this._toF([M.elbow2[0] + 1, M.elbow2[1] + 2]), -1);
      XF.handZ = this._zToF(-SHO_W - 2);
    }

    // Cold: huddled together, his nose starts to glow.
    let nose = 0;
    if (gag === 'cold') {
      hold = false;
      const k = (x0, x1) => ease(clamp((gt - x0) / (x1 - x0), 0, 1));
      const tr = tremor(t) * 0.5;
      const tr2 = tremor(t, 3) * 0.5;
      M.shoulder = [M.shoulder[0] + tr, M.shoulder[1] - 1 + tr2];
      M.head = [M.head[0] + tr * 0.6, M.head[1] + 1.6];
      F.shoulder = [F.shoulder[0] + tr2, F.shoulder[1] - 1];
      F.head = [F.head[0] + tr2 * 0.6, F.head[1] + 1.2];
      XF.roll = 12;
      XM.roll = -5;
      F.headTilt = 6;
      M.headTilt = 8;
      // His arm around her, she hugs herself.
      const sh = this._fromF(F.shoulder);
      this._arm(M, false, [sh[0] - 1, sh[1] + 2], -1);
      XM.hand2Z = WK.FZ + SHO_W * WK.FS * 0.4;
      if (look.rain > 0) {
        // Snow: he keeps the umbrella over both of them.
        const hand = [M.shoulder[0] + 10, M.shoulder[1] - 4];
        this._arm(M, true, hand, -1);
        XM.handZ = SHO_W - 4;
        umb = { hand, z: SHO_W - 4, tilt: 16 + tremor(t) * 1.5, far: false };
      } else {
        this._arm(M, true, [M.shoulder[0] + 4, M.shoulder[1] + 9 + Math.sin(t * 5.6) * 2], 1);
        XM.handZ = 0;
      }
      this._arm(F, false, [F.shoulder[0] + 5, F.shoulder[1] + 9], -1);
      this._arm(F, true, [F.shoulder[0] + 5, F.shoulder[1] + 8 + Math.sin(t * 5.6 + 1) * 2], -1);
      XF.handZ = -3;
      XF.hand2Z = 3;
      nose = k(2.5, 4.5);
      if (gt > 5.2 && gt < 7.6) {
        // She notices and points at his nose.
        const pk = k(5.2, 5.5) * (1 - k(7.3, 7.6));
        const np = this.man.head.localToWorld(V3(10, -0.6, 0));
        const nl = this.woman.body.worldToLocal(np.clone());
        this._arm(F, true, lerpPt(F.hand, [nl.x - 3, -nl.y + 1], pk), -1);
        XF.handZ = lerp(XF.handZ, nl.z - 2, pk);
        F.headTilt = -6;
        mouthF = 'laugh';
      }
      if (gt > 7.6 && gt < 9.2) { this._laugh(F, XF, t, 1, false); mouthF = 'laugh'; }
      mouthM = gt > 6 ? 'frown' : 'calm';
    }
    this.man.redNose.visible = nose > 0.02;
    this.man.redNose.scale.setScalar(1.9 * (0.6 + 0.4 * nose));
    this.man.redNose.material.emissiveIntensity = 0.4 + nose * 0.6 + Math.sin(t * 4) * 0.2 * nose;
    this.noseGlow.material.opacity = nose * (0.35 + 0.2 * Math.sin(t * 4));

    // Umbrella placement.
    this.umbrella.visible = !!umb;
    if (umb) {
      const mb = this.manBase;
      this.umbrella.position.set(mb.x + manOff + umb.hand[0], -umb.hand[1], mb.z + umb.z);
      // Tilt towards her (-z) or himself.
      this.umbrella.rotation.set(-umb.tilt * RAD, 0, -6 * RAD);
    }
    this.wet = lerp(this.wet, soaked, Math.min(1, dt * (soaked ? 3 : 0.3)));
    this.man.setWet(this.wet);
    if (this.wet > 0.3 && Math.random() < dt * 10 * this.wet) {
      const p = this.man.toWorld([M.shoulder[0] + rnd(-4, 6), M.shoulder[1] + rnd(0, 20)], rnd(-6, 6));
      this.drops.emit(p, V3(rnd(-3, 3), 0, rnd(-3, 3)), 0.7, 0.8, this.world.heightAt(p.x, p.z));
    }

    // Heat: ice cream, fanning, splat.
    let ice = false;
    let scoopOn = false;
    let cream = 0;
    let tongue = false;
    this.flyScoop.visible = false;
    if (gag === 'hot') {
      hold = false;
      const k = (x0, x1) => ease(clamp((gt - x0) / (x1 - x0), 0, 1));
      ice = true;
      // She holds the cone near her mouth and licks.
      const lick = gt < 4.4 ? Math.max(0, Math.sin(t * 3)) : 0;
      this._arm(F, true, [F.head[0] + 9 - lick * 1.5, F.head[1] + 11 - lick * 2], -1);
      XF.handZ = 2;
      F.headTilt = 4 + lick * 6;
      scoopOn = gt < 4.6;
      // He fans her, faster and faster.
      const speed = gt < 3 ? 9 : 9 + (gt - 3) * 14;
      const fan = gt < 4.8 ? Math.sin(t * Math.min(speed, 30)) * 6 : 0;
      this._arm(M, false, [M.shoulder[0] + 12, M.shoulder[1] - 6 + fan], -1);
      XM.hand2Z = -18;
      mouthM = 'smile';
      if (gt >= 4.6 && gt < 5.1) {
        // The scoop flies off the cone into his face.
        const f = (gt - 4.6) / 0.5;
        const from = this.ice.userData.scoop.getWorldPosition(V3());
        const to = this.man.head.localToWorld(V3(9, -1, 0));
        this.flyScoop.visible = true;
        this.flyScoop.position.lerpVectors(from, to, f);
        this.flyScoop.position.y += Math.sin(f * Math.PI) * 12;
      }
      if (gt >= 5.1) cream = 1 - k(8.4, 9.4);
      if (gt >= 5.1 && gt < 6.0) mouthM = 'open';
      if (gt >= 6.0 && gt < 8.0) { tongue = true; mouthM = 'calm'; }
      if (gt >= 8.0 && gt < 9.4) { this._arm(M, true, [M.head[0] + 8 + Math.sin(t * 12) * 3, M.head[1] + 2], -1); XM.handZ = 3; }
      if (gt >= 5.2 && gt < 8.4) mouthF = 'laugh';
      if (gt >= 9.4) mouthF = 'frown';
    }
    this.cream.visible = cream > 0.02;
    this.cream.scale.set(3.4 * cream, 3.0 * cream, 4.2 * cream);
    this.tongue.visible = tongue;
    if (tongue) this.tongue.rotation.set(Math.sin(t * 9) * 0.5, 0, -0.6);

    // ---------- second comedies, balloons, chewing gum ----------
    const duo = this.acts.duo(this, gag, gt, ev, et, dt, M, F, XM, XF);
    this.duoView = duo ? duo.view : 0;
    if (duo) {
      if (gag || ev) hold = false;
      if (duo.m) mouthM = duo.m;
      if (duo.f) mouthF = duo.f;
      this.man.toupee.visible = duo.toupee && !duo.bare;
    }

    // ---------- holding hands, smoothly ----------
    const holdTarget = hold ? holdK : 0;
    this.holdW = this.holdW === undefined ? holdTarget : this.holdW + clamp(holdTarget - this.holdW, -dt / 0.35, dt / 0.35);
    if (this.holdW > 0.001) handsMeet(this.holdW);

    // ---------- placing everything ----------
    // Couple frame: their midpoint on the path (or off it during a scene).
    const x3 = this.s / K;
    // On the path the ground is the path; off it (bench, beach) the terrain.
    const cy = W.heightAt(x3, this.cz);
    this.couple.position.set(x3, cy, this.cz);
    this.couple.rotation.y = this.cyaw * RAD;
    const yAt = (lx) => W.heightAt(x3 + lx, this.cz) - cy;
    const mb = this.manBase;
    const wb = this.womanBase;
    this.man.root.position.set(mb.x + manOff, yAt(mb.x + manOff) + jump, mb.z);
    this.man.root.rotation.y = manFlip ? Math.PI : 0;
    this.woman.root.position.set(wb.x, yAt(wb.x) + jump, wb.z);
    this.woman.root.rotation.y = femFlip ? Math.PI : 0;

    // Looking back over the shoulder.
    if (lookM) XM.headYaw = -115;
    if (lookF) XF.headYaw = -115;
    // Ponytail swings with the steps and blows in the wind.
    if (this.woman.pony) {
      this.woman.pony.rotation.z = -(Math.sin(this.phF * Math.PI * 4) * 6 * wW - (gag === 'wind' ? 25 + Math.sin(t * 9) * 8 : 0)) * RAD;
      this.woman.pony.rotation.x = Math.sin(this.phF * Math.PI * 2) * 0.12 * wW;
    }
    const face = (rig, m) => {
      rig.setMouth(m);
      if (m === 'frown') rig.setBrows(-0.3, 0.35);
      else if (m === 'open') rig.setBrows(0.9, 0);
      else if (m === 'laugh') rig.setBrows(0.5, -0.1);
      else rig.setBrows(0, 0);
    };
    face(this.man, mouthM);
    face(this.woman, mouthF);
    this.man.setEyes(XM.eyes ?? (mouthM === 'laugh' ? 0.4 : eyesM));
    this.woman.setEyes(XF.eyes ?? (mouthF === 'laugh' ? 0.4 : 1));
    this.man.apply(M, XM);
    this.woman.apply(F, XF);
    this.woman.root.rotation.z = duo ? duo.tilt : 0;
    if (duo) {
      this.man.root.position.add(V3(...duo.man));
      this.woman.root.position.add(V3(...duo.wom));
    }
    this.acts.done(this.acts.c ? this.acts.c.rig : this.man);
    if (duo) duo.after.forEach((f) => f());
    if (umb) {
      const uh = umb.far ? M.hand2 : M.hand;
      this.umbrella.position.set(this.manBase.x + manOff + uh[0], -uh[1], this.manBase.z + (umb.far ? XM.hand2Z : XM.handZ));
    }
    if (XM.roll) this._rollTorso(this.man, XM.roll);
    if (XF.roll) this._rollTorso(this.woman, XF.roll);

    // Things held in hands.
    this.phone.visible = phoneOn;
    if (phoneOn) {
      this.phone.position.copy(this.man.arm.n.hand.getWorldPosition(V3()));
      this.phone.quaternion.copy(this.couple.quaternion);
      this.phone.quaternion.multiply(new L3D.Quat().setFromAxisAngle(V3(0, 0, 1), ev === 'selfie' && et - WK.SELFIE_T0 < 3.1 ? 0.35 : -0.2));
    }
    const fl = flash > 0;
    this.flash.visible = fl;
    this.flash.material.opacity = flash * 0.55;
    this.ice.visible = ice;
    if (ice) {
      this.ice.position.copy(this.woman.arm.n.hand.getWorldPosition(V3()));
      this.ice.position.y += 1;
      this.ice.quaternion.copy(this.couple.quaternion);
      this.ice.quaternion.multiply(new L3D.Quat().setFromAxisAngle(V3(0, 0, 1), -0.15));
      this.ice.scale.setScalar(WK.FS);
      this.ice.userData.scoop.visible = scoopOn;
    }

    // Cheeks: rosy in the cold, flushed in the heat.
    const blush = Math.max(look.cold || 0, (this.mood.hot || 0) * 0.8, (this.mood.cold || 0) * 0.8);
    this.man.setBlush(blush);
    this.woman.setBlush(blush);

    // Breath clouds in the cold, sweat in the heat.
    const coldness = Math.max(look.cold || 0, this.mood.cold || 0);
    const breath = (t % 3.2) / 3.2;
    this.breathT = (this.breathT || 0) - dt;
    if (coldness > 0.05 && breath < 0.3 && this.breathT <= 0) {
      [this.man, this.woman].forEach((rig, i) => {
        const b2 = ((t + i * 1.3) % 3.2) / 3.2;
        if (b2 > 0.3) return;
        const at = rig.head.localToWorld(V3(10.5, -3.4, 0));
        const dir = rig.head.localToWorld(V3(30, -4, 0)).sub(at).normalize();
        this.world.puff(at, dir.multiplyScalar(22), 0.9, 1.9, coldness * 0.55);
      });
      this.breathT = 0.12;
    }
    const hot = this.mood.hot || 0;
    this.sweatT = (this.sweatT ?? 0.6) - dt;
    if (hot > 0 && this.sweatT <= 0) {
      const rig = Math.random() < 0.5 ? this.man : this.woman;
      const at = rig.head.localToWorld(V3(6.5, 3, rnd(-5, 5)));
      this.drops.emit(at, V3(0, -4, 0), 1.2, 0.7, at.y - 30);
      this.sweatT = (hot >= 1 ? 1.1 : 2.8) * rnd(0.7, 1.3);
    }
  }

  _rollTorso(rig, deg) {
    // Tilt the whole upper body around the hip, towards +z for positive.
    const r = deg * RAD;
    const hip = rig.torso.position.clone();
    const rotP = (o) => {
      const p = o.position.clone().sub(hip);
      const y = p.y * Math.cos(r) - p.z * Math.sin(r);
      const z = p.y * Math.sin(r) + p.z * Math.cos(r);
      o.position.set(p.x, y, z).add(hip);
    };
    const q = new L3D.Quat().setFromAxisAngle(V3(1, 0, 0), r);
    rig.torso.quaternion.premultiply(q);
    [rig.neck, rig.head, rig.arm.n.upper, rig.arm.n.fore, rig.arm.n.hand, rig.arm.f.upper, rig.arm.f.fore, rig.arm.f.hand].forEach((o) => {
      rotP(o);
      if (o !== rig.head) o.quaternion.premultiply(q);
    });
    ['n', 'f'].forEach((s) => { if (rig.arm[s].sleeve) { rotP(rig.arm[s].sleeve); rig.arm[s].sleeve.quaternion.premultiply(q); } });
    rig.head.rotation.x += r * 0.6;
  }

  /** The dinosaur: stomping legs, roaring jaw, and later a very guilty look. */
  _dino(et, dWorld, dt, t) {
    const d = this.dino;
    if (et < 0 || et > 12.9) { d.root.visible = false; return; }
    const D = this.DINO;
    const k = (a, b) => ease(clamp((et - a) / (b - a), 0, 1));
    const x = keyAt(D.x, et);
    const vx = (keyAt(D.x, et + 0.02) - keyAt(D.x, et - 0.02)) / 0.04;
    const flip = et > 10.55;
    const sc = keyAt(D.size, et) * WK.DS;
    const ground = Math.max(0, ((vx + dWorld) * (flip ? -1 : 1)) / sc);
    const moving = ground > 2;
    const A = moving ? clamp(6 + ground * 0.08, 6, 18) : 0;
    this.dPh += (ground * dt) / (4 * Math.max(A, 6));

    const o = { t, lean: 0, head: 0, jaw: 0, tail: Math.sin(t * 5) * 4, arm: 0, brow: 'angry', pupil: 2, roar: 0, tear: -1 };
    if (et < 1.6) { o.lean = 6; o.head = -4; o.jaw = 4; } else if (et < 2.6) {
      o.lean = -8 * k(1.6, 1.9);
      o.head = -18 * k(1.6, 1.9) + Math.sin(t * 40) * 2;
      o.jaw = 28 * k(1.6, 1.85) * (1 - k(2.4, 2.6));
      o.roar = o.jaw > 8 ? 0.6 + 0.4 * Math.sin(t * 30) : 0;
      o.tail = 10;
    } else if (et < 6.9) {
      o.lean = 8;
      o.head = -4 + Math.sin(t * 6) * 3;
      o.jaw = 6 + Math.max(0, Math.sin(t * 7)) * 18;
      o.tail = Math.sin(t * 6) * 6;
      o.arm = Math.sin(t * 14) * 25;
    } else if (et < 8.3) {
      // Skids to a stop right in front of her, surprised.
      o.lean = et < 7.6 ? -14 : -6;
      o.head = -7;
      o.jaw = et < 7.6 ? 4 : 0;
      o.tail = 6;
      o.brow = 'surprised';
      o.pupil = et < 7.6 ? 2 : 1.3;
    } else {
      const f = k(8.3, 8.9);
      o.lean = flip ? 10 : 6 * f;
      o.head = flip ? 6 : 16 * f;
      o.tail = flip ? -10 + Math.sin(t * 10) * 4 : -16 * f;
      o.arm = 30 * f;
      o.brow = 'sad';
      if (et > 9.2 && !flip) o.tear = ((et - 9.2) / 0.7) % 1;
    }
    const bob = moving ? Math.abs(Math.sin(this.dPh * Math.PI * 2)) * 2.5 * (A / 18) : 0;
    o.bob = bob;
    const footAt = (q) => {
      const p = wrap(q, 0, 1);
      if (p < 0.5) return [A - 4 * A * p, 0];
      const f = (p - 0.5) / 0.5;
      return [-A + 2 * A * ease(f), -A * 0.7 * Math.sin(f * Math.PI)];
    };
    const leg = (hip, q) => {
      const f = footAt(q);
      const ankle = [hip[0] + f[0], f[1] - 3];
      const ka = ik(hip, ankle, 19, 20, 1);
      const kb = ik(hip, ankle, 19, 20, -1);
      const knee = ka[0] >= kb[0] ? ka : kb;
      return [hip, knee, ankle, f[1] < 0 ? clamp(-f[1] * 2, 0, 25) : 0];
    };
    o.legs = { far: leg([4, -38 - bob], this.dPh + 0.5), near: leg([-2, -38 - bob], this.dPh) };
    d.pose(o);
    d.root.visible = true;
    // Place it in the world, on the path behind the couple.
    const L3 = this.route.length;
    const cx = this.s / WK.K + this.manBase.x;
    const wx = cx + x;
    d.root.position.set(wx, this.route.height(wrap(wx, 0, L3)), WK.ZM + 2);
    d.root.rotation.y = flip ? Math.PI : 0;
    d.root.scale.setScalar(sc);
    // Dust when it skids to a stop.
    if (et > 6.95 && et < 7.6 && Math.random() < dt * 30) {
      const fp = d.root.localToWorld(V3(rnd(-6, 10), 2, rnd(-10, 10)));
      this.world.puff(fp, V3(rnd(-30, -5), rnd(4, 14), rnd(-8, 8)), 1.6, 1.1, 0.7, '#B7A487');
    }
  }
}

/* ------------------------------------------------------------------ *
 *  Cycling in 3D: a ride with changing scenes, about 45 seconds at full
 *  pace: cruising (a bird lands on the helmet), a sprint out of the
 *  saddle (the bird flies off), a climb, a fast tucked descent, a stop
 *  for a drink, a wheelie and an easy ride on.
 *  When the weather says no, a little comedy plays instead:
 *    storm  the helmet blows away, then rider and bike fly off; he
 *           pushes the bike back in against the wind
 *    rain   a car drives through the puddle and soaks him; he shakes
 *           himself dry like a dog
 *    cold   an icicle grows on his nose until he sneezes it off
 *    heat   a puddle of sweat grows; he pours his bottle over his head
 *
 *  Bike and rider are posed in "bike units" in the side view (as in the
 *  2D scene): rear axle at (-30, 0), front axle at (38, 0), ground at
 *  y = 21. One bike unit is 0.8 figure units.
 * ------------------------------------------------------------------ */
const BK = {
  PS: 1.25,          // rider size in bike units
  BU: 0.8,           // figure units per bike unit
  KX: 1.54,          // world units per plan unit along the road
  KH: 2.2,           // hills
  LANE: 0,           // the bike rides here (z)
  ROAD_Z0: -150,
  ROAD_Z1: 40,
};

/** The bicycle, in bike units with y up (2D y flipped), ground at y = -21. */
class Bicycle3D {
  constructor() {
    this.root = new L3D.Node();
    const P = (x, y, z = 0) => V3(x, -y, z);
    this.frameM = mat('#FF7A1A', { unique: true, rough: 0.35, metal: 0.25 });
    this.frameColor = new L3D.Color('#FF7A1A');
    const R = P(-30, 0);
    const BB = P(0, 4);
    const S = P(-8, -34);
    const HT = P(30, -31);
    const HB = P(33, -22);
    const F = P(38, 0);
    const tubes = [
      tubeGeo(BB, S, 1.7), tubeGeo(S, HT, 1.6), tubeGeo(BB, HB, 1.9), tubeGeo(HT, HB, 2.0),
      tubeGeo(V3(R.x, R.y, 3), V3(BB.x, BB.y, 2), 1.1), tubeGeo(V3(R.x, R.y, -3), V3(BB.x, BB.y, -2), 1.1),
      tubeGeo(V3(R.x, R.y, 3), V3(S.x, S.y, 1), 1.0), tubeGeo(V3(R.x, R.y, -3), V3(S.x, S.y, -1), 1.0),
      tubeGeo(V3(HB.x, HB.y, 2.6), V3(F.x, F.y, 3.2), 1.2), tubeGeo(V3(HB.x, HB.y, -2.6), V3(F.x, F.y, -3.2), 1.2),
    ];
    const frame = mesh(mergeGeos(tubes), this.frameM);
    this.root.add(frame);
    const metal = mat('#A9B8C9', { rough: 0.3, metal: 0.6 });
    const dark = mat('#11161D', { rough: 0.6 });
    // Seat post and saddle.
    this.root.add(mesh(tubeGeo(S, P(-9, -39.5), 1.1), metal));
    const saddle = mesh(geo('saddle', () => {
      const g = L3D.ball(1, 16, 8);
      g.scale(8, 1.6, 3.4);
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i += 1) if (p.getX(i) > 2) p.setZ(i, p.getZ(i) * (1 - (p.getX(i) - 2) / 9));
      g.smoothNormals();
      return g;
    }), dark);
    saddle.position.copy(P(-10, -41));
    this.root.add(saddle);
    // Stem and handlebar with drops.
    this.root.add(mesh(mergeGeos([tubeGeo(HT, P(32, -38), 1.1), tubeGeo(P(32, -38), P(37, -38), 1.1),
      tubeGeo(P(37, -38, -10), P(37, -38, 10), 1.1)]), metal));
    [10, -10].forEach((z) => {
      const d = mesh(geo('drop', () => {
        const t = L3D.ring(3.4, 1.1, 6, 10, Math.PI);
        t.rotateZ(-Math.PI / 2);
        return t;
      }), dark);
      d.position.copy(P(37, -34.6, z));
      this.root.add(d);
    });
    // Wheels.
    this.wheels = [R, F].map((c) => {
      const w = new L3D.Node();
      w.position.copy(c);
      const tire = mesh(geo('tire', () => L3D.ring(19.6, 1.9, 8, 40)), mat('#15191F', { rough: 0.85 }));
      const rim = mesh(geo('rim', () => L3D.ring(18.1, 0.7, 6, 40)), metal);
      const spokes = mesh(geo('spokes', () => {
        const list = [];
        for (let i = 0; i < 16; i += 1) {
          const a = (i / 16) * Math.PI * 2;
          const z = i % 2 ? 1.6 : -1.6;
          list.push(tubeGeo(V3(0, 0, z), V3(Math.cos(a) * 18, Math.sin(a) * 18, 0), 0.22, 4));
        }
        return mergeGeos(list);
      }), mat('#C3D0E0', { rough: 0.4, metal: 0.5 }), false);
      const hub = mesh(geo('hub', () => {
        const h = L3D.tube(2.2, 2.2, 5, 10);
        h.rotateX(Math.PI / 2);
        return h;
      }), metal);
      w.add(tire);
      w.add(rim);
      w.add(spokes);
      w.add(hub);
      this.root.add(w);
      return w;
    });
    // Chainring, chain, cranks and pedals.
    const ring = mesh(geo('chainring', () => L3D.ring(6, 0.8, 6, 24)), metal);
    ring.position.copy(P(0, 4, 3.6));
    this.root.add(ring);
    this.root.add(mesh(mergeGeos([tubeGeo(P(0, -2, 3.4), P(-30, -3, 3.4), 0.5, 4), tubeGeo(P(0, 10, 3.4), P(-30, 3, 3.4), 0.5, 4)]), dark, false));
    this.cranks = [5.6, -5.6].map((z) => {
      const c = mesh(geo('crank', () => {
        const g = L3D.box(1, 2, 1.4);
        g.translate(0.5, 0, 0);
        return g;
      }), metal);
      c.position.copy(P(0, 4, z));
      this.root.add(c);
      const pedal = mesh(geo('pedal', () => L3D.box(5, 1.4, 4.6)), dark);
      this.root.add(pedal);
      return { c, pedal, z };
    });
    // Bottle cage and the bottle in it.
    this.bottle = Bicycle3D.bottle();
    this.bottle.position.copy(P(16, -8, 0));
    this.bottle.rotation.z = -52 * RAD;
    this.root.add(this.bottle);
    this.root.traverse((m) => { if (m.isMesh) m.castShadow = true; });
  }

  /** Green bottle with a white band and black cap; origin at its middle. */
  static bottle() {
    const g = new L3D.Node();
    const body = mesh(geo('bottle', () => {
      const c = L3D.tube(3.2, 3.2, 15, 14);
      c.translate(0, -0.5, 0);
      return c;
    }), mat('#22E07A', { rough: 0.35 }));
    const band = mesh(geo('bottle-b', () => L3D.tube(3.3, 3.3, 4, 14)), mat('#E8EDF4', { rough: 0.5 }));
    band.position.y = 1;
    const cap = mesh(geo('bottle-c', () => L3D.tube(2, 2.2, 3.4, 10)), mat('#0B1017', { rough: 0.5 }));
    cap.position.y = 8.6;
    g.add(body);
    g.add(band);
    g.add(cap);
    return g;
  }

  /** wheel: rotation in radians; pedals: positions from the side view. */
  pose(wheel, near, far, frost) {
    this.wheels.forEach((w) => { w.rotation.z = -wheel; });
    [near, far].forEach((pd, i) => {
      const cr = this.cranks[i];
      const dx = pd[0];
      const dy = pd[1] - 4;
      cr.c.rotation.z = -Math.atan2(dy, dx);
      cr.c.scale.x = Math.hypot(dx, dy);
      cr.pedal.position.set(pd[0], -pd[1], cr.z * 1.45);
    });
    this.frameM.color.copy(this.frameColor).lerp(new L3D.Color('#DDEFFF'), frost * 0.65);
  }
}

/** Helmet: yellow shell with vents and a little visor. Child of a head. */
function helmet3D(R) {
  const g = new L3D.Node();
  const shell = mesh(geo('helmet', () => {
    const s = L3D.ball(R * 1.16, 28, 12, 0, Math.PI * 2, 0, Math.PI * 0.52);
    s.scale(1.12, 0.86, 1.0);
    return s;
  }), mat('#FFC107', { rough: 0.35, side: L3D.DOUBLE }));
  shell.position.set(-0.6, 0.6, 0);
  g.add(shell);
  const vm = mat('#B88A00', { rough: 0.5 });
  [-0.5, 0, 0.5].forEach((z) => {
    const v = mesh(geo('vent', () => L3D.box(9, 1.1, 1.3)), vm, false);
    v.position.set(-0.4, R * 1.02, z * 6);
    v.rotation.z = 0.12;
    g.add(v);
  });
  const visor = mesh(geo('visor', () => L3D.box(3.4, 0.8, 12)), mat('#FFC107', { rough: 0.35 }));
  visor.position.set(R * 1.02, 2.4, 0);
  visor.rotation.z = -0.25;
  g.add(visor);
  return g;
}

/** Sunglasses for the cyclist. Child of a head. */
function glasses3D(R) {
  const g = new L3D.Node();
  const m = mat('#0B1017', { rough: 0.15, metal: 0.4 });
  [1, -1].forEach((sd) => {
    const lens = mesh(geo('lens', () => {
      const s = L3D.ball(1, 12, 8);
      s.scale(0.6, 1.5, 2.1);
      return s;
    }), m, false);
    lens.position.set(R * 0.9, 1.7, sd * 2.9);
    g.add(lens);
    const arm = mesh(geo('temple', () => L3D.box(8, 0.5, 0.5)), m, false);
    arm.position.set(R * 0.5, 2.0, sd * R * 0.9);
    g.add(arm);
  });
  const bridge = mesh(geo('bridge', () => L3D.box(0.6, 0.5, 2)), m, false);
  bridge.position.set(R * 0.95, 2.1, 0);
  g.add(bridge);
  return g;
}

/** A small bird that can fly, land and hop. Faces +x. */
class Bird3D {
  constructor() {
    this.root = new L3D.Node();
    const brown = mat('#4A3426', { rough: 0.8 });
    const body = blob('#4A3426', 5, 3.4, 3.4, { material: brown });
    const belly = blob('#D9774A', 3.2, 2.2, 2.6, { rough: 0.8 });
    belly.position.set(1, -1.2, 0);
    const head = blob('#4A3426', 2.5, 2.5, 2.4, { material: brown });
    head.position.set(4.4, 2.4, 0);
    const beak = mesh(geo('beak', () => {
      const c = L3D.cone(0.8, 2.6, 6);
      c.rotateZ(-Math.PI / 2);
      return c;
    }), mat('#FFB020', { rough: 0.5 }), false);
    beak.position.set(7.4, 2.2, 0);
    const tail = blob('#3A2A20', 3.2, 0.6, 1.6, { rough: 0.8 });
    tail.position.set(-6, 1, 0);
    tail.rotation.z = 0.3;
    [body, belly, head, beak, tail].forEach((m) => this.root.add(m));
    [1, -1].forEach((sd) => {
      const eye = blob('#F2F6FB', 0.5, 0.5, 0.5, { shadow: false });
      eye.position.set(5.6, 3.0, sd * 1.7);
      this.root.add(eye);
    });
    this.wings = [1, -1].map((sd) => {
      const w = new L3D.Node();
      w.position.set(0, 1.4, sd * 2.6);
      const m = blob('#6B4A36', 3.6, 0.5, 4.4, { rough: 0.8 });
      m.position.set(-0.6, 0, sd * 3.6);
      w.add(m);
      this.root.add(w);
      return { w, sd };
    });
    this.legs = new L3D.Node();
    [1, -1].forEach((sd) => {
      const l = mesh(geo('bleg', () => L3D.tube(0.25, 0.25, 3, 4)), mat('#FFB020'), false);
      l.position.set(0, -4, sd * 1);
      this.legs.add(l);
    });
    this.root.add(this.legs);
  }

  pose(t, flap) {
    this.wings.forEach(({ w, sd }) => {
      w.rotation.x = flap ? sd * Math.sin(t * 28) * 0.9 : sd * -0.15;
    });
    this.legs.visible = !flap;
  }
}

/** A small blue car. Faces -x (it drives to the left), in figure units. */
class Car3D {
  constructor() {
    this.root = new L3D.Node();
    const blue = mat('#3D7BD8', { rough: 0.3, metal: 0.25 });
    const body = mesh(geo('car-body', () => {
      const g = L3D.capsule(24, 150, 6, 16);
      g.rotateZ(Math.PI / 2);
      g.scale(1, 0.62, 1.7);
      return g;
    }), blue);
    body.position.y = 30;
    this.root.add(body);
    const cabin = mesh(geo('car-cabin', () => {
      const g = L3D.capsule(20, 70, 6, 16);
      g.rotateZ(Math.PI / 2);
      g.scale(1, 0.9, 1.75);
      return g;
    }), blue);
    cabin.position.set(6, 50, 0);
    this.root.add(cabin);
    const glass = mesh(geo('car-glass', () => {
      const g = L3D.capsule(19.2, 70, 6, 16);
      g.rotateZ(Math.PI / 2);
      g.scale(1.02, 0.55, 1.9);
      return g;
    }), mat('#9CC3F0', { rough: 0.1, metal: 0.3 }));
    glass.position.set(6, 53, 0);
    this.root.add(glass);
    const tireM = mat('#11161D', { rough: 0.8 });
    const hubM = mat('#C3D0E0', { rough: 0.3, metal: 0.6 });
    this.wheels = [];
    [[-62, 34], [-62, -34], [60, 34], [60, -34]].forEach(([x, z]) => {
      const w = new L3D.Node();
      w.position.set(x, 17, z);
      const tire = mesh(geo('car-tire', () => {
        const g = L3D.tube(17, 17, 12, 18);
        g.rotateX(Math.PI / 2);
        return g;
      }), tireM);
      const hub = mesh(geo('car-hub', () => {
        const g = L3D.tube(8, 8, 12.4, 12);
        g.rotateX(Math.PI / 2);
        return g;
      }), hubM);
      w.add(tire);
      w.add(hub);
      this.root.add(w);
      this.wheels.push(w);
    });
    const lightM = mat('#FFE08A', { emissive: '#FFE08A', emissiveIntensity: 0.8 });
    [16, -16].forEach((z) => {
      const l = mesh(geo('car-light', () => L3D.box(2, 6, 9)), lightM, false);
      l.position.set(-110, 32, z * 1.6);
      this.root.add(l);
    });
    this.root.traverse((m) => { if (m.isMesh) m.castShadow = true; });
  }
}

/** Words in the speech bubbles for further languages; key is the English word. */
const SOUNDS = {
  fr: {
    'Achoo!': 'Atchoum !', 'Mooo!': 'Meuh !', 'Baa!': 'Bêê !', 'Quack!': 'Coin coin !', 'Woohoo!': 'Youpi !',
    'Too hot!': 'Trop chaud !', 'Ribbit!': 'Coâ !', 'Blub': 'Bloup', 'Pop!': 'Paf !', 'Pfffff!': 'Pfffff !',
  },
  ja: {
    'Achoo!': 'ハクション!', 'Mooo!': 'モー!', 'Baa!': 'メェー!', 'Quack!': 'ガーガー!', 'Woohoo!': 'ヤッホー!',
    'Too hot!': '暑い!', 'Ribbit!': 'ケロケロ!', 'Blub': 'ブクブク', 'Pop!': 'パン!', 'Pfffff!': 'プシュー!',
  },
};
/** Speech bubble sprite, e.g. a sneeze. */
function bubbleSprite(text) {
  const tex = canvasTex(256, 128, (g, w, h) => {
    g.fillStyle = '#F2F6FB';
    g.beginPath();
    g.ellipse(w / 2, h / 2 - 8, w / 2 - 8, h / 2 - 20, 0, 0, Math.PI * 2);
    g.fill();
    g.beginPath();
    g.moveTo(w * 0.28, h - 34);
    g.lineTo(w * 0.16, h - 4);
    g.lineTo(w * 0.42, h - 30);
    g.fill();
    g.fillStyle = '#0B1017';
    g.font = '800 46px Roboto, Arial, sans-serif';
    const tw = g.measureText(text).width;
    if (tw > 200) g.font = `800 ${Math.floor(46 * 200 / tw)}px Roboto, Arial, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, w / 2, h / 2 - 8);
  });
  return new L3D.Billboard(L3D.plain({ map: tex, transparent: true, depthWrite: false }));
}

class BikeScene3D {
  constructor(canvas) {
    this.speed = 150;
    this.PS = BK.PS;
    this.PLAN = [
      { len: 650, mode: 'seat', v: 1.0, bird: true },
      { len: 520, mode: 'stand', v: 1.6 },
      { len: 320, mode: 'seat', v: 1.05 },
      { len: 820, mode: 'climb', v: 0.5, rise: 62 },
      { len: 200, mode: 'seat', v: 0.75 },
      { len: 820, mode: 'coast', v: 1.85, rise: -62 },
      { len: 640, mode: 'seat', v: 0.95, gum: true },
      { len: 0, mode: 'pause', v: 0 },
      { len: 260, mode: 'seat', v: 0.8 },
      { len: 330, mode: 'seat', v: 0.9, wheelie: true },
      { len: 300, mode: 'seat', v: 0.85 },
    ];
    this.PAUSE = 8.4;
    this.GAG = { wind: 17, rain: 11, cold: 10, hot: 11 };
    this.ACT = { wind: 'undies', rain: 'snorkel', cold: 'breath', hot: 'mosquito' };
    this._init();

    const L3 = this.L * BK.KX;
    this.route = {
      length: L3,
      style: 'road',
      z0: BK.ROAD_Z0,
      z1: BK.ROAD_Z1,
      height: (x) => this.terrain(x / BK.KX) * BK.KH,
      beach: () => 0,
    };
    this.world = new World3D(canvas, this.route);
    const W = this.world;

    // Bike and rider. bikeRoot sits on the road and follows its slope;
    // fig carries the side view coordinates (bike units, y flipped).
    this.bikeRoot = new L3D.Node();
    W.scene.add(this.bikeRoot);
    this.fig = new L3D.Node();
    this.fig.scale.setScalar(BK.BU);
    this.fig.position.y = 21 * BK.BU;
    this.bikeRoot.add(this.fig);
    this.flyG = new L3D.Node();
    this.fig.add(this.flyG);
    this.content = new L3D.Node();
    this.content.position.set(30, 21, 0);
    this.flyG.add(this.content);
    this.bike = new Bicycle3D();
    this.content.add(this.bike.root);
    this.rider = new Person3D({ kind: 'man', hairStyle: 'short', shirt: '#3D8BFF', sleeves: 'short', pants: '#1B2230', legs: 'skin', shoes: '#E8EDF4', hair: '#3A2A20', brow: '#3A2A20', scale: this.PS });
    this.content.add(this.rider.root);
    this.helmet = helmet3D(this.rider.headR);
    this.rider.head.add(this.helmet);
    this.rider.head.add(glasses3D(this.rider.headR));
    this.flyHelmet = helmet3D(this.rider.headR);
    this.flyHelmet.scale.setScalar(this.PS);
    this.flyHelmet.visible = false;
    this.content.add(this.flyHelmet);
    this.handBottle = Bicycle3D.bottle();
    this.handBottle.visible = false;
    this.content.add(this.handBottle);
    // Icicle on the nose, the flying one and its shards.
    this.icicle = mesh(geo('icicle', () => {
      const c = L3D.cone(1.25, 1, 8);
      c.rotateX(Math.PI);
      c.translate(0, -0.5, 0);
      return c;
    }), mat('#BFE6FF', { rough: 0.1, metal: 0.1, opacity: 0.92 }), false);
    this.icicle.position.set(this.rider.headR * 1.0, -1.2, 0);
    this.icicle.visible = false;
    this.rider.head.add(this.icicle);
    this.flyIce = mesh(geo('icicle', () => null), mat('#DFF3FF', { rough: 0.1, metal: 0.1, opacity: 0.9 }), false);
    this.flyIce.visible = false;
    this.content.add(this.flyIce);
    this.shards = Array.from({ length: 6 }, () => {
      const m = mesh(geo('shard', () => L3D.pyramid(1.4)), mat('#DFF3FF', { rough: 0.1, opacity: 0.9 }), false);
      m.visible = false;
      this.content.add(m);
      return m;
    });
    this.sneeze = {
      de: bubbleSprite('Hatschi!'), en: bubbleSprite('Achoo!'),
      fr: bubbleSprite(SOUNDS.fr['Achoo!']), ja: bubbleSprite(SOUNDS.ja['Achoo!']),
    };
    Object.values(this.sneeze).forEach((s) => { s.visible = false; s.scale.set(40, 20, 1); this.content.add(s); });
    this.bird = new Bird3D();
    this.bird.root.visible = false;
    this.bird.root.scale.setScalar(1.2);
    this.content.add(this.bird.root);
    this.car = new Car3D();
    this.car.root.visible = false;
    W.scene.add(this.car.root);
    this.puddle = PROPS.puddle();
    this.puddle.visible = false;
    W.scene.add(this.puddle);
    this.sweat = PROPS.puddle();
    this.sweat.visible = false;
    W.scene.add(this.sweat);
    this.drops = new Drops3D(W.scene, 110);
    W.onWrap.push((dx) => this.drops.shift(dx));

    this.look = { cloud: 0.3, rain: 0, snow: false, wind: 6, hot: 0, cold: 0 };
    this.mood = {};
    this.pace = 0;
    this.paceTarget = 0;
    this.t = 0;
    this.lang = 'en';
    this.acts = new Acts3D(this);
    this.extras = new Extras3D(this, { z: -112, r: 250 });
  }

  _init() {
    let s = 0;
    let e = 0;
    this.segs = this.PLAN.map((g) => {
      const o = { ...g, s0: s, e0: e };
      s += g.len;
      e += g.rise || 0;
      o.s1 = s;
      return o;
    });
    this.L = s;
    this.pausePos = this.segs.find((g) => g.mode === 'pause').s0;
    this.s = 0;
    this.vel = 0;
    this.pauseT = -1;
    this.pauseDone = false;
    this.crank = 0;
    this.wheel = 0;
    this.stopW = 1;
    this.W = { seat: 1, stand: 0, climb: 0, coast: 0 };
    this.gag = null;
    this.gagT = 0;
    this.wheelie = 0;
    this.puddleR = 0;
    this.wet = 0;
  }

  _seg(s) {
    const q = wrap(s, 0, this.L);
    return this.segs.find((g) => q >= g.s0 && q < g.s1) || this.segs[this.segs.length - 1];
  }

  /** Height of the road at a plan position, smooth over each slope. */
  terrain(s) {
    const q = wrap(s, 0, this.L);
    const g = this._seg(q);
    if (!g.rise) return g.e0;
    return g.e0 + g.rise * ease(clamp((q - g.s0) / g.len, 0, 1));
  }

  /** Speed for this frame, with braking into the stop. */
  plan(dt, pace) {
    if (this.pauseT >= 0) {
      this.pauseT += dt;
      if (this.pauseT >= this.PAUSE || pace < 0.02) { this.pauseT = -1; this.pauseDone = true; }
      this.vel = 0;
      return 0;
    }
    const g = this._seg(this.s);
    let vt = g.v * this.speed * pace;
    if (g.mode === 'climb' && (this.s - g.s0) / g.len > 0.62) vt *= 0.9;
    if (!this.pauseDone && pace > 0.02) {
      const dp = this.pausePos - this.s;
      if (dp >= 0 && dp < 450) {
        vt = Math.min(vt, Math.sqrt(2 * 75 * dp));
        if (dp <= Math.max(this.vel * dt, 0.05)) { this.s = this.pausePos; this.vel = 0; this.pauseT = 0; return 0; }
      }
    }
    const acc = vt > this.vel ? 55 : 120;
    this.vel += clamp(vt - this.vel, -acc * dt, acc * dt);
    this.s += this.vel * dt;
    if (this.s >= this.L) { this.s -= this.L; this.pauseDone = false; }
    return this.vel;
  }

  setLook(look, pace, mood) {
    this.look = look;
    this.paceTarget = pace;
    this.mood = mood || {};
    this.world.setLook(look, this.mood);
  }

  still() {
    this.pace = this.paceTarget;
    BODY.snap = true;
    this.step(0.016);
    BODY.snap = false;
  }

  step(dt) {
    this.t += dt;
    BODY.dt = dt;
    this.pace += (this.paceTarget - this.pace) * Math.min(1, dt * 1.5);
    this.plan(dt, this.pace);
    this.extras.step(dt);
    this.update(dt);
    // Camera: bike and rider in the middle (wheel to wheel 88 units wide).
    // When the storm blows him away the camera stays where he was.
    const b = this.bikeRoot.position;
    const x = b.x + 4 * BK.BU;
    this.world.step(dt, { x, y: b.y + 44, z: BK.LANE, lz: BK.LANE - 10, lo: x - 44, hi: x + 44 }, V3(70, 30, 335));
    this.drops.step(dt);
    this.world.render();
  }

  resize(w, h) { this.world.resize(w, h); }

  redraw() { this.world.render(); }

  dispose() { this.world.dispose(); }

  update(dt) {
    const PS = this.PS;
    const t = this.t;
    const W = this.world;
    const look = W.L2 || this.look;
    // Ground speed in bike units.
    const vB = (this.vel * BK.KX) / BK.BU;
    const pausing = this.pauseT >= 0;
    const g = this._seg(this.s);
    const f = g.len ? (wrap(this.s, 0, this.L) - g.s0) / g.len : 0;
    let mode = g.mode === 'pause' ? 'seat' : g.mode;
    if (mode === 'climb' && f > 0.62) mode = 'stand';
    if (mode === 'coast' && f > 0.88) mode = 'seat';

    // Comedy runs while he stands still because the weather says no.
    const standing = this.vel < 10 && !pausing;
    const reasonNow = standing ? moodReason(this.mood) : null;
    gagStep(this, reasonNow, dt);
    const gag = this.gag;
    const gt = this.gagT;

    // Wheels and cranks. Coasting holds the pedals level.
    this.wheel += (vB * dt) / 21;
    const cad = { seat: 0.55, climb: 0.9, stand: 0.62, coast: 0 }[mode];
    if (mode === 'coast' || pausing || vB < 3) {
      const target = Math.round(this.crank / Math.PI) * Math.PI;
      this.crank += (target - this.crank) * Math.min(1, dt * 2.5);
    } else {
      this.crank += ((vB * dt) / 21) * cad;
    }
    Object.keys(this.W).forEach((k) => {
      this.W[k] = lerp(this.W[k], k === mode ? 1 : 0, Math.min(1, dt * 2.2));
    });
    let stopT = standing ? 1 : 0;
    const pt8 = this.pauseT;
    if (pausing) stopT = pt8 < 1 ? ease(pt8) : pt8 > this.PAUSE - 1.3 ? 1 - ease((pt8 - (this.PAUSE - 1.3)) / 1.3) : 1;
    this.stopW = pausing ? stopT : lerp(this.stopW, stopT, Math.min(1, dt * 3));
    let sw = this.stopW;
    // Storm: feet leave the road when the gust lifts him.
    if (gag === 'wind' && gt > 4.6 && gt < 9.5) sw = Math.max(0, 1 - (gt - 4.6) / 0.5);

    const POSE = {
      seat: { hip: [-9, -43], ang: 52, hand: [39, -37], tilt: -16 },
      climb: { hip: [-8, -43.5], ang: 36, hand: [30, -36], tilt: -6 },
      stand: { hip: [3, -52], ang: 48, hand: [40, -38], tilt: -12 },
      coast: { hip: [-12, -42], ang: 70, hand: [41, -30.5], tilt: -36 },
      stop: { hip: [3, -37], ang: 12, hand: [39, -37], tilt: 0 },
    };
    const sum = Object.values(this.W).reduce((a, b) => a + b, 0) || 1;
    const mixP = (key) => {
      let x = 0;
      let y = 0;
      Object.keys(this.W).forEach((k) => {
        const v = POSE[k][key];
        const wgt = this.W[k] / sum;
        if (Array.isArray(v)) { x += v[0] * wgt; y += v[1] * wgt; } else x += v * wgt;
      });
      return Array.isArray(POSE.seat[key]) ? [x, y] : x;
    };
    let hip = mixP('hip');
    let ang = mixP('ang');
    const hand = mixP('hand');
    let tilt = mixP('tilt');
    const st = this.W.stand;
    hip = [hip[0] + Math.sin(this.crank * 2) * 1.4 * st, hip[1] - Math.abs(Math.sin(this.crank)) * 2.4 * st + Math.sin(this.crank * 2) * 0.5 * (1 - st) * Math.min(1, vB / 20)];

    // Wheelie: leans back, front wheel up, a little wobble.
    const wheelieOn = g.wheelie && !standing ? 1 : 0;
    this.wheelie = lerp(this.wheelie, wheelieOn * (1 - Math.max(0, (f - 0.8) / 0.2)), Math.min(1, dt * 2.2));
    hip = [hip[0] - 5 * this.wheelie, hip[1] - 1 * this.wheelie];
    ang -= 22 * this.wheelie;
    tilt -= 4 * this.wheelie;

    hip = lerpPt(hip, POSE.stop.hip, sw);
    ang = lerp(ang, POSE.stop.ang, sw);
    tilt = lerp(tilt, POSE.stop.tilt, sw);
    const a = (ang * Math.PI) / 180;
    let shoulder = [hip[0] + Math.sin(a) * 30, hip[1] - Math.cos(a) * 30];
    const na = a * 0.55;
    let head = [shoulder[0] + Math.sin(na) * 12.5 + 1.5, shoulder[1] - Math.cos(na) * 12.5];

    // Pedals and feet.
    const bb = [0, 4];
    const footOn = (cr) => {
      const pedal = polar(bb, 9, cr);
      const fa = 14 + 12 * Math.sin(cr);
      const off = rot([6.9, 3.75], fa);
      return { pedal, ankle: [pedal[0] - off[0], pedal[1] - off[1]], fa };
    };
    const near = footOn(this.crank);
    const far = footOn(this.crank + Math.PI);
    const groundP = [16, 21 - 3.75];
    const lift = Math.sin(sw * Math.PI) * 6;
    let ankleN = [lerp(near.ankle[0], groundP[0], sw), lerp(near.ankle[1], groundP[1], sw) - lift];
    let faN = lerp(near.fa, 0, sw);
    let ankleF = far.ankle;
    let faF = far.fa;
    // Foot down beside the bike: a little further out.
    const footOut = 14 * sw;

    let handN = hand;
    let handF = [hand[0] - 3, hand[1] - 1];
    let headTilt = tilt;
    let bottleIn = false;
    let bottleRot = 52;
    let mouthO = false;
    let fly = null;
    let walkBeside = null;
    let helmetOn = true;
    let helmetFly = null;
    let shakeX = 0;

    // Downhill he sticks his legs out for joy.
    const whee = mode === 'coast' && !standing ? hump(f, 0.16, 0.28, 0.6, 0.74) : 0;
    if (whee > 0) {
      const flap = Math.sin(t * 7) * 2;
      ankleN = lerpPt(ankleN, [29, -9 + flap], whee);
      ankleF = lerpPt(ankleF, [27, -10 - flap], whee);
      faN = lerp(faN, -24, whee);
      faF = lerp(faF, -24, whee);
      headTilt -= 4 * whee;
    }

    // ----- drink during the pause -----
    if (pausing) {
      const mo = rot([6.2 * PS, 4.6 * PS], -24);
      const mouth = [head[0] + mo[0], head[1] + mo[1]];
      const cap = rot([0, -10], -112);
      const atMouth = [mouth[0] - cap[0], mouth[1] - cap[1]];
      const CAGE = [16, -8];
      handN = keyed([
        [0, hand], [1.0, hand], [1.8, CAGE], [2.6, atMouth],
        [4.8, atMouth], [5.5, [atMouth[0] + 3, atMouth[1] + 14]], [6.3, CAGE], [7.0, hand], [this.PAUSE, hand],
      ], pt8, lerpPt);
      bottleIn = pt8 >= 1.8 && pt8 < 6.3;
      bottleRot = keyed([[1.8, 52], [2.4, 0], [2.8, -112], [4.8, -112], [5.3, 10], [6.3, 52]], pt8, lerp);
      if (pt8 > 2.6 && pt8 < 4.8) headTilt = -24 + Math.sin(pt8 * 7) * 1.5;
      else if (pt8 > 4.8 && pt8 < 5.6) headTilt = lerp(-24, 0, (pt8 - 4.8) / 0.8);
    }

    // ----- storm: helmet first, then the rider flies away -----
    if (gag === 'wind') {
      const gust = 0.5 + 0.5 * wobble(t * 1.1, 1);
      if (gt < 2.6) headTilt = 8;
      if (gt >= 2.6 && gt < 4.6) {
        const k = ease(clamp((gt - 2.6) / 0.5, 0, 1));
        headTilt = lerp(8, -18, k);
        handN = lerpPt(hand, [head[0] - 22, head[1] - 6], k * 0.9);
        mouthO = true;
      }
      if (gt >= 2.6 && gt < 4.8) {
        const k = (gt - 2.6) / 2.2;
        helmetFly = [head[0] - k * k * 330, head[1] - 12 - Math.sin(k * Math.PI) * 26 - k * 30, -k * 720];
      }
      if (gt >= 2.6) helmetOn = false;
      if (gt >= 4.0 && gt < 4.6) fly = [-(gt - 4.0) * 12, 0, 0];
      if (gt >= 4.6 && gt < 5.3) {
        const k = ease((gt - 4.6) / 0.7);
        fly = [-7.2 - k * 6, -k * 4, -k * 16];
        mouthO = true;
      }
      if (gt >= 5.3 && gt < 7.4) {
        const k = (gt - 5.3) / 2.1;
        fly = [-13 - k * k * 400, -4 - 270 * (1 - (1 - k) * (1 - k)) + Math.sin(k * 9) * 5, -16 - k * k * 460];
        mouthO = true;
        handN = [shoulder[0] + 4 + Math.sin(t * 14) * 6, shoulder[1] - 24 + Math.cos(t * 13) * 4];
        handF = [shoulder[0] - 10 + Math.cos(t * 15) * 6, shoulder[1] - 22 + Math.sin(t * 12) * 4];
      }
      if (gt >= 7.4 && gt < 9.4) fly = [-1400, 0, 0];
      if (gt >= 9.4 && gt < 15.2) {
        // Pushes the bike back in, bent into the wind, helmet on the bars.
        const k = clamp((gt - 9.4) / 5.2, 0, 1);
        fly = [lerp(-330, 0, k), 0, 0];
        walkBeside = { lean: 14 + 6 * gust, moving: k < 1 };
        helmetFly = [40, -27 + Math.sin(t * 4) * 1.5, 18 + Math.sin(t * 5) * 14];
      }
      if (gt >= 15.2) {
        const k = ease(clamp((gt - 15.2) / 1.2, 0, 1));
        helmetOn = k > 0.75;
        helmetFly = k < 0.75 ? lerpPt([40, -27], [head[0], head[1] - 10], k / 0.75).concat([lerp(18, 0, k)]) : null;
        handN = lerpPt([40, -27], [head[0] + 2, head[1] - 6], Math.sin(Math.min(1, k) * Math.PI));
      }
    }

    // ----- rain: a car drives through the puddle -----
    let soaked = 0;
    const bx = this.s * BK.KX;
    const by = this.route.height(wrap(bx, 0, this.route.length));
    this.car.root.visible = gag === 'rain';
    this.puddle.visible = gag === 'rain';
    if (gag === 'rain') {
      const carX = lerp(700, -700, clamp((gt - 2.6) / 1.4, 0, 1));
      const cx = bx + carX * BK.BU + 14 * BK.BU;
      this.car.root.position.set(cx, W.heightAt(cx, -100), -100);
      this.car.wheels.forEach((w) => { w.rotation.z = gt * 25; });
      this.puddle.position.set(bx + 14 * BK.BU, W.heightAt(bx, -42) + 0.6, -42);
      this.puddle.scale.set(30, 1, 16);
      if (gt >= 3.2 && !this.splashed) {
        this.splashed = true;
        // A sheet of water from the wheel towards him.
        for (let i = 0; i < 80; i += 1) {
          const p = V3(bx + rnd(-10, 30), by + 2, rnd(-55, -30));
          this.drops.emit(p, V3(rnd(-120, 30), rnd(110, 260), rnd(70, 190)), rnd(0.8, 1.3), rnd(1.4, 2.6), by);
        }
        for (let i = 0; i < 10; i += 1) this.world.puff(V3(bx + rnd(-10, 30), by + rnd(5, 40), rnd(-40, 0)), V3(rnd(-20, 10), rnd(20, 60), rnd(40, 90)), 3.2, 0.9, 0.5, '#BBD6F2');
      }
      if (gt < 3.0) this.splashed = false;
      soaked = gt > 3.3 ? 1 : 0;
      if (gt > 3.3 && gt < 5.0) {
        const k = ease(clamp((gt - 3.3) / 0.3, 0, 1));
        handN = lerpPt(hand, [shoulder[0] + 18, shoulder[1] + 6], k);
        handF = lerpPt(handF, [shoulder[0] - 14, shoulder[1] + 8], k);
        mouthO = true;
        headTilt = -6;
      }
      if (gt >= 5.0 && gt < 7.0) {
        // Shakes himself like a dog.
        const k = Math.sin(((gt - 5.0) / 2.0) * Math.PI);
        shakeX = Math.sin(t * 38) * 2.2 * k;
        headTilt = Math.sin(t * 38) * 14 * k;
        handN = [shoulder[0] + 16, shoulder[1] + 10 + Math.sin(t * 38) * 4];
        handF = [shoulder[0] - 12, shoulder[1] + 12 - Math.sin(t * 38) * 4];
        if (Math.random() < dt * 40) {
          const hp = this.rider.head.getWorldPosition(V3());
          this.drops.emit(hp.add(V3(rnd(-8, 8), rnd(-30, 4), rnd(-6, 6))), V3(rnd(-90, 90), rnd(-10, 60), rnd(-90, 90)), 0.8, 1.2, by);
        }
      }
    }

    // ----- cold: icicle on the nose, then a sneeze -----
    let icicle = 0;
    if (gag === 'cold') {
      icicle = clamp(gt / 6, 0, 1);
      if (gt >= 6.0 && gt < 7.6) {
        icicle = 0;
        const k = gt - 6.0;
        headTilt = k < 0.12 ? -14 : k < 0.35 ? lerp(22, 10, (k - 0.12) / 0.23) : lerp(10, 0, clamp((k - 0.35) / 1.2, 0, 1));
        if (k < 0.12) mouthO = true;
        if (!this.sneezed && k > 0.12) { this.sneezed = true; this.ice = { x: head[0] + 11, y: head[1] + 3, vx: 120, vy: -40, r: 0, broke: false }; }
      }
      if (gt < 6.0) this.sneezed = false;
    }
    this.icicle.visible = icicle > 0.02;
    this.icicle.scale.set(0.5 + 0.7 * icicle, 12 * icicle + 0.01, 0.5 + 0.7 * icicle);
    this._iceStep(dt, gag === 'cold');
    const sn = this.sneeze[this.lang] || this.sneeze.en;
    Object.values(this.sneeze).forEach((s) => { s.visible = false; });
    sn.visible = gag === 'cold' && gt > 6.1 && gt < 7.5;
    if (sn.visible) sn.position.set(head[0] + 24, -(head[1] - 16), 10);

    // ----- heat: sweat puddle, then water over the head -----
    if (gag === 'hot') {
      this.puddleR = Math.min(30, this.puddleR + dt * 3.2);
      const CAGE = [16, -8];
      const above = [head[0] + 4, head[1] - 20];
      if (gt >= 3.6 && gt < 8.6) {
        handN = keyed([[3.6, hand], [4.3, CAGE], [5.1, above], [7.1, above], [7.9, CAGE], [8.6, hand]], gt, lerpPt);
        bottleIn = gt >= 4.3 && gt < 7.9;
        bottleRot = keyed([[4.3, 52], [5.0, 0], [5.4, 165], [6.9, 165], [7.3, 10], [7.9, 52]], gt, lerp);
        if (gt > 5.4 && gt < 6.9) {
          headTilt = -10;
          if (Math.random() < dt * 60) {
            const bp = this.handBottle.localToWorld(V3(0, 9, 0));
            this.drops.emit(bp, V3(rnd(-10, 10), rnd(-20, 0), rnd(-10, 10)), 0.9, rnd(0.9, 1.5), by);
          }
        }
        if (gt > 6.9 && gt < 7.6) headTilt = Math.sin(t * 30) * 10;
      }
    } else {
      this.puddleR = Math.max(0, this.puddleR - dt * 10);
    }
    this.sweat.visible = this.puddleR > 0.3;
    if (this.sweat.visible) {
      this.sweat.position.set(bx + 14 * BK.BU, by + 0.6, BK.LANE + 4);
      this.sweat.scale.set(this.puddleR * BK.BU, 1, this.puddleR * BK.BU * 0.55);
    }

    // ----- good weather: a bird rides along on the helmet -----
    this._bird(t, g, f, head, standing || gag !== null);

    // ----- body -----
    shoulder = [shoulder[0] + shakeX, shoulder[1]];
    head = [head[0] + shakeX * 1.4, head[1]];
    let hipD = hip;
    let kneeN;
    let kneeF;
    const X = {};
    let riderZ = 0;
    if (walkBeside) {
      // Standing next to the bike on the near side, walking.
      const gw = GAITS.walk;
      const vP = walkBeside.moving ? 64 / 1.3 / PS : 0;
      this.walkPh = (this.walkPh || 0) + (vP * dt) / strideOf(gw, 0.75);
      const Wp = gaitPose(gw, this.walkPh, 0.75, walkBeside.moving ? 1 : 0, walkBeside.lean);
      const off = [13, 21 / PS];
      const m = (q) => [q[0] * PS + off[0] * PS, q[1] * PS + off[1] * PS];
      hipD = m(Wp.hip);
      shoulder = m(Wp.shoulder);
      head = m(Wp.head);
      ankleN = m(Wp.ankle); faN = Wp.footAng;
      ankleF = m(Wp.ankle2); faF = Wp.footAng2;
      kneeN = m(Wp.knee);
      kneeF = m(Wp.knee2);
      handN = [40, -36];
      handF = [36, -37];
      headTilt = 14;
      riderZ = 24;
      this.wheel += ((64 / 1.3) * dt) / 21 * (walkBeside.moving ? 1 : 0);
    } else {
      kneeN = ik(hipD, ankleN, LEG.thigh * PS, LEG.shin * PS, 1);
      kneeF = ik(hipD, ankleF, LEG.thigh * PS, LEG.shin * PS, 1);
    }
    this.bike.pose(this.wheel, near.pedal, far.pedal, gagKind(gag) === 'cold' ? 1 : 0);

    // Bottle in the cage or in his hand.
    this.bike.bottle.visible = !bottleIn;
    this.handBottle.visible = bottleIn;
    if (bottleIn) {
      this.handBottle.position.set(handN[0], -handN[1], riderZ + 10);
      this.handBottle.rotation.set(0, 0, -bottleRot * RAD);
    }

    const elbowN = ik(shoulder, handN, 14 * PS, 13 * PS, -1);
    const elbowF = ik(shoulder, handF, 14 * PS, 13 * PS, -1);
    const u = (q) => [q[0] / PS, q[1] / PS];
    const P = {
      hip: u(hipD), shoulder: u(shoulder), head: u(head), headTilt,
      knee: u(kneeN), ankle: u(ankleN), footAng: faN, foot: u([ankleN[0], ankleN[1] + 3.75]),
      knee2: u(kneeF), ankle2: u(ankleF), footAng2: faF, foot2: u([ankleF[0], ankleF[1] + 3.75]),
      elbow: u(elbowN), hand: u(handN), elbow2: u(elbowF), hand2: u(handF),
    };
    // Gentle reactions for borderline weather and before the comedy starts.
    const calm = !gag || (gag === 'wind' && gt < 2.6) || (gag === 'cold' && gt < 6) || (gag === 'hot' && gt < 3.6) || (gag === 'rain' && gt < 3.3) || (gag === 'rain' && gt >= 7) || (gag.endsWith('2') && !acting(this));
    const { reason, w } = moodBlend(this, this.mood, dt, standing && calm && !walkBeside);
    let rz = null;
    if (reason && w > 0.001) {
      const hold = reason === 'wind';
      // While the icicle grows he keeps his hands on the bars and shivers,
      // so the nose stays in view.
      const ice = gag === 'cold';
      const R = reactionPose({ ...P }, reason, t, { arm: [14, 13], handsToMouth: true, keepNear: hold || ice, keepFar: hold || ice || reason === 'hot' });
      ['elbow', 'hand', 'elbow2', 'hand2', 'shoulder', 'head'].forEach((k) => {
        const q = R.lean ? rotAround(R[k], P.hip, -R.lean) : R[k];
        P[k] = lerpPt(P[k], q, w);
      });
      P.headTilt = lerp(P.headTilt, R.headTilt, w);
      rz = { R, w };
    }
    // Lateral positions: hands on the bars, feet on the pedals.
    const onBar = !walkBeside;
    X.handZ = onBar ? 10.5 / PS : (12 - riderZ) / PS;
    X.hand2Z = onBar ? -10.5 / PS : (8 - riderZ) / PS;
    if (rz) {
      // Reaction hands come in towards the face.
      X.handZ = lerp(X.handZ, 3, rz.w);
      if (!(rz.R.handFace)) X.hand2Z = lerp(X.hand2Z, -3, rz.w);
    }
    if (gag === 'rain' && gt > 3.3 && gt < 7) { X.handZ = 13; X.hand2Z = -13; }
    if (gag === 'wind' && gt >= 5.3 && gt < 7.4) { X.handZ = 12; X.hand2Z = -12; }
    if (pausing || (gag === 'hot' && bottleIn)) X.handZ = lerp(10.5 / PS, 4, bottleIn ? 1 : 0);
    if (!walkBeside) {
      X.footZ = (8 + footOut + 14 * whee) / PS;
      X.foot2Z = (-8 - 14 * whee) / PS;
    }
    // Chewing gum on the flat stretch after the descent.
    const chew = g.gum && !standing && !pausing ? this.gumT = (this.gumT || 0) + dt : this.gumT = 0;
    const act = this.acts.run(this.rider, P, X, dt, { astride: true, floor: 21 / PS, noLook: pausing || this.vel > 200, ...(chew > 0.2 && chew < 5.2 ? { act: 'gum', at: chew - 0.2 } : {}) });
    if (act !== P) Object.assign(P, act);
    const played = this.acts.c;
    if (played && played.bare) helmetOn = false;
    if (played) soaked = Math.max(soaked, played.soaked);
    this.rider.root.position.set(0, 0, riderZ);
    this.rider.apply(P, X);
    if (bottleIn) this.handBottle.position.set(P.hand[0] * PS, -P.hand[1] * PS, riderZ + X.handZ * PS);
    this.rider.setMouth(mouthO ? 'open' : (reason === 'hot' || reason === 'cold') && w > 0.5 ? 'frown' : 'calm');
    this.rider.setBrows(mouthO ? 0.9 : 0, 0);
    if (whee > 0.3) { this.rider.setMouth('laugh'); this.rider.setBrows(0.5, -0.1); }
    this.rider.setEyes((t + 1) % 3.7 < 0.12 ? 0.1 : 1);
    this.acts.done(this.rider);
    const m = this.mood || {};
    this.rider.setBlush(Math.max(m.hot || 0, (m.cold || 0) * 0.7, look.cold || 0));
    this.helmet.visible = helmetOn;
    this.flyHelmet.visible = !!helmetFly;
    if (helmetFly) {
      const hx = helmetFly[0] + (walkBeside && fly ? 0 : 0);
      this.flyHelmet.position.set(hx, -helmetFly[1], walkBeside ? 4 : 0);
      this.flyHelmet.rotation.set(0, 0, -(helmetFly[2] || 0) * RAD);
    }
    // Wet jersey after the soaking.
    this.wet = lerp(this.wet, soaked, Math.min(1, dt * (soaked ? 6 : 0.25)));
    this.rider.setWet(this.wet);
    if (this.wet > 0.2 && Math.random() < dt * 8 * this.wet) {
      const p = this.rider.torso.getWorldPosition(V3()).add(V3(rnd(-6, 8), rnd(4, 20), rnd(-8, 8)));
      this.drops.emit(p, V3(0, 0, 0), 0.8, 0.9, by);
    }

    // Whole bike: wheelie, being blown away, pushed back in.
    const wh = this.wheelie * (14 + Math.sin(t * 3.1) * 2.5);
    const fx = fly || [0, 0, 0];
    this.flyG.position.set(-30 + fx[0], -21 - fx[1], 0);
    this.flyG.rotation.z = -(fx[2] - wh) * RAD;

    // On the road, following its slope.
    const slope = Math.atan2(this.route.height(wrap(bx + 30, 0, this.route.length)) - this.route.height(wrap(bx - 30, 0, this.route.length)), 60);
    this.bikeRoot.position.set(bx, by, BK.LANE);
    this.bikeRoot.rotation.z = slope;

    // Breath clouds in the cold, sweat in the heat.
    const coldness = Math.max(look.cold || 0, m.cold || 0);
    const breath = (t % 3.2) / 3.2;
    this.breathT = (this.breathT || 0) - dt;
    if (coldness > 0.05 && breath < 0.3 && this.breathT <= 0 && !fly) {
      const at = this.rider.head.localToWorld(V3(10.5, -3.4, 0));
      const dir = this.rider.head.localToWorld(V3(30, -4, 0)).sub(at).normalize();
      this.world.puff(at, dir.multiplyScalar(26), 0.9, 1.9, coldness * 0.55);
      this.breathT = 0.12;
    }
    const hot = m.hot || 0;
    this.sweatT = (this.sweatT ?? 0.6) - dt;
    if (hot > 0 && this.sweatT <= 0 && !fly) {
      const at = this.rider.head.localToWorld(V3(6.5, 3, rnd(-5, 5)));
      this.drops.emit(at, V3(0, -4, 0), 1.2, 0.7, by);
      this.sweatT = (hot >= 1 ? 1.1 : 2.8) * rnd(0.7, 1.3);
    }
  }

  /** Flying icicle after the sneeze; it breaks on the road. */
  _iceStep(dt, on) {
    if (!this.ice || !on) {
      this.flyIce.visible = false;
      if (!on) this.ice = null;
    } else if (!this.ice.broke) {
      const k = this.ice;
      k.vy += 420 * dt;
      k.x += k.vx * dt;
      k.y += k.vy * dt;
      k.r += 600 * dt;
      this.flyIce.visible = true;
      this.flyIce.position.set(k.x, -k.y, 0);
      this.flyIce.rotation.z = -k.r * RAD;
      this.flyIce.scale.set(1.2 * this.PS, 12 * this.PS, 1.2 * this.PS);
      if (k.y >= 20) {
        k.broke = true;
        k.shards = Array.from({ length: 6 }, () => ({ x: k.x, y: 20, z: rnd(-4, 4), vx: rnd(-50, 60), vy: rnd(-90, -30), vz: rnd(-30, 30), r: rnd(0, 6) }));
        k.t = 0;
      }
    } else {
      this.flyIce.visible = false;
    }
    this.shards.forEach((sh, i) => {
      const s = this.ice && this.ice.shards && this.ice.shards[i];
      if (!s || this.ice.t > 1.4) { sh.visible = false; return; }
      s.vy += 380 * dt;
      s.x += s.vx * dt;
      s.z += s.vz * dt;
      s.y = Math.min(20.4, s.y + s.vy * dt);
      if (s.y >= 20.4) { s.vx *= 0.85; s.vz *= 0.85; s.vy = 0; }
      s.r += s.vx * 0.05 * dt;
      sh.visible = true;
      sh.position.set(s.x, -s.y, s.z);
      sh.rotation.set(s.r, s.r * 1.3, s.r * 0.7);
    });
    if (this.ice && this.ice.broke) this.ice.t += dt;
  }

  /** Bird: flies in, rides on the helmet, flies off when he sprints. */
  _bird(t, g, f, head, off) {
    const top = [head[0] - 1, head[1] - 16];
    let p = null;
    let flap = true;
    let flip = false;
    if (!off && g.bird) {
      if (f < 0.3) {
        const k = ease(f / 0.3);
        p = [lerp(top[0] + 260, top[0], k), lerp(top[1] - 120, top[1], k) - Math.sin(k * Math.PI) * 20];
        flip = true;
      } else {
        p = top;
        flap = false;
      }
    } else if (!off && this._seg(this.s).mode === 'stand' && this.s - this.segs[1].s0 < 260) {
      const k = (this.s - this.segs[1].s0) / 260;
      p = [top[0] - k * 160, top[1] - k * 130];
      flip = true;
    }
    this.bird.root.visible = !!p;
    if (!p) return;
    const hop = flap ? 0 : Math.max(0, Math.sin(t * 2.3)) > 0.97 ? -2 : 0;
    this.bird.root.position.set(p[0], -(p[1] + hop), 0);
    this.bird.root.rotation.y = flip ? Math.PI : 0;
    this.bird.pose(t, flap);
  }
}

/* ------------------------------------------------------------------ *
 *  Shared parts of the scenes for running, boating, sailing, football
 *  and grilling: poses, animals, small effects and a common base.
 * ------------------------------------------------------------------ */

/** 0..1 while x runs from a to b, with a soft start and end. */
const ramp = (x, a, b) => ease((x - a) / (b - a));
/** Rises from a to b, stays, and falls again from c to d. */
const hump = (x, a, b, c, d) => ramp(x, a, b) * (1 - ramp(x, c, d));

/** Moves one hand of a pose; the elbow follows. */
function armTo(P, near, hand, side = -1) {
  const e = ik(P.shoulder, hand, 14, 13, side);
  if (near) { P.hand = hand; P.elbow = e; } else { P.hand2 = hand; P.elbow2 = e; }
}

/** Knee for a hip and an ankle: bends forward, or up when sitting low. */
function kneeOf(hip, ankle, up = false) {
  const a = ik(hip, ankle, LEG.thigh, LEG.shin, 1);
  const b = ik(hip, ankle, LEG.thigh, LEG.shin, -1);
  if (up) return a[1] <= b[1] ? a : b;
  return a[0] >= b[0] ? a : b;
}

/** Relaxed standing pose. */
const standPose3 = (lean = 0) => gaitPose(GAITS.walk, 0, 0.6, 0, lean);

/** Sitting with the hip at height h above the feet. */
function sitPose3(h, lean = 0, feet = [25, 21]) {
  const P = standPose3();
  P.hip = [0, -h];
  P.shoulder = rotAround([0, -h - LEG.torso], P.hip, lean);
  P.head = rotAround([1.4, -h - LEG.torso - 10.5], P.hip, lean * 0.7);
  P.ankle = [feet[0], -3];
  P.ankle2 = [feet[1], -3];
  P.footAng = 0;
  P.footAng2 = 0;
  P.knee = kneeOf(P.hip, P.ankle, true);
  P.knee2 = kneeOf(P.hip, P.ankle2, true);
  armTo(P, true, [P.knee[0] - 3, P.knee[1] - 3]);
  armTo(P, false, [P.knee2[0] - 3, P.knee2[1] - 3]);
  return P;
}

/** Out of breath: seat back, knees bent, both hands propped on the knees. */
function propPose3(breath = 0) {
  const P = standPose3();
  P.hip = [-9, -STAND_HIP + 7];
  P.shoulder = rotAround([P.hip[0], P.hip[1] - LEG.torso], P.hip, 52 + breath);
  P.head = [P.shoulder[0] + 9, P.shoulder[1] - 7.5];
  P.headTilt = 14;
  P.ankle = [2, -3];
  P.ankle2 = [-2, -3];
  P.knee = kneeOf(P.hip, P.ankle);
  P.knee2 = kneeOf(P.hip, P.ankle2);
  armTo(P, true, [P.knee[0] + 1, P.knee[1] - 3]);
  armTo(P, false, [P.knee2[0] + 1, P.knee2[1] - 3]);
  return P;
}

/** Bends the upper body around the hip and takes the arms along. */
const bend = (P, deg) => leanPose(P, deg);

/** Joins two poses by weight; elbows and knees keep their bone lengths. */
function blendTo(A, B, f) {
  if (f <= 0) return A;
  if (f >= 1) return B;
  return mixPose(A, B, f);
}

/** Bone thin line between two world points (leash, sheet, rope). */
function cordMesh(color, r = 0.4) {
  return mesh(geo(`cord-${r}`, () => L3D.tube(r, r, 10, 5)), mat(color, { rough: 0.7 }));
}

/** Drinking or pouring bottle in the near hand of a person. */
function placeInHand(o, rig, dx, dy, turn) {
  const h = rig.arm.n.hand.position;
  o.position.set(h.x + dx, h.y + dy, h.z);
  o.rotation.set(0, 0, turn);
}

/** Flat paper bits that rain down after a goal or at the finish. */
class Confetti3D {
  constructor(scene, n = 70) {
    this.m = new L3D.Swarm(geo('confetti', () => L3D.box(2.6, 0.3, 1.8)), L3D.lit({ color: '#FFFFFF', roughness: 0.6 }), n);
    this.m.cull = false;
    this.m.visible = false;
    const cols = ['#FF5F52', '#FFC107', '#22E07A', '#3D8BFF', '#FF8FB1', '#F2F6FB'].map((c) => new L3D.Color(c));
    this.list = Array.from({ length: n }, (_, i) => {
      this.m.setColorAt(i, cols[i % cols.length]);
      return { p: V3(), v: V3(), r: rnd(0, 6), s: rnd(3, 9), age: 9 };
    });
    this.m4 = new L3D.Mat4();
    this.q = new L3D.Quat();
    this.axis = V3(0.5, 0.6, 0.62).normalize();
    scene.add(this.m);
  }

  /** A burst from a point, upwards. */
  burst(at, spread = 60, up = 150) {
    this.list.forEach((c) => {
      c.age = 0;
      c.p.copy(at).add(V3(rnd(-8, 8), rnd(-4, 8), rnd(-8, 8)));
      c.v.set(rnd(-spread, spread), rnd(up * 0.5, up), rnd(-spread, spread));
    });
  }

  shift(dx) { this.list.forEach((c) => { c.p.x += dx; }); }

  step(dt, wind, ground) {
    let any = false;
    this.list.forEach((c, i) => {
      c.age += dt;
      const k = c.age > 4.2 ? Math.max(0, 1 - (c.age - 4.2) / 0.6) : 1;
      if (k > 0) any = true;
      if (c.p.y > ground + 0.5) {
        c.v.y = Math.max(-42, c.v.y - 190 * dt);
        c.v.x += (-wind * 1.5 - c.v.x) * Math.min(1, dt * 1.6);
        c.v.z *= Math.exp(-dt * 1.6);
        c.p.addScaledVector(c.v, dt);
        c.r += c.s * dt;
      }
      this.q.setFromAxisAngle(this.axis, c.r);
      this.m4.compose(c.p, this.q, V3(k, k, k));
      this.m.setMatrixAt(i, this.m4);
    });
    this.m.visible = any;
    if (any) this.m.matrices.needsUpdate = true;
  }
}

/** A friendly dog, white with brown patches. Faces +x, paws on y = 0. */
class Dog3D {
  constructor() {
    this.root = new L3D.Node();
    this.rig = new L3D.Node();
    this.rig.position.y = 21;
    this.root.add(this.rig);
    const W = mat('#EFE6D8', { rough: 0.9 });
    const B = mat('#8A5A34', { rough: 0.9 });
    const D = mat('#1B1A1C', { rough: 0.35 });
    const put = (parent, m, x, y, z) => { m.position.set(x, y, z); parent.add(m); return m; };
    const ball = (m, a, b, c) => blob('#FFFFFF', a, b, c, { material: m });
    put(this.rig, ball(W, 15, 7.2, 6.6), 0, 0, 0);
    put(this.rig, ball(W, 8, 8, 7), 9, 0.6, 0);
    put(this.rig, ball(B, 9, 5.6, 6.9), -5, 2.2, 0);
    const neck = mesh(capGeo(4, 8), W);
    boneTo(neck, V3(12, 3, 0), V3(17, 11, 0), 8);
    this.rig.add(neck);
    const collar = mesh(geo('collar', () => L3D.ring(4.4, 0.9, 6, 16)), mat('#FF5F52', { rough: 0.5 }));
    collar.position.set(15.4, 8, 0);
    collar.quaternion.setFromUnitVectors(V3(0, 0, 1), V3(0.55, 0.83, 0).normalize());
    this.rig.add(collar);
    this.collar = collar;
    this.head = new L3D.Node();
    this.head.position.set(18.5, 14, 0);
    this.rig.add(this.head);
    put(this.head, ball(W, 6.6, 6.2, 6), 0, 0, 0);
    put(this.head, ball(B, 5, 5, 3.4), -0.4, 1.4, 3);
    put(this.head, ball(W, 5, 3, 3.2), 6.4, -1.8, 0);
    put(this.head, ball(D, 1.4, 1.2, 1.5), 11, -0.6, 0);
    [1, -1].forEach((sd) => { put(this.head, ball(D, 0.9, 1.1, 0.8), 4.8, 1.8, sd * 3.2); });
    this.ears = [1, -1].map((sd) => {
      const e = new L3D.Node();
      e.position.set(-1.6, 4.4, sd * 4.6);
      put(e, ball(B, 2.4, 5, 1.2), -0.6, -3.6, sd * 0.8);
      this.head.add(e);
      return { e, sd };
    });
    this.tongue = put(this.head, blob('#E2577A', 2.6, 0.5, 1.4, { shadow: false }), 8, -4.4, 0);
    this.tongue.rotation.z = -0.5;
    this.tail = new L3D.Node();
    this.tail.position.set(-14, 3, 0);
    const tl = mesh(capGeo(1.4, 11), B);
    tl.position.set(-3.4, 5, 0);
    tl.rotation.z = 0.6;
    this.tail.add(tl);
    this.rig.add(this.tail);
    this.legs = [[10, 1], [10, -1], [-10, 1], [-10, -1]].map(([x, sd]) => {
      const g = new L3D.Node();
      g.position.set(x, -3, sd * 4);
      const l = mesh(capGeo(2, 13), W);
      l.position.y = -8;
      g.add(l);
      put(g, ball(W, 3, 1.8, 2.3), 1.2, -16.2, 0);
      this.rig.add(g);
      return { g, x, sd };
    });
    this.ph = 0;
  }

  /**
   * o: v ground speed, sit, lie, wag, air (0..1 legs stretched in a leap),
   *    shake (0..1), pant, look (head angle, positive up), headYaw
   */
  pose(dt, t, o) {
    const run = clamp((o.v || 0) / 90, 0, 1);
    this.ph += ((o.v || 0) * dt) / 62;
    const sit = o.sit || 0;
    const lie = o.lie || 0;
    const air = o.air || 0;
    const a = this.ph * Math.PI * 2;
    const tilt = sit * 0.62 + Math.sin(a) * 0.09 * run * (1 - air);
    this.rig.rotation.set((o.shake || 0) * Math.sin(t * 38) * 0.45, 0, tilt);
    this.rig.position.y = 21 - sit * 5 - lie * 13 + Math.abs(Math.sin(a)) * 3 * run * (1 - air);
    this.legs.forEach(({ g, x, sd }) => {
      const front = x > 0;
      let r = Math.sin(a + (front ? 0 : 2.4) + sd * 0.35) * 0.75 * run;
      r = lerp(r, front ? 1.15 : -1.15, air);
      r = lerp(r, front ? -tilt : 0.75, sit);
      r = lerp(r, front ? 1.45 : 1.35, lie);
      g.rotation.z = r;
    });
    const wag = Math.sin(t * (10 + 6 * (o.wag || 0))) * (0.2 + 0.6 * (o.wag || 0));
    this.tail.rotation.set(wag, 0, 0.1 - sit * 0.5);
    this.head.rotation.set((o.shake || 0) * Math.sin(t * 38 + 1) * 0.7, (o.headYaw || 0) * RAD, (o.look || 0) * RAD - tilt * 0.8);
    this.ears.forEach(({ e, sd }) => {
      e.rotation.x = -sd * (0.15 + (o.shake || 0) * 0.9 + run * 0.25 * Math.abs(Math.sin(a)) + (o.ears || 0));
    });
    const pant = o.pant || 0;
    this.tongue.visible = pant > 0;
    this.tongue.position.y = -4.4 - Math.abs(Math.sin(t * 13)) * 0.6 * pant;
  }

  collarAt() { return this.collar.getWorldPosition(V3()); }
}

/** Seagull. Faces +x. */
class Gull3D {
  constructor() {
    this.root = new L3D.Node();
    const W = mat('#F4F7FA', { rough: 0.8 });
    const G = mat('#9AA7B5', { rough: 0.8 });
    const O = mat('#FFB020', { rough: 0.5 });
    const put = (m, x, y, z) => { m.position.set(x, y, z); this.root.add(m); return m; };
    put(blob('#FFFFFF', 7.5, 3.8, 3.8, { material: W }), 0, 0, 0);
    put(blob('#FFFFFF', 3, 3, 2.8, { material: W }), 6.4, 3.4, 0);
    const beak = put(mesh(geo('gull-beak', () => { const c = L3D.cone(0.9, 4, 6); c.rotateZ(-Math.PI / 2); return c; }), O, false), 10.6, 3, 0);
    beak.rotation.z = -0.15;
    put(blob('#FFFFFF', 4, 0.7, 2.4, { material: W }), -8, 0.8, 0);
    [1, -1].forEach((sd) => put(blob('#11161D', 0.55, 0.6, 0.5, { shadow: false }), 8, 4.2, sd * 2));
    this.wings = [1, -1].map((sd) => {
      const w = new L3D.Node();
      w.position.set(0, 1.6, sd * 2.4);
      const a = blob('#FFFFFF', 4.2, 0.7, 7, { material: G });
      a.position.z = sd * 6;
      const tip = new L3D.Node();
      tip.position.z = sd * 11.5;
      const b = blob('#FFFFFF', 3, 0.5, 7, { material: W });
      b.position.set(-1, 0, sd * 5);
      tip.add(b);
      w.add(a);
      w.add(tip);
      this.root.add(w);
      return { w, tip, sd };
    });
    this.legs = new L3D.Node();
    [1, -1].forEach((sd) => {
      const l = mesh(geo('gull-leg', () => L3D.tube(0.35, 0.35, 5, 5)), O, false);
      l.position.set(0, -5.4, sd * 1.4);
      this.legs.add(l);
    });
    this.root.add(this.legs);
  }

  pose(t, fly) {
    const f = Math.sin(t * 8) * (0.55 + 0.45 * Math.sin(t * 0.9));
    this.wings.forEach(({ w, tip, sd }) => {
      w.rotation.x = fly ? -sd * f * 0.6 : sd * 0.5;
      w.rotation.y = fly ? 0 : sd * 1.25;
      tip.rotation.x = fly ? -sd * Math.sin(t * 8 - 0.8) * 0.5 : 0;
    });
    this.legs.visible = !fly;
  }
}

/** Dolphin, about two metres long. Faces +x. */
class Dolphin3D {
  constructor() {
    this.root = new L3D.Node();
    const G = mat('#5F7F9C', { rough: 0.3 });
    const L = mat('#D5E0EA', { rough: 0.35 });
    const body = mesh(geo('dolphin', () => {
      const g = L3D.lathe([[0, -46], [2, -44], [4.4, -34], [8.6, -18], [11.4, 0], [11.4, 14], [9.4, 26], [6.6, 33], [3.2, 37], [2.4, 44], [0, 46]], 20);
      g.rotateZ(-Math.PI / 2);
      // A slight bow along the back, as in a leap.
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i += 1) p.setY(i, p.getY(i) - (p.getX(i) ** 2) * 0.006);
      g.smoothNormals();
      return g;
    }), G);
    this.root.add(body);
    const belly = blob('#FFFFFF', 27, 7, 8.4, { material: L });
    belly.position.set(5, -5.4, 0);
    this.root.add(belly);
    const fin = (pts, x, y, z, rx) => {
      const o = new L3D.Outline(6);
      o.moveTo(pts[0][0], pts[0][1]);
      pts.slice(1).forEach((p) => (p.length === 4 ? o.quadraticCurveTo(...p) : o.lineTo(...p)));
      const m = mesh(L3D.extrude(o, 1, 0.5, 2), G);
      m.position.set(x, y, z);
      m.rotation.x = rx;
      this.root.add(m);
    };
    fin([[8, 0], [2, 11, -8, 14], [-3, 6, -6, 0]], 0, 9, -0.5, 0);
    fin([[6, 0], [2, 9, -8, 15], [-4, 6, -5, 0]], 16, -4, 6, 2.2);
    fin([[6, 0], [2, 9, -8, 15], [-4, 6, -5, 0]], 16, -4, -6, -2.2);
    fin([[8, 0], [0, 9, -8, 16], [-5, 7, -4, 0]], -44, -12, 0, Math.PI / 2);
    fin([[8, 0], [0, 9, -8, 16], [-5, 7, -4, 0]], -44, -12, 0, -Math.PI / 2);
    [1, -1].forEach((sd) => {
      const e = blob('#11161D', 0.9, 1, 0.7, { shadow: false });
      e.position.set(30, -3, sd * 7);
      this.root.add(e);
    });
  }
}

/** Penguin on an ice floe. The penguin faces +x; floe top at y = 0. */
class Penguin3D {
  constructor() {
    this.root = new L3D.Node();
    const ice = mesh(geo('floe', () => {
      const g = L3D.tube(1, 0.86, 1, 9);
      g.scale(44, 12, 30);
      return g;
    }), mat('#DFF1FB', { rough: 0.35, flat: true }));
    ice.position.y = -6;
    this.root.add(ice);
    const b = new L3D.Node();
    this.body = b;
    b.position.set(0, 0, 4);
    this.root.add(b);
    const D = mat('#1C2430', { rough: 0.6 });
    const W = mat('#F4F7FA', { rough: 0.7 });
    const O = mat('#FF9A1F', { rough: 0.5 });
    const put = (m, x, y, z) => { m.position.set(x, y, z); b.add(m); return m; };
    put(blob('#FFFFFF', 11, 17, 12, { material: D }), 0, 18, 0);
    put(blob('#FFFFFF', 8.6, 14, 9.6, { material: W }), 3.6, 16.4, 0);
    put(blob('#FFFFFF', 7.6, 7.4, 7.4, { material: D }), 1, 38, 0);
    [1, -1].forEach((sd) => {
      put(blob('#FFFFFF', 2.2, 2.8, 2.4, { material: W, shadow: false }), 6.4, 39, sd * 3);
      put(blob('#11161D', 0.8, 1.1, 0.8, { shadow: false }), 8.3, 39.4, sd * 3);
      put(blob('#FFFFFF', 5.4, 1.4, 4, { material: O }), 4, 1.4, sd * 5);
    });
    put(mesh(geo('peng-beak', () => { const c = L3D.cone(1.9, 6, 8); c.rotateZ(-Math.PI / 2); return c; }), O, false), 10.6, 36.6, 0);
    const scarf = put(mesh(geo('scarf', () => { const c = L3D.ring(6.6, 1.9, 8, 20); c.rotateX(Math.PI / 2); return c; }), mat('#FF5F52', { rough: 0.9 })), 0.8, 31.5, 0);
    scarf.rotation.z = 0.05;
    this.arms = [1, -1].map((sd) => {
      const a = new L3D.Node();
      a.position.set(0, 27, sd * 11);
      const m = blob('#FFFFFF', 4, 9, 1.6, { material: D });
      m.position.y = -8;
      a.add(m);
      b.add(a);
      return { a, sd };
    });
  }

  /** wave: 0..1 greets with one wing. */
  pose(t, wave) {
    this.body.rotation.x = Math.sin(t * 3.4) * 0.07;
    this.arms.forEach(({ a, sd }) => {
      a.rotation.x = -sd * (0.25 + (sd > 0 ? wave * (2.1 + Math.sin(t * 9) * 0.35) : Math.sin(t * 3.4) * 0.12));
    });
  }
}

/** Snowman, about as tall as a person. Faces +x. */
function snowman3D() {
  const g = new L3D.Node();
  const S = mat('#F3F8FC', { rough: 0.85 });
  const C = mat('#20242B', { rough: 0.7 });
  const put = (m, x, y, z) => { m.position.set(x, y, z); g.add(m); return m; };
  put(blob('#FFFFFF', 23, 21, 23, { material: S }), 0, 18, 0);
  put(blob('#FFFFFF', 17, 16, 17, { material: S }), 0, 46, 0);
  put(blob('#FFFFFF', 12, 12, 12, { material: S }), 0, 69, 0);
  [40, 47, 54].forEach((y, i) => put(blob('#000000', 1.7, 1.7, 1.7, { material: C }), [16, 17, 15][i], y, 0));
  [1, -1].forEach((sd) => put(blob('#000000', 1.5, 1.7, 1.5, { material: C }), 10.6, 72.5, sd * 4));
  put(mesh(geo('carrot', () => { const c = L3D.cone(2.2, 15, 9); c.rotateZ(-Math.PI / 2); return c; }), mat('#FF7A1A', { rough: 0.7 })), 18, 69, 0);
  put(mesh(geo('hat-brim', () => L3D.tube(14, 14, 1.8, 24)), C), 0, 79.5, 0);
  put(mesh(geo('hat-top', () => L3D.tube(9.6, 9, 14, 24)), C), 0, 87, 0);
  [1, -1].forEach((sd) => {
    const arm = mesh(tubeGeo(V3(0, 50, sd * 14), V3(4, 66, sd * 42), 1.3, 6, 0.8), mat('#6B4A33', { rough: 0.95 }));
    g.add(arm);
    // Goalkeeper gloves.
    put(blob('#22E07A', 5, 6, 3, { rough: 0.6 }), 4, 69, sd * 44);
  });
  return g;
}

/** Bucket, opening up, handle on top. Origin at the handle. */
function bucket3D() {
  const g = new L3D.Node();
  const b = mesh(geo('bucket', () => {
    const c = L3D.tube(6.4, 4.8, 11, 18, true);
    c.translate(0, -11, 0);
    return c;
  }), mat('#3D8BFF', { rough: 0.45, side: L3D.DOUBLE }));
  const bot = mesh(geo('bucket-b', () => { const c = L3D.disc(4.9, 18); c.rotateX(-Math.PI / 2); return c; }), mat('#2A62B8', { side: L3D.DOUBLE }));
  bot.position.y = -16;
  const h = mesh(geo('bucket-h', () => L3D.ring(6.2, 0.45, 5, 14, Math.PI)), mat('#C3D0E0', { rough: 0.3, metal: 0.5 }));
  h.position.y = -5.6;
  g.add(b);
  g.add(bot);
  g.add(h);
  return g;
}

/** White cap with a dark peak. Child of a head. */
function captainCap3D(R) {
  const g = new L3D.Node();
  const top = blob('#F4F7FA', R * 1.12, 3.4, R * 1.08, { rough: 0.7 });
  top.position.set(-0.6, R * 0.84, 0);
  const band = mesh(geo('cap-band', () => L3D.tube(R * 0.93, R * 0.99, 3.4, 26)), mat('#1B2A44', { rough: 0.6 }));
  band.position.set(-0.4, R * 0.6, 0);
  const peak = blob('#11161D', 5, 0.7, 6.4, { rough: 0.25 });
  peak.position.set(R * 0.98, R * 0.42, 0);
  peak.rotation.z = -0.3;
  const badge = blob('#FFC107', 0.7, 1.4, 1.4, { rough: 0.3, metal: 0.4 });
  badge.position.set(R * 0.93, R * 0.72, 0);
  [top, band, peak, badge].forEach((m) => g.add(m));
  return g;
}

/**
 * Common part of the scenes: weather, tempo, clock of the comedy, breath,
 * sweat and wet clothes. A scene gives frame() and update(dt).
 */
class Stage3D {
  constructor(canvas, route, cam) {
    this.route = route;
    this.cam = cam;
    this.world = new World3D(canvas, route);
    this.drops = new Drops3D(this.world.scene, 110);
    this.world.onWrap.push((dx) => this.drops.shift(dx));
    this.look = { cloud: 0.3, rain: 0, snow: false, wind: 6, hot: 0, cold: 0 };
    this.mood = {};
    this.pace = 0;
    this.paceTarget = 0;
    this.t = 0;
    this.gag = null;
    this.gagT = 0;
    this.wet = 0;
    this.lang = 'en';
    this.acts = new Acts3D(this);
    this.extras = new Extras3D(this, route.extras);
  }

  add(o) { this.world.scene.add(o); return o; }

  /** An object fixed in the world, also one round of the route away. */
  periodic(obj, x, z, y) {
    const L = this.route.length;
    return [0, -L, L].map((o, i) => {
      const m = i ? obj.clone() : obj;
      m.position.set(x + o, y ?? this.world.heightAt(x, z), z);
      this.add(m);
      return m;
    });
  }

  setLook(look, pace, mood) {
    this.look = look;
    this.paceTarget = pace;
    this.world.setLook(look, mood || {});
    // What the people act out: snow is a matter of cold, and a storm on a
    // cool day is above all a storm.
    const m = { ...(mood || {}) };
    if (look.snow && m.cold >= 1) m.rain = 0;
    if (m.wind >= 1 && m.cold >= 1 && (look.cold || 0) < 0.3) m.cold = 0.5;
    this.mood = m;
  }

  /** Single still frame at the final pace, for reduced motion. */
  still() {
    this.pace = this.paceTarget;
    BODY.snap = true;
    this.step(0.016);
    BODY.snap = false;
  }

  step(dt) {
    this.t += dt;
    BODY.dt = dt;
    this.pace += (this.paceTarget - this.pace) * Math.min(1, dt * 1.5);
    this.extras.step(dt, this.busy);
    this.update(dt);
    const f = this.frame();
    const a = this.acts.c;
    if (a) { f.lo -= a.lo; f.hi += a.hi; f.y += a.up; }
    this.world.step(dt, f, this.cam);
    this.drops.step(dt);
    this.world.render();
  }

  resize(w, h) { this.world.resize(w, h); }

  redraw() { this.world.render(); }

  dispose() { this.world.dispose(); }

  /** Which comedy plays and for how long, while the weather says no. */
  gagClock(dt, standing) {
    const now = standing ? moodReason(this.mood) || (this.mood.calm >= 1 ? 'calm' : null) : null;
    gagStep(this, now, dt);
  }

  /** Speed that brakes and starts gently. */
  drive(target, dt, up = 60, down = 110) {
    this.vel = (this.vel || 0) + clamp(target - (this.vel || 0), -down * dt, up * dt);
    return this.vel;
  }

  /** Reaction of a standing person to the weather, mixed in by weight. */
  react(P, X, reason, w, o = {}) {
    if (!reason || w <= 0.001) return P;
    const { t } = this;
    const s = o.seed || 0;
    let R = clonePose(P);
    const Z = { handZ: 3, hand2Z: -3 };
    if (reason === 'cold') {
      const tr = tremor(t, s) * 0.5;
      R.shoulder = [R.shoulder[0] + 1 + tr, R.shoulder[1] - 0.6];
      R.head = [R.head[0] + 1 + tr * 0.6, R.head[1] + 1.6];
      R.headTilt = 9;
      const rub = Math.sin(t * 6 + s) * 2.4;
      armTo(R, true, [R.shoulder[0] + 8.5, R.shoulder[1] + 10 + rub], -1);
      armTo(R, false, [R.shoulder[0] + 10, R.shoulder[1] + 8 - rub], -1);
      Z.handZ = -5;
      Z.hand2Z = 5;
    } else {
      R = reactionPose(R, reason, t + s, { arm: [14, 13] });
      if (reason === 'rain') { Z.handZ = 5; Z.hand2Z = -5; }
      if (reason === 'wind') Z.hand2Z = -SHO_W - 3;
      if (reason === 'hot') Z.hand2Z = -SHO_W - 1;
    }
    if (o.step) {
      // Steps from foot to foot to keep warm.
      ['', '2'].forEach((k, i) => {
        const up = Math.max(0, Math.sin(t * o.step + s + i * Math.PI)) * 5;
        R[`ankle${k}`] = [R[`ankle${k}`][0] + up * 0.3, R[`ankle${k}`][1] - up];
        R[`knee${k}`] = kneeOf(R.hip, R[`ankle${k}`]);
        R[`footAng${k}`] = up * 3;
      });
    }
    X.handZ = lerp(X.handZ ?? SHO_W + 0.6, Z.handZ, w);
    X.hand2Z = lerp(X.hand2Z ?? -SHO_W - 0.6, Z.hand2Z, w);
    return blendTo(P, R, w);
  }

  face(rig, m, eyes) {
    rig.setMouth(m);
    if (m === 'frown') rig.setBrows(-0.3, 0.35);
    else if (m === 'open') rig.setBrows(0.9, 0);
    else if (m === 'laugh') rig.setBrows(0.5, -0.1);
    else rig.setBrows(0, 0);
    rig.setEyes(eyes ?? (m === 'laugh' ? 0.4 : (this.t + rig.headR) % 3.7 < 0.12 ? 0.1 : 1));
  }

  /** Breath, sweat, red cheeks and wet clothes for the given people. */
  bodies(dt, rigs, soaked = 0) {
    const m = this.mood;
    const { t } = this;
    const cold = Math.max(this.look.cold || 0, m.cold || 0);
    const hot = m.hot || 0;
    this.wet = lerp(this.wet, soaked, Math.min(1, dt * (soaked ? 4 : 0.3)));
    this.breathT = (this.breathT || 0) - dt;
    this.sweatT = (this.sweatT ?? 0.6) - dt;
    const puffNow = this.breathT <= 0;
    if (puffNow) this.breathT = 0.12;
    rigs.forEach((rig, i) => {
      rig.setBlush(Math.max(cold, hot * 0.8));
      if (!rig.root.visible) return;
      if (cold > 0.05 && puffNow && ((t + i * 1.3) % 3.2) / 3.2 < 0.3) {
        const at = rig.head.localToWorld(V3(10.5, -3.4, 0));
        const dir = rig.head.localToWorld(V3(30, -4, 0)).sub(at).normalize();
        this.world.puff(at, dir.multiplyScalar(24), 0.9, 1.9, cold * 0.55);
      }
    });
    if (hot > 0 && this.sweatT <= 0) {
      const at = rigs[Math.floor(Math.random() * rigs.length)].head.localToWorld(V3(6.5, 3, rnd(-5, 5)));
      this.drops.emit(at, V3(0, -4, 0), 1.2, 0.7, at.y - 34);
      this.sweatT = (hot >= 1 ? 0.9 : 2.8) * rnd(0.7, 1.3);
    }
    rigs[0].setWet(this.wet);
    if (this.wet > 0.25 && Math.random() < dt * 9 * this.wet) {
      const p = rigs[0].torso.getWorldPosition(V3()).add(V3(rnd(-6, 8), rnd(4, 20), rnd(-8, 8)));
      this.drops.emit(p, V3(0, 0, 0), 0.8, 0.8, p.y - 45);
    }
  }

  /** Many drops at once. */
  splash(at, n, side = 60, up = 120, size = 1.3, ground = at.y - 4, life = 0.8) {
    for (let i = 0; i < n; i += 1) {
      this.drops.emit(at.clone().add(V3(rnd(-4, 4), 0, rnd(-4, 4))), V3(rnd(-side, side), rnd(up * 0.4, up), rnd(-side, side)), life, size * rnd(0.7, 1.3), ground);
    }
  }
}

/* ------------------------------------------------------------------ *
 *  Running in 3D: a runner and his dog, about 40 seconds at full pace:
 *  over a hill, a leap over a fallen trunk, a break to stretch and drink,
 *  a sprint through the finishing tape with confetti.
 *  When the weather says no:
 *    storm  the dog flies on its leash like a kite
 *    rain   the dog shakes itself dry, right next to him
 *    cold   jogging on the spot, his nose starts to glow
 *    heat   hands on the knees, then the bottle over the head
 *  and in turns with these: leaning on the wind, a frog on the head, a
 *  penguin that joins the exercises, melting away.
 * ------------------------------------------------------------------ */
class RunScene3D extends Stage3D {
  constructor(canvas) {
    const PLAN = [
      { len: 520, v: 1 },
      { len: 480, v: 0.85, rise: 46 },
      { len: 640, v: 1 },
      { len: 480, v: 1.2, rise: -46 },
      { len: 420, v: 1 },
      { len: 0, stop: true, v: 1 },
      { len: 460, v: 1 },
      { len: 520, v: 1.5 },
      { len: 520, v: 0.95 },
    ];
    let s = 0;
    let e = 0;
    const segs = PLAN.map((g) => {
      const o = { ...g, s0: s, e0: e, s1: s + g.len };
      s += g.len;
      e += g.rise || 0;
      return o;
    });
    const L = s;
    const segAt = (x) => { const q = wrap(x, 0, L); return segs.find((g) => q >= g.s0 && q < g.s1) || segs[segs.length - 1]; };
    super(canvas, {
      length: L,
      height: (x) => { const g = segAt(x); return g.e0 + (g.rise || 0) * ease((wrap(x, 0, L) - g.s0) / (g.len || 1)); },
      beach: () => 0,
      clear: (x, z) => Math.abs(x - 1320) < 30 && z > -70 && z < 60,
      extras: { z: -78, r: 230 },
    }, V3(70, 32, 325));
    this.L = L;
    this.segAt = segAt;
    this.speed = 122;
    this.GAG = { wind: 12, rain: 11, cold: 10, hot: 12 };
    this.ACT = { wind: 'lean', rain: 'frog', cold: 'copy', hot: 'melt' };
    this.STICK = [1742, 1912];   // here he has to jump over the dog's stick
    this.LOG = 1320;
    this.STOP = segs.find((g) => g.stop).s0;
    this.FIN = segs[7].s1;
    this.STOP_T = 9.4;
    this.s = 60;
    this.vel = 0;
    this.stopT = -1;
    this.stopDone = false;
    this.ph = 0;
    this.off = 0;

    this.man = new Person3D({ kind: 'man', hairStyle: 'short', shirt: '#FF7A1A', sleeves: 'short', pants: '#1B2230', legs: 'skin', shoes: '#E8EDF4', hair: '#3A2A20', brow: '#3A2A20' });
    this.add(this.man.root);
    const band = mesh(geo('headband', () => L3D.tube(7.75, 8.35, 2.3, 28, true)), mat('#22E07A', { rough: 0.8, side: L3D.DOUBLE }), false);
    band.position.set(-0.4, 5.6, 0);
    band.scale.set(1, 1, 0.96);
    this.man.head.add(band);
    this.bottle = Bicycle3D.bottle();
    this.bottle.visible = false;
    this.man.body.add(this.bottle);
    this.dog = new Dog3D();
    this.add(this.dog.root);
    // A stick that is far too long.
    this.stick = new L3D.Node();
    rod(this.stick, '#6B4A33', [0, 0, -36], [0, 1.5, 36], 1.5, 1.1, { rough: 0.95 });
    rod(this.stick, '#6B4A33', [0, 0, 18], [6, 7, 27], 0.9, 0.5, { rough: 0.95 });
    bit(this.stick, '#5F9A3E', [3.4, 2, 2.6], [7, 8, 28]);
    this.stick.position.set(9, -3, 0);
    this.stick.rotation.y = -0.6;
    this.dog.head.add(this.stick);
    this.leash = this.add(cordMesh('#2A3445', 0.45));
    this.sweat = this.add(PROPS.puddle());
    this.sweat.visible = false;
    this.confetti = new Confetti3D(this.world.scene);
    this.world.onWrap.push((dx) => { this.confetti.shift(dx); });

    // Fallen trunk across the path.
    const trunk = new L3D.Node();
    const bark = mesh(geo('log', () => { const g = L3D.tube(7.4, 8.2, 74, 16); g.rotateX(Math.PI / 2); return g; }), mat('#6B4A33', { rough: 0.95 }));
    bark.position.y = 7;
    trunk.add(bark);
    [37.2, -37.2].forEach((z) => {
      const cut = mesh(geo('log-cut', () => L3D.disc(6.4, 16)), mat('#D9B98A', { rough: 0.9, side: L3D.DOUBLE }), false);
      cut.position.set(0, 7, z);
      trunk.add(cut);
    });
    const twig = mesh(tubeGeo(V3(0, 12, -14), V3(-9, 27, -20), 1.6, 6, 0.8), mat('#6B4A33', { rough: 0.95 }));
    trunk.add(twig);
    const sprig = blob('#5F9A3E', 4.6, 3, 4, { rough: 0.9 });
    sprig.position.set(-10, 28, -21);
    trunk.add(sprig);
    this.periodic(trunk, this.LOG, -8);

    // Finishing arch and tape.
    const arch = new L3D.Node();
    const pole = mat('#F2F6FB', { rough: 0.4 });
    [-46, 30].forEach((z) => {
      const p = mesh(geo('arch-pole', () => L3D.tube(2.2, 2.6, 132, 12)), pole);
      p.position.set(0, 66, z);
      arch.add(p);
    });
    const banner = mesh(geo('arch-banner', () => L3D.box(4, 26, 84)), mat('#FF5F52', { rough: 0.6 }));
    banner.position.set(0, 124, -8);
    arch.add(banner);
    const chk = [];
    for (let i = 0; i < 14; i += 1) for (let j = 0; j < 2; j += 1) if ((i + j) % 2) chk.push(L3D.box(4.6, 4, 6).translate(0, 116 + j * 4, -47 + i * 6));
    arch.add(mesh(mergeGeos(chk), mat('#11161D', { rough: 0.6 }), false));
    this.periodic(arch, this.FIN, -0);
    this.tape = this.add(mesh(geo('tape', () => L3D.box(0.5, 5, 72)), mat('#FFC107', { rough: 0.5 })));
    this.tapeEnds = [1, -1].map((sd) => {
      const c = new Cloth3D(10, 1, '#FFC107');
      this.man.torso.add(c.m);
      c.m.visible = false;
      return { c, sd };
    });
  }

  plan(dt) {
    if (this.stopT >= 0) {
      this.stopT += dt;
      this.vel = 0;
      if (this.stopT >= this.STOP_T || this.pace < 0.02) { this.stopT = -1; this.stopDone = true; }
      return;
    }
    let vt = this.segAt(this.s).v * this.speed * this.pace;
    if (!this.stopDone && this.pace > 0.02) {
      const d = this.STOP - this.s;
      if (d >= 0 && d < 160) {
        vt = Math.min(vt, Math.sqrt(2 * 60 * d) + 1);
        if (d <= Math.max(0.6, this.vel * dt)) { this.s = this.STOP; this.stopT = 0; this.vel = 0; return; }
      }
    }
    this.drive(vt, dt, 70, 130);
    const before = this.s;
    this.s += this.vel * dt;
    if (before < this.FIN && this.s >= this.FIN) {
      this.finT = 0;
      this.confetti.burst(V3(this.FIN + 30, this.route.height(this.FIN) + 90, -8), 90, 130);
    }
    if (this.s >= this.L) { this.s -= this.L; this.stopDone = false; }
  }

  /** Height of a leap over the trunk, d before (-) or behind it. */
  static leap(d, half, h) { return Math.abs(d) < half ? h * (1 - (d / half) ** 2) : 0; }

  update(dt) {
    const { t } = this;
    this.plan(dt);
    this.gagClock(dt, this.vel < 6 && this.stopT < 0);
    const { gag } = this;
    const gt = this.gagT;
    const st = this.stopT;
    const X = {};
    let v = this.vel;
    let mouth = v > this.speed * 1.3 ? 'open' : 'smile';
    let soaked = 0;
    let lean = 0;
    let bottle = null;
    let leash = v > 5 || st >= 0 || !!gag;
    const D = { v, wag: 0.3, pant: 1, look: 0 };
    let dogAt = [30, 0, -30];
    let dogTurn = 0;
    let dogRoll = 0;
    this.finT = (this.finT ?? 9) + dt;

    // Running, uphill with more lean.
    const slope = Math.atan2(this.route.height(this.s + 20) - this.route.height(this.s - 20), 40);
    lean = slope * 26;
    const amp = clamp(0.62 + v / 230, 0.62, 1.12);
    let jog = v;
    let jw = clamp(v / 30, 0, 1);
    let jamp = amp;
    if (gag === 'cold') { jog = 95; jw = 0.62; jamp = 0.66; }
    if (gag === 'wind') { jog = 60 * hump(gt, 1.4, 2.4, 10, 11); jw = 0.75 * hump(gt, 1.4, 2.4, 10, 11); jamp = 0.7; }
    this.ph += (jog * dt) / strideOf(GAITS.run, jamp);
    let P = gaitPose(GAITS.run, this.ph, jamp, jw, lean);

    // Leap over the trunk.
    const d = [this.LOG, ...this.STICK].map((q) => this.s - q).reduce((a, b) => (Math.abs(b) < Math.abs(a) ? b : a));
    const lift = RunScene3D.leap(d, 58, 27) * clamp(v / 60, 0, 1);
    // The dog brings a stick, falls back with it and overtakes again.
    const carry = v > 30 && this.s > 1470 && this.s < 2380;
    this.stick.visible = carry;
    if (carry) { dogAt[0] = 30 - 78 * hump(this.s, 1690, 1796, 1850, 1964); D.pant = 0; D.v = v * 1.05; }
    const la = clamp(lift / 16, 0, 1);
    if (la > 0) {
      const J = clonePose(P);
      const f = clamp((d + 58) / 116, 0, 1);
      J.hip = [0, -STAND_HIP];
      J.shoulder = [9, -STAND_HIP - 22.5];
      J.head = [14, -STAND_HIP - 32];
      J.ankle = [lerp(20, 27, Math.sin(f * Math.PI)), -STAND_HIP + lerp(26, 34, f)];
      J.ankle2 = [lerp(-27, -14, f), -STAND_HIP + lerp(24, 20, f)];
      J.knee = kneeOf(J.hip, J.ankle, true);
      J.knee2 = kneeOf(J.hip, J.ankle2);
      J.footAng = -16;
      J.footAng2 = 62;
      armTo(J, true, [-8, -STAND_HIP - 12], 1);
      armTo(J, false, [27, -STAND_HIP - 24], -1);
      P = blendTo(P, J, la);
      mouth = 'open';
    }

    // Through the tape: arms up.
    const win = hump(this.finT, 0, 0.35, 2.6, 3.3);
    if (win > 0) {
      const b = Math.sin(t * 9) * 2;
      const H = P.head;
      const c = clonePose(P);
      armTo(c, true, [H[0] - 1, H[1] - 17 + b], -1);
      armTo(c, false, [H[0] + 1, H[1] - 17 - b], -1);
      P = blendTo(P, c, win);
      X.handZ = lerp(SHO_W, 17, win);
      X.hand2Z = lerp(-SHO_W, -17, win);
      mouth = 'laugh';
    }

    // Break: stretch the thigh, touch the toes, drink.
    if (st >= 0) {
      leash = true;
      const a = hump(st, 0.6, 1.3, 3.2, 3.8);
      const b = hump(st, 3.6, 4.4, 5.6, 6.3);
      const c = hump(st, 6.2, 6.9, 8.5, 9.1);
      if (a > 0) {
        const A = standPose3(-1);
        const w = Math.sin(t * 5) * 1.2;
        A.ankle = [-13, -30];
        A.knee = kneeOf(A.hip, A.ankle);
        A.footAng = 118;
        armTo(A, true, [-14, -36], 1);
        armTo(A, false, [A.shoulder[0] + 20 + w, A.shoulder[1] + 4 + w], -1);
        A.shoulder = [A.shoulder[0] + w * 0.5, A.shoulder[1]];
        P = blendTo(P, A, a);
        X.hand2Z = lerp(-SHO_W, -20, a);
        X.handZ = lerp(SHO_W, HIP_W + 1, a);
      }
      if (b > 0) {
        const B = standPose3();
        const bob = Math.sin(t * 5) * 4;
        bend(B, 102 + bob);
        B.headTilt = 70;
        armTo(B, true, [B.shoulder[0] - 5, Math.min(-6, B.shoulder[1] + 23)], 1);
        armTo(B, false, [B.shoulder[0] - 3, Math.min(-6, B.shoulder[1] + 22)], 1);
        P = blendTo(P, B, b);
        mouth = 'frown';
      }
      if (c > 0) {
        const C = standPose3(-4);
        C.headTilt = -24;
        armTo(C, true, [C.head[0] + 13, C.head[1] + 1], -1);
        P = blendTo(P, C, c);
        X.handZ = lerp(SHO_W, 2.5, c);
        bottle = [-3, 3, lerp(0.2, 1.95, c)];
        mouth = 'calm';
      }
      D.sit = hump(st, 0.4, 1.1, 8.6, 9.2);
      D.wag = 1;
      D.look = 14;
      D.headYaw = 150 * hump(st, 1.4, 2.0, 8.2, 8.7);
    }

    // Gentle reactions, and the start of each comedy.
    let calm = !!gag;
    if (gag === 'wind') calm = gt < 1.4 || gt > 11;
    if (gag === 'rain') calm = gt < 4.2 || gt > 8.6;
    if (gag === 'hot') calm = gt < 3.4;
    if (gag && gag.endsWith('2')) calm = !acting(this);
    const { reason, w } = moodBlend(this, this.mood, dt, calm);
    P = this.react(P, X, reason, w, { step: reason === 'rain' ? 5 : 0 });
    if (gag) mouth = 'frown';
    this.off = lerp(this.off, 0, Math.min(1, dt * 3));
    let nose = 0;
    let sweat = 0;
    let manTurn = 0;

    if (gag === 'wind') {
      // The dog takes off and flies on its leash like a kite.
      const k = hump(gt, 2, 4, 9.2, 10.6);
      const g = wobble(t * 1.5, 2);
      const pull = hump(gt, 1.4, 2.4, 10, 11);
      // He turns to the dog, digs his heels in and holds on with both hands.
      const W2 = standPose3();
      W2.hip = [-5, -STAND_HIP + 5];
      W2.shoulder = rotAround([W2.hip[0], W2.hip[1] - LEG.torso], W2.hip, -15 - 6 * g * k);
      W2.head = [W2.shoulder[0] + 1.5, W2.shoulder[1] - 10.3];
      W2.headTilt = -16 * k;
      W2.ankle = [13, -3.6];
      W2.footAng = -9;
      W2.ankle2 = [-5, -3];
      W2.footAng2 = 0;
      const tug = Math.sin(t * 5.3) * 1.6;
      armTo(W2, true, [W2.shoulder[0] + 20 + tug, W2.shoulder[1] + 5 - 9 * k]);
      armTo(W2, false, [W2.shoulder[0] + 23 + tug, W2.shoulder[1] + 3 - 9 * k]);
      P = blendTo(P, W2, pull);
      X.handZ = lerp(X.handZ ?? SHO_W, 2.5, pull);
      X.hand2Z = lerp(X.hand2Z ?? -SHO_W, -2.5, pull);
      manTurn = -Math.PI * pull;
      this.off = pull * (-6 + 7 * wobble(t * 0.9, 5));
      dogAt = [lerp(30, -66, ramp(gt, 1.6, 2.6)) + 40 * ramp(gt, 10.6, 12), lerp(0, 62 + 12 * g, k), lerp(-30, -14, k)];
      dogTurn = Math.sin(t * 2.1) * 0.35 * k;
      dogRoll = k * (0.35 + 0.3 * Math.sin(t * 3.3));
      D.air = k;
      D.ears = 1.2 * k;
      D.wag = k;
      D.v = gt < 2.6 && gt > 1.6 ? 60 : 0;
      mouth = k > 0.4 ? 'open' : 'frown';
    } else if (gag === 'rain') {
      const sh = hump(gt, 4.4, 4.8, 6.4, 6.8);
      D.shake = sh;
      D.sit = 1 - ramp(gt, 3.6, 4.2) * (1 - ramp(gt, 7.4, 8));
      D.pant = 0;
      if (sh > 0.3) {
        soaked = 1;
        const at = this.dog.rig.getWorldPosition(V3()).add(V3(rnd(-10, 12), 4, 4));
        if (Math.random() < dt * 60) this.drops.emit(at, V3(rnd(-90, 60), rnd(30, 120), rnd(20, 120)), 0.8, 1.4, at.y - 24);
      }
      const k = hump(gt, 4.6, 5, 6.6, 7.4);
      if (k > 0) {
        const c = clonePose(P);
        bend(c, -9);
        armTo(c, true, [c.shoulder[0] + 17, c.shoulder[1] + 2], -1);
        armTo(c, false, [c.shoulder[0] + 18, c.shoulder[1] + 5], -1);
        P = blendTo(P, c, k);
        X.handZ = lerp(X.handZ ?? SHO_W, 9, k);
        X.hand2Z = lerp(X.hand2Z ?? -SHO_W, -13, k);
        X.headYaw = 48 * k;
        mouth = 'open';
      } else if (gt > 6.6) soaked = 0.9;
      dogAt = [24, 0, -30];
    } else if (gag === 'cold') {
      nose = hump(gt, 2, 4, 9, 10);
      D.sit = 1;
      D.pant = 0;
      D.wag = 0;
      D.shake = 0.12;
      D.look = 20;
      D.headYaw = 140;
      mouth = 'frown';
    } else if (gag === 'hot') {
      const k = hump(gt, 3.4, 4.2, 6.6, 7.2);
      const c = hump(gt, 7, 7.7, 10.2, 11);
      if (k > 0) {
        const c2 = propPose3(Math.sin(t * 7) * 2);
        P = blendTo(P, c2, k);
        X.handZ = lerp(X.handZ ?? SHO_W, HIP_W + 1, k);
        X.hand2Z = lerp(X.hand2Z ?? -SHO_W, -HIP_W - 1, k);
        mouth = 'open';
      }
      if (c > 0) {
        const C = standPose3(-3);
        C.headTilt = -20;
        armTo(C, true, [C.head[0] + 8, C.head[1] - 15], -1);
        P = blendTo(P, C, c);
        X.handZ = lerp(X.handZ ?? SHO_W, 3, c);
        bottle = [-4, 2, lerp(0.2, 2.3, c)];
        if (c > 0.9 && Math.random() < dt * 45) {
          const at = this.man.head.localToWorld(V3(rnd(-3, 4), 13, rnd(-3, 3)));
          this.drops.emit(at, V3(rnd(-18, 18), rnd(-5, 12), rnd(-14, 14)), 0.9, 1.1, this.route.height(this.s) + 0.5);
        }
        soaked = 0.6;
        mouth = 'laugh';
      }
      sweat = ramp(gt, 1, 8) * (1 - ramp(gt, 11, 12));
      D.lie = 1;
      D.look = -6;
    }
    if (gag && gag.endsWith('2')) {
      D.pant = gag === 'hot2' ? 1 : 0;
      if (gag === 'wind2' || gag === 'hot2') { D.lie = 1; D.ears = gag === 'wind2' ? 1.1 : 0; } else D.sit = 1;
      D.wag = 0.5;
      D.headYaw = 125;
      D.look = 16;
    }
    // Bees behind him: no wonder he sprints.
    const buzz = gag ? 0 : hump(this.s, 2930, 3090, 3440, 3530) * clamp(v / 60, 0, 1);
    P = this.acts.run(this.man, P, X, dt, buzz > 0.01 ? { act: 'bees', at: buzz } : { noLook: la > 0 || win > 0 || st >= 0 });
    if (this.acts.c) soaked = Math.max(soaked, this.acts.c.soaked);
    this.man.redNose.visible = nose > 0.02;
    this.man.redNose.scale.setScalar(1.9 * (0.6 + 0.4 * nose));
    this.man.redNose.material.emissiveIntensity = 0.3 + nose * (0.5 + 0.25 * Math.sin(t * 4));

    // Place the runner.
    const x = this.s + this.off;
    const y = this.route.height(x);
    this.man.root.position.set(x, y + lift, -8);
    this.man.root.rotation.y = manTurn;
    this.man.apply(P, X);
    this.face(this.man, mouth);
    this.acts.done(this.man);
    this.bottle.visible = !!bottle;
    if (bottle) placeInHand(this.bottle, this.man, ...bottle);
    this.sweat.visible = sweat > 0.01;
    this.sweat.scale.set(20 * sweat, 1, 11 * sweat);
    this.sweat.position.set(x, y + 0.7, -8);

    // The dog: beside him, jumps a moment later.
    const dx = x - this.off + dogAt[0];
    const dl = RunScene3D.leap(dx - this.LOG, 50, 30) * clamp(v / 60, 0, 1);
    if (dl > 0) D.air = clamp(dl / 14, 0, 1);
    this.dog.root.position.set(dx, this.route.height(dx) + dogAt[1] + dl, dogAt[2]);
    this.dog.root.rotation.set(dogRoll, dogTurn, Math.atan2(this.route.height(dx + 12) - this.route.height(dx - 12), 24) + (D.air && dl ? clamp(-(dx - this.LOG) / 50, -1, 1) * 0.35 : 0));
    this.dog.pose(dt, t, D);
    this.leash.visible = leash;
    if (leash) boneTo(this.leash, this.man.arm.f.hand.getWorldPosition(V3()), this.dog.collarAt(), 10);

    // Tape: whole in front of him, then in two ends on his chest.
    const fx = this.s < this.FIN ? this.FIN : this.FIN + this.L;
    this.tape.position.set(fx + 4, this.route.height(this.FIN) + 62, -8);
    this.tapeEnds.forEach(({ c, sd }) => {
      c.m.visible = this.finT < 3;
      if (!c.m.visible) return;
      // Around the chest and then fluttering behind him.
      const len = 40 * (1 - ramp(this.finT, 2.4, 3) * 0.95);
      c.shape((a, b) => {
        const u = a * 2.2;
        const w = Math.max(0, u - 1);
        const q = Math.min(1, u) * 1.7;
        return [Math.cos(q) * 7 - w * len * 0.8, 17 - b * 4.4 - w * 5 + Math.sin(w * 6 - t * 15 + sd) * 3 * w, sd * (Math.sin(q) * 10.6 + w * 6 + Math.sin(w * 5 - t * 12) * 2.5 * w)];
      });
    });
    this.confetti.step(dt, this.look.wind, this.route.height(this.FIN));

    // Puddles splash under the shoes in the rain.
    if (v > 30 && this.look.rain > 0.1 && !this.look.snow && Math.random() < dt * 9) this.splash(V3(x + rnd(-8, 8), y + 1, -4), 2, 30, 50, 0.8);
    this.bodies(dt, [this.man], soaked);
  }

  frame() {
    const b = this.man.root.position;
    const kite = this.gag === 'wind' ? hump(this.gagT, 1.2, 2.4, 10, 11.5) : 0;
    const x = this.s + 6;
    return { x, z: -8, y: this.route.height(this.s) + 50 + kite * 8 + (b.y - this.route.height(b.x)) * 0.3, lz: -14, lo: x - 30 - 62 * kite, hi: x + 46 };
  }
}

/* ------------------------------------------------------------------ *
 *  On the water: open sea with a green coast, a lighthouse, buoys,
 *  other boats, dolphins and gulls. Used by the motorboat and the
 *  sailing boat, which only bring their own boat and crew.
 * ------------------------------------------------------------------ */

/**
 * A boat's skin from its lines. o = { x0, x1, beam(f), top(f), keel(f) }
 * with f = 0 at the stern and 1 at the bow; u0..u1 is the part of the
 * side from the keel (0) to the rim (1), both sides when both is set.
 */
function hullSkin(o, u0, u1, grow, side) {
  const nx = 36;
  const nu = 14;
  return L3D.gridShape(nx, nu, (i, j) => {
    const f = i / nx;
    const u = side ? (side > 0 ? lerp(u0, u1, j / nu) : lerp(-u1, -u0, j / nu)) : lerp(-1, 1, j / nu);
    const a = Math.abs(u);
    const k = o.keel(f);
    return [lerp(o.x0, o.x1, f), k + (o.top(f) - k) * a ** 2.6, Math.sign(u) * (o.beam(f) * a ** 0.6 + (a > 0.01 ? grow : 0)), 0, 1, 0];
  }).smoothNormals();
}

/** Flat sheet across the boat between f0 and f1; y(f), half width w(f). */
function deckSheet(o, f0, f1, y, w, camber = 0) {
  return L3D.gridShape(24, 6, (i, j) => {
    const f = lerp(f0, f1, i / 24);
    const s = 1 - (2 * j) / 6;
    return [lerp(o.x0, o.x1, f), y(f) + camber * (1 - s * s), w(f) * s, 0, 1, 0];
  }).smoothNormals();
}

/** Hull with stripe, decks, floor, rim and stern as one Node. */
function boatHull(key, o, c) {
  const g = new L3D.Node();
  const at = (f) => lerp(o.x0, o.x1, f);
  const put = (k, make, m) => { const q = mesh(geo(`${key}-${k}`, make), m); g.add(q); return q; };
  put('skin', () => hullSkin(o, 0, 1, 0, 0), mat(c.hull, { rough: 0.3, side: L3D.DOUBLE }));
  const sm = mat(c.stripe, { rough: 0.4, side: L3D.DOUBLE });
  [1, -1].forEach((sd) => put(`stripe${sd}`, () => hullSkin(o, 0.87, 0.94, 0.5, sd), sm));
  // Stern: a flat board.
  put('stern', () => {
    const pos = [];
    const p = (u) => { const a = Math.abs(u); return [at(0) - 0.2, o.keel(0) + (o.top(0) - o.keel(0)) * a ** 2.6, Math.sign(u) * o.beam(0) * a ** 0.6]; };
    for (let i = 0; i < 20; i += 1) pos.push(at(0) - 0.2, o.top(0), 0, ...p(-1 + i / 10), ...p(-1 + (i + 1) / 10));
    return new L3D.Geometry().put('position', pos).smoothNormals();
  }, mat(c.hull, { rough: 0.3, side: L3D.DOUBLE }));
  const wood = mat(c.deck, { rough: 0.7, side: L3D.DOUBLE });
  put('fore', () => deckSheet(o, o.cock[1], 1, (f) => o.top(f) - 1, (f) => o.beam(f) * 0.98, 3), wood);
  put('aft', () => deckSheet(o, 0, o.cock[0], (f) => o.top(f) - 1, (f) => o.beam(f) * 0.98, 1), wood);
  // Side decks along the cockpit, its floor and its walls.
  const inner = (f) => o.beam(f) * 0.98 - o.sideDeck;
  [1, -1].forEach((sd) => {
    put(`side${sd}`, () => L3D.gridShape(20, 1, (i, j) => {
      const f = lerp(o.cock[0], o.cock[1], i / 20);
      const w = (sd > 0) === (j === 0) ? o.beam(f) * 0.98 : inner(f);
      return [at(f), o.top(f) - 1, sd * w, 0, 1, 0];
    }).smoothNormals(), wood);
    put(`wall${sd}`, () => L3D.gridShape(20, 1, (i, j) => {
      const f = lerp(o.cock[0], o.cock[1], i / 20);
      return [at(f), j ? o.top(f) - 1 : o.floor, sd * inner(f), 0, 1, 0];
    }).smoothNormals(), mat(c.inside, { rough: 0.7, side: L3D.DOUBLE }));
  });
  put('floor', () => deckSheet(o, o.cock[0], o.cock[1], () => o.floor, inner), mat(c.floor, { rough: 0.8, side: L3D.DOUBLE }));
  o.cock.forEach((f, i) => put(`end${i}`, () => {
    const b = L3D.box(1.2, o.top(f) - o.floor, inner(f) * 2);
    return b.translate(at(f), (o.top(f) + o.floor) / 2 - 1, 0);
  }, mat(c.inside, { rough: 0.7, side: L3D.DOUBLE })));
  // Rim all around.
  put('rim', () => {
    const list = [];
    [1, -1].forEach((sd) => {
      for (let i = 0; i < 22; i += 1) {
        const q = [i / 22, (i + 1) / 22].map((f) => V3(at(f), o.top(f), sd * o.beam(f)));
        list.push(tubeGeo(q[0], q[1], 1.3, 6));
      }
    });
    return mergeGeos(list);
  }, mat(c.rim, { rough: 0.35, metal: 0.2 }));
  return g;
}

/** Foam on the water: flat white patches that spread and vanish. */
class Foam3D {
  constructor(stage, n = 130) {
    this.stage = stage;
    this.m = new L3D.Swarm(geo('foam-disc', () => { const d = L3D.disc(1, 12); d.rotateX(-Math.PI / 2); return d; }),
      L3D.plain({ color: '#F4FAFF', transparent: true, opacity: 0.5, depthWrite: false }), n);
    this.m.cull = false;
    this.list = Array.from({ length: n }, () => ({ age: 1, x: 0, z: 0, vx: 0, vz: 0, r: 4, life: 1 }));
    this.m4 = new L3D.Mat4();
    this.q = new L3D.Quat();
    stage.add(this.m);
    stage.world.onWrap.push((dx) => this.list.forEach((f) => { f.x += dx; }));
  }

  emit(x, z, vx, vz, r, life) {
    const f = this.list.find((q) => q.age >= 1);
    if (f) Object.assign(f, { age: 0, x, z, vx, vz, r, life });
  }

  step(dt) {
    const W = this.stage.world;
    this.list.forEach((f, i) => {
      if (f.age >= 1) this.m4.makeScale(0, 0, 0);
      else {
        f.age += dt / f.life;
        f.x += f.vx * dt;
        f.z += f.vz * dt;
        f.vx *= Math.exp(-dt * 1.2);
        f.vz *= Math.exp(-dt * 1.2);
        const s = Math.max(0, f.r * (0.5 + f.age * 1.3) * (f.age > 0.55 ? (1 - f.age) / 0.45 : 1));
        this.m4.compose(V3(f.x, W.waterAt(f.x, f.z) + 1.1 + (i % 7) * 0.06, f.z), this.q, V3(s * 1.5, 1, s * 0.8));
      }
      this.m.setMatrixAt(i, this.m4);
    });
    this.m.matrices.needsUpdate = true;
  }
}

class WaterScene3D extends Stage3D {
  constructor(canvas, cam) {
    const L = 6400;
    const tau = Math.PI * 2;
    super(canvas, {
      length: L,
      style: 'water',
      z0: -760,
      z1: -740,
      treeZ: -930,
      height: () => SEA_Y - 60,
      beach: () => 0,
      extras: { water: true, z: -118, r: 330, sky: 116, size: 1.15 },
      // A coast with hills, bays and gaps to the open sea.
      land: (x, z) => {
        const d = -z - 800;
        if (d < 0) return SEA_Y - 40;
        const h = 62 + 70 * Math.sin((tau * 2 * x) / L + 0.6) + 52 * Math.sin((tau * 5 * x) / L + 2.1) + 22 * Math.sin((tau * 11 * x) / L) + 18 * Math.sin(z * 0.012 + (tau * 3 * x) / L);
        return SEA_Y - 26 + ease(d / 420) * h - Math.max(0, d - 950) * 0.3;
      },
    }, cam);
    this.L = L;
    this.s = 0;
    this.GAG = { wind: 13, rain: 11, cold: 13, hot: 11, calm: 13 };
    this.white = new Drops3D(this.world.scene, 130, '#F4FAFF');
    this.world.onWrap.push((dx) => this.white.shift(dx));
    this.foam = new Foam3D(this);

    // Lighthouse on its rock.
    const lh = new L3D.Node();
    const rock = mat('#6F7681', { rough: 0.95, flat: true });
    [[0, 0, 0, 74, 34, 54], [-54, -6, 14, 40, 22, 34], [58, -6, 8, 44, 20, 32]].forEach(([x, y, z, a, b, c], i) => {
      const r = mesh(geo('rock', () => L3D.ball(1, 9, 6)), rock);
      r.position.set(x, y, z);
      r.scale.set(a, b, c);
      r.rotation.y = i * 1.3;
      lh.add(r);
    });
    for (let i = 0; i < 5; i += 1) {
      const r0 = 21 - i * 2;
      const b = mesh(geo(`lh-${i}`, () => L3D.tube(r0 - 2, r0, 34, 24)), mat(i % 2 ? '#F4F6F8' : '#D8453C', { rough: 0.6 }));
      b.position.y = 46 + i * 34;
      lh.add(b);
    }
    const gal = mesh(geo('lh-gal', () => L3D.tube(16, 16, 3, 24)), mat('#2A3445', { rough: 0.6 }));
    gal.position.y = 200;
    lh.add(gal);
    const lamp = mesh(geo('lh-lamp', () => L3D.tube(8, 8, 18, 16)), mat('#FFE9A8', { rough: 0.3, emissive: '#FFD873', emissiveIntensity: 0.8 }));
    lamp.position.y = 210;
    lh.add(lamp);
    const roof = mesh(geo('lh-roof', () => L3D.cone(13, 14, 20)), mat('#D8453C', { rough: 0.6 }));
    roof.position.y = 226;
    lh.add(roof);
    this.periodic(lh, 1500, -560, SEA_Y);
    this.periodic(lh.clone(), 4700, -620, SEA_Y);

    // Buoys, red and green in turns.
    this.buoys = [];
    for (let i = 0; i < 8; i += 1) {
      const b = new L3D.Node();
      const col = mat(i % 2 ? '#22A85A' : '#E0453A', { rough: 0.45 });
      const body = mesh(geo('buoy', () => L3D.lathe([[0, -8], [10, -6], [12, 0], [10, 5], [5, 9], [3.6, 26], [0, 27]], 20)), col);
      const ringM = mesh(geo('buoy-r', () => L3D.tube(4.9, 5.4, 4, 16)), mat('#F4F6F8', { rough: 0.5 }));
      ringM.position.y = 13;
      const top = blob('#FFC107', 2.4, 2.4, 2.4, { rough: 0.3, emissive: '#FFC107', emissiveIntensity: 0.4 });
      top.position.y = 29;
      [body, ringM, top].forEach((m) => b.add(m));
      this.add(b);
      this.buoys.push({ b, x: 300 + i * (L / 8), z: i % 2 ? -150 : -105 });
    }

    // Other boats far out.
    this.traffic = [
      { o: PROPS.sailboat(), x: 400, z: -430, v: -26, s: 0.95 },
      { o: PROPS.sailboat(), x: 2600, z: -590, v: -20, s: 1 },
      { o: PROPS.motorboat(), x: 1900, z: -360, v: -95, s: 0.8 },
    ];
    this.traffic.forEach((b) => { b.o.scale.setScalar(b.s); this.add(b.o); });

    this.dolphins = [0, 1].map((i) => {
      const d = new Dolphin3D();
      d.root.visible = false;
      this.add(d.root);
      return { d, i, k: -1 };
    });
    this.dolT = 5;
    this.gull = new Gull3D();
    this.add(this.gull.root);
    this.gull2 = new Gull3D();
    this.add(this.gull2.root);
    this.penguin = new Penguin3D();
    this.penguin.root.visible = false;
    this.add(this.penguin.root);
    this.bucket = bucket3D();
    this.bucket.visible = false;

    this.boat = this.add(new L3D.Node());     // place, turn and pitch
    this.hull = new L3D.Node();               // rolls inside
    this.boat.add(this.hull);
    this.lift = 0;
    this.pitch = 0;
  }

  /** Boat on the waves: mean height and slopes under its length. */
  float(half, dt) {
    const W = this.world;
    const w = (dx, dz) => W.waterAt(this.s + dx, dz);
    const y = (w(-half * 0.6, 0) + w(0, 0) * 2 + w(half * 0.6, 0)) / 4;
    const p = Math.atan2(w(half * 0.7, 0) - w(-half * 0.7, 0), half * 1.4);
    const r = Math.atan2(w(0, 26) - w(0, -26), 52);
    const k = Math.min(1, dt * 7);
    this.fy = this.fy === undefined ? y : lerp(this.fy, y, k);
    this.fp = lerp(this.fp || 0, p, k);
    this.fr = lerp(this.fr || 0, r, k);
  }

  /** Everything around the boat. */
  around(dt) {
    const { t } = this;
    const W = this.world;
    const c = this.s;
    const near = (x) => c + wrap(x - c, -this.L / 2, this.L / 2);
    this.buoys.forEach((q, i) => {
      const x = near(q.x);
      q.b.position.set(x, W.waterAt(x, q.z), q.z);
      q.b.rotation.z = Math.sin(t * 1.4 + i) * 0.14;
      q.b.rotation.x = Math.sin(t * 1.1 + i * 2) * 0.1;
    });
    this.traffic.forEach((q, i) => {
      q.x += q.v * dt;
      const x = c + wrap(q.x - c, -1500, 1500);
      q.o.position.set(x, W.waterAt(x, q.z), q.z);
      q.o.rotation.z = Math.sin(t * 0.9 + i) * 0.03;
    });

    // Dolphins leap alongside now and then, one after the other.
    const nice = this.vel > 40;
    this.dolT -= dt;
    if (this.dolT <= 0 && nice) {
      this.dolphins.forEach((q) => { q.k = -q.i * 0.45; q.x = c + 80 + this.vel * 0.55 - q.i * 62; q.z = -78 - q.i * 26; q.on = true; });
      this.dolT = rnd(8, 13);
    }
    this.dolphins.forEach((q) => {
      q.d.root.visible = false;
      if (!q.on) return;
      q.k += dt / 1.25;
      if (q.k < 0) return;
      const x = q.x + (this.vel * 0.7 + 60) * 1.25 * q.k;
      const h = Math.sin(clamp(q.k, 0, 1) * Math.PI);
      if (!q.up) { q.up = true; this.burstAt(x, q.z, 9); }
      q.d.root.visible = true;
      q.d.root.position.set(x, SEA_Y - 26 + 84 * h, q.z);
      q.d.root.rotation.z = Math.cos(clamp(q.k, 0, 1) * Math.PI) * 0.95;
      if (q.k >= 1) { q.on = false; q.up = false; this.burstAt(x, q.z, 14); }
    });

    // White caps in strong wind.
    const wind = this.look.wind || 0;
    if (wind > 22 && Math.random() < dt * (wind - 18) * 0.55) {
      const z = rnd(-330, 170);
      this.foam.emit(c + rnd(-420, 420), z, -wind * 0.5, 0, rnd(5, 12), rnd(1.2, 2));
    }

    // Penguin on its floe, only when it is far too cold.
    const g = this.gag === 'cold';
    this.penguin.root.visible = g;
    if (g) {
      const k = this.gagT / this.GAG.cold;
      const x = c + lerp(330, -330, k);
      const z = this.floeZ || 82;
      this.penguin.root.position.set(x, W.waterAt(x, z) + 4, z);
      this.penguin.root.rotation.set(Math.sin(t * 1.3) * 0.04, -1.1, Math.sin(t * 1.1) * 0.05);
      this.penguin.pose(t, hump(k, 0.3, 0.36, 0.72, 0.78));
    }
    this.foam.step(dt);
    this.white.step(dt);
  }

  /** White splash on the water. */
  burstAt(x, z, n) {
    const y = this.world.waterAt(x, z);
    for (let i = 0; i < n; i += 1) this.white.emit(V3(x + rnd(-8, 8), y + 1, z + rnd(-6, 6)), V3(rnd(-34, 34), rnd(50, 135), rnd(-30, 30)), 0.8, rnd(1, 2.2), y - 3);
    for (let i = 0; i < 3; i += 1) this.foam.emit(x + rnd(-10, 10), z + rnd(-6, 6), 0, 0, rnd(7, 13), 1.4);
  }

  /** Gulls sail along; on calm stretches one sits down on the boat. */
  gulls(perch, sit) {
    const { t } = this;
    const c = this.s;
    const windy = this.look.wind > 34 || this.look.rain > 0.5;
    const a = V3(c - 40 + Math.sin(t * 0.37) * 90, 96 + Math.sin(t * 0.8) * 10, -70 + Math.cos(t * 0.37) * 40);
    this.sitW = lerp(this.sitW || 0, sit && !windy ? 1 : 0, 0.03);
    const on = this.sitW > 0.985;
    const p = V3().lerpVectors(a, perch, ease(this.sitW));
    this.gull.root.position.copy(p);
    this.gull.root.rotation.set(0, on ? 0 : Math.sin(t * 0.37) * 0.4, 0);
    this.gull.root.visible = !windy;
    this.gull.pose(t, !on);
    this.gull2.root.position.set(c + 130 + Math.sin(t * 0.29 + 2) * 120, 128 + Math.sin(t * 0.7) * 12, -190);
    this.gull2.pose(t + 1.7, true);
    this.gull2.root.visible = !windy;
  }

  /**
   * One round of bailing with the bucket (seconds u of 1.7): scoop, lift,
   * throw over the side. Returns the hand in the person's own frame.
   */
  bail(rig, u, low, throwTo) {
    const hand = keyed([[0, low], [0.35, [low[0], low[1] + 5]], [0.8, [low[0] - 1, low[1] - 26]], [1.05, throwTo], [1.3, throwTo], [1.7, low]], u, lerpPt);
    this.bucket.visible = true;
    const tip = keyed([[0.8, 0], [1.05, 1.7], [1.3, 1.7], [1.6, 0]], u, lerp);
    if (u > 0.95 && u < 1.2) {
      const at = this.bucket.localToWorld(V3(0, -4, 0));
      const dir = V3(throwTo[0] - low[0], 0, 0);
      const to = rig.body.localToWorld(dir).sub(rig.body.localToWorld(V3())).normalize();
      for (let i = 0; i < 3; i += 1) this.drops.emit(at, V3(to.x * 90 + rnd(-20, 20), rnd(30, 70), to.z * 90 + rnd(-20, 20)), 0.9, 1.5, SEA_Y);
    }
    return { hand, tip };
  }
}

/* ------------------------------------------------------------------ *
 *  Motorboat in 3D: a couple in a fast little boat: cruising, a sprint
 *  over the waves with real hops, an easy stretch where they wave and a
 *  gull sits down on the bow; dolphins leap alongside.
 *  When the weather says no, the boat lies still on the waves:
 *    storm  his cap flies off, a big wave comes over the side
 *    rain   he bails out the water, she keeps the umbrella
 *    cold   a penguin on an ice floe drifts by and greets
 *    heat   a bucket of sea water over the head
 * ------------------------------------------------------------------ */
class BoatScene3D extends WaterScene3D {
  constructor(canvas) {
    super(canvas, V3(110, 92, 455));
    this.PLAN = [[1300, 1, 'cruise'], [1500, 1.6, 'sprint'], [1000, 1, 'cruise'], [900, 0.5, 'easy'], [1700, 1.15, 'cruise']];
    this.speed = 205;
    this.ACT = { wind: 'undies', rain: 'fish', cold: 'breath', hot: 'fan' };
    // A sheep on water skis comes along on the last stretch.
    this.skier = new L3D.Node();
    const sheep = FIG.sheep();
    this.skiBody = new L3D.Node();
    sheep.g.rotation.z = 0.55;
    sheep.g.position.set(4, 0, 0);
    this.skiBody.add(sheep.g);
    [1, -1].forEach((sd) => { rod(this.skiBody, '#FFC107', [-22, 1, sd * 6], [18, 1, sd * 6], 1.6); rod(this.skiBody, '#FFC107', [18, 1, sd * 6], [27, 7, sd * 6], 1.6); });
    shades(sheep.h, 6.6, 2, 2.4, 2);
    this.skier.add(this.skiBody);
    this.skiSheep = sheep;
    this.add(this.skier);
    this.skiRope = this.add(cordMesh('#FFE08A', 0.5));
    this.lap = 0;
    this.easyT = 0;
    const o = {
      x0: -104,
      x1: 126,
      beam: (f) => 39 * (f < 0.5 ? 0.9 + 0.2 * f : Math.sqrt(Math.max(0.0009, 1 - ((f - 0.5) / 0.5) ** 2.4))),
      top: (f) => 31 + 13 * f * f,
      keel: (f) => (f < 0.55 ? -14 : -14 + 50 * ((f - 0.55) / 0.45) ** 2.4),
      cock: [0.1, 0.6],
      sideDeck: 7,
      floor: 9,
    };
    this.hull.add(boatHull('motor', o, { hull: '#F4F6F8', stripe: '#3D8BFF', deck: '#E9EDF2', inside: '#DCE3EB', floor: '#B98F62', rim: '#A9B8C9' }));
    const put = (m, x, y, z) => { m.position.set(x, y, z); this.hull.add(m); return m; };
    const red = mat('#E0453A', { rough: 0.6 });
    const dark = mat('#1B2230', { rough: 0.4 });
    // Seats: one at the wheel, a bench at the back.
    put(mesh(geo('seat', () => L3D.box(22, 5, 24)), red), 2, 26, 13);
    put(mesh(geo('seat-b', () => L3D.box(5, 24, 24)), red), -12, 38, 13);
    put(mesh(geo('seat-f', () => L3D.tube(3, 4, 16, 12)), dark), 2, 16, 13);
    put(mesh(geo('bench-m', () => L3D.box(22, 16, 52)), red), -62, 18, 0);
    put(mesh(geo('bench-mb', () => L3D.box(5, 16, 54)), red), -75, 34, 0);
    // Dashboard, wheel, windscreen.
    put(mesh(geo('dash-m', () => L3D.box(12, 30, 62)), mat('#E9EDF2', { rough: 0.5 })), 34, 25, 0);
    this.wheel = put(mesh(geo('wheel-m', () => { const r = L3D.ring(8, 1.1, 8, 24); r.rotateY(Math.PI / 2); return r; }), dark), 25, 41, 13);
    this.wheel.rotation.z = 0.35;
    const glass = put(new L3D.Mesh(geo('screen-m', () => L3D.gridShape(14, 1, (i, j) => {
      const a = (i / 14 - 0.5) * 2;
      return [40 - a * a * 16 - j * 11, 37 + j * 24, -a * 34 * (1 - j * 0.08), 1, 0, 0];
    }).smoothNormals()), L3D.lit({ color: '#9FD0F0', roughness: 0.08, metalness: 0.2, transparent: true, opacity: 0.38, side: L3D.DOUBLE, depthWrite: false })), 0, 0, 0);
    glass.receiveShadow = false;
    put(mesh(geo('screen-r', () => {
      const pt3 = (i) => { const a = (i / 14 - 0.5) * 2; return V3(29 - a * a * 16, 61, -a * 31.3); };
      return mergeGeos(Array.from({ length: 14 }, (_, i) => tubeGeo(pt3(i), pt3(i + 1), 0.9, 6)));
    }), mat('#A9B8C9', { rough: 0.3, metal: 0.5 })), 0, 0, 0);
    // Outboard motor.
    const eng = new L3D.Node();
    eng.position.set(-113, 34, 0);
    const cowl = blob('#1B2230', 11, 12, 9, { material: dark });
    cowl.position.y = 8;
    eng.add(cowl);
    const stripe = mesh(geo('eng-s', () => L3D.box(16, 2, 18.6)), mat('#3D8BFF', { rough: 0.4 }));
    stripe.position.y = 6;
    eng.add(stripe);
    const leg = mesh(geo('eng-l', () => L3D.box(8, 44, 5)), dark);
    leg.position.y = -20;
    eng.add(leg);
    this.hull.add(eng);
    this.engine = eng;
    // Flag at the stern.
    put(mesh(tubeGeo(V3(-98, 32, -26), V3(-106, 74, -26), 0.8, 6), mat('#C3D0E0', { rough: 0.4 })), 0, 0, 0);
    this.flag = new Cloth3D(8, 3, '#FF7A1A');
    this.hull.add(this.flag.m);

    this.man = new Person3D({ kind: 'man', hairStyle: 'short', shirt: '#1F3A5F', sleeves: 'long', pants: '#E8E2D4', shoes: '#F4F7FA', hair: '#5E4E40', brow: '#4A3426' });
    this.man.root.position.set(1, o.floor, 13);
    this.hull.add(this.man.root);
    this.cap = captainCap3D(this.man.headR);
    this.man.head.add(this.cap);
    this.flyCap = captainCap3D(this.man.headR);
    this.flyCap.visible = false;
    this.add(this.flyCap);
    this.woman = new Person3D({ kind: 'woman', shirt: '#FF7A1A', pants: SKIN3, legs: 'skin', skirt: '#F2F6FB', shoes: '#C0392B', hair: '#6B3A1E', brow: '#4A2A16', sleeves: 'short', scale: 0.92 });
    this.woman.root.position.set(-62, o.floor, 4);
    this.hull.add(this.woman.root);
    this.umbrella = PROPS.umbrella();
    this.umbrella.visible = false;
    this.umbrella.scale.setScalar(0.9);
    this.hull.add(this.umbrella);
    this.man.body.add(this.bucket);
    this.hop = 0;
    this.hopV = 0;
    this.hopT = 1;
  }

  update(dt) {
    const { t } = this;
    // Where on the route, and how fast.
    let q = wrap(this.s, 0, this.L);
    const seg = this.PLAN.find((g) => { if (q < g[0]) return true; q -= g[0]; return false; }) || this.PLAN[4];
    const mode = seg[2];
    this.drive(seg[1] * this.speed * this.pace, dt, 90, 90);
    this.s += this.vel * dt;
    if (this.s >= this.L) { this.s -= this.L; this.lap += 1; }
    this.easyT = mode === 'easy' ? this.easyT + dt : 0;
    this.gagClock(dt, this.vel < 12 && this.paceTarget < 0.02);
    const { gag } = this;
    const gt = this.gagT;
    const v = this.vel / this.speed;
    const W = this.world;

    // Hops over the waves in the sprint.
    this.float(104, dt);
    this.hopT -= dt;
    if (mode === 'sprint' && v > 1.25 && this.hop <= 0 && this.hopT <= 0) { this.hopV = 62; this.hopT = rnd(1.5, 2.6); this.hop = 0.01; }
    if (this.hop > 0) {
      this.hopV -= 150 * dt;
      this.hop += this.hopV * dt;
      if (this.hop <= 0) {
        this.hop = 0;
        for (let i = 0; i < 26; i += 1) this.white.emit(V3(this.s + rnd(10, 80), SEA_Y + 3, rnd(-1, 1) > 0 ? 40 : -40), V3(this.vel * 0.55 + rnd(-40, 40), rnd(50, 150), rnd(-70, 70)), 0.9, rnd(1.2, 2.6), SEA_Y - 3);
      }
    }
    const plane = clamp(v, 0, 1.6);
    this.pitch = lerp(this.pitch, plane * 0.062 + (this.hop > 0 ? clamp(this.hopV * 0.0022, -0.09, 0.12) : 0), Math.min(1, dt * 5));
    const rough = 1 + (gagKind(gag) === 'wind' ? 1.1 : 0);
    this.boat.position.set(this.s, this.fy + plane * 6 + this.hop, 0);
    this.boat.rotation.set(0, Math.sin(t * 0.5) * 0.05 * v, this.fp * (1 - plane * 0.35) * rough + this.pitch);
    this.hull.rotation.x = -this.fr * rough + Math.sin(t * 0.5 + 0.4) * 0.05 * v + (gagKind(gag) === 'wind' ? Math.sin(t * 1.9) * 0.1 : Math.sin(t * 1.2) * 0.02);
    this.engine.rotation.z = -0.06 * plane;

    // Wake and spray.
    if (v > 0.12) {
      const n = v * 34 * dt;
      for (let i = 0; i < n + Math.random() - 0.5; i += 1) {
        const sd = Math.random() < 0.5 ? 1 : -1;
        this.foam.emit(this.s - 112 + rnd(-8, 4), rnd(-14, 14), -10, sd * rnd(4, 16), rnd(6, 12) * Math.min(1.2, 0.5 + v), rnd(1.3, 2.1));
        this.foam.emit(this.s + rnd(-30, 50), sd * 40, 0, sd * rnd(22, 44) * v, rnd(4, 8), rnd(0.9, 1.5));
      }
      if (this.hop <= 0 && Math.random() < v * dt * 46) {
        const sd = Math.random() < 0.6 ? 1 : -1;
        this.white.emit(V3(this.s + rnd(20, 66), this.fy + 5, sd * 36), V3(this.vel * 0.5, rnd(30, 80) * v, sd * rnd(30, 80) * v), 0.7, rnd(0.9, 1.9), SEA_Y - 3);
        this.white.emit(V3(this.s - 114, this.fy + 4, rnd(-7, 7)), V3(this.vel * 0.3, rnd(40, 95) * v, rnd(-20, 20)), 0.7, rnd(0.9, 1.9), SEA_Y - 3);
      }
    }

    // ----- crew -----
    const M = sitPose3(21, -3 + 5 * Math.max(0, plane - 0.9), [23, 18]);
    const F = sitPose3(20, -7, [22, 18]);
    const XM = {};
    const XF = {};
    const steer = Math.sin(t * 0.9) * 0.25;
    this.wheel.rotation.x = steer;
    const grip = [21.5, -33.5];
    armTo(M, true, [grip[0], grip[1] + steer * 4], -1);
    armTo(M, false, [grip[0], grip[1] - steer * 4], -1);
    XM.handZ = 7.5;
    XM.hand2Z = -7.5;
    let mm = 'smile';
    let mf = v > 1.3 ? 'laugh' : 'smile';
    let soaked = 0;
    let capOn = true;
    let umb = false;
    this.bucket.visible = false;
    if (v > 1.3) {
      // She throws her arms up in the sprint.
      const k = ramp(v, 1.3, 1.5);
      armTo(F, true, lerpPt(F.hand, [F.head[0] + 2 + Math.sin(t * 8) * 2, F.head[1] - 16], k), -1);
      armTo(F, false, lerpPt(F.hand2, [F.head[0] - 1 - Math.sin(t * 8) * 2, F.head[1] - 16], k), -1);
      XF.handZ = 16;
      XF.hand2Z = -16;
    } else if (mode === 'easy' && !gag && this.lap % 2 === 0) {
      XF.headYaw = -62;
    } else if (mode === 'easy' && !gag) {
      // Both turn to the viewer and wave.
      XF.headYaw = -62;
      XM.headYaw = -50;
      armTo(F, true, [F.shoulder[0] + 9 + Math.sin(t * 9) * 4, F.shoulder[1] - 19], -1);
      XF.handZ = 19;
    }
    // While it is a no: hands off the wheel, gentle reactions.
    const second = !!gag && gag.endsWith('2');
    const own = (gag === 'rain') || (gag === 'hot' && gt > 3.4 && gt < 8.6) || (gag === 'wind' && gt > 2.2) || acting(this);
    const { reason, w } = moodBlend(this, this.mood, dt, !!gag && !own);
    let P = this.react(M, XM, reason, w);
    let Q = this.react(F, XF, gag === 'rain' ? null : second ? gagKind(gag) : reason, second ? 1 : w, { seed: 2.4 });
    if (gag) { mm = 'frown'; mf = 'frown'; }
    if (second && gt > 2.6 && gt < 11) { mf = 'laugh'; XF.headYaw = 0; }

    if (gag === 'wind') {
      const k = ramp(gt, 2.2, 2.8) * (1 - ramp(gt, 12, 12.8));
      // Holds on to the wheel, low; one hand goes after the cap.
      const c = sitPose3(20, 16, [23, 18]);
      armTo(c, true, [grip[0], grip[1]], -1);
      armTo(c, false, [grip[0], grip[1]], -1);
      const reach = hump(gt, 3, 3.4, 4.6, 5.2);
      armTo(c, true, lerpPt(c.hand, [c.head[0] - 13, c.head[1] - 15], reach), -1);
      P = blendTo(P, c, k);
      XM.handZ = 7.5;
      XM.hand2Z = -7.5;
      const f2 = sitPose3(20, 24, [22, 18]);
      armTo(f2, true, [f2.head[0] + 2, f2.head[1] - 7], -1);
      armTo(f2, false, [f2.head[0] - 2, f2.head[1] - 7], 1);
      Q = blendTo(Q, f2, k);
      XF.handZ = 6;
      XF.hand2Z = -6;
      capOn = gt < 3 || gt > 12.4;
      if (reach > 0.1) mm = 'open';
      if (gt > 6.6 && gt < 6.6 + dt * 1.5) {
        for (let i = 0; i < 60; i += 1) this.white.emit(V3(this.s + rnd(-90, 90), SEA_Y + 18, rnd(38, 60)), V3(rnd(-70, 10), rnd(110, 210), rnd(-95, -30)), 1.2, rnd(1.6, 3.4), SEA_Y - 3);
      }
      if (gt > 7) soaked = 1;
      if (gt > 7 && gt < 9) { mm = 'open'; mf = 'open'; }
      const ft = gt - 3;
      this.flyCap.visible = ft > 0 && ft < 3.2;
      if (this.flyCap.visible) {
        if (!this.capFrom || ft < 0.05) this.capFrom = this.man.head.localToWorld(V3(0, 5, 0));
        this.flyCap.position.set(this.capFrom.x - ft * ft * 34 - ft * 20, this.capFrom.y + 26 * Math.sin(ft * 1.4) + ft * 12, this.capFrom.z - ft * 14);
        this.flyCap.rotation.set(ft * 3, ft * 5, ft * 7);
      }
    } else this.flyCap.visible = false;
    if (gag === 'rain') {
      // Bails out the boat, bucket by bucket, while she stays dry.
      const u = (gt % 1.7);
      const lean = keyed([[0, 34], [0.35, 38], [0.8, 8], [1.05, 4], [1.3, 4], [1.7, 34]], u, lerp);
      const c = sitPose3(21, lean, [15, 9]);
      const b = this.bail(this.man, u, [22, -13], [31, -45]);
      armTo(c, true, b.hand, -1);
      armTo(c, false, [b.hand[0] - 2, b.hand[1] + 1], -1);
      P = blendTo(P, c, ramp(gt, 0, 0.5));
      XM.handZ = 5;
      XM.hand2Z = -1;
      this.bucketTip = b.tip;
      soaked = 1;
      umb = true;
      mf = gt % 5 > 2.6 ? 'laugh' : 'smile';
      this.manYaw = lerp(this.manYaw || 0, -0.95, Math.min(1, dt * 4));
    } else this.manYaw = lerp(this.manYaw || 0, 0, Math.min(1, dt * 4));
    if (gag === 'cold') {
      // Both follow the penguin with their eyes.
      const near = hump(gt, 2.5, 3.5, 9.5, 10.5);
      const p = this.penguin.root.position;
      [[this.man, XM], [this.woman, XF]].forEach(([rig, X]) => {
        const l = rig.body.worldToLocal(p.clone());
        X.headYaw = near * clamp(Math.atan2(-l.z, l.x) / RAD, -105, 105);
      });
      if (near > 0.5) { mm = 'open'; mf = 'laugh'; }
    }
    if (gag === 'hot') {
      const c = hump(gt, 3.4, 4.2, 7.8, 8.6);
      if (c > 0) {
        const pour = hump(gt, 5, 5.5, 7.2, 7.8);
        const h = sitPose3(21, -2, [23, 18]);
        const hand = lerpPt([25, -27], [h.head[0] + 5, h.head[1] - 23], ramp(gt, 4, 5) * (1 - ramp(gt, 7.4, 8.2)));
        armTo(h, true, hand, -1);
        armTo(h, false, [hand[0] - 1, hand[1] + 1], -1);
        h.headTilt = -8 * pour;
        P = blendTo(P, h, c);
        XM.handZ = 5;
        XM.hand2Z = -5;
        this.bucket.visible = true;
        this.bucketTip = pour * 2.5;
        if (pour > 0.6 && gt < 6.8) {
          const at = this.man.head.localToWorld(V3(rnd(-4, 5), 12, rnd(-4, 4)));
          for (let i = 0; i < 2; i += 1) this.drops.emit(at, V3(rnd(-26, 26), rnd(-10, 20), rnd(-20, 20)), 0.8, 1.5, at.y - 42);
          soaked = 1;
          mm = 'open';
          mf = 'laugh';
        }
      }
      if (gt > 7 && gt < 10) { mm = 'laugh'; soaked = 0.8; }
    }
    if (umb) {
      armTo(Q, false, [Q.shoulder[0] + 9, Q.shoulder[1] + 5], -1);
      XF.hand2Z = -7;
    }
    // Angling while they drift: what will he catch?
    const angle = mode === 'easy' && !gag && this.lap % 2 === 0 && this.easyT > 0.2 && this.easyT < 8.6;
    if (angle && this.easyT > 5) mf = 'laugh';
    P = this.acts.run(this.man, P, XM, dt, { sit: true, noLook: v > 1.3, ...(angle ? { act: 'fishing', at: this.easyT } : {}) });
    if (!gag && !angle && mode !== 'easy') { const [ga, gw] = this.extras.glance(this.woman); if (gw > 0) XF.headYaw = ga * gw * 0.85; }
    if (this.acts.c) { soaked = Math.max(soaked, this.acts.c.soaked); if (this.acts.c.bare) capOn = false; }
    this.man.root.rotation.y = this.manYaw;
    // Turned to the side he sits in the middle, so his feet stay on board.
    this.man.root.position.set(1, 9, 13 + this.manYaw * 15);
    this.man.apply(P, XM);
    this.woman.apply(Q, XF);
    this.face(this.man, mm);
    this.acts.done(this.man);
    this.face(this.woman, mf);
    this.cap.visible = capOn;
    if (this.bucket.visible) placeInHand(this.bucket, this.man, 1, 0, this.bucketTip || 0);
    this.umbrella.visible = umb;
    if (umb) {
      const h = this.woman.arm.f.hand.position;
      this.umbrella.position.set(-62 + h.x * 0.92, 9 + h.y * 0.92, 4 + h.z * 0.92);
      this.umbrella.rotation.set(0.08, 0, -0.1 + Math.sin(t * 2) * 0.04);
    }
    // Hair and flag in the wind of the ride.
    const air = clamp((v * 30 + this.look.wind) / 60, 0.05, 1);
    this.woman.pony.rotation.z = -(0.2 + air * 0.9 + Math.sin(t * 11) * 0.14 * air);
    this.flag.shape((a, b) => [-106 + 1.8 - a * 26 * (0.55 + 0.45 * air), 73 - b * 14 - a * (1 - air) * 14, -26 + Math.sin(a * 5 - t * (6 + 12 * air)) * 3.4 * a]);

    // The sheep on skis: swings from side to side and jumps.
    const f4 = (wrap(this.s, 0, this.L) - (this.L - this.PLAN[4][0])) / this.PLAN[4][0];
    this.ski = gag ? 0 : hump(f4, 0.02, 0.16, 0.86, 0.98) * clamp(v, 0, 1);
    this.skier.visible = this.ski > 0.01;
    this.skiRope.visible = this.skier.visible;
    if (this.skier.visible) {
      const sx = this.s - 176 - 190 * (1 - this.ski);
      const sz = 8 + Math.sin(t * 1.3) * 26;
      const ju = clamp((f4 - 0.5) / 0.12, 0, 1);
      const air = Math.sin(ju * Math.PI) * 44;
      this.skier.position.set(sx, W.waterAt(sx, sz) + 1 + air, sz);
      this.skiBody.rotation.set(-Math.cos(t * 1.3) * 0.25, 0, 0.12);
      this.skier.rotation.y = ju * Math.PI * 2;
      this.skiSheep.swing(t, 0.12);
      boneTo(this.skiRope, this.hull.localToWorld(V3(-104, 34, 0)), this.skier.localToWorld(V3(18, 20, 0)), 10);
      if (air < 2 && Math.random() < dt * 40) {
        this.white.emit(V3(sx - 16, SEA_Y + 3, sz + rnd(-7, 7)), V3(this.vel * 0.5, rnd(30, 70), rnd(-30, 30)), 0.6, rnd(0.9, 1.7), SEA_Y - 3);
        this.foam.emit(sx - 22, sz, -10, rnd(-14, 14), rnd(4, 8), 1.3);
      }
    }

    this.gulls(this.hull.localToWorld(V3(104, 47, 0)), mode === 'easy');
    this.around(dt);
    this.bodies(dt, [this.man, this.woman], soaked);
  }

  frame() {
    const x = this.s - 2;
    return { x, z: 0, y: SEA_Y + 52 + this.hop * 0.4, lz: 0, lo: x - 116 - 104 * (this.ski || 0), hi: x + 116 };
  }
}

/** A piece of cloth over a grid, shaped anew in every frame. */
class Cloth3D {
  constructor(nx, ny, color) {
    this.nx = nx;
    this.ny = ny;
    this.g = L3D.sheet(1, 1, nx, ny);
    this.m = mesh(this.g, mat(color, { side: L3D.DOUBLE, rough: 0.75 }));
    this.m.cull = false;
    this.m.receiveShadow = false;
  }

  /** at(a, b) gives [x, y, z] for a, b in 0..1. */
  shape(at) {
    const p = this.g.attributes.position;
    let i = 0;
    for (let b = 0; b <= this.ny; b += 1) {
      for (let a = 0; a <= this.nx; a += 1) { p.setXYZ(i, ...at(a / this.nx, b / this.ny)); i += 1; }
    }
    p.needsUpdate = true;
    this.g.smoothNormals();
  }
}

/* ------------------------------------------------------------------ *
 *  Sailing in 3D: a dinghy under full sail. The wind comes from the
 *  front right, so the boat heels away from the viewer and the sailor
 *  leans out on the high side; in a gust he hangs far out. Sails fill,
 *  flutter and are reefed by the wind of the forecast.
 *  When the weather says no:
 *    storm  sail reefed, jib down, a hard ride and a wave in the face
 *    rain   he bails out the boat
 *    cold   the penguin on its floe
 *    heat   a bucket of sea water over the head
 *    calm   slack sails; he yawns, then blows into the sail himself
 * ------------------------------------------------------------------ */
class SailScene3D extends WaterScene3D {
  constructor(canvas) {
    super(canvas, V3(65, 58, 520));
    this.floeZ = 96;
    this.speed = 120;
    const o = {
      x0: -96,
      x1: 104,
      beam: (f) => 33 * (f < 0.42 ? 0.78 + 0.22 * Math.sin((f / 0.42) * Math.PI * 0.5) : Math.max(0.03, Math.cos(((f - 0.42) / 0.58) * Math.PI * 0.5) ** 0.75)),
      top: (f) => 23 + 9 * (f - 0.35) ** 2 * 2.2,
      keel: (f) => (f < 0.5 ? -11 : -11 + 36 * ((f - 0.5) / 0.5) ** 2.6),
      cock: [0.12, 0.58],
      sideDeck: 9,
      floor: 7,
    };
    this.o = o;
    this.hull.add(boatHull('sail', o, { hull: '#1F4E86', stripe: '#F4F6F8', deck: '#C99B66', inside: '#E8DCC8', floor: '#B98F62', rim: '#8A5A34' }));
    const alu = mat('#DCE3EA', { rough: 0.3, metal: 0.4 });
    this.MX = 24;             // mast
    this.H = 208;
    const mast = mesh(tubeGeo(V3(this.MX, 6, 0), V3(this.MX, this.H + 14, 0), 2, 10, 1.3), alu);
    this.hull.add(mast);
    this.boom = mesh(geo('boom', () => { const g = L3D.tube(1.5, 1.5, 102, 8); g.rotateZ(Math.PI / 2); g.translate(-51, 0, 0); return g; }), alu);
    this.boom.position.set(this.MX, 46, 0);
    this.hull.add(this.boom);
    // Wires.
    const wire = mat('#8D99A6', { rough: 0.4, metal: 0.4 });
    [[V3(this.MX, 168, 0), V3(100, 31, 0)], [V3(this.MX, 168, 0), V3(12, 23, 31)], [V3(this.MX, 168, 0), V3(12, 23, -31)], [V3(this.MX, 220, 0), V3(-94, 27, 0)]]
      .forEach(([a, b]) => this.hull.add(mesh(tubeGeo(a, b, 0.3, 4), wire, false)));
    this.main = new Cloth3D(12, 16, '#F7F9FB');
    this.jib = new Cloth3D(8, 12, '#FF7A1A');
    this.flag = new Cloth3D(7, 2, '#FF5F52');
    [this.main, this.jib, this.flag].forEach((c) => this.hull.add(c.m));
    // Rudder and tiller.
    const rud = mesh(geo('rudder', () => L3D.box(12, 44, 2)), mat('#8A5A34', { rough: 0.6 }));
    rud.position.set(-103, 6, 0);
    this.hull.add(rud);
    this.tiller = mesh(geo('tiller', () => { const g = L3D.tube(1, 1.2, 44, 8); g.rotateZ(Math.PI / 2); g.translate(22, 0, 0); return g; }), mat('#8A5A34', { rough: 0.6 }));
    this.tiller.position.set(-98, 32, 0);
    this.hull.add(this.tiller);
    this.sheet = this.add(cordMesh('#E0453A', 0.55));
    this.stick = this.add(cordMesh('#2A3445', 0.6));

    this.seat = new L3D.Node();
    this.seat.position.set(-52, 26, 24);
    this.hull.add(this.seat);
    this.man = new Person3D({ kind: 'man', hairStyle: 'short', shirt: '#E0453A', sleeves: 'long', pants: '#1B2A44', shoes: '#F4F7FA', hair: '#5A4030', brow: '#4A3426' });
    this.seat.add(this.man.root);
    const vest = mesh(geo('vest', () => L3D.lathe([[9.6, 7], [10.6, 10], [11, 16], [10.8, 21], [9.2, 24.6]], 26)), mat('#FFC107', { rough: 0.8, side: L3D.DOUBLE }));
    vest.scale.set(0.72, 1, 1.02);
    this.man.torso.add(vest);
    this.cap = captainCap3D(this.man.headR);
    this.man.head.add(this.cap);
    this.man.body.add(this.bucket);
    this.ACT = { wind: 'slap', rain: 'shower', cold: 'snowpile', hot: 'mosquito' };
    this.lap = 0;
    this.easyT = 0;
    this.gustT = 0;
    this.heel = 0;
    this.fill = 1;
    this.reef = 0;
    this.hike = 0;
  }

  update(dt) {
    const { t } = this;
    const wind = clamp(this.look.wind || 0, 0, 60);
    const calm = clamp(this.mood.calm || 0, 0, 1);
    const f = wrap(this.s, 0, this.L) / this.L;
    // Two gusts per round, a quiet stretch where the gull comes.
    const gust = Math.max(hump(f, 0.16, 0.2, 0.32, 0.37), hump(f, 0.62, 0.66, 0.76, 0.82)) * this.pace;
    const easy = f > 0.42 && f < 0.56 && this.pace > 0.3;
    this.drive((1 + gust * 0.55) * this.speed * this.pace, dt, 45, 60);
    this.gagClock(dt, this.vel < 10 && this.paceTarget < 0.02);
    const { gag } = this;
    const gt = this.gagT;
    // In a dead calm his own breath moves the boat, a very little.
    let blow = 0;
    if (gag === 'calm') {
      for (let i = 0; i < 3; i += 1) blow = Math.max(blow, hump(gt, 5.3 + i * 1.9, 5.7 + i * 1.9, 6.4 + i * 1.9, 6.9 + i * 1.9));
    }
    this.s += (this.vel + blow * 7) * dt;
    if (this.s >= this.L) { this.s -= this.L; this.lap += 1; }
    this.easyT = easy ? this.easyT + dt : 0;
    this.gustT = f > 0.23 && f < 0.36 && this.pace > 0.5 ? this.gustT + dt : 0;
    const v = this.vel / this.speed;
    const storm = gagKind(gag) === 'wind';

    // Heel, wave motion.
    this.float(92, dt);
    this.reef = lerp(this.reef, (this.mood.wind || 0) >= 1 ? 1 : 0, Math.min(1, dt * 1.5));
    const idle = gag && !storm ? 0.25 : 1;
    const heelT = (4 + wind * 0.42) * (1 - calm * 0.9) * idle * lerp(0.35, 1, clamp(Math.max(v, storm ? 1 : 0), 0, 1)) * (1 + gust * 0.7) * (1 - this.reef * 0.25);
    this.heel = lerp(this.heel, heelT, Math.min(1, dt * 1.6));
    const heel = this.heel + wobble(t * 0.9, 1) * (1 + wind * 0.06);
    const rough = storm ? 1.7 : 1;
    this.boat.position.set(this.s, this.fy + 2, 0);
    this.boat.rotation.set(0, 0.1 + Math.sin(t * 0.4) * 0.03, this.fp * rough + v * 0.02);
    this.hull.rotation.x = -heel * RAD - this.fr * 0.6;

    // Sails: angle to lee (-z), belly from the wind, flutter.
    const fillT = clamp((wind / 14) * (1 - calm * 0.95), 0.04, 1.25) * (idle < 1 ? 0.35 : 1);
    this.fill = lerp(this.fill, Math.max(fillT, blow * 0.75), Math.min(1, dt * (blow ? 6 : 2)));
    const fill = this.fill;
    const slack = clamp(1 - fill * 1.4, 0, 1);
    const ang = (lerp(5, 17, clamp(fill, 0, 1)) + slack * Math.sin(t * 0.9) * 9) * RAD;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    this.boom.rotation.y = -ang;
    const top = lerp(this.H, 128, this.reef);
    const flut = (a, b) => Math.sin(t * (9 + wind * 0.12) - a * 5 + b * 7) * (0.5 + wind * 0.025 + slack * 2.4 + (idle < 1 ? 1.4 : 0)) * a;
    this.main.shape((a, b) => {
      // Batten curve: the free edge stands out a little near the top.
      const len = 98 * (1 - b) ** 0.82 + 5 * (1 - b);
      const belly = (3 + 19 * fill) * Math.sin(Math.PI * Math.min(1, a ** 0.72)) * (1 - b * 0.75) + b * a * 10 * fill + flut(a, b);
      const x = a * len;
      return [this.MX - 2 - x * ca + belly * sa, 49 + b * (top - 49) - slack * a * 3, -x * sa - belly * ca];
    });
    const jd = 1 - this.reef;
    this.jib.m.visible = jd > 0.06;
    if (this.jib.m.visible) {
      this.jib.shape((a, b) => {
        // From the front wire (a = 0) back to the free edge.
        const lx = lerp(97, this.MX + 5, b * jd);
        const ly = lerp(34, 160, b * jd);
        const len = 82 * (1 - b);
        const belly = (3 + 15 * fill) * Math.sin(Math.PI * a) * (1 - b * 0.6) + flut(a, b + 0.3) * 0.8;
        return [lx - a * len * 0.96, ly + a * (1 - b) * 5 - slack * a * 4, -a * len * 0.27 * (0.5 + 0.5 * fill) - belly];
      });
    }
    const fa = clamp(wind / 25, 0.06, 1);
    this.flag.shape((a, b) => [this.MX - a * 24 * (0.4 + 0.6 * fa), this.H + 14 - b * 9 - a * (1 - fa) * 15, -a * 7 * fa + Math.sin(a * 5 - t * (5 + 12 * fa)) * 2.6 * a]);

    // Wake and spray.
    if (v > 0.1) {
      if (Math.random() < v * dt * 26) this.foam.emit(this.s - 100 + rnd(-6, 6), rnd(-10, 10), -8, rnd(-12, 12), rnd(5, 9), rnd(1.4, 2.2));
      if (Math.random() < v * dt * 30) { const sd = Math.random() < 0.5 ? 1 : -1; this.foam.emit(this.s + 74, sd * 9, 0, sd * rnd(22, 38) * v, rnd(3.5, 7), rnd(1, 1.6)); }
      if (Math.random() < (v * 9 + gust * 38) * dt) this.white.emit(V3(this.s + rnd(70, 96), this.fy + 6, rnd(-8, 12)), V3(this.vel * 0.4 + rnd(-30, 10), rnd(40, 95), rnd(-40, 50)), 0.8, rnd(0.9, 1.9), SEA_Y - 3);
    }

    // ----- sailor -----
    const X = {};
    const sway = Math.sin(t * 1.3) * 1.5;
    let P = sitPose3(17, -8 - gust * 8 + sway, [21, 17]);
    let yaw = 0.62;
    let mouth = gust > 0.4 ? 'open' : 'smile';
    let soaked = 0;
    let tillerOn = true;
    this.bucket.visible = false;
    X.headYaw = -24;
    const hikeT = clamp(heel - 5, 0, 32) * 1.25 * (gag && !storm ? 0 : 1);
    this.hike = lerp(this.hike, hikeT, Math.min(1, dt * 2.5));
    armTo(P, true, [P.shoulder[0] - 11, P.shoulder[1] + 19], 1);
    X.handZ = 15;
    armTo(P, false, [P.shoulder[0] + 17 + Math.sin(t * 2.1) * 2, P.shoulder[1] + 9], -1);
    X.hand2Z = -5;
    const lunch = easy && this.lap % 2 === 0;
    if (easy && !lunch) {
      // Waves over to the viewer.
      const k = hump(f, 0.44, 0.45, 0.5, 0.51);
      armTo(P, true, lerpPt(P.hand, [P.shoulder[0] + 6 + Math.sin(t * 9) * 4, P.shoulder[1] - 20], k), -1);
      X.handZ = lerp(15, 18, k);
      X.headYaw = lerp(-24, -88, k);
      if (k > 0.3) { mouth = 'laugh'; tillerOn = false; }
    }
    const own = gag === 'rain' || gag === 'calm' || (gag === 'wind' && gt > 1.5) || (gag === 'hot' && gt > 3.4 && gt < 8.6) || acting(this);
    const { reason, w } = moodBlend(this, this.mood, dt, !!gag && !own);
    P = this.react(P, X, reason, w);
    if (w > 0.4 || acting(this) || lunch) tillerOn = false;
    if (gag) mouth = 'frown';

    if (gag === 'wind') {
      const hit = 7;
      if (gt > hit && gt < hit + dt * 1.5) {
        for (let i = 0; i < 60; i += 1) this.white.emit(V3(this.s + rnd(20, 100), SEA_Y + 14, rnd(20, 60)), V3(rnd(-210, -90), rnd(110, 200), rnd(-30, 20)), 1.2, rnd(1.6, 3.4), SEA_Y - 3);
      }
      if (gt > hit + 0.4) soaked = 1;
      if (gt > hit + 0.3 && gt < hit + 2) { mouth = 'open'; P.headTilt = -14; }
    }
    if (gag === 'rain') {
      const u = gt % 1.7;
      const c = sitPose3(17, keyed([[0, 40], [0.35, 45], [0.8, 10], [1.05, 5], [1.3, 5], [1.7, 40]], u, lerp), [19, 12]);
      const b = this.bail(this.man, u, [27, -8], [29, -42]);
      armTo(c, true, b.hand, -1);
      armTo(c, false, [b.hand[0] - 2, b.hand[1] + 1], -1);
      P = blendTo(P, c, ramp(gt, 0, 0.5));
      X.handZ = 4;
      X.hand2Z = -3;
      X.headYaw = 0;
      this.bucketTip = b.tip;
      soaked = 1;
      tillerOn = false;
    }
    if (gag === 'cold') {
      const near = hump(gt, 2.5, 3.5, 9.5, 10.5);
      const l = this.man.body.worldToLocal(this.penguin.root.position.clone());
      X.headYaw = lerp(X.headYaw, clamp(Math.atan2(-l.z, l.x) / RAD, -110, 110), near);
      if (near > 0.5) mouth = 'open';
    }
    if (gag === 'hot') {
      const c = hump(gt, 3.4, 4.2, 7.8, 8.6);
      if (c > 0) {
        const pour = hump(gt, 5, 5.5, 7.2, 7.8);
        const h = sitPose3(17, -2, [21, 17]);
        const hand = lerpPt([24, -20], [h.head[0] + 5, h.head[1] - 23], ramp(gt, 4, 5) * (1 - ramp(gt, 7.4, 8.2)));
        armTo(h, true, hand, -1);
        armTo(h, false, [hand[0] - 1, hand[1] + 1], -1);
        P = blendTo(P, h, c);
        X.handZ = 5;
        X.hand2Z = -5;
        this.bucket.visible = true;
        this.bucketTip = pour * 2.5;
        tillerOn = false;
        if (pour > 0.6 && gt < 6.8) {
          const at = this.man.head.localToWorld(V3(rnd(-4, 5), 12, rnd(-4, 4)));
          for (let i = 0; i < 2; i += 1) this.drops.emit(at, V3(rnd(-26, 26), rnd(-10, 20), rnd(-20, 20)), 0.8, 1.5, at.y - 42);
          soaked = 1;
          mouth = 'open';
        }
      }
      if (gt > 7 && gt < 10) { mouth = 'laugh'; soaked = 0.8; }
    }
    if (gag === 'calm') {
      const yawn = hump(gt, 1, 1.7, 3.2, 3.9);
      const up = ramp(gt, 4.4, 5.2) * (1 - ramp(gt, 11.2, 12));
      mouth = yawn > 0.3 || blow > 0.2 ? 'open' : 'calm';
      const c = sitPose3(17, -8, [21, 17]);
      if (yawn > 0) {
        c.headTilt = -16 * yawn;
        armTo(c, true, lerpPt([14, -22], [c.head[0] + 9, c.head[1] + 5], yawn), -1);
        X.handZ = 3;
        X.eyes = 1 - yawn * 0.85;
      }
      if (up > 0) {
        // Turns to the sail, takes a deep breath and blows.
        const inh = Math.max(0, Math.sin(((gt - 4.6) / 1.9) * Math.PI * 2)) * (1 - blow);
        bend(c, (-9 * inh + 13 * blow) * up);
        c.headTilt = (-9 - 5 * inh) * up;
        armTo(c, true, [c.head[0] + 7, c.head[1] + 5 - 1 * blow], -1);
        armTo(c, false, [c.head[0] + 7, c.head[1] + 5], -1);
        X.handZ = 6;
        X.hand2Z = -6;
        yaw = lerp(yaw, 0.5, up);
        X.headYaw = lerp(-24, 6, up);
        if (blow > 0.3 && Math.random() < dt * 26) {
          const at = this.man.head.localToWorld(V3(11, -3, 0));
          const to = this.man.head.localToWorld(V3(40, 2, 0)).sub(at).normalize();
          this.world.puff(at, to.multiplyScalar(120), 1.1, 1, 0.75, '#FFFFFF');
        }
        this.man.setBlush(blow);
      }
      P = blendTo(P, c, ramp(gt, 0, 0.6) * (1 - ramp(gt, 12.3, 13)));
      tillerOn = false;
    }
    // Lunch in the quiet stretch, a flying fish in the first gust.
    const flown = this.gustT > 0 && this.gustT < 2.7;
    P = this.acts.run(this.man, P, X, dt, { sit: true, ...(lunch ? { act: 'sandwich', at: this.easyT } : flown ? { act: 'slap', at: 1.6 + this.gustT } : { noLook: easy }) });
    const played = this.acts.c;
    if (played) { soaked = Math.max(soaked, gag ? played.soaked : 0); }
    this.cap.visible = !(played && played.bare);
    this.seat.rotation.x = this.hike * RAD;
    this.man.root.position.set(0, -17, 0);
    this.man.root.rotation.y = yaw;
    this.man.apply(P, X);
    this.face(this.man, mouth, X.eyes);
    this.acts.done(this.man);
    if (this.bucket.visible) placeInHand(this.bucket, this.man, 1, 0, this.bucketTip || 0);

    // Tiller with its stick, and the red sheet to the boom.
    this.tiller.rotation.y = Math.sin(t * 0.8) * 0.12;
    this.stick.visible = tillerOn;
    if (tillerOn) boneTo(this.stick, this.tiller.localToWorld(V3(43, 0, 0)), this.man.arm.n.hand.getWorldPosition(V3()), 10);
    const be = this.boom.localToWorld(V3(-76, 0, 0));
    boneTo(this.sheet, be, tillerOn ? this.man.arm.f.hand.getWorldPosition(V3()) : this.hull.localToWorld(V3(-50, 9, 0)), 10);

    this.gulls(this.hull.localToWorld(V3(-88, 32, 0)), easy);
    this.around(dt);
    this.bodies(dt, [this.man], soaked);
  }

  frame() {
    const x = this.s + 2;
    return { x, z: 0, y: SEA_Y + 106, lz: 0, lo: x - 100, hi: x + 100 };
  }
}

/* ------------------------------------------------------------------ *
 *  Football in 3D: shots at a goal with a real keeper. Four attempts in
 *  turns: goal into the corner, a save, the bar (and the ball comes back
 *  onto his head), a goal over the wrong-footed keeper. Two friends at
 *  the side line cheer. In between the ball bursts, or a dog runs off
 *  with it.
 *  When the weather says no:
 *    storm  the wind brings his own shot back and carries the ball off
 *    rain   he slips on the wet grass; the keeper has an umbrella
 *    cold   a snowman keeps goal, the ball is frozen in a block of ice
 *    heat   the ball melts, the keeper takes a nap
 * ------------------------------------------------------------------ */
const FB = { GX: 262, W: 92, H: 106, D: 48, R: 7.6, KICK: 1.55, FLY: 0.6, T: 7.4 };

function football3D() {
  const g = new L3D.Node();
  g.add(blob('#F7F9FB', FB.R, FB.R, FB.R, { rough: 0.4 }));
  const dark = mat('#14181F', { rough: 0.45 });
  const G = (1 + Math.sqrt(5)) / 2;
  [-1, 1].forEach((a) => [-G, G].forEach((b) => [[0, a, b], [a, b, 0], [b, 0, a]].forEach((c) => {
    const m = blob('#14181F', 2.9, 2.9, 2.9, { material: dark, shadow: false, low: true });
    m.position.set(...c).normalize().multiplyScalar(5.15);
    g.add(m);
  })));
  return g;
}

class FootballScene3D extends Stage3D {
  constructor(canvas) {
    super(canvas, {
      length: 2000,
      style: 'lawn',
      z0: -270,
      z1: 200,
      treeZ: -400,
      height: () => 0,
      beach: () => 0,
      // Mown stripes.
      paint: (x, z, c) => {
        if (z < -262 || z > 196) return;
        c.set(Math.floor(x / 80) % 2 ? '#4F9440' : '#3F8136');
      },
    }, V3(-70, 84, 400));
    this.GAG = { wind: 12, rain: 12, cold: 12, hot: 12 };
    this.ACT = { wind: 'lean', rain: 'snorkel', cold: 'snowpile', hot: 'egg' };
    this.u = 0;
    this.shot = 0;
    this.px = -96;
    this.ph = 0;
    this.kph = 0;
    this.focus = 60;
    this.confetti = new Confetti3D(this.world.scene, 60);
    this._pitch();

    this.man = new Person3D({ kind: 'man', hairStyle: 'short', shirt: '#E0453A', sleeves: 'short', pants: '#F2F6FB', legs: 'skin', shoes: '#11161D', hair: '#3A2A20', brow: '#3A2A20' });
    this.add(this.man.root);
    this._socks(this.man, '#E0453A');
    this.keeper = new Person3D({ kind: 'man', hairStyle: 'short', shirt: '#FFC107', sleeves: 'long', pants: '#1B2230', shoes: '#F2F6FB', hair: '#A8743A', brow: '#7A5226' });
    ['n', 'f'].forEach((s) => {
      const gl = blob('#22E07A', 3.4, 4.2, 2.8, { rough: 0.6 });
      gl.position.y = 0.8;
      this.keeper.arm[s].hand.scale.set(1, 1, 1);
      this.keeper.arm[s].hand.geometry = geo('no-hand', () => L3D.ball(0.1, 4, 3));
      this.keeper.arm[s].hand.add(gl);
    });
    this.kRoll = this.add(new L3D.Node());
    this.kRoll.add(this.keeper.root);
    this.ball = this.add(football3D());
    this.umbrella = PROPS.umbrella();
    this.umbrella.visible = false;
    this.keeper.body.add(this.umbrella);
    this.snowman = this.add(snowman3D());
    this.snowman.visible = false;
    this.ice = this.add(mesh(geo('ice-cube', () => L3D.box(22, 21, 22)), mat('#BFE6FF', { rough: 0.08, metal: 0.1, opacity: 0.55 }), false));
    this.ice.visible = false;
    this.puddle = this.add(PROPS.puddle());
    this.puddle.scale.set(34, 1, 18);
    this.puddle.position.set(-30, 0.6, 2);
    this.puddle.visible = false;
    this.stars = [0, 1, 2].map(() => { const s = textSprite('★', '#FFC107'); s.visible = false; this.add(s); s.scale.setScalar(8); return s; });

    // Two friends at the side line.
    this.fans = [
      new Person3D({ kind: 'woman', shirt: '#3D8BFF', pants: '#2A3445', shoes: '#F2F6FB', hair: '#6B3A1E', brow: '#4A2A16', sleeves: 'short', scale: 0.92 }),
      new Person3D({ kind: 'man', hairStyle: 'short', shirt: '#22A85A', pants: '#3A4A66', shoes: '#5A3A22', hair: '#8A6A4A', brow: '#5E4E40', sleeves: 'long' }),
    ];
    this.fans.forEach((p, i) => { p.root.position.set(136 + i * 40, 0, -212); p.root.rotation.y = -1.25 - i * 0.15; this.add(p.root); });
  }

  _socks(rig, color) {
    ['n', 'f'].forEach((s) => {
      const k = mesh(geo('sock', () => { const c = L3D.capsule(3.35, 11, 5, 14); c.translate(0, 4.5, 0); return c; }), mat(color, { rough: 0.9 }));
      rig.leg[s].shin.add(k);
    });
  }

  /** Lines, goal with net, boards and flood lights. */
  _pitch() {
    const { GX, W, H, D } = FB;
    const white = mat('#F4F7FA', { rough: 0.7 });
    const line = (w, d, x, z) => { const m = this.add(mesh(L3D.box(w, 0.5, d), white)); m.castShadow = false; m.position.set(x, 0.35, z); };
    line(5, 425, GX, -22);
    line(1900, 5, 0, -235);
    line(150, 5, GX - 75, -140);
    line(150, 5, GX - 75, 140);
    line(5, 285, GX - 150, 0);
    const spot = this.add(mesh(geo('spot', () => L3D.tube(5, 5, 0.5, 20)), white, false));
    spot.position.set(0, 0.35, 0);

    const g = new L3D.Node();
    const bar = (a, b, r = 2.6) => g.add(mesh(tubeGeo(a, b, r, 12), white));
    bar(V3(GX, 0, -W), V3(GX, H, -W));
    bar(V3(GX, 0, W), V3(GX, H, W));
    bar(V3(GX, H, -W - 2.6), V3(GX, H, W + 2.6));
    [-W, W].forEach((z) => {
      bar(V3(GX, H, z), V3(GX + D * 0.45, H, z), 1.2);
      bar(V3(GX + D * 0.45, H, z), V3(GX + D, 1, z), 1.2);
      bar(V3(GX + D, 1, z), V3(GX, 1, z), 1.2);
    });
    bar(V3(GX + D, 1, -W), V3(GX + D, 1, W), 1.2);
    this.add(g);
    // Net as lines: roof and back in one sheet (a: along z, b: down), and
    // the two sides. The back can bulge where the ball hits it.
    const back = (a, b) => {
      const z = lerp(-W, W, a);
      if (b < 0.2) return [GX + D * 0.45 * (b / 0.2), H, z];
      const k = (b - 0.2) / 0.8;
      return [GX + D * (0.45 + 0.55 * k), H * (1 - k), z];
    };
    const na = 24;
    const nb = 16;
    this.netAt = [];
    const seg = (p, q) => this.netAt.push(p, q);
    for (let i = 0; i <= na; i += 1) for (let j = 0; j < nb; j += 1) seg(back(i / na, j / nb), back(i / na, (j + 1) / nb));
    for (let j = 0; j <= nb; j += 1) for (let i = 0; i < na; i += 1) seg(back(i / na, j / nb), back((i + 1) / na, j / nb));
    [-W, W].forEach((z) => {
      for (let i = 0; i <= 13; i += 1) {
        const y = (H * i) / 13;
        seg([GX, y, z], [GX + D * (1 - 0.55 * (y / H)), y, z]);
      }
      for (let i = 1; i <= 5; i += 1) {
        const x = GX + (D * i) / 6;
        seg([x, 0, z], [x, Math.min(H, (H * (1 - i / 6)) / 0.55), z]);
      }
    });
    this.netGeo = new L3D.Geometry().put('position', this.netAt.flat());
    const net = this.add(new L3D.Strokes(this.netGeo, L3D.plain({ color: '#F4F7FA', transparent: true, opacity: 0.6, depthWrite: false })));
    net.cull = false;

    // Boards along the side line.
    const cols = ['#FF7A1A', '#3D8BFF', '#22A85A', '#E0453A', '#FFC107', '#1F3A5F'];
    for (let i = -7; i <= 7; i += 1) {
      const b = this.add(mesh(geo('board', () => L3D.box(116, 26, 3)), mat(cols[(i + 12) % 6], { rough: 0.6 })));
      b.position.set(i * 120 + 40, 14, -262);
      const s = this.add(mesh(geo('board-s', () => L3D.box(88, 4, 0.6)), white, false));
      s.position.set(i * 120 + 40, 14, -260);
    }
    [-250, 430].forEach((x) => {
      const p = this.add(mesh(tubeGeo(V3(x, 0, -320), V3(x, 330, -320), 5, 10, 3.4), mat('#8D99A6', { rough: 0.5, metal: 0.3 })));
      p.castShadow = false;
      const h = this.add(mesh(geo('flood', () => L3D.box(76, 34, 6)), mat('#2A3445', { rough: 0.6 })));
      h.position.set(x, 345, -318);
      for (let i = 0; i < 8; i += 1) {
        const l = this.add(blob('#FFF3CF', 6.5, 6.5, 3, { shadow: false, emissive: '#FFF0C0', emissiveIntensity: 0.7 }));
        l.position.set(x - 27 + (i % 4) * 18, 337 + Math.floor(i / 4) * 16, -313);
      }
    });
  }

  /** The net gives way by k around a point (y, z). */
  _bulge(k, y, z) {
    if (k <= 0 && !this.bulged) return;
    this.bulged = k > 0;
    const p = this.netGeo.attributes.position;
    this.netAt.forEach((q, i) => {
      const f = q[0] > FB.GX + 5 && Math.abs(q[2]) < FB.W ? Math.exp(-((q[1] - y) ** 2 + (q[2] - z) ** 2) / 900) : 0;
      p.setXYZ(i, q[0] + k * f, q[1], q[2]);
    });
    p.needsUpdate = true;
  }

  /** Run-up, shot and follow-through; h seconds after the kick. */
  _kick(P, h, X = {}) {
    const w = hump(h, -0.42, -0.18, 0.4, 0.75);
    if (w <= 0) return P;
    const K = standPose3();
    // Thigh and knee as in a real instep kick: the thigh swings through
    // first, the shin whips after it and is nearly straight at the ball.
    bend(K, keyed([[-0.4, 5], [-0.16, -5], [0, 4], [0.2, -9], [0.55, 0]], h, lerp));
    K.hip = [1, -STAND_HIP + 2];
    const th = keyed([[-0.4, 0], [-0.17, -30], [0, 31], [0.17, 78], [0.34, 58], [0.58, 2]], h, lerp) * RAD;
    const kn = keyed([[-0.4, 12], [-0.15, 88], [0, 30], [0.12, 8], [0.34, 42], [0.58, 6]], h, lerp) * RAD;
    K.knee = [K.hip[0] + Math.sin(th) * LEG.thigh, K.hip[1] + Math.cos(th) * LEG.thigh];
    K.ankle = [K.knee[0] + Math.sin(th - kn) * LEG.shin, Math.min(-3, K.knee[1] + Math.cos(th - kn) * LEG.shin)];
    K.footAng = keyed([[-0.4, 5], [-0.15, 70], [0, 24], [0.17, -48], [0.34, -10], [0.58, 0]], h, lerp);
    K.ankle2 = [2, -3];
    K.footAng2 = 0;
    K.knee2 = kneeOf(K.hip, K.ankle2);
    // The arms keep the balance, against the legs.
    const s = keyed([[-0.4, 0], [-0.16, 1], [0.17, -1], [0.55, 0]], h, lerp);
    armTo(K, true, [K.shoulder[0] + 13 * s, K.shoulder[1] + 22 - 5 * Math.abs(s)]);
    armTo(K, false, [K.shoulder[0] - 15 * s, K.shoulder[1] + 21 - 9 * Math.abs(s)]);
    X.handZ = SHO_W + 4 * w;
    X.hand2Z = -SHO_W - 9 * w;
    return blendTo(P, K, w);
  }

  _walkTo(rate, dt) {
    // Pose from how fast he really moves, running or walking.
    const sp = Math.abs(rate);
    const run = sp > 62;
    const g = run ? GAITS.run : GAITS.walk;
    const amp = run ? clamp(0.6 + sp / 260, 0.6, 1.1) : clamp(0.62 + sp / 110, 0.62, 1);
    this.ph += (sp * dt) / strideOf(g, amp);
    return gaitPose(g, this.ph, amp, clamp(sp / (run ? 25 : 14), 0, 1));
  }

  update(dt) {
    const { t } = this;
    const { GX, H, R, KICK, FLY } = FB;
    this.gagClock(dt, this.pace < 0.04 && this.paceTarget < 0.02);
    const { gag } = this;
    const gt = this.gagT;
    if (gag) this.u = 0; else this.u += dt * this.pace;
    if (this.u >= FB.T) { this.u -= FB.T; this.shot = (this.shot + 1) % 6; this.cheered = false; }
    const { u } = this;
    const kind = ['goal', 'pop', 'save', 'dog', 'bar', 'chip'][this.shot];
    const odd = kind === 'pop' || kind === 'dog';
    const goal = kind === 'goal' || kind === 'chip';
    const wind = clamp(this.look.wind, 0, 50);
    const h = u - KICK;

    // ----- ball -----
    const target = { goal: [GX + 40, 62, 62], save: [GX - 16, 52, -58], bar: [GX - 2, H + 2, 14], chip: [GX + 38, 84, -46] }[kind] || [0, R, 0];
    const arc = { goal: 14, save: 16, bar: 12, chip: 62 }[kind] || 0;
    const fly = kind === 'chip' ? FLY * 1.7 : FLY;
    const from = [0, R, 0];
    let b = from.slice();
    let spin = 0;
    let bulge = 0;
    let puffed = 1;
    let ballOn = true;
    if (odd) {
      if (kind === 'pop' && h > 0) {
        // The ball has a hole and whizzes about like a balloon.
        const q = Math.min(h, 2.5);
        puffed = lerp(1, 0.42, q / 2.5);
        const e2 = 1 - (q / 2.5) ** 3;
        b = [22 + 88 * Math.min(1, q * 1.4) + Math.sin(q * 9) * 34 * e2, Math.max(R * puffed, (58 + 34 * Math.sin(q * 6.3)) * Math.min(1, q * 4) * e2), Math.sin(q * 7.4) * 26 * e2];
        spin = q * 40 * e2;
        if (h < 2.4 && Math.random() < dt * 40) this.world.puff(V3(...b), V3(rnd(-30, 30), rnd(-20, 20), rnd(-20, 20)), 0.7, 0.6, 0.7, '#FFFFFF');
        if (h < 1.6) this.acts.say('Pfffff!', 'Pfffff!', this.lang, V3(b[0] + 20, b[1] + 18, b[2] + 10), 32);
      } else if (kind === 'dog' && h > -0.1) ballOn = false;
    } else if (h > 0 && h <= fly) {
      const f = h / fly;
      b = [0, 1, 2].map((i) => lerp(from[i], target[i], f));
      b[1] += Math.sin(f * Math.PI) * arc;
      b[2] += Math.sin(f * Math.PI) * (kind === 'goal' ? -22 : 8);
      spin = -f * 13;
    } else if (h > fly) {
      const q = h - fly;
      if (goal) {
        const f = clamp(q / 0.62, 0, 1);
        b = [target[0] + 10 * Math.sin(Math.min(1, q * 3) * Math.PI) - 8 * f, Math.max(R, target[1] * (1 - f * f) + R * f), target[2]];
        if (q > 0.62) b[1] = R + Math.abs(Math.sin((q - 0.62) * 7)) * 11 * Math.exp(-(q - 0.62) * 3);
        bulge = Math.exp(-q * 3.4) * Math.cos(q * 8) * 19;
        spin = -13 - f * 3;
      } else if (kind === 'bar') {
        const f = clamp(q / 0.95, 0, 1);
        const top = [-3, 96, 0];
        b = [lerp(target[0], top[0], f), lerp(target[1], top[1], f) + Math.sin(f * Math.PI) * 58, lerp(target[2], top[2], f)];
        spin = -13 + f * 16;
        if (q > 0.95) {
          const g = q - 0.95;
          b = [-3 + 26 * Math.min(g, 1.2), 96 + 46 * g - 170 * g * g, 9 * g];
          if (b[1] < R) b = [-3 + 26 * Math.min(g, 1.2), R + Math.abs(Math.sin((g - 0.88) * 6)) * 9 * Math.exp(-(g - 0.88) * 3), 9 * Math.min(g, 1)];
        }
      }
    }
    // Back to the spot before the next shot: rolls in from where it is.
    const back = ramp(u, 5.3, 6.7);

    // ----- keeper -----
    const KP = sitReady(t, this.pace);
    const KX = {};
    let kz = Math.sin(t * 1.7) * 9 * (gag ? 0 : 1);
    let roll = 0;
    let ky = 0;
    let km = 'calm';
    const dive = hump(h, 0.12, 0.55, 1.9, 2.8);
    if (dive > 0 && kind !== 'bar' && !odd) {
      const sd = { goal: -1, save: -1, chip: 1 }[kind];
      const K = standPose3(4);
      armTo(K, true, [K.head[0] + 3, K.head[1] - 19], -1);
      armTo(K, false, [K.head[0] + 3, K.head[1] - 19], -1);
      K.ankle = [4, -5];
      K.ankle2 = [-7, -10];
      K.knee = kneeOf(K.hip, K.ankle);
      K.knee2 = kneeOf(K.hip, K.ankle2);
      K.footAng = 24;
      K.footAng2 = 38;
      Object.assign(KP, blendTo(KP, K, Math.min(1, dive * 1.4)));
      KX.handZ = lerp(SHO_W, 4.5, dive);
      KX.hand2Z = lerp(-SHO_W, -4.5, dive);
      const air = Math.sin(clamp((h - 0.12) / 0.75, 0, 1) * Math.PI);
      roll = sd * dive * 1.32;
      kz = lerp(kz, sd * -2, dive) + 0;
      kz = lerp(kz, sd * 6, dive);
      ky = air * 24 + dive * 9;
      km = 'open';
    }
    if (odd && h > 0.5 && h < 3.6) km = 'laugh';
    if (kind === 'bar' && h > 0.1 && h < 3.4) {
      // Only looks after it, then laughs.
      armTo(KP, true, [KP.head[0] + 6, KP.head[1] - 14], -1);
      km = h > 1.7 ? 'laugh' : 'open';
    }
    if (kind === 'save' && h > fly) {
      // The keeper holds the ball in his gloves until he rolls it out.
      this.holdBall = u < 5.2;
      km = 'laugh';
    } else this.holdBall = false;
    if (goal && h > 1.6 && h < 4.2) km = 'frown';

    // ----- player -----
    const reset = -96;
    const paths = {
      goal: [[0, reset], [0.45, reset], [KICK, -13], [1.95, -4], [3.1, 78, 1], [3.9, 78], [6.9, reset, 1], [7.4, reset]],
      save: [[0, reset], [0.45, reset], [KICK, -13], [1.95, -4], [4.2, -4], [6.8, reset, 1], [7.4, reset]],
    };
    const path = goal ? paths.goal : paths.save;
    let px = keyAt(path, u);
    const rate = gag ? 0 : ((keyAt(path, u + 0.02) - keyAt(path, u - 0.02)) / 0.04) * this.pace;
    const backW = goal ? hump(u, 3.75, 4.15, 6.85, 7.25) : hump(u, 4.1, 4.5, 6.75, 7.2);
    let yaw = -Math.PI * backW;
    let P = this._walkTo(rate, dt);
    const X = {};
    let mouth = 'smile';
    let jump = 0;
    let roll2 = 0;
    P = this._kick(P, gag ? 9 : h, X);
    let cheer = 0;
    if (goal) cheer = hump(h, fly + 0.1, fly + 0.4, 2.2, 2.6);
    if (cheer > 0) {
      const C = clonePose(P);
      const w = Math.sin(t * 11) * 2;
      armTo(C, true, [C.head[0] + w, C.head[1] - 18], -1);
      armTo(C, false, [C.head[0] - w, C.head[1] - 18], -1);
      P = blendTo(P, C, cheer);
      X.handZ = lerp(SHO_W, 17, cheer);
      X.hand2Z = lerp(-SHO_W, -17, cheer);
      const j = clamp((h - 1.65) / 0.62, 0, 1);
      jump = Math.sin(j * Math.PI) * 25;
      mouth = 'laugh';
    }
    let dizzy = 0;
    let fallen = 0;
    if (odd) {
      mouth = h > 0.1 && h < 3 ? 'open' : 'smile';
      if (kind === 'pop' && h > 0.5 && h < 3) X.headYaw = Math.sin(h * 7.4) * 40;
      if (kind === 'dog') {
        // Kicks into the air and lands on his seat.
        fallen = ramp(h, 0.14, 0.5) * (1 - ramp(h, 2.4, 3.2));
        if (fallen > 0) {
          const S = sitPose3(9.4, -18, [32, 27]);
          S.ankle[1] -= 14 * hump(h, 0.2, 0.4, 0.7, 1.1);
          S.knee = kneeOf(S.hip, S.ankle, true);
          armTo(S, true, h < 0.6 ? [-13, -28] : [-13, -2]);
          armTo(S, false, h < 0.6 ? [-9, -33] : [-12, -2]);
          const shake = hump(h, 1.1, 1.3, 2.1, 2.4);
          armTo(S, true, lerpPt(S.hand, [S.shoulder[0] + 12, S.shoulder[1] - 14 + Math.sin(t * 15) * 3], shake));
          P = blendTo(P, S, fallen);
          X.handZ = lerp(SHO_W, 14, fallen);
          X.hand2Z = lerp(-SHO_W, -14, fallen);
          jump = Math.sin(ramp(h, 0.14, 0.5) * Math.PI) * 9;
          mouth = shake > 0.3 ? 'frown' : 'open';
        }
      }
    }
    if (!goal && !odd && h > fly) {
      const bonk = fly + 0.95;
      if (kind === 'save') {
        const k = hump(h, 0.7, 1.1, 2.4, 2.8);
        const C = clonePose(P);
        armTo(C, true, [C.head[0] + 1, C.head[1] - 7], -1);
        armTo(C, false, [C.head[0] - 1, C.head[1] - 7], 1);
        C.headTilt = 8;
        P = blendTo(P, C, k);
        X.handZ = lerp(SHO_W, 7, k);
        X.hand2Z = lerp(-SHO_W, -7, k);
        mouth = 'frown';
      } else {
        mouth = h < bonk ? 'open' : 'frown';
        dizzy = hump(h, bonk, bonk + 0.15, bonk + 1.7, bonk + 2.1);
        if (h < bonk) P.headTilt = -20 * ramp(h, 0.7, 1.2);
        if (dizzy > 0) {
          const C = standPose3(Math.sin(t * 5) * 6);
          C.hip = [0, -STAND_HIP + 6 + Math.sin(t * 5) * 2];
          C.knee = kneeOf(C.hip, C.ankle);
          C.knee2 = kneeOf(C.hip, C.ankle2);
          armTo(C, true, [C.head[0] + 1, C.head[1] - 7], -1);
          C.headTilt = 10 + Math.sin(t * 6) * 9;
          P = blendTo(P, C, dizzy);
          X.handZ = lerp(SHO_W, 5, dizzy);
          roll2 = Math.sin(t * 4.2) * 0.08 * dizzy;
        }
      }
    }
    if (!this.cheered && goal && h > fly) {
      this.cheered = true;
      this.confetti.burst(V3(156, 74, -200), 80, 150);
    }

    // ----- comedy when the weather says no -----
    let squash = 1;
    let snow = false;
    let iced = false;
    let umb = false;
    let soaked = 0;
    let own = false;
    this.puddle.visible = gag === 'rain';
    if (gag) {
      px = lerp(-16, -16, 1);
      b = gag.endsWith('2') ? [-54, R, -16] : [0, R, 0];
      ballOn = true;
      puffed = 1;
      own = acting(this);
      mouth = 'frown';
      if (gag === 'wind') {
        const k = gt - 2.4;
        own = gt > 1.6 && gt < 3.2;
        if (own) P = this._kick(P, k, X);
        if (k > 0) {
          if (k < 1.5) {
            // Out, stopped by the wind, and back against his head.
            const f = k / 1.5;
            b = [Math.sin(f * Math.PI) * 150 - 13 * f, lerp(R, 92, f) + Math.sin(f * Math.PI) * 46, 0];
          } else if (k < 5) {
            const g = k - 1.5;
            const y = 92 + 60 * g - 165 * g * g;
            b = [-13 - 30 * g - 30 * g * g, y > R ? y : R + Math.abs(Math.sin(g * 6)) * 9 * Math.exp(-g), 8 * g];
          } else {
            // Blown once around the world: it comes back from the other side.
            const f = clamp((k - 6.4) / 2.6, 0, 1);
            b = [lerp(520, 0, 1 - (1 - f) ** 2), R + Math.abs(Math.sin(f * 14)) * 16 * (1 - f), 0];
            ballOn = k > 6.4;
          }
          spin = b[0] / -R;
        }
        dizzy = hump(k, 1.5, 1.6, 3.2, 3.7);
        if (k > 0.5 && k < 1.6) mouth = 'open';
        if (dizzy > 0) {
          own = true;
          const C = standPose3(-9 + Math.sin(t * 5) * 5);
          armTo(C, true, [C.head[0] + 2, C.head[1] - 7], -1);
          C.headTilt = 8 * Math.sin(t * 6);
          P = blendTo(P, C, dizzy);
          X.handZ = lerp(SHO_W, 5, dizzy);
          mouth = 'open';
        }
        if (k > 3 && k < 5) X.headYaw = 150 * hump(k, 3, 3.4, 4.6, 5);
      } else if (gag === 'rain') {
        // Run-up, slip, slide on the seat through the puddle.
        own = gt > 1.2 && gt < 9.4;
        const keys = [[0, -120], [1.4, -120], [2.5, -42], [3.6, -14, 1], [8, -14], [9, -14], [11.2, -120, 1], [12, -120]];
        px = keyAt(keys, gt);
        const rv = (keyAt(keys, gt + 0.02) - keyAt(keys, gt - 0.02)) / 0.04;
        const fall = ramp(gt, 2.45, 2.85) * (1 - ramp(gt, 8, 8.9));
        if (gt > 1.4 && gt < 2.9) P = this._walkTo(rv, dt);
        if (gt > 9) { P = this._walkTo(rv, dt); yaw = -Math.PI * hump(gt, 8.9, 9.3, 11.3, 11.9); own = gt < 11.4; }
        if (fall > 0) {
          const S = sitPose3(9.4, -20 + (gt < 3.6 ? -16 : 0), [32, 27]);
          S.ankle[1] -= 16 * hump(gt, 2.5, 2.8, 3.3, 3.8);
          S.ankle2[1] -= 11 * hump(gt, 2.5, 2.8, 3.3, 3.8);
          S.knee = kneeOf(S.hip, S.ankle, true);
          S.knee2 = kneeOf(S.hip, S.ankle2, true);
          armTo(S, true, gt < 3.7 ? [-15, -26] : [-13, -2], 1);
          armTo(S, false, gt < 3.7 ? [-9, -33] : [-12, -2], 1);
          P = blendTo(P, S, fall);
          jump = Math.sin(ramp(gt, 2.45, 2.85) * Math.PI) * 9 * (gt < 3 ? 1 : 0);
          X.handZ = 15;
          X.hand2Z = -15;
          mouth = gt < 4 ? 'open' : 'frown';
          if (gt > 2.7 && gt < 3.6 && Math.random() < dt * 60) this.splash(V3(px + rnd(-6, 26), 3, rnd(-9, 12)), 3, 90, 110, 1.4, 0);
          if (gt > 4.2) X.headYaw = -70 * hump(gt, 4.4, 4.9, 6.4, 6.9);
        }
        soaked = gt > 2.8 ? 1 : 0.4;
        umb = true;
        km = gt > 2.9 && gt < 8 ? 'laugh' : 'smile';
      } else if (gag === 'cold') {
        snow = true;
        iced = true;
        px = -18;
        // Pokes the block with his toes. Ouch.
        const poke = hump(gt, 4.4, 4.7, 5, 5.2);
        const hop = hump(gt, 5.2, 5.5, 8.2, 8.7);
        own = gt > 4.2 && gt < 8.8;
        if (poke > 0) {
          const C = clonePose(P);
          C.ankle = [13, -7];
          C.knee = kneeOf(C.hip, C.ankle);
          P = blendTo(P, C, poke);
        }
        if (hop > 0) {
          const C = standPose3(8);
          C.ankle = [13, -31];
          C.knee = kneeOf(C.hip, C.ankle, true);
          C.footAng = -10;
          armTo(C, true, [12, -34], -1);
          armTo(C, false, [13, -33], -1);
          P = blendTo(P, C, hop);
          X.handZ = lerp(SHO_W, 6, hop);
          X.hand2Z = lerp(-SHO_W, 2, hop);
          jump = Math.abs(Math.sin(t * 8)) * 7 * hop;
          px -= hop * 8;
          mouth = 'open';
        }
      } else if (gag === 'hot') {
        const melt = ramp(gt, 2, 6.5) * (1 - ramp(gt, 11.2, 12));
        squash = lerp(1, 0.13, melt);
        X.headYaw = 0;
        own = gt > 4.4 && gt < 8.4;
        const k = hump(gt, 4.4, 5, 7.8, 8.4);
        if (k > 0) {
          const C = propPose3(-4);
          C.headTilt = 32;
          P = blendTo(P, C, k);
          X.handZ = HIP_W + 1;
          X.hand2Z = -HIP_W - 1;
          mouth = 'open';
        }
      }
    }
    const { reason, w } = moodBlend(this, this.mood, dt, !!gag && !own);
    P = this.react(P, X, reason, w, { step: reason === 'cold' || reason === 'rain' ? 5 : 0 });

    // Place the ball.
    if (this.holdBall) {
      const a = this.keeper.arm.n.hand.getWorldPosition(V3());
      const c = this.keeper.arm.f.hand.getWorldPosition(V3());
      const m = a.add(c).multiplyScalar(0.5);
      b = [m.x - 4, Math.max(R, m.y), m.z];
      this.heldAt = b.slice();
    }
    if (!gag && back > 0) {
      const s = kind === 'save' ? this.heldAt || target : [b[0], R, b[2]];
      if (kind === 'dog') { s[0] = -170; ballOn = true; }
      puffed = 1;
      b = [lerp(s[0], 0, back), lerp(Math.max(R, s[1]), R, Math.min(1, back * 3)), lerp(s[2], 0, back)];
      spin = back * 34;
    }
    this.ball.visible = ballOn;
    const sq = 1 / Math.sqrt(squash);
    this.ball.position.set(b[0], squash < 1 ? R * squash : b[1], b[2]);
    this.ball.scale.set(sq * puffed, squash * puffed, sq * puffed);
    this.ball.rotation.set(0, 0, squash < 0.99 ? 0 : spin);
    const contact = Math.max(0, h - fly);
    this._bulge(goal && h > fly && contact < 1.6 ? Math.max(-4, bulge) : 0, target[1], target[2]);
    this.ice.visible = iced;
    this.ice.position.set(0, 10.6, 0);

    // Place the player.
    this.px = px;
    P = this.acts.run(this.man, P, X, dt, { noLook: h > -0.5 && h < 3 });
    if (this.acts.c) soaked = Math.max(soaked, this.acts.c.soaked);
    // A dog has been waiting for exactly this ball.
    const thief = !gag && kind === 'dog' && h > -1.35 && h < 1.7;
    if (thief && !this.thief) { this.thief = new Dog3D(); this.add(this.thief.root); this.loot = football3D(); this.loot.position.set(12, -4, 0); this.loot.scale.setScalar(0.9); this.thief.head.add(this.loot); }
    if (this.thief) {
      this.thief.root.visible = thief;
      if (thief) {
        const qx = h < 0 ? lerp(18, 250, (-h - 0.06) / 1.3) : 13 - 150 * h;
        this.thief.root.position.set(qx, 0, 12 + 16 * hump(h, 0, 0.12, 0.3, 0.6));
        this.thief.root.rotation.y = Math.PI;
        this.thief.pose(dt, t, { v: 170, wag: 1, pant: 0, ears: 0.5 });
        this.loot.visible = h > -0.1;
      }
    }
    this.man.root.position.set(px, jump, -4);
    this.man.root.rotation.set(roll2, yaw, 0);
    this.man.apply(P, X);
    this.face(this.man, mouth);
    this.acts.done(this.man);
    this.stars.forEach((s, i) => {
      s.visible = dizzy > 0.2;
      const a = t * 5 + (i * Math.PI * 2) / 3;
      const hp = this.man.head.getWorldPosition(V3());
      s.position.set(hp.x + Math.cos(a) * 13, hp.y + 13, hp.z + Math.sin(a) * 13);
    });

    // Place the keeper (or the snowman).
    this.snowman.visible = snow;
    this.snowman.position.set(GX - 14, 0, 0);
    this.snowman.rotation.y = Math.PI + Math.sin(t * 0.7) * 0.06;
    this.kRoll.visible = !snow;
    let K = KP;
    this.kRoll.position.set(GX - 14, ky, kz);
    this.kRoll.rotation.x = roll;
    this.keeper.root.rotation.y = Math.PI;
    if (gag === 'hot') {
      // Flat on his back in the goal, hands behind the head.
      const n = ramp(gt, 1.2, 2.2) * (1 - ramp(gt, 11, 12));
      K = standPose3();
      armTo(K, true, [K.head[0] - 5, K.head[1] + 1], 1);
      armTo(K, false, [K.head[0] - 5, K.head[1] + 1], 1);
      K.ankle = [9, -11];
      K.knee = kneeOf(K.hip, K.ankle);
      KX.handZ = 7;
      KX.hand2Z = -7;
      this.kRoll.rotation.x = 1.5 * n;
      this.kRoll.position.set(GX - 14, 9 * n, lerp(0, -36, n));
      km = 'open';
      KX.eyes = 0.08;
    } else if (gag === 'wind') {
      KX.handZ = 4;
      K = blendTo(KP, reactionPose(standPose3(), 'wind', t + 2, { arm: [14, 13] }), 1);
    } else if (gag && gag.endsWith('2')) {
      K = this.react(standPose3(), KX, gagKind(gag), 1, { seed: 2 });
      km = gt > 3 && gt < 11 ? 'laugh' : 'frown';
    } else if (umb) {
      K = standPose3();
      armTo(K, true, [K.shoulder[0] + 8, K.shoulder[1] + 5], -1);
      KX.handZ = 7;
    }
    this.keeper.apply(K, KX);
    this.face(this.keeper, km, KX.eyes);
    this.umbrella.visible = umb;
    if (umb) placeInHand(this.umbrella, this.keeper, 0, 0, 0);

    // The friends: jump and wave after a goal, otherwise just watch.
    this.fans.forEach((p, i) => {
      const c = goal && !gag ? hump(h, fly + 0.1 * i, fly + 0.3, 3.4, 3.9) : 0;
      const A = standPose3();
      const Xf = {};
      const wv = Math.sin(t * 12 + i) * 3;
      if (c > 0) {
        armTo(A, true, lerpPt(A.hand, [A.head[0] + wv, A.head[1] - 16], c), -1);
        armTo(A, false, lerpPt(A.hand2, [A.head[0] - wv, A.head[1] - 16], c), -1);
        Xf.handZ = 14;
        Xf.hand2Z = -14;
      }
      const G = this.react(A, Xf, gag && gag !== 'rain' ? reason : null, w, { seed: 3 + i * 2 });
      p.root.visible = gag !== 'rain' && gag !== 'cold';
      p.root.position.y = c * Math.abs(Math.sin(t * 7 + i * 1.2)) * 14;
      p.apply(G, Xf);
      this.face(p, c > 0.2 ? 'laugh' : gag ? 'frown' : ((kind === 'bar' && h > 1.5) || (odd && h > 0.4)) && h < 3 ? 'laugh' : 'smile');
    });
    this.confetti.step(dt, wind, 0);
    if (Math.abs(rate) > 60 && this.look.rain > 0.1 && !this.look.snow && Math.random() < dt * 12) this.splash(V3(px, 1, 0), 2, 30, 50, 0.8);
    this.bodies(dt, [this.man, this.keeper], soaked);

    // Where to look: between player, ball and goal.
    let fx = keyed([[0, 40], [KICK, 82], [KICK + fly, odd ? 60 : 158], [3.6, kind === 'bar' || odd ? 70 : 150], [5.4, 90], [FB.T, 40]], u, lerp);
    if (gag) fx = { wind: 40, rain: 40 + (gt > 4.2 && gt < 7 ? 70 : 0), cold: 70 + 60 * hump(gt, 0.8, 1.8, 3, 4), hot: 40 + 90 * hump(gt, 8.4, 9.2, 10.6, 11.4) }[gag] ?? 12;
    this.focus = lerp(this.focus, fx, Math.min(1, dt * 2.6));
  }

  frame() {
    return { x: this.focus, z: -10, y: 56, lz: -10, lo: this.focus - 88, hi: this.focus + 88 };
  }
}

/** The keeper's ready stance: knees bent, hands out, on his toes. */
function sitReady(t, k) {
  const P = standPose3();
  const b = Math.abs(Math.sin(t * 4)) * 2 * k;
  P.hip = [-3, -STAND_HIP + 6 + b];
  P.shoulder = rotAround([-3, P.hip[1] - LEG.torso], P.hip, 17);
  P.head = rotAround([-1.6, P.hip[1] - LEG.torso - 10.5], P.hip, 12);
  P.ankle = [2, -3];
  P.ankle2 = [-1, -3];
  P.knee = kneeOf(P.hip, P.ankle);
  P.knee2 = kneeOf(P.hip, P.ankle2);
  armTo(P, true, [P.shoulder[0] + 15, P.shoulder[1] + 11], -1);
  armTo(P, false, [P.shoulder[0] + 15, P.shoulder[1] + 11], -1);
  return P;
}

/* ------------------------------------------------------------------ *
 *  Grilling in 3D: a whole round in the garden, about 40 seconds at full
 *  pace. The cook puts the lid on the table, lays three steaks on the
 *  grate, turns them, serves them and closes the grill, while his guest
 *  waits in her chair. And the dog has an eye on the top steak.
 *  When the weather says no:
 *    storm  hat and parasol fly off; he holds on to the grill and
 *           flutters in the wind like a flag
 *    rain   the umbrella goes over the grill, not over the cook
 *    cold   he warms his hands, then his back, until it smokes
 *    heat   the bottle over the head, and it steams
 * ------------------------------------------------------------------ */
class GrillScene3D extends Stage3D {
  constructor(canvas) {
    super(canvas, {
      length: 2000,
      style: 'lawn',
      z0: -230,
      z1: 120,
      treeZ: -360,
      height: () => 0,
      beach: () => 0,
      clear: (x, z) => z > -330 && z < 60,
      extras: { z: -118, r: 250, sky: 96 },
    }, V3(40, 92, 322));
    this.GAG = { wind: 13, rain: 11, cold: 12, hot: 11 };
    this.ACT = { wind: 'undies', rain: 'fish', cold: 'copy', hot: 'fan' };
    this._garden();
    this._grill();
    this._story();

    this.cook = new Person3D({ kind: 'man', hairStyle: 'short', shirt: '#F2F6FB', sleeves: 'long', pants: '#2A3445', shoes: '#11161D', hair: '#5A4030', brow: '#4A3426' });
    this.add(this.cook.root);
    const orange = mat('#FF7A1A', { rough: 0.85, side: L3D.DOUBLE });
    const wrapAround = (key, y0, y1, w0, w1, r) => mesh(geo(key, () => L3D.gridShape(16, 4, (i, j) => {
      const a = (0.5 - i / 16) * lerp(w0, w1, j / 4);
      return [Math.cos(a) * r * 0.69, lerp(y0, y1, j / 4), Math.sin(a) * r, 1, 0, 0];
    }).smoothNormals()), orange);
    this.cook.torso.add(wrapAround('bib', 0, 18.5, 2.7, 1.5, 10.6));
    this.apron = wrapAround('apron', -21, 1.5, 2.3, 2.7, 11.4);
    this.cook.body.add(this.apron);
    const hat = () => {
      const g = new L3D.Node();
      const W = mat('#F7F9FB', { rough: 0.85 });
      g.add(mesh(geo('chef-band', () => { const c = L3D.tube(8.5, 8.4, 9, 26); c.translate(0, 4.5, 0); return c; }), W));
      [[0, 12, 0, 8.4], [5, 11, 3, 5.6], [-5, 11, 3, 5.6], [4, 11, -5, 5.6], [-4, 11.4, -5, 5.6], [0, 15, 0, 6.4]].forEach(([x, y, z, r]) => {
        const b = blob('#F7F9FB', r, r * 0.8, r, { material: W });
        b.position.set(x, y, z);
        g.add(b);
      });
      return g;
    };
    this.hat = hat();
    this.hat.position.set(-1, 5.2, 0);
    this.hat.rotation.z = 0.1;
    this.cook.head.add(this.hat);
    this.flyHat = this.add(hat());
    this.flyHat.visible = false;

    // Tongs in the near hand.
    this.tongs = [cordMesh('#C3D0E0', 0.55), cordMesh('#A9B8C9', 0.55)];
    this.tongs.forEach((m) => this.cook.body.add(m));
    this.bottle = Bicycle3D.bottle();
    this.bottle.visible = false;
    this.cook.body.add(this.bottle);
    this.umbrella = PROPS.umbrella();
    this.umbrella.visible = false;
    this.cook.body.add(this.umbrella);

    // The guest in her chair.
    this.guest = new Person3D({ kind: 'woman', shirt: '#3D8BFF', pants: SKIN3, legs: 'skin', skirt: '#F2F6FB', shoes: '#C0392B', hair: '#6B3A1E', brow: '#4A2A16', sleeves: 'short', scale: 0.92 });
    this.guest.root.position.set(112, 0, -52);
    this.guest.root.rotation.y = Math.PI + 0.5;
    this.add(this.guest.root);
    this.glass = new L3D.Node();
    const cup = mesh(geo('cup', () => { const c = L3D.tube(2.6, 2, 7, 14); c.translate(0, 2.4, 0); return c; }), mat('#FFC46B', { rough: 0.15, opacity: 0.85 }), false);
    this.glass.add(cup);
    const straw = mesh(tubeGeo(V3(0, 1, 0), V3(1.8, 10, 0), 0.35, 5), mat('#FF5F52'), false);
    this.glass.add(straw);
    this.guest.body.add(this.glass);

    this.dog = new Dog3D();
    this.add(this.dog.root);
    this.sparks = new Drops3D(this.world.scene, 26, '#FFB020');
    this.sparks.m.material.emissive.set('#FF8A1A');
    this.sparks.m.material.emissiveIntensity = 1.4;
    this.tau = 0;
    this.lidOpen = 0;
    this.smokeT = 0;
  }

  /* ------------------------------ garden ------------------------------ */

  _garden() {
    const add = (g, m, x, y, z, to) => { const o = mesh(g, m); o.position.set(x, y, z); if (to) to.add(o); else this.add(o); return o; };
    // Terrace of slabs.
    const slab = [mat('#B9B3A8', { rough: 0.9 }), mat('#ADA79C', { rough: 0.9 }), mat('#C4BEB3', { rough: 0.9 })];
    this.slabs = slab;
    for (let i = 0; i < 9; i += 1) {
      for (let j = 0; j < 5; j += 1) {
        const o = add(geo('slab', () => L3D.box(41, 1.4, 35)), slab[Math.floor(hash1(i * 7 + j * 13) * 3)], -178 + i * 43, 0, -92 + j * 37);
        o.castShadow = false;
      }
    }
    // Fence.
    const wood = mat('#A87B52', { rough: 0.9 });
    const picket = [];
    for (let i = -40; i <= 40; i += 1) {
      const x = i * 21;
      picket.push(L3D.box(14, 58, 3).translate(x, 31, -190));
      const tip = L3D.tube(0.1, 9.9, 8, 4);
      tip.rotateY(Math.PI / 4);
      tip.scale(1, 1, 0.21);
      picket.push(tip.translate(x, 64, -190));
    }
    [16, 46].forEach((y) => picket.push(L3D.box(1700, 5, 3).translate(0, y, -193)));
    this.add(mesh(mergeGeos(picket), wood));
    // Hedge balls and flowers in front of it.
    for (let i = 0; i < 9; i += 1) {
      const x = -560 + i * 140 + hash1(i) * 50;
      if (x > -330 && x < -190) continue;
      const b = this.add(blob('#3D7536', 20 + hash1(i * 3) * 12, 18 + hash1(i * 5) * 8, 17, { rough: 0.95 }));
      b.position.set(x, 12, -168);
    }
    // House behind the fence, to the left.
    const h = new L3D.Node();
    add(L3D.box(230, 130, 120), mat('#F0E4CF', { rough: 0.9 }), 0, 65, 0, h);
    const gable = new L3D.Outline();
    gable.moveTo(-72, 0);
    gable.lineTo(72, 0);
    gable.lineTo(0, 74);
    const roof = mesh(L3D.extrude(gable, 250, 1), mat('#B5523B', { rough: 0.85 }));
    roof.rotation.y = Math.PI / 2;
    roof.position.set(-125, 130, 0);
    h.add(roof);
    const frame = mat('#F7F9FB', { rough: 0.6 });
    const pane = mat('#7FB2D6', { rough: 0.15, metal: 0.3 });
    [-68, 68].forEach((x) => {
      add(geo('win-f', () => L3D.box(46, 50, 3)), frame, x, 74, 60, h);
      add(geo('win-p', () => L3D.box(38, 42, 1)), pane, x, 74, 62, h);
      add(geo('win-c', () => L3D.box(2.4, 42, 1.4)), frame, x, 74, 62.4, h);
      add(geo('win-h', () => L3D.box(38, 2.4, 1.4)), frame, x, 74, 62.4, h);
    });
    add(L3D.box(40, 88, 3), mat('#3D6B58', { rough: 0.6 }), 0, 44, 60, h);
    add(L3D.box(20, 44, 20), mat('#A5563F', { rough: 0.9 }), 60, 200, -20, h);
    h.position.set(-215, 0, -350);
    this.add(h);
    // Parasol with its foot, behind the guest.
    this.parasol = new L3D.Node();
    add(geo('para-pole', () => { const c = L3D.tube(1.6, 1.6, 146, 10); c.translate(0, 73, 0); return c; }), mat('#E8E2D4', { rough: 0.5 }), 0, 0, 0, this.parasol);
    const col = [mat('#FF7A1A', { rough: 0.8, side: L3D.DOUBLE }), mat('#F7F1E4', { rough: 0.8, side: L3D.DOUBLE })];
    for (let i = 0; i < 10; i += 1) {
      const s = mesh(geo('para-seg', () => L3D.ball(66, 5, 6, 0, Math.PI / 5, 0, 1.25).scale(1, 0.45, 1)), col[i % 2]);
      s.position.y = 118;
      s.rotation.y = (i * Math.PI) / 5;
      this.parasol.add(s);
    }
    this.add(this.parasol);
    add(geo('para-foot', () => L3D.tube(15, 17, 6, 20)), mat('#5A606A', { rough: 0.9 }), 128, 3, -84);
    // Garden chair.
    const c = new L3D.Node();
    const cw = mat('#E8E2D4', { rough: 0.7 });
    add(L3D.box(28, 2.4, 28), cw, 0, 19, 0, c);
    add(L3D.box(2.4, 34, 28), cw, -14, 37, 0, c).rotation.z = 0.16;
    [[-12, 12], [12, 12], [-12, -12], [12, -12]].forEach(([x, z]) => add(L3D.box(2.4, 19, 2.4), cw, x, 9.5, z, c));
    [13.5, -13.5].forEach((z) => { add(L3D.box(26, 2, 3), cw, 0, 31, z, c); add(L3D.box(2.2, 12, 2.2), cw, 11, 25, z, c); });
    c.position.set(112, 0, -52);
    c.rotation.y = Math.PI + 0.5;
    this.add(c);
    // String of lights.
    const wire = mat('#2A3445', { rough: 0.6 });
    const at = (u) => V3(-420 + u * 840, 186 - 30 * Math.abs(Math.sin(u * Math.PI * 3)), -182);
    [0, 1 / 3, 2 / 3, 1].forEach((u) => add(tubeGeo(V3(0, 0, 0), V3(0, 190, 0), 2, 8), wood, at(u).x, 0, -186));
    const parts = [];
    const lamps = ['#FFC107', '#FF7A1A', '#22E07A', '#3D8BFF'];
    for (let i = 0; i < 48; i += 1) {
      parts.push(tubeGeo(at(i / 48), at((i + 1) / 48), 0.5, 4));
      if (i % 2) {
        const p = at(i / 48);
        const l = this.add(blob('#FFFFFF', 2.8, 3.6, 2.8, { shadow: false, low: true, material: mat(lamps[(i >> 1) % 4], { emissive: lamps[(i >> 1) % 4], emissiveIntensity: 0.6 }) }));
        l.position.set(p.x, p.y - 3.4, p.z);
      }
    }
    this.add(mesh(mergeGeos(parts), wire, false));
    // Table with the plate.
    const top = mat('#9A6E48', { rough: 0.75 });
    for (let i = 0; i < 4; i += 1) add(geo('plank', () => L3D.box(64, 2.6, 13.4)), top, -76, 47.2, -21 + i * 14);
    [[-104, -20], [-48, -20], [-104, 20], [-48, 20]].forEach(([x, z]) => add(geo('t-leg', () => L3D.box(3.4, 46, 3.4)), wood, x, 23, z));
    add(geo('plate', () => L3D.lathe([[0, 0], [6, 0], [11, 1.6], [11, 2.1], [6, 0.8], [0, 0.8]], 26)), mat('#F7F9FB', { rough: 0.3 }), -58, 48.6, -15);
    // Salad bowl and ketchup.
    add(geo('bowl', () => L3D.lathe([[0, 0], [5, 0], [9, 6], [8.4, 6.2], [0, 5]], 22)), mat('#E8E2D4', { rough: 0.5 }), -92, 48.6, -18);
    [[0, 0], [4, 2], [-4, 1], [1, -4], [-1, 4]].forEach(([x, z], i) => {
      const s = this.add(blob('#6FB04A', 3.6, 2.4, 3.4, { material: mat(i % 3 === 1 ? '#E0453A' : '#6FB04A', { rough: 0.8 }) }));
      s.position.set(-92 + x, 55.4, -18 + z);
    });
  }

  /* ------------------------------ grill ------------------------------ */

  _grill() {
    const g = new L3D.Node();
    g.position.set(26, 0, 0);
    this.add(g);
    this.grill = g;
    const red = mat('#C8362C', { rough: 0.25, metal: 0.15, side: L3D.DOUBLE });
    const metal = mat('#A9B8C9', { rough: 0.3, metal: 0.6 });
    const dark = mat('#1B2230', { rough: 0.6 });
    const bowl = mesh(geo('g-bowl', () => L3D.ball(21, 32, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).scale(1, 0.86, 1)), red);
    bowl.position.y = 48;
    g.add(bowl);
    const rim = mesh(geo('g-rim', () => { const r = L3D.ring(21, 1, 8, 36); r.rotateX(Math.PI / 2); return r; }), metal);
    rim.position.y = 48;
    g.add(rim);
    [0.5, 2.6, 4.7].forEach((a, i) => {
      g.add(mesh(tubeGeo(V3(Math.cos(a) * 11, 34, Math.sin(a) * 11), V3(Math.cos(a) * 19, i ? 3 : 0, Math.sin(a) * 19), 1.3, 8), metal));
      if (i) {
        const w = mesh(geo('g-wheel', () => { const c = L3D.tube(4.4, 4.4, 2.4, 18); c.rotateX(Math.PI / 2); return c; }), dark);
        w.position.set(Math.cos(a) * 19, 4.4, Math.sin(a) * 19 + 2);
        g.add(w);
      }
    });
    const pan = mesh(geo('g-pan', () => L3D.lathe([[0, 0], [9, 0], [12, 2.4], [11.4, 2.6], [0, 1]], 24)), metal);
    pan.position.y = 17;
    g.add(pan);
    this.coalM = mat('#3A1A10', { unique: true, rough: 0.9, emissive: '#FF4A0A', emissiveIntensity: 0.5, flat: true });
    for (let i = 0; i < 26; i += 1) {
      const a = i * 2.4;
      const r = 17 * Math.sqrt((i + 0.5) / 26);
      const c = mesh(geo('pebble', () => L3D.pebble(1)), this.coalM, false);
      c.scale.setScalar(2.6 + hash1(i) * 1.4);
      c.position.set(Math.cos(a) * r, 43.4 + hash1(i * 3) * 1.2, Math.sin(a) * r);
      g.add(c);
    }
    const bars = [];
    for (let i = -8; i <= 8; i += 1) {
      const w = Math.sqrt(20 * 20 - (i * 2.4) ** 2);
      bars.push(tubeGeo(V3(i * 2.4, 0, -w), V3(i * 2.4, 0, w), 0.38, 5));
    }
    bars.push(tubeGeo(V3(-19, -0.6, 6), V3(19, -0.6, 6), 0.5, 5), tubeGeo(V3(-19, -0.6, -6), V3(19, -0.6, -6), 0.5, 5));
    const grate = mesh(mergeGeos(bars), metal);
    grate.position.y = 48.4;
    g.add(grate);
    // Lid; its origin is the middle of its rim, the handle 18 above.
    this.lid = this.add(new L3D.Node());
    this.lid.add(mesh(geo('g-lid', () => L3D.ball(21.6, 32, 10, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.68, 1)), red));
    const lr = mesh(geo('g-lrim', () => { const r = L3D.ring(21.6, 0.8, 8, 36); r.rotateX(Math.PI / 2); return r; }), metal);
    this.lid.add(lr);
    this.lid.add(mesh(mergeGeos([tubeGeo(V3(-4, 14, 0), V3(-4, 18, 0), 0.6, 6), tubeGeo(V3(4, 14, 0), V3(4, 18, 0), 0.6, 6)]), metal));
    const grip = mesh(geo('g-grip', () => { const c = L3D.capsule(1.5, 9, 4, 10); c.rotateZ(Math.PI / 2); return c; }), mat('#5A3A22', { rough: 0.7 }));
    grip.position.y = 18.4;
    this.lid.add(grip);
    // Flames.
    this.flames = Array.from({ length: 13 }, (_, i) => {
      const m = new L3D.Mesh(geo('flame', () => L3D.lathe([[0, 0], [2.2, 1.2], [3, 4], [2.2, 8], [0.9, 12], [0, 15]], 10)),
        L3D.plain({ color: ['#FF7A1A', '#FFB52E', '#FF5A1A'][i % 3], transparent: true, opacity: 0.6, depthWrite: false, additive: true }));
      const a = i * 2.4;
      const r = 16 * Math.sqrt((i + 0.4) / 13);
      m.position.set(Math.cos(a) * r, 44, Math.sin(a) * r);
      g.add(m);
      return m;
    });
    // Steaks: body, rim of fat, grill marks on the side that was down.
    this.steaks = [0, 1, 2].map(() => {
      const n = this.add(new L3D.Node());
      const m = mat('#C2403A', { unique: true, rough: 0.55 });
      const body = mesh(geo('steak', () => {
        const o = new L3D.Outline(8);
        o.moveTo(-7, 0);
        o.quadraticCurveTo(-7, 5, -1, 4.6);
        o.quadraticCurveTo(6, 5, 7.6, 1);
        o.quadraticCurveTo(8, -4, 2, -4.4);
        o.quadraticCurveTo(-6, -6, -7, 0);
        const e = L3D.extrude(o, 1.2, 0.9, 3);
        e.translate(0, 0, -0.6);
        e.rotateX(-Math.PI / 2);
        return e;
      }), m);
      n.add(body);
      const fat = mesh(geo('steak-f', () => {
        const pts = [[-7.6, 0.6], [-6.4, 3.6], [-3.4, 5.1], [0.6, 5.3], [4.4, 4.7]];
        return mergeGeos(pts.slice(1).map((p, i) => tubeGeo(V3(pts[i][0], 0, -pts[i][1]), V3(p[0], 0, -p[1]), 1.15, 6)));
      }), mat('#F3D9C4', { rough: 0.6 }));
      n.add(fat);
      const marks = mesh(geo('steak-m', () => mergeGeos([-4, -0.6, 2.8].map((x) => L3D.box(1, 0.3, 7).rotateY(0.35).translate(x, -1.6, 0)))), mat('#25120B', { rough: 0.9 }), false);
      n.add(marks);
      return { n, m, marks };
    });
  }

  /* ------------------------------ story ------------------------------ */

  /** Key poses: where the hand is, seen from the cook (angle, reach, height). */
  _story() {
    const HOME = -15;
    const PLATE = [[-58, 50.8, -15], [-58, 54, -15], [-58, 57.2, -15]];
    const SPOT = [[19, 50.6, -9], [34, 50.6, -1], [20, 50.6, 9]];
    const LID0 = [26, 48.6, 0];
    const LID1 = [-70, 49, 14];
    const K = [];
    const E = { grab: [], place: [], flip0: [], flip1: [], serve0: [], serve1: [], from: [2, 1, 0] };
    let now = 0;
    let x = HOME;
    // Tongs reach 10 further than the hand and 8 lower.
    const key = (dt, p, mode) => {
      now += dt;
      const dx = p[0] - x;
      let a = Math.atan2(p[2], dx);
      if (a < -Math.PI / 2) a += Math.PI * 2;
      const r = Math.hypot(dx, p[2]);
      K.push({ t: now, a, r: mode === 'tip' ? r - 10 : r, y: mode === 'tip' ? p[1] + 8 : p[1], mode, x });
    };
    const up = (p, d) => [p[0], p[1] + d, p[2]];
    const rest = [12, 42, 4];
    key(0, rest, 'tip');
    key(0.8, rest, 'tip');
    key(1.0, up(LID0, 18), 'hand');
    key(0.3, up(LID0, 18), 'hand'); E.lidOff = now;
    key(0.8, [20, 84, 4], 'hand');
    key(0.7, [-14, 80, 30], 'hand');
    x = -36;
    key(1.0, up(LID1, 18), 'hand'); E.lidDown = now;
    x = HOME;
    key(0.8, up(PLATE[2], 14), 'tip');
    [2, 1, 0].forEach((s, i) => {
      key(0.5, up(PLATE[s], 3), 'tip');
      key(0.25, PLATE[s], 'tip'); E.grab[i] = now;
      key(0.4, up(PLATE[s], 14), 'tip');
      key(0.6, [-13, 66, 34], 'tip');
      key(0.6, up(SPOT[i], 6), 'tip');
      key(0.3, SPOT[i], 'tip'); E.place[i] = now;
      key(0.35, up(SPOT[i], 11), 'tip');
      if (i < 2) key(0.7, [-15, 66, 33], 'tip');
    });
    key(0.6, rest, 'tip'); E.soot = now;
    key(4.6, rest, 'tip');
    [0, 1, 2].forEach((i) => {
      key(0.4, up(SPOT[i], 3), 'tip');
      key(0.15, SPOT[i], 'tip'); E.flip0[i] = now;
      key(0.35, up(SPOT[i], 13), 'tip');
      key(0.3, up(SPOT[i], 6), 'tip');
      key(0.2, SPOT[i], 'tip'); E.flip1[i] = now;
      key(0.25, up(SPOT[i], 8), 'tip');
    });
    key(0.5, rest, 'tip'); E.ketchup = now;
    key(4.8, rest, 'tip');
    [0, 1, 2].forEach((i) => {
      key(0.4, up(SPOT[i], 3), 'tip');
      key(0.15, SPOT[i], 'tip'); E.serve0[i] = now;
      key(0.4, up(SPOT[i], 13), 'tip');
      key(0.6, [-13, 66, 34], 'tip');
      key(0.5, up(PLATE[i], 5), 'tip');
      key(0.2, PLATE[i], 'tip'); E.serve1[i] = now;
      key(0.3, up(PLATE[i], 12), 'tip');
      if (i < 2) key(0.7, [-15, 66, 33], 'tip');
    });
    x = -36;
    key(0.8, up(LID1, 18), 'hand');
    key(0.25, up(LID1, 18), 'hand'); E.lidUp = now;
    key(0.6, [-58, 82, 24], 'hand');
    x = HOME;
    key(0.9, [-6, 84, 34], 'hand');
    key(0.8, up(LID0, 24), 'hand');
    key(0.3, up(LID0, 18), 'hand'); E.lidOn = now;
    key(0.6, rest, 'tip');
    E.steal = E.lidUp + 1.1;
    key(0.4, rest, 'tip');
    key(0.7, [-40, 62, 26], 'tip'); E.seen = now;
    key(2.6, [-40, 64, 26], 'tip');
    key(0.9, rest, 'tip');
    this.S = { K, E, T: now, HOME, PLATE, SPOT, LID0, LID1 };
  }

  _at(tau) {
    const { K } = this.S;
    let i = 1;
    while (i < K.length - 1 && K[i].t < tau) i += 1;
    const a = K[i - 1];
    const b = K[i];
    const raw = b.t > a.t ? clamp((tau - a.t) / (b.t - a.t), 0, 1) : 1;
    const f = ease(raw);
    return { a: lerp(a.a, b.a, f), r: lerp(a.r, b.r, f), y: lerp(a.y, b.y, f), x: lerp(a.x, b.x, f), mode: f < 0.5 ? a.mode : b.mode, stepping: a.x !== b.x ? raw : -1 };
  }

  /* ------------------------------ frame ------------------------------ */

  update(dt) {
    const { t, S } = this;
    const { E } = S;
    this.gagClock(dt, this.pace < 0.04 && this.paceTarget < 0.02);
    const { gag } = this;
    const gt = this.gagT;
    if (gag) this.tau = 0; else this.tau = (this.tau + dt * this.pace) % S.T;
    const { tau } = this;
    const wind = clamp(this.look.wind || 0, 0, 60);
    const k = this._at(tau);
    const X = {};
    let mouth = 'smile';
    let soaked = 0;

    // ----- cook at work -----
    const yaw = -k.a;
    const cx = k.x;
    let lean = clamp((k.r - 15) * 0.95, -4, 27) + Math.sin(t * 1.1) * 0.8;
    let P = standPose3();
    if (k.stepping >= 0) {
      const w = Math.sin(k.stepping * Math.PI);
      this.ph = (this.ph || 0) + dt * 1.1 * this.pace;
      P = blendTo(P, gaitPose(GAITS.walk, this.ph, 0.6, 1), w);
    }
    bend(P, lean);
    const hand = [k.r, -k.y];
    armTo(P, true, hand, -1);
    P.headTilt = clamp((Math.atan2(hand[1] + 8 - P.head[1], hand[0] - P.head[0]) / RAD) * 0.5, -14, 28);
    X.handZ = 0;
    if (k.mode === 'hand' && !gag) {
      armTo(P, false, [hand[0] - 3, hand[1] + 2], -1);
      X.hand2Z = -4;
    } else {
      armTo(P, false, rotAround([-1, -STAND_HIP - 3], P.hip, lean * 0.5), 1);
      X.hand2Z = -12.5;
    }
    const seen = tau > E.seen - 0.3 && tau < E.seen + 2.4 && !gag;
    if (seen) {
      // The top steak is gone!
      mouth = 'open';
      const c = clonePose(P);
      bend(c, -6);
      const b = Math.sin(t * 12) * 2;
      armTo(c, false, [c.shoulder[0] + 18, c.shoulder[1] - 6 + b], -1);
      P = blendTo(P, c, hump(tau, E.seen - 0.3, E.seen, E.seen + 1.9, E.seen + 2.4));
      X.hand2Z = -7;
    }

    // ----- comedy -----
    let tongsOn = !gag;
    let fire = gag ? 0 : 1;
    let lidAway = 0;
    let hatOn = true;
    let rootY = 0;
    let rootX = cx;
    let rootZ = 0;
    let turn = yaw;
    let tilt = 0;
    let bottle = null;
    let umb = false;
    let own = false;
    let bumSmoke = false;
    this.parasol.position.set(128, 0, -84);
    this.parasol.rotation.set(0, 0, 0.03 * Math.sin(t * 1.1) + wind * 0.0016);
    this.parasol.visible = true;
    this.flyHat.visible = false;
    if (gag) { P = standPose3(); X.handZ = undefined; X.hand2Z = undefined; mouth = 'frown'; }
    if (gag === 'wind') {
      const fly = hump(gt, 4.2, 5, 10, 10.9);
      const hold = hump(gt, 2.6, 3.3, 11, 11.8);
      own = hold > 0.3;
      if (hold > 0) {
        // Both hands on the rim; then his feet leave the ground.
        const C = standPose3();
        const wv = (q) => Math.sin(t * 9 - q) * 3.4 * fly;
        const reach = lerp(17, 5, fly);
        const hy = lerp(-49, -STAND_HIP - LEG.torso - 25, fly);
        bend(C, lerp(20, 0, fly));
        C.head = [C.head[0] + 3 * fly, C.head[1] + 3 * fly];
        C.headTilt = -24 * fly;
        armTo(C, true, [reach, hy], -1);
        armTo(C, false, [reach, hy], -1);
        C.ankle = [C.ankle[0] + wv(2.4), C.ankle[1] + 0];
        C.ankle2 = [C.ankle2[0] + wv(3.2), C.ankle2[1] + 1];
        C.knee = [lerp(C.ankle[0], C.hip[0], 0.5) + 1.6 + wv(1), (C.hip[1] + C.ankle[1]) / 2];
        C.knee2 = [lerp(C.ankle2[0], C.hip[0], 0.5) + 1.6 + wv(1.6), (C.hip[1] + C.ankle2[1]) / 2];
        C.footAng = 44 * fly;
        C.footAng2 = 52 * fly;
        P = blendTo(P, C, hold);
        X.handZ = lerp(SHO_W, 7, hold);
        X.hand2Z = lerp(-SHO_W, -7, hold);
        // Turned flat around his hands, which stay at the grill.
        tilt = -fly * (1.86 + 0.1 * Math.sin(t * 5));
        const hx = lerp(3.4, 4.6, 1);
        const ax = P.hand[0];
        const ay = -P.hand[1];
        const wx = hx + ax * Math.cos(tilt) - ay * Math.sin(tilt);
        const wy = ax * Math.sin(tilt) + ay * Math.cos(tilt);
        void wx;
        rootX = lerp(S.HOME, 4.6 - (ax * Math.cos(tilt) - ay * Math.sin(tilt)), fly);
        rootY = lerp(0, 50 - wy, fly);
        mouth = fly > 0.3 ? 'open' : 'frown';
      }
      turn = 0;
      hatOn = gt < 1.9 || gt > 12.2;
      const ft = gt - 1.9;
      if (ft > 0 && ft < 3) {
        if (!this.hatFrom || ft < 0.05) this.hatFrom = this.cook.head.localToWorld(V3(-1, 6, 0));
        this.flyHat.visible = true;
        this.flyHat.position.set(this.hatFrom.x - 30 * ft - 38 * ft * ft, this.hatFrom.y + 26 * ft - 3 * ft * ft, this.hatFrom.z - 14 * ft);
        this.flyHat.rotation.set(ft * 2, ft * 3, ft * 6);
      }
      // The parasol takes off and tumbles through the picture.
      const pt3 = gt - 5.4;
      if (pt3 > 0) {
        this.parasol.position.set(128 - 60 * pt3 - 34 * pt3 * pt3, 26 * pt3 + 8 * Math.sin(pt3 * 5), -84 - 10 * pt3);
        this.parasol.rotation.set(pt3 * 0.5, pt3, pt3 * 1.7);
        this.parasol.visible = pt3 < 4 || gt > 12.4;
        if (gt > 12.4) { this.parasol.position.set(128, 0, -84); this.parasol.rotation.set(0, 0, 0); }
      }
    } else if (gag === 'rain') {
      // His umbrella is for the grill. He himself gets wet.
      own = true;
      umb = true;
      lidAway = 1;
      fire = 0.75;
      lean = 9;
      bend(P, lean);
      const u = gt % 5.5;
      armTo(P, true, [P.shoulder[0] + 23, P.shoulder[1] + 5], -1);
      X.handZ = 4;
      const wipe = hump(u, 2, 2.5, 3.6, 4.2);
      armTo(P, false, lerpPt([P.shoulder[0] + 6, P.shoulder[1] + 24], [P.head[0] + 9 + Math.sin(t * 9) * 2, P.head[1] - 2], wipe), -1);
      X.hand2Z = lerp(-SHO_W, -3, wipe);
      X.headYaw = -55 * hump(u, 0.4, 0.8, 1.6, 2);
      P.headTilt = 8;
      soaked = 1;
      turn = 0;
      rootX = S.HOME - 1;
      mouth = wipe > 0.5 ? 'frown' : 'calm';
    } else if (gag === 'cold') {
      // Warms his hands, then the other side. Too close!
      own = gt > 1;
      fire = 1;
      lidAway = 1;
      const rnd2 = hump(gt, 4.6, 5.4, 8.2, 8.5);
      turn = -Math.PI * rnd2;
      const h1 = 1 - rnd2;
      const tr = tremor(t) * 0.5 * (gt < 6 ? 1 : 0.2);
      bend(P, 12 * h1 - 2);
      P.shoulder = [P.shoulder[0] + tr, P.shoulder[1]];
      P.head = [P.head[0] + tr, P.head[1]];
      const rub = Math.sin(t * 8) * 1.8;
      armTo(P, true, lerpPt([6, -STAND_HIP - 6], [P.shoulder[0] + 21, -62 + rub], h1), -1);
      armTo(P, false, lerpPt([6, -STAND_HIP - 6], [P.shoulder[0] + 21, -62 - rub], h1), -1);
      X.handZ = lerp(12, 5, h1);
      X.hand2Z = lerp(-12, -5, h1);
      rootX = S.HOME + 6 * rnd2;
      bumSmoke = gt > 6 && gt < 10;
      if (rnd2 > 0.8) mouth = gt < 7.6 ? 'smile' : 'open';
      const ouch = hump(gt, 8.0, 8.3, 10.4, 11);
      if (ouch > 0) {
        // Jumps away and rubs his seat.
        const C = standPose3(12);
        const q = Math.sin(t * 14) * 2;
        armTo(C, true, [-9, -STAND_HIP + 3 + q], 1);
        armTo(C, false, [-9, -STAND_HIP + 3 - q], 1);
        P = blendTo(P, C, ouch);
        X.handZ = lerp(X.handZ, 5, ouch);
        X.hand2Z = lerp(X.hand2Z, -5, ouch);
        rootY = Math.abs(Math.sin(t * 9)) * 8 * ouch;
        turn = lerp(-Math.PI, -Math.PI / 2, ramp(gt, 8, 8.5)) * (1 - ramp(gt, 10.6, 11.4));
        rootX = lerp(S.HOME + 6, S.HOME - 9, ramp(gt, 8, 8.4)) + 9 * ramp(gt, 10.6, 11.4);
        rootZ = 14 * ouch;
        mouth = 'open';
      }
    } else if (gag === 'hot') {
      const c = hump(gt, 3.4, 4.2, 7.8, 8.6);
      own = c > 0.3;
      turn = -0.5;
      if (c > 0) {
        const C = standPose3(-3);
        C.headTilt = -18;
        armTo(C, true, [C.head[0] + 8, C.head[1] - 23], -1);
        P = blendTo(P, C, c);
        X.handZ = lerp(SHO_W, 3, c);
        bottle = [-4, 2, lerp(0.2, 2.3, c)];
        hatOn = gt < 3.6 || gt > 8.6;
        if (c > 0.9) {
          const at = this.cook.head.localToWorld(V3(rnd(-3, 4), 12, rnd(-3, 3)));
          if (Math.random() < dt * 45) this.drops.emit(at, V3(rnd(-20, 20), rnd(-5, 12), rnd(-16, 16)), 0.8, 1.2, 1);
          if (Math.random() < dt * 9) this.world.puff(at, V3(rnd(-6, 6), 26, 0), 1.7, 1.4, 0.55, '#FFFFFF');
          soaked = 0.7;
          mouth = 'laugh';
        }
      }
    }
    if (gag && gag.endsWith('2')) { own = acting(this); turn = 0; rootX = S.HOME; if (gag === 'cold2') rootZ = 36 * hump(gt, 0.2, 1.2, 12.3, 13.3); }
    const { reason, w } = moodBlend(this, this.mood, dt, !!gag && !own);
    P = this.react(P, X, reason, w, { step: reason === 'cold' ? 5 : 0 });
    // While he waits for the meat: a jet of flame, and the ketchup.
    const sootT = gag ? -1 : tau - E.soot - 0.3;
    const redT = gag ? -1 : tau - E.ketchup - 0.4;
    const extra = sootT > 0 && sootT < 9.4 ? { act: 'soot', at: sootT } : redT > 0 && redT < 9 ? { act: 'ketchup', at: redT } : { noLook: seen };
    P = this.acts.run(this.cook, P, X, dt, extra);
    if (redT > 0 && redT < 3.6) tongsOn = false;
    const played = this.acts.c;
    if (played) { soaked = Math.max(soaked, played.soaked); if (played.bare) hatOn = false; }

    this.cook.root.position.set(rootX, rootY, rootZ);
    this.cook.root.rotation.set(0, turn, tilt);
    this.cook.apply(P, X);
    this.face(this.cook, mouth);
    this.acts.done(this.cook);
    this.hat.visible = hatOn;
    this.bottle.visible = !!bottle;
    if (bottle) placeInHand(this.bottle, this.cook, ...bottle);
    this.umbrella.visible = umb;
    if (umb) placeInHand(this.umbrella, this.cook, 1, 0, -0.55);
    const hp = this.cook.torso.position;
    this.apron.position.copy(hp);
    const kn = Math.max(P.knee[0], P.knee2[0]) - P.hip[0];
    this.apron.rotation.z = clamp(kn * 0.03, 0, 0.5);

    // Tongs: closed while they hold meat.
    const tipL = V3(P.hand[0] + 10, -P.hand[1] - 8, 0);
    this.tongs.forEach((m, i) => {
      m.visible = tongsOn && k.mode === 'tip';
      const open = this.holding ? 0.5 : 2;
      boneTo(m, V3(P.hand[0], -P.hand[1], X.handZ || 0), V3(tipL.x, tipL.y, i ? open : -open), 10);
    });
    const dir = V3(Math.cos(k.a), 0, Math.sin(k.a));
    const handW = V3(cx, k.y, 0).addScaledVector(dir, k.r);
    const tipW = V3(cx, k.y - 8, 0).addScaledVector(dir, k.r + 10);

    // ----- lid -----
    const on = (a, b) => !gag && tau >= a && tau < b;
    this.lid.rotation.set(0, 0, 0);
    if (on(E.lidOff, E.lidDown) || on(E.lidUp, E.lidOn)) {
      this.lid.position.set(handW.x, handW.y - 18, handW.z);
      this.lid.rotation.set(0, yaw, 0);
    } else if (on(E.lidDown, E.lidUp) || lidAway) this.lid.position.set(...S.LID1);
    else this.lid.position.set(...S.LID0);
    const openT = lidAway || (tau > E.lidOff + 0.4 && tau < E.lidOn - 0.2 && !gag) ? 1 : 0;
    this.lidOpen = lerp(this.lidOpen, openT, Math.min(1, dt * 3));

    // ----- steaks -----
    this.holding = false;
    let onGrill = 0;
    let flare = 6 * hump(sootT, 0.35, 0.6, 1, 1.7);
    const since = (te) => (!gag && tau >= te ? Math.exp(-(tau - te) * 2.2) : 0);
    const dogT = gag ? -1 : tau - E.steal;
    const GRAB = 1.5;
    this.steaks.forEach((s, i) => {
      const { n, m, marks } = s;
      let pos = S.PLATE[E.from[i]];
      let turnX = 0;
      let state = 'raw';
      if (!gag) {
        if (tau >= E.serve1[i]) state = 'done';
        else if (tau >= E.serve0[i]) state = 'served';
        else if (tau >= E.flip1[i]) state = 'second';
        else if (tau >= E.flip0[i]) state = 'flip';
        else if (tau >= E.place[i]) state = 'first';
        else if (tau >= E.grab[i]) state = 'carry';
      }
      if (state === 'carry' || state === 'served' || state === 'flip') { pos = [tipW.x, tipW.y, tipW.z]; this.holding = true; }
      if (state === 'first' || state === 'second') { pos = S.SPOT[i]; onGrill += 1; }
      if (state === 'done') pos = S.PLATE[i];
      if (state === 'flip') turnX = ((tau - E.flip0[i]) / (E.flip1[i] - E.flip0[i])) * Math.PI;
      if (state === 'second' || state === 'served' || state === 'done') turnX = Math.PI;
      const c1 = gag ? 0 : clamp((tau - E.place[i]) / (E.flip0[i] - E.place[i]), 0, 1);
      const c2 = gag ? 0 : clamp((tau - E.flip1[i]) / (E.serve0[i] - E.flip1[i]), 0, 1);
      m.color.set('#C2403A').lerp(new L3D.Color('#6B3420'), c1 * 0.65 + c2 * 0.3);
      marks.visible = c1 > 0.4;
      n.position.set(...pos);
      n.rotation.set(turnX, i * 0.5 + (this.holding && pos[0] === tipW.x ? yaw : 0), 0);
      // New meat appears at the start of a round, the served one is eaten.
      n.scale.setScalar(gag ? 1 : Math.max(0.001, ramp(tau, 0, 0.25) * (1 - ramp(tau, S.T - 0.3, S.T))));
      n.visible = true;
      if (i === 2 && dogT > GRAB) {
        n.position.copy(this.dog.head.localToWorld(V3(12, -4, 0)));
        n.rotation.set(0.3, Math.PI / 2 + this.dog.root.rotation.y, 0.2);
        n.visible = dogT < 3.4;
      }
      flare += since(E.place[i]) + since(E.flip1[i]) * 0.8;
    });

    // ----- fire, smoke, sparks -----
    const open = this.lidOpen;
    this.coalM.emissiveIntensity = fire * (0.7 + 0.25 * Math.sin(t * 3.1) + 0.5 * open);
    this.flames.forEach((f, i) => {
      const lick = 0.45 + 0.55 * Math.abs(Math.sin(t * (6.3 + i * 0.9) + i * 2.1));
      const h = fire * open * (0.3 + 0.35 * lick + Math.min(1.6, flare) * 0.75 * (0.6 + 0.4 * Math.sin(i * 1.7 + t * 9)));
      f.visible = h > 0.05;
      f.scale.set(0.7 + 0.3 * lick, h, 0.7 + 0.3 * lick);
      f.rotation.z = Math.sin(t * 4 + i) * 0.12 + clamp(wind, 0, 50) * 0.008;
    });
    this.smokeT -= dt * fire * (open * (0.7 + onGrill * 0.8 + flare * 3) + (1 - open) * 0.5);
    if (this.smokeT <= 0 && fire > 0) {
      const at = open > 0.5 ? V3(26 + rnd(-12, 12), 56, rnd(-10, 10)) : V3(36, 61, 6);
      this.world.puff(at, V3(rnd(-5, 5), rnd(20, 34), rnd(-4, 4)), rnd(1.3, 2.1), 2.6, 0.3 + 0.05 * onGrill, onGrill ? '#C9CDD3' : '#DDE3EA');
      this.smokeT = 0.42;
    }
    if (open > 0.5 && fire && (onGrill || flare > 0.2) && Math.random() < dt * (3 + flare * 16)) {
      this.sparks.emit(V3(26 + rnd(-14, 14), 50, rnd(-13, 13)), V3(rnd(-24, 24), rnd(60, 130), rnd(-24, 24)), 0.55, 0.42, 40);
    }
    this.sparks.step(dt);
    if (bumSmoke && Math.random() < dt * 11) {
      const at = this.cook.body.localToWorld(V3(-8, STAND_HIP + 2, rnd(-4, 4)));
      this.world.puff(at, V3(rnd(-6, 6), 22, rnd(-4, 4)), 1.2, 1.5, 0.6, '#8D949D');
    }

    // ----- dog -----
    const D = { v: 0, wag: 0.8, pant: 1, look: 6 };
    let dx = 74;
    let dz = 34;
    let dy = 0;
    let dyaw = Math.PI - 0.25;
    if (dogT > 0) {
      const keys = [[0, 74], [1.25, -30, 1], [1.75, -40], [3.4, -300]];
      dx = keyAt(keys, dogT);
      D.v = 150;
      dz = lerp(34, 14, hump(dogT, 0.4, 1.3, 1.7, 2.3)) + 14 * hump(dogT, 0.1, 0.5, 0.8, 1.2);
      dy = 34 * Math.sin(clamp((dogT - 1.1) / 0.85, 0, 1) * Math.PI);
      D.air = clamp(dy / 14, 0, 1);
      D.look = dy ? 10 : 0;
      dyaw = Math.PI;
      D.pant = 0;
    } else if (!gag && tau < 3.2 && this.fed) {
      // Back for the next round, very pleased.
      dx = keyAt([[0, -300], [2.8, 74, 1], [3.2, 74]], tau);
      dyaw = Math.PI * ramp(tau, 2.6, 3.1);
      dz = 46 - 12 * ramp(tau, 2.2, 3);
      D.v = tau < 2.6 ? 140 : 0;
    } else {
      D.sit = 1;
      D.look = 12 + 6 * Math.sin(t * 0.8);
      if (gag === 'hot') { D.sit = 0; D.lie = 1; D.look = -4; }
      if (gag === 'rain') D.shake = hump(gt % 5, 3, 3.3, 4, 4.4);
      if (gag === 'cold') { D.shake = 0.1; D.pant = 0; }
      if (gag === 'wind') { D.sit = 0; D.lie = 1; D.ears = 1.2; D.pant = 0; }
    }
    if (dogT > GRAB) this.fed = true;
    if (gag) this.fed = false;
    this.dog.root.visible = dx > -290;
    this.dog.root.position.set(dx, dy, dz);
    this.dog.root.rotation.y = dyaw;
    this.dog.pose(dt, t, D);

    // ----- guest -----
    const G0 = sitPose3(23, -7, [23, 19]);
    const XG = {};
    const sip = gag ? 0 : hump(t % 7, 4, 4.7, 5.7, 6.4);
    armTo(G0, true, lerpPt([17, -34], [G0.head[0] + 9, G0.head[1] + 6], sip), -1);
    XG.handZ = lerp(9, 2, sip);
    let gm = 'smile';
    let glass = true;
    const clap = gag ? 0 : hump(tau, E.serve1[2] - 0.2, E.serve1[2] + 0.2, E.serve1[2] + 1.8, E.serve1[2] + 2.2);
    if (dogT > 1.2 || clap > 0.3 || (sootT > 1 && sootT < 5) || (redT > 2.6 && redT < 6)) gm = 'laugh';
    if (clap > 0) {
      const q = Math.abs(Math.sin(t * 11)) * 5;
      armTo(G0, true, lerpPt(G0.hand, [18, G0.shoulder[1] + 5], clap), -1);
      armTo(G0, false, lerpPt(G0.hand2, [18, G0.shoulder[1] + 5], clap), -1);
      XG.handZ = lerp(9, 1.5 + q, clap);
      XG.hand2Z = lerp(-SHO_W, -1.5 - q, clap);
      glass = clap < 0.2;
    }
    let G1 = G0;
    if (gag) {
      const watch = (gag === 'wind' && gt > 4.4) || (gag === 'cold' && gt > 7.6) || (gag === 'rain' && gt % 5.5 > 2) || (gag === 'hot' && gt > 4.6 && gt < 9) || (gag.endsWith('2') && gt > 2.6 && gt < 11);
      G1 = this.react(G0, XG, watch || gag === 'rain' ? null : reason, w, { seed: 3 });
      gm = watch ? 'laugh' : gag === 'rain' ? 'smile' : 'frown';
      glass = watch || gag === 'rain' || gag === 'hot';
      if (w > 0.4 && !watch && gag !== 'rain') glass = false;
    }
    this.guest.apply(G1, XG);
    this.face(this.guest, gm);
    this.glass.visible = glass;
    if (glass) placeInHand(this.glass, this.guest, 1, 0, sip * 0.5);

    this.bodies(dt, [this.cook, this.guest], soaked);
  }

  setLook(look, pace, mood) {
    super.setLook(look, pace, mood);
    // Snow and rain on the slabs of the terrace.
    const W = this.world;
    ['#B9B3A8', '#ADA79C', '#C4BEB3'].forEach((c, i) => {
      this.slabs[i].color.set(c).multiplyScalar(1 - (W.wet || 0) * 0.35);
      if (W.snowy) this.slabs[i].color.lerp(new L3D.Color('#EEF3F8'), 0.85);
    });
  }

  frame() {
    return { x: -4, z: 0, y: 53, lz: 0, lo: -94, hi: 92 };
  }
}

/* ------------------------------------------------------------------ *
 *  More comedy for all scenes.
 *    Extras3D  passers-by behind the figures: a saucer that steals a cow,
 *              a sheep on a pogo stick, ducks with an umbrella ... They fit
 *              the weather, and the people turn their heads after them.
 *    Acts3D    little acts a person plays, standing or sitting: a second
 *              comedy for storm, rain, cold and heat that takes turns with
 *              the first one, and some for good weather.
 * ------------------------------------------------------------------ */

/** Ellipsoid as part of a small figure. */
function bit(g, color, r, p, o = {}) {
  const m = blob(color, r[0], r[1], r[2], { rough: 0.8, ...o });
  m.position.set(p[0], p[1], p[2]);
  if (o.rz) m.rotation.z = o.rz;
  if (o.rx) m.rotation.x = o.rx;
  if (o.ry) m.rotation.y = o.ry;
  g.add(m);
  return m;
}
/** Round rod as part of a small figure. */
function rod(g, color, a, b, r, r1 = r, o = {}) {
  const m = mesh(tubeGeo(V3(...a), V3(...b), r, 9, r1), mat(color, { rough: 0.7, ...o }));
  g.add(m);
  return m;
}
/** Legs that swing around their upper end. */
function legsOf(g, list, len, r, color, foot) {
  return list.map(([x, y, z], i) => {
    const l = new L3D.Node();
    l.position.set(x, y, z);
    rod(l, color, [0, 0, 0], [0, -len, 0], r, r * 0.85);
    bit(l, foot, [r * 1.5, r * 0.9, r * 1.2], [r * 0.5, -len, 0]);
    g.add(l);
    return { l, i };
  });
}
/** Dark glasses for an animal; x, y of the eyes, d their distance. */
function shades(g, x, y, d, r) {
  [1, -1].forEach((sd) => bit(g, '#11161D', [r * 0.5, r * 0.8, r], [x, y, sd * d], { rough: 0.15 }));
  rod(g, '#11161D', [x, y + r * 0.3, -d], [x, y + r * 0.3, d], r * 0.18);
}
/** Speech bubble in the language of the card. */
function sayer(scene) {
  return (de, en, lang, p, size = 34) => {
    const text = lang === 'de' ? de : SOUNDS[lang]?.[en] || en;
    const key = text;
    if (!scene.said) scene.said = new Map();
    if (!scene.said.has(key)) {
      const s = bubbleSprite(text);
      scene.said.set(key, s);
      scene.add(s);
    }
    const s = scene.said.get(key);
    s.visible = true;
    s.scale.set(size, size / 2, 1);
    s.position.copy(p);
  };
}

const FIG = {
  cow() {
    const g = new L3D.Node();
    const W = '#F6F3EC';
    const K = '#2A2422';
    bit(g, W, [21, 12, 10.5], [0, 30, 0]);
    bit(g, K, [8, 7, 4], [-8, 33, 7.6]);
    bit(g, K, [7, 6, 4], [8, 30, -8]);
    bit(g, K, [6, 4, 7], [6, 38.6, 1]);
    bit(g, '#F2A7A7', [5, 4, 4.4], [-9, 18.6, 0]);
    const h = new L3D.Node();
    h.position.set(21, 38, 0);
    bit(h, W, [8, 7.4, 6.6], [2, 2, 0]);
    bit(h, '#F2B7A7', [4.6, 4.6, 5.6], [9, -1, 0]);
    [1, -1].forEach((sd) => {
      bit(h, K, [1.2, 1.5, 1.1], [7.4, 4.6, sd * 3.6], { rough: 0.3 });
      bit(h, K, [0.8, 1, 0.8], [13.2, 0, sd * 2]);
      bit(h, K, [2, 1.6, 4.6], [-1, 5, sd * 8]);
      rod(h, '#E8DFC8', [1, 8, sd * 3.4], [2, 13, sd * 6], 1.2, 0.4);
    });
    g.add(h);
    rod(g, W, [-20, 34, 0], [-27, 22, 0], 0.9);
    bit(g, K, [2, 3, 2], [-27, 20, 0]);
    const legs = legsOf(g, [[13, 22, 6], [13, 22, -6], [-13, 22, 6], [-13, 22, -6]], 20, 2.7, W, K);
    return { g, h, legs, swing(t, k) { legs.forEach(({ l, i }) => { l.rotation.z = Math.sin(t * 9 + i * 1.7) * k; }); } };
  },
  sheep() {
    const g = new L3D.Node();
    const W = '#F8F6F0';
    const K = '#2B2A2E';
    [[0, 24, 0, 12], [-8, 25, 4, 8], [-8, 25, -4, 8], [8, 26, 4, 8], [8, 26, -4, 8], [0, 32, 0, 8], [-11, 27, 0, 7]].forEach(([x, y, z, r]) => bit(g, W, [r, r * 0.86, r * 0.86], [x, y, z], { rough: 1 }));
    const h = new L3D.Node();
    h.position.set(16, 33, 0);
    bit(h, K, [6.6, 5.4, 4.6], [2, 0, 0]);
    bit(h, W, [5, 4, 5], [-1, 5, 0], { rough: 1 });
    [1, -1].forEach((sd) => {
      bit(h, '#FFFFFF', [1, 1.6, 1.3], [5.6, 2, sd * 2.4], { shadow: false });
      bit(h, '#11161D', [0.6, 0.8, 0.7], [6.5, 2, sd * 2.4], { shadow: false });
      bit(h, K, [1.4, 1.2, 4], [-0.6, 1, sd * 6], { rx: sd * 0.4 });
    });
    g.add(h);
    const legs = legsOf(g, [[7, 17, 5], [7, 17, -5], [-7, 17, 5], [-7, 17, -5]], 15, 1.9, K, K);
    return { g, h, legs, swing(t, k) { legs.forEach(({ l, i }) => { l.rotation.z = Math.sin(t * 11 + i * 1.7) * k; }); } };
  },
  hen() {
    const g = new L3D.Node();
    const W = '#F4EFE6';
    bit(g, W, [10, 9, 7.6], [0, 17, 0]);
    bit(g, '#C9803F', [6, 6, 5], [-9, 22, 0], { rz: 0.7 });
    bit(g, W, [4.6, 7, 4.4], [8, 25, 0]);
    bit(g, W, [4.4, 4.4, 4], [9.4, 31, 0]);
    [[8, 36], [10.4, 36.4], [12.4, 35]].forEach(([x, y]) => bit(g, '#E0352B', [1.6, 2.2, 1], [x, y, 0]));
    bit(g, '#E0352B', [1.4, 2.4, 1.4], [13, 27, 0]);
    const beak = mesh(geo('hen-beak', () => { const c = L3D.cone(1.7, 5, 8); c.rotateZ(-Math.PI / 2); return c; }), mat('#FFB020', { rough: 0.5 }));
    beak.position.set(15.4, 30.6, 0);
    g.add(beak);
    [1, -1].forEach((sd) => bit(g, '#11161D', [0.7, 1, 0.7], [12, 32.4, sd * 2.9], { shadow: false }));
    const wings = [1, -1].map((sd) => {
      const w = new L3D.Node();
      w.position.set(1, 21, sd * 6.6);
      bit(w, '#E4D8C4', [6.6, 5, 1.6], [-2, -3.4, sd * 0.8]);
      g.add(w);
      return { w, sd };
    });
    const legs = legsOf(g, [[1, 10, 3], [1, 10, -3]], 9, 0.9, '#FFB020', '#FFB020');
    return { g, wings, legs, flap(t, k) { wings.forEach(({ w, sd }) => { w.rotation.x = -sd * (0.2 + k * (1 + Math.sin(t * 22))); }); } };
  },
  turtle() {
    const g = new L3D.Node();
    const S = '#7FB55A';
    const shell = mesh(geo('t-shell', () => L3D.ball(1, 18, 9, 0, Math.PI * 2, 0, Math.PI / 2)), mat('#3E7A3C', { rough: 0.55 }));
    shell.scale.set(15, 12, 12);
    shell.position.y = 7;
    g.add(shell);
    bit(g, '#C9B36A', [14.6, 3, 11.6], [0, 7, 0]);
    [[0, 18, 0], [8, 14.6, 4], [8, 14.6, -4], [-8, 14.6, 4], [-8, 14.6, -4]].forEach((p) => bit(g, '#5E9A4C', [3.6, 1.6, 3.4], p));
    const h = new L3D.Node();
    h.position.set(17, 14, 0);
    rod(h, S, [-5, -4, 0], [0, 0, 0], 2.4);
    bit(h, S, [5, 4.4, 4.2], [2, 1.6, 0]);
    const band = mesh(geo('t-band', () => L3D.tube(4.7, 4.7, 1.6, 18, true)), mat('#FF5F52', { rough: 0.7, side: L3D.DOUBLE }));
    band.position.set(1.6, 4, 0);
    h.add(band);
    [1, -1].forEach((sd) => { bit(h, '#FFFFFF', [1.1, 1.4, 1], [5.4, 2.4, sd * 2]); bit(h, '#11161D', [0.6, 0.9, 0.6], [6.4, 2.4, sd * 2]); });
    g.add(h);
    const legs = legsOf(g, [[9, 7, 8], [9, 7, -8], [-9, 7, 8], [-9, 7, -8]], 6, 2.3, S, S);
    return { g, h, legs, swing(t, k) { legs.forEach(({ l, i }) => { l.rotation.z = Math.sin(t * 26 + (i % 3 ? 0 : Math.PI)) * k; }); } };
  },
  pig() {
    const g = new L3D.Node();
    const P = '#F4A6B4';
    bit(g, P, [15, 10.5, 10], [0, 18, 0]);
    bit(g, P, [8, 7.6, 7.4], [14, 22, 0]);
    bit(g, '#E98A9C', [2, 3, 3.6], [22, 21, 0]);
    [1, -1].forEach((sd) => {
      bit(g, '#8A3F50', [0.6, 1, 0.8], [23.8, 21, sd * 1.4], { shadow: false });
      bit(g, '#11161D', [0.8, 1.2, 0.8], [19.6, 25, sd * 3.6], { shadow: false });
      bit(g, '#E98A9C', [2, 3.4, 2.6], [12.6, 29, sd * 4.6], { rx: sd * 0.4 });
    });
    const tail = mesh(geo('pig-tail', () => L3D.ring(2.2, 0.6, 6, 14, Math.PI * 1.6)), mat(P));
    tail.position.set(-16, 21, 0);
    g.add(tail);
    const wings = [1, -1].map((sd) => {
      const w = new L3D.Node();
      w.position.set(-1, 26, sd * 6);
      [[0, 7, 6, 9], [-4, 11, 4.6, 7], [4, 12, 3.6, 6]].forEach(([x, z, a, b]) => bit(w, '#FFFFFF', [a, 1, b], [x, 0, sd * z]));
      g.add(w);
      return { w, sd };
    });
    legsOf(g, [[8, 10, 5], [8, 10, -5], [-8, 10, 5], [-8, 10, -5]], 7, 2.3, P, '#8A3F50');
    return { g, flap(t) { wings.forEach(({ w, sd }) => { w.rotation.x = -sd * (0.35 + Math.sin(t * 13) * 0.7); }); } };
  },
  duck(color = '#F7F4EC', s = 1) {
    const g = new L3D.Node();
    const b = new L3D.Node();
    b.scale.setScalar(s);
    g.add(b);
    bit(b, color, [9, 6.6, 6.4], [0, 10, 0]);
    bit(b, color, [3.6, 3, 3], [-8, 13, 0], { rz: -0.5 });
    bit(b, color, [3, 5.4, 3], [6, 16, 0]);
    bit(b, color, [4.4, 4.2, 4], [7, 21, 0]);
    bit(b, '#FF9A1F', [3.6, 1.1, 2.4], [12, 20, 0], { rough: 0.5 });
    [1, -1].forEach((sd) => { bit(b, '#11161D', [0.7, 0.9, 0.7], [9.6, 22.4, sd * 2.8], { shadow: false }); bit(b, '#E9E2D2', [5.6, 3.6, 1.4], [-1, 11, sd * 6]); });
    const legs = legsOf(b, [[0, 4, 2.8], [0, 4, -2.8]], 3, 0.8, '#FF9A1F', '#FF9A1F');
    return { g, b, legs };
  },
  frog() {
    const g = new L3D.Node();
    const G = '#4FAE3E';
    bit(g, G, [6, 4.2, 5], [0, 4, 0]);
    bit(g, '#DDEBB0', [4.6, 3, 4], [1.6, 3, 0]);
    bit(g, G, [4.4, 3.2, 4.4], [4, 6.6, 0]);
    [1, -1].forEach((sd) => {
      bit(g, G, [1.9, 2, 1.8], [4, 9.6, sd * 2.6]);
      bit(g, '#FFFFFF', [1.2, 1.4, 1.3], [5, 10, sd * 2.8], { shadow: false });
      bit(g, '#11161D', [0.6, 0.9, 0.7], [6, 10, sd * 2.8], { shadow: false });
      bit(g, '#3E9430', [4, 2.4, 1.8], [-3, 2.6, sd * 5], { rz: 0.4 });
      bit(g, '#3E9430', [1.4, 3, 1.2], [4.6, 2, sd * 4]);
    });
    const throat = bit(g, '#EAF2C8', [2.6, 2.4, 2.8], [6.6, 4.2, 0]);
    return { g, croak(k) { throat.scale.set(2.6 + 2.6 * k, 2.4 + 2.4 * k, 2.8 + 2.4 * k); } };
  },
  fish(color = '#FF8A3D') {
    const g = new L3D.Node();
    bit(g, color, [8.5, 4.6, 2.6], [0, 0, 0], { rough: 0.35 });
    bit(g, '#FFE3C4', [6, 2.6, 2.3], [1.6, -1.6, 0], { rough: 0.35 });
    const tail = new L3D.Node();
    tail.position.x = -7.6;
    bit(tail, color, [3.6, 1.8, 0.7], [-2.4, 2.4, 0], { rz: -0.8 });
    bit(tail, color, [3.6, 1.8, 0.7], [-2.4, -2.4, 0], { rz: 0.8 });
    g.add(tail);
    bit(g, color, [3.6, 2.2, 0.7], [-0.6, 4.6, 0], { rz: -0.3 });
    [1, -1].forEach((sd) => { bit(g, '#FFFFFF', [1.4, 1.5, 0.8], [5, 1.2, sd * 1.9], { shadow: false }); bit(g, '#11161D', [0.8, 0.9, 0.6], [5.3, 1.2, sd * 2.4], { shadow: false }); });
    return { g, wag(t) { tail.rotation.y = Math.sin(t * 22) * 0.7; } };
  },
  ufo() {
    const g = new L3D.Node();
    bit(g, '#B9C6D6', [34, 7, 34], [0, 0, 0], { rough: 0.25, metal: 0.6 });
    bit(g, '#8FA0B5', [22, 6, 22], [0, -3, 0], { rough: 0.3, metal: 0.5 });
    bit(g, '#22A85A', [5.4, 6, 5.4], [2, 9, 0]);
    [1, -1].forEach((sd) => bit(g, '#11161D', [1.6, 2.4, 1.6], [6, 10.6, sd * 2.6], { shadow: false }));
    bit(g, '#BFE6FF', [14, 14, 14], [0, 5, 0], { rough: 0.05, opacity: 0.35, shadow: false });
    const lamps = Array.from({ length: 8 }, (_, i) => {
      const a = (i / 8) * Math.PI * 2;
      return bit(g, '#FFD54A', [2.3, 1.8, 2.3], [Math.cos(a) * 29, 0.6, Math.sin(a) * 29], { emissive: i % 2 ? '#FF5F52' : '#FFD54A', emissiveIntensity: 0.9, shadow: false });
    });
    const beam = new L3D.Mesh(geo('ufo-beam', () => { const c = L3D.tube(10, 28, 72, 24, true); c.translate(0, -40, 0); return c; }), L3D.plain({ color: '#BFFFB0', transparent: true, opacity: 0.3, depthWrite: false, additive: true, side: L3D.DOUBLE }));
    g.add(beam);
    return { g, lamps, beam };
  },
  /** Skateboard; its deck is 6 above the ground. */
  board(color = '#FF5F52') {
    const g = new L3D.Node();
    bit(g, color, [20, 1.2, 6], [0, 5, 0], { rough: 0.5 });
    [[12, 4], [12, -4], [-12, 4], [-12, -4]].forEach(([x, z]) => bit(g, '#F4F6F8', [2.2, 2.2, 1.4], [x, 2.2, z]));
    return { g };
  },
  /** Large underpants with dots, waist down, legs up. */
  undies() {
    const g = new L3D.Node();
    const W = mat('#FBFBF7', { rough: 0.95, side: L3D.DOUBLE });
    const body = mesh(geo('und-b', () => { const c = L3D.tube(10.6, 11.4, 13, 26, true); c.translate(0, 0.5, 0); return c; }), W);
    g.add(body);
    const top = mesh(geo('und-t', () => L3D.ball(10.6, 22, 7, 0, Math.PI * 2, 0, Math.PI / 2)), W);
    top.scale.y = 0.4;
    top.position.y = 7;
    g.add(top);
    const band = mesh(geo('und-w', () => L3D.tube(11.8, 11.8, 2.4, 26, true)), mat('#3D8BFF', { rough: 0.8, side: L3D.DOUBLE }));
    band.position.y = -5.4;
    g.add(band);
    [1, -1].forEach((sd) => {
      const l = mesh(geo('und-l', () => { const c = L3D.tube(7, 5.8, 11, 20, true); c.translate(0, 5.5, 0); return c; }), W);
      l.position.set(0, 7, sd * 5.6);
      l.rotation.x = sd * 0.42;
      g.add(l);
    });
    for (let i = 0; i < 12; i += 1) {
      const a = i * 2.4;
      bit(g, '#FF3B5C', [1.9, 1.9, 1.9], [Math.cos(a) * 10, (i % 3) * 3.6 - 1.4, Math.sin(a) * 10], { shadow: false });
    }
    return { g };
  },
  bee() {
    const g = new L3D.Node();
    bit(g, '#FFC21F', [3, 2.2, 2.2], [0, 0, 0]);
    [-1.2, 0.8].forEach((x) => bit(g, '#1B1A1C', [0.6, 2.3, 2.3], [x, 0, 0]));
    bit(g, '#1B1A1C', [1.5, 1.5, 1.5], [3, 0.3, 0]);
    const wings = [1, -1].map((sd) => bit(g, '#EAF6FF', [1.5, 0.3, 2.6], [0, 2.4, sd * 2], { opacity: 0.7, shadow: false }));
    return { g, buzz(t) { wings.forEach((w, i) => { w.rotation.x = (i ? 1 : -1) * Math.sin(t * 60) * 0.7; }); } };
  },
  midge() {
    const g = new L3D.Node();
    bit(g, '#3A2F3A', [2.4, 1.2, 1.1], [-1.4, 0, 0], { rz: 0.3 });
    bit(g, '#3A2F3A', [1.2, 1.2, 1.2], [1.2, 0.8, 0]);
    rod(g, '#3A2F3A', [2, 0.6, 0], [4.8, -1.4, 0], 0.3, 0.12);
    [1, -1].forEach((sd) => { bit(g, '#FF5F52', [0.6, 0.6, 0.6], [1.8, 1.2, sd * 0.8], { shadow: false }); rod(g, '#3A2F3A', [0, 0, sd * 0.6], [-1, -3.4, sd * 2.8], 0.2); rod(g, '#3A2F3A', [0.8, 0, sd * 0.6], [1.6, -3.2, sd * 2.6], 0.2); });
    const wings = [1, -1].map((sd) => bit(g, '#EAF6FF', [1.6, 0.3, 3.2], [-0.6, 1.8, sd * 2.4], { opacity: 0.75, shadow: false }));
    return { g, buzz(t) { wings.forEach((w, i) => { w.rotation.x = (i ? 1 : -1) * Math.sin(t * 70) * 0.8; }); } };
  },
  /** Fried egg, flat, yolk up. */
  egg() {
    const g = new L3D.Node();
    [[0, 0, 8], [4, 3, 5], [-4, 3.4, 5], [2, -4, 5]].forEach(([x, z, r]) => bit(g, '#FCFBF5', [r, 0.9, r], [x, 0.5, z], { rough: 0.4 }));
    bit(g, '#FFB81F', [3.4, 2.4, 3.4], [0, 1.4, 0], { rough: 0.25 });
    return { g };
  },
  boot() {
    const g = new L3D.Node();
    rod(g, '#6B4A2E', [0, 0, 0], [0, 13, 0], 4, 4.6);
    bit(g, '#6B4A2E', [7.6, 4, 4.2], [4.6, 0, 0]);
    bit(g, '#2A1C12', [8.4, 1.4, 4.6], [4, -3.4, 0]);
    bit(g, '#4F9A4A', [1.2, 5, 1.8], [-3, 6, 3.4], { rz: 0.3 });
    return { g };
  },
};

/** Passers-by. */
class Extras3D {
  /** o = { water, z: lane on the ground, r: half the way, sky: height } */
  constructor(stage, o = {}) {
    this.s = stage;
    this.o = { z: -84, r: 240, sky: 84, ...o };
    this.made = {};
    this.cur = null;
    this.wait = 5;
    this.last = '';
    this.POOL = o.water
      ? { good: ['ufo', 'fin', 'rubber', 'pig'], wind: ['cowfly', 'henfly', 'laundry'], rain: ['ducks', 'fin'], cold: ['surfer', 'cowring'], hot: ['cowring', 'fin'] }
      : { good: ['ufo', 'pogo', 'hen', 'turtle', 'pig'], wind: ['cowfly', 'henfly', 'laundry'], rain: ['ducks', 'frogs'], cold: ['slide', 'snowman'], hot: ['coolcow', 'tourist'] };
    this.DUR = { ufo: 11, pogo: 10, hen: 7.5, turtle: 5, pig: 10, cowfly: 5.5, henfly: 6, laundry: 5, ducks: 15, frogs: 11, slide: 6.5, snowman: 8, coolcow: 8.5, tourist: 14, fin: 13, rubber: 13, surfer: 8, cowring: 13 };
    this.say = sayer(stage.world.scene);
    stage.world.onWrap.push((dx) => Object.values(this.made).forEach((q) => { q.g.position.x += dx; }));
  }

  kind() {
    const m = this.s.mood || {};
    const l = this.s.look || {};
    const r = moodReason(m);
    if (l.snow) return 'cold';
    if (r) return r;
    if ( (l.cold || 0) > 0.4) return 'cold';
    if (l.rain > 0.05) return 'rain';
    if (l.wind > 34) return 'wind';
    if ((m.hot || 0) > 0.4) return 'hot';
    return 'good';
  }

  start(name) { this.cur = { name, t: 0 }; this.last = name; }

  step(dt, busy) {
    const { s } = this;
    const { scene } = s.world;
    if (scene.said) scene.said.forEach((b) => { b.visible = false; });
    Object.values(this.made).forEach((q) => { q.g.visible = false; });
    if (!this.cur) {
      if (!busy) this.wait -= dt;
      if (this.wait > 0) return;
      const pool = this.POOL[this.kind()];
      const free = pool.filter((n) => n !== this.last);
      this.start(free[Math.floor(Math.random() * free.length)]);
    }
    const c = this.cur;
    c.t += dt;
    const u = c.t / this.DUR[c.name];
    if (u >= 1) { this.cur = null; this.wait = rnd(4, 9); return; }
    if (!this.made[c.name]) {
      this.made[c.name] = this[c.name]();
      scene.add(this.made[c.name].g);
    }
    const q = this.made[c.name];
    q.g.visible = true;
    const dir = q.dir || 1;
    const x = s.world.camLook.x + dir * lerp(-this.o.r, this.o.r, u);
    const z = this.o.z;
    const y = this.o.water ? s.world.waterAt(x, z) : s.world.heightAt(x, z);
    q.g.position.set(x, y, z);
    q.g.rotation.y = dir > 0 ? 0 : Math.PI;
    q.g.scale.setScalar(this.o.size || 1);
    q.move(u, s.t, dt, q.g);
    // Where the people look.
    this.eye = V3(q.g.position.x, q.g.position.y + 30, z);
    this.eyeW = hump(Math.abs(u - 0.5), -1, -0.9, 0.12, 0.2);
  }

  /** Head turn towards the passer-by: [degrees, weight]. */
  glance(rig) {
    if (!this.cur || !this.eye || !(this.eyeW > 0.01)) return [0, 0];
    const l = rig.body.worldToLocal(this.eye.clone());
    const a = Math.atan2(-(l.z - rig.head.position.z), l.x - rig.head.position.x) / RAD;
    return [clamp(a, -95, 95), this.eyeW * (Math.abs(a) > 130 ? 0 : 1)];
  }

  /* ----- the passers-by themselves ----- */

  ufo() {
    const u = FIG.ufo();
    const cow = FIG.cow();
    const g = new L3D.Node();
    g.add(u.g);
    g.add(cow.g);
    cow.g.scale.setScalar(0.75);
    return {
      g,
      move: (f, t) => {
        g.position.y += this.o.sky + 8 + Math.sin(t * 2) * 4;
        u.g.rotation.z = Math.sin(t * 1.6) * 0.08;
        u.g.rotation.y = t * 0.8;
        u.beam.material.opacity = 0.24 + 0.08 * Math.sin(t * 9);
        cow.g.position.set(Math.sin(t * 1.3) * 5, -66 + Math.sin(t * 1.9) * 6, 0);
        cow.g.rotation.set(Math.sin(t * 1.1) * 0.25, Math.sin(t * 0.7) * 0.8, 0.2 + Math.sin(t * 1.5) * 0.2);
        cow.swing(t, 0.6);
        if (f > 0.42 && f < 0.58) this.say('Muuuh!', 'Mooo!', this.s.lang, V3(g.position.x + 38, g.position.y - 26, g.position.z + 12));
      },
    };
  }

  pogo() {
    const s = FIG.sheep();
    const g = new L3D.Node();
    const j = new L3D.Node();
    g.add(j);
    s.g.position.set(-2, 4, 0);
    s.g.rotation.z = 0.5;
    j.add(s.g);
    rod(j, '#E0453A', [8, -2, 0], [8, 44, 0], 1.2);
    rod(j, '#2A3445', [8, 43, -8], [8, 43, 8], 1);
    rod(j, '#2A3445', [8, 6, -6], [8, 6, 6], 1);
    return {
      g,
      move: (f, t) => {
        const b = Math.abs(Math.sin(t * 4.2));
        j.position.y = 4 + b * 26;
        j.rotation.z = Math.sin(t * 4.2) * 0.1;
        s.swing(t, 0.3);
        if (b > 0.8 && f > 0.4 && f < 0.6) this.say('Mäh!', 'Baa!', this.s.lang, V3(g.position.x + 30, g.position.y + 76, g.position.z + 8), 28);
      },
    };
  }

  hen() {
    const h = FIG.hen();
    const b = FIG.board('#8E5BD0');
    const g = new L3D.Node();
    g.add(b.g);
    h.g.position.y = 6;
    g.add(h.g);
    return {
      g,
      move: (f, t) => {
        const jump = Math.max(0, Math.sin((f - 0.42) / 0.16 * Math.PI)) * (f > 0.42 && f < 0.58 ? 1 : 0);
        b.g.position.y = jump * 26;
        b.g.rotation.x = jump > 0 ? ((f - 0.42) / 0.16) * Math.PI * 2 : 0;
        h.g.position.y = 6 + jump * 36;
        h.g.rotation.z = -0.15 + Math.sin(t * 3) * 0.08;
        h.flap(t, jump > 0 ? 0.9 : 0.12);
      },
    };
  }

  turtle() {
    const q = FIG.turtle();
    const g = new L3D.Node();
    g.add(q.g);
    q.g.scale.setScalar(1.25);
    return {
      g,
      move: (f, t, dt) => {
        q.g.position.y = Math.abs(Math.sin(t * 13)) * 2;
        q.g.rotation.z = 0.08;
        q.swing(t, 1);
        if (Math.random() < dt * 14) this.s.world.puff(V3(g.position.x - 18, g.position.y + 4, g.position.z), V3(-20, 10, 0), 1.6, 0.9, 0.6, '#CDBB98');
      },
    };
  }

  pig() {
    const p = FIG.pig();
    const g = new L3D.Node();
    g.add(p.g);
    return { g, move: (f, t) => { g.position.y += this.o.sky - 18 + Math.sin(t * 1.7) * 9; p.g.rotation.z = Math.cos(t * 1.7) * 0.18; p.flap(t); } };
  }

  cowfly() {
    const c = FIG.cow();
    const g = new L3D.Node();
    const k = new L3D.Node();
    c.g.position.y = -30;
    k.add(c.g);
    g.add(k);
    return {
      g,
      dir: -1,
      move: (f, t) => {
        g.position.y += this.o.sky * 0.75 + Math.sin(f * 9) * 14;
        k.rotation.z = -f * 9;
        k.rotation.x = Math.sin(t * 2) * 0.5;
        c.swing(t, 0.8);
        if (f > 0.4 && f < 0.62) this.say('Muuuh!', 'Mooo!', this.s.lang, V3(g.position.x + 34, g.position.y + 26, g.position.z + 10));
      },
    };
  }

  henfly() {
    const h = FIG.hen();
    const um = PROPS.umbrella();
    const g = new L3D.Node();
    g.add(h.g);
    um.scale.setScalar(0.8);
    g.add(um);
    return {
      g,
      dir: -1,
      move: (f, t) => {
        g.position.y += this.o.sky * 0.5 + Math.sin(f * 12) * 12;
        g.rotation.y = 0;
        h.g.rotation.z = -0.25 + Math.sin(t * 5) * 0.2;
        um.position.set(6, 22, 6);
        um.rotation.set(0, 0, -0.5 + Math.sin(t * 5) * 0.2);
        h.flap(t, 1);
      },
    };
  }

  laundry() {
    const a = FIG.undies();
    const g = new L3D.Node();
    g.add(a.g);
    const socks = ['#FF7A1A', '#22A85A'].map((c, i) => {
      const n = new L3D.Node();
      rod(n, c, [0, 0, 0], [0, 12, 0], 2.6);
      bit(n, c, [5, 2.6, 2.6], [3, 0, 0]);
      n.position.set(30 + i * 24, -8 + i * 18, 8);
      g.add(n);
      return n;
    });
    return {
      g,
      dir: -1,
      move: (f, t) => {
        g.position.y += this.o.sky * 0.8 + Math.sin(f * 10) * 16;
        g.rotation.y = 0;
        a.g.rotation.set(Math.sin(t * 3) * 0.7, t * 2, t * 2.6);
        socks.forEach((n, i) => { n.rotation.set(t * 3 + i, 0, t * 4 + i * 2); });
      },
    };
  }

  ducks() {
    const g = new L3D.Node();
    const mum = FIG.duck('#F7F4EC', 1.45);
    g.add(mum.g);
    const um = PROPS.umbrella();
    um.scale.setScalar(0.62);
    um.position.set(10, 22, 9);
    um.rotation.z = -0.1;
    g.add(um);
    const kids = [0, 1, 2].map((i) => { const d = FIG.duck('#FFD23F', 0.72); d.g.position.x = -30 - i * 19; g.add(d.g); return d; });
    return {
      g,
      move: (f, t) => {
        const water = this.o.water;
        [mum, ...kids].forEach((d, i) => {
          d.b.rotation.x = Math.sin(t * 8 + i * 1.4) * (water ? 0.05 : 0.14);
          d.g.position.y = water ? -5 + Math.sin(t * 2 + i) * 1.4 : Math.abs(Math.sin(t * 8 + i * 1.4)) * 1.4;
          d.legs.forEach(({ l, i: j }) => { l.rotation.z = Math.sin(t * 8 + i * 1.4 + j * Math.PI) * 0.7; });
        });
        // The last one always stops to look, then hurries after the others.
        kids[2].g.position.x = -68 - 26 * hump(f, 0.35, 0.45, 0.5, 0.6);
        if (f > 0.44 && f < 0.56) this.say('Nak!', 'Quack!', this.s.lang, V3(g.position.x - 84, g.position.y + 34, g.position.z + 8), 24);
      },
    };
  }

  frogs() {
    const g = new L3D.Node();
    const list = [0, 1, 2].map((i) => { const q = FIG.frog(); q.g.scale.setScalar(1.7 - i * 0.3); q.g.position.x = -i * 26; g.add(q.g); return q; });
    return { g, move: (f, t) => { list.forEach((q, i) => { const a = Math.max(0, Math.sin(t * 5 - i * 0.7)); q.g.position.y = a * 24; q.g.rotation.z = Math.cos(t * 5 - i * 0.7) * 0.4 * (a > 0 ? 1 : 0); q.croak(a > 0 ? 0 : 1); }); } };
  }

  penguin() {
    const p = new Penguin3D();
    p.root.children[0].visible = false;
    p.body.position.set(0, 0, 0);
    return p;
  }

  slide() {
    const g = new L3D.Node();
    const list = [0, 1, 2].map((i) => {
      const p = this.penguin();
      const n = new L3D.Node();
      p.root.position.set(-18, 9, 0);
      p.root.rotation.z = -Math.PI / 2;
      n.add(p.root);
      n.position.set(-i * 62, 0, (i % 2) * 10);
      n.scale.setScalar(1 - i * 0.12);
      g.add(n);
      return { p, n };
    });
    return {
      g,
      move: (f, t, dt) => {
        list.forEach(({ p, n }, i) => {
          p.arms.forEach(({ a, sd }) => { a.rotation.x = -sd * (0.9 + Math.sin(t * 9 + i) * 0.4); });
          n.position.y = Math.max(0, Math.sin(t * 2.4 - i * 0.8)) * 12;
          n.rotation.z = Math.cos(t * 2.4 - i * 0.8) * 0.14;
          if (Math.random() < dt * 9) this.s.world.puff(V3(g.position.x - i * 62 - 22, g.position.y + 4, g.position.z), V3(-16, 12, 0), 1.4, 0.9, 0.7, '#FFFFFF');
        });
      },
    };
  }

  snowman() {
    const g = new L3D.Node();
    const s = snowman3D();
    s.scale.setScalar(0.82);
    s.position.y = 4;
    g.add(s);
    [1, -1].forEach((sd) => { rod(g, '#E0453A', [-34, 2, sd * 9], [34, 2, sd * 9], 1.7); rod(g, '#E0453A', [34, 2, sd * 9], [42, 8, sd * 9], 1.7); });
    return {
      g,
      move: (f, t, dt) => {
        s.rotation.z = Math.sin(t * 3) * 0.12;
        g.rotation.z = Math.sin(t * 2) * 0.06;
        if (Math.random() < dt * 14) this.s.world.puff(V3(g.position.x - 30, g.position.y + 4, g.position.z), V3(-20, 14, 0), 1.8, 0.9, 0.7, '#FFFFFF');
        if (f > 0.42 && f < 0.6) this.say('Juhuuu!', 'Woohoo!', this.s.lang, V3(g.position.x + 40, g.position.y + 92, g.position.z + 10));
      },
    };
  }

  coolcow() {
    const c = FIG.cow();
    const b = FIG.board('#22A8C8');
    const g = new L3D.Node();
    b.g.scale.set(1.35, 1.2, 1.5);
    g.add(b.g);
    c.g.position.y = 7;
    g.add(c.g);
    shades(c.h, 8.6, 4.6, 3.6, 2.6);
    return { g, move: (f, t) => { c.g.rotation.x = Math.sin(t * 2.2) * 0.1; c.h.rotation.z = Math.sin(t * 5) * 0.12; c.swing(t * 0.3, 0.12); } };
  }

  tourist() {
    const g = new L3D.Node();
    const p = this.penguin();
    g.add(p.root);
    shades(p.body, 8.2, 39.6, 3, 2.4);
    const bag = new L3D.Node();
    bit(bag, '#8A5A34', [9, 7, 4], [0, -10, 0]);
    rod(bag, '#5A3A22', [-3, -3, 0], [3, -3, 0], 0.8);
    g.add(bag);
    return {
      g,
      move: (f, t) => {
        p.body.rotation.x = Math.sin(t * 7) * 0.13;
        p.arms.forEach(({ a, sd }) => { a.rotation.x = -sd * 0.35; });
        bag.position.set(2, 17 + Math.sin(t * 7), 17);
        bag.rotation.z = Math.sin(t * 7) * 0.12;
        if (f > 0.44 && f < 0.56) this.say('Zu heiß!', 'Too hot!', this.s.lang, V3(g.position.x + 34, g.position.y + 60, g.position.z + 10), 36);
      },
    };
  }

  fin() {
    const g = new L3D.Node();
    const o = new L3D.Outline(8);
    o.moveTo(-14, 0);
    o.quadraticCurveTo(-4, 18, -12, 30);
    o.quadraticCurveTo(10, 24, 16, 0);
    const m = mesh(L3D.extrude(o, 1.6, 0.8, 2), mat('#6F8296', { rough: 0.4 }));
    m.position.set(0, -4, -0.8);
    g.add(m);
    // The shark swims with a snorkel and goggles.
    bit(g, '#6F8296', [26, 7, 12], [16, -4, 0], { rough: 0.4 });
    [1, -1].forEach((sd) => { bit(g, '#BFE6FF', [3, 3, 3], [32, 3, sd * 5], { rough: 0.1 }); bit(g, '#11161D', [1.4, 1.6, 1.4], [34, 3.6, sd * 5.4]); });
    rod(g, '#FF7A1A', [28, 0, 11], [22, 26, 11], 1.4);
    bit(g, '#FFC107', [2, 2, 2], [22, 27, 11]);
    return {
      g,
      move: (f, t, dt) => {
        g.position.y += Math.sin(t * 1.6) * 3 - 2;
        g.rotation.y = Math.sin(t * 1.2) * 0.25;
        if (this.s.foam && Math.random() < dt * 7) this.s.foam.emit(g.position.x - 14, g.position.z, -10, 0, rnd(4, 8), 1.4);
        if (Math.sin(t * 1.4) > 0.8 && Math.random() < dt * 40) this.s.drops.emit(V3(g.position.x + 22, g.position.y + 28, g.position.z + 11), V3(rnd(-10, 10), rnd(60, 100), rnd(-10, 10)), 0.7, 1.4, SEA_Y);
      },
    };
  }

  rubber() {
    const g = new L3D.Node();
    const d = FIG.duck('#FFD23F', 3.4);
    d.legs.forEach(({ l }) => { l.visible = false; });
    g.add(d.g);
    d.g.position.y = -20;
    const kid = this.penguin();
    kid.root.scale.setScalar(0.7);
    kid.root.position.set(-6, 32, 0);
    g.add(kid.root);
    return { g, move: (f, t) => { g.rotation.z = Math.sin(t * 1.5) * 0.08; kid.pose(t, hump(f, 0.3, 0.36, 0.64, 0.7)); } };
  }

  surfer() {
    const g = new L3D.Node();
    bit(g, '#FF5F52', [40, 1.8, 10], [0, 1, 0], { rough: 0.35 });
    bit(g, '#FFFFFF', [30, 1.9, 2.2], [0, 1.4, 0], { rough: 0.35 });
    const p = this.penguin();
    p.root.position.y = 2;
    g.add(p.root);
    return {
      g,
      move: (f, t, dt) => {
        g.position.y += 2 + Math.abs(Math.sin(t * 1.7)) * 9;
        g.rotation.z = Math.cos(t * 1.7) * 0.2;
        p.body.rotation.x = Math.sin(t * 3) * 0.2;
        p.arms.forEach(({ a, sd }) => { a.rotation.x = -sd * (1.4 + Math.sin(t * 5 + sd) * 0.3); });
        if (this.s.foam && Math.random() < dt * 12) this.s.foam.emit(g.position.x - 36, g.position.z, -20, rnd(-6, 6), rnd(5, 9), 1.3);
      },
    };
  }

  cowring() {
    const g = new L3D.Node();
    const c = FIG.cow();
    c.g.position.y = -20;
    g.add(c.g);
    shades(c.h, 8.6, 4.6, 3.6, 2.6);
    const r = mesh(geo('swimring', () => { const q = L3D.ring(23, 6.6, 12, 32); q.rotateX(Math.PI / 2); return q; }), mat('#FF9BB3', { rough: 0.35 }));
    r.position.y = 4;
    r.scale.z = 0.8;
    g.add(r);
    [0, 1, 2, 3].forEach((i) => { const a = i * 1.57 + 0.7; bit(g, '#FFFFFF', [5, 6.9, 5], [Math.cos(a) * 23, 4, Math.sin(a) * 18.4], { rough: 0.35 }); });
    return { g, move: (f, t) => { g.rotation.z = Math.sin(t * 1.3) * 0.08; g.rotation.y = 0.3 + Math.sin(t * 0.5) * 0.4; c.h.rotation.z = Math.sin(t * 2.5) * 0.1; } };
  }
}

/** Which comedy plays, and for how long; two kinds take turns. */
const ACT_LEN = { lean: 12.5, frog: 12, copy: 13.4, melt: 11, undies: 11.6, snorkel: 11.4, breath: 11, mosquito: 12, shower: 13.4, fish: 12.4, slap: 11, snowpile: 12, fan: 12.6, egg: 13, poppins: 12.5, eggbald: 13, snowball: 12 };
function gagStep(fig, now, dt) {
  if (!now || !fig.GAG[now]) { fig.gag = null; fig.gagT = 0; return; }
  const act = fig.ACT && fig.ACT[now];
  if (!fig.gag || fig.gag.replace('2', '') !== now) {
    fig.gag = act && (fig.gagFirst2 ?? Math.random() < 0.5) ? `${now}2` : now;
    fig.gagT = 0;
    return;
  }
  fig.gagT += dt;
  const len = fig.gag === now ? fig.GAG[now] : ACT_LEN[act];
  if (fig.gagT >= len) {
    fig.gagT -= len;
    fig.gag = act && fig.gag === now ? `${now}2` : now;
  }
}
/** The kind of weather a comedy belongs to. */
const gagKind = (g) => (g ? g.replace('2', '') : null);
/** True while an act has the person to itself. */
const acting = (fig) => {
  if (!fig.gag || !fig.gag.endsWith('2')) return false;
  const len = ACT_LEN[fig.ACT[gagKind(fig.gag)]];
  return fig.gagT > 0.7 && fig.gagT < len - 0.9;
};

/** Deep knee bend, d = 0..1. */
function squat3(d, lean = 34) {
  const P = standPose3();
  P.hip = [-9 * d, -STAND_HIP + 23 * d];
  P.shoulder = rotAround([P.hip[0], P.hip[1] - LEG.torso], P.hip, lean * d);
  P.head = rotAround([P.hip[0] + 1.4, P.hip[1] - LEG.torso - 10.5], P.hip, lean * d * 0.8);
  P.ankle = [3, -3];
  P.ankle2 = [-2, -3];
  P.footAng = 0;
  P.footAng2 = 0;
  P.knee = kneeOf(P.hip, P.ankle);
  P.knee2 = kneeOf(P.hip, P.ankle2);
  armTo(P, true, [P.shoulder[0] + 6, P.shoulder[1] + 22]);
  armTo(P, false, [P.shoulder[0] + 6, P.shoulder[1] + 22]);
  return P;
}

class Acts3D {
  constructor(stage) {
    this.s = stage;
    this.p = {};
    this.c = null;
    this.say = sayer(stage.world.scene);
  }

  /** A prop, made when it is needed for the first time. */
  prop(name, make, parent) {
    if (!this.p[name]) {
      const q = make();
      const n = q.g ? q : { g: q };
      (parent || this.s.world.scene).add(n.g);
      this.p[name] = n;
    }
    this.p[name].g.visible = true;
    return this.p[name];
  }

  /**
   * Plays the act of the running comedy, or the one named in o.act at the
   * time o.at. Returns the new pose; done() then finishes the person.
   */
  run(rig, P, X, dt, o = {}) {
    const { s } = this;
    if (!o.more) Object.values(this.p).forEach((q) => { q.g.visible = false; });
    const second = s.gag && s.gag.endsWith('2');
    const name = o.act || (second ? s.ACT[gagKind(s.gag)] : null);
    this.c = null;
    if (!name) {
      if (!o.noLook && !s.gag && s.extras) {
        const [a, w] = s.extras.glance(rig);
        if (w > 0) X.headYaw = lerp(X.headYaw || 0, a, w * 0.85);
      }
      return P;
    }
    const c = { rig, P, X, dt, t: s.t, sit: false, floor: 0, tilt: 0, y: 0, dx: 0, sx: 1, sy: 1, yaw: 0, mouth: null, eyes: undefined, soaked: 0, bare: false, nose: 0, dizzy: 0, lo: 0, hi: 0, up: 0, ...o };
    this.c = c;
    this[name](c, o.act ? o.at : s.gagT);
    return c.P;
  }

  /** Mixes another posture in: fn changes a copy and the hands' depth. */
  mix(c, k, fn) {
    if (k <= 0) return;
    const C = clonePose(c.P);
    const Z = { handZ: c.X.handZ ?? SHO_W + 0.6, hand2Z: c.X.hand2Z ?? -SHO_W - 0.6 };
    const N = { ...Z };
    const D = fn(C, N) || C;
    c.P = blendTo(c.P, D, k);
    c.X.handZ = lerp(Z.handZ, N.handZ, k);
    c.X.hand2Z = lerp(Z.hand2Z, N.hand2Z, k);
  }

  /** After the person was placed and drawn: turn, squash, face, stars. */
  done(rig) {
    const { c, s } = this;
    if (!c) { if (this.was) { rig.root.scale.setScalar(1); rig.root.rotation.z = 0; if (rig.redNose) rig.redNose.visible = false; this.was = false; } return; }
    this.was = true;
    rig.root.rotation.y += c.yaw;
    rig.root.rotation.z = c.tilt;
    rig.root.position.y += c.y;
    rig.root.position.x += c.dx;
    rig.root.scale.set(c.sx, c.sy, c.sx);
    if (c.mouth) Stage3D.prototype.face.call(s, rig, c.mouth, c.eyes);
    if (c.eyes !== undefined) rig.setEyes(c.eyes);
    if (rig.redNose) {
      rig.redNose.visible = c.nose > 0.02;
      if (c.nose > 0.02) rig.redNose.scale.setScalar(1.6 + 1.6 * c.nose);
    }
    if (c.after) c.after();
    if (c.dizzy > 0.1) {
      for (let i = 0; i < 3; i += 1) {
        const q = this.prop(`star${i}`, () => { const b = textSprite('★', '#FFD54A'); b.scale.setScalar(8); return b; }).g;
        const a = c.t * 5 + (i * Math.PI * 2) / 3;
        const h = rig.head.getWorldPosition(V3());
        q.position.set(h.x + Math.cos(a) * 13, h.y + 13 * c.sy, h.z + Math.sin(a) * 13);
      }
    }
  }

  /** World place of a point in the person's own side view. */
  at(c, p, z = 0) { return c.rig.body.localToWorld(V3(p[0], -p[1], z)); }

  dust(p, n, color = '#CDBB98', spread = 40) {
    for (let i = 0; i < n; i += 1) this.s.world.puff(p.clone().add(V3(rnd(-spread, spread) * 0.6, rnd(0, 4), rnd(-6, 6))), V3(rnd(-spread, spread), rnd(6, 26), rnd(-10, 10)), rnd(1.4, 2.6), 1.1, 0.7, color);
  }

  once(key, on, fn) {
    if (!this.did) this.did = {};
    if (on && !this.did[key]) { this.did[key] = true; fn(); }
    if (!on) this.did[key] = false;
  }

  /* ------------------------------ storm ------------------------------ */

  /** Leans on the wind like on a wall. Then the wind stops. */
  lean(c, gt) {
    const inW = ramp(gt, 1.1, 2.8);
    const fall = clamp((gt - 8) / 0.5, 0, 1) ** 2;
    const up = ramp(gt, 10, 10.7);
    const slant = 0.74 + 0.05 * wobble(c.t * 1.4, 2) * (gt < 7.4 ? 1 : 0);
    c.tilt = -lerp(slant * inW, 1.52, fall) * (1 - up);
    c.y = 7 * fall * (1 - up);
    c.hi = 60 * inW * (1 - ramp(gt, 11, 12));
    const plank = inW * (1 - ramp(gt, 10, 10.6));
    this.mix(c, plank, (C, Z) => {
      const D = standPose3();
      const wave = gt > 7.6 && gt < 8.3 ? Math.sin(c.t * 24) * 12 : 0;
      const lying = ramp(gt, 8.1, 8.45);
      D.headTilt = lerp(-24, -8, lying);
      armTo(D, true, lerpPt([D.shoulder[0] - 14, D.shoulder[1] + 18 + wave], [D.head[0] + 6, D.head[1] - 12], lying));
      armTo(D, false, lerpPt([D.shoulder[0] - 12, D.shoulder[1] + 20 - wave], [D.head[0] + 6, D.head[1] - 12], lying));
      Z.handZ = 15;
      Z.hand2Z = -15;
      return D;
    });
    this.mix(c, hump(gt, 10, 10.4, 10.8, 11.6), (C, Z) => { const D = squat3(1, 60); armTo(D, true, [D.shoulder[0] + 8, -4]); armTo(D, false, [D.shoulder[0] + 6, -4]); Z.handZ = 9; Z.hand2Z = -9; return D; });
    this.once('lean', gt > 8.45, () => this.dust(this.at(c, [0, 0]).add(V3(46, 2, 0)), 9));
    c.mouth = gt < 7.5 ? 'smile' : gt < 10 ? 'open' : 'frown';
    c.eyes = gt > 8.5 && gt < 9.6 ? 0.1 : undefined;
    c.dizzy = hump(gt, 8.5, 8.7, 11, 11.5);
  }

  /** Someone's underpants, right in the face. */
  undies(c, gt) {
    const H = () => c.rig.head.position;
    const on = gt > 2.4 && gt < 6.3;
    const grope = hump(gt, 2.7, 3.1, 5.5, 5.9);
    const pull = hump(gt, 5.6, 6.1, 8.3, 8.8);
    this.mix(c, grope, (C, Z) => {
      bend(C, 5 * Math.sin(c.t * 3));
      armTo(C, true, [C.shoulder[0] + 21 + Math.sin(c.t * 5) * 3, C.shoulder[1] - 1 + Math.sin(c.t * 4) * 7]);
      armTo(C, false, [C.shoulder[0] + 20 - Math.sin(c.t * 5) * 3, C.shoulder[1] - Math.sin(c.t * 4) * 7]);
      Z.handZ = 9 + Math.sin(c.t * 3) * 6;
      Z.hand2Z = -9 + Math.sin(c.t * 3) * 6;
    });
    const off = ramp(gt, 6.2, 6.8);
    const show = ramp(gt, 6.8, 7.3);
    this.mix(c, pull, (C, Z) => {
      const a = [C.head[0] + 5, C.head[1] + 3];
      const b = [C.head[0] + 9, C.head[1] - 13];
      const d = [C.shoulder[0] + 21, C.shoulder[1] - 2];
      const h = lerpPt(lerpPt(a, b, off), d, show);
      armTo(C, true, h);
      armTo(C, false, h);
      C.headTilt = 6 * show;
      Z.handZ = 11;
      Z.hand2Z = -11;
    });
    this.mix(c, hump(gt, 9.4, 9.9, 10.2, 10.8), (C, Z) => { armTo(C, true, [C.head[0] + 5, C.head[1] - 9]); Z.handZ = 6; });
    c.bare = gt > 2.3 && gt < 10;
    c.mouth = gt < 2.2 ? 'frown' : gt < 9 ? 'open' : 'frown';
    c.after = () => {
      if (on) {
        const u = this.prop('undiesOn', FIG.undies, c.rig.head).g;
        u.position.set(0, 0.5, 0);
        u.rotation.set(0, 0, 0.12 + Math.sin(c.t * 7) * 0.05);
        return;
      }
      if (gt < 1.5 || gt > 10.4) return;
      const u = this.prop('undiesFly', FIG.undies).g;
      const hd = c.rig.body.localToWorld(H().clone());
      if (gt < 2.4) {
        const f = (gt - 1.5) / 0.9;
        u.position.set(hd.x + 170 * (1 - f), hd.y + 26 * (1 - f) + Math.sin(f * 7) * 9 * (1 - f), hd.z);
        u.rotation.set(f * 5, f * 4, (1 - f) * 9);
      } else {
        const a = c.rig.arm.n.hand.getWorldPosition(V3()).add(c.rig.arm.f.hand.getWorldPosition(V3())).multiplyScalar(0.5);
        const f = Math.max(0, gt - 8.4);
        if (!f) this.letGo = a.clone();
        const q = f ? this.letGo : a;
        u.position.set(q.x - f * 60 - f * f * 60, q.y + f * 40 + 2, q.z - f * 14);
        u.rotation.set(f * 3, 0, f * 7);
      }
    };
  }

  /** Flying fish, one after the other. */
  slap(c, gt) {
    const hit = (a) => (gt > a ? Math.exp(-(gt - a) * 3) : 0);
    const h1 = hit(2.5);
    const h3 = hit(7.4);
    const duck = hump(gt, 4.4, 4.75, 5.4, 5.9);
    this.mix(c, Math.max(h1, h3), (C, Z) => {
      bend(C, -14);
      C.headTilt = -26;
      armTo(C, true, [C.shoulder[0] + 15, C.shoulder[1] - 8]);
      armTo(C, false, [C.shoulder[0] + 13, C.shoulder[1] - 10]);
      Z.handZ = 15;
      Z.hand2Z = -15;
    });
    this.mix(c, duck, (C, Z) => {
      bend(C, 34);
      C.headTilt = 20;
      armTo(C, true, [C.head[0] + 4, C.head[1] - 7]);
      armTo(C, false, [C.head[0], C.head[1] - 7]);
      Z.handZ = 6;
      Z.hand2Z = -6;
    });
    this.mix(c, hump(gt, 5.9, 6.3, 7, 7.3), (C, Z) => { armTo(C, true, [C.shoulder[0] + 16, C.shoulder[1] - 3]); Z.handZ = 8; });
    c.mouth = gt < 2.4 ? 'frown' : gt < 4.4 ? 'open' : gt > 5.8 && gt < 7.4 ? 'laugh' : gt > 7.4 ? 'open' : 'frown';
    c.eyes = h1 > 0.3 || h3 > 0.3 ? 0.1 : undefined;
    c.soaked = gt > 2.5 ? 1 : 0.4;
    c.dizzy = hump(gt, 7.5, 7.7, 9.6, 10.2);
    c.after = () => {
      const hd = c.rig.head.getWorldPosition(V3());
      [[2.5, '#5FA8D8', 1], [5.05, '#FF8A3D', 0], [7.4, '#C85BB0', 1]].forEach(([at, col, hits], i) => {
        const d = gt - at;
        if (d < -0.8 || d > 1.3) return;
        const q = this.prop(`flyfish${i}`, () => FIG.fish(col));
        q.g.scale.setScalar(i === 2 ? 1.6 : 1.1);
        q.wag(c.t);
        if (d < 0 || !hits) {
          if (!hits && !this.over) this.over = hd.clone();
          const b = hits ? hd : this.over;
          q.g.position.set(b.x + 12 - d * 210, b.y + (hits ? 0 : 6) - 40 * d * d + 6 * Math.abs(d), b.z);
          q.g.rotation.set(0, Math.PI, d * 0.6);
        } else {
          q.g.position.set(hd.x + 12 + d * 26, hd.y + 30 * d - 190 * d * d, hd.z + 16 * d);
          q.g.rotation.set(0, Math.PI, d * 8);
          this.once(`slap${i}`, true, () => { for (let j = 0; j < 14; j += 1) this.s.drops.emit(hd.clone().add(V3(9, 0, 0)), V3(rnd(-30, 80), rnd(0, 100), rnd(-60, 60)), 0.7, 1.4, hd.y - 60); });
        }
      });
      if (gt < 4) this.over = null;
      if (gt < 1) { this.once('slap0', false); this.once('slap2', false); }
    };
  }

  /* ------------------------------ rain ------------------------------ */

  /** A frog moves in on his head. */
  frog(c, gt) {
    c.mouth = gt < 3.4 ? 'frown' : gt < 6.4 ? 'open' : gt < 9.2 ? 'frown' : 'smile';
    const sneak = ramp(gt, 4.8, 6.2) * (1 - ramp(gt, 7.2, 7.7));
    const smack = hump(gt, 6.3, 6.45, 6.9, 7.2);
    const sits = hump(gt, 3.4, 3.8, 9.2, 9.5);
    c.P.headTilt = lerp(c.P.headTilt || 0, -12, sits);
    this.mix(c, sneak, (C, Z) => {
      C.headTilt = lerp(-12, 10, smack);
      armTo(C, true, lerpPt([C.head[0] + 14, C.head[1] - 12], [C.head[0] + 2, C.head[1] - 9.6], smack));
      Z.handZ = lerp(10, 2, smack);
    });
    if (gt > 9.3) c.X.headYaw = -130 * hump(gt, 9.4, 9.9, 10.9, 11.5);
    c.dizzy = hump(gt, 6.45, 6.6, 7.6, 8);
    c.soaked = 0.6;
    c.lo = 20 * ramp(gt, 9, 9.8);
    c.after = () => {
      if (gt > 11.2) return;
      const q = this.prop('frog', FIG.frog, c.rig.body);
      q.g.scale.setScalar(1.25);
      const h = c.rig.head.position;
      const top = [h.x - 1, h.y + 8.2];
      let x;
      let y;
      let face = 0;
      let croak = 0;
      const hopTo = (a, b, u, n, hi) => { const w = clamp(u, 0, 0.9999) * n; const i = Math.floor(w); const f = w - i; return [lerp(a, b, (i + ease(f)) / n), Math.abs(Math.sin(f * Math.PI)) * hi]; };
      if (gt < 3) { [x, y] = hopTo(110, 28, gt / 3, 4, 12); face = Math.PI; } else if (gt < 3.5) {
        const f = (gt - 3) / 0.5;
        x = lerp(28, top[0], f);
        y = lerp(0, top[1], f) + Math.sin(f * Math.PI) * 18;
        face = Math.PI * (1 - f);
      } else if (gt < 9.2) {
        const f = clamp((gt - 6.32) / 0.75, 0, 1);
        [x, y] = top;
        y += Math.sin(f * Math.PI) * 26;
        croak = Math.max(hump(gt, 4, 4.2, 4.9, 5.1), hump(gt, 7.6, 7.8, 8.6, 8.9)) * (0.6 + 0.4 * Math.sin(c.t * 14));
        if (croak > 0.1) this.say('Quak!', 'Ribbit!', this.s.lang, c.rig.head.localToWorld(V3(20, 24, 4)), 28);
      } else if (gt < 9.8) {
        const f = (gt - 9.2) / 0.6;
        x = lerp(top[0], -36, f);
        y = lerp(top[1], 0, f * f) + Math.sin(f * Math.PI) * 12;
        face = Math.PI;
      } else { [x, y] = hopTo(-36, -120, (gt - 9.8) / 1.4, 3, 12); face = Math.PI; }
      q.croak(croak);
      q.g.position.set(x, y, 0);
      q.g.rotation.y = face;
    };
  }

  /** Enough water for a swim: goggles, snorkel, breast stroke. */
  snorkel(c, gt) {
    const wear = gt > 2.2 && gt < 10;
    this.mix(c, Math.max(hump(gt, 1.3, 2, 2.4, 2.9), hump(gt, 9.4, 9.9, 10.1, 10.7)), (C, Z) => {
      armTo(C, true, [C.head[0] + 9, C.head[1] - 1]);
      armTo(C, false, [C.head[0] + 9, C.head[1] - 1]);
      Z.handZ = 7;
      Z.hand2Z = -7;
    });
    const u = ((gt - 2.8) / 1.45) % 1;
    this.mix(c, hump(gt, 2.7, 3.2, 9, 9.5), (C, Z) => {
      if (!c.astride) bend(C, 9);
      const h = keyed([[0, [7, 4]], [0.32, [25, -2]], [0.72, [6, 1]], [1, [7, 4]]], u, lerpPt);
      const z = keyed([[0, 2], [0.32, 3], [0.62, 26], [0.8, 20], [1, 2]], u, lerp);
      armTo(C, true, [C.shoulder[0] + h[0], C.shoulder[1] + h[1]]);
      armTo(C, false, [C.shoulder[0] + h[0], C.shoulder[1] + h[1]]);
      Z.handZ = z;
      Z.hand2Z = -z;
      C.headTilt = -8 + Math.sin(u * Math.PI * 2) * 6;
    });
    c.mouth = gt < 2.2 ? 'frown' : wear ? 'smile' : 'frown';
    c.soaked = 1;
    c.after = () => {
      if (wear) {
        this.prop('mask', () => {
          const g = new L3D.Node();
          bit(g, '#FFC107', [2.4, 4.4, 7], [6.6, 1.6, 0], { rough: 0.4 });
          bit(g, '#BFE9FF', [1.6, 3.4, 5.8], [8.4, 1.7, 0], { rough: 0.05, metal: 0.2 });
          const strap = mesh(geo('m-strap', () => L3D.tube(9.2, 9.2, 1.8, 26, true)), mat('#1B2230', { side: L3D.DOUBLE }));
          strap.position.set(-0.4, 1.8, 0);
          g.add(strap);
          rod(g, '#FF5F52', [7, -4.4, 5], [2, -2, 10], 1);
          rod(g, '#FF5F52', [2, -2, 10], [-3, 19, 10.4], 1.2);
          bit(g, '#FFFFFF', [1.7, 2, 1.7], [-3.2, 20, 10.4]);
          return g;
        }, c.rig.head);
        if (gt > 3 && Math.random() < c.dt * 7) this.s.world.puff(c.rig.head.localToWorld(V3(-3, 22, 10.4)), V3(rnd(-5, 5), 24, 0), 0.7, 1.1, 0.8, '#D9F0FF');
      }
      if (gt > 4.4 && gt < 7.8) {
        const f = (gt - 4.4) / 3.4;
        const q = this.prop('swimfish', () => FIG.fish('#FF8A3D'));
        const hd = c.rig.head.getWorldPosition(V3());
        q.wag(c.t);
        q.g.scale.setScalar(1.3);
        q.g.position.set(hd.x + lerp(150, -170, f), hd.y + 4 + Math.sin(f * 11) * 6, hd.z - 24);
        q.g.rotation.set(0, Math.PI, 0);
        if (f > 0.36 && f < 0.62) this.say('Blubb', 'Blub', this.s.lang, V3(q.g.position.x + 2, q.g.position.y + 20, hd.z - 10), 24);
      }
    };
    if (gt > 4.6 && gt < 7.4) c.X.headYaw = lerp(20, 130, ramp(gt, 5.2, 6.8)) * hump(gt, 4.6, 5, 6.9, 7.4);
  }

  /** Free shower: cap, foam, back brush and a song. */
  shower(c, gt) {
    const cap = gt > 1.9 && gt < 12.2;
    const foam = ramp(gt, 2.4, 6) * (1 - ramp(gt, 10, 11.4));
    this.mix(c, Math.max(hump(gt, 1.2, 1.8, 2.1, 2.6), hump(gt, 11.6, 12, 12.3, 12.9)), (C, Z) => {
      armTo(C, true, [C.head[0] + 2, C.head[1] - 9]);
      armTo(C, false, [C.head[0], C.head[1] - 9]);
      Z.handZ = 7;
      Z.hand2Z = -7;
    });
    this.mix(c, hump(gt, 2.5, 3, 5.8, 6.3), (C, Z) => {
      // One arm up, the sponge goes round.
      armTo(C, false, [C.head[0] - 1, C.head[1] - 14]);
      Z.hand2Z = -15;
      armTo(C, true, [C.shoulder[0] + 9 + Math.cos(c.t * 7) * 2, C.shoulder[1] + 11 + Math.sin(c.t * 7) * 5]);
      Z.handZ = -2 + Math.cos(c.t * 7) * 3;
      C.headTilt = -6 + Math.sin(c.t * 4) * 5;
    });
    const back = hump(gt, 6.2, 6.8, 9.4, 9.9);
    const saw = Math.sin(c.t * 8);
    this.mix(c, back, (C, Z) => {
      bend(C, 7 + saw * 2);
      armTo(C, true, [C.shoulder[0] + 3, C.shoulder[1] - 13 + saw * 3]);
      Z.handZ = 13;
      armTo(C, false, [C.hip[0] + 5, C.hip[1] - 4]);
      Z.hand2Z = -13;
      C.headTilt = -10 + Math.sin(c.t * 4) * 6;
    });
    this.mix(c, hump(gt, 9.8, 10.3, 11.3, 11.8), (C, Z) => {
      C.headTilt = -26;
      armTo(C, true, [C.shoulder[0] + 9, C.shoulder[1] - 10]);
      armTo(C, false, [C.shoulder[0] + 9, C.shoulder[1] - 10]);
      Z.handZ = 24;
      Z.hand2Z = -24;
    });
    c.bare = cap;
    c.soaked = 1;
    c.mouth = gt < 1.9 ? 'frown' : Math.sin(c.t * 5) + Math.sin(c.t * 8.3) > 0 ? 'laugh' : 'smile';
    c.after = () => {
      if (cap) {
        this.prop('cap', () => {
          const g = new L3D.Node();
          bit(g, '#FF9BC4', [10.4, 7.6, 10.2], [-1, 6, 0], { rough: 0.4 });
          const rim = mesh(geo('cap-rim', () => { const r = L3D.ring(9, 1.3, 7, 26); r.rotateX(Math.PI / 2); return r; }), mat('#FFFFFF', { rough: 0.6 }));
          rim.position.set(-0.4, 3.6, 0);
          g.add(rim);
          for (let i = 0; i < 9; i += 1) { const a = i * 2.4; const e = 0.35 + (i % 3) * 0.35; bit(g, '#FFFFFF', [1.5, 1.5, 1.5], [-1 + Math.cos(a) * Math.cos(e) * 9.8, 6 + Math.sin(e) * 7.1, Math.sin(a) * Math.cos(e) * 9.6], { shadow: false }); }
          return g;
        }, c.rig.head);
      }
      if (foam > 0.02) {
        const f = this.prop('foam', () => {
          const g = new L3D.Node();
          [[7, 18, 4], [8, 13, -3], [7, 9, 5], [2, 24, 9], [2, 24, -9], [-6, 18, 4], [-6, 12, -4], [6, 21, -5], [-2, 23, 5]].forEach(([x, y, z], i) => {
            bit(g, '#FFFFFF', [3.4, 3, 3.4], [x, y, z], { rough: 0.3 });
            bit(g, '#EAF6FF', [2.2, 2, 2.2], [x + 1.6, y + 2, z + (i % 2 ? 2 : -2)], { rough: 0.3 });
          });
          return g;
        }, c.rig.torso).g;
        f.scale.set(0.75 + 0.3 * foam, 1, 0.75 + 0.3 * foam);
        f.children.forEach((m, i) => { const r = (i % 2 ? 2.2 : 3.4) * foam * (1 + 0.1 * Math.sin(c.t * 5 + i)); m.scale.set(r, r * 0.9, r); });
        if (Math.random() < c.dt * 5 * foam) this.s.world.puff(this.at(c, [c.P.shoulder[0] + rnd(-6, 8), c.P.shoulder[1] + rnd(-4, 12)], 6), V3(rnd(-10, 10), rnd(12, 26), rnd(0, 8)), 0.6, 1.6, 0.8, '#FFFFFF');
      }
      if (back > 0.2) {
        const b = this.prop('brush', () => {
          const g = new L3D.Node();
          rod(g, '#D9A45A', [0, 3, 0], [0, -30, 0], 0.9);
          bit(g, '#D9A45A', [1.6, 5, 2.6], [0, -31, 0]);
          bit(g, '#FFFFFF', [2, 4.4, 2.2], [2, -31, 0], { rough: 1 });
          return g;
        }, c.rig.body).g;
        const h = c.rig.arm.n.hand.position;
        b.position.set(h.x - 1, h.y, h.z);
        // From the hand over the shoulder down to the middle of his back.
        b.rotation.set(0.32, 0, -0.42);
      }
      if (gt > 2.6 && gt < 11) {
        for (let i = 0; i < 2; i += 1) {
          const u = ((c.t * 0.45 + i * 0.5) % 1);
          const n = this.prop(`note${i}`, () => { const b = textSprite(i ? '♫' : '♪', '#FFE08A'); b.scale.setScalar(12); return b; }).g;
          n.position.copy(c.rig.head.localToWorld(V3(14 + u * 16, 4 + u * 24, 8)));
          n.position.x += Math.sin(u * 9) * 4;
        }
      }
    };
  }

  /** It rains fish. */
  fish(c, gt) {
    const H = c.P.head;
    const S = c.P.shoulder;
    const jug = hump(gt, 2.2, 2.6, 6.2, 6.6);
    const hug = hump(gt, 6.3, 6.7, 8.2, 8.5);
    const u = ((gt - 2.6) / 0.62);
    const side = Math.floor(u) % 2 ? -1 : 1;
    const f = u - Math.floor(u);
    this.mix(c, jug, (C, Z) => {
      const y = (sd) => S[1] + 8 - (side === sd ? 0 : 4) + (side === -sd && f > 0.75 ? 3 : 0);
      armTo(C, true, [S[0] + 18, y(1)]);
      armTo(C, false, [S[0] + 18, y(-1)]);
      Z.handZ = 9;
      Z.hand2Z = -9;
      C.headTilt = 8;
    });
    this.mix(c, hug, (C, Z) => {
      armTo(C, true, [S[0] + 14, S[1] + 8]);
      armTo(C, false, [S[0] + 14, S[1] + 5]);
      Z.handZ = 5;
      Z.hand2Z = -4;
      C.headTilt = -4;
    });
    const slap = hump(gt, 8.15, 8.25, 8.7, 9.2);
    this.mix(c, slap, (C) => { bend(C, -9); C.headTilt = -20; });
    const boot = 10;
    c.P.headTilt = lerp(c.P.headTilt || 0, 16, Math.max(hump(gt, 1.95, 2.02, 2.1, 2.4), hump(gt, boot, boot + 0.08, boot + 0.3, boot + 1)));
    c.soaked = 1;
    c.dizzy = hump(gt, boot, boot + 0.15, 11.5, 12);
    c.mouth = gt < 1.9 ? 'frown' : hug > 0.4 ? 'laugh' : gt < 9.2 ? 'open' : gt < boot ? 'frown' : 'open';
    c.after = () => {
      const w = (p, z = 0) => this.at(c, p, z);
      const top = [H[0], H[1] - 11];
      if (gt > 1.2 && gt < 9.7) {
        const q = this.prop('rainfish', () => FIG.fish('#4FB0C8'));
        q.g.scale.setScalar(1.45);
        q.wag(c.t);
        q.g.rotation.set(0, 0, 0);
        let p;
        if (gt < 2) { const k = (gt - 1.2) / 0.8; p = w([top[0], top[1] - 170 * (1 - k * k)]); q.g.rotation.z = -1.4; } else if (gt < 2.6) {
          const k = (gt - 2) / 0.6;
          p = w([lerp(top[0], S[0] + 18, k), lerp(top[1], S[1] + 2, k) - Math.sin(k * Math.PI) * 14], 9 * k);
          q.g.rotation.z = -1.4 + k * 5;
        } else if (gt < 6.5) {
          p = w([S[0] + 18, S[1] + 2 - Math.sin(f * Math.PI) * 19], lerp(9, -9, f) * side);
          q.g.rotation.set(0, f * 3 * side, Math.sin(c.t * 9) * 0.6);
        } else if (gt < 8.25) {
          p = w([S[0] + 17, S[1] + 3], 0);
          q.g.rotation.set(0, Math.PI / 2 + Math.sin(c.t * 16) * 0.12, 0.2);
        } else {
          const k = (gt - 8.25) / 1.45;
          p = w([S[0] + 17 + 95 * k, S[1] + 2 - 74 * k + 190 * k * k], 10 * k);
          q.g.rotation.z = 0.9 - k * 2.6;
        }
        q.g.position.copy(p);
      }
      if (gt > 9.3 && gt < 11.4) {
        const b = this.prop('rainboot', FIG.boot).g;
        const k = (gt - 9.3) / 0.7;
        const d = gt - boot;
        b.position.copy(k < 1 ? w([top[0] - 3, top[1] - 180 * (1 - k * k)]) : w([top[0] - 3 - 44 * d, top[1] - 40 * d + 150 * d * d], 14 * d));
        b.rotation.z = k < 1 ? 0.3 : 0.3 + d * 6;
      }
    };
  }

  /* ------------------------------ cold ------------------------------ */

  /** A penguin joins the exercises to keep warm. */
  copy(c, gt) {
    const beat = (x, a, b, per) => (x > a && x < b ? 0.5 - 0.5 * Math.cos(((x - a) / per) * Math.PI * 2) : 0);
    const J = (x) => beat(x, 2.6, 5.4, 0.7);
    const Q = (x) => beat(x, 7.4, 10.1, 0.9);
    const j = J(gt);
    const q = Q(gt);
    this.mix(c, hump(gt, 2.3, 2.6, 5.3, 5.7), (C, Z) => {
      const D = standPose3();
      const a = [D.shoulder[0] + 2, D.shoulder[1] + 24];
      const b = [D.head[0] + 1, D.head[1] - 14];
      const h = [lerp(a[0], b[0], j), lerp(a[1], b[1], j)];
      armTo(D, true, h);
      armTo(D, false, h);
      const out = 11 + Math.sin(j * Math.PI) * 14;
      Z.handZ = out;
      Z.hand2Z = -out;
      return D;
    });
    if (gt > 2.6 && gt < 5.4) c.y = Math.sin(((gt - 2.6) / 0.7) * Math.PI * 2 - 1.2) * 4 + 4;
    this.mix(c, hump(gt, 7.1, 7.4, 10, 10.3), (C, Z) => {
      const D = squat3(q, 26);
      armTo(D, true, [D.shoulder[0] + 6 + 18 * q, D.shoulder[1] + 22 - 18 * q]);
      armTo(D, false, [D.shoulder[0] + 6 + 18 * q, D.shoulder[1] + 22 - 18 * q]);
      Z.handZ = 8;
      Z.hand2Z = -8;
      return D;
    });
    const look = hump(gt, 5.6, 6, 6.8, 7.2);
    c.X.headYaw = -118 * look;
    const turn = hump(gt, 10.3, 10.9, 12.2, 12.9);
    c.yaw = -Math.PI * turn;
    this.mix(c, turn, (C, Z) => { armTo(C, true, [C.shoulder[0] + 11, C.shoulder[1] - 15 + Math.sin(c.t * 11) * 3]); Z.handZ = 13; });
    c.mouth = look > 0.3 ? 'open' : turn > 0.3 ? 'laugh' : 'frown';
    c.lo = 46 * hump(gt, 0.6, 1.8, 11.8, 13);
    c.after = () => {
      if (gt > 13) return;
      const p = this.prop('mate', () => { const n = new Penguin3D(); n.root.children[0].visible = false; return { g: n.root, n }; }).n;
      const base = c.rig.root.position;
      const x = gt < 2.2 ? lerp(-130, -48, gt / 2.2) : gt > 11.7 ? lerp(-48, -140, (gt - 11.7) / 1.3) : -48;
      const walk = gt < 2.2 || gt > 11.7;
      const d = gt - 0.28;
      const pj = J(d);
      const pq = Q(d);
      p.root.position.set(base.x + x, this.s.world.heightAt(base.x + x, base.z) + (d > 2.6 && d < 5.4 ? Math.sin(((d - 2.6) / 0.7) * Math.PI * 2 - 1.2) * 4 + 4 : 0), base.z);
      p.root.rotation.y = gt > 11.7 ? Math.PI : -0.5 - 1.6 * hump(gt, 5.7, 6, 6.9, 7.2);
      p.body.scale.set(1 + 0.14 * pq, 1 - 0.34 * pq, 1 + 0.14 * pq);
      p.body.rotation.x = walk ? Math.sin(c.t * 9) * 0.16 : 0;
      const wave = hump(gt, 10.7, 11, 11.5, 11.8);
      p.arms.forEach(({ a, sd }) => { a.rotation.x = -sd * (0.25 + 2.3 * pj + (sd > 0 ? wave * (2.1 + Math.sin(c.t * 10) * 0.35) : 0)); a.rotation.z = 1.2 * pq; });
    };
  }

  /** So cold that his breath drops to the ground. */
  breath(c, gt) {
    const M = [c.P.head[0] + 14, c.P.head[1] + 3];
    const S = c.P.shoulder;
    const lap = c.sit ? [c.P.knee[0] - 6, c.P.knee[1] - 5] : [15, c.floor - 4];
    const ouch = hump(gt, 2.85, 3.1, 4.5, 5);
    if (c.sit || c.astride) {
      this.mix(c, ouch, (C, Z) => { C.headTilt = 24; if (c.sit) { armTo(C, true, [lap[0] - 1, lap[1] - 3]); Z.handZ = 5; } });
    } else {
      this.mix(c, ouch, (C, Z) => {
        const D = standPose3(8);
        D.ankle = [13, -31];
        D.knee = kneeOf(D.hip, D.ankle, true);
        D.footAng = -10;
        armTo(D, true, [12, -34]);
        armTo(D, false, [13, -33]);
        Z.handZ = 6;
        Z.hand2Z = 2;
        return D;
      });
      c.y = Math.abs(Math.sin(c.t * 8)) * 6 * ouch;
    }
    const hold = hump(gt, 4.9, 5.4, 8, 8.35);
    const see = ramp(gt, 6.3, 6.9);
    const back = ramp(gt, 7.7, 8.05);
    const hp = lerpPt(lerpPt([M[0] + 1, M[1] + 7], [S[0] + 21, S[1] - 2], see), [S[0] + 2, S[1] - 21], back);
    this.mix(c, hold, (C, Z) => { armTo(C, true, hp); Z.handZ = lerp(3, 13, back); C.headTilt = lerp(-3, 5, see); });
    c.mouth = (gt > 1.5 && gt < 2.4) || (gt > 5.2 && gt < 6.2) || ouch > 0.3 ? 'open' : gt > 6.4 && gt < 9.5 ? 'laugh' : 'frown';
    c.after = () => {
      const cube = this.prop('cube', () => {
        const g = new L3D.Node();
        g.add(mesh(geo('icecube', () => L3D.box(8, 8, 8)), mat('#BFE6FF', { rough: 0.08, opacity: 0.8 })));
        bit(g, '#FFFFFF', [1, 1, 1], [2, 2, 4], { shadow: false });
        bit(g, '#FFFFFF', [0.7, 0.7, 0.7], [-1.6, -1, 4], { shadow: false });
        return g;
      }).g;
      const put = (p, k, z = 0) => { cube.position.copy(this.at(c, p, z)); cube.scale.setScalar(Math.max(0.01, k)); };
      if (gt > 1.5 && gt < 2.9) {
        const g = ramp(gt, 1.5, 2.3);
        const f = clamp((gt - 2.35) / 0.45, 0, 1);
        put(lerpPt(M, lap, f * f), g, c.sit ? 5 : HIP_W);
        cube.rotation.set(0.4, 0.5, f * 2);
        if (gt < 2.3 && Math.random() < c.dt * 14) this.s.world.puff(this.at(c, [M[0] - 3, M[1]]), V3(14, 0, 0), 0.8, 0.7, 0.7);
        return;
      }
      this.once('shard', gt >= 2.9 && gt < 5, () => { const p = this.at(c, lap, 5); for (let i = 0; i < 12; i += 1) this.s.drops.emit(p, V3(rnd(-60, 60), rnd(40, 110), rnd(-40, 60)), 0.8, 1.7, p.y - 3); });
      if (gt > 5.1 && gt < 8.05) {
        const h = c.rig.arm.n.hand.position;
        const g = ramp(gt, 5.1, 6) * 1.35;
        cube.position.copy(c.rig.body.localToWorld(gt < 6.2 ? V3(M[0] + 1, -M[1], h.z) : V3(h.x, h.y + 7, h.z)));
        cube.scale.setScalar(Math.max(0.01, g));
        cube.rotation.set(0.3, 0.5, 0.2);
        if (gt < 6 && Math.random() < c.dt * 14) this.s.world.puff(this.at(c, [M[0] - 3, M[1]]), V3(14, 0, 0), 0.8, 0.7, 0.7);
        this.cubeAt = cube.position.clone();
        return;
      }
      if (gt >= 8.05 && gt < 9.4 && this.cubeAt) {
        const d = gt - 8.05;
        cube.position.copy(this.cubeAt).add(V3(-90 * d, 70 * d - 170 * d * d, 0));
        cube.scale.setScalar(1.35);
        cube.rotation.z = d * 9;
        return;
      }
      cube.visible = false;
    };
  }

  /** Snowed in until only the eyes look out. */
  snowpile(c, gt) {
    const g = ramp(gt, 1, 6.2) * (gt < 7.75 ? 1 : 0);
    const sneeze = 7.7;
    const inh = hump(gt, 6.9, 7.5, 7.6, 7.72);
    const out = hump(gt, 7.7, 7.8, 8.1, 8.8);
    this.mix(c, ramp(gt, 0.8, 1.6) * (1 - ramp(gt, 7.7, 8.4)), (C, Z) => {
      const sh = tremor(c.t) * 0.5;
      C.shoulder = [C.shoulder[0] + sh, C.shoulder[1] - 0.6];
      armTo(C, true, [C.shoulder[0] + 7, C.shoulder[1] + 12]);
      armTo(C, false, [C.shoulder[0] + 8, C.shoulder[1] + 10]);
      Z.handZ = -3;
      Z.hand2Z = 3;
    });
    this.mix(c, inh, (C) => { bend(C, -8); C.headTilt = -16; });
    this.mix(c, out, (C, Z) => { bend(C, 18); C.headTilt = 22; armTo(C, true, [C.shoulder[0] + 6, C.shoulder[1] + 20]); armTo(C, false, [C.shoulder[0] + 4, C.shoulder[1] + 21]); Z.handZ = 14; Z.hand2Z = -14; });
    const shake = hump(gt, 8.8, 9.1, 10, 10.4);
    c.X.headYaw = Math.sin(c.t * 26) * 26 * shake;
    c.mouth = inh > 0.2 || (gt > 7.7 && gt < 8.6) ? 'open' : gt < 8.6 ? 'frown' : 'smile';
    c.eyes = gt > 7.7 && gt < 8.1 ? 0.1 : undefined;
    c.bare = false;
    this.once('burst', gt > sneeze + 0.06, () => {
      const p = c.rig.torso.getWorldPosition(V3());
      for (let i = 0; i < 16; i += 1) this.s.world.puff(p.clone().add(V3(rnd(-8, 8), rnd(-14, 36), rnd(-8, 8))), V3(rnd(-60, 90), rnd(-6, 50), rnd(-30, 40)), rnd(1.6, 3), 1.2, 0.95, '#FFFFFF');
    });
    c.after = () => {
      if (gt > 7.72 && gt < 9) this.say('Hatschi!', 'Achoo!', this.s.lang, c.rig.head.localToWorld(V3(32, 14, 4)), 40);
      if (g < 0.02) return;
      const top = this.prop('snowTop', () => {
        const n = new L3D.Node();
        bit(n, '#FBFDFF', [9.4, 7, 9.2], [-1, 5, 0], { rough: 0.9 });
        bit(n, '#FBFDFF', [7, 7, 7], [-1, 11, 0], { rough: 0.9 });
        bit(n, '#FBFDFF', [4.4, 6, 4.4], [-1, 18, 0], { rough: 0.9 });
        return n;
      }, c.rig.head).g;
      top.position.y = 3 * g;
      top.scale.set(0.5 + 0.55 * g, Math.max(0.05, g), 0.5 + 0.55 * g);
      const coat = this.prop('snowCoat', () => {
        const n = new L3D.Node();
        bit(n, '#FBFDFF', [13.4, 13, 15.5], [2, 12, 0], { rough: 0.9 });
        [6, 12, 18].forEach((y) => bit(n, '#20242B', [1.6, 1.5, 1.5], [15.4 - Math.abs(y - 12) * 0.2, y, 0]));
        return n;
      }, c.rig.torso).g;
      coat.visible = g > 0.25;
      coat.scale.setScalar(0.62 + 0.42 * g);
      if (!c.sit) {
        const low = this.prop('snowLow', () => { const n = new L3D.Node(); bit(n, '#FBFDFF', [19, 19, 19], [0, 0, 0], { rough: 0.9 }); return n; }, c.rig.body).g;
        low.visible = g > 0.4;
        low.position.set(c.P.hip[0] + 1, 15, 0);
        low.scale.setScalar(ramp(g, 0.4, 1));
      }
      if (g > 0.86) {
        const n = this.prop('snowNose', () => { const q = new L3D.Node(); const k = mesh(geo('carrot', () => { const v = L3D.cone(2.2, 15, 9); v.rotateZ(-Math.PI / 2); return v; }), mat('#FF7A1A', { rough: 0.7 })); q.add(k); return q; }, c.rig.head).g;
        n.position.set(14, -0.8, 0);
        n.scale.setScalar(0.85 * ramp(g, 0.86, 0.95));
      }
      if (gt < 6 && Math.random() < c.dt * 16) this.s.world.puff(c.rig.head.localToWorld(V3(rnd(-12, 12), rnd(30, 44), rnd(-10, 10))), V3(0, -42, 0), 0.5, 0.8, 0.95, '#FFFFFF');
    };
  }

  /* ------------------------------ heat ------------------------------ */

  /** Melts away. An ice cube brings him back. */
  melt(c, gt) {
    const back = gt - 8.6;
    const k = back < 0 ? ramp(gt, 1.4, 5.6) : 0;
    const spring = back > 0 ? Math.exp(-back * 3.2) * Math.cos(back * 13) : 0;
    c.sy = back < 0 ? 1 - 0.87 * k : 1 - 0.5 * spring;
    c.sx = back < 0 ? 1 + 0.75 * k : 1 + 0.25 * spring;
    this.mix(c, back < 0 ? ramp(gt, 0.8, 2) : 1 - ramp(gt, 9, 9.8), (C, Z) => {
      const D = standPose3(6);
      const w = Math.sin(c.t * 2) * 2;
      armTo(D, true, [D.shoulder[0] + 4 + w, D.shoulder[1] + 25]);
      armTo(D, false, [D.shoulder[0] + 2 - w, D.shoulder[1] + 25]);
      D.headTilt = 14;
      Z.handZ = 13;
      Z.hand2Z = -13;
      return D;
    });
    c.mouth = back > 0 ? (back < 1 ? 'open' : 'laugh') : k > 0.5 ? 'calm' : 'frown';
    c.eyes = back < 0 && k > 0.9 ? 0.5 : undefined;
    c.after = () => {
      const b = c.rig.root.position;
      const w = Math.max(k, back > 0 ? 1 - ramp(back, 0, 1.6) : 0);
      if (w > 0.02) {
        const p = this.prop('meltPool', () => PROPS.puddle()).g;
        p.position.set(b.x + 4, b.y + 0.8, b.z);
        p.scale.set(34 * w, 1, 19 * w);
      }
      if (gt > 7.9 && gt < 8.6) {
        const f = (gt - 7.9) / 0.7;
        const q = this.prop('meltCube', () => mesh(geo('icecube', () => L3D.box(8, 8, 8)), mat('#BFE6FF', { rough: 0.08, opacity: 0.8 }))).g;
        q.position.set(b.x + 2, b.y + 8 + 130 * (1 - f * f), b.z);
        q.scale.setScalar(1.7);
        q.rotation.set(f * 2, f * 3, 0.4);
      }
      this.once('plop', gt > 8.6, () => { for (let i = 0; i < 26; i += 1) this.s.drops.emit(V3(b.x + rnd(-12, 12), b.y + 4, b.z), V3(rnd(-90, 90), rnd(60, 170), rnd(-60, 70)), 0.9, 1.6, b.y); });
    };
  }

  /** One man, one mosquito. */
  mosquito(c, gt) {
    const slap = (a) => hump(gt, a - 0.5, a, a + 0.22, a + 0.7);
    const s1 = slap(5.5);
    const s2 = slap(8.9);
    const aim1 = hump(gt, 4.2, 4.9, 5.3, 5.5);
    this.mix(c, aim1, (C, Z) => { armTo(C, true, [C.head[0] + 19, C.head[1] + 2]); Z.handZ = 10; });
    this.mix(c, s1, (C, Z) => { armTo(C, true, [C.head[0] + 11, C.head[1] + 1]); Z.handZ = 2; C.headTilt = -14; });
    this.mix(c, s2, (C, Z) => { armTo(C, true, [C.head[0] + 1, C.head[1] - 10]); Z.handZ = 2; C.headTilt = 14; });
    const fist = hump(gt, 9.9, 10.2, 11, 11.5);
    this.mix(c, fist, (C, Z) => { armTo(C, true, [C.shoulder[0] + 14, C.shoulder[1] - 14 + Math.sin(c.t * 16) * 3]); Z.handZ = 11; });
    c.nose = ramp(gt, 5.6, 6.4) * (1 - ramp(gt, 11, 11.8));
    c.dizzy = hump(gt, 9, 9.1, 9.9, 10.3);
    c.mouth = (gt > 5.4 && gt < 6.4) || (gt > 8.8 && gt < 9.6) ? 'open' : 'frown';
    c.after = () => {
      if (gt < 0.6 || gt > 11.4) return;
      const m = this.prop('midge', FIG.midge, c.rig.body);
      m.g.scale.setScalar(1.25);
      m.buzz(c.t);
      const h = c.rig.head.position;
      const a = c.t * 4.2;
      const free = [h.x + 6 + Math.cos(a) * 17, h.y + 5 + Math.sin(c.t * 6.3) * 7, Math.sin(a) * 13 + 3];
      const on1 = [h.x + 11, h.y + 2.6, 0];
      const on2 = [h.x + 1, h.y + 11.4, 1];
      const w1 = hump(gt, 3.2, 3.8, 5.4, 5.55);
      const w2 = hump(gt, 7.2, 7.8, 8.8, 8.95);
      const p = free.map((v, i) => lerp(lerp(v, on1[i], w1), on2[i], w2));
      if (gt > 10.4) { p[0] += (gt - 10.4) * 90; p[1] += (gt - 10.4) * 50; }
      m.g.position.set(...p);
      m.g.rotation.y = w1 > 0.5 ? Math.PI : -a + Math.PI / 2;
      // His eyes follow it.
      if (gt < 11) c.rig.eyes.forEach((e) => { e.scale.y = 1.15; });
    };
    if (gt > 0.8 && gt < 3 && c.X) c.X.headYaw = Math.sin(c.t * 4.2) * -38;
    if (gt > 5.9 && gt < 7.4) c.X.headYaw = Math.sin(c.t * 4.2) * -38 * hump(gt, 5.9, 6.2, 7, 7.4);
  }

  /** Fans himself so hard that he takes off. */
  fan(c, gt) {
    const speed = lerp(5, 30, ramp(gt, 1.5, 6));
    this.fanPh = (this.fanPh || 0) + c.dt * speed;
    const w = Math.sin(this.fanPh);
    const drop = clamp((gt - 9.5) / 0.36, 0, 1) ** 2;
    const lift = ramp(gt, 5.4, 7.4) * (1 - drop);
    if (!c.sit) { c.lo = 34 * ramp(gt, 5, 7) * (1 - ramp(gt, 10, 11.5)); c.hi = c.lo; c.up = c.lo * 0.45; }
    const high = c.sit ? 33 : 24;
    c.y = lift * (high + Math.sin(c.t * 3) * 3 * (gt < 9 ? 1 : 0));
    const plop = gt > 9.86 ? Math.exp(-(gt - 9.86) * 6) * Math.cos((gt - 9.86) * 18) : 0;
    c.sy = 1 - 0.28 * plop;
    c.sx = 1 + 0.16 * plop;
    this.mix(c, hump(gt, 0.8, 1.4, 9.1, 9.4), (C, Z) => {
      armTo(C, true, [C.shoulder[0] + 16 + w * 1.5, C.shoulder[1] - 5 + w * 5.5]);
      Z.handZ = 6;
      C.headTilt = -6;
    });
    this.mix(c, lift, (C, Z) => {
      const kick = Math.sin(c.t * 9);
      C.ankle = [C.hip[0] + 5 + kick * 7, C.hip[1] + 41];
      C.ankle2 = [C.hip[0] - 1 - kick * 7, C.hip[1] + 41];
      C.footAng = 24;
      C.footAng2 = 24;
      C.knee = kneeOf(C.hip, C.ankle);
      C.knee2 = kneeOf(C.hip, C.ankle2);
      armTo(C, false, [C.shoulder[0] + 3, C.shoulder[1] + 6 + Math.sin(c.t * 9) * 5]);
      Z.hand2Z = -30;
      C.headTilt = 12;
    });
    const oh = hump(gt, 8.9, 9.1, 9.7, 9.9);
    this.mix(c, oh, (C, Z) => { armTo(C, true, [C.shoulder[0] + 12, C.shoulder[1] - 12]); armTo(C, false, [C.shoulder[0] + 10, C.shoulder[1] - 12]); Z.handZ = 17; Z.hand2Z = -17; });
    if (oh > 0) c.X.headYaw = -70 * oh;
    c.mouth = gt < 5.2 ? 'smile' : gt < 8.8 ? 'laugh' : gt < 11 ? 'open' : 'frown';
    c.dizzy = hump(gt, 9.9, 10, 11.6, 12.1);
    c.after = () => {
      if (gt < 1 || gt > 11.4) return;
      const f = this.prop('fan', () => {
        const g = new L3D.Node();
        const o = new L3D.Outline(10);
        o.moveTo(0, 0);
        o.lineTo(-10, 13);
        o.quadraticCurveTo(0, 21, 10, 13);
        o.lineTo(0, 0);
        const m = mesh(L3D.extrude(o, 0.5, 0.2, 1), mat('#E0453A', { rough: 0.7 }));
        m.rotation.y = Math.PI / 2;
        g.add(m);
        [-0.5, -0.17, 0.17, 0.5].forEach((a) => rod(g, '#FFE9A8', [0, 0, 0], [0.5, Math.cos(a) * 16, Math.sin(a) * 16], 0.35));
        return g;
      }, c.rig.body).g;
      const h = c.rig.arm.n.hand.position;
      if (gt < 8.9) { f.position.copy(h); f.rotation.set(0, 0, 0.35 + w * 0.5); this.fanAt = h.clone(); } else {
        // It breaks, and for a moment he stays in the air.
        const d = gt - 8.9;
        f.position.set(this.fanAt.x + 14 * d, this.fanAt.y + 24 * d - 120 * d * d - (c.y - 24), this.fanAt.z + 12 * d);
        f.rotation.set(d * 5, 0, d * 6);
        f.visible = d < 0.9;
      }
      if (gt > 3 && gt < 8.9 && Math.random() < c.dt * speed * 0.35) this.s.world.puff(this.at(c, [c.P.head[0] + 8, c.P.head[1]], 0), V3(-60, rnd(-6, 6), 0), 0.8, 0.5, 0.5, '#FFFFFF');
    };
  }

  /** Fries an egg on the hot ground. */
  egg(c, gt) {
    const down = Math.max(hump(gt, 1.2, 2, 3, 3.7), hump(gt, 6.9, 7.4, 7.6, 8));
    const spot = [31, 0];
    this.mix(c, down, (C, Z) => { const D = squat3(1, 44); armTo(D, true, [24, -13]); Z.handZ = 5; D.headTilt = 20; armTo(D, false, [D.knee2[0] + 1, D.knee2[1] - 3]); Z.hand2Z = -6; return D; });
    this.mix(c, hump(gt, 3.9, 4.4, 6.2, 6.7), (C, Z) => {
      C.headTilt = 24;
      armTo(C, true, [C.shoulder[0] + 20, C.shoulder[1] + 9 + Math.sin(c.t * 18) * 2]);
      Z.handZ = 3;
    });
    const toss = clamp((gt - 7.7) / 1.5, 0, 1);
    this.mix(c, hump(gt, 7.9, 8.2, 9.1, 9.4), (C, Z) => { C.headTilt = -26; armTo(C, true, [C.shoulder[0] + 18, C.shoulder[1] + 5]); armTo(C, false, [C.shoulder[0] + 18, C.shoulder[1] + 5]); Z.handZ = 6; Z.hand2Z = -6; });
    const face = gt > 9.2 && gt < 12.2;
    this.mix(c, hump(gt, 11.2, 11.7, 12.1, 12.6), (C, Z) => { armTo(C, true, [C.head[0] + 10, C.head[1]]); Z.handZ = 3; });
    c.mouth = gt < 3.6 ? 'smile' : gt < 7 ? 'laugh' : gt < 9.2 ? 'open' : gt < 10.6 ? 'open' : 'smile';
    c.after = () => {
      const base = this.at(c, spot);
      if (gt > 1.3 && gt < 2.7) {
        const e = this.prop('eggRaw', () => { const g = new L3D.Node(); bit(g, '#F2DCC2', [2.6, 3.4, 2.6], [0, 0, 0], { rough: 0.5 }); return g; }, c.rig.body).g;
        const h = c.rig.arm.n.hand.position;
        e.position.set(h.x + 2, h.y - 3, h.z);
      }
      if (gt > 6 || gt < 4) { /* salt only while he cooks */ } else if (Math.random() < c.dt * 14) this.s.world.puff(this.at(c, [c.P.hand[0] + 1, c.P.hand[1] + 3], 3), V3(rnd(-3, 3), -40, 0), 0.22, 0.7, 1, '#FFFFFF');
      if (gt > 2.7 && !face && gt < 9.21) {
        const e = this.prop('eggFry', FIG.egg).g;
        const k = ramp(gt, 2.7, 3.6);
        e.scale.set(k, 1, k);
        if (toss <= 0) { e.position.copy(base); e.position.y += 0.4; e.rotation.set(0, 0, 0); } else {
          const h = c.rig.head.localToWorld(V3(10, 0, 0));
          e.position.lerpVectors(base, h, toss);
          e.position.y += Math.sin(toss * Math.PI) * 62;
          e.rotation.set(0, 0, toss * 11);
        }
        if (toss <= 0 && Math.random() < c.dt * 6) this.s.world.puff(base.clone().add(V3(rnd(-6, 6), 3, 0)), V3(0, 26, 0), 0.9, 1.2, 0.5, '#FFFFFF');
      }
      if (face) {
        const e = this.prop('eggFace', FIG.egg, c.rig.head).g;
        const sl = ramp(gt, 10.4, 12);
        e.position.set(9.4 - sl * 0.6, 1.4 - sl * 6, 0);
        e.rotation.set(0, 0, -Math.PI / 2);
        e.scale.setScalar(0.92);
      }
    };
  }

  /* --------------------------- good weather --------------------------- */

  /** Chewing gum: a bubble grows, and grows, and pops. */
  gum(c, u) {
    const r = u < 2.7 ? 9.5 * ramp(u, 0, 2.7) : 0;
    const stuck = u >= 2.7 && u < 5;
    c.mouth = u < 2.7 ? 'calm' : u < 4.4 ? 'open' : 'smile';
    c.eyes = u < 2.7 ? 1.15 : u < 3 ? 0.1 : undefined;
    this.once('pop', u >= 2.7, () => { const p = c.rig.head.localToWorld(V3(16, -2, 0)); for (let i = 0; i < 6; i += 1) this.s.world.puff(p, V3(rnd(-30, 50), rnd(-30, 40), rnd(-30, 30)), 0.7, 0.5, 0.9, '#FF7FB0'); });
    c.after = () => {
      if (r > 0.3) {
        const b = this.prop('gum', () => { const g = new L3D.Node(); bit(g, '#FF7FB0', [1, 1, 1], [0, 0, 0], { rough: 0.15 }); bit(g, '#FFD3E4', [0.16, 0.22, 0.16], [0.3, 0.72, 0.62], { shadow: false }); return g; }, c.rig.head).g;
        b.scale.setScalar(r * (1 + 0.03 * Math.sin(c.t * 14)));
        b.position.set(8.4 + r * 0.92, -3, 0);
      } else if (stuck) {
        const g = this.prop('gumFace', () => { const n = new L3D.Node(); [[8, 0, 0, 1.6, 4, 5.4], [8.4, -3.6, 1, 1.5, 2.8, 3.6], [7.6, 2.4, -3, 1.6, 2.6, 2.8]].forEach(([x, y, z, a, b, d]) => bit(n, '#FF7FB0', [a, b, d], [x, y, z], { rough: 0.25 })); return n; }, c.rig.head).g;
        g.scale.setScalar(1 - 0.5 * ramp(u, 4.2, 5));
      }
    };
  }

  /** Bees after him: that is why he sprints. */
  bees(c, k) {
    this.mix(c, k, (C, Z) => {
      const a = Math.sin(c.t * 13);
      armTo(C, true, [C.head[0] + 3 + a * 6, C.head[1] - 11 + Math.cos(c.t * 11) * 4]);
      armTo(C, false, [C.head[0] + 1 - a * 6, C.head[1] - 11 - Math.cos(c.t * 11) * 4]);
      Z.handZ = 13;
      Z.hand2Z = -13;
    });
    if (k > 0.3) { c.mouth = 'open'; c.X.headYaw = -45 * Math.max(0, Math.sin(c.t * 2.4)) * k; }
    c.after = () => {
      const h = c.rig.head.getWorldPosition(V3());
      for (let i = 0; i < 7; i += 1) {
        const b = this.prop(`bee${i}`, FIG.bee);
        const a = c.t * (3 + i * 0.4) + i * 2.1;
        const far = 150 * (1 - k);
        b.g.position.set(h.x - 27 - (i % 3) * 11 - far + Math.sin(a * 1.3) * 9, h.y - 4 + Math.sin(a) * 13 + far * 0.3, h.z + Math.cos(a * 1.1) * 15);
        b.g.rotation.z = Math.sin(a) * 0.4;
        b.buzz(c.t + i);
      }
    };
  }

  /** Lunch at sea; the gull has been waiting for it. */
  sandwich(c, gt) {
    const bite = Math.max(hump(gt, 0.9, 1.3, 1.6, 1.9), hump(gt, 2.1, 2.4, 2.7, 3));
    const S = c.P.shoulder;
    const H = c.P.head;
    this.mix(c, hump(gt, 0, 0.7, 4.4, 5), (C, Z) => { armTo(C, true, lerpPt([S[0] + 19, S[1] - 1], [H[0] + 12, H[1] + 5], bite)); Z.handZ = lerp(9, 3, bite); });
    this.mix(c, hump(gt, 5.2, 5.6, 7.2, 7.8), (C, Z) => { armTo(C, true, [S[0] + 11, S[1] - 17 + Math.sin(c.t * 15) * 3]); Z.handZ = 14; });
    c.mouth = bite > 0.5 ? 'open' : gt < 3.9 ? 'smile' : gt < 5.4 ? 'open' : 'frown';
    c.after = () => {
      const hand = c.rig.arm.n.hand.getWorldPosition(V3());
      const make = () => { const g = new L3D.Node(); bit(g, '#D9A45A', [6.6, 1.5, 4], [0, 1.8, 0]); bit(g, '#7FC24F', [6.9, 0.7, 4.4], [0, 0.6, 0]); bit(g, '#E0453A', [5.8, 0.7, 3.8], [0, -0.3, 0]); bit(g, '#D9A45A', [6.6, 1.4, 4], [0, -1.6, 0]); return g; };
      if (gt < 7.6) {
        const s = this.prop('sandwich', make).g;
        const g = gt > 2.6 ? this.prop('thief', () => { const q = new Gull3D(); return { g: q.root, q }; }) : null;
        if (gt < 3.9) { s.position.copy(hand).add(V3(2, 4, 0)); this.took = s.position.clone(); }
        if (g) {
          g.q.pose(c.t * 1.4, true);
          const from = V3(130, 90, -30);
          const d = gt - 3.9;
          if (d < 0) { const f = 1 - ease(1 + d / 1.3); g.g.position.copy(hand).add(V3(from.x * f, 9 + from.y * f, from.z * f)); g.g.rotation.set(0, Math.PI, 0.3 * f); } else {
            g.g.position.copy(this.took).add(V3(-70 * d, 5 + 34 * d, -8 * d));
            g.g.rotation.set(0, Math.PI, -0.2);
            s.position.copy(g.g.position).add(V3(-11, -2, 0));
          }
        }
      }
    };
    if (gt > 3.9) c.X.headYaw = -125 * hump(gt, 4.1, 4.6, 7.2, 7.8);
  }

  /** Angling from the boat. What a catch. */
  fishing(c, gt) {
    const S = c.P.shoulder;
    const pull = hump(gt, 3.3, 3.9, 5.6, 6.2);
    const jerk = Math.sin(c.t * 15) * 1.6 * hump(gt, 3.3, 3.6, 4.8, 5.2);
    this.mix(c, hump(gt, 0, 0.7, 7.6, 8.3), (C, Z) => {
      bend(C, -9 * pull);
      armTo(C, true, [S[0] + 17 - 7 * pull, S[1] + 9 - 5 * pull + jerk]);
      armTo(C, false, [S[0] + 11 - 7 * pull, S[1] + 14 - 4 * pull + jerk]);
      Z.handZ = 9;
      Z.hand2Z = 1;
    });
    c.X.headYaw = -48 * hump(gt, 0.4, 1, 7.4, 8);
    c.mouth = gt < 3.3 ? 'smile' : gt < 5 ? 'laugh' : gt < 8 ? 'open' : 'smile';
    c.after = () => {
      if (gt < 0.3 || gt > 8.1) return;
      const h = c.rig.arm.n.hand.getWorldPosition(V3());
      const f = c.rig.arm.f.hand.getWorldPosition(V3());
      const tip = h.clone().add(V3(lerp(30, 12, pull), lerp(34, 46, pull) + jerk * 2, lerp(36, 30, pull)));
      boneTo(this.prop('rod', () => cordMesh('#8A5A34', 0.7)).g, f, tip, 10);
      const rise = ramp(gt, 4.6, 5.8) * (1 - ramp(gt, 7.3, 7.9));
      const end = V3(tip.x + 3, lerp(SEA_Y - 8, tip.y - 26, rise), tip.z + 6 * (1 - rise));
      boneTo(this.prop('line', () => cordMesh('#F4F6F8', 0.22)).g, tip, end, 10);
      if (rise > 0) {
        const b = this.prop('catch', FIG.boot).g;
        b.position.set(end.x, end.y - 12, end.z);
        b.rotation.set(0, 0.4, Math.sin(c.t * 4) * 0.25);
        if (Math.random() < c.dt * 16) this.s.drops.emit(b.position.clone(), V3(0, 0, 0), 0.8, 1.2, SEA_Y);
      } else if (gt > 3.2 && Math.random() < c.dt * 9) this.s.foam.emit(end.x, end.z, rnd(-8, 8), rnd(-8, 8), rnd(3, 6), 0.9);
    };
  }

  /** The flame shoots up. Then there is a face in the soot. */
  soot(c, gt) {
    const wow = hump(gt, 0.5, 0.7, 2.6, 3.3);
    this.mix(c, wow, (C, Z) => {
      bend(C, -12);
      armTo(C, false, [C.shoulder[0] + 13, C.shoulder[1] - 6]);
      Z.hand2Z = -17;
      C.headTilt = -6;
    });
    c.mouth = gt > 0.5 && gt < 4 ? 'open' : null;
    c.eyes = gt > 0.5 && gt < 1.1 ? 0.1 : gt > 1.1 && gt < 4 ? (Math.sin(c.t * 9) > 0.7 ? 0.1 : 1.2) : undefined;
    const k = ramp(gt, 0.6, 0.8) * (1 - ramp(gt, 8.4, 9.4));
    c.after = () => {
      if (k < 0.02) return;
      const m = this.prop('sootFace', () => {
        const g = new L3D.Node();
        const S = mat('#191513', { rough: 0.95 });
        bit(g, '#191513', [8.6, 9, 8.7], [0.9, 0.2, 0], { material: S });
        bit(g, '#191513', [1.9, 2, 1.8], [8.7, -0.6, 0], { material: S });
        [1, -1].forEach((sd) => { bit(g, '#FFFFFF', [1.4, 2.2, 1.9], [8, 1.8, sd * 3.1], { shadow: false }); bit(g, '#11161D', [0.8, 1.1, 0.9], [9.2, 1.8, sd * 3.1], { shadow: false }); });
        bit(g, '#C9564A', [0.9, 0.9, 1.7], [8.9, -4, 0], { shadow: false });
        return g;
      }, c.rig.head).g;
      m.scale.setScalar(0.8 + 0.24 * k);
      if (gt < 6 && Math.random() < c.dt * 9) this.s.world.puff(c.rig.head.localToWorld(V3(0, 14, 0)), V3(rnd(-4, 4), 22, 0), 1.2, 1.3, 0.6, '#6A6A6E');
    };
  }

  /** The bottle is empty. No, it is not. */
  ketchup(c, gt) {
    const S = c.P.shoulder;
    const look = ramp(gt, 1.7, 2.1);
    const sq = Math.sin(c.t * 24) * 1.5 * hump(gt, 0.7, 0.9, 1.5, 1.7);
    this.mix(c, hump(gt, 0.1, 0.5, 3, 3.6), (C, Z) => {
      const h = lerpPt([S[0] + 17, S[1] + 6 + sq], [C.head[0] + 17, C.head[1] + 7], look);
      armTo(C, true, h);
      armTo(C, false, [h[0] - 1, h[1] + 3]);
      Z.handZ = 2.5;
      Z.hand2Z = -2.5;
      C.headTilt = lerp(16, 6, look) - 18 * hump(gt, 2.5, 2.6, 2.9, 3.2);
    });
    c.mouth = gt < 1.6 ? 'frown' : gt < 2.5 ? 'calm' : gt < 4.4 ? 'open' : null;
    c.eyes = gt > 2.5 && gt < 3 ? 0.1 : undefined;
    c.after = () => {
      if (gt < 3.5) {
        const b = this.prop('ketchup', () => { const g = new L3D.Node(); rod(g, '#D9281E', [0, -6, 0], [0, 5, 0], 3.1); rod(g, '#F4F6F8', [0, 5, 0], [0, 7, 0], 2); rod(g, '#F4F6F8', [0, 7, 0], [0, 11, 0], 1.3, 0.5); bit(g, '#FFE9A8', [1.4, 2.6, 2.2], [2.2, -0.6, 0], { shadow: false }); return g; }, c.rig.body).g;
        b.position.copy(c.rig.arm.n.hand.position).add(V3(1, 1, -2));
        b.rotation.set(0, 0, lerp(-2.4, 1.35, look));
      }
      this.once('squirt', gt > 2.5, () => { this.splat = true; });
      if (gt > 2.5 && gt < 9) {
        const m = this.prop('ketchupFace', () => { const g = new L3D.Node(); [[8.2, 0.4, 0, 1.6, 4.4, 3.6], [7.8, 3.6, 2.4, 1.4, 2.4, 2.6], [8, -3, -2, 1.5, 3, 2.8], [6.6, -6, 1, 2, 2.4, 2.2]].forEach(([x, y, z, a, b, d]) => bit(g, '#D9281E', [a, b, d], [x, y, z], { rough: 0.2 })); return g; }, c.rig.head).g;
        m.scale.setScalar(ramp(gt, 2.5, 2.62) * (1 - ramp(gt, 7.8, 8.8)) || 0.001);
      }
    };
  }

  /* ------------------------------ the couple ------------------------------ */

  /** One of the two flies off, the other one holds on to a foot. */
  flight(up, U, XU, low, Lp, XL, lift, grab, t, dir) {
    const kick = Math.sin(t * 8);
    const C = clonePose(U);
    armTo(C, true, [C.head[0] + 4, C.head[1] - 15]);
    C.headTilt = 6;
    armTo(C, false, [C.shoulder[0] + 3, C.shoulder[1] + 10 + Math.sin(t * 6) * 4]);
    C.ankle = [C.hip[0] - 4 + kick * 2 * (1 - grab), C.hip[1] + 42];
    C.ankle2 = [C.hip[0] - 9 - kick * 8, C.hip[1] + 38];
    C.knee = kneeOf(C.hip, C.ankle);
    C.knee2 = kneeOf(C.hip, C.ankle2);
    C.footAng = 30;
    C.footAng2 = 40;
    Object.assign(U, blendTo(U, C, ramp(lift, 0, 0.35)));
    XU.handZ = lerp(XU.handZ ?? SHO_W, 6, ramp(lift, 0, 0.2));
    XU.hand2Z = lerp(XU.hand2Z ?? -SHO_W, -20, lift);
    if (grab > 0) {
      const q = low.body.worldToLocal(up.leg[dir].shoe.getWorldPosition(V3()));
      const D = clonePose(Lp);
      const p = [clamp(q.x, 4, 24), -q.y - 1];
      armTo(D, true, p);
      armTo(D, false, [p[0] - 1, p[1] + 2]);
      D.headTilt = -20;
      Object.assign(Lp, blendTo(Lp, D, grab));
      XL.handZ = lerp(XL.handZ ?? SHO_W, clamp(q.z + 2, -14, 14), grab);
      XL.hand2Z = lerp(XL.hand2Z ?? -SHO_W, clamp(q.z - 2, -14, 14), grab);
    }
  }

  /** Acts for two in the walking scene. Changes both poses. */
  duo(w, gag, gt, ev, et, dt, M, F, XM, XF) {
    Object.values(this.p).forEach((q) => { q.g.visible = false; });
    this.c = null;
    const { t } = w;
    const o = { m: null, f: null, man: [0, 0, 0], wom: [0, 0, 0], tilt: 0, view: 0, toupee: true, after: [] };
    const act = gag && gag.endsWith('2') ? w.ACT[gagKind(gag)] : ev === 'balloon' ? 'balloon' : null;
    if (!act) {
      if (!ev && !gag) {
        this.run(w.man, M, XM, dt, { more: true });
        this.run(w.woman, F, XF, dt, { more: true });
        // Chewing gum on the last stretch.
        w.gumT = w.gumOn && w.pace > 0.5 ? (w.gumT || 0) + dt : 0;
        if (w.gumT > 1 && w.gumT < 6) {
          Object.assign(F, this.run(w.woman, F, XF, dt, { more: true, act: 'gum', at: w.gumT - 1 }));
          if (w.gumT > 3.7 && w.gumT < 4.8) o.m = 'open';
          if (w.gumT > 2) XM.headYaw = 70 * hump(w.gumT, 2, 2.6, 5, 5.6);
          return o;
        }
      }
      return null;
    }
    if (act === 'shower') {
      const P = this.run(w.man, M, XM, dt, { more: true });
      Object.assign(M, P);
      const open = hump(gt, 0.4, 1, 12.6, 13.2);
      const h = [F.shoulder[0] + 8, F.shoulder[1] + 3];
      armTo(F, true, lerpPt(F.hand, h, open));
      XF.handZ = 6;
      XF.headYaw = -50 * hump(gt, 2.4, 3, 11, 12);
      const lol = hump(gt, 3.4, 3.8, 11, 11.6);
      if (lol > 0) armTo(F, false, lerpPt(F.hand2, [F.head[0] + 9, F.head[1] + 6], lol));
      XF.hand2Z = lerp(-SHO_W, -2, lol);
      o.f = gt < 2.6 ? 'open' : 'laugh';
      o.bare = this.c && this.c.bare;
      o.after.push(() => this.brolly(w.woman, open, 0));
      return o;
    }
    if (act === 'poppins') {
      const raise = hump(gt, 0.7, 1.5, 10.6, 11.6);
      armTo(F, true, lerpPt(F.hand, [F.shoulder[0] + 8, F.shoulder[1] - 3], raise));
      XF.handZ = 6;
      const lift = ramp(gt, 2.4, 4.2) * (1 - ramp(gt, 9.2, 9.8));
      const grab = hump(gt, 3.2, 4, 9.2, 9.8);
      this.flight(w.woman, F, XF, w.man, M, XM, lift, grab, t, 'n');
      o.wom = [8 * lift, lift * (44 + Math.sin(t * 2.6) * 5), 0];
      o.tilt = -0.2 * lift + Math.sin(t * 2.1) * 0.06 * lift;
      o.man = [0, 5 * grab * Math.max(0, Math.sin(t * 2.6)), -13 * hump(gt, 2.6, 3.6, 9.8, 11)];
      o.view = 1.5 * lift;
      o.f = lift > 0.2 ? 'laugh' : gt > 9.8 ? 'laugh' : 'smile';
      o.m = gt > 2.6 && gt < 9.8 ? 'open' : 'frown';
      const flip = ramp(gt, 9, 9.15) * (1 - ramp(gt, 11.4, 11.9));
      o.after.push(() => this.brolly(w.woman, hump(gt, 0.3, 1, 11.7, 12.3), flip));
      return o;
    }
    if (act === 'balloon') {
      const pops = [6.1, 6.9, 7.7];
      const left = 1 - pops.reduce((a, b) => a + ramp(et, b, b + 0.55), 0) / 3;
      const lift = ramp(et, 1.7, 3.6) * left;
      const grab = hump(et, 2.6, 3.4, 7.7, 8.2);
      const raise = hump(et, 0.4, 1.2, 8.2, 8.8);
      armTo(M, true, lerpPt(M.hand, [M.head[0] + 5, M.head[1] - 12], raise));
      XM.handZ = lerp(SHO_W, 6, raise);
      this.flight(w.man, M, XM, w.woman, F, XF, lift, grab, t, 'f');
      o.man = [8 * lift, lift * (40 + Math.sin(t * 2.4) * 4), -2 * lift];
      o.wom = [0, 0, 11 * hump(et, 2, 3, 8.4, 9.6)];
      o.view = 1.9 * Math.max(lift, raise * 0.7);
      o.m = et < 1.8 ? 'laugh' : et < 8.4 ? 'open' : 'frown';
      o.f = et > 2 && et < 8 ? 'open' : et > 8.2 && et < 10.4 ? 'laugh' : 'smile';
      const giggle = hump(et, 8.5, 8.9, 10.2, 10.8);
      armTo(F, false, lerpPt(F.hand2, [F.head[0] + 9, F.head[1] + 6], giggle));
      if (giggle > 0) XF.hand2Z = lerp(XF.hand2Z ?? -SHO_W, -2, giggle);
      this.c = { rig: w.man, t, tilt: 0, y: 0, dx: 0, sx: 1, sy: 1 - 0.2 * (et > 8.25 ? Math.exp(-(et - 8.25) * 6) * Math.cos((et - 8.25) * 18) : 0), yaw: 0, nose: 0, dizzy: hump(et, 8.3, 8.5, 9.8, 10.3) };
      o.after.push(() => {
        if (et < 0.4 || et > 9) return;
        const hand = w.man.arm.n.hand.getWorldPosition(V3());
        let bang = null;
        ['#FF5F52', '#FFC107', '#3D8BFF', '#22E07A', '#B26BE0', '#FF9BB3'].forEach((col, i) => {
          const at = pops[Math.floor(i / 2)] + (i % 2) * 0.12;
          const a = i * 1.05;
          const grow = ramp(et, 0.4, 1.1);
          const top = hand.clone().add(V3(Math.cos(a) * 13 + Math.sin(t * 2 + i) * 2, (36 + (i % 3) * 9) * grow, Math.sin(a) * 11));
          if (et > at) { if (et < at + 0.55) bang = top; return; }
          const b = this.prop(`balloon${i}`, () => { const g = new L3D.Node(); bit(g, col, [8.6, 10.4, 8.6], [0, 0, 0], { rough: 0.15 }); bit(g, col, [1.4, 1.4, 1.4], [0, -10.6, 0]); bit(g, '#FFFFFF', [1.4, 2.4, 1.2], [3, 4.4, 6.4], { shadow: false }); return g; }).g;
          b.position.copy(top);
          b.scale.setScalar(Math.max(0.05, grow));
          boneTo(this.prop(`string${i}`, () => cordMesh('#E8EDF4', 0.22)).g, hand, top.clone().add(V3(0, -11 * grow, 0)), 10);
        });
        if (bang) this.say('Peng!', 'Pop!', w.lang, bang, 30);
        if (et > 4.4 && et < 9) {
          // The bird with the sharp beak.
          const bird = this.prop('popper', () => { const q = new Bird3D(); return { g: q.root, q }; });
          const f = ramp(et, 4.4, 5.9);
          const away = Math.max(0, et - 8);
          bird.q.pose(t, true);
          bird.g.scale.setScalar(1.5);
          bird.g.position.copy(hand).add(V3(lerp(150, 24 + Math.sin(t * 7) * 6, f) + away * 130, 40 + (1 - f) * 40 + away * 60, 4));
          bird.g.rotation.y = away ? 0 : Math.PI;
        }
      });
      return o;
    }
    if (act === 'eggbald') {
      // It is so hot that breakfast gets done on his head.
      const lift = hump(gt, 0.8, 1.5, 11.2, 11.9);
      const low = hump(gt, 1.4, 2.4, 9.6, 10.6);
      const S = squat3(0.72, 16);
      armTo(S, false, [S.knee2[0] + 1, S.knee2[1] - 3]);
      Object.assign(M, blendTo(M, S, low));
      const hat = lerpPt([M.head[0], M.head[1] - 10], [M.shoulder[0] + 13, M.shoulder[1] + 17], ramp(gt, 1.5, 2.1) * (1 - ramp(gt, 10.8, 11.3)));
      armTo(M, true, lerpPt(M.hand, hat, lift));
      XM.handZ = lerp(SHO_W, 9, lift);
      o.toupee = gt < 1.45 || gt > 11.3;
      // Her hand above his head.
      const over = hump(gt, 2.6, 3.4, 6.8, 7.4);
      if (over > 0) {
        const hp = w.man.head.localToWorld(V3(1, 20, 0));
        const l = w.woman.body.worldToLocal(hp);
        const D = clonePose(F);
        armTo(D, true, [l.x, -l.y - (gt > 4.6 ? 3 + Math.sin(t * 18) * 1.4 : 0)]);
        D.headTilt = 10;
        Object.assign(F, blendTo(F, D, over));
        XF.handZ = lerp(SHO_W, l.z, over);
        XF.headYaw = -45 * over;
      }
      M.headTilt = lerp(M.headTilt || 0, gt > 8.4 ? 14 : -8, low);
      o.m = gt < 3.6 ? 'smile' : gt < 4.6 ? 'open' : gt < 8.6 ? 'calm' : gt < 10.4 ? 'open' : 'smile';
      o.f = gt < 2 ? 'open' : gt > 8.6 && gt < 12 ? 'laugh' : 'smile';
      o.after.push(() => {
        if (!o.toupee) {
          const q = this.prop('wig', () => w.man.toupee.clone(), w.man.body).g;
          const h = w.man.arm.n.hand.position;
          q.position.set(h.x + 2, h.y - 5, h.z);
          q.rotation.set(0, 0, 0.3);
        }
        if (gt > 2.7 && gt < 3.8) {
          const e = this.prop('eggRaw2', () => { const g = new L3D.Node(); bit(g, '#F2DCC2', [2.6, 3.4, 2.6], [0, 0, 0], { rough: 0.5 }); return g; }, w.woman.body).g;
          const h = w.woman.arm.n.hand.position;
          e.position.set(h.x + 1, h.y - 3.4, h.z);
        }
        if (gt > 3.8 && gt < 12) {
          const e = this.prop('eggHead', FIG.egg, w.man.head).g;
          const k = ramp(gt, 3.8, 4.6);
          const sl = ramp(gt, 8.6, 9.4);
          e.scale.set(0.95 * k, 1, 0.95 * k);
          e.position.set(lerp(-0.5, 9.2, sl), lerp(8.2, 0.6 - 5 * ramp(gt, 10, 12), ease(sl) ** 2), 0);
          e.rotation.z = -1.5 * sl;
          if (gt < 8.6 && Math.random() < dt * 8) this.s.world.puff(w.man.head.localToWorld(V3(rnd(-5, 5), 12, rnd(-5, 5))), V3(0, 24, 0), 0.8, 1.2, 0.55, '#FFFFFF');
          if (gt > 4.7 && gt < 6.6 && Math.random() < dt * 14) this.s.world.puff(w.woman.arm.n.hand.getWorldPosition(V3()), V3(rnd(-3, 3), -30, 0), 0.2, 0.4, 1, '#FFFFFF');
        }
      });
      return o;
    }
    if (act === 'snowball') {
      const hit = gt - 3.25;
      const form = hump(gt, 0.8, 1.5, 2, 2.5);
      Object.assign(F, blendTo(F, (() => { const D = squat3(1, 50); armTo(D, true, [21, -9]); armTo(D, false, [21, -9]); return D; })(), form));
      XF.handZ = lerp(SHO_W, 3, form);
      XF.hand2Z = lerp(-SHO_W, -3, form);
      const wind = hump(gt, 2.4, 2.8, 2.95, 3.1);
      const thr = hump(gt, 2.95, 3.12, 3.4, 3.9);
      const head = w.woman.body.worldToLocal(w.man.head.getWorldPosition(V3()));
      if (wind > 0) { armTo(F, true, lerpPt(F.hand, [F.shoulder[0] - 5, F.shoulder[1] - 15], wind)); XF.handZ = lerp(SHO_W, 15, wind); }
      if (thr > 0) { armTo(F, true, lerpPt(F.hand, [F.shoulder[0] + 4, F.shoulder[1] - 4], thr)); XF.handZ = lerp(XF.handZ ?? SHO_W, 24, thr); }
      if (gt > 2.3 && gt < 6) XF.headYaw = -80 * hump(gt, 2.3, 2.7, 5.2, 6);
      const lol = Math.max(hump(gt, 3.8, 4.2, 5.8, 6.3), hump(gt, 8.7, 9, 10.8, 11.4));
      armTo(F, false, lerpPt(F.hand2, [F.head[0] + 9, F.head[1] + 6], lol));
      XF.hand2Z = lerp(XF.hand2Z ?? -SHO_W, -2, lol);
      // His answer is much bigger. Too big.
      if (hit > 0) M.headTilt = 16 * hump(hit, 0, 0.08, 0.3, 0.9);
      const wipe = hump(gt, 4.2, 4.6, 5.1, 5.5);
      if (wipe > 0) { armTo(M, true, lerpPt(M.hand, [M.head[0] + 11, M.head[1] + Math.sin(t * 13) * 3], wipe)); XM.handZ = lerp(SHO_W, 2, wipe); }
      const roll = hump(gt, 5.4, 5.9, 6.6, 7.1);
      Object.assign(M, blendTo(M, (() => { const D = squat3(1, 46); armTo(D, true, [25, -14]); armTo(D, false, [25, -14]); return D; })(), roll));
      const over = hump(gt, 6.7, 7.4, 8.3, 8.5);
      if (over > 0) {
        const D = clonePose(M);
        const sh = Math.sin(t * 16) * 0.8;
        armTo(D, true, [D.head[0] + 2 + sh, D.head[1] - 12]);
        armTo(D, false, [D.head[0] + 2 + sh, D.head[1] - 12]);
        Object.assign(M, blendTo(M, D, over));
      }
      const wide = Math.max(roll, over);
      if (wide > 0) { XM.handZ = lerp(XM.handZ ?? SHO_W, 13, wide); XM.hand2Z = lerp(XM.hand2Z ?? -SHO_W, -13, wide); }
      const plop = gt > 8.45 ? Math.exp(-(gt - 8.45) * 4) : 0;
      this.c = { rig: w.man, t, tilt: 0, y: 0, dx: 0, sx: 1 + 0.12 * plop, sy: 1 - 0.24 * plop, yaw: 0, nose: ramp(gt, 9, 10) * (1 - ramp(gt, 11, 11.8)), dizzy: hump(gt, 8.5, 8.7, 10.4, 10.9) };
      o.view = 0.45 * hump(gt, 6.4, 7.2, 8.6, 9.4);
      o.m = hit < 0 ? 'smile' : hit < 2 ? 'open' : gt < 7 ? 'frown' : gt < 8.4 ? 'laugh' : 'open';
      o.f = lol > 0.3 || thr > 0.3 ? 'laugh' : gt > 7 && gt < 8.5 ? 'open' : 'smile';
      const ball = (k) => this.prop(k, () => { const g = new L3D.Node(); bit(g, '#FBFDFF', [1, 1, 1], [0, 0, 0], { rough: 0.95 }); return g; }).g;
      o.after.push(() => {
        if (gt > 1.4 && gt < 3.25) {
          const b = ball('sb1');
          const h = w.woman.arm.n.hand.getWorldPosition(V3());
          const face = w.man.head.localToWorld(V3(5, 1, -6));
          b.position.copy(h);
          b.scale.setScalar(4.4 * ramp(gt, 1.4, 1.9));
          if (gt > 3.05) b.position.lerp(face, (gt - 3.05) / 0.2);
        }
        this.once('sb1', gt > 3.25 && gt < 5, () => { const p = w.man.head.localToWorld(V3(6, 1, -6)); for (let i = 0; i < 9; i += 1) this.s.world.puff(p, V3(rnd(-20, 50), rnd(-10, 50), rnd(-20, 50)), rnd(0.8, 1.6), 0.8, 0.95, '#FFFFFF'); });
        if (gt > 3.25 && gt < 5.1) this.prop('sbFace', () => { const g = new L3D.Node(); [[7, 1, -2.6, 3, 5.4, 5.4], [8.4, -2, 1.4, 2, 3.6, 4], [6, 5, -3, 3, 2.6, 4]].forEach(([x, y, z, a, b, d]) => bit(g, '#FBFDFF', [a, b, d], [x, y, z], { rough: 0.95 })); return g; }, w.man.head).g.scale.setScalar(1 - 0.75 * ramp(gt, 4.5, 5.1));
        if (gt > 5.5 && gt < 8.5) {
          const b = ball('sb2');
          const m = w.man.arm.n.hand.getWorldPosition(V3()).add(w.man.arm.f.hand.getWorldPosition(V3())).multiplyScalar(0.5);
          const r = 15 * ramp(gt, 5.5, 6.6);
          const f = ramp(gt, 8.25, 8.5);
          b.scale.setScalar(Math.max(0.1, r));
          b.position.copy(m).add(V3(0, 7 * over - f * 14, 0));
        }
        this.once('sb2', gt > 8.5, () => { const p = w.man.head.getWorldPosition(V3()); for (let i = 0; i < 16; i += 1) this.s.world.puff(p.clone().add(V3(rnd(-8, 8), rnd(0, 14), rnd(-8, 8))), V3(rnd(-60, 60), rnd(-10, 50), rnd(-30, 50)), rnd(1.4, 2.6), 1.1, 0.95, '#FFFFFF'); });
        if (gt > 8.5 && gt < 11.6) {
          const n = this.prop('sbHat', () => { const g = new L3D.Node(); bit(g, '#FBFDFF', [10.4, 8, 10.4], [-1, 5.4, 0], { rough: 0.95 }); bit(g, '#FBFDFF', [6.6, 5, 6.6], [0, 12, 1], { rough: 0.95 }); return g; }, w.man.head).g;
          n.scale.setScalar(1 - 0.9 * ramp(gt, 10.8, 11.6));
        }
      });
      return o;
    }
    return null;
  }

  /** Umbrella in the near hand of a person; flip turns it inside out. */
  brolly(rig, open, flip) {
    if (open < 0.02) return;
    const u = this.prop('brolly', PROPS.umbrella, rig.body).g;
    u.position.copy(rig.arm.n.hand.position);
    u.rotation.set(0, 0, -0.08);
    const k = u.userData.canopy;
    const s = Math.max(0.12, open);
    k.scale.set(s, lerp(2.2 - 1.2 * s, -1.3, flip), s);
  }
}
/** Can this browser draw WebGL 2? Checked once. */
let WEBGL_OK = null;
function supported() {
  if (WEBGL_OK !== null) return WEBGL_OK;
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2');
    WEBGL_OK = !!gl;
    if (gl && gl.getExtension('WEBGL_lose_context')) gl.getExtension('WEBGL_lose_context').loseContext();
  } catch (e) {
    WEBGL_OK = false;
  }
  return WEBGL_OK;
}

return {
  scenes: {
    walking: WalkScene3D, bike: BikeScene3D, running: RunScene3D, boating: BoatScene3D,
    sailing: SailScene3D, football: FootballScene3D, bbq: GrillScene3D,
  },
  supported,
};
})();


const VERSION = '1.7.0';
const CARD_TAG = 'weather-go-by-lutarym';
const EDITOR_TAG = 'weather-go-by-lutarym-editor';
const REFRESH_MS = 30 * 60 * 1000;
const WINDOW_START = 6;
const WINDOW_END = 18;

/* ------------------------------------------------------------------ *
 *  Texts
 * ------------------------------------------------------------------ */
const I18N = {
  en: {
    cardDescription: 'Shows whether the weather is suitable for an activity (cycling, running, walking, boating, sailing, football, grilling) today or tomorrow, based on the Open-Meteo/DWD forecast.',
    loading: 'Loading…',
    noData: 'No data',
    source: 'DWD via Open-Meteo',
    today: 'Today',
    tomorrow: 'Tomorrow',
    rainLabel: 'Rain',
    windLabel: 'Wind',
    tempLabel: 'Temperature',
    statusGo: "Yes, let's go!",
    statusMaybe: 'Maybe, take care',
    statusNogo: 'Better not',
    pre_max: 'max',
    pre_min: 'min',
    pre_avg: 'avg',
    ideal: 'ideal',
    editorActivity: 'Activity',
    editorLat: 'Latitude',
    editorLon: 'Longitude',
    editorTitle: 'Title',
    editorTitleHint: 'Optional, default: {title}',
    sectionRain: 'Rain',
    editorRainProbMax: 'Ideal max. rain probability (%)',
    editorRainProbTolerance: 'Tolerance (%)',
    editorRainAmountMax: 'Ideal max. rain amount (mm)',
    editorRainAmountTolerance: 'Tolerance (mm)',
    sectionWind: 'Wind',
    editorWindMax: 'Ideal max. wind speed (km/h)',
    editorWindMinRange: 'Ideal min. wind speed (km/h)',
    editorWindMaxRange: 'Ideal max. wind speed (km/h)',
    editorWindTolerance: 'Tolerance (km/h)',
    windRangeHint: 'This activity uses a wind range (some wind is desirable) instead of a simple maximum.',
    sectionTemp: 'Temperature',
    editorTempMin: 'Ideal min. temperature (°C)',
    editorTempMax: 'Ideal max. temperature (°C)',
    editorTempTolerance: 'Tolerance (°C)',
    sectionLook: 'Display',
    editorHeight: 'Card height (px)',
    editorHeightHint: 'Empty = automatic (follows the dashboard, otherwise 230 px). 100 to 800.',
    sectionDemo: 'Demo',
    editorDemo: 'Demo mode (sample weather)',
    editorDemoHint: 'Shows every scene: the weather changes by itself, no real data is loaded.',
    editorDemoInterval: 'Change weather every (seconds)',
    demo: 'Demo',
    demoNote: 'Sample weather, not real data',
    demo_sunny: 'Sunny', demo_showers: 'Showers', demo_storm: 'Storm', demo_rain: 'Heavy rain',
    demo_cold: 'Frost', demo_snow: 'Snow', demo_heat: 'Heat', demo_calm: 'Calm',
  },
  de: {
    cardDescription: 'Zeigt, ob das Wetter heute oder morgen für eine Aktivität passt (Radfahren, Laufen, Spazieren, Bootfahren, Segeln, Fußball, Grillen), auf Basis der Vorhersage von Open-Meteo/DWD.',
    loading: 'Wird geladen…',
    noData: 'Keine Daten',
    source: 'DWD via Open-Meteo',
    today: 'Heute',
    tomorrow: 'Morgen',
    rainLabel: 'Regen',
    windLabel: 'Wind',
    tempLabel: 'Temperatur',
    statusGo: "Ja, los geht's!",
    statusMaybe: 'Bedingt möglich',
    statusNogo: 'Besser nicht',
    pre_max: 'max',
    pre_min: 'min',
    pre_avg: 'ø',
    ideal: 'ideal',
    editorActivity: 'Aktivität',
    editorLat: 'Breitengrad',
    editorLon: 'Längengrad',
    editorTitle: 'Titel',
    editorTitleHint: 'Optional, Standard: {title}',
    sectionRain: 'Regen',
    editorRainProbMax: 'Ideal max. Regenwahrscheinlichkeit (%)',
    editorRainProbTolerance: 'Toleranz (%)',
    editorRainAmountMax: 'Ideal max. Regenmenge (mm)',
    editorRainAmountTolerance: 'Toleranz (mm)',
    sectionWind: 'Wind',
    editorWindMax: 'Ideal max. Windgeschwindigkeit (km/h)',
    editorWindMinRange: 'Ideal min. Windgeschwindigkeit (km/h)',
    editorWindMaxRange: 'Ideal max. Windgeschwindigkeit (km/h)',
    editorWindTolerance: 'Toleranz (km/h)',
    windRangeHint: 'Diese Aktivität nutzt einen Windbereich (etwas Wind ist erwünscht) statt eines einfachen Maximums.',
    sectionTemp: 'Temperatur',
    editorTempMin: 'Ideal min. Temperatur (°C)',
    editorTempMax: 'Ideal max. Temperatur (°C)',
    editorTempTolerance: 'Toleranz (°C)',
    sectionLook: 'Darstellung',
    editorHeight: 'Höhe der Karte (px)',
    editorHeightHint: 'Leer = automatisch (folgt dem Dashboard, sonst 230 px). 100 bis 800.',
    sectionDemo: 'Demo',
    editorDemo: 'Demomodus (Beispielwetter)',
    editorDemoHint: 'Zeigt alle Szenen: Das Wetter wechselt von selbst, es werden keine echten Daten geladen.',
    editorDemoInterval: 'Wetter wechseln alle (Sekunden)',
    demo: 'Demo',
    demoNote: 'Beispielwetter, keine echten Daten',
    demo_sunny: 'Sonnig', demo_showers: 'Schauer', demo_storm: 'Sturm', demo_rain: 'Dauerregen',
    demo_cold: 'Frost', demo_snow: 'Schnee', demo_heat: 'Hitze', demo_calm: 'Flaute',
  },
  fr: {
    cardDescription: 'Indique si la météo convient aujourd’hui ou demain à une activité (vélo, course, promenade, bateau, voile, football, barbecue), selon les prévisions Open-Meteo/DWD.',
    loading: 'Chargement…',
    noData: 'Aucune donnée',
    source: 'DWD via Open-Meteo',
    today: 'Aujourd’hui',
    tomorrow: 'Demain',
    rainLabel: 'Pluie',
    windLabel: 'Vent',
    tempLabel: 'Température',
    statusGo: 'Oui, c’est parti !',
    statusMaybe: 'Possible avec réserve',
    statusNogo: 'Plutôt pas',
    pre_max: 'max',
    pre_min: 'min',
    pre_avg: 'moy',
    ideal: 'idéal',
    editorActivity: 'Activité',
    editorLat: 'Latitude',
    editorLon: 'Longitude',
    editorTitle: 'Titre',
    editorTitleHint: 'Facultatif, par défaut : {title}',
    sectionRain: 'Pluie',
    editorRainProbMax: 'Probabilité de pluie max. idéale (%)',
    editorRainProbTolerance: 'Tolérance (%)',
    editorRainAmountMax: 'Quantité de pluie max. idéale (mm)',
    editorRainAmountTolerance: 'Tolérance (mm)',
    sectionWind: 'Vent',
    editorWindMax: 'Vitesse du vent max. idéale (km/h)',
    editorWindMinRange: 'Vitesse du vent min. idéale (km/h)',
    editorWindMaxRange: 'Vitesse du vent max. idéale (km/h)',
    editorWindTolerance: 'Tolérance (km/h)',
    windRangeHint: 'Cette activité utilise une plage de vent (un peu de vent est souhaitable) au lieu d’un simple maximum.',
    sectionTemp: 'Température',
    editorTempMin: 'Température min. idéale (°C)',
    editorTempMax: 'Température max. idéale (°C)',
    editorTempTolerance: 'Tolérance (°C)',
    sectionLook: 'Affichage',
    editorHeight: 'Hauteur de la carte (px)',
    editorHeightHint: 'Vide = automatique (suit le tableau de bord, sinon 230 px). De 100 à 800.',
    sectionDemo: 'Démo',
    editorDemo: 'Mode démo (météo d’exemple)',
    editorDemoHint: 'Montre toutes les scènes : la météo change toute seule, aucune donnée réelle n’est chargée.',
    editorDemoInterval: 'Changer la météo toutes les (secondes)',
    demo: 'Démo',
    demoNote: 'Météo d’exemple, pas de données réelles',
    demo_sunny: 'Ensoleillé',
    demo_showers: 'Averses',
    demo_storm: 'Tempête',
    demo_rain: 'Forte pluie',
    demo_cold: 'Gel',
    demo_snow: 'Neige',
    demo_heat: 'Canicule',
    demo_calm: 'Calme',
  },
  ja: {
    cardDescription: '今日または明日の天気がアクティビティ(サイクリング、ランニング、散歩、ボート、セーリング、サッカー、バーベキュー)に適しているかを、Open-Meteo/DWDの予報から表示します。',
    loading: '読み込み中…',
    noData: 'データなし',
    source: 'DWD via Open-Meteo',
    today: '今日',
    tomorrow: '明日',
    rainLabel: '雨',
    windLabel: '風',
    tempLabel: '気温',
    statusGo: 'はい、行こう!',
    statusMaybe: '条件付きで可能',
    statusNogo: 'やめておこう',
    pre_max: '最大',
    pre_min: '最小',
    pre_avg: '平均',
    ideal: '理想',
    editorActivity: 'アクティビティ',
    editorLat: '緯度',
    editorLon: '経度',
    editorTitle: 'タイトル',
    editorTitleHint: '任意、既定値: {title}',
    sectionRain: '雨',
    editorRainProbMax: '理想の最大降水確率(%)',
    editorRainProbTolerance: '許容範囲(%)',
    editorRainAmountMax: '理想の最大降水量(mm)',
    editorRainAmountTolerance: '許容範囲(mm)',
    sectionWind: '風',
    editorWindMax: '理想の最大風速(km/h)',
    editorWindMinRange: '理想の最小風速(km/h)',
    editorWindMaxRange: '理想の最大風速(km/h)',
    editorWindTolerance: '許容範囲(km/h)',
    windRangeHint: 'このアクティビティは単純な最大値ではなく風速の範囲を使用します(ある程度の風が望ましい)。',
    sectionTemp: '気温',
    editorTempMin: '理想の最低気温(°C)',
    editorTempMax: '理想の最高気温(°C)',
    editorTempTolerance: '許容範囲(°C)',
    sectionLook: '表示',
    editorHeight: 'カードの高さ(px)',
    editorHeightHint: '空 = 自動(ダッシュボードに従い、それ以外は230 px)。100～800。',
    sectionDemo: 'デモ',
    editorDemo: 'デモモード(サンプル天気)',
    editorDemoHint: 'すべてのシーンを表示します。天気は自動的に変わり、実際のデータは読み込まれません。',
    editorDemoInterval: '天気の切り替え間隔(秒)',
    demo: 'デモ',
    demoNote: 'サンプル天気、実際のデータではありません',
    demo_sunny: '晴れ',
    demo_showers: 'にわか雨',
    demo_storm: '嵐',
    demo_rain: '大雨',
    demo_cold: '霜',
    demo_snow: '雪',
    demo_heat: '猛暑',
    demo_calm: '無風',
  },
};

const ACTIVITY_I18N = {
  en: {
    bike:     { label: 'Cycling',  question: 'Go cycling?' },
    running:  { label: 'Running',  question: 'Go running?' },
    walking:  { label: 'Walking',  question: 'Go for a walk?' },
    boating:  { label: 'Boating',  question: 'Go boating?' },
    sailing:  { label: 'Sailing',  question: 'Go sailing?' },
    football: { label: 'Football', question: 'Play football?' },
    bbq:      { label: 'Grilling', question: 'Time to grill?' },
  },
  de: {
    bike:     { label: 'Radfahren',  question: 'Fahrrad fahren?' },
    running:  { label: 'Laufen',     question: 'Laufen gehen?' },
    walking:  { label: 'Spazieren',  question: 'Spazieren gehen?' },
    boating:  { label: 'Bootfahren', question: 'Boot fahren?' },
    sailing:  { label: 'Segeln',     question: 'Segeln gehen?' },
    football: { label: 'Fußball',    question: 'Fußball spielen?' },
    bbq:      { label: 'Grillen',    question: 'Grillen?' },
  },
  fr: {
    bike:     { label: 'Vélo',       question: 'Faire du vélo ?' },
    running:  { label: 'Course',     question: 'Aller courir ?' },
    walking:  { label: 'Promenade',  question: 'Se promener ?' },
    boating:  { label: 'Bateau',     question: 'Faire du bateau ?' },
    sailing:  { label: 'Voile',      question: 'Faire de la voile ?' },
    football: { label: 'Football',   question: 'Jouer au foot ?' },
    bbq:      { label: 'Barbecue',   question: 'Faire un barbecue ?' },
  },
  ja: {
    bike:     { label: 'サイクリング', question: '自転車に乗る?' },
    running:  { label: 'ランニング',   question: '走りに行く?' },
    walking:  { label: '散歩',         question: '散歩に行く?' },
    boating:  { label: 'ボート',       question: 'ボートに乗る?' },
    sailing:  { label: 'セーリング',   question: 'セーリングに行く?' },
    football: { label: 'サッカー',     question: 'サッカーをする?' },
    bbq:      { label: 'バーベキュー', question: 'バーベキューする?' },
  },
};

/* ------------------------------------------------------------------ *
 *  Activity presets (language independent)
 *  windMode 'max'   = less wind is better
 *  windMode 'range' = some wind is desirable (sailing)
 * ------------------------------------------------------------------ */
const ACTIVITY_PRESETS = {
  bike: {
    emoji: '🚲', windMode: 'max',
    rain_prob_ideal_max: 20, rain_prob_tolerance: 10,
    rain_amount_ideal_max: 0.5, rain_amount_tolerance: 0.5,
    wind_ideal_max: 20, wind_tolerance: 5,
    temp_ideal_min: 15, temp_ideal_max: 30, temp_tolerance: 2,
  },
  running: {
    emoji: '🏃', windMode: 'max',
    rain_prob_ideal_max: 30, rain_prob_tolerance: 15,
    rain_amount_ideal_max: 0.5, rain_amount_tolerance: 1,
    wind_ideal_max: 25, wind_tolerance: 10,
    temp_ideal_min: 5, temp_ideal_max: 25, temp_tolerance: 5,
  },
  walking: {
    emoji: '🚶', windMode: 'max',
    rain_prob_ideal_max: 30, rain_prob_tolerance: 20,
    rain_amount_ideal_max: 0.3, rain_amount_tolerance: 0.7,
    wind_ideal_max: 25, wind_tolerance: 10,
    temp_ideal_min: 0, temp_ideal_max: 28, temp_tolerance: 5,
  },
  boating: {
    emoji: '🚤', windMode: 'max',
    rain_prob_ideal_max: 20, rain_prob_tolerance: 15,
    rain_amount_ideal_max: 0.3, rain_amount_tolerance: 0.5,
    wind_ideal_max: 20, wind_tolerance: 10,
    temp_ideal_min: 15, temp_ideal_max: 32, temp_tolerance: 3,
  },
  sailing: {
    emoji: '⛵', windMode: 'range',
    rain_prob_ideal_max: 20, rain_prob_tolerance: 15,
    rain_amount_ideal_max: 0.3, rain_amount_tolerance: 0.5,
    wind_ideal_min: 10, wind_ideal_max: 25, wind_tolerance: 10,
    temp_ideal_min: 10, temp_ideal_max: 28, temp_tolerance: 5,
  },
  football: {
    emoji: '⚽', windMode: 'max',
    rain_prob_ideal_max: 30, rain_prob_tolerance: 20,
    rain_amount_ideal_max: 1, rain_amount_tolerance: 1,
    wind_ideal_max: 30, wind_tolerance: 10,
    temp_ideal_min: 5, temp_ideal_max: 28, temp_tolerance: 3,
  },
  bbq: {
    emoji: '🍖', windMode: 'max',
    rain_prob_ideal_max: 10, rain_prob_tolerance: 10,
    rain_amount_ideal_max: 0.1, rain_amount_tolerance: 0.3,
    wind_ideal_max: 25, wind_tolerance: 10,
    temp_ideal_min: 18, temp_ideal_max: 32, temp_tolerance: 3,
  },
};

const ACTIVITY_KEYS = Object.keys(ACTIVITY_PRESETS);
const OVERRIDE_KEYS = [
  'rain_prob_ideal_max', 'rain_prob_tolerance',
  'rain_amount_ideal_max', 'rain_amount_tolerance',
  'wind_ideal_min', 'wind_ideal_max', 'wind_tolerance',
  'temp_ideal_min', 'temp_ideal_max', 'temp_tolerance',
];


/* ------------------------------------------------------------------ *
 *  Helpers
 * ------------------------------------------------------------------ */
function lutarymLang(hass) {
  const raw = (hass && hass.language) || (typeof navigator !== 'undefined' ? navigator.language : 'en') || 'en';
  const short = raw.toLowerCase().slice(0, 2);
  return I18N[short] ? short : 'en';
}

function t(hass, key, vars) {
  const dict = I18N[lutarymLang(hass)] || I18N.en;
  let str = dict[key] ?? I18N.en[key] ?? key;
  if (vars) Object.keys(vars).forEach((k) => { str = str.replace(`{${k}}`, vars[k]); });
  return str;
}

function activityInfo(hass, activity) {
  const dict = ACTIVITY_I18N[lutarymLang(hass)] || ACTIVITY_I18N.en;
  return dict[activity] ?? ACTIVITY_I18N.en[activity];
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const frac = (v, [lo, hi]) => clamp((v - lo) / (hi - lo), 0, 1);
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const prefersReducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function numberFormat(hass, digits) {
  const locale = { de: 'de-DE', fr: 'fr-FR', ja: 'ja-JP' }[lutarymLang(hass)] || 'en-US';
  return new Intl.NumberFormat(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

function rateMax(value, idealMax, toleranceMax) {
  if (value <= idealMax) return 'ok';
  if (value <= toleranceMax) return 'warn';
  return 'bad';
}

function rateRange(value, idealMin, idealMax, toleranceMin, toleranceMax) {
  if (value >= idealMin && value <= idealMax) return 'ok';
  if (value >= toleranceMin && value <= toleranceMax) return 'warn';
  return 'bad';
}

/** Local calendar date the card looks at: today, or tomorrow after 18:00. */
function targetDate(now = new Date()) {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (now.getHours() >= WINDOW_END) d.setDate(d.getDate() + 1);
  return d;
}

function isoDate(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Extracts the hours of the target day inside the 06:00-18:00 window. */
function dayHours(hourly, date) {
  if (!hourly || !Array.isArray(hourly.time)) return null;
  const prefix = isoDate(date);
  const out = [];
  hourly.time.forEach((time, i) => {
    if (!time.startsWith(prefix)) return;
    const hour = parseInt(time.slice(11, 13), 10);
    if (hour < WINDOW_START || hour > WINDOW_END) return;
    out.push({
      temp: hourly.temperature_2m?.[i],
      rainProb: hourly.precipitation_probability?.[i],
      rain: hourly.precipitation?.[i],
      wind: hourly.wind_speed_10m?.[i],
    });
  });
  return out.length ? out : null;
}

const maxOf = (arr) => (arr.length ? Math.max(...arr) : null);
const minOf = (arr) => (arr.length ? Math.min(...arr) : null);
const pick = (hours, key) => hours.map((h) => h[key]).filter(isNum);

/**
 * Rates the day. Same rules as before:
 *  - rain is fine if probability OR amount is in the ideal range
 *  - wind uses the daily maximum, or the average in range mode
 *  - temperature uses the daily minimum
 */
function evaluate(hours, c) {
  const probs = pick(hours, 'rainProb');
  const rains = pick(hours, 'rain');
  const winds = pick(hours, 'wind');
  const temps = pick(hours, 'temp');
  if (!rains.length || !winds.length || !temps.length) return null;

  const m = {
    rainProb: maxOf(probs),
    rainAmount: maxOf(rains),
    windMin: minOf(winds),
    windMax: maxOf(winds),
    windAvg: winds.reduce((a, b) => a + b, 0) / winds.length,
    tempMin: minOf(temps),
    tempMax: maxOf(temps),
  };

  const amountRating = rateMax(m.rainAmount, c.rain_amount_ideal_max, c.rain_amount_ideal_max + c.rain_amount_tolerance);
  let rain = amountRating;
  if (isNum(m.rainProb)) {
    const probRating = rateMax(m.rainProb, c.rain_prob_ideal_max, c.rain_prob_ideal_max + c.rain_prob_tolerance);
    if (probRating === 'ok' || amountRating === 'ok') rain = 'ok';
    else if (probRating === 'bad' && amountRating === 'bad') rain = 'bad';
    else rain = 'warn';
  }

  const wind = c.wind_mode === 'range'
    ? rateRange(m.windAvg, c.wind_ideal_min, c.wind_ideal_max,
      c.wind_ideal_min - c.wind_tolerance, c.wind_ideal_max + c.wind_tolerance)
    : rateMax(m.windMax, c.wind_ideal_max, c.wind_ideal_max + c.wind_tolerance);

  const temp = rateRange(m.tempMin, c.temp_ideal_min, c.temp_ideal_max,
    c.temp_ideal_min - c.temp_tolerance, c.temp_ideal_max + c.temp_tolerance);

  const ratings = [rain, wind, temp];
  const overall = ratings.includes('bad') ? 'nogo' : ratings.includes('warn') ? 'maybe' : 'go';
  return { m, rating: { rain, wind, temp }, overall };
}

/* ------------------------------------------------------------------ *
 *  Colours (Lutarym palette)
 * ------------------------------------------------------------------ */
const COLOR = {
  ok: '#22E07A',
  warn: '#FFC107',
  bad: '#FF5F52',
  neutral: '#7E8CA0',
};
const OVERALL_RATING = { go: 'ok', maybe: 'warn', nogo: 'bad' };

// Forward speed of the scene per verdict: go rides, maybe slowly, nogo stands.
const PACE = { go: 1, maybe: 0.55, nogo: 0 };

/* ------------------------------------------------------------------ *
 *  Scene geometry (SVG units)
 * ------------------------------------------------------------------ */
const SC = {
  W: 600,
  H: 270,
  HORIZON: 196,
  ROAD_Y: 222,
  ROAD_H: 30,
  RAIN_POOL: 90,
  SPLASH_POOL: 24,
  STREAKS: 7,
};

function hexRgb(c) {
  const n = parseInt(c.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function mix(a, b, f) {
  const A = hexRgb(a);
  const B = hexRgb(b);
  const k = Math.min(1, Math.max(0, f));
  return `#${A.map((v, i) => Math.round(v + (B[i] - v) * k).toString(16).padStart(2, '0')).join('')}`;
}

const rnd = (lo, hi) => lo + Math.random() * (hi - lo);
const wrap = (v, lo, hi) => lo + ((((v - lo) % (hi - lo)) + (hi - lo)) % (hi - lo));

/**
 * Two bone inverse kinematics: the joint between a and b for bone lengths
 * l1 and l2. side = 1 or -1 picks on which side the joint bends.
 */
function ik(a, b, l1, l2, side) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const d = Math.min(l1 + l2 - 0.01, Math.max(Math.abs(l1 - l2) + 0.01, Math.hypot(dx, dy)));
  const base = Math.atan2(dy, dx);
  const ang = Math.acos((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d));
  const w = base - side * ang;
  return [a[0] + Math.cos(w) * l1, a[1] + Math.sin(w) * l1];
}

const pt = (p) => `${p[0].toFixed(2)} ${p[1].toFixed(2)}`;

/** Ground silhouette that repeats every 600 units, drawn over 1200. */
function hillPath(base, waves) {
  let d = `M0 ${SC.H}`;
  for (let x = 0; x <= 1200; x += 10) {
    let y = base;
    waves.forEach(([amp, k, phase]) => { y += amp * Math.sin((2 * Math.PI * k * x) / 600 + phase); });
    d += ` L${x} ${y.toFixed(2)}`;
  }
  return `${d} L1200 ${SC.H} Z`;
}

/**
 * Translates the forecast numbers into what the scene shows.
 *  cloud  0..1  sky cover, from rain probability and amount
 *  rain   0..1  precipitation intensity, from the amount
 *  snow         precipitation falls as snow at or below freezing
 *  wind         km/h, drives clouds, trees, rain slant and gust lines
 *  hot / cold   0..1, sky tint, sun size, breath clouds
 */
function weatherLook(m) {
  if (!m) return { cloud: 0.3, rain: 0, snow: false, wind: 6, hot: 0, cold: 0 };
  const prob = isNum(m.rainProb) ? m.rainProb / 100 : null;
  const amount = m.rainAmount || 0;
  let rain = 0;
  if (amount >= 0.05) rain = clamp(0.2 + amount / 3, 0, 1);
  else if (prob !== null && prob >= 0.5) rain = 0.08;
  return {
    cloud: clamp(Math.max(prob ?? 0, amount / 1.5, 0.08), 0, 1),
    rain,
    snow: m.tempMin <= 0.5,
    wind: m.windMax,
    hot: clamp((m.tempMax - 22) / 10, 0, 1),
    cold: clamp((6 - m.tempMin) / 10, 0, 1),
  };
}

/* ------------------------------------------------------------------ *
 *  Figures, one per activity.
 *  env       which landscape the figure needs (see svg() of the scene)
 *  anchor    where the figure's origin sits in the scene
 *  scale     size of the figure
 *  speed     forward speed (or animation tempo) at full pace
 *  mouth     where breath clouds start, in figure units
 *  shadow    [x offset, radius] of the ground shadow, or null
 *  build()   SVG of the figure around its origin
 *  update()  moves the parts every frame
 *            c = { dist, t, dt, pace, look, v }
 * ------------------------------------------------------------------ */
const SKIN = '#E6BE9A';
const SKIN_FAR = '#B8937A';
const DARK = '#1B2230';
const DARK_FAR = '#121821';

const deg = (r) => (r * 180) / Math.PI;
const polar = (p, len, ang) => [p[0] + Math.cos(ang) * len, p[1] + Math.sin(ang) * len];
const lerp = (a, b, f) => a + (b - a) * f;
const lerpPt = (a, b, f) => [lerp(a[0], b[0], f), lerp(a[1], b[1], f)];
const ease = (f) => f * f * (3 - 2 * f);

function line(el, id, ...pts) {
  el(id).setAttribute('d', `M${pts.map(pt).join(' L')}`);
}

/** Interpolates between key poses: keys = [[time, value], ...] sorted. */
function keyed(keys, time, mixFn) {
  if (time <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i += 1) {
    if (time <= keys[i][0]) {
      const f = ease((time - keys[i - 1][0]) / (keys[i][0] - keys[i - 1][0]));
      return mixFn(keys[i - 1][1], keys[i][1], f);
    }
  }
  return keys[keys.length - 1][1];
}

/* ------------------------------------------------------------------ *
 *  Gait: walking and running from joint angle curves, as measured in
 *  human gait analysis. Phase 0 is heel strike of the near leg.
 *    hip   thigh angle from vertical, positive = forward
 *    knee  knee flexion, 0 = straight
 *    foot  sole angle, positive = toes down
 *  The hip height follows from the foot on the ground, so the body rises
 *  over the straight stance leg and dips when both feet touch. A planted
 *  foot never slides: the stride sets the step rate.
 * ------------------------------------------------------------------ */
const LEG = { thigh: 21.5, shin: 21.5, ankle: 3, heel: 3, toe: 8.5, torso: 24 };
const STAND_HIP = LEG.thigh + LEG.shin + LEG.ankle - 0.4;

/** Smooth periodic interpolation through [phase, value] keys. */
function curve(keys, p) {
  const q = ((p % 1) + 1) % 1;
  for (let i = 1; i < keys.length; i += 1) {
    if (q <= keys[i][0]) {
      const a = keys[i - 1];
      const b = keys[i];
      const f = (q - a[0]) / (b[0] - a[0] || 1);
      return a[1] + (b[1] - a[1]) * (0.5 - 0.5 * Math.cos(f * Math.PI));
    }
  }
  return keys[keys.length - 1][1];
}

const GAITS = {
  walk: {
    stance: 0.6,
    hip: [[0, 22], [0.5, -10], [0.62, -8], [0.88, 25], [1, 22]],
    knee: [[0, 3], [0.14, 16], [0.38, 3], [0.6, 38], [0.72, 62], [0.86, 28], [0.96, 2], [1, 3]],
    foot: [[0, -14], [0.08, 0], [0.42, 0], [0.6, 26], [0.7, 14], [0.86, -2], [0.96, -12], [1, -14]],
    bump: 0,
    lean: 3,
    hipMean: 7,
    arm: { swing: 17, elbow: 12, extra: 12 },
  },
  run: {
    stance: 0.36,
    hip: [[0, 30], [0.34, -14], [0.44, -16], [0.7, 30], [0.86, 40], [1, 30]],
    knee: [[0, 16], [0.12, 38], [0.32, 20], [0.45, 60], [0.62, 118], [0.78, 80], [0.92, 22], [1, 16]],
    foot: [[0, -6], [0.07, 0], [0.24, 4], [0.38, 34], [0.58, 42], [0.78, 10], [0.93, -8], [1, -6]],
    bump: 3.2,
    lean: 9,
    hipMean: 10,
    arm: { swing: 34, elbow: 88, extra: 14 },
  },
};

function rot(v, a) {
  const r = (a * Math.PI) / 180;
  return [v[0] * Math.cos(r) - v[1] * Math.sin(r), v[0] * Math.sin(r) + v[1] * Math.cos(r)];
}

/** One leg relative to the hip at (0, 0); amp scales the motion. */
function legFK(g, p, amp) {
  const th = curve(g.hip, p) * amp;
  const kn = curve(g.knee, p) * (0.25 + 0.75 * amp);
  const ft = curve(g.foot, p) * amp;
  const t1 = (th * Math.PI) / 180;
  const t2 = ((th - kn) * Math.PI) / 180;
  const knee = [Math.sin(t1) * LEG.thigh, Math.cos(t1) * LEG.thigh];
  const ankle = [knee[0] + Math.sin(t2) * LEG.shin, knee[1] + Math.cos(t2) * LEG.shin];
  const h = rot([-LEG.heel, LEG.ankle], ft);
  const tt = rot([LEG.toe, LEG.ankle], ft);
  const heel = [ankle[0] + h[0], ankle[1] + h[1]];
  const toe = [ankle[0] + tt[0], ankle[1] + tt[1]];
  return { knee, ankle, foot: ft, low: Math.max(heel[1], toe[1]), heelX: heel[0] };
}

/** How far the body travels in one full cycle, from the planted foot. */
function strideOf(g, amp) {
  const a = legFK(g, 0, amp);
  const b = legFK(g, g.stance, amp);
  return Math.max(4, (a.ankle[0] - b.ankle[0]) / g.stance);
}

/**
 * Pose for a phase. Returns hip height above the ground and both legs,
 * relative to the hip. In flight (running) the hip follows an arc between
 * take off and landing.
 */
function gaitFrame(g, p, amp) {
  const L = [legFK(g, p, amp), legFK(g, p + 0.5, amp)];
  const inStance = (q) => (((q % 1) + 1) % 1) < g.stance;
  const stanceLow = [];
  if (inStance(p)) stanceLow.push(L[0].low);
  if (inStance(p + 0.5)) stanceLow.push(L[1].low);
  let hipH;
  if (stanceLow.length) {
    hipH = Math.max(...stanceLow);
  } else {
    // Flight: from toe off of one leg to the landing of the other.
    const qq = (((p % 0.5) + 0.5) % 0.5);
    const f = clamp((qq - g.stance) / (0.5 - g.stance), 0, 1);
    hipH = lerp(legFK(g, g.stance, amp).low, legFK(g, 0, amp).low, f) + Math.sin(f * Math.PI) * g.bump * amp;
  }
  return { hipH, legs: L };
}

/**
 * Builds a full person pose (in figure units, ground at y = 0) from a gait
 * phase. w blends between standing (0) and the gait (1).
 */
function gaitPose(g, p, amp, w, extraLean = 0) {
  const stand = { hipH: STAND_HIP, legs: null };
  const fr = gaitFrame(g, p, amp);
  const hipH = lerp(stand.hipH, fr.hipH, w);
  const hip = [0, -hipH];
  const P = { hip };
  const leg = (i, standX) => {
    const l = fr.legs[i];
    const sk = [standX * 0.4, LEG.thigh - 0.2];
    const sa = [standX, LEG.thigh + LEG.shin - 0.4];
    const knee = lerpPt(sk, l.knee, w);
    const ankle = lerpPt(sa, l.ankle, w);
    return { knee: [knee[0], knee[1] - hipH], ankle: [ankle[0], ankle[1] - hipH], foot: l.foot * w };
  };
  const a = leg(0, 3);
  const b = leg(1, -3);
  P.knee = a.knee; P.ankle = a.ankle; P.footAng = a.foot;
  P.knee2 = b.knee; P.ankle2 = b.ankle; P.footAng2 = b.foot;
  P.foot = [a.ankle[0], a.ankle[1] + LEG.ankle];
  P.foot2 = [b.ankle[0], b.ankle[1] + LEG.ankle];

  const lean = (g.lean * w + extraLean) * (Math.PI / 180);
  // Torso pivots a little over the stance leg.
  P.shoulder = [hip[0] + Math.sin(lean) * LEG.torso, hip[1] - Math.cos(lean) * LEG.torso];
  P.head = [P.shoulder[0] + Math.sin(lean) * 10 + 3.2, P.shoulder[1] - Math.cos(lean) * 10.5];

  // Arms swing against the legs; elbows bend more on the forward swing.
  const arm = (q) => {
    const fwd = (curve(g.hip, q + 0.5) - g.hipMean) / 30;   // swings with the opposite leg
    const ang = g.arm.swing * fwd * amp * w;
    const flex = lerp(10, g.arm.elbow, w) + Math.max(0, ang) * (g.arm.extra / 20);
    const e = [P.shoulder[0] + Math.sin((ang * Math.PI) / 180) * 14, P.shoulder[1] + Math.cos((ang * Math.PI) / 180) * 14];
    const fa = ((ang + flex) * Math.PI) / 180;
    return [e, [e[0] + Math.sin(fa) * 13, e[1] + Math.cos(fa) * 13]];
  };
  [P.elbow, P.hand] = arm(p);
  [P.elbow2, P.hand2] = arm(p + 0.5);
  return P;
}

/** Standing pose with straight legs. */
function standPose(lean = 0) {
  return gaitPose(GAITS.walk, 0, 0.0001, 0, lean);
}

/** Knee for a person whose foot stands at a given point (ground contact). */
function legTo(hip, foot) {
  return ik(hip, [foot[0], foot[1] - LEG.ankle], LEG.thigh, LEG.shin, 1);
}

/* ------------------------------------------------------------------ *
 *  People, seen from the side and facing right.
 *  Limbs are tapered shapes, not lines: thighs wider at the hip, calves
 *  narrowing to the ankle, hands and shoes, a face in profile with nose,
 *  eye, brow, ear and hair. Far limbs are a shade darker.
 * ------------------------------------------------------------------ */
const PERSON = {};

/** Tapered limb from a (radius ra) to b (radius rb), rounded at both ends. */
function capsule(a, b, ra, rb) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const L = Math.hypot(dx, dy) || 0.001;
  const nx = -dy / L;
  const ny = dx / L;
  const p1 = [a[0] + nx * ra, a[1] + ny * ra];
  const p2 = [b[0] + nx * rb, b[1] + ny * rb];
  const p3 = [b[0] - nx * rb, b[1] - ny * rb];
  const p4 = [a[0] - nx * ra, a[1] - ny * ra];
  return `M${pt(p1)} L${pt(p2)} A${rb} ${rb} 0 0 0 ${pt(p3)} L${pt(p4)} A${ra} ${ra} 0 0 0 ${pt(p1)} Z`;
}

/** Body from hip to shoulder: straight back, chest and belly in front. */
function torsoPath(hip, sh, o) {
  const dx = sh[0] - hip[0];
  const dy = sh[1] - hip[1];
  const L = Math.hypot(dx, dy) || 0.001;
  const u = [dx / L, dy / L];
  const f = [-u[1], u[0]];          // front
  const at = (k, side, w) => [hip[0] + u[0] * L * k + f[0] * side * w, hip[1] + u[1] * L * k + f[1] * side * w];
  const wh = 6.6;
  const ws = 6.2;
  const belly = o.belly || 0;
  return `M${pt(at(0, -1, wh))}`
    + ` C${pt(at(0.35, -1, wh + 0.4))} ${pt(at(0.75, -1, ws + 1.2))} ${pt(at(1, -1, ws))}`
    + ` A${ws} ${ws} 0 0 1 ${pt(at(1, 1, ws))}`
    + ` C${pt(at(0.78, 1, ws + 2.2))} ${pt(at(0.4, 1, wh + 0.6 + belly))} ${pt(at(0, 1, wh))}`
    + ` A${wh} ${wh} 0 0 1 ${pt(at(0, -1, wh))} Z`;
}

/** Apron over chest and thighs. */
function apronPath(hip, sh) {
  const dx = sh[0] - hip[0];
  const dy = sh[1] - hip[1];
  const L = Math.hypot(dx, dy) || 0.001;
  const u = [dx / L, dy / L];
  const f = [-u[1], u[0]];
  const at = (k, w, down = 0) => [hip[0] + u[0] * L * k + f[0] * w - u[0] * down, hip[1] + u[1] * L * k + f[1] * w - u[1] * down];
  return `M${pt(at(0.82, 2))} L${pt(at(0.82, 7.4))} C${pt(at(0.5, 9.2))} ${pt(at(0.1, 8.8))} ${pt(at(0, 9, 12))}`
    + ` L${pt(at(0, 5.5, 22))} L${pt(at(0, -1.5, 21))} L${pt(at(0.3, 0.5))} Z`;
}

const SHOE = 'M-3 -4.5 C-3.2 -7 1.5 -7.2 2.6 -5.6 L8.6 -3.6 C10.2 -3 10.4 -0.4 8.8 0 L-2.6 0 C-3.8 0 -3.6 -2.4 -3 -4.5 Z';

/**
 * o: shirt, pants, shoes, skin parts, hair, hat, arm [upper, fore],
 *    longSleeves, longPants, apron, belly, extra (held item, drawn
 *    between body and near arm).
 */
function personSvg(p, o) {
  PERSON[p] = o;
  const far = (c) => mix(c, '#0B1017', 0.32);
  const path = (id, fill) => `<path id="${p}${id}" fill="${fill}"/>`;
  const upper = o.shirt;
  const lower = o.longSleeves ? o.shirt : SKIN;
  const shin = o.longPants ? o.pants : (o.leg || SKIN);
  const hair = o.hair || '#4A3426';
  const hat = o.hat || `<path d="M-7.6 1 C-8.4 -6 -4 -9.8 1 -9.4 C5.6 -9.1 8 -6.4 7.7 -3.4 C5 -5.6 1.6 -5.4 -1.2 -4.4 C-2.6 -2.2 -3.4 1 -4.2 3.4 C-6 3.6 -7.4 2.8 -7.6 1 Z" fill="${hair}"/>`;
  return `
    <g id="${p}far">
      ${path('ua2', far(upper))}${path('la2', far(lower))}<circle id="${p}hd2" r="2.5" fill="${SKIN_FAR}"/>
      ${path('th2', far(o.pants))}${path('sh2', far(shin))}<path id="${p}fo2" d="${SHOE}" fill="${far(o.shoes)}"/>
    </g>
    ${o.mid || ''}
    ${path('torso', o.shirt)}
    <path id="${p}hl" fill="none" stroke="#FFFFFF" stroke-opacity="0.12" stroke-width="2.2" stroke-linecap="round"/>
    ${o.apron ? path('apron', o.apron) : ''}
    ${path('neck', SKIN)}
    <g id="${p}head">
      <ellipse cx="-0.3" cy="-0.6" rx="7.4" ry="7.9" fill="${SKIN}"/>
      <ellipse cx="3.6" cy="4.6" rx="4.4" ry="2.8" fill="${SKIN}"/>
      <path d="M6.6 -2 L9.4 1.6 L6.4 2.6 Z" fill="${SKIN}"/>
      <ellipse cx="-1.4" cy="0.6" rx="1.6" ry="2.3" fill="${SKIN_FAR}"/>
      <ellipse cx="4.6" cy="-1.2" rx="0.85" ry="1.1" fill="#0B1017"/>
      <path d="M3.1 -3.6 L6.3 -3.2" stroke="${hair}" stroke-width="1" stroke-linecap="round"/>
      <path id="${p}mouth" d="M5 4.6 Q6.2 4.9 7.2 4.3" stroke="#8A4A3A" stroke-width="0.8" fill="none" stroke-linecap="round"/>
      <circle class="cheek" cx="3.4" cy="2.4" r="2.2" fill="#FF5F52" opacity="0"/>
      ${hat}
    </g>
    ${path('th', o.pants)}${path('sh', shin)}<path id="${p}fo" d="${SHOE}" fill="${o.shoes}"/>
    ${o.skirt ? path('skirt', o.skirt) : ''}
    ${o.extra || ''}
    ${path('ua', upper)}${path('la', lower)}<circle id="${p}hd" r="2.6" fill="${SKIN}"/>`;
}

/** Writes a pose computed by the figure into the person's shapes. */
function setPerson(el, p, P) {
  const o = PERSON[p] || {};
  el(`${p}torso`).setAttribute('d', torsoPath(P.hip, P.shoulder, o));
  el(`${p}hl`).setAttribute('d', `M${pt(lerpPt(P.hip, P.shoulder, 0.25))} L${pt(lerpPt(P.hip, P.shoulder, 0.85))}`);
  el(`${p}hl`).setAttribute('transform', 'translate(-3.5 0)');
  if (o.apron) el(`${p}apron`).setAttribute('d', apronPath(P.hip, P.shoulder));
  el(`${p}neck`).setAttribute('d', capsule(lerpPt(P.shoulder, P.head, 0.1), lerpPt(P.shoulder, P.head, 0.75), 2.7, 2.5));
  el(`${p}head`).setAttribute('transform', `translate(${pt(P.head)}) rotate(${(P.headTilt || 0).toFixed(2)})`);

  const leg = (sfx, foot, knee, ankleIn, angIn) => {
    const ankle = ankleIn || [foot[0], foot[1] - 3];
    el(`${p}th${sfx}`).setAttribute('d', capsule(P.hip, knee, 5.6, 4));
    el(`${p}sh${sfx}`).setAttribute('d', capsule(knee, ankle, 3.9, 2.4));
    // Shoe: flat on the ground, heel rises behind the body, toe points
    // down while the foot swings.
    let ang = angIn;
    if (ang === undefined) {
      const lift = -foot[1];
      ang = 0;
      if (lift > 0.6) ang = clamp(deg(Math.atan2(ankle[1] - knee[1], ankle[0] - knee[0])) - 90, -30, 55) * 0.6 + lift * 1.6;
    }
    el(`${p}fo${sfx}`).setAttribute('transform', `translate(${pt(ankle)}) rotate(${ang.toFixed(2)}) translate(0 3)`);
  };
  leg('2', P.foot2, P.knee2, P.ankle2, P.footAng2);
  leg('', P.foot, P.knee, P.ankle, P.footAng);

  const arm = (sfx, elbow, hand) => {
    el(`${p}ua${sfx}`).setAttribute('d', capsule(P.shoulder, elbow, 3.4, 2.7));
    el(`${p}la${sfx}`).setAttribute('d', capsule(elbow, hand, 2.7, 2.1));
    el(`${p}hd${sfx}`).setAttribute('cx', hand[0].toFixed(2));
    el(`${p}hd${sfx}`).setAttribute('cy', hand[1].toFixed(2));
  };
  arm('2', P.elbow2, P.hand2);
  arm('', P.elbow, P.hand);
  if (o.skirt) {
    // Skirt from the waist to just above the knees, flaring with the legs.
    const waist = lerpPt(P.hip, P.shoulder, 0.3);
    const kA = lerpPt(P.hip, P.knee, 0.85);
    const kB = lerpPt(P.hip, P.knee2, 0.85);
    const front = Math.max(kA[0], kB[0]) + 6;
    const back = Math.min(kA[0], kB[0]) - 6;
    const hemY = Math.max(kA[1], kB[1]);
    el(`${p}skirt`).setAttribute('d', `M${pt([waist[0] - 6.4, waist[1]])} L${pt([waist[0] + 6.6, waist[1]])}`
      + ` Q${pt([front - 1, (waist[1] + hemY) / 2])} ${pt([front, hemY])}`
      + ` Q${pt([(front + back) / 2, hemY + 2.4])} ${pt([back, hemY])}`
      + ` Q${pt([back + 1, (waist[1] + hemY) / 2])} ${pt([waist[0] - 6.4, waist[1]])} Z`);
  }
}


/* ------------------------------------------------------------------ *
 *  Reactions to unsuitable weather.
 *  mood = { cold, hot, wind, rain, calm }, each 0 (fine), 0.5 (borderline)
 *  or 1 (unsuitable). Poses are used at 1 while the figure stands, and
 *  blend in and out smoothly. Only the body moves, never the bike or boat.
 * ------------------------------------------------------------------ */
function rotAround(p, c, degrees) {
  const a = (degrees * Math.PI) / 180;
  const dx = p[0] - c[0];
  const dy = p[1] - c[1];
  return [c[0] + dx * Math.cos(a) - dy * Math.sin(a), c[1] + dx * Math.sin(a) + dy * Math.cos(a)];
}

/** The reason that shapes the pose; rain first, it is the most visible. */
function moodReason(mood) {
  if (!mood) return null;
  return ['rain', 'cold', 'wind', 'hot'].find((k) => mood[k] >= 1) || null;
}

/** Slow, irregular motion in about -1..1, used for gusts and sway. */
function wobble(t, seed = 0) {
  return (Math.sin(t * 1.3 + seed) + 0.6 * Math.sin(t * 2.7 + seed * 1.9) + 0.35 * Math.sin(t * 4.9 + seed * 0.6)) / 1.95;
}

/** Fine, uneven shivering in about -1..1. */
function tremor(t, seed = 0) {
  return 0.55 * Math.sin(t * 47 + seed) + 0.3 * Math.sin(t * 61 + seed * 2.3) + 0.15 * Math.sin(t * 83 + seed * 0.4);
}

/** Leans the upper body around the hip (positive = forward, into the wind). */
function leanPose(P, degrees) {
  ['shoulder', 'head', 'elbow', 'hand', 'elbow2', 'hand2'].forEach((k) => {
    if (P[k]) P[k] = rotAround(P[k], P.hip, degrees);
  });
}

/** Fades a reaction in and out over about half a second. */
function moodBlend(fig, c, active) {
  const reason = active ? moodReason(c.mood) : null;
  if (reason) fig.moodLast = reason;
  fig.moodW = lerp(fig.moodW || 0, reason ? 1 : 0, Math.min(1, c.dt * 2.2));
  if (fig.moodW < 0.01 && !reason) fig.moodLast = null;
  return { reason: fig.moodLast || null, w: ease(clamp(fig.moodW, 0, 1)) };
}

/**
 * Pose for a reason, built from a copy of the normal pose.
 *   o.arm            [upper arm, forearm] lengths, elbows follow by IK
 *   o.keepNear/Far   that arm holds something (umbrella, handlebar)
 *   o.standing       the feet may step on the spot
 *   o.handsToMouth   blow into the hands instead of rubbing the arms
 *   o.umbrella       the near hand holds an umbrella
 */
function reactionPose(P0, reason, t, o) {
  const P = { ...P0 };
  const [ua, fa] = o.arm;
  const setNear = (hand, side) => {
    if (o.keepNear) return;
    P.hand = hand;
    P.elbow = ik(P.shoulder, hand, ua, fa, side);
  };
  const setFar = (hand, side) => {
    if (o.keepFar) return;
    P.hand2 = hand;
    P.elbow2 = ik(P.shoulder, hand, ua, fa, side);
  };
  const step = (amp, rate) => {
    if (!o.standing) return;
    P.foot = [P.foot[0], P.foot[1] - Math.max(0, Math.sin(t * rate)) * amp];
    P.foot2 = [P.foot2[0], P.foot2[1] - Math.max(0, -Math.sin(t * rate)) * amp];
  };
  P.lean = 0;
  P.headTilt = P0.headTilt || 0;

  if (reason === 'cold') {
    // Shoulders drawn up, head sunk in, the upper body shivers finely.
    const tr = tremor(t) * 0.45;
    const tr2 = tremor(t, 2) * 0.4;
    P.lean = 4;
    P.shoulder = [P.shoulder[0] + tr, P.shoulder[1] - 1.2 + tr2];
    P.head = [P.head[0] - 0.4 + tr * 0.6, P.head[1] + 1.8 + tr2 * 0.6];
    P.headTilt = 9;
    const sh = P.shoulder;
    const hd = P.head;
    if (o.handsToMouth) {
      // Rubs the hands in front of the mouth and breathes into them.
      const rub = Math.sin(t * 13) * 0.9;
      setNear([hd[0] + 7.5 + rub, hd[1] + 5.5], -1);
      setFar([hd[0] + 6.2 - rub, hd[1] + 6.5], -1);
    } else {
      // Arms crossed, rubbing the upper arms, stepping from foot to foot.
      const rub = Math.sin(t * 5.6) * 2.6;
      setNear([sh[0] - 2.5 + tr, sh[1] + 6 + rub], 1);
      setFar([sh[0] + 3.5 + tr2, sh[1] + 7 - rub], 1);
      step(1.8, 4.2);
    }
  } else if (reason === 'rain') {
    // Head down, shoulders up, hands held over the head like a roof.
    P.head = [P.head[0] + 1, P.head[1] + 2.2];
    P.headTilt = 14;
    const sh = P.shoulder;
    const hd = P.head;
    if (o.umbrella) {
      setFar([sh[0] + 4, sh[1] + 9], 1);
    } else {
      P.lean = 6;
      setNear([hd[0] + 3, hd[1] - 7.5], -1);
      setFar([hd[0] - 4, hd[1] - 8], 1);
    }
    step(2.2, 7);
  } else if (reason === 'wind') {
    // Leans into the gusts, shields the eyes, wide stance.
    const g = 0.5 + 0.5 * wobble(t * 1.1, 1);
    P.lean = 5 + 7 * g;
    P.headTilt = 11;
    const sh = P.shoulder;
    const hd = P.head;
    setNear([hd[0] + 8.5, hd[1] - 0.5 + wobble(t * 3, 4) * 0.8], -1);
    setFar([sh[0] - 10 - 4 * g, sh[1] + 21], 1);
    if (o.standing) {
      P.foot = [P.foot[0] + 5, P.foot[1]];
      P.foot2 = [P.foot2[0] - 6, P.foot2[1]];
    }
  } else if (reason === 'hot') {
    // Heavy breathing, wipes the forehead once, then fans some air.
    const breathe = Math.sin(t * 2.4) * 0.6;
    P.lean = 2;
    P.shoulder = [P.shoulder[0], P.shoulder[1] + 1 + breathe];
    P.head = [P.head[0], P.head[1] + 1.2 + breathe];
    P.headTilt = 6;
    const sh = P.shoulder;
    const hd = P.head;
    const tau = t % 5;
    const fan = tau > 2.2 ? Math.sin((tau - 2.2) * 12) * 3.2 : 0;
    const hand = keyed([
      [0, [hd[0] + 11, hd[1] + 7]],
      [0.7, [hd[0] + 8, hd[1] - 4]],
      [1.5, [hd[0] - 2.5, hd[1] - 5]],
      [2.2, [hd[0] + 11, hd[1] + 6]],
      [5, [hd[0] + 11, hd[1] + 7]],
    ], tau, lerpPt);
    setNear([hand[0], hand[1] + fan], -1);
    setFar([sh[0] + 1.5, sh[1] + 25], -1);
  }
  if (P.lean) leanPose(P, P.lean);
  return P;
}

/** Mixes the reaction pose R into the normal pose P by weight w. */
function blendPose(P, R, w, legs) {
  ['shoulder', 'head', 'elbow', 'hand', 'elbow2', 'hand2', 'foot', 'foot2'].forEach((k) => {
    if (R[k] && P[k]) P[k] = lerpPt(P[k], R[k], w);
  });
  P.headTilt = lerp(P.headTilt || 0, R.headTilt || 0, w);
  if (legs) {
    const ank = (f) => [f[0], f[1] - LEG.ankle];
    P.ankle = P.ankle ? lerpPt(P.ankle, ank(R.foot), w) : ank(P.foot);
    P.ankle2 = P.ankle2 ? lerpPt(P.ankle2, ank(R.foot2), w) : ank(P.foot2);
    P.footAng = lerp(P.footAng || 0, 0, w);
    P.footAng2 = lerp(P.footAng2 || 0, 0, w);
    P.knee = ik(P.hip, P.ankle, LEG.thigh, LEG.shin, 1);
    P.knee2 = ik(P.hip, P.ankle2, LEG.thigh, LEG.shin, 1);
  }
}

/** Reaction for a standing person (runner, walker, player, cook). */
function personMood(fig, P, c, o) {
  const { reason, w } = moodBlend(fig, c, c.pace < 0.3);
  fig.moodShown = w;
  if (!reason || w <= 0.001) return;
  blendPose(P, reactionPose(P, reason, c.t, o), w, o.legs);
}

/** Red cheeks when cold or hot. */
function cheeks(root, c) {
  const m = c.mood || {};
  const v = Math.max(m.hot || 0, (m.cold || 0) * 0.7);
  root.querySelectorAll('.cheek').forEach((e) => e.setAttribute('opacity', (v * 0.6).toFixed(2)));
}

function wheelSvg(id, x) {
  const spokes = Array.from({ length: 8 }, (_, i) => {
    const w = (i * Math.PI) / 4;
    return `M0 0 L${(Math.cos(w) * 18).toFixed(2)} ${(Math.sin(w) * 18).toFixed(2)}`;
  }).join(' ');
  return `
    <g transform="translate(${x} 0)">
      <circle r="21" fill="none" stroke="#0B1017" stroke-width="5"/>
      <circle r="18.5" fill="none" stroke="#55657F" stroke-width="1.6"/>
      <path id="${id}" d="${spokes}" stroke="#7E8CA0" stroke-width="0.9"/>
      <circle r="2.6" fill="#C3D0E0"/>
    </g>`;
}

const UMBRELLA = `
  <g id="umb" opacity="0">
    <path d="M0 0 V-32" stroke="#2A3445" stroke-width="2"/>
    <path d="M0 0 q0 5 -4 4.5" stroke="#2A3445" stroke-width="2.2" fill="none" stroke-linecap="round"/>
    <g id="umb-c">
    <path d="M-27 -30 Q-25 -54 0 -56 Q25 -54 27 -30 q-4.5 -4 -9 0 q-4.5 -4 -9 0 q-4.5 -4 -9 0 q-4.5 -4 -9 0 q-4.5 -4 -9 0 q-4.5 -4 -9 0 Z" fill="#FF7A1A"/>
    <path d="M0 -56 Q-9 -46 -9 -30 M0 -56 Q9 -46 9 -30" stroke="#C9601A" stroke-width="1.2" fill="none"/>
    <path d="M0 -56 V-60" stroke="#2A3445" stroke-width="2" stroke-linecap="round"/>
    </g>
  </g>`;

const FIGURES = {
  /* ---------------- Cycling ----------------
   * A ride with changing scenes, about 45 seconds at full pace:
   * cruising (a bird lands on the helmet), a sprint out of the saddle
   * (the bird flies off), a climb, a fast tucked descent, a stop for a
   * drink, a wheelie and an easy ride on.
   * When the weather says no, a little comedy plays instead:
   *   storm  the helmet blows away, then rider and bike fly off; he
   *          pushes the bike back in against the wind
   *   rain   a car drives through the puddle and soaks him; he shakes
   *          himself dry like a dog
   *   cold   an icicle grows on his nose until he sneezes it off
   *   heat   a puddle of sweat grows; he pours his bottle over his head
   */
  bike: {
    env: 'road',
    anchor: [250, 211],
    focus: 265,
    scale: 1.3,
    speed: 150,
    mouth: [37, -70],
    shadow: [6, 60],
    PS: 1.25,
    PLAN: [
      { len: 650, mode: 'seat', v: 1.0, bird: true },
      { len: 520, mode: 'stand', v: 1.6 },
      { len: 320, mode: 'seat', v: 1.05 },
      { len: 820, mode: 'climb', v: 0.5, rise: 62 },
      { len: 200, mode: 'seat', v: 0.75 },
      { len: 820, mode: 'coast', v: 1.85, rise: -62 },
      { len: 380, mode: 'seat', v: 0.95 },
      { len: 0, mode: 'pause', v: 0 },
      { len: 260, mode: 'seat', v: 0.8 },
      { len: 330, mode: 'seat', v: 0.9, wheelie: true },
      { len: 300, mode: 'seat', v: 0.85 },
    ],
    PAUSE: 8.4,
    GAG: { wind: 17, rain: 11, cold: 10, hot: 11 },

    build() {
      const PS = this.PS;
      const bottle = (id) => `
        <g id="${id}">
          <rect x="-3.2" y="-7" width="6.4" height="15" rx="2.2" fill="#22E07A"/>
          <rect x="-3.2" y="-3" width="6.4" height="4" fill="#E8EDF4" opacity="0.85"/>
          <rect x="-2" y="-10" width="4" height="3.4" rx="1" fill="#0B1017"/>
        </g>`;
      const helmet = `<path d="M-8.2 -0.6 C-8.8 -8 -3 -11.6 2 -11 C7 -10.4 9.6 -7.2 9 -3.6 L11.4 -3 L8.6 -2 C3 -3.4 -3 -2.2 -8.2 -0.6 Z" fill="#FFC107"/>
        <path d="M-5 -6 L-1 -9.6 M0 -5.4 L3.4 -9.6 M4.2 -5 L6.6 -8.2" stroke="#B88A00" stroke-width="0.9" stroke-linecap="round"/>`;
      const bike = `
        <path id="f-crank2" stroke="#7E8CA0" stroke-width="3" stroke-linecap="round"/>
        <circle id="f-ped2" r="2" fill="#55657F"/>
        ${wheelSvg('f-spk-r', -30)}
        ${wheelSvg('f-spk-f', 38)}
        <path d="M-30 0 L0 4 L-8 -34 Z M-8 -34 L30 -31 M0 4 L33 -22 M30 -31 L33 -22 L38 0"
          fill="none" stroke="#FF7A1A" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"/>
        <path id="frost-frame" d="M-30 0 L0 4 L-8 -34 Z M-8 -34 L30 -31 M0 4 L33 -22" fill="none" stroke="#E6F4FF" stroke-width="1.6" stroke-dasharray="2 3" opacity="0"/>
        <path d="M-30 0 L0 4" stroke="#55657F" stroke-width="1.4" transform="translate(0 2.5)"/>
        <path d="M-8 -34 L-9 -39 M30 -31 L32 -38 H37" fill="none" stroke="#A9B8C9" stroke-width="2.6" stroke-linecap="round"/>
        <path d="M37 -38 q6.5 0 5.5 6.5 q-0.8 4 -4.6 3.6" fill="none" stroke="#C3D0E0" stroke-width="2.6" stroke-linecap="round"/>
        <path d="M-17 -40.5 H-3" stroke="#0B1017" stroke-width="4" stroke-linecap="round"/>
        <path d="M10 -4 L20 -12 M12 -1 L22 -9" stroke="#55657F" stroke-width="1.2"/>
        <g transform="translate(16 -8) rotate(52)">${bottle('bottle-c')}</g>
        <circle cx="0" cy="4" r="6" fill="none" stroke="#7E8CA0" stroke-width="2"/>
        <path id="f-crank" stroke="#C3D0E0" stroke-width="3" stroke-linecap="round"/>
        <circle id="f-ped" r="2.2" fill="#A9B8C9"/>`;
      const drops = Array.from({ length: 70 }, (_, i) => `<circle class="wdrop" id="wd${i}" r="1.3"/>`).join('');
      const shards = Array.from({ length: 5 }, (_, i) => `<path class="shard" id="sh${i}" d="M0 -2 L1.4 1 L-1.2 1.4 Z"/>`).join('');
      return `
        <ellipse id="puddle" cx="14" cy="21.5" rx="0" ry="3" fill="#7FA6D6" opacity="0.8"/>
        <g id="b-fly">
          <g id="b-shake">
            <g transform="scale(${PS})">
              ${personSvg('b-', {
    shirt: '#3D8BFF', pants: DARK, shoes: '#E8EDF4', hair: '#3A2A20',
    hat: `<path d="M-7.6 1 C-8.4 -6 -4 -9.8 1 -9.4 C5.6 -9.1 8 -6.4 7.7 -3.4 C5 -5.6 1.6 -5.4 -1.2 -4.4 C-2.6 -2.2 -3.4 1 -4.2 3.4 C-6 3.6 -7.4 2.8 -7.6 1 Z" fill="#3A2A20"/>
      <g id="b-helmet">${helmet}</g>
      <path d="M3 -1.8 H8.6" stroke="#0B1017" stroke-width="2" stroke-linecap="round"/>
      <path id="b-icicle" d="M7.8 2 L10.4 2 L9.1 14.5 Z" fill="#DFF3FF" stroke="#A9D4F5" stroke-width="0.4" opacity="0"/>`,
    mid: `<g transform="scale(${(1 / PS).toFixed(4)})">${bike}</g>`,
    extra: `<g transform="scale(${(1 / PS).toFixed(4)})">${bottle('bottle-h')}</g>`,
  })}
            </g>
          </g>
        </g>
        <g id="helmet-fly" opacity="0"><g transform="scale(${PS})">${helmet}</g></g>
        <path id="icicle-fly" d="M-1.3 0 L1.3 0 L0 12.5 Z" fill="#DFF3FF" opacity="0"/>
        <g id="shards">${shards}</g>
        <g id="bird" opacity="0">
          <ellipse cx="0" cy="0" rx="5" ry="3.4" fill="#4A3426"/>
          <circle cx="4.4" cy="-2.4" r="2.4" fill="#4A3426"/>
          <path d="M6.6 -2.6 L9 -1.8 L6.6 -1.2 Z" fill="#FFB020"/>
          <circle cx="5" cy="-3" r="0.6" fill="#F2F6FB"/>
          <path d="M-4.6 -0.6 L-9 -2.6 L-8.4 1 Z" fill="#3A2A20"/>
          <ellipse cx="1" cy="1.2" rx="3" ry="1.8" fill="#D9774A"/>
          <path id="bird-w" d="M-2 -1 L2 -1 L-1 -8 Z" fill="#6B4A36"/>
          <path id="bird-legs" d="M-1 3 V5.6 M1.6 3 V5.6" stroke="#FFB020" stroke-width="0.7"/>
        </g>
        <g id="car" transform="translate(900 0)">
          <path d="M-46 14 V4 Q-44 -2 -34 -3 L-20 -16 Q-16 -19 -8 -19 H18 Q26 -19 32 -12 L40 -4 Q48 -3 48 4 V14 Z" fill="#2A62B8"/>
          <path d="M-17 -13 L-10 -16.5 H2 V-5 H-24 Z M5 -16.5 H17 Q22 -16.5 27 -10 L31 -5 H5 Z" fill="#9CC3F0" opacity="0.8"/>
          <path d="M-46 6 H48" stroke="#1C4A8A" stroke-width="1.4"/>
          <rect x="43" y="-1" width="5" height="3" rx="1" fill="#FFE08A"/>
          <g transform="translate(-28 14)"><circle r="8.5" fill="#0B1017"/><circle r="4" fill="#7E8CA0"/></g>
          <g transform="translate(30 14)"><circle r="8.5" fill="#0B1017"/><circle r="4" fill="#7E8CA0"/></g>
        </g>
        <path id="wave" fill="#9CC3F0" opacity="0"/>
        <g id="wdrops">${drops}</g>
        <g id="sneeze" opacity="0">
          <path d="M0 0 C-2 -16 6 -24 24 -24 C44 -24 52 -16 50 -6 C48 4 34 6 22 4 L12 10 L14 2 C6 0 1 -2 0 0 Z" fill="#F2F6FB"/>
          <text id="sneeze-t" x="25" y="-6" text-anchor="middle" font-size="10" font-weight="700" fill="#0B1017"
            font-family="Roboto, system-ui, sans-serif" style="paint-order: normal; stroke: none;">Hatschi!</text>
        </g>`;
    },

    init() {
      let s = 0;
      let e = 0;
      this.segs = this.PLAN.map((g) => {
        const o = { ...g, s0: s, e0: e };
        s += g.len;
        e += g.rise || 0;
        o.s1 = s;
        return o;
      });
      this.L = s;
      this.pausePos = this.segs.find((g) => g.mode === 'pause').s0;
      this.s = 0;
      this.vel = 0;
      this.pauseT = -1;
      this.pauseDone = false;
      this.crank = 0;
      this.wheel = 0;
      this.stopW = 1;
      this.W = { seat: 1, stand: 0, climb: 0, coast: 0 };
      this.gag = null;
      this.gagT = 0;
      this.wheelie = 0;
      this.puddle = 0;
      this.drops = null;
    },

    _seg(s) {
      const q = wrap(s, 0, this.L);
      return this.segs.find((g) => q >= g.s0 && q < g.s1) || this.segs[this.segs.length - 1];
    },

    /** Height of the road at a plan position, smooth over each slope. */
    terrain(s) {
      const q = wrap(s, 0, this.L);
      const g = this._seg(q);
      if (!g.rise) return g.e0;
      return g.e0 + g.rise * ease(clamp((q - g.s0) / g.len, 0, 1));
    },

    /** Speed for this frame, with braking into the stop. */
    plan(dt, pace) {
      if (this.pauseT >= 0) {
        this.pauseT += dt;
        if (this.pauseT >= this.PAUSE || pace < 0.02) { this.pauseT = -1; this.pauseDone = true; }
        this.vel = 0;
        return 0;
      }
      const g = this._seg(this.s);
      let vt = g.v * this.speed * pace;
      if (g.mode === 'climb' && (this.s - g.s0) / g.len > 0.62) vt *= 0.9;
      if (!this.pauseDone && pace > 0.02) {
        const dp = this.pausePos - this.s;
        if (dp >= 0 && dp < 450) {
          vt = Math.min(vt, Math.sqrt(2 * 75 * dp));
          if (dp < 1.5) { this.s = this.pausePos; this.vel = 0; this.pauseT = 0; return 0; }
        }
      }
      const acc = vt > this.vel ? 55 : 120;
      this.vel += clamp(vt - this.vel, -acc * dt, acc * dt);
      this.s += this.vel * dt;
      if (this.s >= this.L) { this.s -= this.L; this.pauseDone = false; }
      return this.vel;
    },

    update(el, c) {
      const PS = this.PS;
      const vB = this.vel / this.scale;
      const pausing = this.pauseT >= 0;
      const g = this._seg(this.s);
      const f = g.len ? (wrap(this.s, 0, this.L) - g.s0) / g.len : 0;
      let mode = g.mode === 'pause' ? 'seat' : g.mode;
      if (mode === 'climb' && f > 0.62) mode = 'stand';
      if (mode === 'coast' && f > 0.88) mode = 'seat';

      // Comedy runs while he stands still because the weather says no.
      const standing = this.vel < 10 && !pausing;
      const reasonNow = standing ? moodReason(c.mood) : null;
      if (reasonNow && this.GAG[reasonNow]) {
        if (this.gag !== reasonNow) { this.gag = reasonNow; this.gagT = 0; }
        this.gagT += c.dt;
        if (this.gagT >= this.GAG[reasonNow]) this.gagT -= this.GAG[reasonNow];
      } else {
        this.gag = null;
        this.gagT = 0;
      }
      const gag = this.gag;
      const gt = this.gagT;

      // Wheels and cranks. Coasting holds the pedals level.
      this.wheel += (vB * c.dt) / 21;
      const cad = { seat: 0.55, climb: 0.9, stand: 0.62, coast: 0 }[mode];
      if (mode === 'coast' || pausing || vB < 3) {
        const target = Math.round(this.crank / Math.PI) * Math.PI;
        this.crank += (target - this.crank) * Math.min(1, c.dt * 2.5);
      } else {
        this.crank += ((vB * c.dt) / 21) * cad;
      }

      Object.keys(this.W).forEach((k) => {
        this.W[k] = lerp(this.W[k], k === mode ? 1 : 0, Math.min(1, c.dt * 2.2));
      });
      let stopT = standing ? 1 : 0;
      const pt8 = this.pauseT;
      if (pausing) stopT = pt8 < 1 ? ease(pt8) : pt8 > this.PAUSE - 1.3 ? 1 - ease((pt8 - (this.PAUSE - 1.3)) / 1.3) : 1;
      this.stopW = pausing ? stopT : lerp(this.stopW, stopT, Math.min(1, c.dt * 3));
      let sw = this.stopW;
      // Storm: feet leave the road when the gust lifts him.
      if (gag === 'wind' && gt > 4.6 && gt < 9.5) sw = Math.max(0, 1 - (gt - 4.6) / 0.5);

      const POSE = {
        seat: { hip: [-9, -43], ang: 52, hand: [39, -37], tilt: -16 },
        climb: { hip: [-8, -43.5], ang: 36, hand: [30, -36], tilt: -6 },
        stand: { hip: [3, -52], ang: 48, hand: [40, -38], tilt: -12 },
        coast: { hip: [-12, -42], ang: 70, hand: [41, -30.5], tilt: -36 },
        stop: { hip: [3, -37], ang: 12, hand: [39, -37], tilt: 0 },
      };
      const sum = Object.values(this.W).reduce((a, b) => a + b, 0) || 1;
      const mixP = (key) => {
        let x = 0;
        let y = 0;
        Object.keys(this.W).forEach((k) => {
          const v = POSE[k][key];
          const wgt = this.W[k] / sum;
          if (Array.isArray(v)) { x += v[0] * wgt; y += v[1] * wgt; } else x += v * wgt;
        });
        return Array.isArray(POSE.seat[key]) ? [x, y] : x;
      };
      let hip = mixP('hip');
      let ang = mixP('ang');
      let hand = mixP('hand');
      let tilt = mixP('tilt');
      const st = this.W.stand;
      hip = [hip[0] + Math.sin(this.crank * 2) * 1.4 * st, hip[1] - Math.abs(Math.sin(this.crank)) * 2.4 * st + Math.sin(this.crank * 2) * 0.5 * (1 - st) * Math.min(1, vB / 20)];

      // Wheelie: leans back, front wheel up, a little wobble.
      const wheelieOn = g.wheelie && !standing ? 1 : 0;
      this.wheelie = lerp(this.wheelie, wheelieOn * (1 - Math.max(0, (f - 0.8) / 0.2)), Math.min(1, c.dt * 2.2));
      hip = [hip[0] - 5 * this.wheelie, hip[1] - 1 * this.wheelie];
      ang -= 22 * this.wheelie;
      tilt -= 4 * this.wheelie;

      hip = lerpPt(hip, POSE.stop.hip, sw);
      ang = lerp(ang, POSE.stop.ang, sw);
      tilt = lerp(tilt, POSE.stop.tilt, sw);
      const a = (ang * Math.PI) / 180;
      let shoulder = [hip[0] + Math.sin(a) * 30, hip[1] - Math.cos(a) * 30];
      const na = a * 0.55;
      let head = [shoulder[0] + Math.sin(na) * 12.5 + 3.5, shoulder[1] - Math.cos(na) * 12.5];

      // Pedals and feet.
      const bb = [0, 4];
      const footOn = (cr) => {
        const pedal = polar(bb, 9, cr);
        const fa = 14 + 12 * Math.sin(cr);
        const off = rot([6.9, 3.75], fa);
        return { pedal, ankle: [pedal[0] - off[0], pedal[1] - off[1]], fa };
      };
      const near = footOn(this.crank);
      const far = footOn(this.crank + Math.PI);
      const ground = [16, 21 - 3.75];
      const lift = Math.sin(sw * Math.PI) * 6;
      let ankleN = [lerp(near.ankle[0], ground[0], sw), lerp(near.ankle[1], ground[1], sw) - lift];
      let faN = lerp(near.fa, 0, sw);
      let ankleF = far.ankle;
      let faF = far.fa;

      let handN = hand;
      let handF = [hand[0] - 3, hand[1] - 1];
      let headTilt = tilt;
      let bottleIn = false;
      let bottleRot = 52;
      let mouthO = false;
      let fly = null;          // [x, y, rotation] of the whole bike
      let walkBeside = null;   // he pushes the bike back in
      let helmetOn = true;
      let helmetFly = null;    // [x, y, rot] in bike units
      let shakeX = 0;

      // ----- drink during the pause -----
      if (pausing) {
        const mo = rot([6.2 * PS, 4.6 * PS], -24);
        const mouth = [head[0] + mo[0], head[1] + mo[1]];
        const cap = rot([0, -10], -112);
        const atMouth = [mouth[0] - cap[0], mouth[1] - cap[1]];
        const CAGE = [16, -8];
        handN = keyed([
          [0, hand], [1.0, hand], [1.8, CAGE], [2.6, atMouth],
          [4.8, atMouth], [5.5, [atMouth[0] + 3, atMouth[1] + 14]], [6.3, CAGE], [7.0, hand], [this.PAUSE, hand],
        ], pt8, lerpPt);
        bottleIn = pt8 >= 1.8 && pt8 < 6.3;
        bottleRot = keyed([[1.8, 52], [2.4, 0], [2.8, -112], [4.8, -112], [5.3, 10], [6.3, 52]], pt8, lerp);
        if (pt8 > 2.6 && pt8 < 4.8) headTilt = -24 + Math.sin(pt8 * 7) * 1.5;
        else if (pt8 > 4.8 && pt8 < 5.6) headTilt = lerp(-24, 0, (pt8 - 4.8) / 0.8);
      }

      // ----- storm: helmet first, then the rider flies away -----
      if (gag === 'wind') {
        const gust = 0.5 + 0.5 * wobble(c.t * 1.1, 1);
        if (gt < 2.6) {
          headTilt = 8;
        }
        if (gt >= 2.6 && gt < 4.6) {
          // Looks after his helmet, reaches back for it.
          const k = ease(clamp((gt - 2.6) / 0.5, 0, 1));
          headTilt = lerp(8, -18, k);
          handN = lerpPt(hand, [head[0] - 22, head[1] - 6], k * 0.9);
          mouthO = true;
        }
        if (gt >= 2.6 && gt < 4.8) {
          const k = (gt - 2.6) / 2.2;
          helmetFly = [head[0] - k * k * 330, head[1] - 12 - Math.sin(k * Math.PI) * 26 - k * 30, -k * 720];
        }
        if (gt >= 2.6) helmetOn = false;
        if (gt >= 4.0 && gt < 4.6) fly = [-(gt - 4.0) * 12, 0, 0];   // rolls back
        if (gt >= 4.6 && gt < 5.3) {
          const k = ease((gt - 4.6) / 0.7);
          fly = [-7.2 - k * 6, -k * 4, -k * 16];                       // front wheel lifts
          mouthO = true;
        }
        if (gt >= 5.3 && gt < 7.4) {
          const k = (gt - 5.3) / 2.1;
          // Rises fast first, then tumbles away with the wind.
          fly = [-13 - k * k * 400, -4 - 270 * (1 - (1 - k) * (1 - k)) + Math.sin(k * 9) * 5, -16 - k * k * 460];
          mouthO = true;
          // Arms and legs flail.
          handN = [shoulder[0] + 4 + Math.sin(c.t * 14) * 6, shoulder[1] - 24 + Math.cos(c.t * 13) * 4];
          handF = [shoulder[0] - 10 + Math.cos(c.t * 15) * 6, shoulder[1] - 22 + Math.sin(c.t * 12) * 4];
        }
        if (gt >= 7.4 && gt < 9.4) fly = [-900, 0, 0];               // gone
        if (gt >= 9.4 && gt < 15.2) {
          // Pushes the bike back in, bent into the wind, helmet on the bars.
          const k = clamp((gt - 9.4) / 5.2, 0, 1);
          fly = [lerp(-330, 0, k), 0, 0];
          walkBeside = { lean: 14 + 6 * gust, moving: k < 1 };
          helmetFly = [40, -27 + Math.sin(c.t * 4) * 1.5, 18 + Math.sin(c.t * 5) * 14];
        }
        if (gt >= 15.2) {
          // Back on the bike, helmet back on.
          const k = ease(clamp((gt - 15.2) / 1.2, 0, 1));
          helmetOn = k > 0.75;
          helmetFly = k < 0.75 ? lerpPt([40, -27], [head[0], head[1] - 10], k / 0.75).concat([lerp(18, 0, k)]) : null;
          handN = lerpPt([40, -27], [head[0] + 2, head[1] - 6], Math.sin(Math.min(1, k) * Math.PI));
        }
      }

      // ----- rain: a car drives through the puddle -----
      let soaked = 0;
      if (gag === 'rain') {
        const carX = lerp(520, -520, clamp((gt - 2.6) / 1.4, 0, 1));
        el('car').setAttribute('transform', `translate(${carX.toFixed(2)} 0) scale(1.55)`);
        el('puddle').setAttribute('rx', '24');
        if (gt >= 3.2 && !this.splashed) { this.splashed = true; this._splash(); }
        if (gt < 3.0) this.splashed = false;
        soaked = gt > 3.3 ? 1 : 0;
        if (gt > 3.3 && gt < 5.0) {
          // Frozen in shock, arms out, mouth open.
          const k = ease(clamp((gt - 3.3) / 0.3, 0, 1));
          handN = lerpPt(hand, [shoulder[0] + 18, shoulder[1] + 6], k);
          handF = lerpPt(handF, [shoulder[0] - 14, shoulder[1] + 8], k);
          mouthO = true;
          headTilt = -6;
        }
        if (gt >= 5.0 && gt < 7.0) {
          // Shakes himself like a dog.
          const k = Math.sin(((gt - 5.0) / 2.0) * Math.PI);
          shakeX = Math.sin(c.t * 38) * 2.2 * k;
          headTilt = Math.sin(c.t * 38) * 14 * k;
          handN = [shoulder[0] + 16, shoulder[1] + 10 + Math.sin(c.t * 38) * 4];
          handF = [shoulder[0] - 12, shoulder[1] + 12 - Math.sin(c.t * 38) * 4];
          if (Math.random() < c.dt * 30) this._drip([head[0] + rnd(-12, 12), head[1] + rnd(-6, 30)], true);
        }
      } else {
        el('car').setAttribute('transform', 'translate(900 0)');
        if (gag !== 'hot') el('puddle').setAttribute('rx', '0');
      }

      // ----- cold: icicle on the nose, then a sneeze -----
      let icicle = 0;
      if (gag === 'cold') {
        icicle = clamp(gt / 6, 0, 1);
        if (gt >= 6.0 && gt < 7.6) {
          icicle = 0;
          const k = gt - 6.0;
          headTilt = k < 0.12 ? -14 : k < 0.35 ? lerp(22, 10, (k - 0.12) / 0.23) : lerp(10, 0, clamp((k - 0.35) / 1.2, 0, 1));
          if (k < 0.12) mouthO = true;
          if (!this.sneezed && k > 0.12) { this.sneezed = true; this.ice = { x: head[0] + 11, y: head[1] + 3, vx: 120, vy: -40, r: 0, broke: false }; }
        }
        if (gt < 6.0) this.sneezed = false;
      }
      el('b-icicle').setAttribute('opacity', icicle > 0.02 ? '0.95' : '0');
      el('b-icicle').setAttribute('transform', `translate(9 2.2) scale(${(0.4 + 0.6 * icicle).toFixed(2)} ${icicle.toFixed(2)}) translate(-9 -2.2)`);
      el('frost-frame').setAttribute('opacity', gag === 'cold' ? '0.8' : '0');
      this._iceStep(el, c, gag === 'cold');
      el('sneeze').setAttribute('opacity', gag === 'cold' && gt > 6.1 && gt < 7.5 ? '1' : '0');
      el('sneeze').setAttribute('transform', `translate(${(head[0] + 16).toFixed(2)} ${(head[1] - 14).toFixed(2)})`);
      el('sneeze-t').textContent = c.lang === 'de' ? 'Hatschi!' : SOUNDS[c.lang]?.['Achoo!'] || 'Achoo!';

      // ----- heat: sweat puddle, then water over the head -----
      if (gag === 'hot') {
        this.puddle = Math.min(30, this.puddle + c.dt * 3.2);
        el('puddle').setAttribute('rx', this.puddle.toFixed(2));
        const CAGE = [16, -8];
        const above = [head[0] + 4, head[1] - 20];
        if (gt >= 3.6 && gt < 8.6) {
          handN = keyed([[3.6, hand], [4.3, CAGE], [5.1, above], [7.1, above], [7.9, CAGE], [8.6, hand]], gt, lerpPt);
          bottleIn = gt >= 4.3 && gt < 7.9;
          bottleRot = keyed([[4.3, 52], [5.0, 0], [5.4, 165], [6.9, 165], [7.3, 10], [7.9, 52]], gt, lerp);
          if (gt > 5.4 && gt < 6.9) {
            headTilt = -10;
            for (let i = 0; i < 2; i += 1) if (Math.random() < c.dt * 40) this._pour(above);
          }
          if (gt > 6.9 && gt < 7.6) headTilt = Math.sin(c.t * 30) * 10;
        }
      } else {
        this.puddle = Math.max(0, this.puddle - c.dt * 10);
      }

      // ----- good weather: a bird rides along on the helmet -----
      this._bird(el, c, g, f, head, standing || gag !== null);

      // ----- body -----
      shoulder = [shoulder[0] + shakeX, shoulder[1]];
      head = [head[0] + shakeX * 1.4, head[1]];
      let hipD = hip;
      let kneeN;
      let kneeF;
      if (walkBeside) {
        // Standing next to the bike on the near side, walking.
        const gw = GAITS.walk;
        const vP = walkBeside.moving ? 64 / this.scale / PS : 0;
        this.walkPh = (this.walkPh || 0) + (vP * c.dt) / strideOf(gw, 0.75);
        const W = gaitPose(gw, this.walkPh, 0.75, walkBeside.moving ? 1 : 0, walkBeside.lean);
        const off = [13, 21 / PS];
        const m = (q) => [q[0] * PS + off[0] * PS, q[1] * PS + off[1] * PS];
        hipD = m(W.hip);
        shoulder = m(W.shoulder);
        head = m(W.head);
        ankleN = m(W.ankle); faN = W.footAng;
        ankleF = m(W.ankle2); faF = W.footAng2;
        kneeN = m(W.knee);
        kneeF = m(W.knee2);
        handN = [40, -36];
        handF = [36, -37];
        headTilt = 14;
        this.wheel += (64 / this.scale) * c.dt / 21 * (walkBeside.moving ? 1 : 0);
      } else {
        kneeN = ik(hipD, ankleN, LEG.thigh * PS, LEG.shin * PS, 1);
        kneeF = ik(hipD, ankleF, LEG.thigh * PS, LEG.shin * PS, 1);
      }
      el('f-spk-r').setAttribute('transform', `rotate(${deg(this.wheel).toFixed(2)})`);
      el('f-spk-f').setAttribute('transform', `rotate(${deg(this.wheel).toFixed(2)})`);
      line(el, 'f-crank', bb, near.pedal);
      line(el, 'f-crank2', bb, far.pedal);
      el('f-ped').setAttribute('cx', near.pedal[0].toFixed(2));
      el('f-ped').setAttribute('cy', near.pedal[1].toFixed(2));
      el('f-ped2').setAttribute('cx', far.pedal[0].toFixed(2));
      el('f-ped2').setAttribute('cy', far.pedal[1].toFixed(2));

      el('bottle-c').style.opacity = bottleIn ? '0' : '1';
      el('bottle-h').style.opacity = bottleIn ? '1' : '0';
      el('bottle-h').setAttribute('transform', `translate(${pt(handN)}) rotate(${bottleRot.toFixed(2)})`);

      const elbowN = ik(shoulder, handN, 14 * PS, 13 * PS, -1);
      const elbowF = ik(shoulder, handF, 14 * PS, 13 * PS, -1);
      const u = (q) => [q[0] / PS, q[1] / PS];
      const P = {
        hip: u(hipD), shoulder: u(shoulder), head: u(head), headTilt,
        knee: u(kneeN), ankle: u(ankleN), footAng: faN, foot: u([ankleN[0], ankleN[1] + 3.75]),
        knee2: u(kneeF), ankle2: u(ankleF), footAng2: faF, foot2: u([ankleF[0], ankleF[1] + 3.75]),
        elbow: u(elbowN), hand: u(handN), elbow2: u(elbowF), hand2: u(handF),
      };
      // Gentle reactions for borderline weather and before the comedy starts.
      const calm = !gag || (gag === 'wind' && gt < 2.6) || (gag === 'cold' && gt < 6) || (gag === 'hot' && gt < 3.6) || (gag === 'rain' && gt < 3.3) || (gag === 'rain' && gt >= 7);
      const { reason, w } = moodBlend(this, c, standing && calm);
      if (reason && w > 0.001) {
        const hold = reason === 'wind';
        const R = reactionPose({ ...P, foot: [0, 0], foot2: [0, 0] }, reason, c.t, {
          arm: [14, 13], handsToMouth: true, keepNear: hold, keepFar: hold || reason === 'hot',
        });
        ['elbow', 'hand', 'elbow2', 'hand2', 'shoulder', 'head'].forEach((k) => {
          const q = R.lean ? rotAround(R[k], P.hip, -R.lean) : R[k];
          P[k] = lerpPt(P[k], q, w);
        });
        P.headTilt = lerp(P.headTilt, R.headTilt, w);
      }
      setPerson(el, 'b-', P);
      cheeks(this.root, c);
      el('b-helmet').setAttribute('opacity', helmetOn ? '1' : '0');
      el('helmet-fly').setAttribute('opacity', helmetFly ? '1' : '0');
      if (helmetFly) {
        // On the handlebar it travels with the bike.
        const hx = helmetFly[0] + (walkBeside && fly ? fly[0] : 0);
        el('helmet-fly').setAttribute('transform', `translate(${hx.toFixed(2)} ${helmetFly[1].toFixed(2)}) rotate(${(helmetFly[2] || 0).toFixed(0)})`);
      }
      const mouth = el('b-mouth');
      mouth.setAttribute('d', mouthO ? 'M5.4 3.4 a1.4 1.8 0 1 0 0.01 0 Z' : 'M5 4.6 Q6.2 4.9 7.2 4.3');
      mouth.setAttribute('fill', mouthO ? '#5A2A20' : 'none');
      // Wet jersey after the soaking.
      this.wet = lerp(this.wet || 0, soaked, Math.min(1, c.dt * (soaked ? 6 : 0.25)));
      el('b-torso').setAttribute('fill', mix('#3D8BFF', '#1F4C8F', this.wet));
      if (this.wet > 0.2 && Math.random() < c.dt * 8 * this.wet) this._drip([rnd(-8, 16), rnd(-60, -30)], false);
      this._dropsStep(el, c);

      // Whole bike: wheelie, being blown away, pushed back in.
      const wh = this.wheelie * (14 + Math.sin(c.t * 3.1) * 2.5);
      const fx = fly || [0, 0, 0];
      el('b-fly').setAttribute('transform', `translate(${fx[0].toFixed(2)} ${fx[1].toFixed(2)}) rotate(${(fx[2] - wh).toFixed(2)} -30 21)`);
      if (el('fig-sh')) el('fig-sh').style.opacity = fly && (fx[1] < -2 || fx[0] < -20) ? '0' : '';
      this.head = [head[0] + fx[0], head[1] + fx[1]];
    },

    /** Big splash from the car's wheel: a sheet of water and many drops. */
    _splash() {
      for (let i = 0; i < 58; i += 1) {
        const d = this.drops && this.drops.find((q) => q.age >= 1);
        if (!d) break;
        d.age = 0; d.x = rnd(0, 34); d.y = 18; d.vx = rnd(-150, 10); d.vy = rnd(-300, -130); d.life = rnd(0.8, 1.3); d.r = rnd(1.2, 2.8);
      }
      this.waveT = 0;
    },

    _drip(p, fling) {
      const d = this.drops && this.drops.find((q) => q.age >= 1);
      if (!d) return;
      d.age = 0; d.x = p[0]; d.y = p[1];
      d.vx = fling ? rnd(-90, 90) : rnd(-4, 4); d.vy = fling ? rnd(-60, 0) : 0; d.life = 0.8; d.r = rnd(0.8, 1.4);
    },

    _pour(from) {
      const d = this.drops && this.drops.find((q) => q.age >= 1);
      if (!d) return;
      d.age = 0; d.x = from[0] + 2.6 + rnd(-1.5, 1.5); d.y = from[1] + 10; d.vx = rnd(-12, 8); d.vy = rnd(10, 40); d.life = 0.9; d.r = rnd(0.9, 1.6);
    },

    _dropsStep(el, c) {
      if (!this.drops) {
        this.drops = Array.from({ length: 70 }, (_, i) => ({ el: el(`wd${i}`), age: 1 }));
      }
      this.drops.forEach((d) => {
        if (d.age >= 1) { d.el.style.opacity = '0'; return; }
        d.age += c.dt / d.life;
        d.vy += 420 * c.dt;
        d.x += d.vx * c.dt;
        d.y += d.vy * c.dt;
        if (d.y > 21) { d.y = 21; d.vy = 0; d.vx *= 0.3; }
        d.el.setAttribute('cx', d.x.toFixed(2));
        d.el.setAttribute('cy', d.y.toFixed(2));
        d.el.setAttribute('r', d.r.toFixed(2));
        d.el.style.opacity = (0.85 * (1 - d.age)).toFixed(2);
      });
      const wv = el('wave');
      if (this.waveT !== undefined && this.waveT < 1) {
        this.waveT += c.dt / 0.75;
        const k = this.waveT;
        const h = Math.sin(Math.min(1, k * 1.4) * Math.PI * 0.5) * 115 * (1 - k * 0.5);
        wv.setAttribute('d', `M40 21 C${(36 - k * 10).toFixed(2)} ${(21 - h * 0.9).toFixed(2)} ${(4 - k * 40).toFixed(2)} ${(21 - h * 1.1).toFixed(2)} ${(-30 - k * 50).toFixed(2)} ${(21 - h * 0.55).toFixed(2)} C${(-14 - k * 30).toFixed(2)} ${(21 - h * 0.75).toFixed(2)} ${(8 - k * 10).toFixed(2)} ${(21 - h * 0.6).toFixed(2)} 4 21 Z`);
        wv.setAttribute('opacity', (0.6 * (1 - k)).toFixed(2));
      } else {
        wv.setAttribute('opacity', '0');
      }
    },

    /** Flying icicle after the sneeze; it breaks on the road. */
    _iceStep(el, c, on) {
      const fly = el('icicle-fly');
      if (!this.ice || !on) {
        fly.setAttribute('opacity', '0');
        if (!on) this.ice = null;
      } else if (!this.ice.broke) {
        const k = this.ice;
        k.vy += 420 * c.dt;
        k.x += k.vx * c.dt;
        k.y += k.vy * c.dt;
        k.r += 600 * c.dt;
        fly.setAttribute('opacity', '1');
        fly.setAttribute('transform', `translate(${k.x.toFixed(2)} ${k.y.toFixed(2)}) rotate(${k.r.toFixed(0)}) scale(${this.PS})`);
        if (k.y >= 20) {
          k.broke = true;
          k.shards = Array.from({ length: 5 }, (_, i) => ({ x: k.x, y: 20, vx: rnd(-50, 60), vy: rnd(-90, -30), r: rnd(0, 360), i }));
          k.t = 0;
        }
      } else {
        fly.setAttribute('opacity', '0');
      }
      for (let i = 0; i < 5; i += 1) {
        const s = this.ice && this.ice.shards && this.ice.shards[i];
        const sh = el(`sh${i}`);
        if (!s || this.ice.t > 1.4) { sh.setAttribute('opacity', '0'); continue; }
        s.vy += 380 * c.dt;
        s.x += s.vx * c.dt;
        s.y = Math.min(21, s.y + s.vy * c.dt);
        if (s.y >= 21) { s.vx *= 0.85; s.vy = 0; }
        s.r += s.vx * 3 * c.dt;
        sh.setAttribute('opacity', (1 - this.ice.t / 1.4).toFixed(2));
        sh.setAttribute('transform', `translate(${s.x.toFixed(2)} ${s.y.toFixed(2)}) rotate(${s.r.toFixed(0)}) scale(1.4)`);
      }
      if (this.ice && this.ice.broke) this.ice.t += c.dt;
    },

    /** Bird: flies in, rides on the helmet, flies off when he sprints. */
    _bird(el, c, g, f, head, off) {
      const bird = el('bird');
      const top = [head[0] - 1, head[1] - 15];
      let p = null;
      let flap = true;
      let flip = false;
      if (!off && g.bird) {
        if (f < 0.3) {
          const k = ease(f / 0.3);
          p = [lerp(top[0] + 260, top[0], k), lerp(top[1] - 120, top[1], k) - Math.sin(k * Math.PI) * 20];
        } else {
          p = top;
          flap = false;
        }
      } else if (!off && this._seg(this.s).mode === 'stand' && this.s - this.segs[1].s0 < 260) {
        const k = (this.s - this.segs[1].s0) / 260;
        p = [top[0] - k * 160, top[1] - k * 130];
        flip = true;
      }
      if (!p) { bird.setAttribute('opacity', '0'); return; }
      bird.setAttribute('opacity', '1');
      const hop = flap ? 0 : Math.max(0, Math.sin(c.t * 2.3)) > 0.97 ? -2 : 0;
      bird.setAttribute('transform', `translate(${p[0].toFixed(2)} ${(p[1] + hop).toFixed(2)}) scale(${flip ? -1.2 : 1.2} 1.2)`);
      el('bird-w').setAttribute('transform', flap ? `scale(1 ${Math.sin(c.t * 28).toFixed(2)})` : 'rotate(70) scale(0.6 0.5)');
      el('bird-legs').setAttribute('opacity', flap ? '0' : '1');
    },
  },

  /* ---------------- Running ---------------- */
  running: {
    env: 'path',
    anchor: [255, 240],
    focus: 262,
    scale: 1.35,
    speed: 105,
    mouth: [14, -78],
    shadow: [2, 22],
    build() {
      return personSvg('r-', {
        shirt: '#FF7A1A', shirtFar: '#B85412', pants: DARK, pantsFar: DARK_FAR, shoes: '#E8EDF4',
        hat: '<path d="M-7.4 -0.5 A7.4 7.4 0 0 1 6.9 -3 Q1 -5 -7.4 -0.5 Z" fill="#3A2A20"/><path d="M-7.2 -2.2 L7 -3.6" stroke="#22E07A" stroke-width="2.4" stroke-linecap="round"/>',
      });
    },
    update(el, c) {
      // Step rate follows the ground speed, so the planted foot never slides.
      const g = GAITS.run;
      const v = c.v / this.scale;
      const amp = clamp(0.55 + v / 160, 0.6, 1.1);
      this.ph = (this.ph || 0) + (v * c.dt) / strideOf(g, amp);
      const P = gaitPose(g, this.ph, amp, clamp(v / 25, 0, 1));
      personMood(this, P, c, { arm: [14, 13], legs: true, standing: true });
      setPerson(el, 'r-', P);
      cheeks(this.root, c);
      this.head = P.head;
    },
  },

  /* ---------------- Walking ----------------
   * A couple out for a walk, hand in hand, over gentle hills. About 50
   * seconds at full pace: he trips over a root, a dinosaur chases them
   * (he runs off, she stops and tells it off until it shrinks and slinks
   * away), they rest on a bench where he nods off, they take a selfie, and
   * at a beach they sit down in the sand and watch the boats go by.
   * When the weather says no, a little comedy plays instead:
   *   storm  his toupee flies away; the wind brings it back, slightly askew
   *   rain   he holds the umbrella over her and gets soaked, then steps
   *          back into a puddle
   *   cold   they huddle and shiver; his nose starts to glow red
   *   heat   he fans her so hard that her ice cream lands in his face
   */
  walking: {
    env: 'path',
    anchor: [232, 240],
    focus: 262,
    scale: 1.32,
    speed: 64,
    mouth: [11, -79],
    shadow: [12, 36],
    upright: true,
    FX: 24,          // woman's position in the figure, she walks beside him
    FY: -2.5,
    FS: 0.92,
    PLAN: [
      { len: 320, v: 1 },
      { ev: 'trip', dur: 3.6 },
      { len: 400, v: 0.85, rise: 30 },
      { ev: 'dino', dur: 13.6 },
      { len: 400, v: 1.05, rise: -30 },
      { ev: 'bench', dur: 9 },
      { len: 320, v: 1 },
      { ev: 'selfie', dur: 5 },
      { len: 640, v: 1 },
      { ev: 'beach', dur: 13 },
      { len: 640, v: 1 },
    ],
    GAG: { wind: 12.5, rain: 12, cold: 11, hot: 11 },
    // Dinosaur chase, keys [time, value, ease into this key].
    DINO: {
      x: [[0, -330], [1.6, -150, 1], [2.6, -115, 1], [6.9, -75], [7.5, -48, 1], [8.3, -48], [9.6, -28, 1], [10.55, -28], [12.8, -380, 1]],
      size: [[0, 1], [8.4, 1], [9.6, 0.4, 1], [10.55, 0.4], [12.8, 0.45, 1]],
      man: [[0, 0], [3.1, 0], [6.9, 60], [7.95, 112, 1], [10.55, 112], [12.6, 0, 1], [14, 0]],
    },

    build() {
      const toupee = 'M-6.8 -4.2 C-6.4 -9.6 -1 -11.4 3 -10.6 C6.6 -9.8 8 -7.6 7.6 -5.2 C4.6 -6.6 0.6 -6.8 -2.4 -6 C-4 -5.4 -5.6 -4.8 -6.8 -4.2 Z';
      const umbrella = `
        <g id="wk-umb" opacity="0">
          <path d="M0 0 V-34" stroke="#2A3445" stroke-width="1.8"/>
          <path d="M0 0 q0 5 -4 4.5" stroke="#2A3445" stroke-width="2" fill="none" stroke-linecap="round"/>
          <g id="wk-umb-c">
            <path d="M-26 -32 Q-24 -55 0 -57 Q24 -55 26 -32 q-4.33 -4 -8.67 0 q-4.33 -4 -8.67 0 q-4.33 -4 -8.67 0 q-4.33 -4 -8.67 0 q-4.33 -4 -8.67 0 q-4.33 -4 -8.67 0 Z" fill="#FF7A1A"/>
            <path d="M0 -57 Q-9 -47 -9 -32 M0 -57 Q9 -47 9 -32" stroke="#C9601A" stroke-width="1.1" fill="none"/>
          </g>
        </g>`;
      const G = '#4E9A3E';
      const GF = '#3A7430';
      const teeth = (x0, x1, y0, y1, n, h) => {
        let d = '';
        for (let i = 0; i < n; i += 1) {
          const xa = x0 + ((x1 - x0) * i) / n;
          const xb = x0 + ((x1 - x0) * (i + 1)) / n;
          const ya = lerp(y0, y1, (xa - x0) / (x1 - x0));
          const yb = lerp(y0, y1, (xb - x0) / (x1 - x0));
          d += `M${xa.toFixed(2)} ${ya.toFixed(2)} L${((xa + xb) / 2).toFixed(2)} ${((ya + yb) / 2 + h).toFixed(2)} L${xb.toFixed(2)} ${yb.toFixed(2)} Z `;
        }
        return d;
      };
      const foot = 'M-5 0 L-4 3 L13 3 L15 1.5 L10 -1 L3 -2 Z';
      const dino = `
        <g id="wk-dino" opacity="0">
          ${[0, 1, 2, 3].map((i) => `<circle id="dn-dust${i}" r="3" fill="#8A7A64" opacity="0"/>`).join('')}
          <path id="dn-th2" fill="${GF}"/><path id="dn-sh2" fill="${GF}"/>
          <g id="dn-fo2"><path d="${foot}" fill="${GF}"/></g>
          <g id="dn-up">
            <g id="dn-tail">
              <path d="M-14 -60 C-34 -62 -56 -54 -76 -38 C-58 -46 -38 -46 -16 -44 Z" fill="${G}"/>
              <circle cx="-34" cy="-53" r="2" fill="${GF}"/><circle cx="-48" cy="-48" r="1.6" fill="${GF}"/>
            </g>
            <path d="M-30 -60 l4 -6 l3 5 Z M-20 -67 l4 -7 l3 6 Z M-10 -72 l4 -7 l3 6 Z M0 -75 l4 -7 l3 6 Z" fill="${GF}"/>
            <path d="M-24 -50 C-26 -70 -4 -78 12 -72 C26 -66 30 -50 24 -38 C16 -26 -12 -26 -22 -38 C-24 -42 -24 -46 -24 -50 Z" fill="${G}"/>
            <path d="M10 -68 C22 -62 24 -48 18 -37 C12 -31 2 -30 -2 -33 C8 -42 12 -54 10 -68 Z" fill="#C8DC8A"/>
            <circle cx="-12" cy="-62" r="3" fill="${GF}"/><circle cx="-2" cy="-68" r="2.4" fill="${GF}"/><circle cx="-18" cy="-51" r="2" fill="${GF}"/>
            <g id="dn-arm">
              <path d="M16 -52 L24 -47" stroke="${G}" stroke-width="4" stroke-linecap="round"/>
              <path d="M25 -47 l3 1 M25 -47 l2 2.4" stroke="#E8EDF4" stroke-width="1" stroke-linecap="round"/>
            </g>
            <g id="dn-head">
              <path id="dn-mouth" fill="#5A1F1F"/>
              <g id="dn-jaw">
                <path d="M14 -70 C26 -71 40 -73 52 -73.5 C53 -69 48 -65 38 -64 C28 -63 19 -65 14 -70 Z" fill="${G}"/>
                <path d="${teeth(27, 50, -71.4, -73.2, 9, -2.6)}" fill="#F2F6FB"/>
              </g>
              <path d="M2 -60 C0 -76 10 -90 28 -91 C42 -92 52 -87 54 -80 L54 -74 C44 -73 30 -72 18 -68 C12 -64 6 -60 2 -60 Z" fill="${G}"/>
              <path d="${teeth(24, 52, -70.1, -73.8, 11, 3)}" fill="#F2F6FB"/>
              <circle cx="32" cy="-82" r="4.2" fill="#F2F6FB"/>
              <circle id="dn-pupil" cx="33.6" cy="-82" r="2" fill="#0B1017"/>
              <path id="dn-brow" stroke="#24481E" stroke-width="2.4" stroke-linecap="round" fill="none"/>
              <ellipse cx="50.5" cy="-81" rx="1.3" ry="0.8" fill="#24481E"/>
              <circle id="dn-tear" cx="30" cy="-77" r="1.5" fill="#8FB8E8" opacity="0"/>
              <path id="dn-roar" d="M60 -84 q6 8 0 16 M67 -88 q9 12 0 24 M74 -92 q12 16 0 32" stroke="#E8EDF4" stroke-width="2" fill="none" stroke-linecap="round" opacity="0"/>
            </g>
          </g>
          <path id="dn-th" fill="${G}"/><path id="dn-sh" fill="${G}"/>
          <g id="dn-fo"><path d="${foot}" fill="${G}"/><path d="M13 3 l3.4 -0.6 l-2 -1.8 Z" fill="#F2F6FB"/></g>
        </g>`;
      const drops = Array.from({ length: 30 }, (_, i) => `<circle id="wkd${i}" r="1.3" fill="#8FB8E8" style="opacity:0"/>`).join('');
      return `
        <g id="wk-props">
          <g id="wk-beach" opacity="0">
            <defs>
              <linearGradient id="wk-sea" gradientUnits="userSpaceOnUse" x1="-450" y1="0" x2="450" y2="0">
                <stop offset="0" stop-color="#2F6EA6" stop-opacity="0"/><stop offset="0.12" stop-color="#2F6EA6"/>
                <stop offset="0.88" stop-color="#2F6EA6"/><stop offset="1" stop-color="#2F6EA6" stop-opacity="0"/>
              </linearGradient>
              <linearGradient id="wk-sand" gradientUnits="userSpaceOnUse" x1="-450" y1="0" x2="450" y2="0">
                <stop offset="0" stop-color="#D9B77E" stop-opacity="0"/><stop offset="0.12" stop-color="#D9B77E"/>
                <stop offset="0.88" stop-color="#D9B77E"/><stop offset="1" stop-color="#D9B77E" stop-opacity="0"/>
              </linearGradient>
              <linearGradient id="wk-foam" gradientUnits="userSpaceOnUse" x1="-450" y1="0" x2="450" y2="0">
                <stop offset="0" stop-color="#EAF4FF" stop-opacity="0"/><stop offset="0.12" stop-color="#EAF4FF"/>
                <stop offset="0.88" stop-color="#EAF4FF"/><stop offset="1" stop-color="#EAF4FF" stop-opacity="0"/>
              </linearGradient>
            </defs>
            <rect x="-450" y="-49" width="900" height="26" fill="url(#wk-sea)"/>
            <path id="wk-swell" fill="none" stroke="url(#wk-foam)" stroke-width="0.8" opacity="0.45"/>
            <g id="wk-sail">
              <path d="M-14 0 L14 0 L10 5 L-10 5 Z" fill="#1F3A5F"/>
              <path d="M0 0 V-28" stroke="#E8EDF4" stroke-width="1.2"/>
              <path d="M1 -2 L1 -27 L14 -2 Z" fill="#F2F6FB"/>
              <path d="M-1 -2 L-1 -22 L-11 -2 Z" fill="#FFC9A0"/>
            </g>
            <g id="wk-motor">
              <path id="wk-wake" fill="none" stroke="#EAF4FF" stroke-width="1.4" stroke-linecap="round"/>
              <path d="M-18 -3 L14 -3 L19 -7 L21 -6 L16 3 L-15 3 Z" fill="#F2F6FB"/>
              <path d="M-15 0 L17 0" stroke="#FF5F52" stroke-width="1.4"/>
              <path d="M-8 -3 L-6 -10 L6 -10 L9 -3 Z" fill="#DCE4EE"/>
              <path d="M-4 -9 L-3 -5 L4 -5 L5 -9 Z" fill="#3D8BFF"/>
            </g>
            <path d="M-450 40 L-450 -26 C-300 -28 -150 -25 0 -27 C150 -29 300 -25 450 -26 L450 40 Z" fill="url(#wk-sand)"/>
            <path id="wk-shore" fill="none" stroke="url(#wk-foam)" stroke-width="1.6" stroke-linecap="round"/>
            <path d="M-120 -8 l3 -1 M-60 4 l2 -1 M40 -5 l3 -1 M110 6 l2 -1 M-180 10 l3 -1 M170 -10 l3 -1" stroke="#B8955E" stroke-width="1.2" stroke-linecap="round"/>
            <path d="M-250 -14 q4 -6 8 0 M210 -16 q3 -5 6 0" stroke="#F2F6FB" stroke-width="1.2" fill="none"/>
          </g>
          <ellipse id="wk-sh" cx="12" cy="1" rx="38" ry="3.2" fill="#000" opacity="0"/>
          <g id="wk-bench" opacity="0">
            <path d="M-14 -24 H44 M-12 -24 V0 M42 -24 V0 M-10 -12 H40" stroke="#4A3828" stroke-width="2.6" stroke-linecap="round"/>
            <rect x="-16" y="-27" width="62" height="4" rx="1.5" fill="#7A5A40"/>
            <path d="M-15 -34 V-47 M45 -34 V-47" stroke="#4A3828" stroke-width="2.4"/>
            <rect x="-16" y="-48" width="62" height="3.6" rx="1.5" fill="#7A5A40"/>
            <rect x="-16" y="-40" width="62" height="3.6" rx="1.5" fill="#6B4E36"/>
          </g>
          <path id="wk-root" d="M-18 1 C-14 -7 -6 -9 -1 -5 C2 -2.6 5 -7 9 -4.6 C12 -2.6 15 -1 20 1 Z" fill="#8A6446" stroke="#5A4030" stroke-width="1" opacity="0"/>
          <ellipse id="wk-puddle" cx="-14" cy="0.5" rx="15" ry="2.6" fill="#7FA6D6" opacity="0"/>
        </g>
        ${dino}
        <g id="wk-f" transform="translate(${this.FX} ${this.FY}) scale(${this.FS})">
          ${personSvg('f-', {
    shirt: '#FF7A1A', pants: SKIN, shoes: '#B83A3A', leg: SKIN, skirt: '#1F8A5B', hair: '#6B3A1E',
    hat: `<g id="f-pony"><path d="M-6.6 -3 C-11 -2 -13 4 -11.4 10 C-10.6 6 -9 2.6 -6 1 Z" fill="#6B3A1E"/></g>
      <path d="M-7.8 2 C-8.8 -6 -4 -10.2 1.2 -9.8 C6 -9.4 8.4 -6.6 8 -3.2 C5 -6 1.4 -5.8 -1.6 -4.8 C-3 -2.4 -4 1.4 -4.6 4 C-6.4 4.2 -7.6 3.6 -7.8 2 Z" fill="#6B3A1E"/>
      <circle cx="-7" cy="-2.6" r="1.4" fill="#22E07A"/>
      <path id="f-lash" d="M5.3 -2.4 L6.4 -3.4" stroke="#0B1017" stroke-width="0.6"/>`,
    extra: `<g id="f-ice" opacity="0">
      <path d="M-2.4 0 L2.4 0 L0 10 Z" fill="#D9A45A"/>
      <path d="M-2 2 L1.2 7 M0.6 1 L-1 6" stroke="#B07B2E" stroke-width="0.5"/>
      <circle id="f-scoop" cx="0" cy="-2.2" r="3.2" fill="#FF9BB3"/>
    </g>`,
  })}
        </g>
        <g id="wk-m">
          ${personSvg('m-', {
    shirt: '#2A62B8', pants: '#2A3445', shoes: '#5A3A22', longSleeves: true, longPants: true, hair: '#7A6A5A',
    hat: `<path d="M-7.8 2 C-8.4 -2 -7.6 -4.4 -6.4 -5.4 C-5.4 -2.6 -4.6 0.2 -4.2 3.4 C-6 3.8 -7.4 3.4 -7.8 2 Z" fill="#7A6A5A"/>
      <g id="m-toupee"><path d="${toupee}" fill="#4A3426"/></g>
      <circle id="m-nose" cx="8.4" cy="1.2" r="2" fill="#FF3B30" opacity="0"/>
      <circle id="m-glow" cx="8.4" cy="1.2" r="5" fill="#FF3B30" opacity="0"/>
      <ellipse id="m-cream" cx="7.4" cy="2.4" rx="4" ry="3.4" fill="#FF9BB3" opacity="0"/>
      <path id="m-tongue" d="M6.8 5 Q8.6 5.6 8.4 7" stroke="#E2577A" stroke-width="1.6" fill="none" stroke-linecap="round" opacity="0"/>`,
    extra: `<g id="m-phone" opacity="0"><rect x="-2.2" y="-4.4" width="4.4" height="8" rx="1" fill="#0B1017"/><rect x="-1.6" y="-3.6" width="3.2" height="6" fill="#3D8BFF"/></g>`,
  })}
        </g>
        ${umbrella}
        <g id="tp-fly" opacity="0"><path d="${toupee}" fill="#4A3426"/></g>
        <g id="wk-scoop" opacity="0"><circle r="3.2" fill="#FF9BB3"/></g>
        <g id="wk-zzz" opacity="0">
          <text x="0" y="0" font-size="7" font-weight="700" fill="#E8EDF4" font-family="Roboto, system-ui, sans-serif" style="stroke:none">Z</text>
          <text x="5" y="-7" font-size="9" font-weight="700" fill="#E8EDF4" font-family="Roboto, system-ui, sans-serif" style="stroke:none">Z</text>
          <text x="11" y="-16" font-size="11" font-weight="700" fill="#E8EDF4" font-family="Roboto, system-ui, sans-serif" style="stroke:none">Z</text>
        </g>
        <g id="wk-drops">${drops}</g>
        <rect id="wk-flash" x="-400" y="-300" width="900" height="420" fill="#FFFFFF" opacity="0"/>`;
    },

    init() {
      let s = 0;
      let e = 0;
      this.segs = [];
      this.events = [];
      this.PLAN.forEach((g) => {
        if (g.ev) {
          const ev = { ...g, at: s };
          this.events.push(ev);
          if (g.ev === 'dino') {
            // The chase covers ground: it gets a flat stretch of its own.
            let len = 0;
            for (let x = 0; x < g.dur; x += 1 / 240) len += this._dinoSpeed(x) / 240;
            ev.travel = len;
            this.segs.push({ len, v: 1, s0: s, e0: e, s1: s + len });
            s += len;
          }
          return;
        }
        this.segs.push({ ...g, s0: s, e0: e, s1: s + g.len });
        s += g.len;
        e += g.rise || 0;
      });
      this.L = s;
      this.s = 0;
      this.vel = 0;
      this.ev = null;       // running event
      this.evT = 0;
      this.done = new Set();
      this.phM = 0;
      this.phF = 0.3;
      this.dPh = 0;
      this.gag = null;
      this.gagT = 0;
      this.drops = null;
      this.wet = 0;
    },

    _seg(s) {
      const q = wrap(s, 0, this.L);
      return this.segs.find((g) => q >= g.s0 && q < g.s1) || this.segs[this.segs.length - 1];
    },

    terrain(s) {
      const q = wrap(s, 0, this.L);
      const g = this._seg(q);
      if (!g.rise) return g.e0;
      return g.e0 + g.rise * ease(clamp((q - g.s0) / g.len, 0, 1));
    },

    /** Speed for this frame; slows down into each stop. */
    plan(dt, pace) {
      if (this.ev) {
        const ev = this.ev;
        this.evT += dt;
        if (ev.ev === 'dino') {
          this.vel = this._dinoSpeed(this.evT);
          // Blend from the speed they came with, so nothing jerks.
          if (this.evT < 0.6 && ev.v0 !== undefined) this.vel = lerp(ev.v0, this.vel, ease(this.evT / 0.6));
          this.s = Math.min(ev.at + ev.travel, this.s + this.vel * dt);
        } else this.vel = 0;
        if (this.evT >= ev.dur || pace < 0.02) {
          this.done.add(ev.ev);
          this.ev = null;
        }
        return this.vel;
      }
      const g = this._seg(this.s);
      let vt = g.v * this.speed * pace;
      const next = this.events.find((x) => !this.done.has(x.ev) && x.at >= this.s - 0.5);
      if (next && pace > 0.02) {
        const dp = next.at - this.s;
        // Tripping and the dinosaur happen at full walking speed, the others brake gently.
        if (next.ev !== 'trip' && next.ev !== 'dino' && dp < 120) vt = Math.min(vt, Math.sqrt(2 * 40 * Math.max(0, dp)));
        if (next.ev === 'dino') {
          // Walks straight into the chase: no stop, no jump.
          if (dp <= this.vel * dt) {
            const v = dp / Math.max(dt, 1e-3);
            this.s = next.at; this.ev = next; this.evT = 0; this.ev.v0 = this.vel;
            return v;
          }
        } else if (dp <= Math.max(this.vel * dt, next.ev === 'trip' ? 1.2 : 0.05)) {
          // Arrives at the stop: the braking has brought the speed close to zero.
          const v = dp / Math.max(dt, 1e-3);
          this.s = next.at; this.vel = 0; this.ev = next; this.evT = 0;
          return v;
        }
      }
      const acc = vt > this.vel ? 40 : 90;
      this.vel += clamp(vt - this.vel, -acc * dt, acc * dt);
      this.s += this.vel * dt;
      if (this.s >= this.L) { this.s -= this.L; this.done.clear(); }
      return this.vel;
    },

    /** World speed during the chase: walk, stop, run, stop, walk on. */
    _dinoSpeed(et) {
      const V = this.speed * 0.85;
      const R = this.speed * 2.7;
      const k = (a, b) => ease(clamp((et - a) / (b - a), 0, 1));
      if (et < 0.9) return V;
      if (et < 1.6) return V * (1 - k(0.9, 1.6));
      if (et < 2.6) return 0;
      if (et < 3.1) return R * k(2.6, 3.1);
      if (et < 6.9) return R;
      if (et < 7.5) return R * (1 - k(6.9, 7.5));
      if (et < 12.9) return 0;
      return V * k(12.9, 13.6);
    },
    /** Piecewise keys [time, value, ease]. */
    _kf(keys, x) {
      if (x <= keys[0][0]) return keys[0][1];
      for (let i = 1; i < keys.length; i += 1) {
        if (x <= keys[i][0]) {
          const a = keys[i - 1];
          const b = keys[i];
          let f = (x - a[0]) / (b[0] - a[0] || 1);
          if (b[2]) f = ease(f);
          return a[1] + (b[1] - a[1]) * f;
        }
      }
      return keys[keys.length - 1][1];
    },
    /** Pose from a gait at a given ground speed, with its own phase. */
    _gait(key, run, ground, lean = 0) {
      const g = run ? GAITS.run : GAITS.walk;
      const amp = run ? clamp(0.55 + ground / 160, 0.6, 1.05) : clamp(0.62 + ground / 110, 0.62, 1.0);
      this[key] = (this[key] || 0) + (ground * this.dtNow) / strideOf(g, amp);
      return gaitPose(g, this[key], amp, clamp(ground / (run ? 25 : 12), 0, 1), lean);
    },
    /** The dinosaur: stomping legs, roaring jaw, and later a very guilty look. */
    _dino(el, et, dWorld, dt, t) {
      const root = el('wk-dino');
      if (et < 0 || et > 12.9) { root.setAttribute('opacity', '0'); return; }
      const D = this.DINO;
      const k = (a, b) => ease(clamp((et - a) / (b - a), 0, 1));
      const x = this._kf(D.x, et);
      const vx = (this._kf(D.x, et + 0.02) - this._kf(D.x, et - 0.02)) / 0.04;
      const flip = et > 10.55;
      const sc = this._kf(D.size, et);
      const ground = Math.max(0, ((vx + dWorld) * (flip ? -1 : 1)) / sc);
      const moving = ground > 2;
      const A = moving ? clamp(6 + ground * 0.08, 6, 18) : 0;
      this.dPh += (ground * dt) / (4 * Math.max(A, 6));

      let lean = 0;
      let head = 0;
      let jaw = 0;
      let tail = Math.sin(t * 5) * 4;
      let arm = 0;
      let brow = 'M27 -89 L37 -85';          // angry
      let pupil = 2;
      let roar = false;
      let tear = -1;
      if (et < 1.6) { lean = 6; head = -4; jaw = 4; } else if (et < 2.6) {
        lean = -8 * k(1.6, 1.9);
        head = -18 * k(1.6, 1.9) + Math.sin(t * 40) * 2;
        jaw = 28 * k(1.6, 1.85) * (1 - k(2.4, 2.6));
        roar = jaw > 8;
        tail = 10;
      } else if (et < 6.9) {
        lean = 8;
        head = -4 + Math.sin(t * 6) * 3;
        jaw = 6 + Math.max(0, Math.sin(t * 7)) * 18;
        tail = Math.sin(t * 6) * 6;
        arm = Math.sin(t * 14) * 25;
      } else if (et < 8.3) {
        // Skids to a stop right in front of her, surprised.
        lean = et < 7.6 ? -14 : -6;
        head = -7;
        jaw = et < 7.6 ? 4 : 0;
        tail = 6;
        brow = 'M27 -89.6 L37 -89.6';
        pupil = et < 7.6 ? 2 : 1.2;
      } else {
        const f = k(8.3, 8.9);
        lean = flip ? 10 : 6 * f;
        head = flip ? 6 : 16 * f;
        tail = flip ? -10 + Math.sin(t * 10) * 4 : -16 * f;
        arm = 30 * f;
        brow = 'M27 -86 L37 -90';            // sad
        if (et > 9.2 && !flip) tear = ((et - 9.2) / 0.7) % 1;
      }

      const bob = moving ? Math.abs(Math.sin(this.dPh * Math.PI * 2)) * 2.5 * (A / 18) : 0;
      const footAt = (q) => {
        const p = wrap(q, 0, 1);
        if (p < 0.5) return [A - 4 * A * p, 0];
        const f = (p - 0.5) / 0.5;
        return [-A + 2 * A * ease(f), -A * 0.7 * Math.sin(f * Math.PI)];
      };
      const leg = (sfx, hip, q) => {
        const f = footAt(q);
        const ankle = [hip[0] + f[0], f[1] - 3];
        const ka = ik(hip, ankle, 19, 20, 1);
        const kb = ik(hip, ankle, 19, 20, -1);
        const knee = ka[0] >= kb[0] ? ka : kb;
        el(`dn-th${sfx}`).setAttribute('d', capsule(hip, knee, 8, 5));
        el(`dn-sh${sfx}`).setAttribute('d', capsule(knee, ankle, 4.6, 3));
        el(`dn-fo${sfx}`).setAttribute('transform', `translate(${pt(ankle)}) rotate(${(f[1] < 0 ? clamp(-f[1] * 2, 0, 25) : 0).toFixed(2)})`);
      };
      leg('2', [4, -38 - bob], this.dPh + 0.5);
      leg('', [-2, -38 - bob], this.dPh);

      const y = -(this.terrain(this.s + x * this.scale) - this.terrain(this.s)) / this.scale;
      root.setAttribute('opacity', '1');
      root.setAttribute('transform', `translate(${x.toFixed(2)} ${y.toFixed(2)}) scale(${(flip ? -sc : sc).toFixed(3)} ${sc.toFixed(3)})`);
      el('dn-up').setAttribute('transform', `translate(0 ${(-bob).toFixed(2)}) rotate(${lean.toFixed(2)} 0 -38)`);
      el('dn-head').setAttribute('transform', `rotate(${head.toFixed(2)} 16 -68)`);
      el('dn-jaw').setAttribute('transform', `rotate(${jaw.toFixed(2)} 16 -70)`);
      const jr = (p) => rotAround(p, [16, -70], jaw);
      el('dn-mouth').setAttribute('d', `M16 -70 L53 -74.6 L${pt(jr([52, -73.2]))} L${pt(jr([34, -71.8]))} Z`);
      el('dn-tail').setAttribute('transform', `rotate(${tail.toFixed(2)} -16 -52)`);
      el('dn-arm').setAttribute('transform', `rotate(${arm.toFixed(2)} 16 -52)`);
      el('dn-brow').setAttribute('d', brow);
      el('dn-pupil').setAttribute('r', String(pupil));
      el('dn-roar').setAttribute('opacity', roar ? (0.5 + 0.5 * Math.sin(t * 30)).toFixed(2) : '0');
      el('dn-tear').setAttribute('opacity', tear >= 0 ? (1 - tear).toFixed(2) : '0');
      el('dn-tear').setAttribute('transform', `translate(0 ${(Math.max(0, tear) * 12).toFixed(2)})`);
      // Dust when it skids to a stop.
      for (let i = 0; i < 4; i += 1) {
        const f = clamp((et - 6.95 - i * 0.08) / 0.8, 0, 1);
        const d = el(`dn-dust${i}`);
        d.setAttribute('opacity', f > 0 && f < 1 ? ((1 - f) * 0.55).toFixed(2) : '0');
        d.setAttribute('cx', (-4 - i * 9 - f * 12).toFixed(2));
        d.setAttribute('cy', (-3 - f * 7).toFixed(2));
        d.setAttribute('r', (3 + f * 6).toFixed(2));
      }
    },

    /* --- small helpers --- */
    _arm(P, near, hand, side) {
      if (near) { P.hand = hand; P.elbow = ik(P.shoulder, hand, 14, 13, side); } else { P.hand2 = hand; P.elbow2 = ik(P.shoulder, hand, 14, 13, side); }
    },
    /** Knee that always bends forward. */
    _knee(hip, ankle) {
      const a = ik(hip, ankle, LEG.thigh, LEG.shin, 1);
      const b = ik(hip, ankle, LEG.thigh, LEG.shin, -1);
      const mx = (hip[0] + ankle[0]) / 2;
      return a[0] - mx >= b[0] - mx ? a : b;
    },
    _toF(p) { return [(p[0] - this.FX) / this.FS, (p[1] - this.FY) / this.FS]; },
    _fromF(p) { return [this.FX + p[0] * this.FS, this.FY + p[1] * this.FS]; },
    _mouth(el, p, kind) {
      const m = el(`${p}mouth`);
      const shapes = {
        calm: ['M5 4.6 Q6.2 4.9 7.2 4.3', 'none'],
        smile: ['M4.6 4.1 Q6.2 5.8 7.8 3.8', 'none'],
        laugh: ['M4.6 3.6 Q6.4 7.4 8.2 3.6 Z', '#7A2A20'],
        open: ['M5.4 3.4 a1.4 1.8 0 1 0 0.01 0 Z', '#5A2A20'],
        frown: ['M5 5.2 Q6.2 4 7.4 5.2', 'none'],
      };
      const [d, fill] = shapes[kind] || shapes.calm;
      m.setAttribute('d', d);
      m.setAttribute('fill', fill);
    },
    /** Shaking with laughter: shoulders and head bounce, hand to the mouth. */
    _laugh(P, t, k, near = true) {
      const b = Math.abs(Math.sin(t * 16)) * 1.4 * k;
      P.shoulder = [P.shoulder[0], P.shoulder[1] + b];
      P.head = [P.head[0] - 0.6 * k, P.head[1] + b * 1.2];
      P.headTilt = lerp(P.headTilt || 0, -10, k);
      if (near) this._arm(P, true, lerpPt(P.hand, [P.head[0] + 7, P.head[1] + 5], k), -1);
      this._arm(P, false, lerpPt(P.hand2, [P.shoulder[0] + 6, P.shoulder[1] + 18], k), -1);
    },
    /** Sitting in the sand: knees up, one hand behind on the ground. */
    _sitSand(P, k, lean = -8) {
      const kneeUp = (hip, ankle) => {
        const a = ik(hip, ankle, LEG.thigh, LEG.shin, 1);
        const b = ik(hip, ankle, LEG.thigh, LEG.shin, -1);
        return a[1] <= b[1] ? a : b;
      };
      const H = lerpPt(P.hip, [-1, -9.5], k);
      const dx = H[0] - P.hip[0];
      const dy = H[1] - P.hip[1];
      P.hip = H;
      P.shoulder = rotAround([P.shoulder[0] + dx, P.shoulder[1] + dy], H, lean * k);
      P.head = rotAround([P.head[0] + dx, P.head[1] + dy], H, lean * k);
      P.ankle = lerpPt(P.ankle, [25, -3], k);
      P.ankle2 = lerpPt(P.ankle2, [21, -3], k);
      P.footAng = lerp(P.footAng || 0, -14, k);
      P.footAng2 = lerp(P.footAng2 || 0, -14, k);
      P.foot = [P.ankle[0], 0];
      P.foot2 = [P.ankle2[0], 0];
      P.knee = k > 0.5 ? kneeUp(P.hip, P.ankle) : this._knee(P.hip, P.ankle);
      P.knee2 = k > 0.5 ? kneeUp(P.hip, P.ankle2) : this._knee(P.hip, P.ankle2);
      this._arm(P, true, lerpPt(P.hand, [P.knee[0] - 1, P.knee[1] - 1], k), -1);
      this._arm(P, false, lerpPt(P.hand2, [H[0] - 12, -1.5], k), 1);
    },
    /** How much of the screen column at x the beach covers (0..1), for the trees behind it. */
    sceneMask(x) {
      if (this._beachCX === null || this._beachCX === undefined) return 0;
      const half = 450 * this.scale;
      return clamp((half - Math.abs(x - this._beachCX)) / (90 * this.scale), 0, 1);
    },

    _sit(P, k, lean = -4) {
      const hip = [-2, -24.6];
      const H = lerpPt(P.hip, hip, k);
      const dx = H[0] - P.hip[0];
      const dy = H[1] - P.hip[1];
      P.hip = H;
      P.shoulder = rotAround([P.shoulder[0] + dx, P.shoulder[1] + dy], H, lean * k);
      P.head = rotAround([P.head[0] + dx, P.head[1] + dy], H, lean * k);
      P.ankle = lerpPt(P.ankle, [18, -3], k);
      P.ankle2 = lerpPt(P.ankle2, [14, -3], k);
      P.footAng = lerp(P.footAng || 0, 0, k);
      P.footAng2 = lerp(P.footAng2 || 0, 0, k);
      P.foot = [P.ankle[0], 0];
      P.foot2 = [P.ankle2[0], 0];
      P.knee = this._knee(P.hip, P.ankle);
      P.knee2 = this._knee(P.hip, P.ankle2);
      this._arm(P, true, lerpPt(P.hand, [H[0] + 15, H[1] - 3], k), -1);
      this._arm(P, false, lerpPt(P.hand2, [H[0] + 13, H[1] - 2], k), -1);
    },

    update(el, c) {
      const t = c.t;
      this.dtNow = c.dt;
      const g = GAITS.walk;
      const vL = this.vel / this.scale;
      const ampM = clamp(0.62 + vL / 110, 0.62, 1.0);
      const ampF = clamp(0.62 + vL / 100, 0.62, 1.0);
      this.phM += (vL * c.dt) / strideOf(g, ampM);
      this.phF += ((vL / this.FS) * c.dt) / strideOf(g, ampF);
      const wW = clamp(vL / 12, 0, 1);
      // Uphill they lean forward a little, downhill back.
      const slope = this.terrain(this.s + 8) - this.terrain(this.s - 8);
      const lean = clamp(slope * 0.35, -2.5, 4);
      const M = gaitPose(g, this.phM, ampM, wW, lean);
      const F = gaitPose(g, this.phF, ampF, wW, lean);

      const ev = this.ev ? this.ev.ev : null;
      const et = this.evT;
      let hold = true;
      let mouthM = 'calm';
      let mouthF = 'smile';

      // Stand-still comedy for bad weather.
      const standing = this.vel < 5 && !ev;
      let reason = standing ? moodReason(c.mood) : null;
      // In snow they huddle together instead of fighting over the umbrella.
      if (reason && (c.look.snow || 0) > 0) reason = 'cold';
      if (reason && this.GAG[reason]) {
        if (this.gag !== reason) { this.gag = reason; this.gagT = 0; }
        this.gagT += c.dt;
        if (this.gagT >= this.GAG[reason]) this.gagT -= this.GAG[reason];
      } else { this.gag = null; this.gagT = 0; }
      const gag = this.gag;
      const gt = this.gagT;

      // ---------- holding hands ----------
      // k blends from the current arm pose (0) to holding hands (1).
      const handsMeet = (k = 1) => {
        const fsh = this._fromF(F.shoulder);
        const H = [(M.shoulder[0] + fsh[0]) / 2, M.hip[1] - 3 + Math.sin(this.phM * Math.PI * 2) * 1.2 * wW];
        this._arm(M, false, lerpPt(M.hand2, H, k), -1);
        this._arm(F, true, lerpPt(F.hand, this._toF(H), k), -1);
      };
      let holdK = 1;

      // ---------- trip over the root ----------
      el('wk-root').setAttribute('opacity', '0');
      const rootEv = this.events.find((x) => x.ev === 'trip');
      const rootX = (rootEv.at - this.s) / this.scale + 9;
      if (rootX > -60 && rootX < 220) {
        el('wk-root').setAttribute('opacity', '1');
        const ry = -(this.terrain(rootEv.at) - this.terrain(this.s)) / this.scale;
        el('wk-root').setAttribute('transform', `translate(${rootX.toFixed(2)} ${ry.toFixed(2)})`);
      }
      if (ev === 'trip') {
        hold = false;
        const k = (x0, x1) => ease(clamp((et - x0) / (x1 - x0), 0, 1));
        const pitch = et < 0.3 ? 30 * k(0, 0.3) : et < 1.1 ? 30 - 8 * Math.sin((et - 0.3) * 9) : 30 * (1 - k(1.1, 1.6));
        // Stumbling steps forward, then feet together again.
        const stepA = et > 0.3 && et < 1.1 ? Math.max(0, Math.sin((et - 0.3) * 11)) * 5 : 0;
        const stepB = et > 0.3 && et < 1.1 ? Math.max(0, -Math.sin((et - 0.3) * 11)) * 5 : 0;
        const fwd = Math.sin(clamp(et / 1.2, 0, 1) * Math.PI) * 7;
        M.hip = [M.hip[0] + fwd, M.hip[1] + 1.5 * k(0, 0.3) * (1 - k(1.1, 1.6))];
        M.ankle = [9 + fwd * 1.4, -3 - stepA];
        M.ankle2 = [-4 + fwd * 0.8, -3 - stepB];
        M.footAng = 0; M.footAng2 = 0;
        M.foot = [M.ankle[0], 0]; M.foot2 = [M.ankle2[0], 0];
        M.knee = this._knee(M.hip, M.ankle);
        M.knee2 = this._knee(M.hip, M.ankle2);
        M.shoulder = rotAround([M.hip[0] + 1, M.hip[1] - LEG.torso], M.hip, pitch);
        M.head = rotAround([M.hip[0] + 4.2, M.hip[1] - LEG.torso - 10.5], M.hip, pitch);
        if (et > 0.25 && et < 1.4) {
          // Arms windmill.
          const a = -et * 15;
          this._arm(M, true, [M.shoulder[0] + Math.cos(a) * 20, M.shoulder[1] + Math.sin(a) * 20], -1);
          this._arm(M, false, [M.shoulder[0] + Math.cos(a + 2.4) * 20, M.shoulder[1] + Math.sin(a + 2.4) * 20], -1);
          mouthM = 'open';
        } else if (et >= 1.6 && et < 3.1) {
          // Scratches the back of his head, embarrassed.
          M.headTilt = 10;
          this._arm(M, true, [M.head[0] - 3 + Math.sin(t * 14) * 1.2, M.head[1] - 6], 1);
          mouthM = 'frown';
        }
        if (et < 0.5) mouthF = 'open';
        else if (et < 3.2) { this._laugh(F, t, k(0.5, 0.8) * (1 - k(2.9, 3.3))); mouthF = 'laugh'; }
      }

      // ---------- a dinosaur chases them ----------
      const dWorld = this.vel / this.scale;
      let manOff = 0;
      let manFlip = false;
      let femFlip = false;
      let lookM = false;
      let lookF = false;
      let jump = 0;
      if (ev === 'dino') {
        const D = this.DINO;
        manOff = this._kf(D.man, et);
        const dMan = (this._kf(D.man, et + 0.02) - this._kf(D.man, et - 0.02)) / 0.04;
        manFlip = et > 10.55 && et < 12.6;
        // They keep holding hands until the roar, and take hands again at the end.
        const kk = (a, b) => ease(clamp((et - a) / (b - a), 0, 1));
        holdK = et < 7 ? 1 - kk(1.9, 2.35) : kk(13.1, 13.55);
        hold = holdK > 0.001;
        // They hear it, look back, jump with fright and run.
        jump = -Math.sin(clamp((et - 2.25) / 0.35, 0, 1) * Math.PI) * 6;
        // Poses blend into the run instead of switching at once.
        const mixPose = (A, B, f) => {
          const o = {};
          Object.keys(B).forEach((key) => {
            const a = A[key];
            const b = B[key];
            if (Array.isArray(b) && Array.isArray(a)) o[key] = lerpPt(a, b, f);
            else if (typeof b === 'number' && typeof a === 'number') o[key] = lerp(a, b, f);
            else o[key] = b;
          });
          return o;
        };
        const into = ease(clamp((et - 2.6) / 0.3, 0, 1));
        if (et > 2.6 && et < 7.95) Object.assign(M, mixPose({ ...M }, this._gait('phMr', true, dWorld + dMan), into));
        else if (manFlip) Object.assign(M, this._gait('phMb', false, Math.abs(dMan)));
        if (et > 2.6 && et < 7.55) Object.assign(F, mixPose({ ...F }, this._gait('phFr', true, dWorld / this.FS), into));
        if (et > 1.9 && et < 2.45) { lookM = true; lookF = true; }
        if (et > 3.6 && et < 4.3) lookM = true;
        if (et > 1.9 && et < 7.95) mouthM = 'open';
        if (et > 1.9 && et < 7.6) mouthF = 'open';
        if (et >= 7.95 && et < 10.55) {
          // He has run on far ahead and peeks back, trembling.
          lookM = true;
          const tr = tremor(t) * 0.5;
          M.shoulder = [M.shoulder[0] + tr, M.shoulder[1] + 1];
          M.head = [M.head[0] + tr, M.head[1] + 1.2];
          M.headTilt = 6;
          this._arm(M, true, [M.head[0] + 6, M.head[1] + 9], -1);
          this._arm(M, false, [M.head[0] + 4, M.head[1] + 10], -1);
          mouthM = et < 10 ? 'open' : 'calm';
        }
        if (manFlip) mouthM = 'smile';
        if (et >= 12.6 && et < 13.3) {
          // Back with her, a little embarrassed.
          M.headTilt = 10;
          this._arm(M, true, [M.head[0] - 3 + Math.sin(t * 14) * 1.2, M.head[1] - 6], 1);
          mouthM = 'smile';
        }
        femFlip = et >= 7.6 && et < 10.5;
        if ((et >= 7.7 && et < 8.3) || (et >= 10.5 && et < 13.1)) {
          this._arm(F, true, [F.hip[0] + 6, F.hip[1] - 2], 1);
          this._arm(F, false, [F.hip[0] - 5, F.hip[1] - 2], -1);
          F.headTilt = -6;
          mouthF = 'frown';
        }
        if (et >= 8.3 && et < 10.5) {
          // She tells the dinosaur off, wagging her finger.
          leanPose(F, 6);
          // As it shrinks she looks and points down at it.
          const down = ease(clamp((et - 8.6) / 1.0, 0, 1));
          this._arm(F, true, [F.shoulder[0] + 21 - down * 3, F.shoulder[1] - 5 + down * 13 + Math.sin(t * 14) * 3], -1);
          this._arm(F, false, [F.hip[0] - 5, F.hip[1] - 2], -1);
          F.headTilt = lerp(-10, 14, down);
          mouthF = Math.sin(t * 11) > 0 ? 'open' : 'frown';
        }
        if (et >= 13.3) mouthF = 'smile';
      }
      this._dino(el, ev === 'dino' ? et : -1, dWorld, c.dt, t);

      // ---------- bench: sit, he nods off, she pokes him ----------
      const benchEv = this.events.find((x) => x.ev === 'bench');
      const benchX = (benchEv.at - this.s) / this.scale;
      el('wk-bench').setAttribute('opacity', benchX > -120 && benchX < 260 ? '1' : '0');
      el('wk-bench').setAttribute('transform', `translate(${benchX.toFixed(2)} ${(-(this.terrain(benchEv.at) - this.terrain(this.s)) / this.scale).toFixed(2)})`);
      let zzz = 0;
      if (ev === 'bench') {
        const k = (x0, x1) => ease(clamp((et - x0) / (x1 - x0), 0, 1));
        const sit = k(0.2, 1.3) * (1 - k(7.6, 8.7));
        this._sit(M, sit);
        const FF = { ...F };
        this._sit(F, sit, -4 - 10 * k(1.5, 2.4) * (1 - k(5.6, 6.0)));
        hold = false;
        if (sit > 0.4) {
          // His arm around her shoulders, blended in as they sit.
          const sh = this._fromF(F.shoulder);
          this._arm(M, false, lerpPt(M.hand2, [sh[0] + 3, sh[1] + 3], ease(clamp((sit - 0.4) / 0.5, 0, 1))), -1);
          mouthF = 'smile';
        }
        if (et > 2.6 && et < 5.6) {
          // Nods off.
          const nod = k(2.6, 3.4);
          M.headTilt = 24 * nod + Math.sin(t * 2) * 3 * nod;
          M.head = [M.head[0] + 1.5 * nod, M.head[1] + 2.5 * nod];
          zzz = nod;
          mouthM = 'open';
        }
        if (et >= 5.2 && et < 5.8) {
          // She pokes him.
          this._arm(F, true, this._toF([M.shoulder[0] + 6, M.shoulder[1] + 6]), -1);
          mouthF = 'frown';
        }
        if (et >= 5.6 && et < 6.2) {
          // He startles.
          const j = Math.sin(clamp((et - 5.6) / 0.5, 0, 1) * Math.PI);
          M.hip = [M.hip[0], M.hip[1] - 4 * j];
          M.shoulder = [M.shoulder[0], M.shoulder[1] - 5 * j];
          M.head = [M.head[0], M.head[1] - 5 * j];
          M.headTilt = -6;
          mouthM = 'open';
          M.knee = this._knee(M.hip, M.ankle);
          M.knee2 = this._knee(M.hip, M.ankle2);
        }
        if (et >= 6.2 && et < 7.6) mouthF = 'laugh';
        void FF;
      }
      el('wk-zzz').setAttribute('opacity', (zzz * (0.6 + 0.4 * Math.sin(t * 3))).toFixed(2));
      el('wk-zzz').setAttribute('transform', `translate(${(M.head[0] + 6).toFixed(2)} ${(M.head[1] - 12 - ((t * 6) % 6)).toFixed(2)})`);

      // ---------- beach: sit in the sand and watch the boats ----------
      const beachEv = this.events.find((x) => x.ev === 'beach');
      const beachX = (beachEv.at - this.s) / this.scale;
      const beachOn = beachX > -700 && beachX < 700;
      el('wk-beach').setAttribute('opacity', beachOn ? '1' : '0');
      this._beachCX = beachOn ? this.anchor[0] + beachX * this.scale : null;
      // On the sand the couple casts its own shadow.
      el('wk-sh').setAttribute('opacity', (0.22 * clamp((420 - Math.abs(beachX)) / 40, 0, 1)).toFixed(2));
      if (beachOn) {
        el('wk-beach').setAttribute('transform', `translate(${beachX.toFixed(2)} 0)`);
        // Gentle swell lines on the water and foam along the shore.
        const swell = [];
        for (let r = 0; r < 3; r += 1) {
          const y = -45 + r * 7;
          let d = `M-430 ${y}`;
          for (let x = -420; x <= 430; x += 20) d += ` L${x} ${(y + Math.sin(x * 0.05 + t * (1.2 + r * 0.3) + r) * 0.9).toFixed(2)}`;
          swell.push(d);
        }
        el('wk-swell').setAttribute('d', swell.join(' '));
        let shore = 'M-430 -24.5';
        for (let x = -420; x <= 430; x += 15) shore += ` L${x} ${(-24.5 + Math.sin(x * 0.04 - t * 1.6) * 1.1 + Math.sin(t * 0.9) * 0.6).toFixed(2)}`;
        el('wk-shore').setAttribute('d', shore);
      }
      // Boats: a sailboat drifts by slowly, later a motorboat speeds past.
      const be = ev === 'beach' ? et : -1;
      const sailX = be >= 0 ? lerp(300, -260, be / 13) : 400;
      const motX = be >= 4 ? lerp(330, -330, (be - 4) / 4.2) : 450;
      el('wk-sail').setAttribute('transform', `translate(${sailX.toFixed(2)} ${(-35 + Math.sin(t * 1.4) * 0.6).toFixed(2)}) rotate(${(Math.sin(t * 1.1) * 2).toFixed(2)}) scale(0.55)`);
      el('wk-motor').setAttribute('transform', `translate(${motX.toFixed(2)} ${(-29.5 + Math.sin(t * 5) * 0.4).toFixed(2)}) scale(0.6)`);
      el('wk-sail').setAttribute('opacity', be >= 0 ? '1' : '0');
      el('wk-motor').setAttribute('opacity', be >= 4 && be < 8.4 ? '1' : '0');
      el('wk-wake').setAttribute('d', `M20 1 Q60 ${(3 + Math.sin(t * 9)).toFixed(2)} 110 6 M20 -1 Q55 -4 95 -2`);
      if (ev === 'beach') {
        hold = false;
        const k = (a, b) => ease(clamp((et - a) / (b - a), 0, 1));
        const sit = k(0.3, 1.5) * (1 - k(11.4, 12.7));
        this._sitSand(M, sit, -8);
        this._sitSand(F, sit, -8);
        mouthM = 'smile';
        mouthF = 'smile';
        // Heads follow the boats.
        const watch = (be > 1.5 && be < 11.2);
        const target = motX < 300 && motX > -300 ? motX : sailX;
        if (watch && target < M.head[0] - 6) lookM = true;
        if (watch && target < this.FX - 6) lookF = true;
        if (et > 3.6 && et < 5.2) {
          // He points at the sailboat.
          this._arm(M, true, [M.shoulder[0] + 21, M.shoulder[1] - 13], -1);
          mouthM = 'laugh';
        }
        if (et > 5.0 && et < 10.8) {
          // She leans her head on his shoulder, his arm around her.
          const lean2 = k(5.0, 5.9) * (1 - k(10.2, 10.8));
          F.shoulder = rotAround(F.shoulder, F.hip, -12 * lean2);
          F.head = rotAround(F.head, F.hip, -15 * lean2);
          F.headTilt = 12 * lean2;
          const sh = this._fromF(F.shoulder);
          this._arm(M, false, lerpPt(M.hand2, [sh[0] + 3, sh[1] + 3], lean2), -1);
        }
        if (et > 5.9 && et < 7.1) {
          // He waves at the motorboat.
          this._arm(M, true, [M.shoulder[0] + 8 + Math.sin(t * 12) * 4, M.shoulder[1] - 20], -1);
          mouthM = 'laugh';
        }
      }

      // ---------- selfie ----------
      let phone = false;
      let flash = 0;
      if (ev === 'selfie') {
        const k = (x0, x1) => ease(clamp((et - x0) / (x1 - x0), 0, 1));
        const up = k(0.2, 0.9) * (1 - k(4.2, 4.9));
        hold = true;
        // Heads together: he leans in, she leans back towards him.
        M.shoulder = rotAround(M.shoulder, M.hip, 7 * up);
        M.head = rotAround(M.head, M.hip, 9 * up);
        F.shoulder = rotAround(F.shoulder, F.hip, -9 * up);
        F.head = rotAround(F.head, F.hip, -12 * up);
        M.headTilt = 6 * up;
        F.headTilt = -10 * up;
        const ph = et < 3.1 ? [M.shoulder[0] + 15, M.shoulder[1] - 17] : [M.head[0] + 12, M.head[1] + 8];
        this._arm(M, true, lerpPt(M.hand, ph, up), -1);
        phone = up > 0.3;
        if (et > 2.4 && et < 2.7) flash = 1 - (et - 2.4) / 0.3;
        mouthM = et > 1 && et < 3 ? 'smile' : 'calm';
        mouthF = et > 1 && et < 3 ? 'laugh' : 'smile';
      }
      el('m-phone').setAttribute('opacity', phone ? '1' : '0');
      el('m-phone').setAttribute('transform', `translate(${pt(M.hand)}) rotate(${ev === 'selfie' && et < 3.1 ? -20 : 10})`);
      el('wk-flash').setAttribute('opacity', (flash * 0.7).toFixed(2));

      // ---------- weather comedy ----------
      // Storm: the toupee.
      let toupeeOn = true;
      let tpFly = null;
      let toupeeRot = 0;
      if (gag === 'wind') {
        hold = false;
        const k = (x0, x1) => ease(clamp((gt - x0) / (x1 - x0), 0, 1));
        const gst = 0.5 + 0.5 * wobble(t * 1.1, 1);
        M.shoulder = rotAround(M.shoulder, M.hip, 6 + 5 * gst);
        M.head = rotAround(M.head, M.hip, 6 + 5 * gst);
        F.shoulder = rotAround(F.shoulder, F.hip, 6 + 5 * gst);
        F.head = rotAround(F.head, F.hip, 6 + 5 * gst);
        if (gt < 2.4) toupeeRot = -Math.abs(Math.sin(t * 9)) * 30 * (gt / 2.4);
        if (gt >= 2.4) toupeeOn = false;
        if (gt >= 2.4 && gt < 4.4) {
          const f = (gt - 2.4) / 2;
          tpFly = [M.head[0] - f * f * 300, M.head[1] - 10 - f * 70 + Math.sin(f * 12) * 6, -f * 900];
        }
        if (gt >= 2.5 && gt < 8.6) {
          // Both hands on the bald head.
          const h = [M.head[0] + 1, M.head[1] - 9];
          this._arm(M, true, [h[0] + 3, h[1]], -1);
          this._arm(M, false, [h[0] - 3, h[1]], 1);
          M.headTilt = 12;
          mouthM = gt < 3.2 ? 'open' : 'frown';
        }
        if (gt > 2.7 && gt < 6.5) { this._laugh(F, t, k(2.7, 3.0) * (1 - k(6.2, 6.5))); mouthF = 'laugh'; }
        if (gt >= 6.8 && gt < 8.6) {
          // The wind turns and blows it back.
          const f = (gt - 6.8) / 1.8;
          tpFly = [lerp(-240, M.head[0] + 0.5, ease(f)), lerp(-120, M.head[1] - 1, f) - Math.sin(f * Math.PI) * 40, (1 - f) * 720 + 24];
        }
        if (gt >= 8.6) { toupeeOn = true; toupeeRot = gt < 9.6 ? 24 : 24 * (1 - k(9.6, 10.4)); }
        if (gt >= 8.6 && gt < 9.4) { M.headTilt = -8; mouthM = 'open'; }
        if (gt >= 9.5 && gt < 10.4) { this._arm(M, true, [M.head[0] + 2, M.head[1] - 9], -1); mouthM = 'smile'; }
        if (gt >= 8.6 && gt < 9.8) mouthF = 'laugh';
      }
      el('m-toupee').setAttribute('opacity', toupeeOn ? '1' : '0');
      el('m-toupee').setAttribute('transform', `rotate(${toupeeRot.toFixed(2)} -6 -4.5)`);
      el('tp-fly').setAttribute('opacity', tpFly ? '1' : '0');
      if (tpFly) el('tp-fly').setAttribute('transform', `translate(${tpFly[0].toFixed(2)} ${tpFly[1].toFixed(2)}) rotate(${tpFly[2].toFixed(0)})`);

      // Rain: the gentleman and the puddle.
      let umb = null;
      let soaked = 0;
      el('wk-puddle').setAttribute('opacity', gag === 'rain' ? '0.85' : '0');
      if (gag === 'rain') {
        hold = false;
        const k = (x0, x1) => ease(clamp((gt - x0) / (x1 - x0), 0, 1));
        // Umbrella over her; tilted to himself for a moment.
        const self = k(4.4, 5.2) * (1 - k(6.2, 6.6));
        const hand = [M.shoulder[0] + 14 - 8 * self, M.shoulder[1] + 2 - 6 * self];
        this._arm(M, true, hand, -1);
        umb = [hand, 22 - 26 * self];
        soaked = 1 - self;
        F.headTilt = 4;
        mouthM = self > 0.5 ? 'smile' : 'frown';
        mouthF = self > 0.5 ? 'frown' : 'smile';
        if (self > 0.3) {
          // Arms crossed, cross look.
          this._arm(F, true, [F.shoulder[0] - 2, F.shoulder[1] + 8], 1);
          this._arm(F, false, [F.shoulder[0] + 4, F.shoulder[1] + 9], 1);
          F.headTilt = -8;
        }
        if (gt >= 7 && gt < 9.8) {
          // Steps back into the puddle, then shakes his foot.
          const back = k(7, 7.5);
          M.ankle2 = [M.ankle2[0] - 9 * back, M.ankle2[1]];
          M.foot2 = [M.ankle2[0], 0];
          if (gt > 7.5 && !this.splashed) { this.splashed = true; this._splash([-12, 0], 16); }
          if (gt > 8.0) {
            const sh = Math.sin(t * 22) * 2;
            M.ankle2 = [M.ankle2[0] + sh, -3 - 5 * Math.sin(clamp((gt - 8) / 1.8, 0, 1) * Math.PI)];
            M.footAng2 = 10 + sh * 4;
          }
          M.knee2 = this._knee(M.hip, M.ankle2);
          mouthM = 'open';
          if (gt > 8.0) mouthF = 'laugh';
        }
        if (gt < 7) this.splashed = false;
      } else if (c.look.rain > 0 && ev !== 'bench' && ev !== 'trip' && ev !== 'dino') {
        // Light rain on the way: he holds the umbrella over both of them.
        const hand = [M.shoulder[0] + 12, M.shoulder[1] + 1];
        this._arm(M, true, hand, -1);
        umb = [hand, 14 + Math.sin(t * 3) * 2 + clamp(c.look.wind, 0, 40) * 0.2];
      }
      this.wet = lerp(this.wet, soaked, Math.min(1, c.dt * (soaked ? 3 : 0.3)));
      el('m-torso').setAttribute('fill', mix('#2A62B8', '#173A73', this.wet));
      ['m-ua', 'm-la'].forEach((id) => el(id).setAttribute('fill', mix('#2A62B8', '#173A73', this.wet)));
      if (this.wet > 0.3 && Math.random() < c.dt * 10 * this.wet) this._drip([rnd(-6, 10), rnd(-70, -40)]);

      // Cold: huddled together, his nose starts to glow.
      let nose = 0;
      if (gag === 'cold') {
        hold = false;
        const k = (x0, x1) => ease(clamp((gt - x0) / (x1 - x0), 0, 1));
        const tr = tremor(t) * 0.5;
        const tr2 = tremor(t, 3) * 0.5;
        M.shoulder = [M.shoulder[0] + tr, M.shoulder[1] - 1 + tr2];
        M.head = [M.head[0] + tr * 0.6, M.head[1] + 1.6];
        F.shoulder = rotAround([F.shoulder[0] + tr2, F.shoulder[1] - 1], F.hip, -12);
        F.head = rotAround([F.head[0] + tr2 * 0.6, F.head[1] + 1.2], F.hip, -14);
        F.headTilt = 6;
        M.headTilt = 8;
        // His arm around her, she hugs herself.
        const sh = this._fromF(F.shoulder);
        this._arm(M, false, [sh[0] + 4, sh[1] + 3], -1);
        if (umb) {
          // Snow: he keeps the umbrella over both of them.
          const hand = [M.shoulder[0] + 12, M.shoulder[1] + 1];
          this._arm(M, true, hand, -1);
          umb = [hand, 14 + tremor(t) * 1.5];
        } else this._arm(M, true, [M.shoulder[0] - 2, M.shoulder[1] + 7 + Math.sin(t * 5.6) * 2], 1);
        this._arm(F, false, [F.shoulder[0] + 3, F.shoulder[1] + 8], 1);
        this._arm(F, true, [F.shoulder[0] - 2, F.shoulder[1] + 7 + Math.sin(t * 5.6 + 1) * 2], 1);
        nose = k(2.5, 4.5);
        if (gt > 5.2 && gt < 7.6) {
          // She notices and points at his nose.
          this._arm(F, true, this._toF([M.head[0] + 12, M.head[1] + 2]), -1);
          F.headTilt = -6;
          mouthF = 'laugh';
        }
        if (gt > 7.6 && gt < 9.2) { this._laugh(F, t, 1, false); mouthF = 'laugh'; }
        mouthM = gt > 6 ? 'frown' : 'calm';
      }
      el('wk-umb').setAttribute('opacity', umb ? '1' : '0');
      if (umb) el('wk-umb').setAttribute('transform', `translate(${pt(umb[0])}) rotate(${umb[1].toFixed(2)})`);
      el('m-nose').setAttribute('opacity', (nose * 0.95).toFixed(2));
      el('m-glow').setAttribute('opacity', (nose * (0.25 + 0.2 * Math.sin(t * 4))).toFixed(2));

      // Heat: ice cream, fanning, splat.
      let ice = false;
      let scoopOn = false;
      let cream = 0;
      let tongue = false;
      if (gag === 'hot') {
        hold = false;
        const k = (x0, x1) => ease(clamp((gt - x0) / (x1 - x0), 0, 1));
        ice = true;
        // She holds the cone near her mouth and licks.
        const lick = gt < 4.4 ? Math.max(0, Math.sin(t * 3)) : 0;
        this._arm(F, true, [F.head[0] + 9 - lick * 1.5, F.head[1] + 10 - lick * 2], -1);
        F.headTilt = 4 + lick * 6;
        scoopOn = gt < 4.6;
        // He fans her, faster and faster.
        const speed = gt < 3 ? 9 : 9 + (gt - 3) * 14;
        const fan = gt < 4.8 ? Math.sin(t * Math.min(speed, 30)) * 6 : 0;
        this._arm(M, true, [M.shoulder[0] + 18, M.shoulder[1] - 4 + fan], -1);
        mouthM = 'smile';
        // The scoop flies off the cone into his face.
        if (gt >= 4.6 && gt < 5.1) {
          const f = (gt - 4.6) / 0.5;
          const from = this._fromF([F.hand[0], F.hand[1] - 2]);
          const to = [M.head[0] + 7, M.head[1] + 2];
          el('wk-scoop').setAttribute('opacity', '1');
          el('wk-scoop').setAttribute('transform', `translate(${lerp(from[0], to[0], f).toFixed(2)} ${(lerp(from[1], to[1], f) - Math.sin(f * Math.PI) * 14).toFixed(2)})`);
        } else el('wk-scoop').setAttribute('opacity', '0');
        if (gt >= 5.1) cream = 1 - k(8.4, 9.4);
        if (gt >= 5.1 && gt < 6.0) mouthM = 'open';
        if (gt >= 6.0 && gt < 8.0) { tongue = true; mouthM = 'calm'; }
        if (gt >= 8.0 && gt < 9.4) this._arm(M, true, [M.head[0] + 8 + Math.sin(t * 12) * 3, M.head[1] + 2], -1);
        if (gt >= 5.2 && gt < 8.4) { mouthF = 'laugh'; }
        if (gt >= 9.4) mouthF = 'frown';
      } else {
        el('wk-scoop').setAttribute('opacity', '0');
      }
      el('f-ice').setAttribute('opacity', ice ? '1' : '0');
      el('f-scoop').setAttribute('opacity', scoopOn ? '1' : '0');
      if (ice) el('f-ice').setAttribute('transform', `translate(${pt(F.hand)}) rotate(-8)`);
      el('m-cream').setAttribute('opacity', cream.toFixed(2));
      el('m-tongue').setAttribute('opacity', tongue ? '1' : '0');
      if (tongue) el('m-tongue').setAttribute('transform', `rotate(${(Math.sin(t * 9) * 25).toFixed(0)} 6.8 5)`);

      // ---------- holding hands and placing the two ----------
      // Letting go and taking hands always blends over a moment.
      const holdTarget = hold ? holdK : 0;
      this.holdW = this.holdW === undefined ? holdTarget : this.holdW + clamp(holdTarget - this.holdW, -c.dt / 0.35, c.dt / 0.35);
      if (this.holdW > 0.001) handsMeet(this.holdW);

      // Ponytail swings with the steps.
      el('f-pony').setAttribute('transform', `rotate(${(Math.sin(this.phF * Math.PI * 4) * 6 * wW - (gag === 'wind' ? 25 + Math.sin(t * 9) * 8 : 0)).toFixed(2)} -6.6 -2)`);
      this._mouth(el, 'm-', mouthM);
      this._mouth(el, 'f-', mouthF);
      setPerson(el, 'f-', F);
      setPerson(el, 'm-', M);
      const yAt = (x) => -(this.terrain(this.s + x * this.scale) - this.terrain(this.s)) / this.scale;
      el('wk-m').setAttribute('transform', manOff || manFlip || jump
        ? `translate(${manOff.toFixed(2)} ${(yAt(manOff) + jump).toFixed(2)})${manFlip ? ' scale(-1 1)' : ''}` : '');
      el('wk-f').setAttribute('transform', `translate(${this.FX} ${(this.FY + jump).toFixed(2)}) scale(${femFlip ? -this.FS : this.FS} ${this.FS})`);
      // Looking back over the shoulder: the head turns round.
      if (lookM) el('m-head').setAttribute('transform', `${el('m-head').getAttribute('transform')} scale(-1 1)`);
      if (lookF) el('f-head').setAttribute('transform', `${el('f-head').getAttribute('transform')} scale(-1 1)`);
      cheeks(this.root, c);
      this._dropsStep(el, c);
      this.head = manFlip ? [manOff - M.head[0], M.head[1]] : [M.head[0] + manOff, M.head[1]];
    },

    _splash(at, n) {
      for (let i = 0; i < n; i += 1) {
        const d = this.drops && this.drops.find((q) => q.age >= 1);
        if (!d) break;
        d.age = 0; d.x = at[0] + rnd(-6, 6); d.y = at[1] - 1; d.vx = rnd(-60, 60); d.vy = rnd(-120, -50); d.life = rnd(0.5, 0.8);
      }
    },
    _drip(p) {
      const d = this.drops && this.drops.find((q) => q.age >= 1);
      if (!d) return;
      d.age = 0; d.x = p[0]; d.y = p[1]; d.vx = rnd(-3, 3); d.vy = 0; d.life = 0.7;
    },
    _dropsStep(el, c) {
      if (!this.drops) this.drops = Array.from({ length: 30 }, (_, i) => ({ el: el(`wkd${i}`), age: 1 }));
      this.drops.forEach((d) => {
        if (d.age >= 1) { d.el.style.opacity = '0'; return; }
        d.age += c.dt / d.life;
        d.vy += 380 * c.dt;
        d.x += d.vx * c.dt;
        d.y = Math.min(0, d.y + d.vy * c.dt);
        d.el.setAttribute('cx', d.x.toFixed(2));
        d.el.setAttribute('cy', d.y.toFixed(2));
        d.el.style.opacity = (0.85 * (1 - d.age)).toFixed(2);
      });
    },
  },

  /* ---------------- Boating ---------------- */
  boating: {
    env: 'water',
    anchor: [270, 224],
    focus: 282,
    scale: 1.55,
    speed: 130,
    mouth: [-6, -26],
    shadow: null,
    build() {
      const foam = Array.from({ length: 18 }, (_, i) => `<circle class="foam" id="fm${i}" r="3"/>`).join('');
      return `
        <g id="wake">${foam}</g>
        <g id="boat">
          <path d="M-56 -10 h9 v14 h-9 Z" fill="#2A3445"/>
          <path d="M-46 -8 L46 -8 L60 -16 Q54 2 36 8 L-40 8 Q-46 5 -46 -8 Z" fill="#E8EDF4"/>
          <path d="M-45 -1 L52 -1" stroke="#3D8BFF" stroke-width="3"/>
          <path d="M-45 4 L40 4" stroke="#C3D0E0" stroke-width="1" opacity="0.6"/>
          <circle cx="-14" cy="-22" r="6.5" fill="${SKIN}"/>
          <path d="M-21 -23 a7 7 0 0 1 14 -1.5 h3 v1.5 h-17 Z" fill="#FF5F52"/>
          <path d="M-20 -8 V-14 Q-20 -16 -14 -16 Q-8 -16 -8 -14 V-8 Z" fill="#FF7A1A"/>
          <path d="M-4 -8 L6 -24 H20 L30 -8 Z" fill="#2A3445"/>
          <path d="M9 -21 H19 L25 -11 H3 Z" fill="#6BB7E8" opacity="0.65"/>
        </g>`;
    },
    init() { this.foam = null; },
    update(el, c) {
      const sea = 1 + clamp(c.look.wind, 0, 60) * 0.06;
      const bob = Math.sin(c.t * 1.9) * 1.2 * sea;
      const pitch = Math.sin(c.t * 1.5 + 0.7) * 1.4 * sea - c.pace * 2.5;
      el('boat').setAttribute('transform', `translate(0 ${bob.toFixed(2)}) rotate(${pitch.toFixed(2)} 0 4)`);
      this.head = [-14, -22 + bob];
      // Foam trail behind the stern, carried away with the boat's speed.
      if (!this.foam) {
        this.foam = Array.from({ length: 18 }, (_, i) => ({ el: el(`fm${i}`), age: i / 18, x: 0, y: 0, r: 2 }));
      }
      const vx = c.v / 1.55;
      this.foam.forEach((f) => {
        f.age += c.dt / 1.4;
        if (f.age >= 1) {
          f.age -= 1;
          f.x = -50 + rnd(-3, 3);
          f.y = 6 + rnd(-2, 3) + bob;
          f.r = rnd(1.5, 3.5);
        }
        f.x -= vx * c.dt;
        f.el.setAttribute('cx', f.x.toFixed(2));
        f.el.setAttribute('cy', (f.y + f.age * 3).toFixed(2));
        f.el.setAttribute('r', (f.r * (1 + f.age * 1.5)).toFixed(2));
        f.el.style.opacity = (c.pace * 0.75 * (1 - f.age)).toFixed(2);
      });
    },
  },

  /* ---------------- Sailing ---------------- */
  sailing: {
    env: 'water',
    anchor: [285, 228],
    focus: 282,
    scale: 1.25,
    speed: 75,
    mouth: [-12, -18],
    shadow: null,
    build() {
      return `
        <g id="yacht">
          <path id="main" fill="#F2F6FB"/>
          <path id="main-sh" fill="#C3D0E0" opacity="0.55"/>
          <path id="jib" fill="#E8EDF4"/>
          <path d="M2 -2 V-98" stroke="#C3D0E0" stroke-width="2.6" stroke-linecap="round"/>
          <path d="M2 -9 L-36 -9" stroke="#A9B8C9" stroke-width="2.4" stroke-linecap="round"/>
          <path id="flag" fill="#FF5F52"/>
          <path d="M-42 -3 H44 Q38 10 22 12 H-32 Q-40 10 -42 -3 Z" fill="#E8EDF4"/>
          <path d="M-41 2 H40" stroke="#FF5F52" stroke-width="2.6"/>
          <circle cx="-18" cy="-12" r="5.6" fill="${SKIN}"/>
          <path d="M-24 -12.5 a6 6 0 0 1 12 -1 h2 v1 h-14 Z" fill="#E8EDF4"/>
          <path d="M-23 -3 V-6 Q-23 -8 -18 -8 Q-13 -8 -13 -6 V-3 Z" fill="#FF7A1A"/>
        </g>`;
    },
    update(el, c) {
      const wind = clamp(c.look.wind, 0, 60);
      const sea = 1 + wind * 0.05;
      // Wind comes from the right, the boat heels to the left.
      const heel = -(3 + wind * 0.42) * (0.35 + 0.65 * Math.min(1, c.pace * 1.5)) * (1 - (c.mood.calm || 0) * 0.8)
        + Math.sin(c.t * 1.3) * 1.5 * sea;
      const bob = Math.sin(c.t * 1.7) * 1.3 * sea;
      el('yacht').setAttribute('transform', `translate(0 ${bob.toFixed(2)}) rotate(${heel.toFixed(2)} 0 8)`);
      // Sails fill with the wind and flutter a little.
      // Calm: sails hang slack and flap. Storm: mainsail reefed, jib down.
      const calm = c.mood.calm || 0;
      const reef = (c.mood.wind || 0) >= 1 ? 1 : 0;
      this.reef = lerp(this.reef || 0, reef, Math.min(1, c.dt * 1.5));
      const flap = calm ? Math.sin(c.t * 3.1) * 4 * calm : 0;
      const belly = (6 + wind * 0.45) * (1 - calm * 0.85) + Math.sin(c.t * 7) * (0.4 + wind * 0.02) + flap;
      const top = lerp(-96, -58, this.reef);
      el('main').setAttribute('d', `M3 ${top.toFixed(2)} L3 -10 L-35 -10 Q${(-14 - belly).toFixed(2)} ${((top - 10) / 2).toFixed(2)} 3 ${top.toFixed(2)} Z`);
      el('main-sh').setAttribute('d', `M3 ${top.toFixed(2)} L3 -10 L-8 -10 Q${(-3 - belly * 0.35).toFixed(2)} ${((top - 10) / 2).toFixed(2)} 3 ${top.toFixed(2)} Z`);
      el('jib').setAttribute('d', `M3 -86 L42 -4 L10 -6 Q${(4 - belly * 0.5).toFixed(2)} -40 3 -86 Z`);
      el('jib').style.opacity = (1 - this.reef).toFixed(2);
      this.head = [-18, -12 + bob];
      const fl = Math.sin(c.t * (6 + wind * 0.25)) * 2.5;
      el('flag').setAttribute('d', `M2 -98 L-12 ${(-96 + fl).toFixed(2)} L2 -92 Z`);
    },
  },

  /* ---------------- Football ---------------- */
  football: {
    env: 'pitch',
    anchor: [175, 242],
    focus: 300,
    scale: 1.35,
    speed: 1,
    mouth: [14, -79],
    shadow: [2, 22],
    build() {
      const net = [];
      for (let i = 0; i <= 6; i += 1) net.push(`M${156 + i * 8} ${-66 + i * 1.5} V0`);
      for (let j = 1; j <= 7; j += 1) net.push(`M156 ${-66 + j * 9.4} L204 ${-57 + j * 8.1}`);
      return `
        <g id="goal">
          <g id="net"><path d="${net.join(' ')}" stroke="#C3D0E0" stroke-width="0.8" opacity="0.55" fill="none"/></g>
          <path d="M156 0 V-66 L204 -57 V0" stroke="#E8EDF4" stroke-width="3.2" fill="none" stroke-linejoin="round"/>
          <path d="M204 -57 L204 0" stroke="#A9B8C9" stroke-width="2"/>
        </g>
        ${personSvg('k-', {
    shirt: '#FF5F52', shirtFar: '#B8433A', pants: '#E8EDF4', pantsFar: '#A9B8C9', shoes: '#0B1017',
    leg: '#E8EDF4', legFar: '#A9B8C9',
  })}
        <ellipse id="ball-sh" rx="7" ry="1.6" fill="#000" opacity="0.3"/>
        <g id="ball">
          <circle r="6.5" fill="#F2F6FB" stroke="#0B1017" stroke-width="1"/>
          <g id="ball-spin"><path d="M0 -2.4 L2.3 -0.7 L1.4 2 H-1.4 L-2.3 -0.7 Z M0 -2.4 V-6.5 M2.3 -0.7 L6.2 -2 M1.4 2 L3.8 5.2 M-1.4 2 L-3.8 5.2 M-2.3 -0.7 L-6.2 -2" fill="#0B1017" stroke="#0B1017" stroke-width="0.8"/></g>
        </g>`;
    },
    update(el, c) {
      // One shot every 2.6 s of pace time: run up, kick, ball flies into the net.
      const P_LEN = 2.6;
      const tau = c.dist % P_LEN;
      const still = c.pace < 0.02;
      const plant = [-3, 0];
      const kick = still ? [5, 0] : keyed([
        [0, [5, 0]], [0.35, [-6, -3]], [0.55, [-18, -9]], [0.7, [12, -4]], [0.82, [22, -15]], [1.1, [5, 0]],
      ], tau, lerpPt);
      const lean = still ? 2 : keyed([[0, 3], [0.55, -2], [0.72, 7], [1.1, 3]], tau, lerp);
      const hip = [0, -STAND_HIP];
      const shoulder = [lean + 2, -STAND_HIP - 24];
      const P = { hip, shoulder, head: [lean + 5, -STAND_HIP - 34.5], foot: kick, foot2: plant };
      P.knee = legTo(hip, P.foot);
      P.knee2 = legTo(hip, P.foot2);
      const sw = still ? 0 : keyed([[0, 0], [0.55, 0.9], [0.75, -0.7], [1.2, 0]], tau, lerp);
      P.elbow = polar(shoulder, 14, Math.PI / 2 - sw);
      P.hand = polar(P.elbow, 13, Math.PI / 2 - sw - 0.5);
      P.elbow2 = polar(shoulder, 14, Math.PI / 2 + sw * 0.8);
      P.hand2 = polar(P.elbow2, 13, Math.PI / 2 + sw * 0.8 - 0.5);
      personMood(this, P, c, { arm: [14, 13], legs: true, standing: true });
      setPerson(el, 'k-', P);
      cheeks(this.root, c);
      this.head = P.head;

      // Ball: rests at the foot, flies on an arc after the kick, drifts with the wind.
      const start = [14, -6.5];
      const target = [182, -36];
      let b = start;
      let spin = 0;
      let opacity = 1;
      let bulge = 0;
      if (!still) {
        if (tau > 0.7 && tau <= 1.5) {
          const f = (tau - 0.7) / 0.8;
          const drift = -clamp(c.look.wind, 0, 60) * 0.25 * Math.sin(f * Math.PI);
          b = [lerp(start[0], target[0], f) + drift, lerp(start[1], target[1], f) - Math.sin(f * Math.PI) * 55];
          spin = f * 720;
        } else if (tau > 1.5) {
          const f = Math.min(1, (tau - 1.5) / 0.35);
          b = [target[0] + 10 * f, lerp(target[1], -6.5, f * f)];
          bulge = Math.sin(Math.min(1, (tau - 1.5) / 0.5) * Math.PI) * 6;
          opacity = tau > 2.2 ? Math.max(0, 1 - (tau - 2.2) / 0.25) : 1;
        } else if (tau < 0.25 && c.dist > P_LEN) {
          opacity = tau / 0.25;
        }
      }
      el('ball').setAttribute('transform', `translate(${pt(b)})`);
      el('ball').style.opacity = opacity.toFixed(2);
      el('ball-spin').setAttribute('transform', `rotate(${spin.toFixed(0)})`);
      el('ball-sh').setAttribute('cx', b[0].toFixed(2));
      el('ball-sh').setAttribute('cy', '0.5');
      el('ball-sh').style.opacity = (opacity * 0.3 * clamp(1 + b[1] / 60, 0.2, 1)).toFixed(2);
      el('net').setAttribute('transform', `translate(${bulge.toFixed(2)} 0)`);
    },
  },

  /* ---------------- Grilling ----------------
   * A whole grilling round, about 37 seconds at full pace:
   * take the lid off and put it on the table, lay three steaks on the
   * grate one by one, let them sizzle, turn them, serve them back onto
   * the plate and put the lid back on. Flames flare up when meat meets
   * the grate or is turned, the steaks brown and get grill marks.
   */
  bbq: {
    env: 'garden',
    anchor: [292, 236],
    focus: 270,
    scale: 1.3,
    speed: 1,
    mouth: [-6, -78],
    shadow: [6, 52],
    build() {
      const bars = Array.from({ length: 12 }, (_, i) => `M${9 + i * 3} -56 V-43`).join(' ');
      const flames = Array.from({ length: 8 }, (_, i) => `<path class="flame" id="fl${i}" d="M0 0 C-3 -3 -2.5 -7 0 -11 C2.5 -7 3 -3 0 0 Z"/>`).join('');
      const embers = Array.from({ length: 9 }, (_, i) => `<circle id="em${i}" cx="${(11 + i * 3.6).toFixed(2)}" cy="${(-46.5 + (i % 3) - 1).toFixed(2)}" r="${(1.2 + (i % 2) * 0.6).toFixed(2)}" fill="#FF7A1A"/>`).join('');
      const smoke = Array.from({ length: 14 }, (_, i) => `<circle class="smoke" id="sm${i}" r="4"/>`).join('');
      const sparks = Array.from({ length: 8 }, (_, i) => `<circle class="spark" id="sp${i}" r="0.8"/>`).join('');
      const steak = (i) => `
        <g id="st${i}">
          <g id="st${i}-f">
            <path id="st${i}-b" d="M-7 -1 C-7.4 -4.4 -2 -5 2 -4.6 C6.2 -4.2 8.4 -2.4 7.4 0.6 C6.4 3.4 0.4 3.8 -3 3.3 C-6.2 2.9 -6.8 1.6 -7 -1 Z" fill="#C2403A"/>
            <path d="M-6.2 -1.6 C-5.6 -3.6 -1 -4 2 -3.8" stroke="#F3D3C4" stroke-width="1.1" fill="none" stroke-linecap="round" id="st${i}-fat"/>
            <path id="st${i}-m" d="M-4 2.4 L-1.4 -3.6 M-0.6 2.8 L2 -3.6 M2.8 2.6 L5.2 -2.6" stroke="#2A140C" stroke-width="1.2" stroke-linecap="round" opacity="0"/>
          </g>
          <path d="M-7.2 -0.4 C-7 2.6 -3 4 0 4 C4 4 7 2.8 7.4 0.8 L7.4 2.2 C6.6 4.4 2.6 5.2 -0.4 5.2 C-4 5.2 -7.2 3.6 -7.2 1.2 Z" fill="#8E2E28" id="st${i}-edge"/>
        </g>`;
      return `
        <defs>
          <clipPath id="grate-clip"><ellipse cx="26" cy="-49" rx="18" ry="4.6"/></clipPath>
          <clipPath id="fire-clip"><rect x="7" y="-90" width="38" height="43"/></clipPath>
          <radialGradient id="coal-g"><stop offset="0" stop-color="#FFB020"/><stop offset="0.6" stop-color="#C2410C"/><stop offset="1" stop-color="#2A1408"/></radialGradient>
          <linearGradient id="bowl-g" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stop-color="#2E3848"/><stop offset="0.45" stop-color="#3A4658"/><stop offset="1" stop-color="#1F2733"/>
          </linearGradient>
        </defs>
        <!-- side table with the plate -->
        <path d="M-86 -46 H-28 M-83 -46 L-84 0 M-31 -46 L-30 0 M-84 -22 H-30" stroke="#6B5240" stroke-width="2.6" stroke-linecap="round"/>
        <rect x="-88" y="-48.5" width="62" height="3" rx="1.2" fill="#8A6A50"/>
        <ellipse cx="-36" cy="-49" rx="9" ry="2.4" fill="#F2F6FB"/>
        <ellipse cx="-36" cy="-49.3" rx="6" ry="1.4" fill="#DDE4EE"/>

        <!-- grill: legs, ash pan, bowl -->
        <path d="M13 -36 L4 0 M39 -36 L48 0 M26 -31 V0" stroke="#2A3445" stroke-width="2.6" stroke-linecap="round"/>
        <ellipse cx="26" cy="-14" rx="13" ry="2.4" fill="none" stroke="#3A4658" stroke-width="1.6"/>
        <circle cx="48" cy="-1" r="3.2" fill="#0B1017"/>
        <path d="M6 -48 A20 18 0 0 0 46 -48 Z" fill="url(#bowl-g)"/>
        <path d="M9 -42 A18 13 0 0 0 20 -33" stroke="#FFFFFF" stroke-opacity="0.12" stroke-width="2" fill="none" stroke-linecap="round"/>
        <ellipse cx="26" cy="-48" rx="20" ry="5.6" fill="#141A22"/>
        <ellipse id="coals" cx="26" cy="-46.6" rx="17" ry="3.8" fill="url(#coal-g)" opacity="0.4"/>
        <g id="embers">${embers}</g>
        <g clip-path="url(#grate-clip)"><path d="${bars}" stroke="#7E8CA0" stroke-width="0.9"/></g>
        <ellipse cx="26" cy="-49" rx="18" ry="4.6" fill="none" stroke="#7E8CA0" stroke-width="1"/>
        <ellipse cx="26" cy="-48" rx="20" ry="5.6" fill="none" stroke="#55657F" stroke-width="1.6"/>
        <g clip-path="url(#fire-clip)"><g id="flames">${flames}</g></g>
        ${steak(0)}${steak(1)}${steak(2)}
        <g id="sparks">${sparks}</g>
        <g id="smokes">${smoke}</g>

        <!-- cook -->
        <g id="cook">
          ${personSvg('c-', {
    shirt: '#E8EDF4', pants: '#2A3445', shoes: '#0B1017', longSleeves: true, longPants: true,
    apron: '#FF7A1A', belly: 1.6, hair: '#5A4030',
    hat: '<path d="M-6.8 -5.6 V-10.5 C-9.6 -11.5 -9.2 -16.6 -5.4 -16 C-4.6 -19.6 1 -20 2.4 -16.6 C6 -17.8 8.2 -13 5.6 -10.5 V-5.6 Z" fill="#F2F6FB"/><path d="M-6.8 -6.2 H5.6" stroke="#C3D0E0" stroke-width="1.6"/>',
    extra: '<g id="tongs"><path id="tg1" stroke="#C3D0E0" stroke-width="1.5" stroke-linecap="round" fill="none"/><path id="tg2" stroke="#A9B8C9" stroke-width="1.5" stroke-linecap="round" fill="none"/></g>',
  })}
        </g>

        <!-- lid, drawn last: it is carried in front -->
        <g id="lid">
          <path d="M-20 0 A20 15 0 0 1 20 0 Z" fill="#2A3445"/>
          <path d="M-15 -6 A17 12 0 0 1 2 -14" stroke="#FFFFFF" stroke-opacity="0.15" stroke-width="2" fill="none" stroke-linecap="round"/>
          <path d="M-20.5 0 H20.5" stroke="#55657F" stroke-width="2.2" stroke-linecap="round"/>
          <path d="M-4 -14.6 V-17.6 M4 -14.6 V-17.6" stroke="#7E8CA0" stroke-width="1.4"/>
          <path d="M-5.5 -18 H5.5" stroke="#4A3828" stroke-width="3" stroke-linecap="round"/>
          <path id="vent-smoke-anchor" d="M8 -12 h3" stroke="#7E8CA0" stroke-width="1.4"/>
        </g>`;
    },

    init() {
      const COOK_X = -14;
      const STACK = [[-36, -50.2], [-36, -52.6], [-36, -55]];
      const SPOT = [[16, -50.2], [26, -50.8], [36, -50.2]];
      const LID_CLOSED = [26, -48];
      const LID_TABLE = [-64, -48.5];
      const HANDLE = -18;
      // Tongs reach 10 forward and 8 down from the hand.
      const tipHand = (tip, face) => [tip[0] - 10 * face, tip[1] - 8];
      const K = [];
      let now = 0;
      let x = COOK_X;
      const key = (dt, hnd, face, mode) => { now += dt; K.push({ t: now, hand: hnd, face, mode, x }); };
      const tip = (dt, p, face) => key(dt, tipHand(p, face), face, 'tip');
      const hand = (dt, p, face) => key(dt, p, face, 'hand');
      const stepTo = (nx) => { x = nx; };
      const up = (p, d) => [p[0], p[1] - d];
      const E = {};

      tip(0, [12, -42], 1);
      tip(0.8, [12, -42], 1);
      // Lid off, onto the table.
      hand(1.0, up(LID_CLOSED, -HANDLE), 1);
      hand(0.3, up(LID_CLOSED, -HANDLE), 1); E.lidOff = now;
      hand(0.9, [22, -84], 1);
      hand(0.7, [-12, -78], -1);
      stepTo(-30);
      hand(1.0, up(LID_TABLE, -HANDLE), -1); E.lidDown = now;
      stepTo(COOK_X);
      hand(0.7, [-30, -62], -1);
      // Three steaks from the plate onto the grate (top of the stack first).
      E.grab = []; E.place = [];
      [2, 1, 0].forEach((s, i) => {
        tip(0.6, up(STACK[s], 3), -1);
        tip(0.25, STACK[s], -1); E.grab[i] = now; E.stack = E.stack || []; E.stack[i] = s;
        tip(0.45, up(STACK[s], 12), -1);
        tip(0.55, [-6, -56], 1);
        tip(0.7, up(SPOT[i], 4), 1);
        tip(0.3, SPOT[i], 1); E.place[i] = now;
        tip(0.35, up(SPOT[i], 8), 1);
        if (i < 2) tip(0.45, [-22, -56], -1);
      });
      // Sizzle.
      tip(0.6, [14, -42], 1);
      tip(2.2, [14, -42], 1);
      // Turn each steak.
      E.flip0 = []; E.flip1 = [];
      [0, 1, 2].forEach((i) => {
        tip(0.4, up(SPOT[i], 2), 1);
        tip(0.15, SPOT[i], 1); E.flip0[i] = now;
        tip(0.35, up(SPOT[i], 10), 1);
        tip(0.3, up(SPOT[i], 4), 1);
        tip(0.2, SPOT[i], 1); E.flip1[i] = now;
        tip(0.25, up(SPOT[i], 6), 1);
      });
      tip(0.5, [14, -42], 1);
      tip(2.2, [14, -42], 1);
      // Serve onto the plate.
      E.serve0 = []; E.serve1 = [];
      [0, 1, 2].forEach((i) => {
        tip(0.4, up(SPOT[i], 2), 1);
        tip(0.15, SPOT[i], 1); E.serve0[i] = now;
        tip(0.4, up(SPOT[i], 12), 1);
        tip(0.55, [-24, -58], -1);
        tip(0.45, up(STACK[i], 3), -1);
        tip(0.2, STACK[i], -1); E.serve1[i] = now;
        tip(0.3, up(STACK[i], 9), -1);
        if (i < 2) tip(0.5, [-4, -56], 1);
      });
      // Lid back on.
      stepTo(-30);
      hand(0.8, up(LID_TABLE, -HANDLE), -1);
      hand(0.25, up(LID_TABLE, -HANDLE), -1); E.lidUp = now;
      hand(0.6, [-58, -80], -1);
      stepTo(COOK_X);
      hand(0.9, [0, -82], 1);
      hand(0.8, up(LID_CLOSED, -HANDLE + 3), 1);
      hand(0.3, up(LID_CLOSED, -HANDLE), 1); E.lidOn = now;
      tip(0.6, [12, -42], 1);
      tip(1.6, [12, -42], 1);

      this.S = { COOK_X, STACK, SPOT, LID_CLOSED, LID_TABLE, HANDLE, K, E, T: now };
      this.smoke = null;
    },

    /** Hand position, facing and tool mode at loop time tau. */
    _key(tau) {
      const K = this.S.K;
      let i = 1;
      while (i < K.length - 1 && K[i].t < tau) i += 1;
      const a = K[i - 1];
      const b = K[i];
      const f = b.t > a.t ? ease(clamp((tau - a.t) / (b.t - a.t), 0, 1)) : 1;
      const raw = b.t > a.t ? clamp((tau - a.t) / (b.t - a.t), 0, 1) : 1;
      return {
        hand: lerpPt(a.hand, b.hand, f), face: lerp(a.face, b.face, f), mode: f < 0.5 ? a.mode : b.mode,
        x: lerp(a.x, b.x, f), stepping: a.x !== b.x ? raw : -1,
      };
    },

    update(el, c) {
      const S = this.S;
      const E = S.E;
      const t = c.t;
      const active = c.pace > 0.02;
      // Story time runs with the pace; it rests at the start when it is a no.
      this.tau = active ? (c.dist % S.T) : 0;
      const tau = this.tau;
      const k = active ? this._key(tau) : { hand: [-2, -50], face: 1, mode: 'tip', x: S.COOK_X, stepping: -1 };

      // ----- cook -----
      const face = k.face;
      const vis = face >= 0 ? Math.max(0.6, face) : Math.min(-0.6, face);
      const sign = face >= 0 ? 1 : -1;
      el('cook').setAttribute('transform', `translate(${k.x.toFixed(2)} 0) scale(${vis.toFixed(3)} 1)`);
      const local = (w) => [(w[0] - k.x) / vis, w[1]];
      const handL = local(k.hand);
      const hip = [0, -STAND_HIP];
      const reach = handL[0];
      const lean = clamp((reach - 15) * 0.95, -4, 26) + Math.sin(t * 1.1) * 0.8;
      const P = {
        hip,
        shoulder: rotAround([2, -STAND_HIP - 24], hip, lean),
        head: rotAround([5.5, -STAND_HIP - 35.5], hip, lean),
        foot: [6 + Math.max(0, lean - 12) * 0.3, 0],
        foot2: [-5, 0],
      };
      if (k.stepping >= 0) {
        // Lead foot first, then the other one follows.
        const s1 = Math.sin(clamp(k.stepping * 2, 0, 1) * Math.PI);
        const s2 = Math.sin(clamp(k.stepping * 2 - 1, 0, 1) * Math.PI);
        P.foot = [P.foot[0] + s1 * 4, -s1 * 4];
        P.foot2 = [P.foot2[0] + s2 * 3, -s2 * 3.5];
        P.hip = [0, -STAND_HIP - (s1 + s2) * 0.8];
      }
      P.knee = legTo(P.hip, P.foot);
      P.knee2 = legTo(P.hip, P.foot2);
      const look = Math.atan2(handL[1] + 8 - P.head[1], handL[0] - P.head[0]);
      P.headTilt = clamp(deg(look) * 0.55, -14, 26);
      P.hand = handL;
      P.elbow = ik(P.shoulder, P.hand, 16, 15, -1);
      // Free hand: on the hip while working, steadies the lid when carrying it.
      if (k.mode === 'hand' && active) {
        P.hand2 = [handL[0] - 9, handL[1] + 6];
      } else {
        P.hand2 = rotAround([-3, -STAND_HIP - 1], hip, lean * 0.5);
      }
      P.elbow2 = ik(P.shoulder, P.hand2, 16, 15, active && k.mode === 'hand' ? -1 : 1);
      personMood(this, P, c, { arm: [16, 15], legs: true, standing: true });
      setPerson(el, 'c-', P);
      cheeks(this.root, c);
      this.head = [k.x + P.head[0] * vis, P.head[1]];

      // Tongs: closed while holding meat, slightly open otherwise.
      const tipW = k.mode === 'tip' || !active ? [k.hand[0] + 10 * face, k.hand[1] + 8] : [k.hand[0] + 2 * face, k.hand[1] + 12];
      const tipL = local(tipW);
      const holding = this._holding;
      const jaw = holding ? 0.4 : 1.6;
      const dir = Math.atan2(tipL[1] - P.hand[1], tipL[0] - P.hand[0]);
      const nrm = [-Math.sin(dir), Math.cos(dir)];
      el('tg1').setAttribute('d', `M${pt(P.hand)} L${pt([tipL[0] + nrm[0] * jaw, tipL[1] + nrm[1] * jaw])}`);
      el('tg2').setAttribute('d', `M${pt(P.hand)} L${pt([tipL[0] - nrm[0] * jaw, tipL[1] - nrm[1] * jaw])}`);
      if ((this.moodShown || 0) > 0.3) { el('tg1').setAttribute('d', ''); el('tg2').setAttribute('d', ''); }

      // ----- lid -----
      const inWindow = (a, b) => active && tau >= a && tau < b;
      let lidPos = S.LID_CLOSED;
      let lidRot = 0;
      if (inWindow(E.lidOff, E.lidDown) || inWindow(E.lidUp, E.lidOn)) {
        lidPos = [k.hand[0], k.hand[1] - S.HANDLE];
        lidRot = Math.sin(clamp((tau - E.lidOff) / 2, 0, 1) * Math.PI) * -6 * sign;
      } else if (inWindow(E.lidDown, E.lidUp)) {
        lidPos = S.LID_TABLE;
      }
      el('lid').setAttribute('transform', `translate(${pt(lidPos)}) rotate(${lidRot.toFixed(2)} 0 -18)`);
      const lidOpen = active && tau > E.lidOff + 0.4 && tau < E.lidOn - 0.2 ? 1 : 0;
      this.lidOpen = lerp(this.lidOpen || 0, lidOpen, Math.min(1, c.dt * 3));

      // ----- steaks -----
      this._holding = false;
      let onGrill = 0;
      let flare = 0;
      const since = (te) => (active && tau >= te ? Math.exp(-(tau - te) * 2.2) : 0);
      for (let i = 0; i < 3; i += 1) {
        const s = E.stack[i];
        let pos = S.STACK[s];
        let flip = 1;
        let rot = 0;
        let top = 'raw';
        let state = 'plate';
        if (active) {
          if (tau >= E.grab[i] && tau < E.place[i]) state = 'tongs';
          else if (tau >= E.place[i] && tau < E.flip0[i]) state = 'grill';
          else if (tau >= E.flip0[i] && tau < E.flip1[i]) state = 'flip';
          else if (tau >= E.flip1[i] && tau < E.serve0[i]) state = 'grill2';
          else if (tau >= E.serve0[i] && tau < E.serve1[i]) state = 'served';
          else if (tau >= E.serve1[i]) state = 'done';
        }
        const tipNow = tipW;
        if (state === 'tongs' || state === 'served') { pos = tipNow; rot = -12 * sign; this._holding = true; }
        if (state === 'grill' || state === 'grill2') { pos = S.SPOT[i]; onGrill += 1; }
        if (state === 'flip') {
          const f = (tau - E.flip0[i]) / (E.flip1[i] - E.flip0[i]);
          pos = tipNow;
          flip = Math.cos(f * Math.PI);
          this._holding = true;
          top = f < 0.5 ? 'raw' : 'cooked';
        }
        if (state === 'grill2' || state === 'served' || state === 'done') top = 'cooked';
        if (state === 'done') pos = S.STACK[i];
        // Browning: the side on the grate cooks, it is shown after turning.
        const cookA = active ? clamp((tau - E.place[i]) / Math.max(0.1, E.flip0[i] - E.place[i]), 0, 1) : 0;
        const warm = active ? clamp((tau - E.place[i]) / 8, 0, 1) : 0;
        const color = top === 'cooked' ? mix('#C2403A', '#6E3420', 0.35 + 0.65 * cookA) : mix('#C2403A', '#A84A3E', warm * 0.5);
        el(`st${i}-b`).setAttribute('fill', color);
        el(`st${i}-m`).setAttribute('opacity', top === 'cooked' ? (0.85 * cookA).toFixed(2) : '0');
        el(`st${i}-fat`).setAttribute('stroke', top === 'cooked' ? '#E8B07A' : '#F3D3C4');
        el(`st${i}-edge`).setAttribute('fill', mix('#8E2E28', '#5A2A18', warm));
        el(`st${i}`).setAttribute('transform', `translate(${pt(pos)}) rotate(${rot.toFixed(2)}) scale(1 ${(0.55 * Math.max(0.12, Math.abs(flip))).toFixed(3)})`);
        el(`st${i}-f`).setAttribute('transform', flip < 0 ? 'scale(1 -1)' : '');
        flare += since(E.place[i]) + since(E.flip1[i]) * 0.8;
      }

      // ----- fire, smoke and sparks -----
      const open = this.lidOpen;
      const heat = active ? 1 : 0;
      el('coals').setAttribute('opacity', (heat * (0.55 + 0.15 * Math.sin(t * 3.1) + 0.2 * open)).toFixed(2));
      for (let i = 0; i < 9; i += 1) {
        el(`em${i}`).setAttribute('opacity', (heat * (0.35 + 0.65 * Math.abs(Math.sin(t * (1.3 + i * 0.37) + i)))).toFixed(2));
      }
      for (let i = 0; i < 8; i += 1) {
        const x = 11 + i * 4.3;
        const lick = 0.45 + 0.55 * Math.abs(Math.sin(t * (6.3 + i * 0.9) + i * 2.1));
        const h = heat * open * (0.35 + 0.25 * lick + flare * 0.9 * (0.6 + 0.4 * Math.sin(i * 1.7 + t * 9)));
        const sway = Math.sin(t * 4 + i) * 6 - clamp(c.look.wind, 0, 50) * 0.3;
        el(`fl${i}`).setAttribute('transform', `translate(${x.toFixed(2)} -46.5) rotate(${sway.toFixed(2)}) scale(${(0.7 + 0.3 * lick).toFixed(2)} ${h.toFixed(2)})`);
      }
      if (!this.smoke) {
        this.smoke = Array.from({ length: 14 }, (_, i) => ({ el: el(`sm${i}`), age: 1, x: 0, y: 0, r: 3 }));
        this.sparks = Array.from({ length: 8 }, (_, i) => ({ el: el(`sp${i}`), age: 1, x: 0, y: 0, vx: 0, vy: 0 }));
        this.smokeT = 0;
      }
      // Smoke: a little from the coals, more with meat on the grate, a
      // thick puff on every sizzle; through the vent when the lid is on.
      const rate = heat * (open * (0.6 + onGrill * 0.9 + flare * 4) + (1 - open) * 0.5);
      this.smokeT -= c.dt * rate;
      if (this.smokeT <= 0 && rate > 0) {
        const p = this.smoke.find((q) => q.age >= 1);
        if (p) {
          p.age = 0;
          p.x = open > 0.5 ? rnd(12, 40) : 36;
          p.y = open > 0.5 ? -52 : -62;
          p.r = rnd(2.2, 3.6);
          p.dark = onGrill > 0 ? 1 : 0;
        }
        this.smokeT = 0.35;
      }
      const wind = clamp(c.look.wind, 0, 60);
      this.smoke.forEach((p) => {
        if (p.age >= 1) { p.el.style.opacity = '0'; return; }
        p.age += c.dt / 3;
        const a = p.age;
        p.x += (-(4 + wind * 0.9) * a + Math.sin(a * 7 + p.r) * 4) * c.dt;
        p.y -= (16 - wind * 0.18) * c.dt;
        p.el.setAttribute('cx', p.x.toFixed(2));
        p.el.setAttribute('cy', p.y.toFixed(2));
        p.el.setAttribute('r', (p.r + a * 8).toFixed(2));
        p.el.style.opacity = ((0.24 + p.dark * 0.08) * Math.sin(Math.min(1, a * 1.3) * Math.PI) * (1 - a * 0.4)).toFixed(2);
      });
      // Fat drips into the fire and throws sparks while meat sizzles.
      this.sparks.forEach((s) => {
        if (s.age >= 1) {
          if (open > 0.5 && (onGrill > 0 || flare > 0.2) && Math.random() < c.dt * (1.2 + flare * 8)) {
            s.age = 0; s.x = rnd(12, 40); s.y = -50; s.vx = rnd(-12, 12); s.vy = rnd(-45, -20);
          } else { s.el.style.opacity = '0'; return; }
        }
        s.age += c.dt / 0.7;
        s.vy += 60 * c.dt;
        s.x += s.vx * c.dt;
        s.y += s.vy * c.dt;
        s.el.setAttribute('cx', s.x.toFixed(2));
        s.el.setAttribute('cy', s.y.toFixed(2));
        s.el.style.opacity = (1 - s.age).toFixed(2);
      });
    },
  },
};

/* ------------------------------------------------------------------ *
 *  Water surface, repeats every 600 units.
 * ------------------------------------------------------------------ */
function wavePath(base, amp, k, phase, closed) {
  let d = closed ? `M0 ${SC.H}` : '';
  for (let x = 0; x <= 1200; x += 8) {
    const y = base + amp * Math.sin((2 * Math.PI * k * x) / 600 + phase)
      + amp * 0.35 * Math.sin((2 * Math.PI * (2 * k + 1) * x) / 600 + phase * 2);
    d += `${d ? ' L' : 'M'}${x} ${y.toFixed(2)}`;
  }
  return closed ? `${d} L1200 ${SC.H} Z` : d;
}

/* ------------------------------------------------------------------ *
 *  Scene: sky, sun, clouds, landscape, figure and weather.
 * ------------------------------------------------------------------ */
class WeatherScene {
  constructor(root, activity) {
    this.root = root;
    // Each card gets its own copy, figures keep particle state.
    this.figure = Object.create(FIGURES[activity] || FIGURES.bike);
    if (this.figure.init) this.figure.init();
    this.env = this.figure.env;
    this.look = weatherLook(null);
    this.mood = {};
    this.pace = 0;
    this.paceTarget = 0;
    this.dist = 0;
    this.t = 0;
    this.drops = [];
    this.splashes = [];
    this.streaks = [];
    this.puffs = [];
    this.trees = [];
    this.clouds = [];
    this.caps = [];
  }

  _ground() {
    const R = SC.ROAD_Y;
    const below = `<rect id="verge" y="${R + SC.ROAD_H}" width="${SC.W}" height="${SC.H - R - SC.ROAD_H}" fill="#121C16"/>`;
    switch (this.env) {
      case 'road':
        if (this.figure.terrain) {
          const posts = Array.from({ length: 3 }, (_, i) => `<g id="post${i}"><rect x="-1.6" y="-22" width="3.2" height="22" rx="1" fill="#E8EDF4"/><rect x="-1.6" y="-19" width="3.2" height="4" fill="#FF5F52"/></g>`).join('');
          return `
          <path id="land" fill="url(#grass)"/>
          <g id="posts">${posts}</g>
          <path id="road-b" fill="#1F2733"/>
          <path id="wet" fill="#5C82B0" opacity="0"/>
          <path id="road-edge" fill="none" stroke="#2E3848" stroke-width="1.5"/>
          <path id="road-dash" fill="none" stroke="#55657F" stroke-width="2.5"/>
          <path id="verge" fill="#121C16"/>`;
        }
        return `
          <rect y="${R}" width="${SC.W}" height="${SC.ROAD_H}" fill="#1F2733"/>
          <rect id="wet" y="${R}" width="${SC.W}" height="${SC.ROAD_H}" fill="#5C82B0" opacity="0"/>
          <path d="M0 ${R + 0.5} H${SC.W}" stroke="#2E3848" stroke-width="1.5"/>
          <path id="road-dash" fill="none" stroke="#55657F" stroke-width="2.5"/>
          ${below}`;
      case 'path':
        if (this.figure.terrain) {
          return `
          <path id="land" fill="url(#grass)"/>
          <path id="road-b" fill="#3A3229"/>
          <path id="wet" fill="#5C82B0" opacity="0"/>
          <path id="road-edge" fill="none" stroke="#4A4034" stroke-width="1.5"/>
          <path id="road-dash" fill="#5E5444"/>
          <path id="verge" fill="#121C16"/>`;
        }
        return `
          <rect y="${R}" width="${SC.W}" height="${SC.ROAD_H}" fill="#3A3229"/>
          <rect id="wet" y="${R}" width="${SC.W}" height="${SC.ROAD_H}" fill="#5C82B0" opacity="0"/>
          <path d="M0 ${R + 0.5} H${SC.W} M0 ${R + SC.ROAD_H - 0.5} H${SC.W}" stroke="#4A4034" stroke-width="1.5"/>
          <path id="road-dash" fill="#5E5444"/>
          ${below}`;
      case 'pitch': {
        const stripes = Array.from({ length: 8 }, (_, i) => `<rect class="stripe" data-c="${i % 2 ? '#1D4029' : '#183722'}" x="${i * 75}" y="${SC.HORIZON + 14}" width="75" height="${SC.H - SC.HORIZON - 14}" fill="${i % 2 ? '#1D4029' : '#183722'}"/>`).join('');
        return `
          <rect y="${SC.HORIZON}" width="${SC.W}" height="14" fill="#1F2733"/>
          <path d="M0 ${SC.HORIZON + 3} H${SC.W}" stroke="#3D8BFF" stroke-width="3" opacity="0.5"/>
          <g id="field">${stripes}</g>
          <path d="M0 ${SC.HORIZON + 22} H${SC.W}" stroke="#E8EDF4" stroke-width="2" opacity="0.7"/>`;
      }
      case 'garden': {
        const pickets = Array.from({ length: 31 }, (_, i) => `<path d="M${i * 20 + 4} ${SC.HORIZON - 26} l4 -5 l4 5 V${SC.HORIZON + 6} h-8 Z"/>`).join('');
        const planks = Array.from({ length: 6 }, (_, i) => `M0 ${R + 4 + i * 8} H${SC.W}`).join(' ');
        return `
          <g fill="#5A4636" opacity="0.95">${pickets}</g>
          <path d="M0 ${SC.HORIZON - 16} H${SC.W} M0 ${SC.HORIZON - 2} H${SC.W}" stroke="#4A3828" stroke-width="4"/>
          <rect y="${R}" width="${SC.W}" height="${SC.H - R}" fill="#4A3727"/>
          <path d="${planks}" stroke="#3A2B1E" stroke-width="1.4"/>
          <rect id="wet" y="${R}" width="${SC.W}" height="${SC.H - R}" fill="#5C82B0" opacity="0"/>`;
      }
      default:
        return '';
    }
  }

  svg() {
    const fig = this.figure;
    const water = this.env === 'water';
    const clouds = Array.from({ length: 6 }, (_, i) => `
      <g class="cloud" id="cloud${i}">
        <circle cx="-22" cy="4" r="14"/><circle cx="0" cy="-6" r="20"/><circle cx="24" cy="3" r="15"/>
        <rect x="-36" y="3" width="74" height="16" rx="8"/>
      </g>`).join('');
    const trees = [1, 0.8, 1.15, 0.9, 1.05].map((s, i) => `
      <g id="tree${i}">
        <g id="tree${i}-s" transform="scale(${s})">
          <rect x="-2.5" y="-30" width="5" height="30" rx="2" fill="#2E2620"/>
          <path class="bare" d="M0 -29 L-11 -45 L-17 -53 M-11 -45 L-9 -56 M0 -30 L10 -47 L16 -55 M10 -47 L7 -58 M0 -30 L1 -60 M1 -50 L-6 -59 M1 -53 L7 -63" fill="none" stroke="#3A2E24" stroke-width="2" stroke-linecap="round" opacity="0"/>
          <g class="crowns">
            <circle cx="0" cy="-42" r="16" fill="#1D4A37"/>
            <circle cx="-10" cy="-33" r="11" fill="#1A4232"/>
            <circle cx="10" cy="-34" r="12" fill="#22553F"/>
            <circle cx="3" cy="-48" r="8" fill="#2A6449" opacity="0.8"/>
          </g>
          <path class="snowcap" d="M-15 -46 a16 16 0 0 1 30 -2 q-6 -3 -10 0 q-6 -4 -10 0 q-5 -2 -10 2 Z" fill="#EEF4FA" opacity="0"/>
        </g>
      </g>`).join('');
    const drops = Array.from({ length: SC.RAIN_POOL }, (_, i) => `<path class="drop" id="d${i}"/>`).join('');
    const flakes = Array.from({ length: SC.RAIN_POOL }, (_, i) => `<circle class="flake" id="s${i}" r="2"/>`).join('');
    const splashes = Array.from({ length: SC.SPLASH_POOL }, (_, i) => `<ellipse class="splash" id="p${i}" rx="0" ry="0"/>`).join('');
    const streaks = Array.from({ length: SC.STREAKS }, (_, i) => `<path class="streak" id="w${i}" d="M0 0 q22 -5 44 0 t44 0"/>`).join('');
    const puffs = Array.from({ length: 9 }, (_, i) => `<circle class="puff" id="b${i}" r="3"/>`).join('');
    const caps = Array.from({ length: 12 }, (_, i) => `<path class="cap" id="cp${i}" d="M-5 0 q5 -3.5 10 0"/>`).join('');

    const land = water ? `
      <rect id="sea" y="180" width="${SC.W}" height="${SC.H - 180}" fill="url(#seag)"/>
      <g id="waves">
        ${[0, 1, 2].map((i) => `<g id="wv${i}"><path id="wvf${i}"/><path id="wvc${i}" class="crest"/></g>`).join('')}
      </g>
      <g id="caps">${caps}</g>` : `
      <path id="hills-near" d="${hillPath(178, [[10, 2, 2.1], [6, 5, 0.2]])}" fill="#16261E"/>
      <rect y="${SC.HORIZON}" width="${SC.W}" height="${SC.H - SC.HORIZON}" fill="url(#grass)"/>
      <rect id="snow-ground" y="${SC.HORIZON}" width="${SC.W}" height="${SC.H - SC.HORIZON}" fill="url(#snowg)" opacity="0"/>
      <g id="trees">${trees}</g>
      ${this._ground()}`;

    const shadow = fig.shadow
      ? `<ellipse id="fig-sh" cx="${fig.anchor[0] + fig.shadow[0] * fig.scale}" cy="${fig.anchor[1] + 1}" rx="${fig.shadow[1] * fig.scale}" ry="4" fill="#000" opacity="0.3"/>`
      : '';

    return `
      <defs>
        <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
          <stop id="sky-top" offset="0" stop-color="#10223D"/>
          <stop id="sky-bot" offset="1" stop-color="#2C5486"/>
        </linearGradient>
        <radialGradient id="sunglow">
          <stop offset="0" stop-color="#FFC44D" stop-opacity="0.55"/>
          <stop offset="1" stop-color="#FFC44D" stop-opacity="0"/>
        </radialGradient>
        <radialGradient id="frost" cx="0.5" cy="0.5" r="0.75">
          <stop offset="0.55" stop-color="#BFE3FF" stop-opacity="0"/>
          <stop offset="1" stop-color="#BFE3FF" stop-opacity="0.55"/>
        </radialGradient>
        <linearGradient id="heatg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#FFB050" stop-opacity="0.05"/>
          <stop offset="1" stop-color="#FF7A1A" stop-opacity="0.55"/>
        </linearGradient>
        <linearGradient id="overcastg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#1E252F" stop-opacity="1"/>
          <stop offset="0.55" stop-color="#2A333F" stop-opacity="0.85"/>
          <stop offset="1" stop-color="#2A333F" stop-opacity="0"/>
        </linearGradient>
        <linearGradient id="snowg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#E6EEF7"/><stop offset="1" stop-color="#AFC0D4"/>
        </linearGradient>
        <linearGradient id="grass" x1="0" y1="0" x2="0" y2="1">
          <stop id="grass-top" offset="0" stop-color="#1A2D22"/><stop id="grass-bot" offset="1" stop-color="#111C16"/>
        </linearGradient>
        <linearGradient id="seag" x1="0" y1="0" x2="0" y2="1">
          <stop id="sea-top" offset="0" stop-color="#2B5F8C"/><stop id="sea-bot" offset="1" stop-color="#0B1B2C"/>
        </linearGradient>
      </defs>

      <rect width="${SC.W}" height="${SC.H}" fill="url(#sky)"/>
      <g id="sun" transform="translate(372 58)">
        <circle id="sun-glow" r="70" fill="url(#sunglow)"/>
        <g id="sun-rays" stroke="#FFC44D" stroke-width="3" stroke-linecap="round">
          ${Array.from({ length: 12 }, (_, i) => {
    const w = (i * Math.PI) / 6;
    return `<path d="M${(Math.cos(w) * 28).toFixed(2)} ${(Math.sin(w) * 28).toFixed(2)} L${(Math.cos(w) * 37).toFixed(2)} ${(Math.sin(w) * 37).toFixed(2)}"/>`;
  }).join('')}
        </g>
        <circle r="21" fill="#FFC44D"/>
        <circle r="21" fill="none" stroke="#FFE08A" stroke-width="2" opacity="0.6"/>
      </g>
      <rect id="overcast" width="${SC.W}" height="${SC.HORIZON}" fill="url(#overcastg)" opacity="0"/>
      <g id="clouds">${clouds}</g>
      <path id="hills-far" d="${hillPath(water ? 168 : 150, [[14, 1, 0.4], [9, 3, 1.3], [4, 7, 2]])}" fill="#1A2A3E"/>
      ${land}

      ${shadow}
      <g id="haze">${Array.from({ length: 6 }, (_, i) => `<path class="haze" id="hz${i}" d="M0 0 q3 -6 0 -12 t0 -12 t0 -12"/>`).join('')}</g>
      <g id="fig" transform="translate(${fig.anchor[0]} ${fig.anchor[1]}) scale(${fig.scale || 1})">${fig.build()}</g>
      <g id="puffs">${puffs}</g>
      <g id="fx">
        ${Array.from({ length: 6 }, (_, i) => `<path class="sweat" id="sw${i}" d="M0 -3.2 Q2.2 0 0 2.2 Q-2.2 0 0 -3.2 Z"/>`).join('')}
        ${Array.from({ length: 7 }, (_, i) => `<path class="leaf" id="lf${i}" d="M-4 0 Q0 -4 4 0 Q0 4 -4 0 Z" fill="${['#7A9A3A', '#C9A227', '#A0632B'][i % 3]}"/>`).join('')}
      </g>

      <g id="splashes">${splashes}</g>
      <g id="drops">${drops}</g>
      <g id="flakes">${flakes}</g>
      <g id="streaks">${streaks}</g>
      <rect id="frost-o" width="${SC.W}" height="${SC.H}" fill="url(#frost)" opacity="0" pointer-events="none"/>
      <rect id="heat-o" width="${SC.W}" height="${SC.H}" fill="url(#heatg)" opacity="0" pointer-events="none"/>
      <rect id="shade" width="${SC.W}" height="${SC.H}" fill="#06090D" opacity="0" pointer-events="none"/>`;
  }

  /** Called once after svg() was inserted. */
  attach(byId) {
    this.$ = byId;
    const top = this.env === 'water' ? 182 : SC.HORIZON + 6;
    this.landTop = top;
    for (let i = 0; i < SC.RAIN_POOL; i += 1) {
      this.drops.push({ el: byId(`d${i}`), fl: byId(`s${i}`), x: rnd(-60, 680), y: rnd(-SC.H, SC.H), land: rnd(top, SC.H), r: rnd(1.4, 2.6), ph: rnd(0, 6) });
    }
    for (let i = 0; i < SC.SPLASH_POOL; i += 1) this.splashes.push({ el: byId(`p${i}`), age: 1 });
    for (let i = 0; i < SC.STREAKS; i += 1) this.streaks.push({ el: byId(`w${i}`), x: rnd(0, 800), y: rnd(30, 200), s: rnd(0.7, 1.3) });
    for (let i = 0; i < 9; i += 1) this.puffs.push({ el: byId(`b${i}`), age: 1, x: 0, y: 0, vx: 0, vy: 0 });
    this.sweat = Array.from({ length: 6 }, (_, i) => ({ el: byId(`sw${i}`), age: 1, x: 0, y: 0, vx: 0, vy: 0 }));
    this.haze = Array.from({ length: 6 }, (_, i) => ({ el: byId(`hz${i}`), age: i / 6, x: 60 + i * 95 }));
    this.leaves = Array.from({ length: 7 }, (_, i) => ({ el: byId(`lf${i}`), x: rnd(0, 900), y: rnd(60, 230), r: rnd(0, 360), s: rnd(0.8, 1.4) }));
    if (this.env !== 'water') {
      // Static places get their trees spread behind the action.
      const xs = this.env === 'pitch' ? [30, 120, 330, 420, 560] : this.env === 'garden' ? [40, 150, 450, 540, 640] : [40, 190, 330, 470, 610];
      xs.forEach((x, i) => this.trees.push({ el: byId(`tree${i}`), sway: byId(`tree${i}-s`), x, ph: rnd(0, 6), s: [1, 0.8, 1.15, 0.9, 1.05][i] }));
    } else {
      for (let i = 0; i < 12; i += 1) this.caps.push({ el: byId(`cp${i}`), row: i % 3, x: rnd(0, 620), age: rnd(0, 1) });
    }
    [[60, 52, 1], [210, 34, 0.8], [350, 70, 1.1], [470, 40, 0.9], [580, 84, 0.75], [700, 56, 1]].forEach(([x, y, s], i) => {
      this.clouds.push({ el: byId(`cloud${i}`), x, y, s });
    });
    this.setLook(this.look, 0);
  }

  /** New forecast: colours and shapes are set here, motion in step(). */
  setLook(look, pace, mood) {
    this.look = look;
    this.paceTarget = pace;
    this.mood = mood || {};
    const $ = this.$;
    if (!$) return;
    // When cold or heat is the problem, the scene shows it more clearly.
    const L = {
      ...look,
      cold: Math.max(look.cold, (this.mood.cold || 0) * 0.75),
      hot: Math.max(look.hot, this.mood.hot || 0),
    };
    // Clear day sky turns grey with clouds, warm at the horizon when hot,
    // pale blue when cold.
    let top = mix('#1C5A9E', '#2A323D', L.cloud);
    top = mix(top, '#3F6FA0', L.hot * 0.3 * (1 - L.cloud));
    let bot = mix('#7DB6E6', '#56616F', L.cloud);
    bot = mix(bot, '#F2B067', L.hot * 0.6 * (1 - L.cloud));
    top = mix(top, '#4F7AA6', L.cold * 0.35 * (1 - L.cloud));
    bot = mix(bot, '#C9DDF0', L.cold * 0.5);
    $('sky-top').setAttribute('stop-color', top);
    $('sky-bot').setAttribute('stop-color', bot);
    $('hills-far').setAttribute('fill', mix(bot, '#1B3048', 0.62));
    $('overcast').setAttribute('opacity', clamp((L.cloud - 0.35) * 1.4, 0, 0.95).toFixed(2));

    const snowy = L.snow && (L.rain > 0 || L.cold > 0.6);
    if (this.env === 'water') {
      const seaTop = mix(bot, '#164A73', 0.55);
      $('sea-top').setAttribute('stop-color', seaTop);
      $('sea-bot').setAttribute('stop-color', mix(seaTop, '#08131F', 0.8));
      const wind = clamp(L.wind || 0, 0, 60);
      [0, 1, 2].forEach((i) => {
        const amp = (0.8 + wind * 0.07) * (0.6 + i * 0.35);
        const base = 196 + i * 24;
        $(`wvf${i}`).setAttribute('d', wavePath(base, amp, 6 - i, i * 1.9, true));
        $(`wvf${i}`).setAttribute('fill', mix(seaTop, '#0A1828', 0.3 + i * 0.22));
        $(`wvc${i}`).setAttribute('d', wavePath(base, amp, 6 - i, i * 1.9, false));
        $(`wvc${i}`).style.opacity = (0.18 + wind * 0.008 + i * 0.05).toFixed(2);
      });
    } else {
      // Season from the temperature of the day (not from the activity):
      // below about 6 degrees the leaves turn, from about 3 degrees they
      // fall, around freezing the trees are bare and the meadow is straw.
      const wc = clamp(look.cold || 0, 0, 1);
      const fall = clamp(wc / 0.45, 0, 1);
      const leaf = 1 - clamp((wc - 0.3) / 0.35, 0, 1);
      const dry = fall * 0.7;
      const leaves = ['#1D4A37', '#1A4232', '#22553F', '#2A6449'];
      const autumn = ['#7A5A22', '#6E3F1C', '#80602A', '#8A6A2E'];
      this.root.querySelectorAll('.crowns').forEach((g) => {
        g.querySelectorAll('circle').forEach((c, i) => {
          let col = mix(leaves[i], autumn[i], clamp(fall * 1.6, 0, 1));
          if (fall > 0.6) col = mix(col, '#4A3826', ((fall - 0.6) / 0.4) * 0.5);
          c.setAttribute('fill', col);
        });
        g.setAttribute('transform', `translate(0 -42) scale(${leaf.toFixed(3)}) translate(0 42)`);
        g.style.display = leaf > 0.01 ? '' : 'none';
      });
      this.root.querySelectorAll('.bare').forEach((e) => e.setAttribute('opacity', leaf < 0.97 ? '1' : '0'));
      if ($('grass-top')) $('grass-top').setAttribute('stop-color', mix('#1A2D22', '#2E2C1B', dry));
      if ($('grass-bot')) $('grass-bot').setAttribute('stop-color', mix('#111C16', '#1E1C12', dry));
      this.root.querySelectorAll('.stripe').forEach((e) => e.setAttribute('fill', mix(e.dataset.c, '#2C3220', fall * 0.45)));
      $('hills-near').setAttribute('fill', mix(bot, mix('#163322', '#2E2C1B', dry), 0.78));
      $('snow-ground').setAttribute('opacity', snowy ? '0.92' : '0');
      if ($('verge')) $('verge').setAttribute('fill', snowy ? '#C4D2E2' : mix('#121C16', '#1E1C12', dry));
      this.root.querySelectorAll('.snowcap').forEach((e) => e.setAttribute('opacity', snowy ? (0.95 * leaf).toFixed(2) : '0'));
      if ($('wet')) $('wet').setAttribute('opacity', (L.rain * 0.28).toFixed(2));
    }

    $('sun').style.opacity = clamp(1 - L.cloud * 1.05, 0, 1).toFixed(2);
    const cloudFill = mix('#DDE4EE', '#3A4658', clamp(L.cloud * 1.1 + L.rain * 0.6, 0, 1));
    const visible = 2 + Math.round(L.cloud * 4);
    this.clouds.forEach((c, i) => {
      c.el.setAttribute('fill', cloudFill);
      c.el.style.opacity = i < visible ? (0.35 + L.cloud * 0.6).toFixed(2) : '0';
    });
    $('frost-o').setAttribute('opacity', (L.cold * 0.6).toFixed(2));
    $('heat-o').setAttribute('opacity', (L.hot * (this.mood.hot ? 0.45 : 0.2)).toFixed(2));
    $('shade').setAttribute('opacity', (L.rain * 0.3 + L.cloud * 0.08).toFixed(2));
    this.activeDrops = Math.round(L.rain * SC.RAIN_POOL);
    this.drops.forEach((d, i) => {
      const on = i < this.activeDrops;
      d.el.style.display = on && !L.snow ? '' : 'none';
      d.fl.style.display = on && L.snow ? '' : 'none';
    });
  }

  /** Single still frame at the final pace, for reduced motion. */
  still() {
    this.pace = this.paceTarget;
    this.step(0.016);
  }

  /** One animation frame. */
  step(dt) {
    const $ = this.$;
    if (!$) return;
    const L = this.look;
    this.t += dt;
    const t = this.t;
    this.pace += (this.paceTarget - this.pace) * Math.min(1, dt * 1.5);
    const v = this.figure.plan ? this.figure.plan(dt, this.pace) : this.figure.speed * this.pace;
    this.dist += v * dt;
    const scroll = this.env === 'road' || this.env === 'path' || this.env === 'water';
    const vw = scroll ? v : 0;
    this.world = (this.world || 0) + vw * dt;
    const w = this.world;
    const wind = clamp(L.wind || 0, 0, 80);

    this.figure.root = this.root;
    this.figure.update($, { dist: this.dist, t, dt, pace: this.pace, look: L, v: vw, mood: this.mood, lang: this.lang || 'en' });
    const cam = this._terrain(w);
    this._moodFx(dt);

    // Parallax: far things move slowly, near things fast.
    $('hills-far').setAttribute('transform', `translate(${(-(w * 0.06) % 600).toFixed(2)} ${(cam * 0.15).toFixed(2)})`);
    if (this.env === 'water') {
      [0, 1, 2].forEach((i) => {
        const x = -((w * (0.35 + i * 0.3) + t * (5 + wind * 0.35) * (1 + i * 0.4)) % 600);
        $(`wv${i}`).setAttribute('transform', `translate(${x.toFixed(2)} 0)`);
      });
      // White caps appear once the wind is strong enough.
      const capOn = clamp((wind - 18) / 25, 0, 1);
      this.caps.forEach((cp) => {
        cp.age += dt / 1.6;
        if (cp.age >= 1) { cp.age -= 1; cp.x = rnd(0, 620); }
        cp.x -= (vw * (0.35 + cp.row * 0.3) + (5 + wind * 0.35) * (1 + cp.row * 0.4)) * dt;
        cp.el.setAttribute('transform', `translate(${cp.x.toFixed(2)} ${196 + cp.row * 24 - 1})`);
        cp.el.style.opacity = (capOn * 0.8 * Math.sin(cp.age * Math.PI)).toFixed(2);
      });
    } else {
      $('hills-near').setAttribute('transform', `translate(${(-(w * 0.18) % 600).toFixed(2)} ${(cam * 0.3).toFixed(2)})`);
      this._marks(w);
      const lean = -wind * 0.18;
      this.trees.forEach((tr) => {
        const x = scroll ? wrap(tr.x - w * 0.55, -70, 680) : tr.x;
        const sway = Math.sin(t * (1.4 + wind * 0.03) + tr.ph) * (0.6 + wind * 0.12);
        tr.el.setAttribute('transform', `translate(${x.toFixed(2)} ${((this.env === 'road' || this.env === 'path' ? SC.ROAD_Y - 1 : SC.HORIZON + 4) + cam * 0.45).toFixed(2)})`);
        // Trees give way where the figure shows open water (the beach).
        const hide = this.figure.sceneMask ? this.figure.sceneMask(x) : 0;
        tr.el.style.opacity = hide > 0 ? (1 - hide).toFixed(2) : '';
        tr.sway.setAttribute('transform', `scale(${tr.s}) rotate(${(lean + sway).toFixed(2)})`);
      });
    }

    // Clouds drift with the wind, which comes from the right.
    this.clouds.forEach((c) => {
      c.x -= (3 + wind * 0.9) * dt + vw * 0.02 * dt;
      if (c.x < -90) c.x += 780;
      c.el.setAttribute('transform', `translate(${c.x.toFixed(2)} ${c.y}) scale(${c.s})`);
    });

    // Sun rays turn slowly and grow with heat.
    const pulse = 1 + L.hot * 0.12 * Math.sin(t * 2.2);
    $('sun-rays').setAttribute('transform', `rotate(${(t * 8) % 360}) scale(${((1 + L.hot * 0.15) * pulse).toFixed(3)})`);
    $('sun-glow').setAttribute('r', (70 + L.hot * 40 + Math.sin(t * 1.3) * 4).toFixed(2));

    // Rain or snow. Wind drives the slant, forward motion adds to it.
    const vx = -(wind * 5 + vw * 0.35);
    if (this.activeDrops) {
      const vy = L.snow ? 48 : 560;
      for (let i = 0; i < this.activeDrops; i += 1) {
        const p = this.drops[i];
        p.y += vy * dt;
        p.x += (L.snow ? vx * 0.45 + Math.sin(t * 1.7 + p.ph) * 14 : vx) * dt;
        if (p.y >= p.land) {
          if (!L.snow && p.land > SC.ROAD_Y - 30) this._splash(p.x, p.land);
          p.y = rnd(-40, -5);
          p.x = rnd(-40, SC.W + Math.abs(vx) * 0.6 + 40);
          p.land = rnd(this.landTop, SC.H);
        }
        if (L.snow) {
          p.fl.setAttribute('cx', p.x.toFixed(2));
          p.fl.setAttribute('cy', p.y.toFixed(2));
          p.fl.setAttribute('r', p.r.toFixed(2));
        } else {
          const k = 0.026;
          p.el.setAttribute('d', `M${p.x.toFixed(2)} ${p.y.toFixed(2)} L${(p.x - vx * k).toFixed(2)} ${(p.y - vy * k).toFixed(2)}`);
        }
      }
    }
    this.splashes.forEach((s) => {
      if (s.age >= 1) return;
      s.age += dt / 0.35;
      const a = Math.min(1, s.age);
      s.el.setAttribute('rx', (1 + a * 6).toFixed(2));
      s.el.setAttribute('ry', (0.5 + a * 1.6).toFixed(2));
      s.el.style.opacity = ((1 - a) * 0.7).toFixed(2);
    });

    // Gust lines, only when there is noticeable wind.
    const gust = clamp((wind - 10) / 35, 0, 1);
    this.streaks.forEach((s) => {
      s.x -= (160 + wind * 9) * s.s * dt;
      if (s.x < -120) { s.x = SC.W + rnd(20, 260); s.y = rnd(30, 205); s.s = rnd(0.7, 1.3); }
      s.el.setAttribute('transform', `translate(${s.x.toFixed(2)} ${s.y.toFixed(2)}) scale(${s.s.toFixed(2)} 1)`);
      s.el.style.opacity = (gust * 0.5).toFixed(2);
    });

    // Breath: when it is cold every exhale leaves a small cloud that
    // leaves the mouth, slows down, rises, grows and fades.
    const coldness = Math.max(L.cold, this.mood.cold || 0);
    const a = this.figure.anchor;
    const fs = this.figure.scale || 1;
    const head = this.figure.head;
    const mouth = head ? [head[0] + 8.5, head[1] + 2.5] : this.figure.mouth;
    const breath = (t % 3.2) / 3.2;
    this.breathT = (this.breathT || 0) - dt;
    if (coldness > 0.05 && breath < 0.3 && this.breathT <= 0) {
      const p = this.puffs.find((q) => q.age >= 1);
      if (p) {
        p.age = 0;
        p.x = a[0] + mouth[0] * fs;
        p.y = a[1] + (this.fy || 0) + mouth[1] * fs;
        p.vx = 24 * fs;
        p.vy = -2;
      }
      this.breathT = 0.12;
    }
    this.puffs.forEach((p) => {
      if (p.age >= 1) { p.el.style.opacity = '0'; return; }
      p.age += dt / 1.9;
      p.vx *= Math.exp(-dt * 2.4);
      p.x += (p.vx - wind * 0.3 - vw * 0.6) * dt;
      p.y += (p.vy - 4) * dt;
      const k = p.age;
      p.el.setAttribute('cx', p.x.toFixed(2));
      p.el.setAttribute('cy', p.y.toFixed(2));
      p.el.setAttribute('r', ((1.2 + k * 5.5) * fs * 0.8).toFixed(2));
      const fade = k < 0.12 ? k / 0.12 : (1 - k) / 0.88;
      p.el.style.opacity = (coldness * 0.5 * fade).toFixed(2);
    });
  }

  /**
   * Road over hills: the road, the ground below it, roadside posts and the
   * figure follow the height profile of the figure's plan. The camera
   * follows part of the height. Returns that camera offset.
   */
  _terrain(w) {
    const fig = this.figure;
    this.fy = 0;
    this._top = null;
    if (!fig.terrain || !this.$('road-b')) return 0;
    const $ = this.$;
    const ax = fig.anchor[0];
    const e = (x) => fig.terrain(fig.s + (x - ax));
    const cam = e(ax) * 0.6;
    const top = (x) => SC.ROAD_Y - (e(x) - cam);
    this._top = top;
    // Sample points move with the ground, so the road does not swim.
    const STEP = 8;
    const xs = [-60];
    for (let x = -56 - wrap(w, 0, STEP); x < SC.W + 60; x += STEP) xs.push(x);
    xs.push(SC.W + 60);
    const tops = xs.map(top);
    const edge = xs.map((x, i) => `${x.toFixed(2)} ${tops[i].toFixed(2)}`).join(' L');
    const back = xs.slice().reverse().map((x, i) => `${x.toFixed(2)} ${(tops[xs.length - 1 - i] + SC.ROAD_H).toFixed(2)}`).join(' L');
    const band = `M${edge} L${back} Z`;
    $('road-b').setAttribute('d', band);
    $('wet').setAttribute('d', band);
    $('road-edge').setAttribute('d', `M${edge}`);
    $('land').setAttribute('d', `M${xs.map((x, i) => `${x.toFixed(2)} ${(tops[i] - 6).toFixed(2)}`).join(' L')} L${SC.W + 60} ${SC.H} L-60 ${SC.H} Z`);
    $('verge').setAttribute('d', `M${back.split(' L').reverse().join(' L')} L${SC.W + 60} ${SC.H} L-60 ${SC.H} Z`);
    for (let i = 0; i < 3 && $('post0'); i += 1) {
      const x = wrap(120 + i * 240 - w, -30, 690);
      $(`post${i}`).setAttribute('transform', `translate(${x.toFixed(2)} ${(top(x) + 2).toFixed(2)})`);
    }
    // The figure stands on the road and tilts with the slope.
    const dy = -(e(ax) - cam);
    // People on foot stay upright, only vehicles tilt with the slope.
    const slope = fig.upright ? 0 : -deg(Math.atan2(e(ax + 6) - e(ax - 6), 12));
    $('fig').setAttribute('transform', `translate(${ax} ${(fig.anchor[1] + dy).toFixed(2)}) rotate(${slope.toFixed(2)}) scale(${fig.scale || 1})`);
    if ($('fig-sh')) $('fig-sh').setAttribute('transform', `translate(0 ${dy.toFixed(2)})`);
    this.fy = dy;
    return cam;
  }

  /**
   * Road dashes and path pebbles. They are fixed in the world and drawn at
   * their exact position every frame, so they glide with the ground.
   */
  _marks(w) {
    const el = this.$('road-dash');
    if (!el) return;
    const top = this._top || (() => SC.ROAD_Y);
    const f = (v) => v.toFixed(2);
    let d = '';
    if (this.env === 'road') {
      const P = 40;
      for (let i = Math.floor((w - 70) / P); ; i += 1) {
        const x0 = i * P - w;
        if (x0 > SC.W + 70) break;
        const xm = x0 + 11;
        const x1 = x0 + 22;
        d += `M${f(x0)} ${f(top(x0) + 17)} L${f(xm)} ${f(top(xm) + 17)} L${f(x1)} ${f(top(x1) + 17)} `;
      }
    } else {
      // Pebbles of different size, spaced a little irregularly, in two rows.
      const hash = (n) => { const v = Math.sin(n * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); };
      [[9, 17, 0], [22, 19, 7]].forEach(([row, P, off]) => {
        for (let i = Math.floor((w - 70 - off) / P); ; i += 1) {
          const h1 = hash(i + row * 1000);
          const h2 = hash(i * 3 + row * 1000 + 1);
          const x = i * P + off + (h1 - 0.5) * 7 - w;
          if (x > SC.W + 70) break;
          const y = top(x) + row + (h2 - 0.5) * 3;
          const rx = 1.1 + h2 * 1.1;
          const ry = rx * 0.7;
          d += `M${f(x - rx)} ${f(y)} a${f(rx)} ${f(ry)} 0 1 0 ${f(2 * rx)} 0 a${f(rx)} ${f(ry)} 0 1 0 ${f(-2 * rx)} 0 `;
        }
      });
    }
    el.setAttribute('d', d);
  }

  /** Sweat, heat haze and flying leaves, driven by the mood. */
  _moodFx(dt) {
    const $ = this.$;
    const mood = this.mood;
    const t = this.t;
    const a = this.figure.anchor;
    const fs = this.figure.scale || 1;
    const head = this.figure.head || this.figure.mouth;
    const hx = a[0] + head[0] * fs;
    const hy = a[1] + (this.fy || 0) + head[1] * fs;

    // Hot: now and then a drop of sweat runs down the face and drips off.
    const hot = mood.hot || 0;
    this.sweatT = (this.sweatT ?? 0.6) - dt;
    if (hot > 0 && this.sweatT <= 0) {
      const d = this.sweat.find((q) => q.age >= 1);
      if (d) { d.age = 0; d.ox = rnd(-3.5, 1.5); d.slide = 0; d.vy = 0; }
      this.sweatT = (hot >= 1 ? 1.1 : 2.8) * rnd(0.7, 1.3);
    }
    this.sweat.forEach((d) => {
      if (d.age >= 1) { d.el.style.opacity = '0'; return; }
      d.age += dt / 1.6;
      if (d.age < 0.55) {
        d.slide += 7 * dt;
        d.x = hx + d.ox * fs;
        d.y = hy + (-3 + d.slide) * fs;
      } else {
        d.vy += 320 * dt;
        d.y += d.vy * dt;
      }
      const fade = d.age < 0.55 ? Math.min(1, d.age / 0.1) : 1 - (d.age - 0.55) / 0.45;
      d.el.setAttribute('transform', `translate(${d.x.toFixed(2)} ${d.y.toFixed(2)}) scale(${(fs * 0.7).toFixed(2)})`);
      d.el.style.opacity = (0.85 * fade).toFixed(2);
    });
    this.haze.forEach((h) => {
      h.age += dt / 2.2;
      if (h.age >= 1) h.age -= 1;
      h.el.setAttribute('transform', `translate(${(h.x + Math.sin(t * 2 + h.x) * 3).toFixed(2)} ${(SC.ROAD_Y + 6 - h.age * 50).toFixed(2)})`);
      h.el.style.opacity = (hot * 0.5 * Math.sin(h.age * Math.PI)).toFixed(2);
    });

    // Wind: leaves tumble through the scene.
    const windy = Math.max(mood.wind || 0, clamp(((this.look.wind || 0) - 35) / 20, 0, 1));
    const ws = 120 + (this.look.wind || 0) * 6;
    this.leaves.forEach((l) => {
      l.x -= ws * l.s * dt;
      l.r += 420 * dt * l.s;
      if (l.x < -20) { l.x = SC.W + rnd(20, 300); l.y = rnd(60, 230); }
      const y = l.y + Math.sin(t * 3 + l.x * 0.02) * 12;
      l.el.setAttribute('transform', `translate(${l.x.toFixed(2)} ${y.toFixed(2)}) rotate(${(l.r % 360).toFixed(0)}) scale(${l.s.toFixed(2)})`);
      l.el.style.opacity = (windy * 0.95).toFixed(2);
    });
  }

  _splash(x, y) {
    const s = this.splashes.find((q) => q.age >= 1);
    if (!s) return;
    s.age = 0;
    s.el.setAttribute('cx', x.toFixed(2));
    s.el.setAttribute('cy', y.toFixed(2));
  }
}

/* ------------------------------------------------------------------ *
 *  Small icons for the value tiles
 * ------------------------------------------------------------------ */
const TILE_ICON = {
  rain: '<path d="M-7.5 1.5 a4.8 4.8 0 0 1 0.6 -9.5 a6.4 6.4 0 0 1 12.2 1.6 a4 4 0 0 1 0.7 7.9 Z M-4 5 l-1 3 M1 5 l-1 3 M6 5 l-1 3"/>',
  wind: '<path d="M-11 -4.5 H4 a3 3 0 1 0 -3 -3 M-11 1 H7.5 a3 3 0 1 1 -3 3 M-11 6.5 H0"/>',
  temp: '<path d="M-2.6 3.6 V-8.4 a2.6 2.6 0 0 1 5.2 0 V3.6 a4.8 4.8 0 1 1 -5.2 0 Z M0 -4 V5"/>',
};

/* ------------------------------------------------------------------ *
 *  Demo mode: sample weather that changes by itself, so every scene,
 *  every reaction and every bit of comedy can be seen. Ranges are
 *  [lowest, highest] over the day; chosen so each one triggers its
 *  reason for all activities.
 * ------------------------------------------------------------------ */
const DEMO_WEATHER = [
  { key: 'sunny', temp: [20, 25], prob: [0, 5], rain: [0, 0], wind: [11, 16] },
  { key: 'showers', temp: [14, 19], prob: [25, 45], rain: [0.2, 0.9], wind: [16, 23] },
  { key: 'storm', temp: [13, 17], prob: [10, 20], rain: [0, 0.1], wind: [42, 56] },
  { key: 'rain', temp: [11, 14], prob: [85, 95], rain: [2, 4], wind: [10, 16] },
  { key: 'cold', temp: [-5, 0], prob: [0, 5], rain: [0, 0], wind: [6, 10] },
  { key: 'snow', temp: [-3, 0], prob: [70, 85], rain: [0.8, 2], wind: [12, 18] },
  { key: 'heat', temp: [37, 41], prob: [0, 5], rain: [0, 0], wind: [5, 9] },
  { key: 'calm', temp: [17, 22], prob: [0, 5], rain: [0, 0], wind: [1, 4], only: 'sailing' },
];

function demoList(activity) {
  return DEMO_WEATHER.filter((d) => !d.only || d.only === activity);
}

/** Hourly values 06:00 to 18:00 for a demo weather, warmest at 15:00. */
function demoHours(d) {
  const out = [];
  for (let h = WINDOW_START; h <= WINDOW_END; h += 1) {
    const day = Math.max(0, Math.sin(((h - 6) / 18) * Math.PI * 1.5));
    const wave = 0.5 + 0.5 * Math.sin(h * 1.3);
    out.push({
      temp: lerp(d.temp[0], d.temp[1], day),
      rainProb: lerp(d.prob[0], d.prob[1], wave),
      rain: lerp(d.rain[0], d.rain[1], wave),
      wind: lerp(d.wind[0], d.wind[1], 0.5 + 0.5 * Math.sin(h * 0.9 + 1)),
    });
  }
  return out;
}

/**
 * Why the weather is not right, per reason: 1 = unsuitable, 0.5 = borderline.
 * cold/hot from the daily minimum temperature, calm only for wind range
 * activities (sailing) when there is too little wind.
 */
function moodOf(res, c) {
  const { m, rating } = res;
  const sev = (r) => (r === 'bad' ? 1 : r === 'warn' ? 0.5 : 0);
  const mood = { cold: 0, hot: 0, wind: 0, rain: 0, calm: 0 };
  mood.rain = sev(rating.rain);
  if (rating.temp !== 'ok') {
    if (m.tempMin < c.temp_ideal_min) mood.cold = sev(rating.temp);
    else mood.hot = sev(rating.temp);
  }
  if (rating.wind !== 'ok') {
    if (c.wind_mode === 'range' && m.windAvg < c.wind_ideal_min) mood.calm = sev(rating.wind);
    else mood.wind = sev(rating.wind);
  }
  return mood;
}

/* ================================================================== *
 *  Card
 * ================================================================== */
class WeatherGoByLutarym extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
    this._hass = null;
    this._config = null;
    this._hourly = null;
    this._state = 'loading';
    this._timer = null;
    this._abort = null;
    this._raf = null;
    this._visible = true;
    this._built = false;
    this._scene = null;
  }

  /* -------------------- Home Assistant API -------------------- */

  setConfig(config) {
    if (!config) throw new Error('Invalid configuration');
    const activity = ACTIVITY_KEYS.includes(config.activity) ? config.activity : 'bike';
    const p = ACTIVITY_PRESETS[activity];
    const num = (key, fallback) => {
      const v = config[key];
      return v === '' || v == null || !isNum(Number(v)) ? fallback : Number(v);
    };

    const prev = this._config;
    this._config = {
      activity,
      lat: num('lat', 52.52),
      lon: num('lon', 13.405),
      title: config.title || null,
      wind_mode: p.windMode,
      rain_prob_ideal_max: num('rain_prob_ideal_max', p.rain_prob_ideal_max),
      rain_prob_tolerance: num('rain_prob_tolerance', p.rain_prob_tolerance),
      rain_amount_ideal_max: num('rain_amount_ideal_max', p.rain_amount_ideal_max),
      rain_amount_tolerance: num('rain_amount_tolerance', p.rain_amount_tolerance),
      wind_ideal_min: num('wind_ideal_min', p.wind_ideal_min ?? 0),
      wind_ideal_max: num('wind_ideal_max', p.wind_ideal_max),
      wind_tolerance: num('wind_tolerance', p.wind_tolerance),
      temp_ideal_min: num('temp_ideal_min', p.temp_ideal_min),
      temp_ideal_max: num('temp_ideal_max', p.temp_ideal_max),
      temp_tolerance: num('temp_tolerance', p.temp_tolerance),
      height: config.height === '' || config.height == null || !isNum(Number(config.height)) ? null : clamp(Number(config.height), 100, 800),
      demo: config.demo === true,
      demo_interval: clamp(num('demo_interval', 20), 5, 600),
    };

    if (prev && prev.activity !== activity) this._built = false;
    const demoChanged = !prev || prev.demo !== this._config.demo || prev.demo_interval !== this._config.demo_interval;
    const moved = prev && (prev.lat !== this._config.lat || prev.lon !== this._config.lon);
    if (this.isConnected) {
      this._build();
      if (demoChanged) this._setupDemo();
      if (moved && !this._config.demo) this._fetch();
      else this._refresh();
      this._fit();
    }
  }

  /** Starts or stops the demo weather rotation. */
  _setupDemo() {
    clearInterval(this._demoTimer);
    this._demoTimer = null;
    if (!this._config || !this._config.demo || !this.isConnected) {
      if (this._config && !this._config.demo && !this._hourly && this.isConnected) this._fetch();
      return;
    }
    this._demoIdx = this._demoIdx || 0;
    this._demoTimer = setInterval(() => {
      this._demoIdx = (this._demoIdx + 1) % demoList(this._config.activity).length;
      this._refresh();
    }, this._config.demo_interval * 1000);
    this._demoStart = performance.now();
    this._refresh();
  }

  set hass(hass) {
    const langChanged = !this._hass || lutarymLang(this._hass) !== lutarymLang(hass);
    this._hass = hass;
    if (!this._built) this._build();
    else if (langChanged) this._refresh();
  }

  getCardSize() { return 4; }

  /**
   * Sections view: half the width and 4 rows (248 px) by default. Width
   * and height can be changed in the dashboard; the scene fills the cell.
   */
  getGridOptions() {
    const h = this._config && this._config.height;
    // A fixed height takes as many rows (56 px + 8 px gap) as it needs.
    const rows = h ? Math.max(2, Math.round((h + 8) / 64)) : 4;
    return { columns: 6, rows, min_columns: 3, max_columns: 12, min_rows: 2 };
  }

  static getConfigElement() { return document.createElement(EDITOR_TAG); }

  static getStubConfig() { return { activity: 'bike', lat: 52.52, lon: 13.405 }; }

  connectedCallback() {
    this._build();
    if (this._built && !this._ro && window.ResizeObserver) {
      this._ro = new ResizeObserver(() => requestAnimationFrame(() => this._fit()));
      this._ro.observe(this);
    }
    if (!this._timer) this._timer = setInterval(() => this._fetch(), REFRESH_MS);
    if (this._config && this._config.demo) this._setupDemo();
    else if (this._config && !this._abort) this._fetch();
    if (!this._observer && window.IntersectionObserver) {
      // Pause the animation while the card is out of view.
      this._observer = new IntersectionObserver((entries) => {
        this._visible = entries.some((e) => e.isIntersecting);
        if (this._visible) this._startLoop();
      });
      this._observer.observe(this);
    }
    this._startLoop();
  }

  disconnectedCallback() {
    clearInterval(this._timer);
    this._timer = null;
    clearInterval(this._demoTimer);
    this._demoTimer = null;
    if (this._abort) this._abort.abort();
    this._abort = null;
    if (this._observer) this._observer.disconnect();
    this._observer = null;
    if (this._ro) this._ro.disconnect();
    this._ro = null;
    if (this._raf) cancelAnimationFrame(this._raf);
    this._raf = null;
    if (this._scene && this._scene.dispose) {
      this._scene.dispose();
      this._scene = null;
      this._built = false;
    }
  }

  /* -------------------- Data -------------------- */

  async _fetch() {
    if (!this._config || this._config.demo) return;
    if (this._abort) this._abort.abort();
    const ctrl = new AbortController();
    this._abort = ctrl;
    const { lat, lon } = this._config;
    const url = 'https://api.open-meteo.com/v1/dwd-icon'
      + `?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lon)}`
      + '&hourly=temperature_2m,precipitation_probability,precipitation,wind_speed_10m'
      + '&forecast_days=3&timezone=auto';
    try {
      const resp = await fetch(url, { signal: ctrl.signal });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = await resp.json();
      this._hourly = data.hourly ?? null;
      this._state = this._hourly ? 'ready' : 'error';
    } catch (e) {
      if (e.name === 'AbortError') return;
      console.error(`[${CARD_TAG}] fetch error:`, e);
      if (!this._hourly) this._state = 'error';
    } finally {
      if (this._abort === ctrl) this._abort = null;
    }
    this._refresh();
  }

  /* -------------------- Layout -------------------- */

  _build() {
    if (this._built || !this._config) return;
    this._built = true;
    if (this._scene && this._scene.dispose) this._scene.dispose();
    // Real 3D scenes; the 2D ones are only for browsers without WebGL 2.
    const use3d = !!LWG3D.scenes[this._config.activity] && !this._no3d && LWG3D.supported();
    this._scene = use3d ? null : new WeatherScene(this.shadowRoot, this._config.activity);

    const tile = (id) => `
      <div class="val" id="tile-${id}">
        <svg viewBox="-12 -12 24 24" class="val-icon"><g>${TILE_ICON[id]}</g></svg>
        <span class="pre" id="pre-${id}"></span><b id="num-${id}">–</b><span class="unit" id="unit-${id}"></span><span class="sub" id="sub-${id}"></span>
      </div>`;

    this.shadowRoot.innerHTML = `
      <style>${this._css()}</style>
      <ha-card>
        <div class="lwg">
          <div class="stage">
            ${use3d ? '<canvas class="scene" id="scene-gl" aria-hidden="true"></canvas>' : `
            <svg class="scene" id="scene-svg" viewBox="0 0 ${SC.W} ${SC.H}" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
              ${this._scene.svg()}
            </svg>`}
            <div class="badge" id="badge">
              <span class="q" id="q"></span>
              <span class="verdict" id="verdict"></span>
              <span class="when" id="when"></span>
            </div>
            <div class="src" id="src"></div>
            <div class="vals">${tile('rain')}${tile('wind')}${tile('temp')}</div>
            <div class="demo-bar" id="demo-bar" hidden></div>
          </div>
        </div>
      </ha-card>`;

    this._el = (id) => this.shadowRoot.getElementById(id);
    if (use3d) {
      try {
        this._scene = new LWG3D.scenes[this._config.activity](this._el('scene-gl'));
      } catch (e) {
        // No WebGL after all: draw the 2D scene instead.
        console.warn(`[${CARD_TAG}] 3D not available, using 2D:`, e);
        this._no3d = true;
        this._built = false;
        this._build();
        return;
      }
    }
    if (this._scene.attach) this._scene.attach(this._el);
    // The scene keeps its size; a narrow card shows a cut-out around the figure.
    if (this._ro) this._ro.disconnect();
    if (window.ResizeObserver) {
      this._ro = new ResizeObserver(() => requestAnimationFrame(() => this._fit()));
      this._ro.observe(this);
    }
    this._fit();
    requestAnimationFrame(() => this._fit());
    this._refresh();
    this._startLoop();
  }

  /**
   * Same scale as the full scene at the stage height. If the card is
   * narrower, the sides are cut off around the figure's focus point; if it
   * is wider, the sky is trimmed instead.
   */
  _fit() {
    const svg = this._el && (this._el('scene-svg') || this._el('scene-gl'));
    if (!svg) return;
    // Height set in the card's options wins. Otherwise follow the dashboard;
    // without a height from it (no rows) the card uses its own.
    const root = this.shadowRoot.querySelector('.lwg');
    const fixed = this._config.height;
    root.classList.toggle('fixedh', !!fixed);
    svg.parentElement.style.height = fixed ? `${fixed}px` : '';
    this.style.height = fixed ? 'auto' : '';
    root.classList.remove('free');
    if (!fixed && this.getBoundingClientRect().height <= 101) root.classList.add('free');
    const box = svg.parentElement.getBoundingClientRect();
    root.classList.toggle('short', box.height < 175);
    if (!box.width || !box.height) return;
    if (svg.tagName === 'CANVAS') {
      // 3D: same height, a narrow card shows less to the sides.
      this._scene.resize(box.width, box.height);
      this._scene.redraw();
      return;
    }
    const fig = FIGURES[this._config.activity] || FIGURES.bike;
    const vw = box.width / (box.height / SC.H);
    if (vw <= SC.W) {
      const focus = fig.focus ?? fig.anchor[0];
      const x0 = clamp(focus - vw / 2, 0, SC.W - vw);
      svg.setAttribute('viewBox', `${x0.toFixed(1)} 0 ${vw.toFixed(1)} ${SC.H}`);
    } else {
      const vh = SC.W * (box.height / box.width);
      svg.setAttribute('viewBox', `0 ${(SC.H - vh).toFixed(1)} ${SC.W} ${vh.toFixed(1)}`);
    }
  }

  /** Writes everything that depends on config, language and data. */
  _refresh() {
    if (!this._built || !this._config) return;
    const $ = this._el;
    const hass = this._hass;
    const c = this._config;
    const info = activityInfo(hass, c.activity);
    const nf1 = numberFormat(hass, 1);
    const nf0 = numberFormat(hass, 0);
    const fmt1 = (v) => (isNum(v) ? nf1.format(v) : '–');

    $('q').textContent = c.title || info.question;
    $('src').textContent = `${c.demo ? t(hass, 'demoNote') : t(hass, 'source')} · v${VERSION}`;

    const target = targetDate();
    const isTomorrow = isoDate(target) !== isoDate(new Date());
    let hours;
    if (c.demo) {
      const list = demoList(c.activity);
      const d = list[(this._demoIdx || 0) % list.length];
      hours = demoHours(d);
      $('when').textContent = `${t(hass, 'demo')} · ${t(hass, `demo_${d.key}`)}`;
      // Progress bar until the next change.
      const bar = $('demo-bar');
      bar.style.transition = 'none';
      bar.style.width = '0%';
      bar.hidden = false;
      void bar.offsetWidth;
      bar.style.transition = `width ${c.demo_interval}s linear`;
      bar.style.width = '100%';
    } else {
      $('demo-bar').hidden = true;
      $('when').textContent = `${isTomorrow ? t(hass, 'tomorrow') : t(hass, 'today')} · 06–18 h`;
      hours = this._state === 'ready' ? dayHours(this._hourly, target) : null;
    }
    const res = hours ? evaluate(hours, c) : null;

    if (!res) {
      $('verdict').textContent = this._state === 'loading' ? t(hass, 'loading') : t(hass, 'noData');
      $('badge').style.setProperty('--accent', COLOR.neutral);
      ['rain', 'wind', 'temp'].forEach((id) => this._tile(id, null, '', '–', '', '', ''));
      this._scene.setLook(weatherLook(null), 0, {});
      return;
    }

    const { m, rating, overall } = res;
    const labels = { go: t(hass, 'statusGo'), maybe: t(hass, 'statusMaybe'), nogo: t(hass, 'statusNogo') };
    $('verdict').textContent = labels[overall];
    $('badge').style.setProperty('--accent', COLOR[OVERALL_RATING[overall]]);

    this._tile('rain', rating.rain, '', isNum(m.rainProb) ? nf0.format(m.rainProb) : '–', '%',
      `${fmt1(m.rainAmount)} mm`,
      `${t(hass, 'rainLabel')}: ${t(hass, 'pre_max')} ${isNum(m.rainProb) ? nf0.format(m.rainProb) : '–'} %, ${t(hass, 'pre_max')} ${fmt1(m.rainAmount)} mm`);
    if (c.wind_mode === 'range') {
      this._tile('wind', rating.wind, t(hass, 'pre_avg'), nf0.format(m.windAvg), 'km/h',
        `${t(hass, 'ideal')} ${nf0.format(c.wind_ideal_min)}–${nf0.format(c.wind_ideal_max)}`,
        `${t(hass, 'windLabel')}: ${t(hass, 'pre_avg')} ${fmt1(m.windAvg)} km/h, ${t(hass, 'ideal')} ${nf0.format(c.wind_ideal_min)}–${nf0.format(c.wind_ideal_max)} km/h`);
    } else {
      this._tile('wind', rating.wind, '', nf0.format(m.windMax), 'km/h',
        `${t(hass, 'pre_min')} ${nf0.format(m.windMin)}`,
        `${t(hass, 'windLabel')}: ${t(hass, 'pre_max')} ${fmt1(m.windMax)} km/h, ${t(hass, 'pre_min')} ${fmt1(m.windMin)} km/h`);
    }
    this._tile('temp', rating.temp, '', `${nf0.format(m.tempMin)}–${nf0.format(m.tempMax)}`, '°C', '',
      `${t(hass, 'tempLabel')}: ${t(hass, 'pre_min')} ${fmt1(m.tempMin)} °C, ${t(hass, 'pre_max')} ${fmt1(m.tempMax)} °C`);

    this._scene.lang = lutarymLang(hass);
    this._scene.setLook(weatherLook(m), PACE[overall], moodOf(res, c));
    if (prefersReducedMotion()) this._scene.still();
  }

  _tile(id, rating, pre, num, unit, sub, title) {
    const $ = this._el;
    $(`tile-${id}`).title = title || '';
    $(`tile-${id}`).style.setProperty('--accent', rating ? COLOR[rating] : COLOR.neutral);
    $(`pre-${id}`).textContent = pre ? `${pre} ` : '';
    $(`num-${id}`).textContent = num;
    $(`unit-${id}`).textContent = unit ? ` ${unit}` : '';
    $(`sub-${id}`).textContent = sub;
  }

  /* -------------------- Animation -------------------- */

  _startLoop() {
    if (this._raf || !this._built || !this.isConnected) return;
    if (prefersReducedMotion()) { this._scene.still(); return; }
    let last = performance.now();
    const tick = (now) => {
      if (!this.isConnected || this._visible === false) { this._raf = null; return; }
      const raw = (now - last) / 1000;
      // After a pause (hidden tab) continue smoothly instead of jumping.
      const dt = raw > 0.25 ? 1 / 60 : Math.min(0.05, Math.max(0, raw));
      last = now;
      this._scene.step(dt);
      this._raf = requestAnimationFrame(tick);
    };
    this._raf = requestAnimationFrame(tick);
  }

  /* -------------------- Styles -------------------- */

  _css() {
    return `
      :host { display: block; height: 100%; }
      ha-card { overflow: hidden; height: 100%; }
      .lwg {
        container-type: inline-size; height: 100%;
        background: #0D131B; color: #E8EDF4;
        border-radius: var(--ha-card-border-radius, 12px); overflow: hidden;
        font-family: Roboto, "Segoe UI", system-ui, -apple-system, sans-serif;
      }
      .stage { position: relative; overflow: hidden; height: 100%; min-height: 100px; }
      .free .stage { height: 230px; }
      .fixedh { height: auto; }
      .short .when { display: none; }
      .short .badge { padding: 3px 9px 4px; top: 6px; left: 6px; }
      .short .q { font-size: 8.5px; }
      .short .verdict { font-size: 13.5px; }
      .short .vals { padding-top: 10px; }
      .scene { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
      .drop { stroke: #9CC3F0; stroke-width: 1.4; stroke-linecap: round; opacity: 0.75; }
      .flake { fill: #F2F6FB; opacity: 0.9; }
      .splash { fill: none; stroke: #9CC3F0; stroke-width: 1; }
      .streak { fill: none; stroke: #DDE4EE; stroke-width: 1.6; stroke-linecap: round; }
      .puff { fill: #E8F2FF; opacity: 0; }
      .foam { fill: #E8F2FF; opacity: 0; }
      .smoke { fill: #CBD5E1; opacity: 0; }
      .flame { fill: #FFB020; opacity: 0.92; }
      .spark { fill: #FFC44D; opacity: 0; }
      .wdrop { fill: #9CC3F0; opacity: 0; }
      .shard { fill: #DFF3FF; opacity: 0; }
      .flame:nth-child(even) { fill: #FF7A1A; }
      .cap { fill: none; stroke: #F2F6FB; stroke-width: 1.6; stroke-linecap: round; opacity: 0; }
      .crest { fill: none; stroke: #BFD8F0; stroke-width: 1.4; }
      .sweat { fill: #9CC3F0; opacity: 0; }
      .haze { fill: none; stroke: #FFE0B0; stroke-width: 2; stroke-linecap: round; opacity: 0; }
      .leaf { opacity: 0; }

      .badge {
        --accent: ${COLOR.neutral};
        position: absolute; left: 8px; top: 8px; max-width: calc(100% - 16px);
        display: flex; flex-direction: column; gap: 0;
        padding: 5px 11px 6px; border-radius: 11px;
        background: rgba(11, 16, 23, 0.8);
        border: 1.5px solid var(--accent);
        box-shadow: 0 0 16px -4px var(--accent);
        transition: border-color 700ms ease, box-shadow 700ms ease;
      }
      .q {
        font-size: 9.5px; font-weight: 600; letter-spacing: 0.07em;
        text-transform: uppercase; color: #C4CEDB;
        white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
      }
      .verdict {
        font-size: 16px; font-weight: 700; color: var(--accent); line-height: 1.25;
        white-space: nowrap; transition: color 700ms ease;
      }
      .when { font-size: 9.5px; font-weight: 600; color: #9AA6B6; letter-spacing: 0.02em; white-space: nowrap; }
      .src {
        position: absolute; right: 8px; top: 6px;
        font-size: 8px; color: rgba(232, 237, 244, 0.6); letter-spacing: 0.02em;
        text-shadow: 0 1px 2px rgba(0, 0, 0, 0.6); pointer-events: none;
      }
      .demo-bar {
        position: absolute; left: 0; bottom: 0; height: 2px; width: 0;
        background: #3D8BFF; opacity: 0.9;
      }
      .demo-bar[hidden] { display: none; }

      /* Values as a strip at the bottom of the scene, below the figure. */
      .vals {
        position: absolute; left: 0; right: 0; bottom: 0;
        display: flex; justify-content: space-evenly; align-items: center; gap: 6px;
        padding: 14px 8px 4px;
        background: linear-gradient(180deg, rgba(8, 12, 18, 0) 0%, rgba(8, 12, 18, 0.82) 55%);
        pointer-events: auto;
      }
      .val {
        --accent: ${COLOR.neutral};
        display: flex; align-items: baseline; gap: 3px; white-space: nowrap;
        font-variant-numeric: tabular-nums; text-shadow: 0 1px 2px rgba(0, 0, 0, 0.6);
      }
      .val-icon {
        width: 13px; height: 13px; flex: none; align-self: center; margin-right: 1px;
        fill: none; stroke: var(--accent); stroke-width: 2; stroke-linecap: round; stroke-linejoin: round;
        transition: stroke 700ms ease;
      }
      .val b { font-size: 12.5px; font-weight: 700; color: #FFFFFF; }
      .val .pre, .val .unit { font-size: 9.5px; font-weight: 600; color: #C4CEDB; }
      .val .sub { font-size: 9.5px; color: #9AA6B6; margin-left: 3px; }
      .val .sub:empty { display: none; }

      /* Narrow card: keep the main values only. */
      @container (max-width: 400px) {
        .val .sub { display: none; }
        .src { display: none; }
      }
    `;
  }
}

if (!customElements.get(CARD_TAG)) customElements.define(CARD_TAG, WeatherGoByLutarym);

/* ================================================================== *
 *  Visual config editor
 * ================================================================== */
class WeatherGoByLutarymEditor extends HTMLElement {
  setConfig(config) {
    this._config = { ...config };
    this._render();
  }

  set hass(hass) {
    const langChanged = !this._hass || lutarymLang(this._hass) !== lutarymLang(hass);
    this._hass = hass;
    if (langChanged) this._render();
  }

  get _activity() {
    return ACTIVITY_KEYS.includes(this._config?.activity) ? this._config.activity : 'bike';
  }

  _fireChanged() {
    this.dispatchEvent(new CustomEvent('config-changed', {
      detail: { config: this._config },
      bubbles: true,
      composed: true,
    }));
  }

  _onActivityChange(value) {
    // Reset the rating overrides so the new activity's presets apply.
    const next = { ...this._config };
    OVERRIDE_KEYS.forEach((k) => delete next[k]);
    next.activity = value;
    this._config = next;
    this._render();
    this._fireChanged();
  }

  _onChange(field, value, isNumber) {
    const next = { ...this._config };
    if (value === '' || value == null) delete next[field];
    else next[field] = isNumber ? Number(value) : value;
    this._config = next;
    this._fireChanged();
  }

  _row(label) {
    const wrap = document.createElement('div');
    wrap.className = 'row';
    const l = document.createElement('label');
    l.textContent = label;
    wrap.appendChild(l);
    return wrap;
  }

  _textRow(label, field, value, placeholder, hintText) {
    const wrap = this._row(label);
    const input = document.createElement('input');
    input.type = 'text';
    input.value = value ?? '';
    if (placeholder) input.placeholder = placeholder;
    input.addEventListener('change', (ev) => this._onChange(field, ev.target.value));
    wrap.appendChild(input);
    if (hintText) {
      const hint = document.createElement('div');
      hint.className = 'hint';
      hint.textContent = hintText;
      wrap.appendChild(hint);
    }
    return wrap;
  }

  _checkRow(label, field, value, hintText) {
    const wrap = document.createElement('div');
    wrap.className = 'row';
    const l = document.createElement('label');
    l.className = 'check';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = !!value;
    input.addEventListener('change', (ev) => {
      const next = { ...this._config };
      if (ev.target.checked) next[field] = true;
      else delete next[field];
      this._config = next;
      this._render();
      this._fireChanged();
    });
    l.appendChild(input);
    l.appendChild(document.createTextNode(` ${label}`));
    wrap.appendChild(l);
    if (hintText) {
      const hint = document.createElement('div');
      hint.className = 'hint';
      hint.textContent = hintText;
      wrap.appendChild(hint);
    }
    return wrap;
  }

  _numberRow(label, field, value, placeholder, step) {
    const wrap = this._row(label);
    const input = document.createElement('input');
    input.type = 'number';
    if (step) input.step = step;
    if (value != null) input.value = value;
    if (placeholder != null) input.placeholder = String(placeholder);
    input.addEventListener('change', (ev) => this._onChange(field, ev.target.value, true));
    wrap.appendChild(input);
    return wrap;
  }

  _selectRow(label, value, options) {
    const wrap = this._row(label);
    const select = document.createElement('select');
    options.forEach((opt) => {
      const o = document.createElement('option');
      o.value = opt.value;
      o.textContent = opt.label;
      if (opt.value === value) o.selected = true;
      select.appendChild(o);
    });
    select.addEventListener('change', (ev) => this._onActivityChange(ev.target.value));
    wrap.appendChild(select);
    return wrap;
  }

  _pair(...rows) {
    const div = document.createElement('div');
    div.className = 'row-pair';
    rows.forEach((r) => div.appendChild(r));
    return div;
  }

  _section(text) {
    const div = document.createElement('div');
    div.className = 'section-label';
    div.textContent = text;
    return div;
  }

  _render() {
    if (!this._config) return;
    const cfg = this._config;
    const hass = this._hass;
    const activity = this._activity;
    const p = ACTIVITY_PRESETS[activity];
    const info = activityInfo(hass, activity);
    const v = (k) => cfg[k] ?? p[k];

    this.innerHTML = `
      <style>
        .form { display: flex; flex-direction: column; gap: 14px; padding: 4px 0; }
        .row { display: flex; flex-direction: column; gap: 4px; }
        .row label { font-size: 13px; font-weight: 500; color: var(--primary-text-color); }
        .row input[type="text"], .row input[type="number"], .row select {
          padding: 8px 10px; border: 1px solid var(--divider-color, #ccc);
          border-radius: 6px; background: var(--card-background-color, #fff);
          color: var(--primary-text-color); font-size: 14px; box-sizing: border-box;
        }
        .row-pair { display: flex; gap: 16px; }
        .row-pair > .row { flex: 1; min-width: 0; }
        .section-label {
          font-size: 12px; font-weight: 600; text-transform: uppercase;
          letter-spacing: 0.06em; color: var(--secondary-text-color);
          border-top: 1px solid var(--divider-color, #e0e0e0);
          padding-top: 12px; margin-top: 4px;
        }
        .hint { font-size: 11px; color: var(--secondary-text-color); }
        .row label.check { display: flex; align-items: center; gap: 8px; cursor: pointer; font-size: 14px; }
        .row label.check input { width: 18px; height: 18px; margin: 0; }
      </style>
      <div class="form"></div>`;
    const form = this.querySelector('.form');
    const ver = document.createElement('div');
    ver.className = 'hint';
    ver.textContent = `Weather Go by Lutarym · v${VERSION}`;
    form.appendChild(ver);

    form.appendChild(this._selectRow(
      t(hass, 'editorActivity'), activity,
      ACTIVITY_KEYS.map((k) => ({ value: k, label: `${ACTIVITY_PRESETS[k].emoji} ${activityInfo(hass, k).label}` })),
    ));
    form.appendChild(this._pair(
      this._numberRow(t(hass, 'editorLat'), 'lat', cfg.lat, 52.52, 'any'),
      this._numberRow(t(hass, 'editorLon'), 'lon', cfg.lon, 13.405, 'any'),
    ));
    form.appendChild(this._textRow(
      t(hass, 'editorTitle'), 'title', cfg.title, info.question,
      t(hass, 'editorTitleHint', { title: info.question }),
    ));

    form.appendChild(this._section(t(hass, 'sectionLook')));
    const hRow = this._numberRow(t(hass, 'editorHeight'), 'height', cfg.height, '', '10');
    const hHint = document.createElement('div');
    hHint.className = 'hint';
    hHint.textContent = t(hass, 'editorHeightHint');
    hRow.appendChild(hHint);
    hRow.querySelector('input').min = '100';
    hRow.querySelector('input').max = '800';
    form.appendChild(hRow);

    form.appendChild(this._section(t(hass, 'sectionDemo')));
    form.appendChild(this._checkRow(t(hass, 'editorDemo'), 'demo', cfg.demo, t(hass, 'editorDemoHint')));
    if (cfg.demo) {
      form.appendChild(this._numberRow(t(hass, 'editorDemoInterval'), 'demo_interval', cfg.demo_interval ?? 20, 20, '1'));
    }

    form.appendChild(this._section(t(hass, 'sectionRain')));
    form.appendChild(this._pair(
      this._numberRow(t(hass, 'editorRainProbMax'), 'rain_prob_ideal_max', v('rain_prob_ideal_max'), p.rain_prob_ideal_max),
      this._numberRow(t(hass, 'editorRainProbTolerance'), 'rain_prob_tolerance', v('rain_prob_tolerance'), p.rain_prob_tolerance),
    ));
    form.appendChild(this._pair(
      this._numberRow(t(hass, 'editorRainAmountMax'), 'rain_amount_ideal_max', v('rain_amount_ideal_max'), p.rain_amount_ideal_max, '0.1'),
      this._numberRow(t(hass, 'editorRainAmountTolerance'), 'rain_amount_tolerance', v('rain_amount_tolerance'), p.rain_amount_tolerance, '0.1'),
    ));

    form.appendChild(this._section(t(hass, 'sectionWind')));
    if (p.windMode === 'range') {
      const hint = document.createElement('div');
      hint.className = 'hint';
      hint.textContent = t(hass, 'windRangeHint');
      form.appendChild(hint);
      form.appendChild(this._pair(
        this._numberRow(t(hass, 'editorWindMinRange'), 'wind_ideal_min', v('wind_ideal_min'), p.wind_ideal_min),
        this._numberRow(t(hass, 'editorWindMaxRange'), 'wind_ideal_max', v('wind_ideal_max'), p.wind_ideal_max),
      ));
      form.appendChild(this._numberRow(t(hass, 'editorWindTolerance'), 'wind_tolerance', v('wind_tolerance'), p.wind_tolerance));
    } else {
      form.appendChild(this._pair(
        this._numberRow(t(hass, 'editorWindMax'), 'wind_ideal_max', v('wind_ideal_max'), p.wind_ideal_max),
        this._numberRow(t(hass, 'editorWindTolerance'), 'wind_tolerance', v('wind_tolerance'), p.wind_tolerance),
      ));
    }

    form.appendChild(this._section(t(hass, 'sectionTemp')));
    form.appendChild(this._pair(
      this._numberRow(t(hass, 'editorTempMin'), 'temp_ideal_min', v('temp_ideal_min'), p.temp_ideal_min),
      this._numberRow(t(hass, 'editorTempMax'), 'temp_ideal_max', v('temp_ideal_max'), p.temp_ideal_max),
    ));
    form.appendChild(this._numberRow(t(hass, 'editorTempTolerance'), 'temp_tolerance', v('temp_tolerance'), p.temp_tolerance));
  }
}

if (!customElements.get(EDITOR_TAG)) customElements.define(EDITOR_TAG, WeatherGoByLutarymEditor);

console.info(`%c Weather Go by Lutarym %c v${VERSION} `, 'background:#22E07A;color:#0B1017;font-weight:700', 'background:#131A24;color:#E8EDF4');
window.customCards = window.customCards || [];
if (!window.customCards.some((c) => c.type === CARD_TAG)) {
  window.customCards.push({
    type: CARD_TAG,
    name: 'Weather Go by Lutarym',
    get description() { return t(document.querySelector('home-assistant')?.hass, 'cardDescription'); },
  });
}
