import * as THREE from "three";
import { createAudienceMotion, audiencePose } from "./audience-motion.js";
import { gallery } from "./seats.js";

// A polar distance field keeps feet and the seat below each tunic in contact
// with the stone. Stamp once per seat, then mip-filter over distant rows.
function footShadows(people) {
  const w = 2048,
    h = 256,
    field = new Uint8Array(w * h);
  for (const { x, z } of people) {
    const radius = Math.hypot(x, z);
    const center = w * (0.5 + Math.atan2(z, x) / (2 * Math.PI));
    const row = (h * (radius - 23)) / 17;
    for (let v = Math.max(0, Math.floor(row) - 8); v <= Math.min(h - 1, row + 8); v++) {
      const y = ((v + 0.5 - row) * 17) / h;
      for (let u = Math.floor(center) - 6; u <= center + 6; u++) {
        const dx = ((u + 0.5 - center) * 2 * Math.PI * radius) / w;
        const a = Math.max(0, 1 - 4.4 * dx * dx - 3.2 * y * y);
        const i = v * w + ((u + w) % w);
        field[i] = Math.max(field[i], a * a * 249);
      }
    }
  }
  const mask = new THREE.DataTexture(field, w, h, THREE.RedFormat);
  mask.wrapS = THREE.RepeatWrapping;
  mask.generateMipmaps = true;
  mask.minFilter = THREE.LinearMipmapLinearFilter;
  mask.magFilter = THREE.LinearFilter;
  mask.needsUpdate = true;
  return mask;
}

// At fight distance a person covers a few dozen pixels. One shared mesh
// with solid limbs, a tunic and head, lit once per seat. The only dynamic
// input per seat is a single texel describing its most recent decision.
function distantFigure() {
  const pos = [],
    parts = [],
    index = [];
  function loft(x, bone, sides, rings) {
    let prev, count;
    for (const [y, w, d, z, material] of rings) {
      const start = parts.length / 2;
      const n = w ? sides : 1;
      for (let i = 0; i < n; i++) {
        const a = (i * 2 * Math.PI) / sides + Math.PI / sides;
        pos.push(x + w * Math.sin(a), y, z + d * Math.cos(a));
        parts.push(bone, material);
      }
      if (prev !== undefined) {
        for (let i = 0; i < sides; i++) {
          const a = prev + (i % count),
            b = prev + ((i + 1) % count);
          const c = start + (i % n),
            d = start + ((i + 1) % n);
          if (count > 1) index.push(a, b, c);
          if (n > 1) index.push(c, b, d);
        }
      }
      prev = start;
      count = n;
    }
  }
  // Palette indices 0/1/2: tunic, skin, hair.
  loft(0, 0, 4, [
    [0.42, 0.256, 0.196, 0, 0],
    [1.35, 0.283, 0.193, 0, 0],
    [1.505, 0, 0, 0, 1],
  ]);
  loft(0, 0, 4, [
    [1.393, 0, 0, 0.035, 1],
    [1.56, 0.142, 0.16, 0.028, 1],
    [1.68, 0.138, 0.145, 0, 2],
    [1.75, 0, 0, 0, 2],
  ]);
  for (const s of [-1, 1]) {
    loft(s * 0.097, 0, 3, [
      [0.016, 0.066, 0.108, 0.049, 2],
      [0.62, 0.083, 0.095, 0, 1],
    ]);
    loft(s * 0.222, s, 3, [
      [0.7, 0, 0, 0.18, 1],
      [1.05, 0.077, 0.072, 0.018, 1],
      [1.34, 0.109, 0.121, 0.0, 0],
      [1.414, 0, 0, 0, 0],
    ]);
  }
  const geo = new THREE.BufferGeometry();
  geo.setIndex(index);
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("part", new THREE.Float32BufferAttribute(parts, 2));
  geo.computeVertexNormals();
  return geo;
}

const vertexShader = /* glsl */ `
  attribute vec2 part;
  ${audiencePose}
  varying vec3 dye;
  void main(){
    vec3 seat=instanceMatrix[3].xyz;
    float seed=fract(52.982*fract(.06711*seat.x + .00584*seat.z + seat.y*.243));
    float energy=fract(seed*53.431);
    pose(seed,energy);
    vec3 p=position, n=normal;
    float upper=part.x==0. ? smoothstep(.37,1.04,p.y):1.;
    if(part.x!=0.){
      float arm=part.x<0. ? arms.x:arms.y;
      float lift=mix(.11+.19*sit+.12*pulse+2.65*arm,1.23,clap);
      float c=cos(lift),s=sin(lift);
      mat2 swing=mat2(c,-s,s,c);
      p.yz=swing*(p.yz-vec2(1.35,0.))+vec2(1.35,0.);
      n.yz=swing*n.yz;
      p.x+=part.x*(.067*arm-clap*(.134+.068*beat))*(1.-smoothstep(.7,1.35,position.y));
    }
    p.y+=upper*(-.34*sit+pulse*(.012+.039*excited));
    p.z+=upper*(.1-.24*sit+.037*pulse+lean*(p.y-.65));
    p.x+=upper*(pulse*(.025+.031*excited)+glance*.055);
    vec3 world=(instanceMatrix*vec4(p,1.)).xyz;
    float sun=max(.0,dot(mat3(instanceMatrix)*n,vec3(-.53,.66,-.53)));
    vec3 skin=vec3(.57,.275,.141)*(.42+.75*energy);
    vec3 hair=mix(vec3(.027,.014,.008),vec3(.265,.22,.185),smoothstep(.76,1.,energy));
    vec3 c=part.y<.5 ? mix(instanceColor,vec3(dot(instanceColor,vec3(.3,.57,.13))),.29) : part.y<1.5 ? skin:hair;
    if(part.y<.5) c*=.69+.41*energy;
    dye=c*(.21+.79*smoothstep(.12,1.78,p.y))*(vec3(.294,.28,.26)+vec3(.90,.74,.52)*sun);
    dye=mix(dye,vec3(.30,.255,.215),smoothstep(3.,63.,distance(cameraPosition,world))*.27);
    gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
  }
`;

