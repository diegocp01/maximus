// Rebuild from CMU swordplay trials 7, 8 and 9, as described in MOTION.md.
import { readFile, writeFile } from "node:fs/promises";
import { AnimationMixer, LoopOnce, Vector3 } from "three";
import { BVHLoader } from "three/addons/loaders/BVHLoader.js";

const source = process.argv[2] || "output/combat/cmu";
const loader = new BVHLoader();
async function cut(take, start, hit, release) {
  const { skeleton, clip } = loader.parse(await readFile(source + "/02_0" + take + ".bvh", "utf8"));
  const root = skeleton.bones[0];
  const mixer = new AnimationMixer(root);
  const action = mixer.clipAction(clip).setLoop(LoopOnce, 1);
  action.clampWhenFinished = true;
  action.play();
  const at = (frame) => mixer.setTime(frame * clip.tracks[0].times[1]);
  const bone = (name) => root.getObjectByName(name).getWorldPosition(new Vector3());
  at(hit);
  const reach = bone("rhand").sub(bone("rhumerus")).setY(0).normalize();
  const across = new Vector3(reach.z, 0, -reach.x);
  const armLength = bone("rhumerus").distanceTo(bone("rradius")) + bone("rradius").distanceTo(bone("rhand"));
  const shoulderAxis = () => bone("lhumerus").sub(bone("rhumerus")).setY(0).normalize();
  const neutral = shoulderAxis();
  const rise = root.position.y;
  const poses = [];
  // Keep 12 intervals on either side of the cut. The game retimes those
  // independently to the windup and recovery duration of the live attack.
  for (let i = -12; i <= 12; i++) {
    at(hit + ((i < 0 ? hit - start : release - hit) * i) / 12);
    const shoulder = bone("rhumerus");
    const hand = bone("rhand").sub(shoulder).divideScalar(armLength);
    const elbow = bone("rradius").sub(shoulder).normalize();
    const torso = bone("lowerneck").sub(root.position).normalize();
    const facing = shoulderAxis();
    poses.push(
      [
        hand.dot(reach),
        hand.y,
        hand.dot(across),
        elbow.y,
        torso.dot(reach),
        Math.atan2(neutral.z * facing.x - neutral.x * facing.z, neutral.dot(facing)),
        (root.position.y - rise) / armLength,
      ].map((v) => Math.round(1000 * v)),
    );
  }
  return poses;
}
const clips = [await cut(7, 55, 144, 195), await cut(8, 145, 212, 264), await cut(9, 190, 242, 294)];
const rows = clips.map((clip) => "  [\n" + clip.map((p) => "    " + JSON.stringify(p)).join(",\n") + "\n  ]");
await writeFile(
  new URL("../static/assets/fighters/swordplay.js", import.meta.url),
  "// Adapted CMU swordplay. See MOTION.md and scripts/retarget_sword.mjs.\n" +
    "// Reach, lift, sweep, elbow height, lean, twist and rise x 1000. Contact at sample 12.\n" +
    "export const cuts = [\n" +
    rows.join(",\n") +
    "\n];\n",
);
