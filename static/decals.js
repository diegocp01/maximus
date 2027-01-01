import * as THREE from "three";

// Bounded circular buffers. Paint, age and fade all impressions of the same
// kind in one draw. Only a new mark or a round reset uploads instance data.
export function createDecals(root, floorY, maps, bed) {
  const time = { value: 0 };
  const transform = new THREE.Object3D();
  const batches = {};
  function batch(kind, capacity, color, height) {
    const geometry = new THREE.PlaneGeometry(1, 1);
    const timing = new THREE.InstancedBufferAttribute(new Float32Array(3 * capacity), 3);
    geometry.setAttribute("timing", timing);
    const mat = new THREE.ShaderMaterial({
      uniforms: { time, map: { value: maps[kind] }, tint: { value: new THREE.Color(color) } },
      transparent: true,
      depthWrite: false,
      vertexShader: `
        attribute vec3 timing;
        varying vec2 tex;
        varying float alpha;
        uniform float time;
        void main(){
          tex=uv;
          float age=(time-timing.x)/timing.y;
          float wet=timing.y>100. ? 1.:0.;
          float spread = 1.+.065*smoothstep(0.,.7,time-timing.x);
          alpha=step(0.,age)*timing.z*(1.-smoothstep(.16,1.,age));
          alpha*=1.-wet*.24*smoothstep(0.,22.,time-timing.x);
          gl_Position=projectionMatrix * modelViewMatrix * instanceMatrix * vec4(spread*position,1.);
        }`,
      fragmentShader: `
        uniform sampler2D map;
        uniform vec3 tint;
        varying vec2 tex;
        varying float alpha;
        void main(){
          vec4 mark=texture2D(map,tex);
          gl_FragColor=vec4(mark.rgb*tint,mark.a*alpha);
        }`,
    });
    const mesh = new THREE.InstancedMesh(geometry, mat, capacity);
    mesh.name = kind;
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.renderOrder = -90 + height;
    root.add(mesh);
    batches[kind] = { capacity, mesh, timing, height, cursor: 0 };
  }
  batch("footprint", 72, 0x503222, 1);
  batch("impact", 32, 0x452c16, 2);
  batch("scuff", 52, 0x522d15, 3);
  batch("splash", 64, 0xffb6a1, 4);
  batch("drop", 140, 0xffa791, 5);
  function place(kind, x, z, angle, width, length, opacity, duration) {
    const b = batches[kind];
    const index = b.cursor++ % b.capacity;
    transform.position.set(x, floorY + 0.003 + b.height * 0.0007, z);
    transform.rotation.set(-Math.PI / 2, 0, angle);
    transform.scale.set(width, length, 1);
    transform.updateMatrix();
    b.mesh.setMatrixAt(index, transform.matrix);
    b.mesh.count = Math.min(b.cursor, b.capacity);
    b.timing.setXYZ(index, time.value, duration, opacity);
    b.timing.needsUpdate = b.mesh.instanceMatrix.needsUpdate = true;
  }
  function sand(x, z, facing, kind = "footprint", strength = 1, lateral = 0, turnout = 0) {
    if (kind === "landing") kind = "impact";
    const turn = turnout + (Math.random() - 0.5) * 0.18;
    const angle = (-facing * Math.PI) / 2 - facing * turn;
    bed.press(x, z + lateral, facing, kind, strength, turn);
    const size = 0.83 + strength * 0.22 + Math.random() * 0.06;
    const width = kind === "footprint" ? 0.44 : 1.16;
    const length = kind === "footprint" ? 0.93 : kind === "impact" ? 0.85 : 0.5;
    place(kind, x, z + lateral, angle, size * width, size * length, 0.17 + strength * 0.12, 31);
  }
  function drop(x, z) {
    const size = 0.072 + 0.21 * Math.random();
    place("drop", x, z, Math.random() * 6.28, size, size * 0.81, 0.76, 1e6);
  }
  function splash(x, z, dir, yaw) {
    for (let i = 0; i < 6; i++) {
      const d = Math.random();
      place(
        "splash",
        x + dir * (0.14 + d) * Math.cos(yaw) + (Math.random() - 0.5) * 0.36,
        z - dir * (0.14 + d) * Math.sin(yaw) + (Math.random() - 0.5) * (0.28 + d * 0.51),
        yaw - dir * 1.57 + (Math.random() - 0.5) * 1.2,
        1.13 - 0.75 * d,
        0.72 - 0.52 * d,
        0.82,
        1e6,
      );
    }
  }
  return {
    clock: time,
    sand,
    drop,
    splash,
    advance(dt) {
      time.value += dt;
    },
    reset() {
      bed.reset();
      time.value = 0;
      for (const b of Object.values(batches)) b.mesh.count = b.cursor = 0;
    },
  };
}
