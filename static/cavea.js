// Each row has a horizontal tread and a vertical riser. Radius, height and
// vertical atlas coordinates of the front edge of each bank of seating.
export const banks = [
  [24.88, 4.32, 0.202, 27.55, 6.86, 0.309, 4],
  [27.7, 7.43, 0.329, 30.24, 9.02, 0.404, 3],
  [30.37, 9.59, 0.433, 34.07, 12.64, 0.55, 5],
  [34.08, 12.91, 0.566, 36.33, 14.79, 0.65, 3],
  [36.36, 15.03, 0.661, 38.92, 17.02, 0.716, 4],
];

const { PI, sin, cos, abs } = Math;
const TAU = PI * 2;
const bays = 52;
const width = TAU / bays;
const polar = (a, r, y) => [r * sin(a), y, -r * cos(a)];
const uvX = (a) => 0.5 + Math.asin(sin(a)) / PI;
export const boxOpening = (a, y) => y < 11.3 && abs(Math.asin(sin(a))) < 0.26;
// The tiers shader reads the profile from the high bits of the tone attribute.
const tread = 1,
  riser = 2,
  fillet = 3,
  iron = 4,
  recess = 5,
  oak = 6,
  bronze = 7,
  frieze = 8;
const length = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

// Shared mesh description for the live arena and the Cycles light probe.
export function masonry(fine = true, localCuts = false) {
  const position = [],
    tex = [],
    cut = [],
    tone = [],
    index = [];
  function quad(a, b, c, d, light, uv, profile = 0) {
    const j = position.length / 3;
    position.push(...a, ...b, ...c, ...d);
    if (localCuts) {
      // Metrical coordinates and edge distances on each cut face. For
      // the offline probe, keep the original panoramic plate coordinates.
      const w = length(a, b),
        h = length(a, d);
      cut.push(0, 0, w, h, w, 0, w, h, w, h, w, h, 0, h, w, h);
      light += 4 * profile;
    } else tex.push(...uv);
    tone.push(light, light, light, light);
    index.push(j, j + 1, j + 2, j + 2, j + 3, j);
  }
  const stone = [0.311, 0.112, 0.371, 0.112, 0.371, 0.165, 0.311, 0.165];
  // Ring sections can cantilever over the front edge of the spectators.
  function band(a, b, r, y, R, Y, v, V, light, profile) {
    quad(
      polar(a, r, y),
      polar(b, r, y),
      polar(b, R, Y),
      polar(a, R, Y),
      light,
      localCuts ? null : [uvX(a), v, uvX(b), v, uvX(b), V, uvX(a), V],
      profile,
    );
  }
  function pier(a, r, y, w, h, d, l, profile = 0, soffit = false) {
    const left = a - w / (2 * r),
      right = a + w / (2 * r);
    const x = polar(left, r, y),
      X = polar(right, r, y);
    const top = polar(left, r, y + h),
      T = polar(right, r, y + h);
    const rear = polar(left, r + d, y + h),
      R = polar(right, r + d, y + h);
    const side = profile === frieze ? 0 : profile;
    quad(x, X, T, top, l, stone, profile);
    if (!fine && profile === iron) return;
    quad(x, top, rear, polar(left, r + d, y), l * 0.78, stone, side);
    quad(X, polar(right, r + d, y), R, T, l * 0.68, stone, side);
    quad(top, T, R, rear, l * 1.09, stone, side);
    if (soffit) quad(x, X, polar(right, r + d, y), polar(left, r + d, y), l * 0.51, stone, side);
  }
  // The overhanging nose casts a thin line of shade on the upright slab.
  function step(a, b, r, y, Y, v, V) {
    if (!fine) {
      band(a, b, r, y, r, Y - 0.06, v, V, 0.89, riser);
      band(a, b, r, Y - 0.06, r - 0.027, Y, V - 0.005, V, 1.03, fillet);
      return;
    }
    band(a, b, r, y, r, Y - 0.078, v, V, 0.89, riser);
    band(a, b, r, Y - 0.078, r - 0.044, Y - 0.056, V - 0.005, V, 0.52, fillet);
    band(a, b, r - 0.044, Y - 0.056, r - 0.044, Y - 0.016, V - 0.005, V, 1.02, fillet);
    band(a, b, r - 0.044, Y - 0.016, r - 0.027, Y, V - 0.005, V, 1.15, fillet);
  }
  function portal(a, r, y) {
    // Two studded leaves set back between deep limestone reveals. A
    // dark backing keeps the steps behind the grille out of sight.
    const at = (x) => a + x / r;
    band(at(-0.74), at(0.74), r + 0.146, y, r + 0.146, y + 1.56, 0.12, 0.16, 0.62, recess);
    pier(a, r - 0.167, y, 1.87, 0.07, 0.36, 0.88);
    for (const sign of [-1, 1]) {
      const jamb = at(sign * 0.8);
      const rows = fine ? 4 : 2;
      for (let i = 0; i < rows; i++)
        pier(jamb, r - 0.135, y + 0.09 + (i * 1.24) / rows, 0.24, 1.24 / rows, 0.455, 0.98 - 0.047 * i);
      pier(jamb, r - 0.178, y, 0.306, 0.15, 0.43, 0.96);
      pier(jamb, r - 0.166, y + 1.3, 0.293, 0.084, 0.45, 0.94);
      pier(jamb, r - 0.206, y + 1.384, 0.342, 0.071, 0.48, 1.07);
      pier(at(sign * 0.671), r - 0.054, y + 0.075, 0.054, 1.37, 0.217, 0.5, fillet);
      for (let i = 0; i < 5; i++) {
        const angle = at(sign * (0.066 + 0.13 * i));
        band(angle - 0.063 / r, angle + 0.063 / r, r + 0.078, y + 0.076, r + 0.078, y + 0.82, 0.13, 0.16, 1, oak);
        pier(angle, r + 0.055, y + 0.784, 0.026, 0.698, 0.043, 0.96, iron);
      }
      for (const x of [0.024, 0.635]) pier(at(sign * x), r + 0.022, y + 0.07, 0.045, 1.37, 0.08, 0.88, iron);
      for (const h of [0.127, 0.682, 0.795, 1.344]) {
        pier(at(sign * 0.327), r + 0.013, y + h, 0.643, 0.048, 0.082, 0.99, iron);
        if (fine)
          for (const x of [0.063, 0.325, 0.59])
            band(
              at(sign * x - 0.012),
              at(sign * x + 0.012),
              r + 0.011,
              y + h + 0.012,
              r + 0.011,
              y + h + 0.036,
              0.13,
              0.16,
              1.25,
              bronze,
            );
      }
      // Shaped bronze handles with a raised pivot.
      const cx = sign * 0.122;
      pier(at(cx), r + 0.037, y + 0.411, 0.094, 0.134, 0.046, 0.73, iron);
      pier(at(cx), r - 0.016, y + 0.449, 0.049, 0.044, 0.065, 0.94, bronze);
      const ring = (t, rad, z = 0) => polar(at(cx + rad * cos(t)), r - 0.012 + z, y + 0.397 + rad * sin(t));
      const sides = fine ? 14 : 8;
      for (let i = 0; i < sides; i++) {
        const p = (TAU * i) / sides,
          q = (TAU * (i + 1)) / sides;
        const shine = 0.82 + 0.54 * sin(p) - 0.32 * cos(p);
        quad(ring(p, 0.061), ring(q, 0.061), ring(q, 0.081), ring(p, 0.081), shine, stone, bronze);
        if (fine)
          quad(
            ring(p, 0.081),
            ring(q, 0.081),
            ring(q, 0.081, 0.014),
            ring(p, 0.081, 0.014),
            0.65 * shine,
            stone,
            bronze,
          );
      }
    }
    pier(a, r - 0.186, y + 1.455, 1.968, 0.137, 0.58, 0.97, frieze, true);
    pier(a, r - 0.223, y + 1.592, 2.041, 0.056, 0.59, 0.86, fillet, true);
    pier(a, r - 0.259, y + 1.648, 2.094, 0.043, 0.61, 1.08, fillet, true);
    pier(a, r - 0.245, y + 1.409, 0.173, 0.21, 0.083, 1.09, 0, true);
  }
  for (let j = 0; j < bays; j++) {
    const center = (j + 0.5) * width;
    const start = j * width;
    const stop = start + width;
    // Aisles break up the semicircular banks every fourth bay.
    for (const [bank, [r, y, v, R, Y, V, rows]] of banks.entries()) {
      for (let i = 0; i < rows; i++) {
        const dr = (R - r) / rows,
          dy = (Y - y) / rows,
          dv = (V - v) / rows;
        const ri = r + dr * i,
          yi = y + dy * i,
          vi = v + dv * i;
        if (boxOpening(center, yi)) continue;
        for (let k = 0; k < 3; k++) {
          const a = start + (k * width) / 3,
            b = a + width / 3;
          band(a, b, ri - 0.027, yi, ri + dr, yi, vi, vi + dv * 0.19, 1.05, tread);
          step(a, b, ri + dr, yi, yi + dy, vi + dv * 0.19, vi + dv);
        }
        if (j % 4 === 2) {
          const hw = 0.39 / ri,
            mid = ri + dr * 0.5,
            top = yi + dy * 0.5;
          step(center - hw, center + hw, mid, yi - 0.008, top, 0.13, 0.15);
          band(center - hw, center + hw, mid - 0.027, top, ri + dr + 0.012, top, 0.13, 0.16, 1.08, tread);
          for (const a of [center - hw, center + hw]) {
            quad(
              polar(a, mid, yi - 0.008),
              polar(a, ri + dr + 0.012, yi - 0.008),
              polar(a, ri + dr + 0.012, top),
              polar(a, mid, top),
              0.76,
              stone,
            );
            if (fine)
              quad(
                polar(a, mid - 0.044, top - 0.056),
                polar(a, mid, top - 0.078),
                polar(a, mid, top),
                polar(a, mid - 0.027, top),
                0.72,
                stone,
                fillet,
              );
          }
        }
      }
      // The string courses sit against solid parapets between banks.
      if (!boxOpening(center, Y)) {
        const [rr, yy, vv] = banks[bank + 1] || [39.04, 17.58, 0.74];
        band(start, stop, R - 0.027, Y, R + 0.018, Y, v, V, 0.94, fillet);
        band(start, stop, R + 0.018, Y, R + 0.018, yy, V, vv, 0.73, riser);
        band(start, stop, R + 0.018, yy, rr - 0.027, yy, V, vv, 0.99, tread);
      }
    }
    for (const [r, y, v, h] of [
      [24.61, 4.15, 0.198, 0.18],
      [27.39, 7.1, 0.323, 0.14],
      [30.06, 9.29, 0.421, 0.14],
      [38.63, 17.42, 0.733, 0.2],
      [38.49, 21.32, 0.875, 0.26],
    ]) {
      if (boxOpening(center, y)) continue;
      band(start, stop, r + 0.23, y - h, r, y, v - 0.01, v, 0.6);
      band(start, stop, r, y, r, y + h, v, v + 0.009, 1.06);
      band(start, stop, r, y + h, r + 0.47, y + h + 0.04, v + 0.009, v + 0.014, 1.31);
    }
    if (!boxOpening(center, 4)) {
      pier(start, 24.54, 0.05, 0.28, 4.09, 0.54, 0.92);
      pier(start, 24.45, 3.85, 0.48, 0.23, 0.58, 1.2);
    }
    // Travertine arcade with separate archivolts and deep soffits.
    const r = 38.95,
      spring = 18.8;
    pier(start, r - 0.15, 17.53, 1.03, 2.35, 1.61, 0.88);
    pier(start, r - 0.31, 17.54, 1.26, 0.21, 1.67, 1);
    pier(start, r - 0.27, spring - 0.13, 1.23, 0.18, 1.61, 1.15);
    const span = width * r * 0.5;
    const point = (t, rad, depth) => polar(center + (rad * cos(t)) / r, r + depth, spring + rad * sin(t));
    const slices = fine ? 18 : 8;
    for (let q = 0; q < slices; q++) {
      const a = (q * PI) / slices,
        b = ((q + 1) * PI) / slices;
      const inner = span - 0.5,
        outer = span - 0.12;
      quad(
        point(a, inner, -0.23),
        point(b, inner, -0.23),
        point(b, outer, -0.23),
        point(a, outer, -0.23),
        0.95 + 0.1 * sin(q * 47),
        stone,
      );
      quad(point(a, inner, -0.23), point(b, inner, -0.23), point(b, inner, 1.48), point(a, inner, 1.48), 0.47, stone);
      const cap = (t) => polar(center + (outer * cos(t)) / r, r, 21.42);
      quad(point(a, outer, 0), point(b, outer, 0), cap(b), cap(a), 0.82, stone);
    }
    if (fine) {
      pier(center, r - 0.35, 20.51, 0.47, 0.47, 0.64, 1.1);
      pier(start, r - 0.19, 19.25, 0.36, 2.06, 0.55, 0.88);
    }
    // Openings at the side aisles and a stepped lintel above the passage.
    if (j % 4 === 2)
      for (const [r, y] of [
        [26.32, 5.57],
        [34.22, 12.89],
      ]) {
        if (boxOpening(center, y)) continue;
        portal(center, r, y);
      }
  }
  return { position, tex, index, tone, cut };
}
