import * as THREE from "three";
import { hairMaterial, makeLocks } from "./horsehair.js";
import { loadForge, prepareCondition } from "./fighter-condition.js";
export { recordShieldStrike, updateCondition } from "./fighter-condition.js";

// All the surfaces on a rigid part use one PBR atlas and one draw, even
// when leather, skin and inlaid metal meet on that part.
const { PI, sin, cos, exp, abs, sqrt, max, min } = Math;
const TAU = 2 * PI;
const bell = (x) => exp(-x * x);
const mix = (a, b, t) => a + (b - a) * t;
const clamp = (x) => max(0, min(1, x));
function sequence(seed) {
  return () => ((seed = (Math.imul(seed, 1664525) + 1013904223) | 0) >>> 0) / 4294967296;
}
const brass = [0xd69a4e, 0],
  steel = [0xd6dce5, 0],
  iron = [0x574f48, 0];
const leather = [0x633220, 1],
  hide = [0x36201c, 1],
  umber = [0x190f10, 1];
const voidBlack = [0x090608, 3],
  brassLight = [0xf5cd85, 0],
  sinew = [0xa9784b, 1];

const loader = new THREE.TextureLoader();
const facePaint = new THREE.MeshStandardMaterial({
  bumpScale: 0.015,
  metalness: 0.24,
  roughness: 0.51,
  side: THREE.DoubleSide,
});
const surface = new THREE.MeshStandardMaterial({
  vertexColors: true,
  side: THREE.DoubleSide,
  metalness: 1,
  roughness: 1,
});

// A second set of material samples has a measured field of view per
// swatch. Store repeat counts as 16-bit fixed point (one unit = 1/2048
// of a swatch), independent of the base atlas and its wear patterns.
const swatchCM = [10, 30, 14, 41]; // bronze, leather, skin, linen
function threadCoordinates(positions, charts) {
  const out = new Uint16Array((positions.length / 3) * 2);
  function distance(a, b) {
    return sqrt(
      (positions[a] - positions[b]) ** 2 +
        (positions[a + 1] - positions[b + 1]) ** 2 +
        (positions[a + 2] - positions[b + 2]) ** 2,
    );
  }
  function span(start, stride, steps) {
    let length = 0;
    for (let i = 0; i < steps; i++, start += stride) length += distance(start, start + stride);
    return length;
  }
  for (const [base, cols, rows, material] of charts) {
    const stride = (cols + 1) * 3;
    const across = base * 3 + (rows >> 1) * stride;
    const along = base * 3 + (cols >> 1) * 3;
    const repeats = 41 / swatchCM[material];
    let width = span(across, 3, cols) * repeats;
    const height = span(along, stride, rows) * repeats;
    if (width > 0.72 && distance(across, across + cols * 3) < 0.001) width = Math.round(width);
    // Offset adjacent seams and straps so they each sample different grain.
    const x0 = (base * 421) % 2048,
      y0 = (base * 277) % 2048;
    let k = base * 2;
    for (let j = 0; j <= rows; j++) {
      const v = y0 + (2048 * height * j) / rows;
      for (let i = 0; i <= cols; i++) {
        out[k++] = x0 + (2048 * width * i) / cols;
        out[k++] = v;
      }
    }
  }
  return new THREE.BufferAttribute(out, 2);
}

// Fold the ray bake into existing vertex colors once. Subsequent skinning,
// muscle and cloth deformation move each shaded vertex with the surface.
let contact;
async function loadContact(compact) {
  const path = compact ? "contact-compact.bin" : "contact-full.bin";
  const loader = new THREE.FileLoader().setResponseType("arraybuffer");
  const data = new Uint8Array(
    await loader.loadAsync(new URL("./assets/fighters/" + path, import.meta.url).href),
  );
  const offset = data.indexOf(10);
  const index = JSON.parse(new TextDecoder().decode(data.subarray(0, offset)));
  contact = { index, values: data.subarray(offset + 1) };
}

function applyContact(root, side) {
  if (!contact) return;
  root.traverse((mesh) => {
    const entry = contact.index[side + mesh.name];
    if (!entry) return;
    const [start, count] = entry;
    const colors = mesh.geometry.attributes.color;
    if (count !== colors.count || start + count > contact.values.length) {
      console.warn("Skipping stale contact shading for " + mesh.name);
      return;
    }
    const data = colors.array;
    for (let i = 0, j = 0; i < count; i++, j += 3) {
      const shade = 1 - (0.76 / 255) * contact.values[start + i];
      data[j] *= shade;
      data[j + 1] *= shade;
      data[j + 2] *= shade;
    }
  });
}

export function loadFighterTextures(compact) {
  return Promise.all([
    loadForge(loader, compact),
    loadContact(compact),
    loader.loadAsync(new URL("./assets/textures/arena-shields.webp", import.meta.url).href).then((map) => {
      map.colorSpace = THREE.SRGBColorSpace;
      map.anisotropy = 4;
      facePaint.map = facePaint.bumpMap = map;
      facePaint.needsUpdate = true;
    }),
    loader.loadAsync(new URL("./assets/textures/fighter-surfaces.webp", import.meta.url).href).then((map) => {
      map.anisotropy = 4;
      map.flipY = false;
      surface.map = map;
      buildRelief(map);
    }),
  ]);
}

// Derive the tangent normals and the two material channels from luminance
// in each generated swatch. These maps are shared across every limb and actor.
function buildRelief({ image }) {
  const half = 256,
    size = 2 * half,
    canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(image, 0, 0, size, size);
  const data = ctx.getImageData(0, 0, size, size).data;
  const orm = new Uint8ClampedArray(data.length),
    normals = new Uint8ClampedArray(data.length);
  const rough = [116, 165, 143, 211],
    tone = [135, 63, 123, 194],
    gain = [0.56, 0.4, 0.17, 0.15];
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const i = 4 * (y * size + x),
        row = (x >= half ? 1 : 0) + (y >= half ? 2 : 0);
      const h = (data[i + 1] - tone[row]) * gain[row];
      // Stop height differences at the border between two materials.
      normals[i] = x % half === half - 1 ? 128 : 128 + (data[i + 1] - data[i + 5]) * gain[row];
      normals[i + 1] = y % half === half - 1 ? 128 : 128 + (data[i + 1] - data[i + 1 + 4 * size]) * gain[row];
      normals[i + 2] = 255;
      orm[i + 1] = max(87, rough[row] - h);
      orm[i + 2] = row === 0 ? 204 + h * 0.77 : 0;
      orm[i + 3] = normals[i + 3] = 255;
    }
  function texture(bytes) {
    const t = new THREE.DataTexture(new Uint8Array(bytes.buffer), size, size);
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.needsUpdate = true;
    return t;
  }
  surface.normalMap = texture(normals);
  surface.roughnessMap = surface.metalnessMap = texture(orm);
  surface.needsUpdate = true;
}
// Sample [y, radius X, radius Z, center Z, center X] sections. Local
// Hermite interpolation keeps changes in taper smooth between muscle groups.
function profile(rows, y) {
  let i = 0;
  while (i < rows.length - 2 && y > rows[i + 1][0]) i++;
  const a = rows[i],
    b = rows[i + 1],
    p = rows[max(0, i - 1)],
    n = rows[min(rows.length - 1, i + 2)];
  const span = b[0] - a[0],
    t = clamp((y - a[0]) / span);
  const at = (k) => {
    const av = a[k] ?? 0,
      bv = b[k] ?? 0;
    return (
      mix(av, bv, t * t * (3 - 2 * t)) +
      t *
        (1 - t) *
        span *
        (((1 - t) * (bv - (p[k] ?? 0))) / (b[0] - p[0]) - (t * ((n[k] ?? 0) - av)) / (n[0] - a[0]))
    );
  };
  return [at(1), at(2), at(3), at(4)];
}

// A second index reuses the exact animated surface and its morph targets.
// The light sees a coarser silhouette. Distant views can use it too, with
// hysteresis to keep detail stable as the camera follows the fighters.
function detailLevel(mesh, indices) {
  const geo = mesh.geometry,
    full = geo.index;
  if (!indices.length || indices.length > full.count * 0.85) return;
  const coarse = new full.constructor(indices, 1);
  let distant = false;
  mesh.onBeforeShadow = () => geo.setIndex(coarse);
  mesh.onAfterShadow = mesh.onAfterRender = () => geo.setIndex(full);
  mesh.onBeforeRender = (renderer, scene, camera) => {
    const m = mesh.matrixWorld.elements;
    const distance = Math.hypot(
      camera.position.x - m[12],
      camera.position.y - m[13],
      camera.position.z - m[14],
    );
    const density = (renderer.domElement.height * camera.projectionMatrix.elements[5]) / (2 * distance);
    distant = density < (distant ? 57 : 48);
    if (distant) geo.setIndex(coarse);
  };
}

class Part {
  pos = [];
  colors = [];
  uv = [];
  faces = [];
  coarse = [];
  charts = [];

  grid(m, cols, rows, point, scale = 1) {
    const base = this.pos.length / 3;
    this.charts.push([base, cols, rows, m[1]]);
    // Keep both edges even when the grid has an odd number of segments.
    const du = cols >= 64 ? 3 : cols >= 9 ? 2 : 1;
    const dv = rows >= 56 ? 3 : rows >= 6 ? 2 : 1;
    for (let j = 0; j < rows; j += dv) {
      for (let i = 0; i < cols; i += du) {
        const a = base + j * (cols + 1) + i,
          b = a + min(dv, rows - j) * (cols + 1),
          width = min(du, cols - i);
        this.coarse.push(a, a + width, b, b, a + width, b + width);
      }
    }
    const [scaleU, scaleV] = Array.isArray(scale) ? scale : [scale, scale];
    const c = new THREE.Color(m[0]);
    const [r, g, b] = [
      [1.53, 1.53, 1.53],
      [2.4, 3.04, 3.45],
      [1.14, 1.53, 1.86],
      [1.06, 1.11, 1.18],
    ][m[1]];
    c.r *= r;
    c.g *= g;
    c.b *= b;
    for (let j = 0; j <= rows; j++) {
      for (let i = 0; i <= cols; i++) {
        const u = i / cols,
          v = j / rows;
        const [x, y, z, ao = 1] = point(u, v);
        this.pos.push(x, y, z);
        this.colors.push(c.r * ao, c.g * ao, c.b * ao);
        this.uv.push(
          0.013 + 0.5 * (m[1] % 2) + u * 0.474 * scaleU,
          0.013 + 0.5 * (m[1] >> 1) + v * 0.474 * scaleV,
        );
        if (i === cols || j === rows) continue;
        const a = base + j * (cols + 1) + i,
          b = a + cols + 1;
        this.faces.push(a, a + 1, b, b, a + 1, b + 1);
      }
    }
  }

