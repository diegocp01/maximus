import { DataTexture, RedFormat, LinearFilter, PlaneGeometry } from "three";

// Sand is compacted beneath the sole. A fraction of the displaced sand
// piles up along its rim. Store the whole round rather than a list of marks.
export function sandBed(detailed) {
  const w = detailed ? 448 : 288,
    h = w;
  const heights = new Uint8Array(w * h).fill(128);
  const texture = new DataTexture(heights, w, h, RedFormat);
  texture.minFilter = texture.magFilter = LinearFilter;
  texture.needsUpdate = true;
  const scale = w / 20;
  const info = { prints: 0, slides: 0 };
  function stamp(x, z, yaw, pressure, heel = false) {
    const cs = Math.cos(yaw),
      sn = Math.sin(yaw);
    const cx = (x + 10) * scale - 0.5,
      cz = (z + 10) * scale - 0.5;
    const radius = Math.ceil(scale * (heel ? 0.42 : 0.62));
    const start = Math.max(0, Math.floor(cx - radius)),
      end = Math.min(w - 1, cx + radius);
    for (let j = Math.max(0, Math.floor(cz - radius)); j <= Math.min(h - 1, cz + radius); j++) {
      for (let i = start; i <= end; i++) {
        const u = ((i - cx) * cs + (j - cz) * sn) / scale;
        const v = ((j - cz) * cs - (i - cx) * sn) / scale;
        const long = u / (heel ? 0.28 : 0.428);
        const across = v / (heel ? 0.21 : 0.171 + 0.035 * long - 0.028 * Math.exp(-55 * (long + 0.23) ** 2));
        const d = long * long * long * long + across * across;
        if (d > 2.1) continue;
        const k = j * w + i;
        const ridges = heel ? 1 : 0.91 + 0.09 * Math.cos(u * 72);
        const shift =
          d < 0.86
            ? -pressure * 48 * ridges * Math.min(1, (0.86 - d) * 3.8)
            : pressure * 20 * Math.exp(-11 * (d - 1.32) ** 2);
        const value = heights[k] + shift * (shift < 0 ? heights[k] / 128 : (255 - heights[k]) / 127);
        heights[k] = Math.max(25, Math.min(191, Math.round(value)));
      }
    }
    texture.needsUpdate = true;
  }
  function press(x, z, dir, kind, strength, turn = 0) {
    const angle = (dir === 1 ? 0 : Math.PI) + turn * dir;
    if (kind === "footprint") {
      stamp(x, z, angle, strength);
      info.prints++;
    } else if (kind === "scuff" || kind === "impact") {
      const length = (kind === "impact" ? 0.59 : 0.35) * strength;
      const n = Math.max(1, Math.ceil(length * 9));
      for (let i = 0; i <= n; i++) {
        stamp(
          x - dir * length * (i / n - 0.5),
          z + 0.04 * Math.sin((i * 3) / n),
          angle,
          strength * 0.31,
          true,
        );
      }
      info.slides++;
    }
  }
  function drag(from, to, z, facing, fromZ = z, yaw = 0) {
    const steps = Math.ceil(Math.hypot(to - from, z - fromZ) / 0.09);
    for (let j = 1; j <= steps; j++)
      stamp(
        from + ((to - from) * j) / steps - 0.12 * facing * Math.cos(yaw),
        fromZ + ((z - fromZ) * j) / steps + 0.12 * facing * Math.sin(yaw),
        -yaw,
        0.27,
        true,
      );
    info.slides++;
  }
  function reset() {
    heights.fill(128);
    texture.needsUpdate = true;
    info.prints = info.slides = 0;
  }
  return { texture, press, drag, reset, info };
}

// Arbitrary screen zoom still resolves the silhouettes of ridges. Concentrate
// the vertices inside the dueling circle, with a coarser perimeter and no seam.
export function sandMesh(detailed) {
  const geo = new PlaneGeometry(2, 2, detailed ? 304 : 192, detailed ? 304 : 192);
  const p = geo.attributes.position,
    uv = geo.attributes.uv;
  function distribute(q, s) {
    const d = Math.abs(q);
    return Math.sign(q) * (d < 0.8 ? (d * s) / 0.8 : s + (d - 0.8) * (27 - s) * 5);
  }
  for (let i = 0; i < p.count; i++) {
    const x = distribute(p.getX(i), 10),
      y = distribute(p.getY(i), 10);
    p.setXY(i, x, y);
    uv.setXY(i, x / 54 + 0.5, y / 54 + 0.5);
  }
  return geo;
}

export function sandShaders(shader, bed, rays) {
  shader.uniforms.bed = { value: bed.texture };
  shader.uniforms.indirect = { value: rays.texture };
  shader.vertexShader =
    `
    uniform sampler2D bed;
    varying float dent;
    float heightAt(vec2 p){return (texture2D(bed,p).r-.50196)*.128;}
  ` +
    shader.vertexShader
      .replace(
        "#include <beginnormal_vertex>",
        `
    #include <beginnormal_vertex>
    vec2 st=vec2(position.x/20.,-position.y/20.)+.5;
    vec2 du=vec2(.0375/20.,0.), dv=vec2(0.,.0375/20.);
    dent=heightAt(st);
    objectNormal.xy+=vec2(heightAt(st-du)-heightAt(st+du),heightAt(st+dv)-heightAt(st-dv))/.075;
    objectNormal=normalize(objectNormal);
  `,
      )
      .replace(
        "#include <begin_vertex>",
        `
    #include <begin_vertex>
    transformed.z+=dent;
  `,
      );
  shader.fragmentShader =
    "uniform sampler2D indirect; varying float dent;\n" +
    shader.fragmentShader.replace(
      "#include <opaque_fragment>",
      `
      vec2 occlusion=texture2D(indirect,vec2(ground.x/20.,-ground.y/20.)+.5).rg;
      float shadow=min(1.,occlusion.x+occlusion.y);
      outgoingLight *= (1. - shadow*.62)*clamp(1.+dent*7.,.67,1.11);
      outgoingLight += vec3(.064,.016,.009)*occlusion.x + vec3(.009,.016,.046)*occlusion.y;
      #include <opaque_fragment>
    `,
    );
}

// Switch only the triangle index. All levels share the same displaced
// vertices, normals and texture so a zoom never rebuilds the sand.
export function adaptSand(mesh, info) {
  const geo = mesh.geometry;
  const { widthSegments: w, heightSegments: h } = geo.parameters;
  const full = geo.index,
    half = new full.array.constructor(full.count / 4);
  let i = 0;
  for (let y = 0; y < h; y += 2) {
    for (let x = 0; x < w; x += 2) {
      const a = y * (w + 1) + x,
        b = a + 2 * (w + 1);
      half.set([a, b, a + 2, b, b + 2, a + 2], i);
      i += 6;
    }
  }
  const coarse = new full.constructor(half, 1);
  info.lod = 1;
  mesh.onBeforeRender = (renderer, _, camera) => {
    const density =
      (renderer.domElement.height * camera.projectionMatrix.elements[5]) / (2 * camera.position.length());
    if (info.lod === 1 && density < 65) {
      info.lod = 2;
      geo.setIndex(coarse);
    }
    if (info.lod === 2 && density > 71) {
      info.lod = 1;
      geo.setIndex(full);
    }
  };
}