export function addSpectators(scene, group, time, detailed, lights, tiers) {
  const people = gallery();
  if (lights.length !== people.length * 3) throw new Error("Rebake seats.bin to match the seating plan");
  const motion = createAudienceMotion(people);
  const motionUniforms = {
    time,
    champion: motion.champion,
    gestures: { value: motion.texture },
    ovation: { value: motion.ovation },
  };
  const geometry = distantFigure();
  const material = new THREE.ShaderMaterial({
    uniforms: motionUniforms,
    vertexShader,
    fragmentShader: "varying vec3 dye; void main(){gl_FragColor=vec4(dye,1.);}",
  });
  const targetX = { value: new THREE.Vector2() };
  const stats = { count: people.length, visible: 0, triangles: 0, lod: [0, 0, 0], draws: 0 };
  const hall = new THREE.Group();
  hall.name = "Cheering throng";
  hall.userData = stats;
  group.add(hall);
  // Cull whole sectors. The scene visits 26 bounds rather than 5457 actors.
  const zones = Array.from({ length: 26 }, () => []);
  people.forEach(({ x, z }, i) => zones[Math.floor((Math.atan2(z, x) / Math.PI + 1) * 13) % 26].push(i));
  const color = new THREE.Color(),
    model = new THREE.Object3D();
  const blocks = zones.map((seats, id) => {
    // Each sector gets a static seat lookup. Vertex and index buffers stay shared.
    const sector = new THREE.BufferGeometry();
    sector.setIndex(geometry.index);
    for (const [name, data] of Object.entries(geometry.attributes)) sector.setAttribute(name, data);
    sector.setAttribute("seatId", new THREE.InstancedBufferAttribute(Uint16Array.from(seats), 1));
    const mesh = new THREE.InstancedMesh(sector, material, seats.length);
    mesh.name = "Rows " + id;
    mesh.frustumCulled = false;
    const bounds = new THREE.Box3();
    seats.forEach((i, j) => {
      const { x, y, z, yaw, scale, width, dye } = people[i];
      model.position.set(x, y, z);
      bounds.expandByPoint(model.position);
      model.rotation.y = yaw;
      model.scale.set(width, scale, width);
      model.updateMatrix();
      mesh.setMatrixAt(j, model.matrix);
      const k = i * 3;
      color.set(dye);
      color.r *= 0.56 + 0.78 * lights[k];
      color.g *= 0.56 + 0.78 * lights[k + 1];
      color.b *= 0.56 + 0.78 * lights[k + 2];
      mesh.setColorAt(j, color);
    });
    bounds.expandByScalar(0.82);
    bounds.max.y += 1.46;
    hall.add(mesh);
    return { bounds, mesh };
  });
  const vp = new THREE.Matrix4(),
    frustum = new THREE.Frustum();
  Object.assign(tiers.uniforms, {
    nearStands: { value: false },
    solar: { value: new THREE.Matrix4() },
    seatDepth: { value: null },
  });
  let loading = false,
    close;
  async function loadStands() {
    loading = true;
    const [{ standsView }, portraits] = await Promise.all([
      import("./stands-view.js"),
      new THREE.TextureLoader().loadAsync(new URL("./assets/arena/portraits.webp", import.meta.url).href),
    ]);
    portraits.flipY = false;
    portraits.colorSpace = THREE.SRGBColorSpace;
    close = standsView(group, people, motionUniforms, detailed, lights, tiers, portraits, stats, targetX);
  }
  scene.onBeforeRender = (renderer, _, camera) => {
    if (camera.userData.viewingCrowd && !loading)
      loadStands().catch((e) => console.warn("Stands using arena mesh", e));
    hall.visible = !(close && camera.userData.viewingCrowd);
    stats.draws = 0;
    if (close) {
      close.hall.visible = !hall.visible;
      if (!hall.visible) {
        close.render(renderer, camera);
        for (const mesh of close.hall.children) if (mesh.visible) stats.draws++;
        return;
      }
    }
    tiers.uniforms.nearStands.value = false;
    vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(vp);
    stats.visible = 0;
    for (const { mesh, bounds } of blocks) {
      mesh.visible = frustum.intersectsBox(bounds);
      if (mesh.visible) {
        stats.visible += mesh.count;
        stats.draws++;
      }
    }
    stats.lod[0] = stats.visible;
    stats.lod[1] = stats.lod[2] = 0;
    stats.triangles = (stats.visible * geometry.index.count) / 3;
  };
  return { stats, targetX, update: motion.update, occlusion: footShadows(people) };
}
