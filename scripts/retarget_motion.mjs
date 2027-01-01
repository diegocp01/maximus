// Rebuild with the two Voyager motion exports listed in static/assets/fighters/MOTION.md.
import { readFile, writeFile } from "node:fs/promises";
import { AnimationMixer, Euler, LoopOnce, Quaternion, Vector3 } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

const source = process.argv[2] || "output/combat/source/assets";
const loader = new GLTFLoader().register((parser) => ({
  name: "rigOnly",
  beforeRoot() {
    // Read just the skeleton and animation. The mannequin has its own mesh and textures.
    for (const node of parser.json.nodes) {
      delete node.mesh;
      delete node.skin;
    }
  },
}));

async function retarget(id, walk) {
  const base = `${source}/vy.motion.${id}@1/${id}`;
  const glb = await readFile(base + ".glb");
  const {
    scene,
    animations: [clip],
  } = await loader.parseAsync(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength), "");
  const { frames } = JSON.parse(await readFile(base + ".trajectory.json", "utf8"));
  const mixer = new AnimationMixer(scene);
  const action = mixer.clipAction(clip).setLoop(LoopOnce, 1);
  action.clampWhenFinished = true;
  action.play();

  const position = (name) => scene.getObjectByName(name).getWorldPosition(new Vector3());
  const rotation = (name) => scene.getObjectByName(name).getWorldQuaternion(new Quaternion());
  const angles = (q) => new Euler().setFromQuaternion(q, "YXZ");
  const samples = [],
    clearance = [];
  // Collapse the mannequin's three vertebrae into a single chest articulation.
  // Preserve the neck relative to the chest so a turn doesn't get counted twice.
  const count = Math.round(clip.duration * 24);
  for (let i = 0; i < count; i++) {
    mixer.setTime((clip.duration * i) / count);
    const hip = rotation("Hips"),
      spine = rotation("Spine2");
    const pelvis = angles(hip);
    const chest = angles(hip.invert().multiply(spine));
    const head = angles(spine.invert().multiply(rotation("Head")));
    const drift = (frames.at(-1).translation_blender_m[0] * i) / count;
    const sway = frames[i].translation_blender_m[0] - drift;
    samples.push([
      position("Hips").y,
      sway,
      pelvis.y,
      pelvis.z,
      chest.x,
      chest.y,
      chest.z,
      head.x,
      head.y,
      head.z,
    ]);
    if (walk) clearance.push(position(i < count / 2 ? "RightFoot" : "LeftFoot").y);
  }
  // Remove the source actor's posture, preserving just the movement about
  // rest. Store offsets in millimetres and milliradians, one row per frame.
  const mean = samples[0].map((_, k) => samples.reduce((sum, row) => sum + row[k], 0) / count);
  const data = samples.map((row) => row.map((x, i) => Math.round((x - mean[i]) * 1000)));
  if (walk) {
    // Rebase each swing independently to contact, retaining asymmetric lift.
    for (const first of [0, count / 2]) {
      const length = count / 2;
      const y = clearance.slice(first, first + length);
      const arc = y.map((v, i) => Math.max(0, v - y[0] - ((y.at(-1) - y[0]) * i) / (length - 1)));
      arc.forEach((v, i) => data[first + i].push(Math.round((1000 * v) / Math.max(...arc))));
    }
  }
  return data;
}
const idle = await retarget("idle-relaxed", false);
const gait = await retarget("crouch-walk-100style", true);
const rows = (data) => data.map((row) => "  " + JSON.stringify(row)).join(",\n");
await writeFile(
  new URL("../static/assets/fighters/motion.js", import.meta.url),
  `// 100STYLE © Ian Mason, Sebastian Starke, Taku Komura. CC BY 4.0. See MOTION.md.
// Adapted from Voyager's 24 Hz retargets by scripts/retarget_motion.mjs.
// Rise, sway, hip yaw/roll, chest XYZ, neck XYZ, optional ankle lift × 1000.
export const idle = [\n${rows(idle)}\n];\nexport const gait = [\n${rows(gait)}\n];\n`,
);
