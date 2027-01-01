import * as THREE from "three";

const limit = 0.84;
const pack = 127 / limit;
const clamp = (x, r) => Math.max(-r, Math.min(x, r));

// The tangent along a fiber, rather than its ribbon's normal, determines
// the two bands of reflected light on a lock of hair. Keep the arena's
// usual shadow, environment and fill lights for the diffuse response.
export function hairMaterial() {
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.82,
    side: THREE.DoubleSide,
  });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader =
      "centroid varying vec2 fiberUV;\n" +
      shader.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\nfiberUV = uv;");
    shader.fragmentShader =
      "centroid varying vec2 fiberUV;\n" +
      shader.fragmentShader
        .replace(
          "#include <normal_fragment_begin>",
          `
      #include <normal_fragment_begin>
      vec3 strand = normalize(vNormal);
      vec3 eyeDir = normalize(vViewPosition);
      vec3 roll = cross(strand,eyeDir);
      // A covered MSAA sample can lie outside a subpixel tip at the
      // fragment center. Bound extrapolated coordinates and the dye.
      float edge = clamp(fiberUV.x,-1.,1.);
      vec3 radial = cross(roll,strand) + edge * roll * .92;
      normal = normalize(radial + .003 * eyeDir);
      float groove = 1.-smoothstep(.07,.43,fwidth(edge));
      float filaments = cos(13.2*edge+.45*sin(7.*fiberUV.y))+.54*cos(24.1*edge-1.7*fiberUV.y);
      diffuseColor.rgb = clamp(diffuseColor.rgb,.0001,.72) * (1.-.18*edge*edge+groove*.34*filaments);
      `,
        )
        .replace(
          "#include <opaque_fragment>",
          `
      #if NUM_DIR_LIGHTS > 0
        vec3 light = directionalLights[0].direction;
        vec3 halfDir = normalize(light+eyeDir);
        float alignment = dot(strand,halfDir);
        float gloss = exp2(-128.*pow2(alignment-.076));
        float under = exp2(-26.*pow2(alignment+.145));
        float penetration = .17+.83*clamp(fiberUV.y,0.,1.);
        vec3 scatter = sqrt(diffuseColor.rgb);
        float back = max(0.,-dot(eyeDir,light));
        float lit = min(1.,.19+dot(reflectedLight.directDiffuse,vec3(1.))*3.);
        outgoingLight += directionalLights[0].color * penetration * (
          lit*(.025*gloss*(.31+scatter)+.036*under*scatter)
          + .13*back*back*diffuseColor.rgb
        );
      #endif
      #include <opaque_fragment>
    `,
        );
  };
  return material;
}