  body(m, sections, cols = 28, rows = 18, sculpt) {
    const y0 = sections[0][0],
      y1 = sections.at(-1)[0];
    let r;
    this.grid(m, cols, rows, (u, v) => {
      const a = TAU * (u - 0.5),
        y = mix(y0, y1, v);
      if (u === 0) r = profile(sections, y);
      const x = r[3] + r[0] * sin(a),
        z = r[2] + r[1] * cos(a);
      return sculpt ? sculpt(x, y, z, a, v) : [x, y, z];
    });
  }

  ellipsoid(m, x, y, z, rx, ry = rx, rz = rx, cols = 10, rows = 6) {
    this.grid(
      m,
      cols,
      rows,
      (u, v) => {
        const a = TAU * (u - 0.5),
          b = PI * (v - 0.5),
          s = cos(b);
        return [x + rx * sin(a) * s, y + ry * sin(b), z + rz * cos(a) * s, 0.72 + 0.28 * v];
      },
      min(1, rx * 3 + 0.08),
    );
  }

  // Tubing follows a transported normal, so tight scrolls, laces and rolled
  // rims don't flip direction at vertical tangents.
  cord(m, radius, segments, path, sides = 5) {
    const along = new THREE.Vector3(),
      axis = new THREE.Vector3(),
      across = new THREE.Vector3();
    const points = Array.from({ length: segments + 1 }, (_, i) => new THREE.Vector3(...path(i / segments)));
    this.grid(
      m,
      sides,
      segments,
      (u, v) => {
        const j = Math.round(v * segments),
          p = points[j];
        if (u === 0) {
          along.subVectors(points[min(segments, j + 1)], points[max(0, j - 1)]).normalize();
          if (!j) abs(along.x) < 0.8 ? axis.set(1, 0, 0) : axis.set(0, 0, 1);
          across.crossVectors(along, axis).normalize();
          axis.crossVectors(across, along);
        }
        const a = radius * cos(TAU * u),
          b = radius * sin(TAU * u);
        return [
          p.x + a * axis.x + b * across.x,
          p.y + a * axis.y + b * across.y,
          p.z + a * axis.z + b * across.z,
        ];
      },
      0.35,
    );
  }

  stitches(n, path, radius = 0.003) {
    for (let i = 0; i < n; i++)
      this.cord(sinew, radius, 3, (t) => path((i + 0.12 + t * 0.76) / n, sin(PI * t) * radius), 4);
  }

  band(m, y, rx, rz, h, cx = 0, cz = 0, tilt = 0, gap = 0) {
    this.grid(
      m,
      32,
      4,
      (u, v) => {
        const a = gap ? mix(gap, TAU - gap, u) : TAU * (u - 0.5),
          lip = v === 0 || v === 1 ? -0.009 : 0;
        return [
          cx + (rx + lip) * sin(a),
          y + h * (v - 0.5) + tilt * sin(a),
          cz + (rz + lip) * cos(a),
          v === 0 ? 0.45 : 1,
        ];
      },
      [0.78, 0.092],
    );
  }

