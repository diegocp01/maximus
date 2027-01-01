import * as THREE from "three";

const { PI, cos, sin, max, abs } = Math;
const dye = (hex, fabric = 0) => [...new THREE.Color(hex).toArray(), fabric];
const wool = dye(0xfff6e9, 1),
  mantle = dye(0xffedce, 2),
  leather = dye(0x67402b),
  bronze = dye(0xc79954);
const eye = dye(0x251b18),
  white = dye(0x91796a),
  enamel = dye(0xe4d6bc);
const portraits = [
  // Skin, hair, build, length of the hem, side of the draped shoulder.
  [0xba7954, 0x39241d, 1, 0.49, -1],
  [0xd39971, 0x462a24, 0.87, 0.12, 1],
  [0x8e5439, 0x291c18, 1.1, 0.53, 0],
  [0xb67752, 0x251d1a, 0.95, 0.09, -1],
  [0xbf8761, 0x8c8377, 1.06, 0.21, 1],
  [0xe1a780, 0x8c5535, 0.9, 0.57, 0],
];

// Y-up, +Z faces the arena. The GPU bends this single continuous mesh at
// the neck and elbows. Coarser tiers drop rings, keeping the same landmarks.
export function citizen(variant, lod) {
  const [complexion, locks, build, length, sash] = portraits[variant];
  const skin = dye(complexion),
    hair = dye(locks, -1);
  const woman = variant === 1 || variant === 3,
    veil = variant === 3;
  const near = lod === 2,
    mid = lod > 0;
  const hem = near ? Math.min(length, 0.4 + 0.011 * (variant % 3)) : length;
  const pos = [],
    color = [],
    joint = [],
    fabric = [],
    index = [];

  // Loft elliptical sections from bottom to top. A zero radius makes a pole.
  // A ring may assign its own joint to keep the skin joined at the elbow.
  function loft(sides, rings, bone = 0, sculpt) {
    let prev, n;
    for (const ring of rings) {
      if (!ring) continue;
      const [y, w, d, mat, light = 1, z = 0, x = 0, part = bone] = ring;
      const start = joint.length,
        count = w ? sides : 1;
      for (let i = 0; i < count; i++) {
        const a = (2 * PI * i) / sides;
        const v = { x: x + sin(a) * w, y, z: z + cos(a) * d, light, mat };
        sculpt?.(v, a, ring);
        pos.push(v.x, v.y, v.z);
        color.push(v.mat[0] * v.light, v.mat[1] * v.light, v.mat[2] * v.light);
        fabric.push(v.mat[3]);
        joint.push(part);
      }
      if (prev !== undefined) {
        for (let i = 0; i < sides; i++) {
          const j = (i + 1) % sides;
          const a = prev + (i % n),
            b = prev + (j % n);
          const c = start + (i % count),
            next = start + (j % count);
          if (n > 1) index.push(a, b, c);
          if (count > 1) index.push(c, b, next);
        }
      }
      prev = start;
      n = count;
    }
  }

  function bead(x, y, z, w, h, d, mat, bone, sides = 5, shear = 0, tilt = 0) {
    loft(
      sides,
      [
        [y - h, 0, 0, mat, 0.6, z, x],
        [y - h * 0.3, w, d, mat, 0.86, z, x],
        [y + h * 0.42, w * 0.92, d * 0.96, mat, 1, z, x],
        [y + h, 0, 0, mat, 1, z, x],
      ],
      bone,
      shear || tilt
        ? (v) => {
            v.z += shear * (v.x - x);
            v.y += tilt * (v.x - x);
          }
        : null,
    );
  }

  // Sweep along a short curved path, keeping each section normal to its
  // tangent. Points give centre, radius and optional occlusion in a crease.
  function sweep(points, mat, bone, sides = 6, guide = [0, 0, 1]) {
    const axis = new THREE.Vector3(...guide);
    const across = new THREE.Vector3(),
      depth = new THREE.Vector3();
    const direction = new THREE.Vector3(),
      prev = new THREE.Vector3();
    loft(
      sides,
      points.map(([, , , r, shade], i) => [i, r, r, mat, shade]),
      bone,
      (v, a, [i, r]) => {
        if (a === 0) {
          prev.fromArray(points[max(i - 1, 0)]);
          direction
            .fromArray(points[Math.min(i + 1, points.length - 1)])
            .sub(prev)
            .normalize();
          across.crossVectors(direction, axis).normalize();
          depth.crossVectors(across, direction);
        }
        const [x, y, z] = points[i],
          u = r * sin(a),
          w = r * cos(a);
        v.x = x + across.x * u + depth.x * w;
        v.y = y + across.y * u + depth.y * w;
        v.z = z + across.z * u + depth.z * w;
      },
    );
  }

  // The tunic bells over the hips, gathered into the belt, then blouses
  // out over it. Folds deepen at the hem and die away around the waist.
  const skirt = woman ? 0.205 : 0.196;
  loft(
    [5, 8, 36][lod],
    [
      [hem, 0, 0, wool, 0.35],
      [hem, skirt, 0.128, sash ? wool : mantle, 0.54],
      near && [hem + 0.022, skirt, 0.128, sash ? wool : mantle, 0.78],
      near && [hem + 0.038, skirt, 0.127, wool, 0.84],
      near && hem < 0.4 && [0.39, skirt, 0.135, wool, 0.92],
      near && [0.56, skirt * 0.985, 0.135, wool, 0.96],
      near && [0.67, skirt * 0.966, 0.137, wool, 1],
      near && [0.81, skirt * 0.93, 0.134, wool, 0.96],
      mid && [0.94, 0.167, 0.124, wool, 0.94],
      near && [1.025, 0.148, 0.113, wool, 0.59],
      mid && [1.03, 0.154, 0.119, leather, 0.87],
      mid && [1.065, 0.15, 0.117, leather, 1],
      near && [1.068, 0.151, 0.117, wool, 0.66],
      [1.088, 0.164, 0.126, wool, 0.95],
      near && [1.13, 0.152, 0.115, wool, 0.93],
      near && [1.184, 0.16, 0.118, wool, 0.82],
      near && [1.208, 0.17, 0.128, wool, 1.04],
      mid && [1.28, 0.179, woman ? 0.142 : 0.122, wool, 1, 0.007],
      near && [1.35, 0.198, 0.116, wool, 1],
      [1.391, 0.204, 0.099, wool, 1],
      near && [1.405, 0.117, 0.092, wool, 0.84],
      near && [1.41, 0.111, 0.096, mantle, 0.95],
      near && [1.424, 0.091, 0.087, mantle, 1.04],
      near && [1.425, 0.084, 0.078, skin, 0.56],
      [1.431, 0.06, 0.061, skin, 0.59],
      near && [1.458, 0.053, 0.058, skin, 0.89, 0.004],
      [1.504, 0.055, 0.062, skin, 0.55, 0.007],
    ],
    0,
    (v, a, [y]) => {
      const front = max(0, cos(a));
      if (near && y >= 1.35) {
        const opening = woman ? 0.084 : variant === 4 ? 0.045 : 0.063;
        const sag = THREE.MathUtils.smoothstep(y, 1.3, 1.399) * (1 - THREE.MathUtils.smoothstep(y, 1.425, 1.458));
        v.y -= sag * opening * front ** (woman ? 2 : 4);
        if (y >= 1.405 && y <= 1.425) v.z += (woman ? 0.018 : 0.012) * front ** 2;
      }
      if (y < 1.405) {
        const fold = cos(a * 9 + 1.5 * sin(a * 3 + y * 2) + variant) * 0.68 + sin(a * 5 + y * 3) * 0.32;
        const r = 1 + (near ? (y < 0.97 ? 0.108 : 0.045) : 0.022) * fold;
        v.x *= r * (y > 1.32 ? 1 + (build - 1) * 0.36 : build);
        v.z *= r * build;
        v.light *= (1 + fold * 0.29) * (1 - 0.17 * abs(sin(a)) ** 5);
        if (y > 1.13 && y < 1.39) v.y += 0.016 * sin(2 * a + variant) * front;
        if (y < 0.94) v.y += 0.02 * sin(a * 3 + variant) * (1 - (y - hem) / (0.94 - hem));
        if (!mid && sash && y > 1) v.mat = sash * sin(a) > 0.29 ? mantle : wool;
        if (!sash && y > 1.065 && abs(abs(sin(a)) - 0.665) < 0.1) v.mat = mantle;
        if (near && y < 0.94) {
          v.z -= 0.024 * front ** 4 * (1 - abs(y - 0.62) * 2);
          if (y === hem + 0.022 && woman) v.mat = variant === 1 ? mantle : bronze;
        }
      } else {
        if (!near && y === 1.431) v.y -= front ** 3 * 0.033;
        if (near && y === 1.41 && (variant === 1 || variant === 4 || veil)) {
          v.mat = bronze;
          v.light *= 0.82 + 0.21 * cos(18 * a);
        }
        if (woman) v.x *= 0.9;
      }
    },
  );

  // The fold over one shoulder is a continuous shell. Its lower edge
  // hangs in a catenary across the front, clear of the opposite arm.
  if (sash && mid) {
    loft(
      near ? 32 : 12,
      [
        [0, 0.17, 0.128, mantle, 0.51],
        near && [0.05, 0.17, 0.128, mantle, 0.99],
        near && [0.12, 0.17, 0.128, mantle, 1.06],
        near && [0.24, 0.17, 0.128, mantle, 0.77],
        near && [0.37, 0.17, 0.128, mantle, 1],
        near && [0.49, 0.17, 0.128, mantle, 0.63],
        near && [0.62, 0.17, 0.128, mantle, 1.08],
        near && [0.76, 0.17, 0.128, mantle, 1],
        near && [0.88, 0.17, 0.128, mantle, 0.65],
        [1, 0.17, 0.128, mantle, 0.92],
        near && [1.035, 0.17, 0.128, mantle, 0.58],
      ],
      0,
      (v, a, [f]) => {
        const t = (1 + sash * sin(a)) * 0.5;
        const high = t ** 1.85;
        v.y = 1.018 + 0.331 * high + (0.157 - 0.081 * t) * f + 0.038 * (1 - abs(cos(a))) * (1 - high);
        const gather = near ? (1 - high) * sin(a * 3 + variant) : 0;
        v.y += gather * 0.014 * sin(PI * f);
        const ridge = near
          ? 0.004 + 0.011 * abs(cos(a)) * sin(PI * f * 7 + gather * 0.8) - (f > 1 ? 0.019 : 0)
          : 0;
        v.x = sin(a) * (0.18 * build + high * (0.22 - 0.18 * build) + ridge) - sash * 0.08 * f ** 2 * high;
        const depth = near ? (cos(a) < 0 ? 0.132 : 0.14) * build + 0.04 * high : 0.156 * build + 0.053 * high;
        v.z = cos(a) * (depth + ridge) + 0.002;
        v.light *= 0.87 + 0.13 * cos(4 * a + f);
      },
    );
    if (near) {
      const pin = 0.114 + 0.088 * (build - 1);
      bead(sash * 0.145, 1.343, pin, 0.026, 0.026, 0.017, bronze, 0, 12, -sash * 0.64);
      bead(sash * 0.145, 1.343, pin + 0.016, 0.012, 0.012, 0.008, leather, 0, 8);
    }
  }
  if (near && !sash) {
    bead(0, 1.047, 0.119 * build, 0.025, 0.021, 0.011, bronze, 0, 8);
    bead(0, 1.047, 0.127 * build, 0.014, 0.012, 0.008, leather, 0, 6);
  }

  // Sandals, calves and arms. The bent arms continue into a cupped palm.
  for (const s of [-1, 1]) {
    const foot = 0.101 * s,
      z = s * 0.018 * ((variant % 3) - 1);
    loft([3, 4, 9][lod], [
      mid && [0, 0, 0, leather, 0.6, z + 0.067, foot],
      [0.002, 0.052, 0.129, leather, 0.7, z + 0.067, foot],
      near && [0.034, 0.055, 0.132, leather, 1, z + 0.067, foot],
      near && [0.036, 0.054, 0.129, skin, 0.77, z + 0.067, foot],
      near && [0.066, 0.05, 0.112, skin, 0.83, z + 0.052, foot],
      [0.112, 0.037, 0.046, skin, 0.76, z, foot],
      near && hem > 0.25 && [0.146, 0.036, 0.041, leather, 0.94, z, foot],
      near && hem > 0.25 && [0.157, 0.036, 0.041, skin, 0.96, z, foot],
      hem > 0.25 && [0.347, 0.058, 0.065, skin, 0.79, z - 0.018, foot],
      near && hem > 0.25 && [0.42, 0.051, 0.05, skin, 0.98, z + 0.005, foot],
      [hem + (near && hem > 0.25 ? 0.081 : 0.039), 0.046, 0.049, skin, 0.5, z + 0.009, foot * 0.85],
    ]);
    if (near) bead(foot, 0.065, z + 0.116, 0.058, 0.023, 0.021, leather, 0, 8);
    const arm = (y, w, d, mat, light, x, z) => [
      y,
      w * build,
      d * build,
      mat,
      light,
      z,
      s * x,
      s * (y < 1.08 ? 2 : 1),
    ];
    loft([3, 4, 9][lod], [
      arm(near ? 0.751 : 0.732, 0, 0, skin, 0.7, 0.195, 0.153),
      near && arm(0.762, 0.014, 0.034, skin, 0.76, 0.198, 0.147),
      arm(0.776, near ? 0.02 : 0.035, 0.045, skin, 0.83, 0.198, 0.143),
      near && arm(0.802, 0.022, 0.043, skin, 1.02, 0.203, 0.136),
      near && arm(0.833, 0.026, 0.036, skin, 0.92, 0.204, 0.125),
      mid && arm(0.856, 0.03, 0.034, skin, 0.96, 0.209, 0.116),
      near && arm(0.98, 0.045, 0.049, skin, 0.97, 0.221, 0.063),
      near && arm(1.04, 0.049, 0.05, skin, 0.96, 0.227, 0.04),
      arm(1.08, 0.048, 0.05, skin, 0.84, 0.228, 0.028),
      near && arm(1.13, 0.05, 0.053, skin, 0.81, 0.225, 0.021),
      near && arm(1.19, 0.054, 0.057, skin, 0.55, 0.224, 0.016),
      arm(1.202, 0.075, 0.084, sash ? wool : mantle, 0.75, 0.224, 0.014),
      near &&
        arm(
          1.224,
          0.073,
          0.082,
          variant === 4 || variant === 2 ? bronze : sash ? wool : mantle,
          0.98,
          0.223,
          0.013,
        ),
      near && arm(1.236, 0.071, 0.082, wool, 0.93, 0.222, 0.012),
      near && arm(1.324, 0.075, 0.092, wool, 0.95, 0.202, 0.005),
      arm(1.364, 0.071, 0.091, wool, 0.98, 0.193, 0.002),
      near && arm(1.393, 0.062, 0.074, wool, 0.98, 0.188, 0),
      arm(1.41, 0, 0, wool, 0.95, 0.17, 0),
    ]);
    if (near) {
      // Closed fist, relaxed palm, pointing, or outstretched fingers.
      const fist = variant === 2 || (variant === 0 && s < 0);
      for (let i = 0; i < 4; i++) {
        const curl = fist
          ? 1
          : variant === 5
            ? i === 3
              ? 0
              : 0.88
            : variant === 4
              ? 0.47
              : 0.09 + 0.05 * (3 - i);
        const finger = [[s * 0.198, 0.792, 0.143 + (i - 1.5) * 0.019 * build, 0]];
        const fingerLength = [0.054, 0.07, 0.077, 0.07][i] * (woman ? 0.96 : 1);
        let x = 0.201,
          y = 0.771 + (i === 0 ? 0.005 : 0),
          z = finger[0][2];
        const radius = (i === 0 ? 0.009 : 0.01) * build;
        finger.push([s * x, y, z, radius * 1.14, 0.81]);
        for (const [reach, angle, thickness] of [
          [0.44, 0.61, 1],
          [0.32, 1.69, 0.9],
          [0.18, 2.7, 0.74],
          [0.06, 2.75, 0],
        ]) {
          x -= fingerLength * reach * sin(angle * curl);
          y -= fingerLength * reach * cos(angle * curl);
          z += reach * (i - 1.5) * (1 - curl) * 0.008;
          finger.push([s * x, y, z, radius * thickness, 1 - curl * 0.24]);
        }
        sweep(finger, skin, 2 * s, 7);
      }
      sweep(
        [
          [s * 0.208, 0.829, 0.137, 0],
          [s * 0.198, 0.809, 0.154, 0.018],
          [s * 0.18, 0.793, 0.171, 0.016],
          [s * 0.167, 0.772, fist ? 0.17 : 0.19, 0.013],
          [s * 0.155, 0.753, fist ? 0.15 : 0.201, 0.01],
          [s * 0.154, 0.747, fist ? 0.14 : 0.203, 0],
        ],
        skin,
        2 * s,
        7,
      );
    }
  }

  const head = woman ? 0.952 : 0.98 + (build - 1) * 0.52;
  const beard = variant === 2;
  const shouts = beard || variant === 3 || variant === 5;
  const jaw = [1, 0.95, 1.03, 1.04, 1.03, 0.96][variant];
  loft(
    [5, 7, 26][lod],
    [
      [1.469, 0, 0, skin, 0.48, 0.045],
      near && [1.482, 0.046, 0.058, skin, 0.8, 0.035],
      [1.516, 0.073, 0.079, skin, 0.86, 0.018],
      near && [1.539, 0.08, 0.086, skin, 0.94, 0.012],
      near && [1.565, 0.089, 0.097, skin, 1, 0.006],
      near && [1.578, 0.089, 0.094, skin, 0.91, 0.005],
      near && [1.59, 0.089, 0.089, skin, 0.65, 0.004],
      near && [1.604, 0.09, 0.097, skin, 0.97, 0.005],
      [1.615, 0.093, 0.098, skin, 1, 0.004],
      near && [1.644, 0.09, 0.095, skin, 0.92, 0.002],
      [1.689, 0, 0, skin, 0.91],
    ],
    3,
    (v, a, [y]) => {
      v.x *= head;
      if (y < 1.545) {
        v.x *= woman ? 0.93 : build;
        if (shouts) v.y -= 0.008;
      }
      if (beard && (y < 1.55 || (abs(sin(a)) > 0.65 && y < 1.58))) v.mat = hair;
      if (y > 1.56 && y < 1.62) v.z += 0.006 * sin(a * 2) ** 2;
      if (near && y < 1.57) {
        v.z += 0.003 * max(0, cos(a)) ** 7;
        if (y < 1.54) v.x *= jaw;
        if (variant === 4 && y < 1.52) v.y -= 0.006;
        if (variant === 1 && y < 1.52) v.y += 0.004;
      }
      if (near && y === 1.59) v.light += 0.33 * abs(sin(a));
    },
  );

  // Hairline sweeps down behind the ears. The back is longer on the
  // women, with either a bound bun or a mantle over the crown.
  const cap = veil ? mantle : hair;
  loft(
    [5, 7, 34][lod],
    [
      mid ? [1.642, 0.078, 0.071, cap, 0.43] : [1.594, 0, 0, cap, 0.49],
      [1.643, 0.103, 0.111, cap, 0.66],
      near && [1.661, 0.103, 0.109, cap, 0.91],
      near && [1.681, 0.101, 0.106, cap, 1],
      [1.693, 0.094, 0.101, cap, 1],
      near && [1.722, 0.063, 0.07, cap, 0.97],
      [1.74, 0, 0, cap, 1],
    ],
    3,
    (v, a, [y]) => {
      const t = (1.74 - y) * 10,
        back = (1 - cos(a)) * 0.5;
      const strand = 0.006 * sin(9 * a + variant) * t;
      v.x *= head + (veil ? 0.15 : 0);
      if (near && y < 1.7) {
        v.x += strand * sin(a);
        if (veil) {
          if (y < 1.661) v.mat = wool;
          v.y -= 0.028 * abs(sin(a)) ** 3;
          v.x += 0.01 * sin(a * 5) * t;
        }
        if (variant === 4) v.y += 0.016 * t * cos(a) ** 2;
        if (variant === 1) v.y += 0.012 * cos(a * 3) * t;
      }
      if (y < 1.64) return;
      v.y -= t * t * (back * (veil ? 0.29 : woman ? 0.163 : 0.124) + (near ? strand : 0));
      v.z += veil ? 0.023 * cos(a) : 0;
      if (variant === 4) v.y += 0.021 * t * (1 - back);
      if (variant === 5) v.x += 0.017 * (1 - t);
      v.light *= 1 + strand * 30;
    },
  );
  if (variant === 1 && mid) bead(0, 1.647, -0.106, 0.069, 0.077, 0.073, hair, 3, near ? 10 : 5);
  if (near && !veil) {
    // Vary the part and curl: swept fringe, centre part, close curls,
    // receding temples and windblown locks.
    const fringe = [7, 6, 9, 5, 6, 7][variant];
    for (let i = -fringe; i <= fringe; i++) {
      if (variant === 4 && abs(i) < 3) continue;
      const a = (i * 1.64) / fringe,
        wave = sin(a * 5 + variant);
      const fall = (woman ? 0.095 : 0.059) * (1 - cos(a)) + 0.006 * wave;
      const y = 1.661 - fall + (variant === 4 ? 0.016 : 0);
      const spread = woman ? 0.32 * Math.sign(a) : variant === 5 ? -0.24 : 0.14;
      const lock = (angle, h, dist, r, light) => [
        head * dist * sin(angle),
        y + h,
        dist * 1.08 * cos(angle),
        r,
        light,
      ];
      sweep(
        [
          lock(a + spread, -0.027, 0.092, 0, 0.55),
          lock(a + spread * 0.7, -0.018, 0.098, 0.008, 0.63),
          lock(a + spread * 0.6, -0.01, 0.101, 0.012, 0.76),
          lock(a + spread * 0.25 + 0.061 * wave, 0.006, 0.105, 0.015, 1.15),
          lock(a, 0.032, 0.098, 0.015, 0.98),
          lock(a - spread * 0.3, 0.064, 0.054, 0, 0.6),
        ],
        hair,
        3,
        6,
        [cos(a), 0, -sin(a)],
      );
    }
  }
  if (lod === 1) {
    bead(0, 1.563, 0.1, 0.017, 0.026, 0.022, skin, 3, 4);
    for (const s of [-1, 1]) bead(s * 0.033, 1.595, 0.089, 0.016, 0.006, 0.006, eye, 3, 4, -0.42 * s);
  }
  if (near) {
    loft(
      10,
      [
        [1.548, 0, 0, skin, 0.58, 0.103],
        [1.555, 0.016 * build, 0.015, skin, 0.7, 0.109],
        [1.561, 0.013 * build, 0.017, skin, 1.05, 0.112],
        [1.57, 0.011 * build, 0.015, skin, 1, 0.109],
        [1.594, 0.009, 0.01, skin, 1, 0.101],
        [1.616, 0.012, 0.012, skin, 1, 0.091],
      ],
      3,
    );
    const lips = [skin[0] * 0.7, skin[1] * 0.32, skin[2] * 0.4, 0];
    bead(0, shouts ? 1.508 : 1.522, 0.101, 0.021, 0.005, 0.004, lips, 3, 9);
    bead(0, shouts ? 1.531 : 1.528, 0.1, 0.024, 0.004, 0.004, lips, 3, 9);
    bead(0, shouts ? 1.521 : 1.525, 0.103, 0.022, shouts ? 0.012 : 0.0011, 0.003, eye, 3, 9);
    if (shouts) {
      bead(0, 1.528, 0.105, 0.015, 0.003, 0.002, enamel, 3, 7);
    }
    if (beard) {
      for (let i = -5; i <= 5; i++) {
        const a = i * 0.24;
        bead(
          0.064 * sin(a),
          1.483 + 0.035 * abs(sin(a)),
          0.017 + 0.07 * cos(a),
          0.018,
          0.031 + 0.006 * sin(i * 4),
          0.023,
          hair,
          3,
          6,
        );
      }
      for (const s of [-1, 1])
        sweep(
          [
            [0, 1.54, 0.103, 0],
            [s * 0.012, 1.54, 0.104, 0.007],
            [s * 0.024, 1.536, 0.101, 0.008],
            [s * 0.04, 1.522, 0.088, 0],
          ],
          hair,
          3,
          6,
        );
    }
    for (const s of [-1, 1]) {
      bead(s * 0.011, 1.557, 0.111, 0.008, 0.005, 0.008, skin, 3, 6);
      bead(s * 0.088 * head, 1.567, -0.001, 0.014, 0.032, 0.018, skin, 3, 8);
      if (woman) bead(s * 0.092 * head, 1.532, 0.003, 0.008, 0.014, 0.009, bronze, 3);
      const offset = variant === 1 ? 0.003 : shouts ? -0.004 : 0;
      bead(s * 0.034, 1.589, 0.093, 0.015, 0.006, 0.005, white, 3, 10, -0.34 * s);
      bead(s * 0.033, 1.589, 0.097, 0.005, 0.005, 0.002, eye, 3, 9, -0.3 * s);
      bead(s * 0.033 - 0.001, 1.591, 0.099, 0.0013, 0.0013, 0.001, enamel, 3, 4);
      // Taper the upper lids and brows into each temple.
      sweep(
        [
          [s * 0.015, 1.589, 0.096, 0],
          [s * 0.026, 1.594, 0.098, 0.0016],
          [s * 0.038, 1.594, 0.096, 0.0019],
          [s * 0.048, 1.591, 0.092, 0.0015],
          [s * 0.054, 1.589, 0.087, 0],
        ],
        eye,
        3,
        5,
      );
      sweep(
        [
          [s * 0.012, 1.604 + offset, 0.099, 0],
          [s * 0.021, 1.606 + offset, 0.101, 0.004],
          [s * 0.039, 1.61, 0.097, 0.0034],
          [s * 0.05, 1.609, 0.092, 0.003],
          [s * 0.063, 1.602, 0.079, 0],
        ],
        hair,
        3,
        7,
      );
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(index);
  for (const [name, data, size] of [
    ["position", pos, 3],
    ["color", color, 3],
    ["joint", joint, 1],
    ["fabric", fabric, 1],
  ]) {
    geometry.setAttribute(name, new THREE.Float32BufferAttribute(data, size));
  }
  // Fit each projected face material to the eye sockets and the mouth.
  // Use rest coordinates so it remains attached during the head turns.
  const face = new Float32Array(joint.length * 3);
  const [eyes, span, mouth] = [
    [129, 116, 388],
    [142, 112, 390],
    [115, 105, 373],
    [145, 112, 398],
    [136, 114, 378],
    [144, 109, 412],
  ][variant];
  for (let i = 0; i < joint.length; i++) {
    if (joint[i] !== 3) continue;
    const x = pos[3 * i],
      y = pos[3 * i + 1],
      z = pos[3 * i + 2];
    const s = (256 + (x * span) / 0.033) / 512;
    const t = (eyes + ((1.589 - y) * (mouth - eyes)) / (shouts ? 0.068 : 0.064)) / 512;
    const clamp = THREE.MathUtils.clamp,
      smooth = THREE.MathUtils.smoothstep;
    face[3 * i] = ((variant % 3) + clamp(s, 0.025, 0.975)) / 3;
    face[3 * i + 1] = (Math.floor(variant / 3) + clamp(t, 0.025, 0.975)) / 2;
    face[3 * i + 2] =
      smooth(z, 0.052, 0.085) *
      smooth(t, -0.06, 0.14) *
      (1 - smooth(t, 0.88, 1.1)) *
      (1 - smooth(abs(s - 0.5), 0.34, 0.51));
  }
  geometry.setAttribute("portrait", new THREE.BufferAttribute(face, 3));
  geometry.computeVertexNormals();
  return geometry;
}