// A two-axis bending spring for each fiber and a softer, trailing tip.
// Rebuild the centerline by stepping along its rest lengths. Even a blow
// that snaps the head back cannot stretch a strand or displace its root.
export function makeLocks(mesh, segments, random) {
  const geo = mesh.geometry;
  const pos = geo.attributes.position.setUsage(THREE.DynamicDrawUsage);
  const center = pos.array;
  const tangents = new THREE.Int16BufferAttribute(new Int16Array(center.length), 3, true);
  geo.setAttribute("normal", tangents.setUsage(THREE.DynamicDrawUsage));
  const along = tangents.array;
  const stride = 6 * (segments + 1);
  const count = center.length / stride;
  const rest = center.slice();
  const axis = new Float32Array(10 * count);
  const delta = new Float32Array(4 * segments * count);
  const bend = new Float32Array(4 * count);
  const rate = new Float32Array(4 * count);
  const previous = new Float32Array(2 * count);
  const last = new THREE.Matrix4(),
    inverse = new THREE.Matrix4(),
    relative = new THREE.Matrix4();
  const gust = new THREE.Vector3(),
    gravity = new THREE.Vector3();
  let initialized = false,
    lastTime = 0;
  const middle = (i) => (rest[i] + rest[i + 3]) * 0.5;
  for (let i = 0, b = 0, d = 0; i < count; i++, b += stride) {
    const k = i * 10;
    const mid = b + 3 * segments;
    const dy = middle(mid + 1) - middle(b + 1),
      dz = middle(mid + 2) - middle(b + 2);
    const mag = Math.hypot(dy, dz);
    axis[k] = middle(mid);
    axis[k + 1] = middle(mid + 1);
    axis[k + 2] = middle(mid + 2);
    axis[k + 3] = -dz / mag;
    axis[k + 4] = dy / mag;
    let length = 0;
    for (let j = b; j < b + stride - 6; j += 6) {
      const x = middle(j + 6) - middle(j),
        y = middle(j + 7) - middle(j + 1),
        z = middle(j + 8) - middle(j + 2);
      const size = Math.hypot(x, y, z);
      length += size;
      delta[d++] = x / size;
      delta[d++] = y / size;
      delta[d++] = z / size;
      delta[d++] = size;
    }
    // Stiff short hairs protect the base. Exposed flyaways bend further.
    const outside = Math.abs(middle(b)) * 16;
    axis[k + 5] = Math.max(10, (13 + random() * 6) * Math.min(1.25, 0.47 / length));
    axis[k + 6] = Math.min(1.4, (0.52 + 0.41 * random() + outside * 0.36) * length * 2.1);
    axis[k + 7] = random() * 6.2831853;
    axis[k + 8] = 8 + 15 * random();
    axis[k + 9] = i / count;
  }
  const profile = new Float32Array(segments * 2);
  for (let j = 0; j < segments; j++) {
    const u = (j + 0.5) / segments;
    profile[2 * j] = u * (2 - u);
    profile[2 * j + 1] = u * u * u;
  }

  // Each pair of vertices uses the same center and tangent. The original
  // cross section, including the split tips, stays constant during motion.
  function shape() {
    for (let i = 0, d = 0, b = 0; i < count; i++, b += stride) {
      const k = 4 * i;
      let x = middle(b),
        y = middle(b + 1),
        z = middle(b + 2);
      const cy = axis[i * 10 + 3],
        cz = axis[i * 10 + 4];
      const sway = bend[k],
        sweep = bend[k + 1],
        lagX = bend[k + 2] - sway,
        lagZ = bend[k + 3] - sweep;
      for (let j = 0, s = b + 6; j < segments; j++, s += 6) {
        const v = profile[j * 2],
          tip = profile[j * 2 + 1];
        const back = sweep * v + lagZ * tip;
        const dx = delta[d++] + sway * v + lagX * tip;
        const dy = delta[d++] + cy * back;
        const dz = delta[d++] + cz * back;
        const scale = 1 / Math.sqrt(dx * dx + dy * dy + dz * dz);
        const step = delta[d++] * scale;
        x += dx * step;
        y += dy * step;
        z += dz * step;
        const rx = (rest[s + 3] - rest[s]) * 0.5,
          ry = (rest[s + 4] - rest[s + 1]) * 0.5,
          rz = (rest[s + 5] - rest[s + 2]) * 0.5;
        center[s] = x - rx;
        center[s + 1] = y - ry;
        center[s + 2] = z - rz;
        center[s + 3] = x + rx;
        center[s + 4] = y + ry;
        center[s + 5] = z + rz;
        const n = 32767 * scale;
        along[s] = along[s + 3] = dx * n;
        along[s + 1] = along[s + 4] = dy * n;
        along[s + 2] = along[s + 5] = dz * n;
        if (!j) for (let h = 0; h < 6; h++) along[b + h] = along[s + h];
      }
    }
    pos.needsUpdate = tangents.needsUpdate = true;
  }

  function advance(time, dt, wind) {
    if (dt <= 0) return;
    mesh.updateWorldMatrix(true, false);
    inverse.copy(mesh.matrixWorld).invert();
    relative.multiplyMatrices(inverse, last);
    const m = relative.elements;
    last.copy(mesh.matrixWorld);
    if (!initialized || time < lastTime || time - lastTime > 0.5 || m[12] ** 2 + m[13] ** 2 + m[14] ** 2 > 1) {
      relative.identity();
      previous.fill(0);
      bend.fill(0);
      rate.fill(0);
      initialized = true;
    }
    lastTime = time;
    // Express the shared weather and gravity in the current helmet frame.
    // The resting shape already includes gravity for the upright helmet.
    gust.set(wind.x, 0, wind.z).transformDirection(inverse).multiplyScalar(wind.gust);
    gravity.set(0, -1, 0).transformDirection(inverse);
    gravity.y += 1;
    const steps = Math.ceil(Math.min(dt, 0.06) * 100);
    const h = Math.min(0.06, dt) / steps,
      inv = 1 / Math.max(0.001, dt);
    for (let i = 0; i < count; i++) {
      const p = i * 10,
        b = i * 4;
      const x = axis[p],
        y = axis[p + 1],
        z = axis[p + 2],
        cy = axis[p + 3],
        cz = axis[p + 4];
      // Difference the posed midpoint in the current local frame. This
      // includes translations, pitching and twisting, even on a mirrored rig.
      const vx = clamp(((m[0] - 1) * x + m[4] * y + m[8] * z + m[12]) * inv, 10);
      const vy = (m[1] * x + (m[5] - 1) * y + m[9] * z + m[13]) * inv;
      const vz = (m[2] * x + m[6] * y + (m[10] - 1) * z + m[14]) * inv;
      const vb = clamp(cy * vy + cz * vz, 10);
      const omega = axis[p + 5],
        flex = axis[p + 6],
        phase = axis[p + 7],
        t = axis[p + 9];
      const air = wind.gust + 0.073 * (Math.abs(vx) + Math.abs(vb));
      const eddy = Math.sin(9.4 * time - t * 18 + phase * 0.16);
      const ripple = Math.sin(axis[p + 8] * time - t * 32 + phase);
      const lateral =
        flex * (0.26 * gust.x + 0.28 * gravity.x + 0.048 * vx + air * (0.088 * eddy + 0.057 * ripple));
      const back =
        flex *
        (0.27 * (cy * gust.y + cz * gust.z) +
          0.28 * (cy * gravity.y + cz * gravity.z) +
          0.056 * vb +
          air * (0.08 * Math.cos(7.3 * time + t * 21) + 0.046 * ripple));
      rate[b] += (vx - previous[i * 2]) * flex * 1.22;
      rate[b + 1] += (vb - previous[i * 2 + 1]) * flex * 1.22;
      previous[i * 2] = vx;
      previous[i * 2 + 1] = vb;
      const k = h * omega * omega,
        damp = 1 - h * omega * 0.79;
      for (let j = 0; j < steps; j++) {
        rate[b] = damp * rate[b] + k * (lateral - bend[b]);
        rate[b + 1] = damp * rate[b + 1] + k * (back - bend[b + 1]);
        rate[b + 2] = damp * rate[b + 2] + k * 1.32 * (bend[b] + air * 0.135 * ripple - bend[b + 2]);
        rate[b + 3] = damp * rate[b + 3] + k * 1.32 * (bend[b + 1] + air * 0.091 * eddy - bend[b + 3]);
        for (let f = b; f < b + 4; f++) bend[f] = clamp(bend[f] + h * rate[f], limit);
      }
    }
    shape();
  }

  geo.computeBoundingSphere();
  geo.boundingSphere.radius += 0.53;
  shape();
  return {
    advance,
    sample: () => new Int8Array(bend.length),
    capture(out) {
      for (let i = 0; i < bend.length; i++) out[i] = Math.round(bend[i] * pack);
    },
    pose(a, b, f) {
      for (let i = 0; i < bend.length; i++) bend[i] = (a[i] + (b[i] - a[i]) * f) / pack;
      shape();
    },
    reset() {
      initialized = false;
    },
  };
}