  mount(parent, name, skinned = false, instances = 0) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    geo.setAttribute("color", new THREE.Float32BufferAttribute(this.colors, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    if (!name.endsWith("ShieldFace")) geo.setAttribute("threadUV", threadCoordinates(this.pos, this.charts));
    geo.setIndex(this.faces);
    geo.computeVertexNormals();
    const obj = instances
      ? new THREE.InstancedMesh(geo, surface, instances)
      : skinned
        ? new THREE.SkinnedMesh(geo, surface)
        : new THREE.Mesh(geo, surface);
    obj.castShadow = obj.receiveShadow = true;
    obj.name = name;
    detailLevel(obj, this.coarse);
    parent.add(obj);
    return obj;
  }
}

const chest = [
  [-0.36, 0.31, 0.225],
  [-0.18, 0.427, 0.287],
  [0.02, 0.439, 0.296],
  [0.24, 0.465, 0.313],
  [0.49, 0.548, 0.332],
  [0.72, 0.606, 0.348],
  [0.88, 0.605, 0.319],
  [0.99, 0.552, 0.254],
  [1.064, 0.43, 0.201, -0.019],
  [1.15, 0.237, 0.172, -0.011],
  [1.23, 0.184, 0.164, 0.008],
  [1.32, 0.18, 0.169, 0.022],
  [1.411, 0.202, 0.191, 0.051],
  [1.507, 0.216, 0.201, 0.062],
];

// The sternum, pectorals, rib cage, linea alba and obliques all share a
// continuous surface. Separate relief meshes would break during a twist.
function torsoSurface(x, y, z, a) {
  const w = abs(x),
    facing = cos(a);
  if (y > 1.067) {
    const tendon = bell((w - 0.109 - 0.27 * (y - 1.17)) / 0.039) * bell((y - 1.218) / 0.162);
    return [x, y, z + 0.017 * tendon * facing, 0.875 - 0.49 * clamp((y - 1.067) * 3.5)];
  }
  if (facing < 0) {
    const traps = bell((w - 0.22) / 0.19) * bell((y - 0.77) / 0.38);
    return [x, y, z + facing * (0.057 * traps - 0.024 * bell(x / 0.043)), 0.96 - 0.24 * bell(x / 0.04)];
  }
  const midline = bell((x + 0.008 * sin(8 * y)) / 0.043);
  const lower = 0.514 + 0.09 * bell((w - 0.445) / 0.12) - 0.018 * bell((w - 0.19) / 0.185);
  const pec =
    bell(((w - 0.258) / 0.264) ** 2) * bell(((y - 0.717 + 0.08 * w) / 0.189) ** 2) * (1 - 0.66 * midline);
  const crease = bell((y - lower) / 0.029) * bell((w - 0.216) / 0.235);
  const clavicle = bell((y - 0.94 + 0.18 * w) / 0.024) * bell((w - 0.24) / 0.218);
  const absTone = bell(((w - 0.112) / 0.102) ** 2);
  let relief = 0.092 * pec - 0.012 * crease + 0.021 * clavicle - 0.009 * midline;
  let darken = 0.17 * midline + 0.19 * crease;
  for (let j = 0; j < 3; j++) {
    const center = 0.377 - j * 0.179 + 0.015 * cos(5 * x) - 0.15 * w + 0.012 * sin(x * 9 + j);
    relief += 0.051 * absTone * bell((y - center) / 0.078);
    darken += 0.156 * absTone * bell((y - center + 0.087) / 0.033);
    const ribs = bell((w - 0.328) / 0.117) * bell((y - 0.59 + j * 0.117 - 0.62 * (w - 0.325)) / 0.049);
    relief += 0.018 * ribs;
  }
  relief += 0.021 * bell((w - 0.308) / 0.085) * bell((y - 0.112) / 0.26);
  const navel = bell(x / 0.021) * bell((y + 0.072) / 0.027);
  relief -= navel * 0.022;
  darken += 0.54 * navel;
  const axilla = bell((w - 0.529) / 0.073) * bell((y - 0.738) / 0.212);
  const harnessV = clamp((y - 0.352) / 0.704);
  const harnessShade = bell((abs(a) - abs(strapAngle(harnessV))) / 0.199) * clamp((y - 0.304) * 15);
  const ao =
    1 -
    facing * darken -
    0.3 * axilla -
    0.32 * bell((y + 0.27) / 0.15) -
    0.3 * bell((y - 1.22) / 0.19) -
    0.31 * harnessShade;
  return [x, y, z + facing * relief, ao];
}

function strapAngle(v) {
  return -1.55 * (1 - v) ** 3 + 1.025 * v ** 1.95;
}

function breast(x, y, lift = 0) {
  const [rx, rz, center] = profile(chest, y);
  const a = Math.asin(max(-1, min(1, x / rx)));
  return [x, y, torsoSurface(x, y, center + cos(a) * rz, a)[2] + lift];
}

function buildTorso(node, { skin, trim, isOpenAI, detailed }) {
  const t = new Part();
  t.body(skin, chest, detailed ? 160 : 94, detailed ? 112 : 72, torsoSurface);
  // Scar tissue and small asymmetries across the sun-facing chest.
  const scar = [isOpenAI ? 0xb3765a : 0x9c5745, 2];
  for (let i = 0; i < (isOpenAI ? 2 : 1); i++) {
    t.grid(scar, 4, 24, (u, v) =>
      breast(
        -0.385 + v * 0.234 + 0.012 * i + (u - 0.5) * 0.016 * sin(PI * v),
        0.85 - v * (isOpenAI ? 0.285 : 0.37) + 0.039 * i + 0.005 * sin(v * 9) + 0.003 * sin(v * 26 + i),
        0.0004 + 0.0027 * sin(PI * u) * sin(PI * v),
      ),
    );
  }
  for (const s of [-1, 1]) {
    const [x, y, z] = breast(s * 0.298, 0.598);
    t.ellipsoid([isOpenAI ? 0x8e4a36 : 0x653327, 2], x, y, z, 0.022, 0.019, 0.004);
  }
  if (detailed) {
    // Short fine hairs fan outward from the sternum and follow the
    // underlying skin through all three chest deformation shapes.
    const random = sequence(isOpenAI ? 9661 : 1827);
    const hair = [isOpenAI ? 0x9b6a50 : 0x81533b, 2];
    for (let i = 0; i < (isOpenAI ? 322 : 214); i++) {
      const s = i % 2 ? 1 : -1;
      const x0 = s * 0.354 * random() ** 1.71;
      const y0 = 0.426 + 0.477 * random() - 0.09 * abs(x0);
      const length = 0.005 + 0.014 * random();
      const dir = 0.66 + random() * 0.78;
      const width = 0.0017 + 0.0016 * random();
      t.grid(
        hair,
        1,
        2,
        (u, v) =>
          breast(
            x0 + s * length * v * cos(dir) + (u - 0.5) * width * (1 - v * 0.94),
            y0 - length * v * sin(dir),
            0.0003 + 0.0024 * sin(PI * v),
          ),
        0.01,
      );
    }
  }
  // The cross straps run from the back over each shoulder, conforming to
  // both the taper of the ribs and the relief of the pectorals.
  for (const s of [-1, 1]) {
    const strap = (u, v, lift, rear = false) => {
      const y = 0.352 + 0.704 * v;
      const [rx, rz, cz] = profile(chest, y);
      const a = s * (strapAngle(v) + (u - 0.5) * 0.321);
      const angle = rear ? PI - a : a;
      const [x, , z] = torsoSurface(rx * sin(angle), y, cz + rz * cos(angle), angle);
      const depth = lift + (s === 1 ? 0.007 : 0);
      return [x + sin(angle) * depth, y, z + cos(angle) * depth];
    };
    for (const rear of [false, true]) {
      t.grid(
        hide,
        8,
        33,
        (u, v) => [
          ...strap(u, v, 0.01 + 0.0045 * sin(u * PI), rear),
          0.78 + 0.44 * sin(u * PI) + 0.1 * sin(41 * v),
        ],
        [0.14, 0.92],
      );
      for (const u of [0.065, 0.935]) {
        t.cord(leather, 0.005, 32, (v) => strap(u, v, 0.016, rear));
        if (detailed) t.stitches(26, (v, r) => strap(mix(u, 0.5, 0.155), v, 0.013 + r, rear));
      }
      for (const v of [0.169, 0.281, 0.73, 0.854])
        t.ellipsoid(trim, ...strap(0.5, v, 0.016, rear), 0.013, 0.013, 0.013, 7, 4);
    }
    const bridge = (u, v) => {
      const [x, y, z] = strap(u, 1, 0.014),
        [, , back] = strap(u, 1, 0.014, true);
      return [x, y + (0.059 - 0.029 * u) * sin(v * PI), mix(z, back, v)];
    };
    t.grid(hide, 6, 10, bridge);
    for (const u of [0.065, 0.935]) t.cord(leather, 0.006, 12, (v) => bridge(u, v));
  }
  const [cx, cy, cz] = breast(0, 0.717, 0.096);
  t.ellipsoid(iron, cx, cy, cz, 0.119, 0.119, 0.039, 32, 12);
  t.cord(trim, 0.011, 26, (u) => [cx + 0.112 * sin(TAU * u), cy + 0.112 * cos(TAU * u), cz + 0.018]);
  t.ellipsoid(trim, cx, cy, cz + 0.047, 0.025, 0.025, 0.013);
  for (let i = 0; i < 10; i++)
    t.grid(trim, 6, 6, (u, v) => {
      const a = (TAU * (i + (u - 0.5) * sin(PI * v) * 0.65)) / 10,
        r = 0.015 + 0.075 * v;
      return [cx + r * sin(a), cy + r * cos(a), cz + 0.041 - 0.008 * v + 0.005 * sin(PI * u)];
    });
  if (detailed)
    for (let i = 0; i < 20; i++) {
      const a = (TAU * (i + 0.5)) / 20;
      t.ellipsoid(
        brassLight,
        cx + 0.097 * sin(a),
        cy + 0.097 * cos(a),
        cz + 0.025,
        0.005,
        0.005,
        0.006,
        6,
        4,
      );
    }
  const trunk = t.mount(node("spineRig"), "trunk", true);
  bindSkin(
    trunk,
    [trunk.parent, node("pelvisRig"), node("neckRig")],
    [
      new THREE.Matrix4(),
      new THREE.Matrix4().makeTranslation(0, 0.36, 0),
      new THREE.Matrix4().makeTranslation(0, -1.14, -0.03),
    ],
    (y) => THREE.MathUtils.smoothstep(-y, -0.06, 0.21),
    (y) => THREE.MathUtils.smoothstep(y, 1.076, 1.36),
  );
}

function buildHelmet(node, { isOpenAI, trim, plate, detailed }) {
  const h = new Part();
  const brow = (a) => 0.454 + 0.018 * cos(2 * a);
  const lip = (a) => brow(a) - 0.024;
  const front = (a, y, r = 0) => {
    const taper = 1 - 0.115 * bell((y - 0.039) / 0.163);
    return [(r + 0.293 * taper) * sin(a), y, (r + 0.359 * taper) * cos(a) + 0.017];
  };
  const jaw = (a) => 0.011 + 0.224 * (1 - bell(a / 1.03)) - 0.083 * bell((abs(a) - PI) / 1.29);
  // Recessed dark lining behind a hammered brass grille. A rolled lip
  // catches the sun on each aperture and follows the curve of the mask.
  h.ellipsoid(umber, 0, 0.375, 0.012, 0.282, 0.316, 0.328, 32, 14);
  h.grid(plate, 64, 13, (u, v) => {
    const a = TAU * (u - 0.5),
      y = mix(jaw(a), lip(a), v);
    return [...front(a, y), 0.65 + 0.24 * v];
  });
  h.grid(trim, 42, 12, (u, v) => {
    const a = 2.444 * (u - 0.5),
      y = mix(jaw(a), lip(a), v);
    return [...front(a, y, 0.005), 0.83 - 0.14 * abs(a)];
  });
  h.cord(trim, 0.013, 52, (u) => {
    const a = 2.444 * (u - 0.5);
    return front(a, jaw(a), 0.013);
  });
  for (let k = 0; k < 5; k++) {
    const n = 6 + Math.floor(k * 1.5);
    for (let j = 0; j < n; j++) {
      const a = (j - (n - 1) * 0.5) * 0.201,
        y = 0.099 + 0.071 * k;
      if (y < jaw(a) + 0.032) continue;
      const vent = (t, r, d) => front(a + (sin(t) * r) / 0.313, y + r * cos(t), d);
      const rim = detailed ? 20 : 10;
      h.grid(voidBlack, rim, 1, (u, v) => vent(TAU * u, 0.026 * v, 0.008));
      h.grid(trim, rim, 4, (u, v) => [
        ...vent(TAU * u, 0.025 + 0.009 * v, 0.008 + 0.009 * sin(v * PI)),
        0.28 + 0.72 * v,
      ]);
    }
  }
  // Extended visor over the grille throws the eyes into shadow.
  const visor = (u, v) => {
    const a = (u - 0.5) * 2.832,
      r = 0.021 + v * (0.028 + 0.064 * cos(a));
    return front(a, brow(a) + 0.019 - v * 0.045, r);
  };
  h.grid(plate, 47, 5, visor);
  h.cord(trim, 0.011, 36, (u) => visor(u, 1));
  const dome = (a, v, r = 0) => {
    const y = mix(brow(a), 0.79, sin(v * PI * 0.5)),
      taper = cos(v * PI * 0.5);
    const flutes = sin(16 * a) ** 2 * sin(v * PI) * 0.01;
    return [(r + 0.31 + flutes) * sin(a) * taper, y, 0.012 + (r + 0.368 + flutes) * cos(a) * taper];
  };
  h.grid(plate, detailed ? 144 : 80, detailed ? 34 : 20, (u, v) => dome(TAU * (u - 0.5), v));
  h.grid(iron, 80, 4, (u, v) => dome(TAU * (u - 0.5), 0.006 + v * 0.103, 0.007));
  for (const v of [0, 0.115]) h.cord(trim, v ? 0.009 : 0.013, 80, (u) => dome(TAU * (u - 0.5), v, 0.007));
  h.cord(trim, 0.008, 78, (u) => {
    const a = TAU * (u - 0.5);
    return front(a, lip(a));
  });
  for (let j = 0; j < 18; j++) h.ellipsoid(trim, ...dome(((j + 0.5) * TAU) / 18 - PI, 0.058, 0.011), 0.012);
  for (const s of [-1, 1]) {
    h.grid(plate, 22, 3, (u, v) => {
      const a = s * (1.28 + u * 1.86);
      return front(a, mix(lip(a) - 0.015, brow(a) + 0.041, v), 0.012);
    });
    const boss = (a, r, d) => [s * d, 0.37 + r * sin(a), 0.028 + r * cos(a)];
    h.ellipsoid(iron, s * 0.296, 0.37, 0.028, 0.036, 0.101, 0.101, 14, 9);
    h.cord(trim, 0.01, 26, (u) => boss(TAU * u, 0.084, 0.318));
    h.ellipsoid(trim, s * 0.329, 0.37, 0.028, 0.019, 0.039, 0.039);
    h.cord(trim, 0.011, 16, (v) => front(s * 1.219, mix(jaw(1.219), lip(1.219), v), 0.012));
    for (let i = 0; i < 7; i++)
      h.ellipsoid(trim, ...boss((TAU * i) / 7, 0.064, 0.325), 0.009, 0.009, 0.009, 6, 4);
    // The cheek piece tucks under the rolled rear plate.
    h.grid(hide, 12, 4, (u, v) => {
      const a = s * (0.91 + u * 0.91);
      return front(a, jaw(a) - 0.041 + 0.055 * v, -0.024 + 0.024 * v);
    });
    h.cord(trim, 0.006, 16, (u) => {
      const a = s * (1.205 + u * 0.53);
      return front(a, jaw(a), 0.002);
    });
    // Repoussé laurel sprays on the crown curve.
    for (let j = 0; j < 8; j++) {
      for (const direction of detailed ? [-1, 1] : [1]) {
        h.grid(trim, 6, 7, (u, v) => {
          const w = (u - 0.5) * sin(PI * v);
          const offset = direction > 0 ? 0.104 : -0.021;
          return [
            ...dome(
              s * (0.18 + j * 0.208 + 0.255 * v + 0.071 * w),
              0.176 + 0.036 * j + offset * v - 0.062 * w,
              0.004 + 0.011 * (1 - abs(2 * u - 1)) * sin(v * PI),
            ),
            0.62 + 0.38 * u,
          ];
        });
      }
    }
    if (detailed) {
      h.cord(brassLight, 0.005, 32, (t) => dome(s * (0.148 + t * 1.71), 0.17 + 0.294 * t, 0.005));
      for (let i = 0; i < 3; i++)
        h.ellipsoid(trim, ...front(s * 1.317, 0.229 + 0.034 * i, 0.005), 0.01, 0.01, 0.01, 7, 4);
    }
  }
  // Flaring nape plate and a chased center rib under the moving horsehair.
  const nape = (u, v, d = 0) => {
    const a = PI + 2.9 * (u - 0.5);
    const flute = 0.006 * sin(13 * a) ** 2 * sin(v * PI);
    return front(a, 0.35 - 0.235 * v, 0.009 + 0.124 * v ** 2 + flute + d);
  };
  h.grid(plate, detailed ? 92 : 36, 12, (u, v) => nape(u, v));
  h.cord(trim, 0.012, 52, (u) => nape(u, 1));
  for (const u of [0, 1]) h.cord(trim, 0.008, 12, (v) => nape(u, v));
  if (detailed) {
    h.cord(trim, 0.004, 112, (u) => nape(u, 0.735, 0.004));
    h.cord(trim, 0.005, 192, (u) => nape(u, 0.855 + 0.075 * sin(32 * PI * u), 0.004));
    for (let i = 0; i < 16; i++)
      h.ellipsoid(trim, ...nape((i + 0.25) / 16, 0.815, 0.006), 0.008, 0.008, 0.008, 6, 4);
  }
  h.grid(iron, 8, 42, (u, v) => {
    const arc = (v - 0.5) * 2.62;
    return [(0.5 - u) * 0.101, 0.465 + 0.344 * cos(arc), 0.012 + 0.349 * sin(arc)];
  });
  for (const s of [-1, 1])
    h.cord(trim, 0.012, 38, (v) => {
      const arc = (v - 0.5) * 2.62;
      return [s * 0.05, 0.466 + 0.344 * cos(arc), 0.012 + 0.349 * sin(arc)];
    });
  h.mount(node("helmetRig"), "galea");
  const crest = node("crest");
  const mount = new Part();
  const arc = (t) => -1.55 + 2.57 * t;
  const track = (a, r, x) => [x, r * cos(a) - 0.303, 0.017 + 1.09 * r * sin(a)];
  for (const s of [-1, 1]) {
    mount.grid(iron, 38, 4, (u, v) => track(arc(u), 0.299 + 0.146 * v, 0.064 * s));
    for (const r of [0.355, 0.445]) mount.cord(trim, 0.011, 38, (u) => track(arc(u), r, 0.063 * s));
    for (let i = 0; i < 14; i++)
      mount.ellipsoid(trim, ...track(arc((i + 0.5) / 14), 0.4, 0.065 * s), 0.014, 0.014, 0.014, 7, 4);
    mount.grid(trim, 5, 2, (u, v) => track(arc(s > 0 ? 1 : 0), 0.325 + 0.117 * v, 0.13 * (u - 0.5)));
  }
  mount.grid(plate, 38, 5, (u, v) => track(arc(u), 0.444, 0.131 * (v - 0.5)));
  mount.mount(crest, "crista");
  return buildHorsehair(crest, isOpenAI, track, arc, detailed);
}

// Retain the combed silhouette and two-sided, tapered ribbons at both LODs.
function buildHorsehair(crest, isOpenAI, track, arc, detailed) {
  const positions = [],
    colors = [],
    faces = [],
    fibers = [];
  const random = sequence(isOpenAI ? 139 : 720);
  const color = new THREE.Color(isOpenAI ? 0xfffdf7 : 0xff762c);
  const short = [];
  const strands = detailed ? 1430 : 720,
    segments = detailed ? 8 : 6;
  for (let i = 0; i < strands; i++) {
    const t = (i + random()) / strands,
      a = arc(t),
      rear = (1 - t) ** 3;
    const rootX = (random() - 0.5) * 0.115,
      spread = (random() - 0.5) * 0.095;
    const fine = i % 3 === 0;
    const tone = (isOpenAI ? 0.44 : 0.26) + random() ** 2 * 0.88;
    const loose = fine ? 0.32 + 0.68 * sin(i * 77.8) ** 2 : 0;
    // The groomed body stays short at the brow. Wisps peel away near
    // the nape where the longer locks spill over the rim of the helmet.
    const tail = 1 - t ** 3;
    const part = t * 32 + 0.57 * sin(t * 17) + 0.14 * sin(t * 81);
    const core = 0.327 + 0.094 * random() + 0.064 * sin(t * PI) + 0.11 * rear;
    const length = core + 0.014 * sin(part) + loose * (0.024 + 0.054 * tail);
    const dir = random() * TAU,
      width = (fine ? 0.0037 : detailed ? 0.011 : 0.016) * (0.5 + random() * 0.5);
    const sweepBack = 0.154 + 0.365 * rear + random() * 0.071;
    // The cut ends of a lock bend together. Individual flyaways take
    // a finer crimp and a distinct taper inside that broader curve.
    const wave = sin(dir * 5);
    const taper = fine ? 0.79 : 1.06 + 0.22 * wave;
    const split = loose * (0.031 + 0.033 * tail);
    const base = positions.length / 3;
    for (let j = 0; j <= segments; j++) {
      // Spend the existing samples on the ends where curvature is highest.
      const u = j / segments;
      const v = u * (1.36 - 0.36 * u);
      const lock = 0.049 * tail * sin(part + 4.3 * v) + 0.016 * sin(t * 57 + v * 5.6);
      const curl = v * v * (lock + 0.014 * wave * cos(v * 7 + dir) + split * sin(dir + v * 6.5));
      const angle =
        a - sweepBack * v * 0.42 - 0.138 * tail * v ** 2.75 + 0.012 * v * sin(t * 82 + v * 7 + dir) + curl;
      const twist = v * v * ((0.023 + split) * sin(dir * 3 + v * 6.5) + 0.023 * cos(part + v * 4));
      const [x, y, z] = track(angle, 0.424 + length * v, rootX + spread * v + twist);
      const light = tone * (0.25 + 0.73 * v + 0.24 * loose) * (1 + 0.12 * sin(dir + 5 * v)),
        radius = width * (0.023 + 0.977 * (1 - v * v) ** taper);
      for (const side of [-1, 1]) {
        const width = side * radius;
        positions.push(
          x + width * sin(dir),
          y - 0.098 * v * v - width * cos(dir) * sin(angle),
          z + width * cos(dir) * cos(angle),
        );
        colors.push(
          color.r * light,
          color.g * light * (1 + wave * (isOpenAI ? 0.025 : 0.21)),
          color.b * light * (1 - wave * (isOpenAI ? 0.05 : 0.12)),
        );
        fibers.push(side, v);
      }
      if (j < segments) {
        const k = base + 2 * j;
        faces.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
        if (j % 2 === 0) short.push(k, k + 1, k + 4, k + 1, k + 5, k + 4);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(faces);
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(fibers, 2));
  const plume = new THREE.Mesh(geometry, hairMaterial());
  plume.name = "horsehair";
  detailLevel(plume, short);
  plume.castShadow = plume.receiveShadow = true;
  plume.userData.locks = makeLocks(plume, segments, random);
  crest.add(plume);
  return plume;
}

export function updateSoftHorsehairPhysics(fighter, wind, elapsed, dt) {
  fighter.softHorsehair.userData.locks.advance(elapsed, dt, wind);
}

// The clip hierarchy is also the skeleton for a continuous surface over the
// joint. Weights are in bone-local coordinates so reflection and KO root
// motion apply identically to the skin and to the rigid fittings.
function bindArm(mesh, lower, side) {
  const upper = mesh.parent;
  const length = -lower.position.y;
  bindSkin(
    mesh,
    [upper, lower, upper.parent],
    [
      new THREE.Matrix4(),
      new THREE.Matrix4().makeTranslation(0, length, 0),
      new THREE.Matrix4()
        .makeRotationZ((side * PI) / 2)
        .scale(new THREE.Vector3(1, 1.28, 1))
        .setPosition(upper.position.x - 0.02 * side, 0.831, 0.008),
    ],
    (y) => THREE.MathUtils.smoothstep(-y, length - 0.183, length + 0.15),
    (y) => THREE.MathUtils.smoothstep(y, -0.213, 0.155),
  );
}

function bindSkin(mesh, bones, binds, lowerWeight, upperWeight) {
  const geo = mesh.geometry,
    pos = geo.attributes.position;
  const indices = new Uint16Array(4 * pos.count),
    weights = new Float32Array(indices.length);
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const second = lowerWeight(y);
    const anchor = upperWeight(y);
    indices[i * 4 + 1] = 1;
    indices[i * 4 + 2] = bones.length > 2 ? 2 : 0;
    weights[i * 4] = 1 - second - anchor;
    weights[i * 4 + 1] = second;
    weights[i * 4 + 2] = anchor;
  }
  geo.setAttribute("skinIndex", new THREE.BufferAttribute(indices, 4));
  geo.setAttribute("skinWeight", new THREE.BufferAttribute(weights, 4));
  mesh.bind(new THREE.Skeleton(bones, binds), new THREE.Matrix4());
}

function buildArms(node, { skin, trim, detailed }) {
  for (const s of [-1, 1]) {
    const hand = s > 0 ? "sword" : "shield";
    const arm = new Part(),
      forearm = new Part();
    arm.body(
      skin,
      [
        [-1.198, 0.081, 0.088],
        [-1.107, 0.097, 0.106],
        [-0.956, 0.121, 0.135],
        [-0.831, 0.152, 0.159, -0.016],
        [-0.731, 0.168, 0.17, -0.009],
        [-0.636, 0.161, 0.154, -0.021],
        [-0.547, 0.151, 0.156],
        [-0.394, 0.156, 0.174, -0.001],
        [-0.29, 0.174, 0.183, 0.004],
        [-0.182, 0.188, 0.188, 0.01],
        [-0.089, 0.204, 0.215, 0.004],
        [0.012, 0.209, 0.222, 0.008],
        [0.101, 0.193, 0.188, 0.003],
        [0.176, 0.155, 0.13],
      ],
      detailed ? 92 : 44,
      detailed ? 74 : 44,
      (x, y, z, a, v) => {
        const u = sin(a) * s;
        const belly = bell((y + 0.359) / 0.126);
        const bicep = belly * 0.022;
        const insertion = bell((y + 0.205 + 0.045 * u) / 0.053) * bell((u - 0.59) / 0.54);
        const cephalic = u - 0.39 - 0.112 * cos(y * 17) - 0.21 * y + 0.034 * sin(40 * y);
        const vein =
          bell((y + 0.268) / 0.211) *
          (0.007 * bell(cephalic / 0.058) + 0.005 * bell((cephalic + 0.94 * (y + 0.263)) / 0.033));
        const elbow = bell((y + 0.618) / 0.145);
        const front = cos(a);
        const striae = bell((a * s - 1.12 - 0.28 * sin(y * 7)) / 0.122) * bell((y + 0.184) / 0.198);
        const shoulder = bell((y + 0.085) / 0.185);
        const groove = bell((a * s - 0.98 + 0.47 * y) / 0.154) * belly;
        const triceps = bell((y + 0.292) / 0.175) * bell((abs(a) - 2.036) / 0.48);
        const shadow = bell((u + 0.82) / 0.373) * shoulder;
        return [
          x +
            sin(a) * (0.014 * elbow + 0.01 * shoulder - 0.008 * insertion - 0.009 * groove + 0.011 * triceps),
          y,
          z +
            front ** 3 * bicep +
            front *
              (0.018 * elbow + vein - 0.009 * insertion - 0.005 * striae - 0.012 * groove + 0.011 * triceps),
          0.961 +
            0.019 * front -
            0.15 * elbow -
            0.065 * striae -
            0.174 * shadow -
            0.124 * groove -
            0.24 * bell((v - 0.212) / 0.052),
        ];
      },
    );
    if (s > 0) {
      arm.band(hide, -0.435, 0.175, 0.207, 0.072, 0, 0.008, 0.014);
      arm.band(trim, -0.42, 0.179, 0.211, 0.013, 0, 0.008, 0.014);
    }
    // Retarget the continuous arm and its fittings to the joint lengths.
    // Keep the shoulder insertion fixed against the clavicle.
    const elbow = node(hand + "Elbow");
    const upper = -elbow.position.y,
      lower = -node("swordHand").position.y;
    for (let j = 1; j < arm.pos.length; j += 3) {
      const d = -arm.pos[j];
      if (d > 0) arm.pos[j] = d < 0.62 ? (-d * upper) / 0.62 : -upper - ((d - 0.62) * lower) / 0.56;
    }
    bindArm(arm.mount(node(hand + "Arm"), hand + "Shoulder", true), elbow, s);
    // The sword manica has angled overlapping flanges, the other arm has
    // leather bindings cinched beneath the shield straps.
    for (let i = 0; i < 5; i++) {
      const r = 0.18 - i * 0.014,
        y = -0.161 - i * 0.086;
      forearm.band(i === 1 || i === 3 ? hide : leather, y, r, r + 0.007, 0.106, 0, -0.006, -0.019);
      forearm.band(
        i % 2 === 0 || s < 0 ? trim : iron,
        y + 0.031,
        r + 0.004,
        r + 0.011,
        0.018,
        0,
        -0.006,
        -0.019,
      );
      for (const d of [-1, 1]) forearm.ellipsoid(trim, d * r, y - 0.014 - d * 0.019, -0.006, 0.013);
      if (detailed) {
        forearm.stitches(21, (t, d) => {
          const a = TAU * t;
          return [(r + d) * sin(a), y - 0.027 - 0.019 * sin(a), -0.006 + (r + 0.007 + d) * cos(a)];
        });
        for (const sign of [-1, 1])
          forearm.ellipsoid(iron, sign * (r + 0.004), y - 0.014 - sign * 0.019, -0.006, 0.007, 0.021, 0.021);
      }
    }
    forearm.band(hide, -0.536, 0.11, 0.108, 0.056);
    for (let j = 1; j < forearm.pos.length; j += 3) forearm.pos[j] *= lower / 0.56;
    forearm.mount(elbow, hand + "Bracer");
    const fist = new Part();
    fist.ellipsoid(skin, 0, -0.024, -0.055, 0.106, 0.135, 0.079, 18, 11);
    // Each finger curves around the same grip radius, from the back of the
    // fist through two prominent knuckles to the palm under the thumb.
    for (let i = 0; i < 4; i++) {
      const y = 0.062 - i * 0.052;
      const r = 0.069 + 0.008 * sin(i * 1.22);
      const joint = (u) => {
        const a = -2.18 + 3.74 * u;
        return [s * r * sin(a), y + 0.006 * cos(u * PI), r * cos(a)];
      };
      fist.cord(skin, 0.0275, detailed ? 24 : 13, joint, detailed ? 12 : 8);
      fist.ellipsoid(skin, ...joint(0.288), 0.036, 0.031, 0.036);
      fist.ellipsoid(skin, ...joint(1), 0.029, 0.026, 0.029);
    }
    const thumb = (t) => [
      s * (0.09 - 0.078 * t * t),
      -0.044 - 0.056 * sin(t * PI * 0.87),
      -0.05 + 0.149 * sin(t * 1.55),
    ];
    fist.cord(skin, 0.039, 11, thumb, 10);
    fist.ellipsoid(skin, ...thumb(1), 0.037, 0.037, 0.033);
    fist.ellipsoid([0xd2a087, 2], 0.024 * s, -0.067, 0.128, 0.022, 0.021, 0.005);
    const grip = fist.mount(s > 0 ? node("swordHand") : node("shieldElbow"), hand + "Fist");
    if (s < 0) grip.position.y = -lower;
  }
}

function buildSword(node, { trim, detailed }) {
  const b = new Part();
  b.band(hide, 0.012, 0.06, 0.061, 0.302);
  b.ellipsoid(trim, 0, 0.176, 0, 0.081, 0.071, 0.08, 18, 9);
  b.band(iron, 0.179, 0.086, 0.085, 0.038);
  b.ellipsoid(leather, 0, -0.162, 0, 0.165, 0.076, 0.087, 22, 10);
  b.band(trim, -0.192, 0.168, 0.09, 0.047);
  if (detailed) {
    // A braided leather grip, peened pommel and stamped guard catch grazing
    // light even when the blade faces the camera edge-on.
    b.cord(leather, 0.008, 192, (v) => [
      0.06 * sin(13 * TAU * v),
      -0.132 + 0.259 * v,
      0.06 * cos(13 * TAU * v),
    ]);
    b.ellipsoid(iron, 0, 0.241, 0, 0.033, 0.02, 0.033);
    b.cord(brassLight, 0.005, 72, (u) => [
      0.17 * sin(TAU * u),
      -0.19 + 0.012 * sin(14 * TAU * u),
      0.091 * cos(TAU * u),
    ]);
    for (let i = 0; i < 12; i++) {
      const a = (TAU * i) / 12;
      b.ellipsoid(brassLight, 0.085 * sin(a), 0.179, 0.085 * cos(a), 0.006, 0.006, 0.006, 7, 4);
    }
  }
  // Diamond section and a tapered fuller, with independent edge normals.
  const bevels = [
    [-1, 0],
    [-0.78, 0.46],
    [-0.265, 1],
    [-0.19, 0.8],
    [0.19, 0.8],
    [0.265, 1],
    [0.78, 0.46],
    [1, 0],
  ];
  for (const s of [-1, 1]) {
    for (let j = 0; j < bevels.length - 1; j++) {
      const face = j === 0 || j === 6 ? [0xeff5f7, 0] : j === 3 ? iron : steel;
      b.grid(face, 1, 28, (u, v) => {
        const [width, depth] = bevels[j + u],
          taper = clamp((1 - v) / 0.19);
        return [
          width * taper * (0.091 - 0.011 * sin(v * PI * 1.5)),
          -0.214 - 1.476 * v,
          s * 0.022 * taper * depth,
          0.65 + 0.35 * clamp(v * 5),
        ];
      });
    }
    b.ellipsoid(trim, 0, -0.281, s * 0.019, 0.014, 0.038, 0.006);
    if (detailed) {
      for (let k = 0; k < 3; k++)
        for (const d of [-1, 1]) {
          b.grid(trim, 3, 6, (u, v) => [
            d * (0.014 * v + 0.004 * sin(PI * v) * (u - 0.5)),
            -0.322 - k * 0.041 + 0.039 * v,
            s * (0.0185 + 0.002 * sin(PI * u)),
          ]);
        }
    }
  }
  b.mount(node("gladius"), "swordBlade");
}

// Read just one half of the atlas at the density of the tessellation. The
// gilded feathers and the lion's mane catch light in relief as the shield turns.
function chasing(rect) {
  const image = facePaint.map.image;
  const canvas = document.createElement("canvas");
  const size = 160;
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(image, rect ? image.width / 2 : 0, 0, image.width / 2, image.height, 0, 0, size, size);
  const pixels = ctx.getImageData(0, 0, size, size).data;
  return (x, y) => {
    const i = Math.round((0.5 + x * 0.496) * (size - 1));
    const j = Math.round((0.5 - y * 0.496) * (size - 1));
    // Green separates the original ochre and ivory from both pigments.
    const gilding = clamp((pixels[4 * (j * size + i) + 1] - 46) / 107);
    const edge = rect ? max(abs(x), abs(y)) : sqrt(x * x + y * y);
    const relief = rect ? 0.008 : 0.012 + 0.016 * bell(edge / 0.38);
    const snout = rect ? 0 : 0.043 * bell(x / 0.169) * bell((y + 0.012) / 0.24);
    return (gilding * relief + snout) * clamp((1 - edge) * 8);
  };
}

function buildShield(node, { trim, shieldType, detailed }) {
  const rect = shieldType === "rect";
  const target = node(rect ? "shieldRect" : "shieldRound");
  if (rect) target.scale.multiplyScalar(1.14);
  const b = new Part(),
    painting = new Part();
  const panel = (u, v) => {
    if (rect) {
      const a = 1.15 * (u - 0.5);
      return [0.794 * sin(a), 1.43 * (v - 0.5), 0.794 * cos(a) - 0.731];
    }
    const r = 0.656 * v,
      a = TAU * u;
    return [r * sin(a), r * cos(a), 0.106 - 0.187 * v * v + 0.045 * bell(v / 0.31)];
  };
  if (detailed) {
    // The offline vertex bake excludes the separately textured shield face.
    const relief = facePaint.map ? chasing(rect) : () => 0;
    painting.grid(steel, rect ? 124 : 160, rect ? 192 : 160, (u, v) => {
      const a = 2 * u - 1,
        b = 2 * v - 1;
      if (rect) {
        const [x, y, z] = panel(u, v);
        return [x, y, z + relief(a, b)];
      }
      // Square-to-disc projection keeps the triangular facets even through
      // the sculpted face, without a polar fan converging at the mouth.
      const x = a * sqrt(1 - 0.5 * b * b),
        y = b * sqrt(1 - 0.5 * a * a);
      const radius = sqrt(x * x + y * y);
      return [x * 0.656, y * 0.656, panel(0, radius)[2] + relief(x, y)];
    });
  } else painting.grid(steel, rect ? 32 : 60, rect ? 8 : 16, panel);
  const face = painting.mount(target, rect ? "rectShieldFace" : "roundShieldFace");
  face.material = facePaint;
  const { uv, position } = face.geometry.attributes;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i),
      y = position.getY(i);
    const u = rect ? Math.asin(x / 0.794) / 1.15 : x / 1.312;
    uv.setXY(i, (rect ? 0.75 : 0.25) + 0.496 * u, 0.5 + (0.994 * y) / (rect ? 1.43 : 1.312));
  }
  b.grid(hide, rect ? 24 : 40, 6, (u, v) => {
    const [x, y, z] = panel(u, v);
    return [x, y, z - 0.033];
  });
  function rim(path, n) {
    b.cord(
      trim,
      0.024,
      n,
      (u) => {
        const [x, y, z] = path(u);
        return [x, y, z - 0.013];
      },
      detailed ? 10 : 5,
    );
    if (detailed)
      b.cord(brassLight, 0.004, n * 6, (u) => {
        const [x, y, z] = path(u);
        const wave = 0.007 * sin(TAU * u * n);
        return [x + wave * x, y + wave * y, z + 0.009];
      });
    for (let i = 0; i < n / 3; i++) b.ellipsoid(brassLight, ...path((3 * i) / n), 0.014, 0.014, 0.018, 7, 4);
  }
  if (rect) {
    for (const t of [0, 1]) {
      rim((u) => panel(t, u), 33);
      rim((u) => panel(u, t), 24);
    }
    b.ellipsoid(iron, 0, 0, 0.063, 0.162, 0.175, 0.062, 20, 10);
    b.cord(trim, 0.011, 28, (u) => [0.143 * sin(TAU * u), 0.158 * cos(TAU * u), 0.091]);
    b.ellipsoid(trim, 0, 0, 0.082, 0.119, 0.133, 0.082, 36, 18);
    if (detailed)
      for (let i = 0; i < 12; i++) {
        b.grid(brassLight, 6, 9, (u, v) => {
          const a = (TAU * (i + 0.72 * (u - 0.5) * sin(PI * v))) / 12;
          const r = 0.08 + 0.85 * v;
          return [
            0.119 * r * sin(a),
            0.133 * r * cos(a),
            0.082 + 0.082 * sqrt(1 - r * r) + 0.007 * sin(PI * u),
            0.75 + 0.25 * u,
          ];
        });
      }
  } else rim((u) => panel(u, 1), 66);
  // Arm straps bridge the cavity between the board and hand.
  for (const s of [-1, 1]) {
    b.cord(hide, 0.034, 12, (u) => [(u - 0.5) * 0.411, s * 0.177, -0.011 - 0.329 * sin(u * PI)], 8);
  }
  b.cord(leather, 0.044, 8, (u) => [0, (u - 0.5) * 0.391, -0.34], 10);
  b.mount(target, "shieldHardware");
}

function buildWaist(node, { trim, cloth, detailed }) {
  const belt = new Part();
  belt.body(
    hide,
    [
      [-0.425, 0.457, 0.343],
      [-0.198, 0.503, 0.397, -0.01],
      [0.033, 0.489, 0.376],
      [0.122, 0.456, 0.331],
      [0.177, 0.444, 0.32],
    ],
    48,
    14,
  );
  belt.grid(hide, 48, 4, (u, v) => {
    const a = u * TAU;
    return [sin(a) * (0.478 - 0.213 * v), 0.177 - 0.024 * v, cos(a) * (0.367 - 0.168 * v), 0.82 - 0.61 * v];
  });
  // A single tooled hide follows the taper of the pelvis. The rolled
  // edges flare over the sewn tabs to hide the tops when a hip turns.
  const patina = [0x6b482e, 0],
    gilding = [0xe0aa59, 0],
    scuff = [0x935330, 1];
  const strap = (a, v, d = 0) => {
    const bulge = d + 0.003 * sin(17 * a + 4 * v) + 0.002 * cos(27 * a - 5 * v);
    const r = 0.536 - 0.058 * v + bulge;
    return [r * sin(a), -0.117 + 0.291 * v + 0.005 * sin(6 * a), (r - 0.114) * cos(a)];
  };
  const ringSteps = detailed ? 112 : 54;
  belt.grid(
    [0x512a1e, 1],
    ringSteps,
    detailed ? 15 : 8,
    (u, v) => {
      const a = TAU * (u - 0.5);
      const shade = 0.94 - 0.34 * bell(a / 0.41) - 0.22 * bell((v - 0.5) / 0.23);
      return [...strap(a, v, v === 0 || v === 1 ? -0.008 : 0), shade + 0.084 * sin(19 * a + v)];
    },
    [1, 0.31],
  );
  for (const edge of [0, 1]) {
    const line = edge ? 0.84 : 0.16;
    belt.cord(scuff, 0.005, ringSteps, (t) => strap(t * TAU, edge, edge ? -0.003 : 0.013), 4);
    belt.cord(umber, 0.006, ringSteps, (t) => strap(t * TAU, line, 0.001), 4);
    if (detailed) belt.stitches(94, (t, d) => strap(t * TAU, line, 0.006 + d), 0.0032);
  }

  // An embossed leaf has two planes meeting along a raised midrib.
  const leaf = (at, width) =>
    belt.grid(
      gilding,
      detailed ? 6 : 4,
      2,
      (u, v) => {
        const edge = 2 * v - 1,
          crown = sin(PI * u);
        return at(u, edge * width * crown, 0.001 + crown * (0.002 + 0.005 * (1 - abs(edge))));
      },
      0.075,
    );
  const cy = 0.0285;
  const disk = (x, y, d = 0) => [0.885 * x, cy + 0.885 * y, 0.423 - 0.176 * y + d];
  for (const sign of [-1, 1]) {
    // Mirrored sprays stamped into the belt, following the curved leather.
    const vine = (t, w = 0, d = 0) =>
      strap(sign * (0.495 + 1.29 * t), 0.495 + 0.048 * sin(PI * t) + w, 0.006 + d);
    belt.cord(gilding, 0.0036, 22, (t) => vine(t), 4);
    for (let i = 0; i < 9; i++) {
      for (const side of [-1, 1]) {
        const t = 0.065 + i * 0.111 + side * 0.013;
        leaf((u, w, d) => vine(t - 0.108 * u, side * (0.204 * u + 0.026 * sin(PI * u)) + w, d), 0.051);
      }
    }
    // Two raised keeper bars tie the medallion to the leather.
    for (const x of [0.145, 0.192])
      belt.cord(
        trim,
        0.011,
        24,
        (u) => {
          const r = (q) => Math.sign(q) * abs(q) ** 0.32;
          return disk(sign * (x + 0.027 * r(cos(TAU * u))), 0.115 * r(sin(TAU * u)), -0.024);
        },
        6,
      );
  }
  // Darkened cast bronze, recessed boss and a beaded, burnished rim.
  belt.grid(patina, detailed ? 56 : 32, 8, (u, v) => {
    const r = 0.171 * v;
    return disk(r * sin(TAU * u), r * cos(TAU * u), 0.017 * (1 - v * v) - (v === 1 ? 0.026 : 0));
  });
  for (const r of [0.142, 0.164])
    belt.cord(
      trim,
      r === 0.164 ? 0.009 : 0.004,
      52,
      (t) => disk(r * sin(TAU * t), r * cos(TAU * t), 0.004),
      6,
    );
  if (detailed)
    for (let i = 0; i < 52; i++) {
      const a = (i * TAU) / 52;
      belt.ellipsoid(trim, ...disk(0.153 * sin(a), 0.153 * cos(a), 0.006), 0.006, 0.006, 0.006, 5, 3);
    }
  for (const sign of [-1, 1]) {
    const wreath = (t, w = 0, d = 0) => {
      const a = -0.22 + t * 2.83;
      return disk(sign * (0.089 + w) * sin(a), -(0.089 + w) * cos(a) - 0.006, 0.017 + d);
    };
    belt.cord(gilding, 0.004, 16, (t) => wreath(t), 4);
    for (let i = 0; i < 5; i++)
      for (const side of [-1, 1])
        leaf((u, w, d) => wreath(0.102 + i * 0.169 + 0.195 * u, side * 0.029 * u + w, d), 0.011);
  }
  // Folded linen sits behind the individual suspended leather tabs.
  belt.mount(node("pelvisRig"), "balteus");
  // The longer linen is turned under the shorter gathered layer. Only
  // model the exposed part of the lining and let both hems share a draw.
  const folds = new Part();
  const warp = detailed ? 288 : 128;
  const random = sequence(4593);
  for (const outer of [true, false]) {
    const first = folds.pos.length;
    const weft = outer ? (detailed ? 18 : 10) : detailed ? 10 : 6;
    folds.grid(
      cloth,
      warp,
      weft,
      (u, v) => {
        const a = TAU * (u - 0.5);
        const depth = outer ? 0.439 * v : 0.332 + 0.225 * v;
        // Tight, asymmetric valleys break up the alternating broad pleats.
        const angle =
          a * 28 +
          0.52 * sin(9 * a) +
          0.34 * cos(3 * a) +
          0.27 * sin(3.7 * depth + 6 * a) +
          (outer ? 0 : 0.64);
        const ripple =
          sin(angle) -
          0.28 * cos(2 * angle + 0.67) +
          0.36 * cos(a * 43 + 0.4) +
          0.12 * sin(a * 64 - 6 * depth);
        const roll = bell((v - 0.953) / 0.047);
        const r =
          0.503 +
          0.055 * depth +
          (0.011 + 0.015 * depth) * ripple +
          0.007 * roll -
          (outer ? 0 : 0.028 * (1 - v * v));
        const fall =
          depth *
          (1 + 0.027 * cos(13 * a) + 0.03 * sin(24 * a) + 0.109 * bell(a / 0.49) + 0.012 * sin(46 * a));
        const shade =
          (0.49 + 0.47 * v + 0.23 * ripple) *
          (outer ? 1 : 0.49 + 0.48 * THREE.MathUtils.smoothstep(v, 0.43, 0.86));
        return [sin(a) * r, -0.089 - fall, cos(a) * (r - 0.105), max(0.17, shade - 0.12 * roll)];
      },
      [1, outer ? 0.46 : 0.25],
    );
    // Attach the rolled edge and loose fibers to the actual triangulated hem.
    const hem = (u) => {
      const at = min(warp - 1, Math.floor(warp * u)),
        t = warp * u - at;
      const k = first + 3 * (weft * (warp + 1) + at);
      return [0, 1, 2].map((j) => mix(folds.pos[k + j], folds.pos[k + j + 3], t));
    };
    folds.cord(cloth, outer ? 0.007 : 0.005, warp, hem, 4);
    if (!detailed) continue;
    for (let i = 0; i < 194; i++) {
      const u0 = (i + random()) / 194,
        a = TAU * (u0 - 0.5);
      const [x, y, z] = hem(u0);
      const length = 0.005 + 0.024 * random() ** 3;
      const tilt = 0.016 * (random() - 0.5),
        width = 0.001 + 0.002 * random();
      folds.grid(
        cloth,
        1,
        2,
        (u, v) => {
          const w = (u - 0.5) * width * (1 - 0.9 * v) + tilt * v * v;
          return [x + w * cos(a), y - v * length, z - w * sin(a), 1.03 - 0.43 * v];
        },
        0.025,
      );
    }
  }
  const lining = folds.mount(node("pelvisRig"), "tunic");
  const garment = lining.geometry;
  // Two thigh influences and a shared lift shape. Only their five weights
  // change during play, even with the cloth flaring on a deep lunge.
  const shifts = Array.from({ length: 5 }, () => new Float32Array(folds.pos.length));
  for (let i = 0; i < folds.pos.length; i += 3) {
    const w = clamp(0.5 + 1.67 * folds.pos[i]),
      t = clamp((-folds.pos[i + 1] - 0.141) * 1.87);
    shifts[0][i] = 0.407 * t * (1 - w);
    shifts[1][i] = 0.407 * t * w;
    shifts[2][i + 2] = 0.44 * t * (1 - w);
    shifts[3][i + 2] = 0.44 * t * w;
    shifts[4][i + 1] = 0.085 * t * t;
  }
  garment.morphTargetsRelative = true;
  garment.morphAttributes.position = shifts.map((shape) => new THREE.BufferAttribute(shape, 3));
  lining.updateMorphTargets();
  const tabs = [];
  for (let i = 0; i < 2; i++) {
    const flap = new Part();
    const height = i ? 0.449 : 0.53;
    const hideTab = [i ? 0x623724 : 0x553026, 1];
    // The clipped corners, burnished edges, rivet and tooling are all on
    // the same bending surface, including the ends of the stitches.
    const tab = (u, v, d = 0) => {
      const span = 0.184 + 0.005 * sin(18 * v + i) - 0.096 * THREE.MathUtils.smoothstep(v, 0.87, 1);
      const edge = abs(2 * u - 1);
      return [
        (u - 0.5) * span + 0.005 * sin(v * 7 + i),
        -v * height + 0.012 * edge ** 3 * v ** 7,
        0.065 * v +
          0.024 * sin(PI * v) +
          0.009 * sin(PI * u) +
          0.006 * v * sin(7 * v + 3 * u) +
          0.002 * cos(25 * v + u * 4) -
          0.008 * edge ** 6 +
          d,
      ];
    };
    flap.grid(hideTab, detailed ? 14 : 8, detailed ? 24 : 12, (u, v) => {
      const stud = bell((u - 0.5) / 0.2) * bell((v - 0.816) / 0.068);
      const edge = abs(u - 0.5);
      const light =
        0.56 +
        0.49 * clamp(v * 4) -
        0.5 * stud +
        0.38 * bell((edge - 0.454) / 0.023) +
        0.34 * bell((v - 0.956) / 0.035);
      return [...tab(u, v), light];
    });
    for (const u of [0.051, 0.949]) {
      const border = (v, d = 0) => tab(u, v, 0.005 + d);
      flap.cord(sinew, 0.0023, 18, (v) => border(v), 4);
      if (detailed)
        flap.stitches(i ? 17 : 20, (v, d) => tab(mix(u, 0.5, 0.13), v * 0.972, d + 0.003), 0.0022);
    }
    if (detailed) {
      flap.grid(leather, 10, 2, (u, v) => tab(u, 1, -0.015 * v));
      for (const u of [0, 1]) flap.grid(hide, 2, 18, (t, v) => tab(u, v, -0.015 * t));
      flap.cord(sinew, 0.0027, 10, (u) => tab(mix(0.05, 0.95, u), 0.987, 0.004), 4);
    }
    flap.ellipsoid(trim, ...tab(0.5, 0.816, 0.007), 0.028, 0.028, 0.014, detailed ? 14 : 8, detailed ? 7 : 4);
    // A chased laurel sprig, alternately high on each side of its stem.
    const stem = (v) => 0.5 + 0.024 * sin(5 * v);
    flap.cord(brass, 0.0022, 10, (v) => tab(stem(0.918 * v), 0.746 - 0.35 * v, 0.004), 4);
    for (let k = 0; k < 7; k++) {
      const side = k % 2 ? 1 : -1;
      const start = 0.267 * (k >> 1) + 0.073 * (k % 2);
      const length = k === 6 ? 0.137 : 0.124 - 0.004 * (k >> 1);
      const spread = k === 6 ? 0.028 : 0.313 - 0.022 * (k >> 1);
      flap.grid(k % 2 ? brass : [0xdcae6c, 0], detailed ? 4 : 2, detailed ? 6 : 4, (u, v) => {
        const arch = sin(v * PI);
        const x = stem(start) + side * (spread * v + 0.042 * arch) + 0.133 * (u - 0.5) * arch;
        const y = 0.742 - 0.381 * start - length * v + (k === 6 ? 0 : side * 0.034 * (u - 0.5) * arch);
        return [...tab(x, y, 0.004 + 0.006 * (1 - abs(2 * u - 1)) * arch), 0.57 + 0.22 * u + 0.19 * arch];
      });
    }
    const batch = flap.mount(node("pelvisRig"), "pteruges_" + i, false, 8);
    batch.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    batch.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, -0.4, 0), 1.52);
    tabs.push(batch);
  }
  linings.set(node("pelvisRig"), {
    tabs,
    lining,
    swing: new Float32Array(16),
    velocity: new Float32Array(16),
    priorSpeed: 0,
    priorTwist: 0,
    previousMotion: null,
  });
}

function buildLegs(node, { skin, trim, plate, detailed }) {
  for (const s of [-1, 1]) {
    const key = s < 0 ? "left" : "right";
    const thigh = new Part();
    const knee = node(key + "Knee"),
      ankle = node(key + "Foot");
    const femur = -knee.position.y,
      tibia = -ankle.position.y;
    // Horizontal sections from heel through hip, measured from the knee
    // in the two bone frames. The inner calf peaks below the outer head.
    const h = (t) => -femur + t * (t < 0 ? tibia : femur);
    thigh.body(
      skin,
      [
        [h(-1.143), 0.078, 0.094, -0.009],
        [h(-1.064), 0.093, 0.109, -0.003],
        [h(-0.997), 0.103, 0.112, -0.003],
        [h(-0.923), 0.087, 0.097, -0.002],
        [h(-0.826), 0.091, 0.104, -0.007],
        [h(-0.7), 0.107, 0.124, -0.022],
        [h(-0.548), 0.146, 0.16, -0.043],
        [h(-0.415), 0.171, 0.179, -0.049],
        [h(-0.326), 0.177, 0.18, -0.039],
        [h(-0.237), 0.169, 0.17, -0.022],
        [h(-0.14), 0.145, 0.149, -0.005],
        [h(-0.079), 0.141, 0.147, 0.003],
        [h(-0.016), 0.151, 0.157, 0.008],
        [h(0.042), 0.153, 0.157, 0.006],
        [h(0.098), 0.15, 0.161, 0.004],
        [h(0.173), 0.177, 0.194, 0.003],
        [h(0.29), 0.212, 0.226, 0.003],
        [h(0.438), 0.238, 0.253, 0.001],
        [h(0.622), 0.251, 0.263, -0.008],
        [h(0.812), 0.251, 0.262, -0.032],
        [h(0.94), 0.241, 0.246, -0.041, -0.012 * s],
        [h(1.044), 0.225, 0.226, -0.047, -0.022 * s],
        [h(1.118), 0.193, 0.171, -0.033, -0.036 * s],
        [h(1.18), 0.077, 0.085, -0.012, -0.044 * s],
      ],
      detailed ? 72 : 40,
      detailed ? 98 : 70,
      (x, y, z, a) => {
        const dx = sin(a),
          front = cos(a),
          u = s * dx;
        const v = (y + femur) / (y > -femur ? femur : tibia);
        const inner = bell((v - 0.211) / 0.118) * bell((u + 0.69) / 0.35);
        const outer = bell((v - 0.45) / 0.214) * bell((u - 0.78) / 0.33);
        const quad = bell((v - 0.418) / 0.25) * bell((u + 0.058) / 0.46);
        const tendon = bell((v - 0.278) / 0.184) * bell((u - 0.39) / 0.105);
        const cap = bell(((v - 0.012) / 0.079) ** 2) * bell((u / 0.56) ** 2);
        const crease = bell((v + 0.024) / 0.045);
        const calf = bell((v + 0.36 - 0.05 * u) / 0.144) * bell((abs(u) - 0.67) / 0.35);
        const sidePlane = bell((v - 0.016) / 0.048) * bell((abs(u) - 0.82) / 0.174);
        const hollow = bell((v + 0.04) / 0.049) * bell((abs(u) - 0.53) / 0.15);
        const flare =
          mix(0.013 * calf, 0.026 * inner + 0.021 * outer, THREE.MathUtils.smoothstep(front, -0.25, 0.25)) +
          0.006 * sidePlane;
        const ridge = 0.009 * bell((v + 0.5) / 0.33) * bell((u + 0.17) / 0.24);
        const relief =
          front > 0
            ? 0.018 * quad - 0.011 * tendon + 0.023 * cap + ridge - 0.009 * hollow
            : 0.012 * calf - 0.013 * crease;
        const shade =
          0.54 +
          0.42 * bell((v - 0.246) / 0.442) -
          0.09 * tendon -
          0.13 * crease * (1 - front) * 0.5 -
          0.036 * cap -
          0.085 * hollow;
        // The outer sweep peaks higher than the inner teardrop. The
        // adductors fill the upper inside edge and recede above the knee.
        const adductor = bell((v - 0.61) / 0.225) * bell((u + 0.9) / 0.27);
        const sweep = bell((v - 0.48) / 0.227) * bell((u - 0.93) / 0.246);
        const back = bell((v - 0.51) / 0.258) * bell((u - 0.33) / 0.55);
        // Crescent separating the rectus femoris from the outer quad.
        const groove = bell((u - 0.51 - 0.3 * (v - 0.34)) / 0.115) * bell((v - 0.38) / 0.211);
        const muscle = front > 0 ? relief - 0.009 * groove : relief + 0.014 * back;
        return [
          x + dx * (flare + 0.013 * adductor + 0.011 * sweep),
          y,
          z + front * (flare + muscle),
          shade + 0.057 * outer - 0.072 * adductor - 0.085 * groove * max(0, front),
        ];
      },
    );
    const legMesh = thigh.mount(node(key + "Leg"), key + "Thigh", true);
    const ankleWeight = (y) => THREE.MathUtils.smoothstep(-y, femur + tibia - 0.116, femur + tibia + 0.097);
    bindSkin(
      legMesh,
      [legMesh.parent, knee, ankle],
      [
        new THREE.Matrix4(),
        new THREE.Matrix4().makeTranslation(0, femur, 0),
        new THREE.Matrix4().makeTranslation(0, femur + tibia, 0),
      ],
      (y) => THREE.MathUtils.smoothstep(-y, femur - 0.19, femur + 0.17) - ankleWeight(y),
      ankleWeight,
    );
    const shin = new Part();
    for (const [y, r, z] of [
      [-0.322, 0.18, -0.027],
      [-0.514, 0.184, -0.049],
      [-0.814, 0.123, -0.026],
      [-1.112, 0.101, -0.003],
    ]) {
      shin.band(hide, y, r, r + 0.017, 0.075, 0, z, 0.014 * s, 1.32);
      shin.band(leather, y + 0.021, r + 0.003, r + 0.02, 0.016, 0, z, 0.014 * s, 1.32);
      if (detailed)
        shin.stitches(14, (t, d) => {
          const a = mix(1.49, TAU - 1.49, t);
          return [(r + d) * sin(a), y - 0.014 + 0.014 * s * sin(a), z + (r + 0.017 + d) * cos(a)];
        });
    }
    const guard = (u, v, d = 0) => {
      const a = (u - 0.5) * 3.52,
        r = 0.154 + 0.046 * bell((v - 0.245) / 0.229) - 0.054 * v;
      return [
        (r + d) * sin(a),
        -0.216 - v * 0.948 - 0.065 * abs(sin(a)) * (1 - v),
        -0.011 + (r + 0.018 + d + 0.023 * bell(a / 0.23)) * cos(a),
      ];
    };
    shin.grid(hide, 28, 4, (u, v) => {
      const [x, y, z] = guard(u, 0, -v * 0.034);
      return [x, y - 0.014 * v, z, 0.7 - 0.48 * v];
    });
    shin.grid(plate, detailed ? 44 : 28, detailed ? 30 : 18, (u, v) => [
      ...guard(u, v),
      0.75 + 0.25 * sin(PI * v),
    ]);
    if (detailed) {
      shin.cord(trim, 0.005, 18, (v) => guard(0.5, v, 0.003));
      shin.cord(trim, 0.004, 80, (u) => guard(u, 0.052 + 0.019 * sin(18 * PI * u), 0.004));
    }
    for (const t of [0, 1]) {
      shin.cord(trim, 0.009, 16, (v) => guard(t, v));
      shin.cord(trim, 0.01, 22, (u) => guard(u, t));
      for (let i = 0; i < 4; i++)
        shin.ellipsoid(
          trim,
          ...guard(0.048 + 0.904 * t, 0.114 + i * 0.239, 0.006),
          0.016,
          0.016,
          0.016,
          7,
          4,
        );
    }
    for (const d of [-1, 1])
      for (let i = 0; i < 5; i++) {
        shin.grid(trim, detailed ? 8 : 4, detailed ? 10 : 7, (u, v) => {
          const w = (u - 0.5) * sin(PI * v);
          return guard(
            0.5 + d * (0.035 + 0.227 * v + 0.048 * w),
            0.298 + i * 0.111 - 0.175 * v + 0.042 * w,
            0.006 + 0.009 * sin(PI * u),
          );
        });
      }
    shin.mount(node(key + "Knee"), key + "Greave");
    const shoe = new Part(),
      foot = new Part();
    const contour = (t) => 0.112 + 0.046 * bell((t - 0.78) / 0.228) - 0.012 * bell((t - 0.34) / 0.137);
    const solePoint = (a, v) => {
      const t = 0.5 + 0.5 * cos(a),
        w = contour(t) * Math.sign(sin(a)) * abs(sin(a)) ** 0.448;
      return [-0.355 + 0.73 * t, -0.131 + 0.063 * v, w, 0.56 + 0.44 * v];
    };
    shoe.grid(hide, 48, 4, (u, v) => solePoint(u * TAU, v));
    for (const v of [0, 1]) shoe.grid(hide, 24, 1, (u, k) => solePoint((k === 0 ? 1 : -1) * PI * u, v));
    shoe.cord(leather, 0.008, 44, (u) => solePoint(u * TAU, 0.73));

    // Continuous heel, arch and forefoot support the five relaxed digits.
    const instep = (x) => {
      const arch = bell((x + 0.179) / 0.157);
      const ball = THREE.MathUtils.smoothstep(x, 0.15, 0.269);
      return [0.058 + 0.053 * arch - 0.025 * ball, contour((x + 0.355) / 0.73) * (0.918 - 0.168 * ball)];
    };
    foot.grid(skin, 24, 28, (u, v) => {
      const x = -0.332 + v * 0.59,
        a = u * TAU;
      const [h, radius] = instep(x);
      const w = radius * clamp(0.15 + sqrt(v) * 2.88);
      return [x, -0.071 + h * (1 + cos(a)), w * sin(a), 0.56 + 0.36 * clamp(cos(a))];
    });
    foot.ellipsoid(skin, -0.219, 0.007, 0, 0.112, 0.091, 0.108, 17, 9);
    for (let i = 0; i < 5; i++) {
      const x = 0.276 - 0.006 * i,
        z = s * (0.102 - 0.049 * i);
      foot.ellipsoid(skin, x, -0.022, z, 0.082 - 0.007 * i, 0.042 - 0.003 * i, 0.033 - 0.002 * i);
      foot.ellipsoid([0xb98a70, 2], x + 0.051 - 0.006 * i, 0.012 - 0.003 * i, z, 0.018, 0.006, 0.018, 7, 4);
    }
    const band = (u, v, offset, slope) => {
      const x = offset + (u - 0.5) * 0.053 + slope * (v - 0.5);
      const [h, radius] = instep(x);
      const a = clamp((v - 0.2) / 0.6) * PI,
        rise = clamp(min(v, 1 - v) * 5);
      const layer = slope < 0 ? 0.013 : 0.006;
      const width = max(radius, 0.116 * bell((x + 0.205) / 0.129)) + layer;
      const top = -0.071 + h + (h + 0.003) * sin(a) + layer;
      return [x, mix(-0.081, top, rise), mix(contour((x + 0.355) / 0.73) - 0.005, width, rise) * cos(a)];
    };
    for (const [x, m] of [
      [-0.233, 0.088],
      [-0.127, -0.146],
      [-0.045, 0.221],
      [0.065, -0.155],
      [0.183, 0.056],
    ]) {
      foot.grid(hide, 3, 15, (u, v) => band(u, v, x, m));
      foot.cord(leather, 0.005, 12, (v) => band(0.1, v, x, m), 4);
      if (detailed)
        foot.stitches(
          10,
          (v, d) => {
            const [px, py, pz] = band(0.7, v, x, m);
            return [px, py + d * sin(v * PI), pz + d * cos(v * PI)];
          },
          0.0025,
        );
    }
    foot.grid(leather, 20, 6, (u, v) => {
      const a = (u - 0.5) * PI;
      return [
        -0.205 - (0.139 - 0.011 * v) * cos(a),
        -0.076 + 0.189 * v,
        (0.107 + 0.021 * v) * sin(a),
        0.59 + 0.35 * v,
      ];
    });
    foot.band(hide, 0.115, 0.134, 0.129, 0.109, -0.205);
    foot.band(leather, 0.146, 0.134, 0.133, 0.028, -0.205, 0, s * 0.033);
    foot.ellipsoid(trim, -0.182, 0.098, 0.135 * s, 0.021, 0.021, 0.011);
    shoe.mount(node(key + "LegSandalRig"), key + "LegSandalSole");
    foot.mount(node(key + "LegSandalRig"), key + "Caliga");
  }
}

export const fighterDye = (side) => side > 0 ? 0xf5f5f2 : 0xe66b2f;

export function dressGladiator(root, { side, shieldType, detailed = true }) {
  const isOpenAI = side > 0;
  const style = {
    isOpenAI,
    shieldType,
    detailed,
    skin: [isOpenAI ? 0xb77f5e : 0x9f704f, 2],
    plate: isOpenAI ? [0x9d7650, 0] : [0xa56037, 0],
    trim: isOpenAI ? brass : [0xd5b47a, 0],
    cloth: [fighterDye(side), 3],
  };
  const node = (name) => root.getObjectByName(name);
  buildTorso(node, style);
  const hair = buildHelmet(node, style);
  buildArms(node, style);
  buildSword(node, style);
  buildShield(node, style);
  buildWaist(node, style);
  buildLegs(node, style);
  prepareCondition(root, surface, facePaint, style);
  applyContact(root, side);
  return hair;
}

const linings = new WeakMap();
// Rotate the hanging tabs away from a rising thigh. The pleated underlayer
// follows the same leg vectors with a gradual blend at the center seam.
const left = new THREE.Vector3(),
  right = new THREE.Vector3();
const local = new THREE.Quaternion();
const tabPose = new THREE.Object3D();
export function updateSkirt(fighter, elapsed, wind, player, dt = 1 / 60) {
  const { leftLeg, rightLeg, pelvisRig } = fighter;
  local.copy(pelvisRig.quaternion).invert();
  left.set(0, -1, 0).applyQuaternion(leftLeg.quaternion).applyQuaternion(local);
  right.set(0, -1, 0).applyQuaternion(rightLeg.quaternion).applyQuaternion(local);
  const skirt = linings.get(pelvisRig);
  const { lining, tabs, swing, velocity } = skirt;
  const speed = (player.velocityX * cos(player.yaw) - player.velocityZ * sin(player.yaw)) * player.facing;
  const twist = fighter.spineRig.rotation.y;
  const reset = skirt.previousMotion !== fighter.motion;
  const impulse = reset ? 0 : max(-2, min(2, speed - skirt.priorSpeed));
  const turn = reset ? 0 : max(-0.18, min(0.18, twist - skirt.priorTwist));
  skirt.previousMotion = fighter.motion;
  skirt.priorSpeed = speed;
  skirt.priorTwist = twist;
  const step = min(0.05, dt);
  const decay = exp(-step * 10);
  const travel = min(1, Math.hypot(player.velocityX, player.velocityZ) * 0.27);
  const pressure = wind.gust * (0.026 + 0.018 * (wind.profile?.skirtLift ?? 0.5));
  const weights = lining.morphTargetInfluences;
  weights[0] = left.x;
  weights[1] = right.x;
  weights[2] = left.z + pressure * wind.z;
  weights[3] = right.z + pressure * wind.z;
  weights[4] = 2 + left.y + right.y + pressure + travel * 0.15;
  for (let i = 0; i < 16; i++) {
    const a = (TAU * i) / 16,
      x = sin(a),
      z = cos(a);
    const w = clamp(0.5 + 0.93 * x);
    const dx = mix(left.x, right.x, w),
      dz = mix(left.z, right.z, w);
    const lift = pressure * (x * wind.x + z * wind.z) + (0.018 + 0.037 * travel) * sin(elapsed * 3.4 + a * 3);
    // Leg contact is unilateral. An approaching thigh pushes a tab
    // immediately, then it swings back under inertia as the leg retreats.
    const contact = 0.64 * max(-0.03, x * dx + z * dz) + 0.018 * x * x;
    const rest = contact + lift;
    const stiffness = i % 2 ? 219 : 168;
    if (reset) {
      swing[i] = rest;
      velocity[i] = 0;
    }
    velocity[i] += (rest - swing[i]) * stiffness * step - 0.38 * impulse * z - 2.25 * turn * x;
    velocity[i] *= decay;
    swing[i] = max(contact - 0.012, min(contact + 0.208, swing[i] + velocity[i] * step));
    tabPose.position.set(0.518 * x, -0.093, 0.401 * z);
    tabPose.rotation.set(-swing[i], a, 0.625 * (z * dx - x * dz) - 0.067 * velocity[i] * x, "YXZ");
    tabPose.updateMatrix();
    tabs[i % 2].setMatrixAt(i >> 1, tabPose.matrix);
  }
  tabs[0].instanceMatrix.needsUpdate = tabs[1].instanceMatrix.needsUpdate = true;
}
