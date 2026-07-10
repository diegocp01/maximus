import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import * as THREE from "three";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, "..");
const fightersDir = path.join(projectRoot, "static", "assets", "fighters");
const propsDir = path.join(projectRoot, "static", "assets", "props");

globalThis.FileReader = class FileReader {
  constructor() {
    this.result = null;
    this.onloadend = null;
  }

  async readAsArrayBuffer(blob) {
    this.result = await blob.arrayBuffer();
    if (typeof this.onloadend === "function") {
      this.onloadend();
    }
  }

  async readAsDataURL(blob) {
    const buffer = Buffer.from(await blob.arrayBuffer());
    const mime = blob.type || "application/octet-stream";
    this.result = `data:${mime};base64,${buffer.toString("base64")}`;
    if (typeof this.onloadend === "function") {
      this.onloadend();
    }
  }
};

function setShadowFlags(root) {
  root.traverse((child) => {
    if (child.isMesh) {
      child.castShadow = true;
      child.receiveShadow = true;
    }
  });
}

function exportScene(scene, animations = []) {
  return new Promise((resolve, reject) => {
    const exporter = new GLTFExporter();
    exporter.parse(
      scene,
      (result) => resolve(result),
      reject,
      {
        binary: false,
        includeCustomExtensions: false,
        animations,
      },
    );
  });
}

function createNamedMaterial(type, options, name) {
  const material = new THREE[type](options);
  material.name = name;
  return material;
}

function quaternionTrack(name, times, eulers) {
  const quaternion = new THREE.Quaternion();
  const values = [];
  for (const [x, y, z] of eulers) {
    quaternion.setFromEuler(new THREE.Euler(x, y, z));
    values.push(quaternion.x, quaternion.y, quaternion.z, quaternion.w);
  }
  return new THREE.QuaternionKeyframeTrack(`${name}.quaternion`, times, values);
}

function vectorTrack(name, times, vectors) {
  const values = [];
  for (const [x, y, z] of vectors) {
    values.push(x, y, z);
  }
  return new THREE.VectorKeyframeTrack(`${name}.position`, times, values);
}

// ---------------------------------------------------------------------------
// Combat stance: the rig's home pose. Every clip keys absolute values around
// these eulers so cross-fades always resolve back to a grounded guard.
// Orientation: +x faces the opponent, +z faces the camera after the root yaw.
// ---------------------------------------------------------------------------
const STANCE = {
  pelvisRig: [0, 0.05, 0],
  spineRig: [0.03, 0.22, -0.05],
  neckRig: [0.04, 0.32, 0],
  swordArm: [0.42, 0, 0.3],
  swordElbow: [0, 0, 1.45],
  shieldArm: [0.25, 0.55, -0.15],
  shieldElbow: [-1.25, 0, 0],
  leftLeg: [0.03, 0, -0.13],
  leftKnee: [0.15, 0, 0],
  leftFoot: [-0.05, 0, 0.02],
  rightLeg: [-0.03, 0, 0.15],
  rightKnee: [0.13, 0, 0],
  rightFoot: [-0.03, 0, -0.02],
  crest: [0, 0, 0],
};

// Builds a clip from sparse per-node overrides. Nodes that a clip does not
// animate still get a constant stance key so blending never leaves a limb
// stranded in a previous clip's final pose (e.g. after a KO -> restart).
function buildClip(name, duration, overrides, { torsoPosition = null, torsoEuler = null } = {}) {
  const tracks = [];

  for (const [node, stanceEuler] of Object.entries(STANCE)) {
    const override = overrides[node];
    if (override) {
      tracks.push(quaternionTrack(node, override.times, override.eulers));
    } else {
      tracks.push(quaternionTrack(node, [0], [stanceEuler]));
    }
  }

  if (torsoPosition) {
    tracks.push(vectorTrack("torso", torsoPosition.times, torsoPosition.vectors));
  } else {
    tracks.push(vectorTrack("torso", [0], [[0, 0, 0]]));
  }

  if (torsoEuler) {
    tracks.push(quaternionTrack("torso", torsoEuler.times, torsoEuler.eulers));
  } else {
    tracks.push(quaternionTrack("torso", [0], [[0, 0, 0]]));
  }

  return new THREE.AnimationClip(name, duration, tracks);
}

function createFighterClips() {
  const clips = [];

  // -- idle: weight shifts, breathing, sword tip drawing slow circles --------
  const idleT = [0, 0.24, 0.48, 0.72, 0.95, 1.19, 1.43, 1.66, 1.9];
  clips.push(
    buildClip(
      "idle",
      1.9,
      {
        spineRig: {
          times: idleT,
          eulers: [
            [0.03, 0.22, -0.05],
            [0.045, 0.235, -0.038],
            [0.055, 0.245, -0.03],
            [0.045, 0.235, -0.045],
            [0.03, 0.215, -0.06],
            [0.018, 0.2, -0.07],
            [0.012, 0.205, -0.062],
            [0.02, 0.215, -0.052],
            [0.03, 0.22, -0.05],
          ],
        },
        pelvisRig: {
          times: idleT,
          eulers: [
            [0, 0.05, 0],
            [0, 0.06, 0.012],
            [0, 0.07, 0.02],
            [0, 0.06, 0.012],
            [0, 0.05, 0],
            [0, 0.04, -0.012],
            [0, 0.035, -0.018],
            [0, 0.04, -0.01],
            [0, 0.05, 0],
          ],
        },
        neckRig: {
          times: idleT,
          eulers: [
            [0.04, 0.32, 0],
            [0.035, 0.36, 0.01],
            [0.03, 0.39, 0.015],
            [0.035, 0.37, 0.01],
            [0.045, 0.3, 0],
            [0.05, 0.26, -0.012],
            [0.05, 0.25, -0.015],
            [0.045, 0.28, -0.008],
            [0.04, 0.32, 0],
          ],
        },
        swordArm: {
          times: idleT,
          eulers: [
            [0.42, 0, 0.3],
            [0.44, 0.015, 0.315],
            [0.46, 0.03, 0.33],
            [0.44, 0.02, 0.32],
            [0.41, 0, 0.3],
            [0.39, -0.015, 0.285],
            [0.38, -0.02, 0.28],
            [0.4, -0.01, 0.29],
            [0.42, 0, 0.3],
          ],
        },
        swordElbow: {
          times: idleT,
          eulers: [
            [0, 0, 1.45],
            [0.02, 0.025, 1.5],
            [0.035, 0.045, 1.53],
            [0.025, 0.03, 1.5],
            [0, 0, 1.45],
            [-0.02, -0.02, 1.41],
            [-0.03, -0.03, 1.39],
            [-0.015, -0.015, 1.42],
            [0, 0, 1.45],
          ],
        },
        shieldArm: {
          times: idleT,
          eulers: [
            [0.25, 0.55, -0.15],
            [0.26, 0.56, -0.142],
            [0.275, 0.575, -0.135],
            [0.265, 0.565, -0.142],
            [0.25, 0.55, -0.152],
            [0.24, 0.535, -0.16],
            [0.235, 0.53, -0.165],
            [0.243, 0.54, -0.158],
            [0.25, 0.55, -0.15],
          ],
        },
        shieldElbow: {
          times: idleT,
          eulers: [
            [-1.25, 0, 0],
            [-1.27, 0, 0.01],
            [-1.29, 0, 0.018],
            [-1.27, 0, 0.01],
            [-1.25, 0, 0],
            [-1.23, 0, -0.01],
            [-1.22, 0, -0.014],
            [-1.235, 0, -0.008],
            [-1.25, 0, 0],
          ],
        },
        leftKnee: {
          times: idleT,
          eulers: [
            [0.15, 0, 0],
            [0.16, 0, 0],
            [0.175, 0, 0],
            [0.165, 0, 0],
            [0.15, 0, 0],
            [0.14, 0, 0],
            [0.135, 0, 0],
            [0.142, 0, 0],
            [0.15, 0, 0],
          ],
        },
        rightKnee: {
          times: idleT,
          eulers: [
            [0.13, 0, 0],
            [0.122, 0, 0],
            [0.115, 0, 0],
            [0.122, 0, 0],
            [0.13, 0, 0],
            [0.14, 0, 0],
            [0.146, 0, 0],
            [0.138, 0, 0],
            [0.13, 0, 0],
          ],
        },
        crest: {
          times: idleT,
          eulers: [
            [0, 0, 0.02],
            [0.012, 0, -0.01],
            [0.02, 0, -0.025],
            [0.01, 0, -0.012],
            [-0.005, 0, 0.008],
            [-0.015, 0, 0.022],
            [-0.01, 0, 0.025],
            [-0.002, 0, 0.015],
            [0, 0, 0.02],
          ],
        },
      },
      {
        torsoPosition: {
          times: idleT,
          vectors: [
            [0, 0, 0],
            [0.014, 0.008, 0.004],
            [0.026, 0.012, 0.007],
            [0.016, 0.008, 0.004],
            [0, 0, 0],
            [-0.016, 0.006, -0.004],
            [-0.026, 0.01, -0.007],
            [-0.014, 0.005, -0.004],
            [0, 0, 0],
          ],
        },
      },
    ),
  );

  // -- locomotion: a 2-step guard advance with knee flexion and ankle roll ---
  const locoT = [0, 0.12, 0.24, 0.36, 0.48, 0.6, 0.72, 0.84, 0.96];
  clips.push(
    buildClip(
      "locomotion",
      0.96,
      {
        leftLeg: {
          times: locoT,
          eulers: [
            [0.4, 0, -0.13],
            [0.22, 0, -0.12],
            [0.02, 0, -0.13],
            [-0.18, 0, -0.14],
            [-0.34, 0, -0.13],
            [-0.18, 0.02, -0.11],
            [0.1, 0.03, -0.1],
            [0.34, 0.02, -0.11],
            [0.4, 0, -0.13],
          ],
        },
        leftKnee: {
          times: locoT,
          eulers: [
            [0.1, 0, 0],
            [0.12, 0, 0],
            [0.16, 0, 0],
            [0.3, 0, 0],
            [0.52, 0, 0],
            [0.78, 0, 0],
            [0.62, 0, 0],
            [0.24, 0, 0],
            [0.1, 0, 0],
          ],
        },
        leftFoot: {
          times: locoT,
          eulers: [
            [-0.24, 0, 0.02],
            [-0.06, 0, 0.02],
            [0.02, 0, 0.02],
            [0.18, 0, 0.02],
            [0.38, 0, 0.02],
            [0.1, 0, 0.02],
            [-0.12, 0, 0.02],
            [-0.22, 0, 0.02],
            [-0.24, 0, 0.02],
          ],
        },
        rightLeg: {
          times: locoT,
          eulers: [
            [-0.34, 0, 0.15],
            [-0.18, -0.02, 0.13],
            [0.1, -0.03, 0.12],
            [0.34, -0.02, 0.13],
            [0.4, 0, 0.15],
            [0.22, 0, 0.14],
            [0.02, 0, 0.15],
            [-0.18, 0, 0.16],
            [-0.34, 0, 0.15],
          ],
        },
        rightKnee: {
          times: locoT,
          eulers: [
            [0.52, 0, 0],
            [0.78, 0, 0],
            [0.62, 0, 0],
            [0.24, 0, 0],
            [0.1, 0, 0],
            [0.12, 0, 0],
            [0.16, 0, 0],
            [0.3, 0, 0],
            [0.52, 0, 0],
          ],
        },
        rightFoot: {
          times: locoT,
          eulers: [
            [0.38, 0, -0.02],
            [0.1, 0, -0.02],
            [-0.12, 0, -0.02],
            [-0.22, 0, -0.02],
            [-0.24, 0, -0.02],
            [-0.06, 0, -0.02],
            [0.02, 0, -0.02],
            [0.18, 0, -0.02],
            [0.38, 0, -0.02],
          ],
        },
        pelvisRig: {
          times: locoT,
          eulers: [
            [0, 0.13, -0.025],
            [0, 0.1, -0.035],
            [0, 0.05, -0.02],
            [0, 0, 0.012],
            [0, -0.04, 0.025],
            [0, -0.01, 0.035],
            [0, 0.05, 0.02],
            [0, 0.1, -0.012],
            [0, 0.13, -0.025],
          ],
        },
        spineRig: {
          times: locoT,
          eulers: [
            [0.06, 0.17, -0.06],
            [0.075, 0.19, -0.045],
            [0.06, 0.23, -0.05],
            [0.05, 0.26, -0.06],
            [0.06, 0.28, -0.05],
            [0.075, 0.25, -0.062],
            [0.06, 0.22, -0.055],
            [0.05, 0.19, -0.048],
            [0.06, 0.17, -0.06],
          ],
        },
        neckRig: {
          times: locoT,
          eulers: [
            [0.05, 0.36, 0],
            [0.06, 0.34, 0.008],
            [0.05, 0.31, 0],
            [0.04, 0.29, -0.008],
            [0.05, 0.28, 0],
            [0.06, 0.3, 0.008],
            [0.05, 0.33, 0],
            [0.04, 0.35, -0.008],
            [0.05, 0.36, 0],
          ],
        },
        swordArm: {
          times: locoT,
          eulers: [
            [0.47, 0.02, 0.3],
            [0.44, 0.01, 0.31],
            [0.4, -0.01, 0.3],
            [0.37, -0.02, 0.29],
            [0.38, -0.01, 0.3],
            [0.41, 0, 0.31],
            [0.44, 0.01, 0.3],
            [0.46, 0.02, 0.29],
            [0.47, 0.02, 0.3],
          ],
        },
        swordElbow: {
          times: locoT,
          eulers: [
            [0, 0, 1.5],
            [0.01, 0, 1.46],
            [0.02, 0, 1.42],
            [0.01, 0, 1.4],
            [0, 0, 1.42],
            [-0.01, 0, 1.46],
            [-0.02, 0, 1.49],
            [-0.01, 0, 1.51],
            [0, 0, 1.5],
          ],
        },
        shieldArm: {
          times: locoT,
          eulers: [
            [0.27, 0.55, -0.14],
            [0.25, 0.56, -0.15],
            [0.23, 0.57, -0.16],
            [0.24, 0.56, -0.15],
            [0.27, 0.55, -0.14],
            [0.25, 0.54, -0.15],
            [0.23, 0.55, -0.16],
            [0.25, 0.56, -0.15],
            [0.27, 0.55, -0.14],
          ],
        },
      },
      {
        torsoPosition: {
          times: locoT,
          vectors: [
            [0.03, -0.04, 0],
            [0.02, 0.01, 0.008],
            [0, 0.03, 0.012],
            [-0.02, 0, 0.008],
            [-0.03, -0.04, 0],
            [-0.02, 0.01, -0.008],
            [0, 0.03, -0.012],
            [0.02, 0, -0.008],
            [0.03, -0.04, 0],
          ],
        },
      },
    ),
  );

  // -- punch: gladius thrust. Hips lead, spine uncoils, elbow extends late, --
  // -- lead leg lunges, then everything settles back to guard. --------------
  const punchT = [0, 0.1, 0.18, 0.24, 0.3, 0.38, 0.5];
  clips.push(
    buildClip(
      "punch",
      0.5,
      {
        pelvisRig: {
          times: punchT,
          eulers: [
            [0, 0.05, 0],
            [0, 0.16, 0.01],
            [0, 0.13, 0.012],
            [0, -0.1, -0.01],
            [0, -0.16, -0.02],
            [0, -0.1, -0.012],
            [0, 0.05, 0],
          ],
        },
        spineRig: {
          times: punchT,
          eulers: [
            [0.03, 0.22, -0.05],
            [-0.03, 0.42, -0.02],
            [-0.05, 0.54, 0.02],
            [0.07, 0.08, -0.13],
            [0.11, -0.18, -0.17],
            [0.07, -0.08, -0.11],
            [0.03, 0.22, -0.05],
          ],
        },
        neckRig: {
          times: punchT,
          eulers: [
            [0.04, 0.32, 0],
            [0.03, 0.44, -0.01],
            [0.02, 0.52, -0.02],
            [0.05, 0.28, 0.01],
            [0.08, 0.18, 0.02],
            [0.06, 0.24, 0.01],
            [0.04, 0.32, 0],
          ],
        },
        swordArm: {
          times: punchT,
          eulers: [
            [0.42, 0, 0.3],
            [0.62, -0.08, 0.42],
            [0.72, -0.12, 0.48],
            [0.18, 0.08, 0.95],
            [0.02, 0.12, 1.2],
            [0.05, 0.1, 1.05],
            [0.42, 0, 0.3],
          ],
        },
        swordElbow: {
          times: punchT,
          eulers: [
            [0, 0, 1.45],
            [0.02, 0.02, 1.78],
            [0.03, 0.03, 1.92],
            [-0.04, -0.02, 0.7],
            [-0.08, -0.04, 0.16],
            [-0.04, -0.02, 0.34],
            [0, 0, 1.45],
          ],
        },
        shieldArm: {
          times: punchT,
          eulers: [
            [0.25, 0.55, -0.15],
            [0.3, 0.5, -0.2],
            [0.33, 0.47, -0.23],
            [0.35, 0.42, -0.1],
            [0.36, 0.4, -0.05],
            [0.32, 0.46, -0.1],
            [0.25, 0.55, -0.15],
          ],
        },
        shieldElbow: {
          times: punchT,
          eulers: [
            [-1.25, 0, 0],
            [-1.3, 0, 0],
            [-1.33, 0, 0],
            [-1.2, 0, 0],
            [-1.14, 0, 0],
            [-1.18, 0, 0],
            [-1.25, 0, 0],
          ],
        },
        rightLeg: {
          times: punchT,
          eulers: [
            [-0.03, 0, 0.15],
            [-0.05, 0, 0.1],
            [-0.06, 0, 0.08],
            [-0.02, 0, 0.28],
            [0, 0, 0.36],
            [-0.01, 0, 0.3],
            [-0.03, 0, 0.15],
          ],
        },
        rightKnee: {
          times: punchT,
          eulers: [
            [0.13, 0, 0],
            [0.11, 0, 0],
            [0.1, 0, 0],
            [0.32, 0, 0],
            [0.44, 0, 0],
            [0.34, 0, 0],
            [0.13, 0, 0],
          ],
        },
        rightFoot: {
          times: punchT,
          eulers: [
            [-0.03, 0, -0.02],
            [-0.02, 0, -0.02],
            [-0.02, 0, -0.02],
            [-0.12, 0, -0.02],
            [-0.18, 0, -0.02],
            [-0.13, 0, -0.02],
            [-0.03, 0, -0.02],
          ],
        },
        leftLeg: {
          times: punchT,
          eulers: [
            [0.03, 0, -0.13],
            [0.05, 0, -0.1],
            [0.06, 0, -0.09],
            [0.02, 0, -0.22],
            [0, 0, -0.28],
            [0.01, 0, -0.24],
            [0.03, 0, -0.13],
          ],
        },
        leftKnee: {
          times: punchT,
          eulers: [
            [0.15, 0, 0],
            [0.22, 0, 0],
            [0.26, 0, 0],
            [0.1, 0, 0],
            [0.05, 0, 0],
            [0.08, 0, 0],
            [0.15, 0, 0],
          ],
        },
        leftFoot: {
          times: punchT,
          eulers: [
            [-0.05, 0, 0.02],
            [-0.08, 0, 0.02],
            [-0.1, 0, 0.02],
            [0.18, 0, 0.02],
            [0.3, 0, 0.02],
            [0.22, 0, 0.02],
            [-0.05, 0, 0.02],
          ],
        },
      },
      {
        torsoPosition: {
          times: punchT,
          vectors: [
            [0, 0, 0],
            [-0.07, -0.02, -0.01],
            [-0.11, -0.035, -0.015],
            [0.15, -0.07, 0.01],
            [0.26, -0.095, 0.02],
            [0.18, -0.06, 0.012],
            [0, 0, 0],
          ],
        },
      },
    ),
  );

  // -- slash: overhead cut. Arm chambers high above the helmet, then the ----
  // -- whole body drops into a diagonal chop with the elbow extending late. --
  const slashT = [0, 0.1, 0.18, 0.24, 0.3, 0.38, 0.5];
  clips.push(
    buildClip(
      "slash",
      0.5,
      {
        pelvisRig: {
          times: slashT,
          eulers: [
            [0, 0.05, 0],
            [0, 0.14, 0.012],
            [0, 0.12, 0.015],
            [0, -0.08, -0.012],
            [0, -0.14, -0.02],
            [0, -0.09, -0.012],
            [0, 0.05, 0],
          ],
        },
        spineRig: {
          times: slashT,
          eulers: [
            [0.03, 0.22, -0.05],
            [-0.08, 0.4, -0.01],
            [-0.14, 0.5, 0.04],
            [0.1, 0.05, -0.12],
            [0.18, -0.12, -0.15],
            [0.1, -0.05, -0.1],
            [0.03, 0.22, -0.05],
          ],
        },
        neckRig: {
          times: slashT,
          eulers: [
            [0.04, 0.32, 0],
            [-0.04, 0.44, -0.01],
            [-0.08, 0.5, -0.02],
            [0.1, 0.26, 0.01],
            [0.16, 0.18, 0.02],
            [0.1, 0.24, 0.01],
            [0.04, 0.32, 0],
          ],
        },
        swordArm: {
          times: slashT,
          eulers: [
            [0.42, 0, 0.3],
            [0.05, -0.06, 1.15],
            [-0.18, -0.12, 2.0],
            [0.02, 0.06, 1.45],
            [0.26, 0.1, 0.72],
            [0.32, 0.08, 0.58],
            [0.42, 0, 0.3],
          ],
        },
        swordElbow: {
          times: slashT,
          eulers: [
            [0, 0, 1.45],
            [0.02, 0.02, 1.72],
            [0.04, 0.04, 1.95],
            [-0.03, -0.02, 0.85],
            [-0.07, -0.04, 0.18],
            [-0.04, -0.02, 0.32],
            [0, 0, 1.45],
          ],
        },
        shieldArm: {
          times: slashT,
          eulers: [
            [0.25, 0.55, -0.15],
            [0.32, 0.48, -0.26],
            [0.36, 0.44, -0.32],
            [0.34, 0.42, -0.12],
            [0.35, 0.4, -0.06],
            [0.3, 0.47, -0.1],
            [0.25, 0.55, -0.15],
          ],
        },
        rightLeg: {
          times: slashT,
          eulers: [
            [-0.03, 0, 0.15],
            [-0.06, 0, 0.1],
            [-0.07, 0, 0.08],
            [-0.02, 0, 0.3],
            [0, 0, 0.38],
            [-0.01, 0, 0.3],
            [-0.03, 0, 0.15],
          ],
        },
        rightKnee: {
          times: slashT,
          eulers: [
            [0.13, 0, 0],
            [0.1, 0, 0],
            [0.09, 0, 0],
            [0.34, 0, 0],
            [0.46, 0, 0],
            [0.35, 0, 0],
            [0.13, 0, 0],
          ],
        },
        leftLeg: {
          times: slashT,
          eulers: [
            [0.03, 0, -0.13],
            [0.05, 0, -0.1],
            [0.06, 0, -0.09],
            [0.01, 0, -0.24],
            [-0.01, 0, -0.3],
            [0, 0, -0.25],
            [0.03, 0, -0.13],
          ],
        },
        leftKnee: {
          times: slashT,
          eulers: [
            [0.15, 0, 0],
            [0.24, 0, 0],
            [0.28, 0, 0],
            [0.08, 0, 0],
            [0.04, 0, 0],
            [0.07, 0, 0],
            [0.15, 0, 0],
          ],
        },
        leftFoot: {
          times: slashT,
          eulers: [
            [-0.05, 0, 0.02],
            [-0.1, 0, 0.02],
            [-0.12, 0, 0.02],
            [0.2, 0, 0.02],
            [0.32, 0, 0.02],
            [0.24, 0, 0.02],
            [-0.05, 0, 0.02],
          ],
        },
      },
      {
        torsoPosition: {
          times: slashT,
          vectors: [
            [0, 0, 0],
            [-0.05, 0.025, -0.01],
            [-0.09, 0.05, -0.015],
            [0.12, -0.07, 0.01],
            [0.2, -0.12, 0.018],
            [0.14, -0.08, 0.012],
            [0, 0, 0],
          ],
        },
      },
    ),
  );

  // -- victory: sword thrust skyward to the crowd, held with pumps -----------
  const victoryT = [0, 0.35, 0.7, 1.2, 1.65, 2.1, 2.6];
  clips.push(
    buildClip(
      "victory",
      2.6,
      {
        spineRig: {
          times: victoryT,
          eulers: [
            [0.03, 0.22, -0.05],
            [-0.06, 0.1, -0.02],
            [-0.1, 0.04, 0],
            [-0.08, 0.06, 0],
            [-0.11, 0.02, 0],
            [-0.08, 0.08, -0.01],
            [0.03, 0.22, -0.05],
          ],
        },
        neckRig: {
          times: victoryT,
          eulers: [
            [0.04, 0.32, 0],
            [-0.12, 0.16, 0],
            [-0.2, 0.08, 0],
            [-0.16, 0.12, 0.02],
            [-0.2, 0.06, -0.02],
            [-0.14, 0.14, 0],
            [0.04, 0.32, 0],
          ],
        },
        swordArm: {
          times: victoryT,
          eulers: [
            [0.42, 0, 0.3],
            [-0.1, 0.05, 1.7],
            [-0.22, 0.08, 2.5],
            [-0.18, 0.06, 2.34],
            [-0.24, 0.08, 2.52],
            [-0.16, 0.05, 2.3],
            [0.42, 0, 0.3],
          ],
        },
        swordElbow: {
          times: victoryT,
          eulers: [
            [0, 0, 1.45],
            [0, 0, 0.6],
            [0, 0, 0.15],
            [0, 0, 0.3],
            [0, 0, 0.12],
            [0, 0, 0.36],
            [0, 0, 1.45],
          ],
        },
        shieldArm: {
          times: victoryT,
          eulers: [
            [0.25, 0.55, -0.15],
            [0.16, 0.4, -0.4],
            [0.12, 0.32, -0.52],
            [0.14, 0.35, -0.48],
            [0.12, 0.3, -0.52],
            [0.15, 0.38, -0.46],
            [0.25, 0.55, -0.15],
          ],
        },
        shieldElbow: {
          times: victoryT,
          eulers: [
            [-1.25, 0, 0],
            [-0.95, 0, 0],
            [-0.75, 0, 0],
            [-0.82, 0, 0],
            [-0.75, 0, 0],
            [-0.85, 0, 0],
            [-1.25, 0, 0],
          ],
        },
        leftLeg: {
          times: victoryT,
          eulers: [
            [0.03, 0, -0.13],
            [0.02, 0, -0.2],
            [0.02, 0, -0.24],
            [0.02, 0, -0.22],
            [0.02, 0, -0.24],
            [0.02, 0, -0.22],
            [0.03, 0, -0.13],
          ],
        },
        rightLeg: {
          times: victoryT,
          eulers: [
            [-0.03, 0, 0.15],
            [-0.02, 0, 0.22],
            [-0.02, 0, 0.26],
            [-0.02, 0, 0.24],
            [-0.02, 0, 0.26],
            [-0.02, 0, 0.24],
            [-0.03, 0, 0.15],
          ],
        },
        crest: {
          times: victoryT,
          eulers: [
            [0, 0, 0],
            [0.02, 0, 0.02],
            [0.03, 0, -0.02],
            [0.02, 0, 0.02],
            [0.03, 0, -0.02],
            [0.02, 0, 0.01],
            [0, 0, 0],
          ],
        },
      },
      {
        torsoPosition: {
          times: victoryT,
          vectors: [
            [0, 0, 0],
            [0, 0.04, 0],
            [0, 0.07, 0],
            [0, 0.03, 0],
            [0, 0.075, 0],
            [0, 0.04, 0],
            [0, 0, 0],
          ],
        },
      },
    ),
  );

  // -- kick: kept for compatibility; a stomping shield-side knee drive -------
  const kickT = [0, 0.12, 0.26, 0.4, 0.55];
  clips.push(
    buildClip(
      "kick",
      0.55,
      {
        spineRig: {
          times: kickT,
          eulers: [
            [0.03, 0.22, -0.05],
            [-0.04, 0.3, -0.02],
            [0.12, 0.12, -0.12],
            [0.07, 0.18, -0.08],
            [0.03, 0.22, -0.05],
          ],
        },
        rightLeg: {
          times: kickT,
          eulers: [
            [-0.03, 0, 0.15],
            [-0.2, 0, 0.1],
            [0.1, 0, 0.5],
            [0, 0, 0.3],
            [-0.03, 0, 0.15],
          ],
        },
        rightKnee: {
          times: kickT,
          eulers: [
            [0.13, 0, 0],
            [0.85, 0, 0],
            [0.2, 0, 0],
            [0.3, 0, 0],
            [0.13, 0, 0],
          ],
        },
        leftKnee: {
          times: kickT,
          eulers: [
            [0.15, 0, 0],
            [0.3, 0, 0],
            [0.22, 0, 0],
            [0.18, 0, 0],
            [0.15, 0, 0],
          ],
        },
      },
      {
        torsoPosition: {
          times: kickT,
          vectors: [
            [0, 0, 0],
            [-0.05, -0.04, 0],
            [0.12, -0.05, 0],
            [0.05, -0.02, 0],
            [0, 0, 0],
          ],
        },
      },
    ),
  );

  // -- jump ------------------------------------------------------------------
  const jumpT = [0, 0.1, 0.22, 0.38, 0.55, 0.72];
  clips.push(
    buildClip(
      "jump",
      0.72,
      {
        leftKnee: {
          times: jumpT,
          eulers: [
            [0.15, 0, 0],
            [0.6, 0, 0],
            [0.2, 0, 0],
            [0.95, 0, 0],
            [0.45, 0, 0],
            [0.15, 0, 0],
          ],
        },
        rightKnee: {
          times: jumpT,
          eulers: [
            [0.13, 0, 0],
            [0.6, 0, 0],
            [0.2, 0, 0],
            [0.9, 0, 0],
            [0.42, 0, 0],
            [0.13, 0, 0],
          ],
        },
        leftLeg: {
          times: jumpT,
          eulers: [
            [0.03, 0, -0.13],
            [0.32, 0, -0.13],
            [-0.12, 0, -0.13],
            [0.55, 0, -0.13],
            [0.2, 0, -0.13],
            [0.03, 0, -0.13],
          ],
        },
        rightLeg: {
          times: jumpT,
          eulers: [
            [-0.03, 0, 0.15],
            [0.28, 0, 0.15],
            [-0.16, 0, 0.15],
            [0.5, 0, 0.15],
            [0.16, 0, 0.15],
            [-0.03, 0, 0.15],
          ],
        },
        spineRig: {
          times: jumpT,
          eulers: [
            [0.03, 0.22, -0.05],
            [0.18, 0.22, -0.05],
            [-0.08, 0.22, -0.05],
            [0.05, 0.22, -0.05],
            [0.1, 0.22, -0.05],
            [0.03, 0.22, -0.05],
          ],
        },
      },
      {
        torsoPosition: {
          times: jumpT,
          vectors: [
            [0, 0, 0],
            [0, -0.14, 0],
            [0, 0.05, 0],
            [0, 0.02, 0],
            [0, -0.08, 0],
            [0, 0, 0],
          ],
        },
      },
    ),
  );

  // -- hurt: head whip, twist away, rear leg catches the stagger -------------
  const hurtT = [0, 0.07, 0.16, 0.26, 0.34];
  clips.push(
    buildClip(
      "hurt",
      0.34,
      {
        neckRig: {
          times: hurtT,
          eulers: [
            [0.04, 0.32, 0],
            [-0.18, -0.05, 0.16],
            [-0.05, 0.05, 0.1],
            [0.02, 0.22, 0.03],
            [0.04, 0.32, 0],
          ],
        },
        spineRig: {
          times: hurtT,
          eulers: [
            [0.03, 0.22, -0.05],
            [-0.1, 0.42, 0.15],
            [-0.02, 0.36, 0.1],
            [0.04, 0.28, 0.02],
            [0.03, 0.22, -0.05],
          ],
        },
        pelvisRig: {
          times: hurtT,
          eulers: [
            [0, 0.05, 0],
            [0, 0.14, 0.03],
            [0, 0.1, 0.02],
            [0, 0.07, 0.005],
            [0, 0.05, 0],
          ],
        },
        swordArm: {
          times: hurtT,
          eulers: [
            [0.42, 0, 0.3],
            [0.6, 0, 0.55],
            [0.52, 0, 0.42],
            [0.46, 0, 0.34],
            [0.42, 0, 0.3],
          ],
        },
        swordElbow: {
          times: hurtT,
          eulers: [
            [0, 0, 1.45],
            [0, 0, 0.95],
            [0, 0, 1.15],
            [0, 0, 1.35],
            [0, 0, 1.45],
          ],
        },
        shieldArm: {
          times: hurtT,
          eulers: [
            [0.25, 0.55, -0.15],
            [0.1, 0.4, -0.5],
            [0.18, 0.46, -0.34],
            [0.22, 0.52, -0.2],
            [0.25, 0.55, -0.15],
          ],
        },
        leftLeg: {
          times: hurtT,
          eulers: [
            [0.03, 0, -0.13],
            [0.08, 0, -0.32],
            [0.05, 0, -0.26],
            [0.04, 0, -0.18],
            [0.03, 0, -0.13],
          ],
        },
        leftKnee: {
          times: hurtT,
          eulers: [
            [0.15, 0, 0],
            [0.34, 0, 0],
            [0.26, 0, 0],
            [0.2, 0, 0],
            [0.15, 0, 0],
          ],
        },
        rightLeg: {
          times: hurtT,
          eulers: [
            [-0.03, 0, 0.15],
            [0.04, 0, 0.02],
            [0.01, 0, 0.06],
            [-0.01, 0, 0.1],
            [-0.03, 0, 0.15],
          ],
        },
      },
      {
        torsoPosition: {
          times: hurtT,
          vectors: [
            [0, 0, 0],
            [-0.16, -0.03, 0.015],
            [-0.1, -0.05, 0.01],
            [-0.04, -0.02, 0.004],
            [0, 0, 0],
          ],
        },
      },
    ),
  );

  // -- block: shield sweeps across high, body crouches behind it -------------
  const blockT = [0, 0.1, 0.2, 0.32, 0.44];
  clips.push(
    buildClip(
      "block",
      0.44,
      {
        shieldArm: {
          times: blockT,
          eulers: [
            [0.25, 0.55, -0.15],
            [0.36, 0.74, 0.05],
            [0.44, 0.88, 0.2],
            [0.4, 0.8, 0.12],
            [0.25, 0.55, -0.15],
          ],
        },
        shieldElbow: {
          times: blockT,
          eulers: [
            [-1.25, 0, 0],
            [-1.36, 0.04, 0],
            [-1.44, 0.08, 0],
            [-1.4, 0.06, 0],
            [-1.25, 0, 0],
          ],
        },
        swordArm: {
          times: blockT,
          eulers: [
            [0.42, 0, 0.3],
            [0.52, -0.04, 0.34],
            [0.6, -0.06, 0.38],
            [0.56, -0.05, 0.36],
            [0.42, 0, 0.3],
          ],
        },
        swordElbow: {
          times: blockT,
          eulers: [
            [0, 0, 1.45],
            [0, 0, 1.6],
            [0, 0, 1.7],
            [0, 0, 1.64],
            [0, 0, 1.45],
          ],
        },
        spineRig: {
          times: blockT,
          eulers: [
            [0.03, 0.22, -0.05],
            [0.08, 0.27, -0.07],
            [0.12, 0.3, -0.09],
            [0.1, 0.28, -0.08],
            [0.03, 0.22, -0.05],
          ],
        },
        neckRig: {
          times: blockT,
          eulers: [
            [0.04, 0.32, 0],
            [0.1, 0.33, 0],
            [0.15, 0.34, 0],
            [0.12, 0.33, 0],
            [0.04, 0.32, 0],
          ],
        },
        leftKnee: {
          times: blockT,
          eulers: [
            [0.15, 0, 0],
            [0.28, 0, 0],
            [0.38, 0, 0],
            [0.33, 0, 0],
            [0.15, 0, 0],
          ],
        },
        rightKnee: {
          times: blockT,
          eulers: [
            [0.13, 0, 0],
            [0.26, 0, 0],
            [0.36, 0, 0],
            [0.31, 0, 0],
            [0.13, 0, 0],
          ],
        },
        leftLeg: {
          times: blockT,
          eulers: [
            [0.03, 0, -0.13],
            [0.04, 0, -0.17],
            [0.05, 0, -0.2],
            [0.045, 0, -0.18],
            [0.03, 0, -0.13],
          ],
        },
        rightLeg: {
          times: blockT,
          eulers: [
            [-0.03, 0, 0.15],
            [-0.04, 0, 0.19],
            [-0.05, 0, 0.22],
            [-0.045, 0, 0.2],
            [-0.03, 0, 0.15],
          ],
        },
      },
      {
        torsoPosition: {
          times: blockT,
          vectors: [
            [0, 0, 0],
            [-0.01, -0.05, 0],
            [-0.02, -0.09, 0],
            [-0.015, -0.07, 0],
            [0, 0, 0],
          ],
        },
      },
    ),
  );

  // -- recover: settle weight back into stance after an exchange -------------
  const recoverT = [0, 0.14, 0.3, 0.48];
  clips.push(
    buildClip(
      "recover",
      0.48,
      {
        spineRig: {
          times: recoverT,
          eulers: [
            [0.1, 0.16, -0.02],
            [0.0, 0.26, -0.07],
            [0.04, 0.2, -0.04],
            [0.03, 0.22, -0.05],
          ],
        },
        swordArm: {
          times: recoverT,
          eulers: [
            [0.34, 0, 0.4],
            [0.46, 0, 0.26],
            [0.4, 0, 0.32],
            [0.42, 0, 0.3],
          ],
        },
        swordElbow: {
          times: recoverT,
          eulers: [
            [0, 0, 1.2],
            [0, 0, 1.55],
            [0, 0, 1.42],
            [0, 0, 1.45],
          ],
        },
        leftKnee: {
          times: recoverT,
          eulers: [
            [0.26, 0, 0],
            [0.12, 0, 0],
            [0.17, 0, 0],
            [0.15, 0, 0],
          ],
        },
        rightKnee: {
          times: recoverT,
          eulers: [
            [0.24, 0, 0],
            [0.1, 0, 0],
            [0.15, 0, 0],
            [0.13, 0, 0],
          ],
        },
      },
      {
        torsoPosition: {
          times: recoverT,
          vectors: [
            [0, -0.05, 0],
            [0.01, 0.012, 0],
            [-0.004, -0.004, 0],
            [0, 0, 0],
          ],
        },
      },
    ),
  );

  // -- ko: stagger, knees buckle, kneel, topple sideways ----------------------
  const koT = [0, 0.12, 0.28, 0.45, 0.62, 0.88];
  clips.push(
    buildClip(
      "ko",
      0.88,
      {
        spineRig: {
          times: koT,
          eulers: [
            [0.03, 0.22, -0.05],
            [-0.12, 0.3, 0.08],
            [0.18, 0.18, 0.1],
            [0.38, 0.06, 0.14],
            [0.3, 0.0, 0.16],
            [0.18, -0.04, 0.12],
          ],
        },
        neckRig: {
          times: koT,
          eulers: [
            [0.04, 0.32, 0],
            [-0.2, 0.2, 0.1],
            [0.18, 0.1, 0.14],
            [0.42, 0.02, 0.18],
            [0.34, -0.04, 0.22],
            [0.46, -0.08, 0.26],
          ],
        },
        pelvisRig: {
          times: koT,
          eulers: [
            [0, 0.05, 0],
            [0, 0.08, 0.02],
            [0, 0.06, 0.05],
            [0, 0.02, 0.08],
            [0, -0.02, 0.1],
            [0, -0.04, 0.1],
          ],
        },
        swordArm: {
          times: koT,
          eulers: [
            [0.42, 0, 0.3],
            [0.5, 0, 0.42],
            [0.3, 0, 0.2],
            [0.12, 0, 0.06],
            [0.02, 0, -0.04],
            [-0.04, 0, -0.1],
          ],
        },
        swordElbow: {
          times: koT,
          eulers: [
            [0, 0, 1.45],
            [0, 0, 1.1],
            [0, 0, 0.7],
            [0, 0, 0.38],
            [0, 0, 0.2],
            [0, 0, 0.12],
          ],
        },
        shieldArm: {
          times: koT,
          eulers: [
            [0.25, 0.55, -0.15],
            [0.3, 0.5, -0.3],
            [0.16, 0.36, -0.5],
            [0.04, 0.2, -0.66],
            [-0.04, 0.08, -0.76],
            [-0.08, 0.02, -0.8],
          ],
        },
        shieldElbow: {
          times: koT,
          eulers: [
            [-1.25, 0, 0],
            [-1.05, 0, 0],
            [-0.7, 0, 0],
            [-0.42, 0, 0],
            [-0.26, 0, 0],
            [-0.18, 0, 0],
          ],
        },
        leftLeg: {
          times: koT,
          eulers: [
            [0.03, 0, -0.13],
            [-0.04, 0, -0.15],
            [-0.3, 0, -0.18],
            [-0.55, 0, -0.2],
            [-0.5, 0, -0.22],
            [-0.4, 0, -0.24],
          ],
        },
        leftKnee: {
          times: koT,
          eulers: [
            [0.15, 0, 0],
            [0.35, 0, 0],
            [0.95, 0, 0],
            [1.35, 0, 0],
            [1.3, 0, 0],
            [1.15, 0, 0],
          ],
        },
        leftFoot: {
          times: koT,
          eulers: [
            [-0.05, 0, 0.02],
            [0.1, 0, 0.02],
            [0.38, 0, 0.02],
            [0.52, 0, 0.02],
            [0.48, 0, 0.02],
            [0.42, 0, 0.02],
          ],
        },
        rightLeg: {
          times: koT,
          eulers: [
            [-0.03, 0, 0.15],
            [-0.08, 0, 0.12],
            [-0.28, 0, 0.08],
            [-0.5, 0, 0.05],
            [-0.46, 0, 0.02],
            [-0.36, 0, 0],
          ],
        },
        rightKnee: {
          times: koT,
          eulers: [
            [0.13, 0, 0],
            [0.32, 0, 0],
            [0.9, 0, 0],
            [1.3, 0, 0],
            [1.26, 0, 0],
            [1.1, 0, 0],
          ],
        },
        rightFoot: {
          times: koT,
          eulers: [
            [-0.03, 0, -0.02],
            [0.1, 0, -0.02],
            [0.35, 0, -0.02],
            [0.5, 0, -0.02],
            [0.46, 0, -0.02],
            [0.4, 0, -0.02],
          ],
        },
      },
      {
        torsoPosition: {
          times: koT,
          vectors: [
            [0, 0, 0],
            [-0.05, -0.05, 0],
            [-0.12, -0.34, 0],
            [-0.18, -0.8, 0],
            [-0.32, -1.04, 0],
            [-0.46, -1.14, 0],
          ],
        },
        torsoEuler: {
          times: koT,
          eulers: [
            [0, 0, 0],
            [-0.02, 0, 0.05],
            [0.06, 0, 0.12],
            [0.12, 0, 0.26],
            [0.1, 0, 0.74],
            [0.06, 0, 1.32],
          ],
        },
      },
    ),
  );

  return clips;
}

// ---------------------------------------------------------------------------
// Fighter mesh helpers
// ---------------------------------------------------------------------------

function addMesh(parent, geometry, material, { name, pos = [0, 0, 0], rot = [0, 0, 0], scale = null } = {}) {
  const mesh = new THREE.Mesh(geometry, material);
  if (name) {
    mesh.name = name;
  }
  mesh.position.set(...pos);
  mesh.rotation.set(...rot);
  if (scale) {
    mesh.scale.set(...scale);
  }
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function addBandBetween(parent, material, { name, start, end, width = 0.028, thickness = 0.01 }) {
  const from = new THREE.Vector3(...start);
  const to = new THREE.Vector3(...end);
  const direction = new THREE.Vector3().subVectors(to, from);
  const length = direction.length();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, length, thickness), material);
  if (name) {
    mesh.name = name;
  }
  mesh.position.copy(from.add(to).multiplyScalar(0.5));
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize());
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function latheFromProfile(points, segments = 28) {
  return new THREE.LatheGeometry(
    points.map(([radius, y]) => new THREE.Vector2(radius, y)),
    segments,
  );
}

const TORSO_PROFILE = [
  [0.29, -0.34],
  [0.315, -0.2],
  [0.335, 0.08],
  [0.37, 0.36],
  [0.425, 0.62],
  [0.445, 0.82],
  [0.4, 0.98],
  [0.245, 1.09],
  [0.165, 1.12],
];
const TORSO_SCALE_X = 1.08;
const TORSO_SCALE_Z = 0.69;

function torsoRadiusAt(y) {
  for (let index = 0; index < TORSO_PROFILE.length - 1; index += 1) {
    const [radiusA, yA] = TORSO_PROFILE[index];
    const [radiusB, yB] = TORSO_PROFILE[index + 1];
    if ((y >= yA && y <= yB) || (y <= yA && y >= yB)) {
      const t = (y - yA) / (yB - yA);
      return radiusA + (radiusB - radiusA) * t;
    }
  }
  return TORSO_PROFILE[y < TORSO_PROFILE[0][1] ? 0 : TORSO_PROFILE.length - 1][0];
}

function torsoFrontZAt(x, y) {
  const radius = torsoRadiusAt(y);
  const normalizedX = x / (radius * TORSO_SCALE_X);
  return radius * TORSO_SCALE_Z * Math.sqrt(Math.max(0, 1 - normalizedX * normalizedX));
}

function torsoSurfacePoint([x, y], lift = 0.006) {
  return new THREE.Vector3(x, y, torsoFrontZAt(x, y) + lift);
}

function musclePatchGeometry({
  centerX,
  centerY,
  width,
  height,
  bulge,
  tilt = 0,
  lowerTaper = 1,
  rings = 4,
  segments = 24,
} = {}) {
  const positions = [];
  const uvs = [];
  const indices = [];
  const pointAt = (radial, angle) => {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const lowerScale = sin < 0 ? lowerTaper : 1;
    const localX = cos * width * 0.5 * radial;
    const localY = sin * height * 0.5 * radial * lowerScale + localX * tilt;
    const x = centerX + localX;
    const y = centerY + localY;
    const edgeBlend = Math.pow(Math.max(0, 1 - radial * radial), 1.35);
    return [x, y, torsoFrontZAt(x, y) + 0.003 + bulge * edgeBlend];
  };

  positions.push(...pointAt(0, 0));
  uvs.push(0.5, 0.5);
  for (let ring = 1; ring <= rings; ring += 1) {
    const radial = ring / rings;
    for (let segment = 0; segment < segments; segment += 1) {
      const angle = (segment / segments) * Math.PI * 2;
      positions.push(...pointAt(radial, angle));
      uvs.push(0.5 + Math.cos(angle) * radial * 0.5, 0.5 + Math.sin(angle) * radial * 0.5);
    }
  }

  for (let segment = 0; segment < segments; segment += 1) {
    indices.push(0, 1 + segment, 1 + ((segment + 1) % segments));
  }
  for (let ring = 1; ring < rings; ring += 1) {
    const innerStart = 1 + (ring - 1) * segments;
    const outerStart = 1 + ring * segments;
    for (let segment = 0; segment < segments; segment += 1) {
      const next = (segment + 1) % segments;
      indices.push(
        innerStart + segment,
        outerStart + segment,
        outerStart + next,
        innerStart + segment,
        outerStart + next,
        innerStart + next,
      );
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function addMusclePatch(parent, material, options) {
  return addMesh(parent, musclePatchGeometry(options), material, { name: options.name });
}

function addTorsoLine(parent, material, { name, points, radius = 0.007, lift = 0.005 }) {
  const curve = new THREE.CatmullRomCurve3(points.map((point) => torsoSurfacePoint(point, lift)));
  const geometry = new THREE.TubeGeometry(curve, Math.max(12, points.length * 8), radius, 6, false);
  geometry.computeVertexNormals();
  return addMesh(parent, geometry, material, { name });
}

function abPlaneReliefGeometry({ width = 0.112, height = 0.124, sideSign = 1, row = 0 } = {}) {
  const waist = 1 - row * 0.07;
  const inner = sideSign * 0.012;
  const outer = sideSign * width * waist;
  const top = height * 0.5;
  const bottom = -height * 0.5;
  const shape = new THREE.Shape();

  shape.moveTo(inner, top * 0.74);
  shape.bezierCurveTo(sideSign * width * 0.28, top * 0.98, outer * 0.88, top * 0.9, outer, top * 0.38);
  shape.bezierCurveTo(outer * 1.05, 0, outer * 0.9, bottom * 0.82, sideSign * width * 0.38, bottom);
  shape.bezierCurveTo(sideSign * width * 0.16, bottom * 0.96, inner * 0.9, bottom * 0.72, inner, bottom * 0.18);
  shape.bezierCurveTo(inner * 0.85, top * 0.2, inner * 0.9, top * 0.55, inner, top * 0.74);

  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: 0.01,
    bevelEnabled: true,
    bevelSize: 0.0045,
    bevelThickness: 0.003,
    bevelSegments: 1,
    curveSegments: 8,
    steps: 1,
  });
  geometry.translate(0, 0, -0.005);
  geometry.computeVertexNormals();
  return geometry;
}

function addAbPlaneRelief(parent, material, { name, y, sideSign, row, lift = 0.004 }) {
  const surfaceX = sideSign * 0.064;
  return addMesh(parent, abPlaneReliefGeometry({ sideSign, row }), material, {
    name,
    pos: [0, y, torsoFrontZAt(surfaceX, y) + lift],
    rot: [0.09, sideSign * -0.035, sideSign * 0.01],
  });
}

// Rounded human foot/caliga footprint. Shape axes are x = heel-to-toe length
// and y = lateral width; extrusion depth becomes vertical height below.
function buildFootprintShape({
  length = 0.72,
  heelWidth = 0.13,
  waistWidth = 0.15,
  ballWidth = 0.24,
  toeWidth = 0.2,
  medialSide = 1,
} = {}) {
  const heelX = -length * 0.44;
  const toeX = length * 0.56;
  const sideWidth = (width, side, medialBoost = 1.12, lateralTrim = 0.88) =>
    width * (side === medialSide ? medialBoost : lateralTrim);
  const points = [
    [heelX - length * 0.015, -heelWidth * 0.08],
    [heelX + length * 0.04, -sideWidth(heelWidth, -1, 1.02, 0.92) * 0.5],
    [heelX + length * 0.2, -sideWidth(waistWidth, -1, 0.98, 0.68) * 0.5],
    [heelX + length * 0.43, -sideWidth(waistWidth, -1, 1.02, 0.78) * 0.48],
    [heelX + length * 0.68, -sideWidth(ballWidth, -1, 1.05, 0.92) * 0.5],
    [toeX - length * 0.09, -sideWidth(toeWidth, -1, 0.98, 0.78) * 0.48],
    [toeX, -sideWidth(toeWidth, -1, 0.9, 0.64) * 0.22],
    [toeX + length * 0.015, 0],
    [toeX - length * 0.005, sideWidth(toeWidth, 1, 0.9, 0.64) * 0.22],
    [toeX - length * 0.065, sideWidth(toeWidth, 1, 0.98, 0.78) * 0.5],
    [heelX + length * 0.69, sideWidth(ballWidth, 1, 1.05, 0.92) * 0.52],
    [heelX + length * 0.45, sideWidth(waistWidth, 1, 1.02, 0.78) * 0.44],
    [heelX + length * 0.21, sideWidth(waistWidth, 1, 0.98, 0.68) * 0.5],
    [heelX + length * 0.045, sideWidth(heelWidth, 1, 1.02, 0.92) * 0.5],
  ];

  const shape = new THREE.Shape();
  shape.moveTo(points[0][0], points[0][1]);
  shape.splineThru(points.slice(1).map(([x, y]) => new THREE.Vector2(x, y)));
  shape.closePath();
  return shape;
}

function flatFootGeometry({ height = 0.08, bevel = 0.01, ...shapeOptions } = {}) {
  const geometry = new THREE.ExtrudeGeometry(buildFootprintShape(shapeOptions), {
    depth: height,
    bevelEnabled: true,
    bevelSize: bevel,
    bevelThickness: bevel * 0.65,
    bevelSegments: 2,
    steps: 1,
  });
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(0, -height / 2, 0);
  geometry.computeVertexNormals();
  return geometry;
}

function createFighterAsset() {
  const scene = new THREE.Scene();
  const root = new THREE.Group();
  root.name = "fighterRoot";
  scene.add(root);
  const diagnosticStickLegs = false;

  // --- materials (names are load-bearing: app.js re-themes them) -----------
  const skin = createNamedMaterial(
    "MeshPhysicalMaterial",
    { color: 0xb47b55, roughness: 0.52, metalness: 0.0, clearcoat: 0.22, clearcoatRoughness: 0.5 },
    "mat_skin",
  );
  const armor = createNamedMaterial(
    "MeshPhysicalMaterial",
    { color: 0xd8d1bf, roughness: 0.32, metalness: 0.86, clearcoat: 0.3 },
    "mat_armor",
  );
  const bronze = createNamedMaterial(
    "MeshPhysicalMaterial",
    { color: 0xb7864d, roughness: 0.38, metalness: 0.78, clearcoat: 0.14 },
    "mat_bronze",
  );
  const leather = createNamedMaterial(
    "MeshStandardMaterial",
    { color: 0x7a4a2b, roughness: 0.82, metalness: 0.02 },
    "mat_leather",
  );
  const leatherDark = createNamedMaterial(
    "MeshStandardMaterial",
    { color: 0x4c2d1a, roughness: 0.88, metalness: 0.02 },
    "mat_leather_dark",
  );
  const cloth = createNamedMaterial(
    "MeshStandardMaterial",
    { color: 0x9b3e2f, roughness: 0.92, metalness: 0.01, side: THREE.DoubleSide },
    "mat_cloth",
  );
  const darkMetal = createNamedMaterial(
    "MeshPhysicalMaterial",
    { color: 0xcfd2d6, roughness: 0.24, metalness: 0.94, clearcoat: 0.4 },
    "mat_dark_metal",
  );
  const faceShadow = createNamedMaterial("MeshBasicMaterial", { color: 0x16100c }, "mat_face_void");
  const muscleShadow = createNamedMaterial(
    "MeshStandardMaterial",
    { color: 0x3f2117, roughness: 0.86, metalness: 0.0 },
    "mat_muscle_shadow",
  );
  const toenail = createNamedMaterial(
    "MeshStandardMaterial",
    { color: 0xe8c9ad, roughness: 0.82, metalness: 0.0 },
    "mat_toenail",
  );
  const footCrease = createNamedMaterial(
    "MeshStandardMaterial",
    { color: 0x8b5c3e, roughness: 0.88, metalness: 0.0 },
    "mat_foot_crease",
  );
  const plumeFiber = createNamedMaterial(
    "MeshStandardMaterial",
    { color: 0xb22b24, roughness: 1.0, metalness: 0.0 },
    "mat_plume_fiber",
  );

  // --- skeleton groups ------------------------------------------------------
  const torso = new THREE.Group();
  torso.name = "torso";
  root.add(torso);

  const pelvisRig = new THREE.Group();
  pelvisRig.name = "pelvisRig";
  pelvisRig.position.set(0, 1.62, 0);
  pelvisRig.rotation.set(...STANCE.pelvisRig);
  torso.add(pelvisRig);

  const spineRig = new THREE.Group();
  spineRig.name = "spineRig";
  spineRig.position.set(0, 1.98, 0);
  spineRig.rotation.set(...STANCE.spineRig);
  torso.add(spineRig);

  // --- bare muscular torso --------------------------------------------------
  const chestCore = addMesh(
    spineRig,
    latheFromProfile(TORSO_PROFILE),
    skin,
    { name: "bareTorsoCore", scale: [TORSO_SCALE_X, 1, TORSO_SCALE_Z] },
  );
  chestCore.geometry.computeVertexNormals();

  for (const sideSign of [-1, 1]) {
    addMusclePatch(spineRig, skin, {
      name: sideSign > 0 ? "pectoralReliefRight" : "pectoralReliefLeft",
      centerX: sideSign * 0.185,
      centerY: 0.655,
      width: 0.335,
      height: 0.235,
      bulge: 0.036,
      tilt: sideSign * -0.15,
      lowerTaper: 0.82,
    });
  }

  for (let index = 0; index < 3; index += 1) {
    const y = 0.345 - index * 0.15;
    for (const sideSign of [-1, 1]) {
      addMusclePatch(spineRig, skin, {
        name: `${sideSign > 0 ? "abReliefRight" : "abReliefLeft"}_${index}`,
        centerX: sideSign * (0.073 - index * 0.004),
        centerY: y,
        width: 0.126 - index * 0.008,
        height: 0.118,
        bulge: 0.018 - index * 0.001,
        tilt: sideSign * -0.035,
        lowerTaper: 0.92,
      });
    }
  }

  for (const sideSign of [-1, 1]) {
    addMusclePatch(spineRig, skin, {
      name: sideSign > 0 ? "obliqueReliefRight" : "obliqueReliefLeft",
      centerX: sideSign * 0.235,
      centerY: 0.105,
      width: 0.155,
      height: 0.34,
      bulge: 0.016,
      tilt: sideSign * -0.28,
      lowerTaper: 0.82,
      rings: 3,
      segments: 20,
    });
  }

  // Muscle definition is thin rounded linework seated on shallow same-skin
  // relief. Avoid detached slabs or sticker marks; these curves and pads
  // follow the torso radius.
  const grooveRadius = 0.0037;
  for (const sideSign of [-1, 1]) {
    addTorsoLine(spineRig, muscleShadow, {
      name: sideSign > 0 ? "clavicleShadowRight" : "clavicleShadowLeft",
      points: [
        [sideSign * 0.035, 0.915],
        [sideSign * 0.14, 0.925],
        [sideSign * 0.27, 0.895],
        [sideSign * 0.39, 0.83],
      ],
      radius: grooveRadius * 0.58,
      lift: 0.0045,
    });
    addTorsoLine(spineRig, muscleShadow, {
      name: sideSign > 0 ? "sternumShadowRight" : "sternumShadowLeft",
      points: [
        [sideSign * 0.024, 0.8],
        [sideSign * 0.022, 0.68],
        [sideSign * 0.02, 0.55],
        [sideSign * 0.016, 0.44],
      ],
      radius: grooveRadius,
    });
    addTorsoLine(spineRig, muscleShadow, {
      name: sideSign > 0 ? "pecUnderCutRight" : "pecUnderCutLeft",
      points: [
        [sideSign * 0.04, 0.535],
        [sideSign * 0.12, 0.505],
        [sideSign * 0.21, 0.5],
        [sideSign * 0.29, 0.54],
      ],
      radius: grooveRadius * 1.1,
    });
    addTorsoLine(spineRig, muscleShadow, {
      name: sideSign > 0 ? "pecOuterCutRight" : "pecOuterCutLeft",
      points: [
        [sideSign * 0.3, 0.68],
        [sideSign * 0.32, 0.62],
        [sideSign * 0.31, 0.56],
        [sideSign * 0.28, 0.51],
      ],
      radius: grooveRadius * 0.95,
    });
    addTorsoLine(spineRig, muscleShadow, {
      name: sideSign > 0 ? "pecTopCutRight" : "pecTopCutLeft",
      points: [
        [sideSign * 0.055, 0.765],
        [sideSign * 0.13, 0.745],
        [sideSign * 0.23, 0.705],
        [sideSign * 0.3, 0.65],
      ],
      radius: grooveRadius * 0.72,
      lift: 0.0055,
    });
    addTorsoLine(spineRig, muscleShadow, {
      name: sideSign > 0 ? "upperRibCutRight" : "upperRibCutLeft",
      points: [
        [sideSign * 0.13, 0.405],
        [sideSign * 0.19, 0.385],
        [sideSign * 0.255, 0.36],
      ],
      radius: grooveRadius * 0.75,
    });
    addTorsoLine(spineRig, muscleShadow, {
      name: sideSign > 0 ? "lowerRibCutRight" : "lowerRibCutLeft",
      points: [
        [sideSign * 0.13, 0.28],
        [sideSign * 0.185, 0.26],
        [sideSign * 0.235, 0.235],
      ],
      radius: grooveRadius * 0.7,
    });
  }

  for (let index = 0; index < 3; index += 1) {
    const y = 0.315 - index * 0.145;
    addTorsoLine(spineRig, muscleShadow, {
      name: `abPlateCut_${index}`,
      points: [
        [-0.125 + index * 0.01, y - 0.025],
        [-0.06, y - 0.037],
        [0, y - 0.034],
        [0.06, y - 0.037],
        [0.125 - index * 0.01, y - 0.025],
      ],
      radius: grooveRadius * 0.68,
    });
  }
  addTorsoLine(spineRig, muscleShadow, {
    name: "abCenterLine",
    points: [
      [0, 0.405],
      [0, 0.285],
      [0, 0.16],
      [0, 0.02],
      [0, -0.08],
    ],
    radius: grooveRadius * 0.68,
  });

  for (const sideSign of [-1, 1]) {
    addMesh(spineRig, new THREE.SphereGeometry(0.14, 16, 12), skin, {
      name: sideSign > 0 ? "trapRight" : "trapLeft",
      pos: [sideSign * 0.31, 0.98, -0.02],
      rot: [0, 0, sideSign * -0.5],
      scale: [1.65, 0.72, 0.95],
    });
  }

  addMesh(spineRig, new THREE.TorusGeometry(0.22, 0.018, 8, 20), leatherDark, {
    name: "neckLeatherCord",
    pos: [0, 1.08, 0.01],
    rot: [Math.PI / 2, 0, 0],
    scale: [1, 0.86, 1],
  });
  addMesh(spineRig, new THREE.TorusGeometry(0.35, 0.034, 8, 26), leatherDark, {
    name: "waistLeatherHarness",
    pos: [0, -0.3, 0],
    rot: [Math.PI / 2, 0, 0],
    scale: [1.02, 0.8, 1],
  });

  // --- head and Murmillo galea ----------------------------------------------
  const neckRig = new THREE.Group();
  neckRig.name = "neckRig";
  neckRig.position.set(0, 1.14, 0.03);
  neckRig.rotation.set(...STANCE.neckRig);
  spineRig.add(neckRig);

  addMesh(neckRig, new THREE.CylinderGeometry(0.13, 0.17, 0.26, 16), skin, {
    name: "neck",
    pos: [0, 0.1, -0.01],
  });
  addMesh(neckRig, new THREE.SphereGeometry(0.255, 22, 18), skin, {
    name: "head",
    pos: [0, 0.42, 0.02],
    scale: [0.95, 1.1, 1.0],
  });
  addMesh(neckRig, new THREE.SphereGeometry(0.21, 18, 14), skin, {
    name: "jaw",
    pos: [0, 0.3, 0.1],
    scale: [0.86, 0.74, 0.95],
  });
  addMesh(neckRig, new THREE.PlaneGeometry(0.24, 0.22), faceShadow, {
    name: "faceShade",
    pos: [0, 0.43, 0.245],
    rot: [-0.06, 0, 0],
  });

  const helmetRig = new THREE.Group();
  helmetRig.name = "helmetRig";
  helmetRig.position.set(0, 0, 0);
  neckRig.add(helmetRig);

  addMesh(helmetRig, new THREE.SphereGeometry(0.345, 32, 22, 0, Math.PI * 2, 0, Math.PI * 0.64), armor, {
    name: "helmDome",
    pos: [0, 0.5, 0.01],
    scale: [1.05, 1.08, 1.19],
  });
  addMesh(helmetRig, new THREE.TorusGeometry(0.338, 0.026, 10, 32), darkMetal, {
    name: "helmBand",
    pos: [0, 0.52, 0.01],
    rot: [Math.PI / 2, 0, 0],
    scale: [1.04, 1.16, 1],
  });
  for (let grooveIndex = -4; grooveIndex <= 4; grooveIndex += 1) {
    const x = grooveIndex * 0.038;
    const height = 0.26 - Math.abs(grooveIndex) * 0.014;
    addMesh(helmetRig, new THREE.CapsuleGeometry(0.0065, height, 5, 8), darkMetal, {
      name: `helmDomeRaisedRib_${grooveIndex + 4}`,
      pos: [x, 0.622 - Math.abs(grooveIndex) * 0.005, 0.314 - Math.abs(grooveIndex) * 0.011],
      rot: [0.18, 0, 0],
      scale: [1, 1, 0.58],
    });
  }
  for (let scratchIndex = 0; scratchIndex < 22; scratchIndex += 1) {
    const t = scratchIndex / 21;
    const sideSweep = ((scratchIndex * 7) % 11 - 5) / 5;
    const x = sideSweep * (0.18 + Math.sin(t * Math.PI) * 0.06);
    const z = 0.315 - Math.abs(sideSweep) * 0.045;
    addMesh(helmetRig, new THREE.CapsuleGeometry(0.0024, 0.12 + ((scratchIndex * 5) % 7) * 0.011, 3, 5), faceShadow, {
      name: `helmBrushedScratch_${scratchIndex}`,
      pos: [x, 0.585 + ((scratchIndex * 3) % 5) * 0.012, z],
      rot: [0.18, sideSweep * -0.2, -0.92 + sideSweep * 0.18],
      scale: [1, 1, 0.32],
    });
  }
  addMesh(
    helmetRig,
    latheFromProfile([
      [0.345, 0.02],
      [0.43, -0.05],
      [0.52, -0.14],
      [0.55, -0.22],
    ], 30),
    darkMetal,
    { name: "helmBrim", pos: [0, 0.47, 0.01], scale: [1.02, 1, 1.18] },
  );
  addMesh(
    helmetRig,
    new THREE.CylinderGeometry(0.295, 0.31, 0.4, 18, 1, true, -Math.PI / 2, Math.PI),
    armor,
    { name: "helmFacePlate", pos: [0, 0.3, 0.055], scale: [1, 1, 1.06] },
  );
  addMesh(helmetRig, new THREE.BoxGeometry(0.068, 0.42, 0.038), darkMetal, {
    name: "helmetNasalRidge",
    pos: [0, 0.34, 0.34],
    rot: [0.06, 0, 0],
  });
  addMesh(helmetRig, new THREE.BoxGeometry(0.5, 0.046, 0.035), darkMetal, {
    name: "helmetBrowBar",
    pos: [0, 0.47, 0.335],
    rot: [0.08, 0, 0],
  });
  for (let leafIndex = 0; leafIndex < 9; leafIndex += 1) {
    const centered = leafIndex - 4;
    addMesh(helmetRig, new THREE.SphereGeometry(0.03, 12, 8), darkMetal, {
      name: `helmetBrowRelief_${leafIndex}`,
      pos: [centered * 0.052, 0.496 - Math.abs(centered) * 0.004, 0.359],
      rot: [0.1, 0, centered * 0.28],
      scale: [1.62, 0.42, 0.7],
    });
  }
  addMesh(helmetRig, new THREE.SphereGeometry(0.055, 14, 9), darkMetal, {
    name: "helmetCentralFaceRelief",
    pos: [0, 0.43, 0.365],
    rot: [0.08, 0, 0],
    scale: [1.0, 0.72, 0.36],
  });
  addMesh(helmetRig, new THREE.CapsuleGeometry(0.012, 0.12, 4, 6), darkMetal, {
    name: "helmetReliefNoseBridge",
    pos: [0, 0.407, 0.385],
    rot: [0.12, 0, 0],
    scale: [0.8, 1, 0.42],
  });
  for (const sideSign of [-1, 1]) {
    addMesh(helmetRig, new THREE.SphereGeometry(0.024, 10, 7), darkMetal, {
      name: sideSign > 0 ? "helmetReliefEyeRight" : "helmetReliefEyeLeft",
      pos: [sideSign * 0.043, 0.444, 0.386],
      rot: [0.12, sideSign * 0.18, sideSign * 0.18],
      scale: [1.35, 0.38, 0.38],
    });
    for (let curlIndex = 0; curlIndex < 4; curlIndex += 1) {
      addMesh(helmetRig, new THREE.TorusGeometry(0.022 + curlIndex * 0.004, 0.0042, 5, 14), darkMetal, {
        name: sideSign > 0 ? `helmetManeCurlRight_${curlIndex}` : `helmetManeCurlLeft_${curlIndex}`,
        pos: [sideSign * (0.07 + curlIndex * 0.038), 0.432 - curlIndex * 0.01, 0.381],
        rot: [0.13, sideSign * 0.2, sideSign * (0.55 + curlIndex * 0.24)],
        scale: [1.15, 0.82, 0.72],
      });
    }
  }
  const grilleRows = [
    { y: 0.38, xs: [-0.12, -0.06, 0.06, 0.12], r: 0.024 },
    { y: 0.32, xs: [-0.15, -0.09, -0.03, 0.03, 0.09, 0.15], r: 0.02 },
    { y: 0.26, xs: [-0.12, -0.06, 0, 0.06, 0.12], r: 0.018 },
  ];
  for (const [rowIndex, row] of grilleRows.entries()) {
    for (const [holeIndex, x] of row.xs.entries()) {
      addMesh(helmetRig, new THREE.CircleGeometry(row.r, 10), faceShadow, {
        name: `helmetBreathHole_${rowIndex}_${holeIndex}`,
        pos: [x, row.y, 0.352],
        rot: [0, 0, 0],
      });
      addMesh(helmetRig, new THREE.TorusGeometry(row.r, 0.0045, 5, 10), bronze, {
        name: `helmetBreathHoleRim_${rowIndex}_${holeIndex}`,
        pos: [x, row.y, 0.354],
      });
    }
  }
  for (const sideSign of [-1, 1]) {
    addMesh(helmetRig, new THREE.TorusGeometry(0.082, 0.02, 8, 18), bronze, {
      name: sideSign > 0 ? "eyeGrilleRight" : "eyeGrilleLeft",
      pos: [sideSign * 0.115, 0.42, 0.315],
      rot: [0.1, sideSign * 0.3, 0],
    });
    addMesh(helmetRig, new THREE.BoxGeometry(0.012, 0.15, 0.012), darkMetal, {
      name: sideSign > 0 ? "eyeBarVRight" : "eyeBarVLeft",
      pos: [sideSign * 0.115, 0.42, 0.318],
      rot: [0.1, sideSign * 0.3, 0],
    });
    addMesh(helmetRig, new THREE.BoxGeometry(0.15, 0.012, 0.012), darkMetal, {
      name: sideSign > 0 ? "eyeBarHRight" : "eyeBarHLeft",
      pos: [sideSign * 0.115, 0.42, 0.318],
      rot: [0.1, sideSign * 0.3, 0],
    });
  }
  addMesh(helmetRig, new THREE.BoxGeometry(0.17, 0.1, 0.07), bronze, {
    name: "chinGuard",
    pos: [0, 0.13, 0.255],
    rot: [0.18, 0, 0],
  });
  for (const sideSign of [-1, 1]) {
    addMesh(helmetRig, new THREE.CapsuleGeometry(0.1, 0.19, 8, 12), armor, {
      name: sideSign > 0 ? "cheekGuardRight" : "cheekGuardLeft",
      pos: [sideSign * 0.305, 0.24, 0.14],
      rot: [0.06, sideSign * 0.47, sideSign * -0.12],
      scale: [0.36, 1.12, 1.36],
    });
    addMesh(helmetRig, new THREE.CapsuleGeometry(0.018, 0.31, 5, 7), darkMetal, {
      name: sideSign > 0 ? "cheekGuardFrontRimRight" : "cheekGuardFrontRimLeft",
      pos: [sideSign * 0.285, 0.235, 0.265],
      rot: [0.06, sideSign * 0.5, sideSign * -0.04],
      scale: [0.72, 1.08, 0.5],
    });
    addMesh(helmetRig, new THREE.BoxGeometry(0.075, 0.052, 0.255), darkMetal, {
      name: sideSign > 0 ? "cheekTrimRight" : "cheekTrimLeft",
      pos: [sideSign * 0.305, 0.405, 0.145],
      rot: [0.08, sideSign * 0.47, sideSign * -0.12],
    });
    for (let scrollIndex = 0; scrollIndex < 3; scrollIndex += 1) {
      addMesh(helmetRig, new THREE.TorusGeometry(0.038 + scrollIndex * 0.012, 0.0065, 6, 16), darkMetal, {
        name: sideSign > 0 ? `cheekScrollRight_${scrollIndex}` : `cheekScrollLeft_${scrollIndex}`,
        pos: [sideSign * 0.323, 0.164 + scrollIndex * 0.055, 0.222 - scrollIndex * 0.008],
        rot: [0.16, sideSign * 0.58, sideSign * (0.18 + scrollIndex * 0.5)],
        scale: [0.7, 1.05, 0.82],
      });
    }
  }

  // arched crest comb + soft horsehair plume
  const crest = new THREE.Group();
  crest.name = "crest";
  crest.position.set(0, 0.82, 0.02);
  helmetRig.add(crest);

  addMesh(crest, new THREE.BoxGeometry(0.11, 0.11, 0.88), darkMetal, {
    name: "crestHolderBase",
    pos: [0, -0.06, -0.02],
  });
  addMesh(crest, new THREE.BoxGeometry(0.09, 0.46, 0.78), darkMetal, {
    name: "crestHolderVerticalComb",
    pos: [0, 0.16, -0.02],
    rot: [0.04, 0, 0],
  });
  addMesh(crest, new THREE.BoxGeometry(0.118, 0.035, 0.84), darkMetal, {
    name: "crestCombTopRail",
    pos: [0, 0.405, -0.02],
    rot: [0.04, 0, 0],
  });
  const slatHeights = [0.27, 0.34, 0.41, 0.47, 0.5, 0.45, 0.38, 0.3, 0.24];
  for (let index = 0; index < slatHeights.length; index += 1) {
    addMesh(crest, new THREE.BoxGeometry(0.122, slatHeights[index], 0.018), darkMetal, {
      name: `crestCombSlat_${index}`,
      pos: [0, 0.07 + slatHeights[index] * 0.5, -0.38 + index * 0.095],
      rot: [-0.04 + (index - 4) * 0.025, 0, 0],
    });
  }
  for (let index = 0; index < 28; index += 1) {
    const t = index / 27;
    const arc = Math.sin(t * Math.PI);
    const jitter = ((index * 17) % 13) / 12 - 0.5;
    const z = -0.44 + t * 0.88 + jitter * 0.018;
    const baseY = 0.27 + arc * 0.11;
    addMesh(crest, new THREE.SphereGeometry(0.045 + arc * 0.018, 9, 7), plumeFiber, {
      name: `crestPlumeDenseBase_${index}`,
      pos: [jitter * (0.08 + arc * 0.04), baseY + ((index * 5) % 7) * 0.008, z],
      rot: [(t - 0.5) * 0.65, 0, jitter * 0.42],
      scale: [0.72 + arc * 0.36, 1.35 + arc * 0.52, 0.58],
    });
  }
  for (let index = 0; index < 62; index += 1) {
    const t = index / 61;
    const arc = Math.sin(t * Math.PI);
    const noiseA = ((index * 29) % 17) / 16 - 0.5;
    const noiseB = ((index * 43) % 19) / 18 - 0.5;
    const side = index % 2 === 0 ? -1 : 1;
    const z = -0.45 + t * 0.9 + noiseA * 0.025;
    const length = 0.22 + arc * 0.28 + ((index * 11) % 9) * 0.018;
    const radius = 0.0048 + arc * 0.003 + ((index * 5) % 4) * 0.0008;
    const spread = 0.035 + arc * 0.12 + Math.abs(noiseA) * 0.08;
    addMesh(crest, new THREE.CapsuleGeometry(radius, length, 3, 6), plumeFiber, {
      name: `crestPlumeFiber_${index}`,
      pos: [side * spread + noiseB * 0.045, 0.39 + arc * 0.17 + noiseB * 0.035, z],
      rot: [(t - 0.5) * 1.2 + noiseB * 0.28, noiseA * 0.24, side * (0.32 + arc * 0.64 + noiseB * 0.22)],
      scale: [1.0, 1, 0.55],
    });
  }
  for (let index = 0; index < 24; index += 1) {
    const t = index / 23;
    const arc = Math.sin(t * Math.PI);
    const side = index % 2 === 0 ? -1 : 1;
    const jitter = ((index * 31) % 23) / 22 - 0.5;
    addMesh(crest, new THREE.CapsuleGeometry(0.0038, 0.18 + arc * 0.18, 3, 5), plumeFiber, {
      name: `crestPlumeWispyTip_${index}`,
      pos: [side * (0.14 + arc * 0.12 + Math.abs(jitter) * 0.05), 0.55 + arc * 0.2 + jitter * 0.04, -0.43 + t * 0.86],
      rot: [(t - 0.5) * 1.45 + jitter * 0.34, jitter * 0.3, side * (0.86 + arc * 0.54)],
      scale: [1, 1, 0.44],
    });
  }

  // --- pelvis: subligaculum, balteus, pteruges -------------------------------
  addMesh(pelvisRig, new THREE.SphereGeometry(0.38, 22, 16), skin, {
    name: "pelvisCore",
    pos: [0, -0.12, -0.015],
    scale: [1.08, 0.66, 0.88],
  });
  addMesh(pelvisRig, new THREE.SphereGeometry(0.4, 22, 16), cloth, {
    name: "hipWrap",
    pos: [0, -0.12, 0],
    scale: [1.08, 0.62, 0.9],
  });
  addMesh(pelvisRig, new THREE.CylinderGeometry(0.43, 0.45, 0.22, 24, 1, true), leatherDark, {
    name: "balteus",
    pos: [0, 0.08, 0],
    scale: [1.05, 1, 0.88],
  });
  for (let index = 0; index < 9; index += 1) {
    const angle = -1.1 + index * 0.275;
    addMesh(pelvisRig, new THREE.BoxGeometry(0.095, 0.16, 0.032), bronze, {
      name: `balteusPlate_${index}`,
      pos: [Math.sin(angle) * 0.46, 0.08, Math.cos(angle) * 0.4],
      rot: [0, angle, 0],
    });
    addMesh(pelvisRig, new THREE.SphereGeometry(0.024, 8, 6), bronze, {
      name: `balteusCoin_${index}`,
      pos: [Math.sin(angle) * 0.5, -0.07, Math.cos(angle) * 0.43],
      scale: [1, 1, 0.35],
    });
  }
  for (let index = 0; index < 15; index += 1) {
    const angle = -2.25 + (index * 4.5) / 14;
    const length = diagnosticStickLegs ? 0.035 : index % 2 === 0 ? 0.48 : 0.4;
    addMesh(pelvisRig, new THREE.PlaneGeometry(0.12, length, 2, 8), cloth, {
      name: `pteruges_${index}`,
      pos: [Math.sin(angle) * 0.43, -0.24 - length * 0.5 + 0.06, Math.cos(angle) * 0.37],
      rot: [Math.cos(angle) * 0.08, angle, Math.sin(angle) * -0.06],
    });
  }

  // --- TASK C: pteruges studs (top) + leather tips (bottom) -----------------
  for (let index = 0; index < 15; index += 1) {
    const angle = -2.25 + (index * 4.5) / 14;
    const length = diagnosticStickLegs ? 0.035 : index % 2 === 0 ? 0.48 : 0.4;
    const baseX = Math.sin(angle) * 0.43;
    const baseZ = Math.cos(angle) * 0.37;
    // stud at the top edge of the strap (centre Y of strap + length/2 - small offset inward)
    const studY = -0.24 - length * 0.5 + 0.06 + length * 0.5 - 0.018;
    // outward normal offset so stud sits on the front face (0.024/2 + radius)
    const studOffX = Math.sin(angle) * (0.43 + 0.016);
    const studOffZ = Math.cos(angle) * (0.37 + 0.016);
    addMesh(pelvisRig, new THREE.SphereGeometry(0.014, 5, 4), bronze, {
      name: `pterugesStud_${index}`,
      pos: [studOffX, studY, studOffZ],
      rot: [Math.cos(angle) * 0.08, angle, Math.sin(angle) * -0.06],
    });
    // leather tip at the bottom of the strap
    const tipY = -0.24 - length * 0.5 + 0.06 - length * 0.5 + 0.0075;
    addMesh(pelvisRig, new THREE.BoxGeometry(0.095, 0.015, 0.024), leatherDark, {
      name: `pterugesTip_${index}`,
      pos: [baseX, tipY, baseZ],
      rot: [Math.cos(angle) * 0.08, angle, Math.sin(angle) * -0.06],
    });
  }

  // --- sword arm (right): manica-armored, articulated elbow ------------------
  const swordArm = new THREE.Group();
  swordArm.name = "swordArm";
  swordArm.position.set(0.6, 0.96, 0.02);
  swordArm.rotation.set(...STANCE.swordArm);
  spineRig.add(swordArm);

  addMesh(swordArm, new THREE.SphereGeometry(0.15, 20, 16), skin, {
    name: "swordDeltoid",
    pos: [0.02, -0.05, 0],
    scale: [1.08, 1.18, 1.04],
  });
  for (let index = 0; index < 4; index += 1) {
    const angle = -0.9 + index * 0.6;
    addMesh(swordArm, new THREE.BoxGeometry(0.085, 0.22, 0.02), leather, {
      name: `swordShoulderStrip_${index}`,
      pos: [Math.sin(angle) * 0.15 + 0.02, -0.26, Math.cos(angle) * 0.14],
      rot: [0, angle, Math.sin(angle) * 0.2],
    });
  }
  addMesh(swordArm, latheFromProfile([
    [0.105, -0.04],
    [0.135, -0.15],
    [0.145, -0.31],
    [0.13, -0.48],
    [0.105, -0.6],
  ], 20), skin, {
    name: "swordUpperArm",
    scale: [1, 1, 1.06],
  });
  addMesh(swordArm, new THREE.TorusGeometry(0.128, 0.018, 8, 16), leatherDark, {
    name: "swordUpperArmBand",
    pos: [0, -0.34, 0],
    rot: [Math.PI / 2, 0, 0],
    scale: [1, 0.86, 1],
  });
  for (let index = 0; index < 3; index += 1) {
    addMesh(swordArm, new THREE.CylinderGeometry(0.142 - index * 0.008, 0.148 - index * 0.008, 0.085, 16), armor, {
      name: `manicaUpper_${index}`,
      pos: [0, -0.17 - index * 0.13, 0],
    });
  }

  // --- TASK B (upper section): manica lacing strips on outer face of rings ---
  // Outer face of upper rings is approximately at z = +(0.145 + 0.02) = +0.165
  for (let index = 0; index < 3; index += 1) {
    const outerR = 0.145 - index * 0.008;
    addMesh(swordArm, new THREE.BoxGeometry(0.02, 0.04, 0.16), leather, {
      name: `manicaLace_${index}`,
      pos: [0, -0.17 - index * 0.13, outerR + 0.082],
    });
  }

  const swordElbow = new THREE.Group();
  swordElbow.name = "swordElbow";
  swordElbow.position.set(0, -0.62, 0);
  swordElbow.rotation.set(...STANCE.swordElbow);
  swordArm.add(swordElbow);

  addMesh(swordElbow, new THREE.SphereGeometry(0.105, 16, 12), skin, {
    name: "swordElbowBall",
    scale: [0.94, 0.86, 1],
  });
  addMesh(swordElbow, latheFromProfile([
    [0.098, -0.035],
    [0.118, -0.15],
    [0.11, -0.3],
    [0.083, -0.52],
  ], 18), skin, {
    name: "swordForearm",
    scale: [0.96, 1, 1.06],
  });
  for (let index = 0; index < 3; index += 1) {
    addMesh(swordElbow, new THREE.CylinderGeometry(0.118 - index * 0.008, 0.124 - index * 0.008, 0.08, 14), armor, {
      name: `manicaLower_${index}`,
      pos: [0, -0.13 - index * 0.135, 0],
    });
  }

  // --- TASK B (lower section): manica lacing strips + wrist buckle -----------
  // Outer face of lower rings is approximately z = +(0.121 + 0.02) = +0.141
  for (let index = 0; index < 3; index += 1) {
    const outerR = 0.121 - index * 0.008;
    addMesh(swordElbow, new THREE.BoxGeometry(0.02, 0.04, 0.16), leather, {
      name: `manicaLace_${3 + index}`,
      pos: [0, -0.13 - index * 0.135, outerR + 0.082],
    });
  }
  // Bronze buckle at wrist end (lowest manica ring y ≈ -0.13 - 2*0.135 = -0.4)
  addMesh(swordElbow, new THREE.BoxGeometry(0.035, 0.025, 0.012), bronze, {
    name: "manicaBuckle",
    pos: [0, -0.42, 0.115],
  });

  const swordHand = new THREE.Group();
  swordHand.name = "swordHand";
  swordHand.position.set(0, -0.56, 0);
  swordElbow.add(swordHand);

  addMesh(swordHand, new THREE.BoxGeometry(0.13, 0.17, 0.1), skin, {
    name: "swordPalm",
    pos: [0, -0.01, -0.05],
  });
  for (let index = 0; index < 4; index += 1) {
    addMesh(swordHand, new THREE.CapsuleGeometry(0.023, 0.075, 4, 8), skin, {
      name: `swordFinger_${index}`,
      pos: [0, 0.05 - index * 0.042, 0.052],
      rot: [0, 0, Math.PI / 2],
    });
  }
  addMesh(swordHand, new THREE.CapsuleGeometry(0.026, 0.07, 4, 8), skin, {
    name: "swordThumb",
    pos: [0.045, 0.07, 0.02],
    rot: [-0.9, 0, -0.5],
  });

  const gladius = new THREE.Group();
  gladius.name = "gladius";
  gladius.position.set(0, -0.02, 0);
  swordHand.add(gladius);

  addMesh(gladius, new THREE.CylinderGeometry(0.042, 0.046, 0.26, 12), leatherDark, {
    name: "swordGrip",
    pos: [0, 0.02, 0],
  });
  addMesh(gladius, new THREE.SphereGeometry(0.075, 12, 10), bronze, {
    name: "swordPommel",
    pos: [0, 0.17, 0],
    scale: [1, 0.85, 1],
  });
  addMesh(gladius, new THREE.CylinderGeometry(0.088, 0.082, 0.05, 14), bronze, {
    name: "swordGuard",
    pos: [0, -0.12, 0],
    scale: [1.35, 1, 0.8],
  });
  addMesh(gladius, new THREE.BoxGeometry(0.115, 1.34, 0.028), darkMetal, {
    name: "swordBlade",
    pos: [0, -0.81, 0],
  });
  addMesh(gladius, new THREE.BoxGeometry(0.034, 1.3, 0.034), armor, {
    name: "swordFuller",
    pos: [0, -0.79, 0],
  });
  addMesh(gladius, new THREE.ConeGeometry(0.0815, 0.22, 4), darkMetal, {
    name: "swordTip",
    pos: [0, -1.58, 0],
    rot: [Math.PI, Math.PI / 4, 0],
    scale: [1, 1, 0.245],
  });

  // --- shield arm (left): bare skin, bracer, shields on the forearm ----------
  const shieldArm = new THREE.Group();
  shieldArm.name = "shieldArm";
  shieldArm.position.set(-0.6, 0.96, 0.02);
  shieldArm.rotation.set(...STANCE.shieldArm);
  spineRig.add(shieldArm);

  addMesh(shieldArm, new THREE.SphereGeometry(0.15, 20, 16), skin, {
    name: "shieldDeltoid",
    pos: [-0.02, -0.05, 0],
    scale: [1.08, 1.18, 1.04],
  });
  addMesh(shieldArm, new THREE.SphereGeometry(0.2, 18, 12), armor, {
    name: "referenceShoulderPauldron",
    pos: [-0.045, -0.06, 0.04],
    scale: [1.22, 0.42, 0.92],
    rot: [0.22, 0, -0.08],
  });
  for (let plateIndex = 0; plateIndex < 3; plateIndex += 1) {
    addMesh(shieldArm, new THREE.BoxGeometry(0.3 - plateIndex * 0.035, 0.035, 0.11), bronze, {
      name: `pauldronLayer_${plateIndex}`,
      pos: [-0.02, -0.15 - plateIndex * 0.07, 0.12],
      rot: [0.25, 0, -0.05],
    });
  }
  for (let index = 0; index < 4; index += 1) {
    const angle = 0.9 - index * 0.6;
    addMesh(shieldArm, new THREE.BoxGeometry(0.085, 0.22, 0.02), leather, {
      name: `shieldShoulderStrip_${index}`,
      pos: [Math.sin(angle) * 0.15 - 0.02, -0.26, Math.cos(angle) * 0.14],
      rot: [0, angle, Math.sin(angle) * 0.2],
    });
  }
  addMesh(shieldArm, latheFromProfile([
    [0.108, -0.04],
    [0.138, -0.15],
    [0.148, -0.31],
    [0.132, -0.49],
    [0.106, -0.6],
  ], 20), skin, {
    name: "shieldUpperArm",
    scale: [1, 1, 1.06],
  });
  addMesh(shieldArm, new THREE.TorusGeometry(0.13, 0.018, 8, 16), leatherDark, {
    name: "shieldUpperArmBand",
    pos: [0, -0.38, 0],
    rot: [Math.PI / 2, 0, 0],
    scale: [1, 0.86, 1],
  });

  const shieldElbow = new THREE.Group();
  shieldElbow.name = "shieldElbow";
  shieldElbow.position.set(0, -0.62, 0);
  shieldElbow.rotation.set(...STANCE.shieldElbow);
  shieldArm.add(shieldElbow);

  addMesh(shieldElbow, new THREE.SphereGeometry(0.104, 16, 12), skin, {
    name: "shieldElbowBall",
    scale: [0.94, 0.86, 1],
  });
  addMesh(shieldElbow, latheFromProfile([
    [0.096, -0.035],
    [0.116, -0.15],
    [0.108, -0.3],
    [0.082, -0.52],
  ], 18), skin, {
    name: "shieldForearm",
    scale: [0.96, 1, 1.06],
  });
  for (let index = 0; index < 3; index += 1) {
    addMesh(shieldElbow, new THREE.CylinderGeometry(0.112 - index * 0.006, 0.118 - index * 0.006, 0.08, 14), armor, {
      name: `shieldBracerPlate_${index}`,
      pos: [0, -0.18 - index * 0.13, 0],
    });
  }
  addMesh(shieldElbow, new THREE.BoxGeometry(0.12, 0.15, 0.1), skin, {
    name: "shieldFist",
    pos: [0, -0.58, 0],
  });

  // In the flexed guard the elbow's -x axis is the direction away from the
  // chest (its +z points up into the shoulder) — mount the parmula out along
  // -x with its face normal on that axis. Kept small (the parmula was a
  // small shield) and well off the arm so no clip pose can sink the rim
  // into the torso; a leather strap bridges the visible gap to the forearm.
  const shieldRound = new THREE.Group();
  shieldRound.name = "shieldRound";
  // Pushed well out along -x: block poses at the clamp corner still carried
  // the rim into the pecs at -0.3 (measured chest-center distance 0.58 with
  // torso radius ~0.45); the longer strap bar bridges the visible gap.
  shieldRound.position.set(-0.44, -0.38, 0.04);
  shieldRound.rotation.set(0.1, -1.3, 0.05);
  shieldRound.scale.setScalar(0.78);
  shieldElbow.add(shieldRound);

  addMesh(shieldElbow, new THREE.BoxGeometry(0.42, 0.055, 0.07), leather, {
    name: "shieldStrapArm",
    pos: [-0.23, -0.37, 0.04],
  });

  const roundFace = addMesh(
    shieldRound,
    latheFromProfile([
      [0.02, 0.105],
      [0.2, 0.085],
      [0.38, 0.05],
      [0.52, 0.005],
      [0.62, -0.045],
      [0.66, -0.075],
    ], 30),
    darkMetal,
    { name: "roundShieldFace", rot: [Math.PI / 2, 0, 0] },
  );
  roundFace.geometry.computeVertexNormals();
  addMesh(shieldRound, new THREE.TorusGeometry(0.65, 0.032, 10, 30), bronze, {
    name: "roundShieldRim",
    pos: [0, 0, 0.075],
  });
  addMesh(shieldRound, new THREE.SphereGeometry(0.13, 16, 12), bronze, {
    name: "roundShieldBoss",
    pos: [0, 0, 0.13],
    scale: [1, 1, 0.62],
  });

  const shieldRect = new THREE.Group();
  shieldRect.name = "shieldRect";
  // Same outward push as the parmula: the scutum is tall, so its top edge
  // sliced into the ribs in raised-guard poses when mounted at -0.38.
  // Rotation solved live with lookAt on the loaded rig (held-block pose):
  // the face normal points ~45° between the duel axis and the camera, so
  // the scutum shows its face and covers the flank. The old (1.08, -0.72)
  // carry presented the shield edge-on to the camera — a thin dark sliver
  // crossing the torso that read as the shield slicing through the body.
  shieldRect.position.set(-0.52, -0.44, 0.06);
  shieldRect.rotation.set(-0.54, -0.825, -1.174);
  shieldRect.scale.setScalar(0.95);
  shieldElbow.add(shieldRect);

  addMesh(
    shieldRect,
    new THREE.CylinderGeometry(0.78, 0.78, 1.42, 22, 1, true, -0.575, 1.15),
    darkMetal,
    { name: "rectShieldFace", pos: [0, 0, -0.78 + 0.06] },
  );
  for (const ySign of [-1, 1]) {
    // curved edge lips built from the same cylinder arc as the face, so they
    // can never point away from the shield like a free-floating torus arc
    addMesh(
      shieldRect,
      new THREE.CylinderGeometry(0.795, 0.795, 0.08, 22, 1, true, -0.575, 1.15),
      bronze,
      { name: ySign > 0 ? "rectShieldRimTop" : "rectShieldRimBottom", pos: [0, ySign * 0.69, -0.72] },
    );
  }
  addMesh(shieldRect, new THREE.BoxGeometry(0.07, 1.36, 0.05), bronze, {
    name: "rectShieldSpine",
    pos: [0, 0, 0.075],
  });
  addMesh(shieldRect, new THREE.SphereGeometry(0.135, 16, 12), bronze, {
    name: "rectShieldBoss",
    pos: [0, 0, 0.1],
    scale: [1, 1.25, 0.62],
  });

  // --- legs: staggered stance, knee/calf/greave, strapped sandals ------------
  for (const sideSign of [-1, 1]) {
    const isLeft = sideSign < 0;
    const legName = isLeft ? "leftLeg" : "rightLeg";
    const leg = new THREE.Group();
    leg.name = legName;
    leg.position.set(sideSign * 0.32, 1.32, sideSign * 0.035);
    leg.rotation.set(...STANCE[legName]);
    torso.add(leg);

    if (diagnosticStickLegs) {
      addMesh(leg, new THREE.CylinderGeometry(0.07, 0.085, 0.76, 10), skin, {
        name: `${legName}UpperLegSimple`,
        pos: [0, -0.42, 0],
        scale: [0.9, 1, 1.08],
      });

      const kneeName = isLeft ? "leftKnee" : "rightKnee";
      const knee = new THREE.Group();
      knee.name = kneeName;
      knee.position.set(0, -0.82, 0);
      knee.rotation.set(...STANCE[kneeName]);
      leg.add(knee);

      addMesh(knee, new THREE.SphereGeometry(0.082, 12, 10), skin, {
        name: `${legName}KneeSimple`,
        pos: [0, 0, 0.025],
        scale: [1.22, 0.82, 1.02],
      });
      addMesh(knee, new THREE.SphereGeometry(0.058, 10, 8), skin, {
        name: `${legName}PatellaSimple`,
        pos: [0, 0.012, 0.086],
        scale: [1.18, 0.58, 0.5],
      });
      addMesh(knee, new THREE.CapsuleGeometry(0.052, 0.16, 5, 10), skin, {
        name: `${legName}KneeBackSimple`,
        pos: [0, -0.035, -0.055],
        rot: [Math.PI / 2, 0, 0],
        scale: [0.9, 1, 0.72],
      });

      addMesh(knee, new THREE.CylinderGeometry(0.046, 0.06, 0.84, 10), skin, {
        name: `${legName}LowerLegSimple`,
        pos: [0, -0.44, 0],
        scale: [0.9, 1, 1.05],
      });

      addMesh(knee, new THREE.SphereGeometry(0.055, 10, 8), skin, {
        name: `${legName}AnkleSimple`,
        pos: [0, -0.86, 0],
        scale: [0.9, 0.72, 0.8],
      });

      const footName = isLeft ? "leftFoot" : "rightFoot";
      const foot = new THREE.Group();
      foot.name = footName;
      foot.position.set(0, -0.88, 0);
      foot.rotation.set(...STANCE[footName]);
      knee.add(foot);

      addMesh(
        foot,
        flatFootGeometry({
          length: 0.82,
          height: 0.12,
          heelWidth: 0.2,
          waistWidth: 0.2,
          ballWidth: 0.36,
          toeWidth: 0.32,
          bevel: 0.018,
        }),
        skin,
        {
          name: `${legName}FootSimple`,
          pos: [0.3, 0.06, 0],
          rot: [0, -0.88 + sideSign * 0.16, 0],
        },
      );
      addMesh(
        foot,
        flatFootGeometry({
          length: 0.86,
          height: 0.035,
          heelWidth: 0.22,
          waistWidth: 0.22,
          ballWidth: 0.38,
          toeWidth: 0.34,
          bevel: 0.008,
        }),
        leatherDark,
        {
          name: `${legName}FootSimpleSole`,
          pos: [0.3, -0.012, 0],
          rot: [0, -0.88 + sideSign * 0.16, 0],
        },
      );
      continue;
    }

    addMesh(leg, new THREE.SphereGeometry(0.175, 18, 14), cloth, {
      name: `${legName}HipRoll`,
      pos: [0, -0.04, 0],
      scale: [1.08, 0.72, 0.94],
    });
    addMesh(leg, latheFromProfile([
      [0.15, -0.05],
      [0.185, -0.2],
      [0.198, -0.45],
      [0.178, -0.72],
      [0.145, -0.96],
      [0.118, -1.12],
    ], 22), skin, {
      name: `${legName}Thigh`,
      pos: [0, 0, 0.01],
      scale: [0.96, 1, 1.06],
    });

    const kneeName = isLeft ? "leftKnee" : "rightKnee";
    const knee = new THREE.Group();
    knee.name = kneeName;
    knee.position.set(0, -1.14, 0);
    knee.rotation.set(...STANCE[kneeName]);
    leg.add(knee);

    addMesh(knee, new THREE.CapsuleGeometry(0.09, 0.2, 6, 12), skin, {
      name: `${legName}LowerThighKneeBridge`,
      pos: [0, 0.1, 0.015],
      scale: [0.9, 0.76, 0.82],
    });
    addMesh(knee, new THREE.SphereGeometry(0.11, 18, 14), skin, {
      name: `${legName}KneeBall`,
      pos: [0, 0.005, 0.035],
      scale: [1.02, 0.76, 0.9],
    });
    addMesh(knee, new THREE.SphereGeometry(0.07, 14, 10), skin, {
      name: `${legName}Patella`,
      pos: [0, 0.012, 0.118],
      scale: [0.92, 0.68, 0.46],
    });
    for (const condyleSide of [-1, 1]) {
      addMesh(knee, new THREE.SphereGeometry(0.052, 10, 8), skin, {
        name: `${legName}KneeCondyle_${condyleSide > 0 ? "Outer" : "Inner"}`,
        pos: [condyleSide * 0.073, -0.005, 0.058],
        scale: [0.48, 0.52, 0.42],
      });
    }
    // The rear knee should stay quiet; avoid posterior tendon lumps that
    // read like a stray bump when the fighter turns.
    addMesh(knee, new THREE.CapsuleGeometry(0.07, 0.2, 5, 10), skin, {
      name: `${legName}UpperCalfKneeBridge`,
      pos: [0, -0.11, -0.005],
      scale: [0.82, 0.72, 0.8],
    });
    addMesh(knee, latheFromProfile([
      [0.088, -0.08],
      [0.115, -0.2],
      [0.126, -0.38],
      [0.105, -0.58],
      [0.072, -0.76],
    ], 20), skin, {
      name: `${legName}Calf`,
      pos: [0, 0, -0.012],
      scale: [0.94, 1, 1.05],
    });
    addMesh(
      knee,
      new THREE.CylinderGeometry(0.13, 0.105, 0.68, 16, 1, true, -1.08, 2.16),
      armor,
      { name: `${legName}Greave`, pos: [0, -0.42, 0.065] },
    );
    addMesh(knee, new THREE.BoxGeometry(0.2, 0.12, 0.05), armor, {
      name: `${legName}GreaveKnee`,
      pos: [0, -0.02, 0.14],
      rot: [0.18, 0, 0],
      scale: [1, 1, 1],
    });
    for (let rivetIndex = 0; rivetIndex < 4; rivetIndex += 1) {
      const rivetSide = rivetIndex % 2 === 0 ? -1 : 1;
      const rivetRow = Math.floor(rivetIndex / 2);
      addMesh(knee, new THREE.SphereGeometry(0.018, 7, 5), bronze, {
        name: `${legName}GreaveRivet_${rivetIndex}`,
        pos: [rivetSide * 0.085, -0.24 - rivetRow * 0.25, 0.145],
        scale: [1, 1, 0.5],
      });
    }

    addMesh(knee, new THREE.CapsuleGeometry(0.048, 0.18, 5, 10), skin, {
      name: `${legName}AnkleBridge`,
      pos: [0, -0.75, 0.015],
      scale: [0.82, 1, 0.78],
    });

    // shin lacing: front-only crossed leather strokes. Full tori read as
    // stacked rings in closeups, so these preserve the lace idea without
    // wrapping the whole calf.
    for (let laceIndex = 0; laceIndex < 4; laceIndex += 1) {
      const zSign = laceIndex % 2 === 0 ? 1 : -1;
      addMesh(knee, new THREE.CapsuleGeometry(0.014, 0.27, 4, 8), leather, {
        name: `${legName}Strap_shin_${laceIndex}`,
        pos: [zSign * 0.025, -0.58 + laceIndex * 0.12, 0.115],
        rot: [0, 0, zSign * 0.58],
      });
    }

    const footName = isLeft ? "leftFoot" : "rightFoot";
    const foot = new THREE.Group();
    foot.name = footName;
    foot.position.set(0, -0.88, 0.065);
    foot.rotation.set(...STANCE[footName]);
    knee.add(foot);

    const medialSide = -sideSign;
    const footYaw = -0.88 + sideSign * 0.16;
    const sandalRig = new THREE.Group();
    sandalRig.name = `${legName}SandalRig`;
    sandalRig.position.set(0.28, 0.085, 0);
    sandalRig.rotation.y = footYaw;
    foot.add(sandalRig);

    // Foot read pass: one coherent foot mass, not a cluster of toe beads.
    // At gameplay distance the silhouette matters more than tiny nails, so the
    // toes are a shallow tapered shelf with crease cuts and one subtle big-toe
    // pad. The sandal stays thin and attached to that form.
    addMesh(
      sandalRig,
      flatFootGeometry({
        length: 0.78,
        height: 0.058,
        heelWidth: 0.145,
        waistWidth: 0.118,
        ballWidth: 0.27,
        toeWidth: 0.245,
        medialSide,
        bevel: 0.019,
      }),
      skin,
      {
        name: `${legName}BareFoot`,
        pos: [-0.02, 0.018, 0],
      },
    );
    addMesh(
      sandalRig,
      flatFootGeometry({
        length: 0.86,
        height: 0.018,
        heelWidth: 0.17,
        waistWidth: 0.142,
        ballWidth: 0.305,
        toeWidth: 0.292,
        medialSide,
        bevel: 0.006,
      }),
      leatherDark,
      {
        name: `${legName}SandalSole`,
        pos: [0.0, -0.03, 0],
        scale: [1.01, 1, 1.02],
      },
    );

    addMesh(sandalRig, new THREE.SphereGeometry(0.105, 22, 12), skin, {
      name: `${legName}Instep`,
      pos: [-0.078, 0.057, medialSide * 0.004],
      scale: [2.18, 0.36, 0.56],
      rot: [0, 0, -0.19],
    });
    addMesh(sandalRig, new THREE.SphereGeometry(0.063, 16, 10), skin, {
      name: `${legName}AnkleMound`,
      pos: [-0.284, 0.07, 0],
      scale: [0.92, 0.58, 0.72],
    });
    addMesh(sandalRig, new THREE.SphereGeometry(0.066, 16, 10), skin, {
      name: `${legName}HeelBall`,
      pos: [-0.342, 0.0, medialSide * -0.004],
      scale: [0.92, 0.46, 0.7],
    });
    addMesh(sandalRig, new THREE.SphereGeometry(0.084, 20, 10), skin, {
      name: `${legName}ToeShelf`,
      pos: [0.335, 0.041, medialSide * 0.012],
      scale: [1.62, 0.2, 1.16],
      rot: [0, 0, -0.04],
    });
    addMesh(sandalRig, new THREE.SphereGeometry(0.039, 14, 8), skin, {
      name: `${legName}BigToePad`,
      pos: [0.41, 0.048, medialSide * 0.105],
      scale: [1.08, 0.22, 0.72],
      rot: [0, 0, -0.02],
    });
    addMesh(sandalRig, new THREE.SphereGeometry(0.026, 10, 6), footCrease, {
      name: `${legName}ArchShadow`,
      pos: [-0.065, 0.004, medialSide * 0.078],
      scale: [1.8, 0.055, 0.28],
      rot: [0, 0, -0.03],
    });
    for (let creaseIndex = 0; creaseIndex < 4; creaseIndex += 1) {
      addMesh(sandalRig, new THREE.BoxGeometry(0.006, 0.008, 0.052 - creaseIndex * 0.006), footCrease, {
        name: `${legName}ToeCut_${creaseIndex}`,
        pos: [0.392 - creaseIndex * 0.012, 0.058, medialSide * (0.064 - creaseIndex * 0.042)],
        rot: [0, medialSide * 0.08, 0],
        scale: [1, 1, 1],
      });
    }

    const strapRuns = [
      {
        name: "SandalInstepStrap",
        start: [-0.19, 0.061, -medialSide * 0.108],
        end: [-0.08, 0.063, medialSide * 0.104],
        material: leather,
        width: 0.04,
      },
      {
        name: "SandalCrossStrap_A",
        start: [0.02, 0.056, -medialSide * 0.13],
        end: [0.235, 0.056, medialSide * 0.106],
        material: leatherDark,
        width: 0.034,
      },
      {
        name: "SandalCrossStrap_B",
        start: [0.02, 0.054, medialSide * 0.128],
        end: [0.235, 0.054, -medialSide * 0.104],
        material: leatherDark,
        width: 0.034,
      },
    ];
    strapRuns.forEach((strap) => {
      addBandBetween(sandalRig, strap.material, {
        name: `${legName}${strap.name}`,
        start: strap.start,
        end: strap.end,
        width: strap.width,
        thickness: 0.012,
      });
    });

    addMesh(sandalRig, new THREE.TorusGeometry(0.068, 0.009, 6, 14), leatherDark, {
      name: `${legName}AnkleWrap`,
      pos: [-0.278, 0.086, 0],
      rot: [Math.PI / 2, 0, 0],
      scale: [1.26, 0.66, 1.05],
    });
  }

  // --- wind-reactive cloth (names picked up by app.js cloth system) ----------
  if (!diagnosticStickLegs) {
    const clothFront = addMesh(pelvisRig, new THREE.PlaneGeometry(0.34, 0.6, 3, 9), cloth, {
      name: "clothStripFront",
      pos: [0, -0.37, 0.37],
      rot: [0.05, 0, 0],
      scale: [1, 0.5, 1],
    });
    clothFront.material = cloth;
    addMesh(pelvisRig, new THREE.PlaneGeometry(0.2, 0.48, 2, 7), cloth, {
      name: "clothStripLeft",
      pos: [-0.38, -0.36, 0.2],
      rot: [0.04, -0.55, 0],
      scale: [1, 0.5, 1],
    });
    addMesh(pelvisRig, new THREE.PlaneGeometry(0.2, 0.48, 2, 7), cloth, {
      name: "clothStripRight",
      pos: [0.38, -0.36, 0.2],
      rot: [0.04, 0.55, 0],
      scale: [1, 0.5, 1],
    });
  }
  root.position.y = 0.02;
  setShadowFlags(root);
  return {
    scene,
    animations: createFighterClips(),
  };
}

function createImperialBoxAsset() {
  const scene = new THREE.Scene();
  const root = new THREE.Group();
  root.name = "imperialBoxRoot";
  scene.add(root);

  const stone = createNamedMaterial(
    "MeshPhysicalMaterial",
    { color: 0xc9ae87, roughness: 0.84, metalness: 0.04, clearcoat: 0.04 },
    "mat_stone",
  );
  const cloth = createNamedMaterial(
    "MeshStandardMaterial",
    { color: 0x6e211a, roughness: 0.94, metalness: 0.01, side: THREE.DoubleSide },
    "mat_royal_cloth",
  );
  const gold = createNamedMaterial(
    "MeshPhysicalMaterial",
    { color: 0xa8853f, roughness: 0.42, metalness: 0.68, clearcoat: 0.1 },
    "mat_gold",
  );
  const toga = createNamedMaterial(
    "MeshStandardMaterial",
    { color: 0xe9e2d2, roughness: 0.9, metalness: 0.01 },
    "mat_toga",
  );
  const purple = createNamedMaterial(
    "MeshStandardMaterial",
    { color: 0x5e2358, roughness: 0.85, metalness: 0.02 },
    "mat_imperial_purple",
  );
  const royalSkin = createNamedMaterial(
    "MeshStandardMaterial",
    { color: 0xc08a5e, roughness: 0.85, metalness: 0 },
    "mat_royal_skin",
  );
  const guardTunic = createNamedMaterial(
    "MeshStandardMaterial",
    { color: 0x551d16, roughness: 0.92, metalness: 0.02 },
    "mat_guard_tunic",
  );
  const iron = createNamedMaterial(
    "MeshPhysicalMaterial",
    { color: 0x9aa0a6, roughness: 0.38, metalness: 0.82 },
    "mat_royal_iron",
  );
  const voidMat = createNamedMaterial(
    "MeshBasicMaterial",
    { color: 0x24160f },
    "mat_void",
  );

  const base = new THREE.Mesh(new THREE.BoxGeometry(11.6, 4.35, 4.8), stone);
  base.name = "base";
  base.position.y = 2.18;
  root.add(base);

  const royalFacade = new THREE.Mesh(new THREE.BoxGeometry(9.55, 2.02, 0.42), cloth);
  royalFacade.name = "royalBalconyFront";
  royalFacade.position.set(0, 3.88, 2.47);
  root.add(royalFacade);

  const royalFacadeTop = new THREE.Mesh(new THREE.BoxGeometry(9.75, 0.18, 0.5), gold);
  royalFacadeTop.name = "royalBalconyGoldLip";
  royalFacadeTop.position.set(0, 4.96, 2.48);
  root.add(royalFacadeTop);

  const royalFacadeBase = new THREE.Mesh(new THREE.BoxGeometry(9.35, 0.14, 0.44), gold);
  royalFacadeBase.name = "royalBalconyBaseLip";
  royalFacadeBase.position.set(0, 2.82, 2.48);
  root.add(royalFacadeBase);

  // the royal loggia: stone back wall and side piers framing the emperor
  // instead of one giant blank slab that stretched its texture into blobs
  const backWall = new THREE.Mesh(new THREE.BoxGeometry(8.6, 3.4, 0.7), stone);
  backWall.name = "loggiaBack";
  backWall.position.set(0, 6.2, -1.55);
  root.add(backWall);

  for (const side of [-1, 1]) {
    const pier = new THREE.Mesh(new THREE.BoxGeometry(1.7, 3.4, 2.6), stone);
    pier.name = side === -1 ? "loggiaPierLeft" : "loggiaPierRight";
    pier.position.set(side * 3.6, 6.2, -0.2);
    root.add(pier);
  }

  const loggiaShade = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 3.0), voidMat);
  loggiaShade.name = "loggiaShade";
  loggiaShade.position.set(0, 6.2, -1.18);
  root.add(loggiaShade);

  const gate = new THREE.Mesh(new THREE.PlaneGeometry(2.7, 3.1), voidMat);
  gate.name = "mainGate";
  gate.position.set(0, 1.85, 2.58);
  root.add(gate);

  for (let step = 0; step < 8; step += 1) {
    const stair = new THREE.Mesh(new THREE.BoxGeometry(8.2 - step * 0.56, 0.28, 1.04), stone);
    stair.name = `step_${step}`;
    stair.position.set(0, 0.18 + step * 0.18, 3.62 + step * 0.6);
    root.add(stair);
  }

  for (const x of [-4.32, 4.32]) {
    const column = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 3.32, 20), gold);
    column.name = x < 0 ? "royalColumnLeft" : "royalColumnRight";
    column.position.set(x, 6.12, 2.08);
    root.add(column);

    const capital = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.18, 0.46), gold);
    capital.name = x < 0 ? "royalCapitalLeft" : "royalCapitalRight";
    capital.position.set(x, 7.84, 2.08);
    root.add(capital);

    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.16, 0.44), gold);
    foot.name = x < 0 ? "royalColumnFootLeft" : "royalColumnFootRight";
    foot.position.set(x, 4.42, 2.08);
    root.add(foot);
  }

  const parapet = new THREE.Mesh(new THREE.BoxGeometry(8.7, 0.22, 0.35), cloth);
  parapet.name = "parapet";
  parapet.position.set(0, 5.05, 2.08);
  root.add(parapet);

  const parapetTrim = new THREE.Mesh(new THREE.BoxGeometry(8.8, 0.08, 0.42), gold);
  parapetTrim.name = "parapetTrim";
  parapetTrim.position.set(0, 5.2, 2.08);
  root.add(parapetTrim);

  // throne on a dais, emperor seated with laurel and purple sash
  const dais = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.32, 2.4), stone);
  dais.name = "throneDais";
  dais.position.set(0, 4.76, 0.55);
  root.add(dais);

  const throneSeat = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.34, 0.95), gold);
  throneSeat.name = "throneSeat";
  throneSeat.position.set(0, 5.2, 0.35);
  root.add(throneSeat);

  const throneBack = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.9, 0.18), cloth);
  throneBack.name = "throneBack";
  throneBack.position.set(0, 6.15, -0.12);
  root.add(throneBack);

  const throneCrest = new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.16, 0.24), gold);
  throneCrest.name = "throneCrest";
  throneCrest.position.set(0, 7.12, -0.12);
  root.add(throneCrest);

  for (const side of [-1, 1]) {
    const armrest = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.36, 0.85), gold);
    armrest.name = side === -1 ? "throneArmLeft" : "throneArmRight";
    armrest.position.set(side * 0.62, 5.52, 0.32);
    root.add(armrest);
  }

  const emperorLap = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.3, 0.78), toga);
  emperorLap.name = "emperorLap";
  emperorLap.position.set(0, 5.5, 0.62);
  root.add(emperorLap);

  const emperorTorso = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 0.52, 6, 12), toga);
  emperorTorso.name = "emperorTorso";
  emperorTorso.position.set(0, 5.98, 0.32);
  emperorTorso.rotation.x = -0.08;
  root.add(emperorTorso);

  const emperorSash = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.86, 0.07), purple);
  emperorSash.name = "emperorSash";
  emperorSash.position.set(0.08, 5.98, 0.63);
  emperorSash.rotation.z = 0.42;
  root.add(emperorSash);

  for (const side of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.09, 0.5, 4, 8), toga);
    arm.name = side === -1 ? "emperorArmLeft" : "emperorArmRight";
    arm.position.set(side * 0.42, 5.78, 0.42);
    arm.rotation.set(0.5, 0, side * -0.45);
    root.add(arm);
  }

  const emperorHead = new THREE.Mesh(new THREE.SphereGeometry(0.235, 16, 14), royalSkin);
  emperorHead.name = "emperorHead";
  emperorHead.position.set(0, 6.56, 0.4);
  root.add(emperorHead);

  const laurel = new THREE.Mesh(new THREE.TorusGeometry(0.215, 0.035, 8, 18), gold);
  laurel.name = "emperorLaurel";
  laurel.position.set(0, 6.66, 0.38);
  laurel.rotation.x = Math.PI / 2 - 0.32;
  root.add(laurel);

  // praetorian guards flanking the box, toga senators behind
  for (const side of [-1, 1]) {
    const guard = new THREE.Group();
    guard.name = side === -1 ? "praetorianLeft" : "praetorianRight";
    const guardBody = new THREE.Mesh(new THREE.CapsuleGeometry(0.24, 0.92, 4, 10), guardTunic);
    guardBody.position.y = 0.95;
    guardBody.scale.set(1.1, 1, 0.84);
    guard.add(guardBody);
    const guardHead = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 10), royalSkin);
    guardHead.position.y = 1.72;
    guard.add(guardHead);
    const guardHelm = new THREE.Mesh(
      new THREE.SphereGeometry(0.175, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.58),
      gold,
    );
    guardHelm.position.y = 1.77;
    guard.add(guardHelm);
    const spear = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 2.7, 8), createNamedMaterial(
      "MeshStandardMaterial",
      { color: 0x53371f, roughness: 0.92, metalness: 0.01 },
      `mat_spear_wood_${side}`,
    ));
    spear.position.set(side * 0.34, 1.4, 0.06);
    guard.add(spear);
    const spearTip = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.22, 8), iron);
    spearTip.position.set(side * 0.34, 2.85, 0.06);
    guard.add(spearTip);
    guard.position.set(side * 2.7, 4.6, 1.1);
    guard.rotation.y = side * -0.15;
    root.add(guard);
  }

  for (let index = 0; index < 4; index += 1) {
    const senatorSide = index % 2 === 0 ? -1 : 1;
    const senator = new THREE.Group();
    senator.name = `senator_${index}`;
    const senatorBody = new THREE.Mesh(new THREE.CapsuleGeometry(0.21, 0.8, 4, 10), toga);
    senatorBody.position.y = 0.85;
    senatorBody.scale.set(1.08, 1, 0.84);
    senator.add(senatorBody);
    const senatorHead = new THREE.Mesh(new THREE.SphereGeometry(0.15, 12, 10), royalSkin);
    senatorHead.position.y = 1.55;
    senator.add(senatorHead);
    senator.position.set(senatorSide * (1.55 + Math.floor(index / 2) * 0.85), 4.6, -0.35 + (index % 2) * 0.25);
    senator.rotation.y = senatorSide * 0.18;
    root.add(senator);
  }

  const canopyRoof = new THREE.Mesh(new THREE.BoxGeometry(9.95, 0.28, 3.95), cloth);
  canopyRoof.name = "canopyRoof";
  canopyRoof.position.set(0, 7.9, 0.38);
  root.add(canopyRoof);

  const canopyFringe = new THREE.Mesh(new THREE.BoxGeometry(10.1, 0.1, 0.16), gold);
  canopyFringe.name = "canopyFringe";
  canopyFringe.position.set(0, 7.72, 2.38);
  root.add(canopyFringe);

  const canopyFront = new THREE.Mesh(new THREE.PlaneGeometry(9.95, 0.46, 28, 8), cloth);
  canopyFront.name = "canopyFront";
  canopyFront.position.set(0, 7.46, 2.45);
  root.add(canopyFront);

  for (const side of [-1, 1]) {
    const banner = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 1.55, 8, 14), cloth);
    banner.name = side === -1 ? "bannerLeft" : "bannerRight";
    banner.position.set(side * 4.05, 4.38, 2.72);
    root.add(banner);

    const drape = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 4.0, 8, 16), cloth);
    drape.name = side === -1 ? "sideDrapeLeft" : "sideDrapeRight";
    drape.position.set(side * 4.82, 5.52, 2.22);
    drape.rotation.y = side * Math.PI * 0.06;
    root.add(drape);

    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 5.3, 10), gold);
    pole.name = side === -1 ? "poleLeft" : "poleRight";
    pole.position.set(side * 4.88, 5.92, 2.28);
    root.add(pole);

    const finial = new THREE.Mesh(new THREE.SphereGeometry(0.16, 18, 18), gold);
    finial.name = side === -1 ? "finialLeft" : "finialRight";
    finial.position.set(side * 4.88, 8.56, 2.28);
    root.add(finial);
  }

  const emblemRing = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.045, 10, 24), gold);
  emblemRing.name = "emblemRing";
  emblemRing.position.set(0, 3.9, 2.72);
  root.add(emblemRing);

  const emblem = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.08, 20), gold);
  emblem.name = "emblem";
  emblem.rotation.x = Math.PI / 2;
  emblem.position.set(0, 3.9, 2.71);
  root.add(emblem);

  setShadowFlags(root);
  return scene;
}

function createArenaGateAsset() {
  const scene = new THREE.Scene();
  const root = new THREE.Group();
  root.name = "arenaGateRoot";
  scene.add(root);

  const stone = createNamedMaterial(
    "MeshStandardMaterial",
    { color: 0xc3a47d, roughness: 0.9, metalness: 0.03 },
    "mat_gate_stone",
  );
  const wood = createNamedMaterial(
    "MeshStandardMaterial",
    { color: 0x5d3622, roughness: 0.9, metalness: 0.02 },
    "mat_gate_wood",
  );
  const iron = createNamedMaterial(
    "MeshPhysicalMaterial",
    { color: 0x4a413d, roughness: 0.34, metalness: 0.78 },
    "mat_gate_iron",
  );
  const cloth = createNamedMaterial(
    "MeshStandardMaterial",
    { color: 0xa23023, roughness: 0.9, metalness: 0.02, side: THREE.DoubleSide },
    "mat_gate_cloth",
  );

  const arch = new THREE.Mesh(new THREE.BoxGeometry(4.8, 5.4, 1.3), stone);
  arch.name = "archBlock";
  root.add(arch);

  const voidCut = new THREE.Mesh(
    new THREE.BoxGeometry(2.6, 3.3, 1.08),
    createNamedMaterial("MeshBasicMaterial", { color: 0x23160f }, "mat_gate_void"),
  );
  voidCut.name = "archVoid";
  voidCut.position.set(0, -0.45, 0.16);
  root.add(voidCut);

  const lintel = new THREE.Mesh(new THREE.BoxGeometry(2.96, 0.32, 1.28), stone);
  lintel.name = "lintel";
  lintel.position.set(0, 1.36, 0);
  root.add(lintel);

  const doorLeft = new THREE.Mesh(new THREE.BoxGeometry(1.08, 2.88, 0.12), wood);
  doorLeft.name = "doorLeft";
  doorLeft.position.set(-0.62, -0.62, 0.58);
  root.add(doorLeft);

  const doorRight = new THREE.Mesh(new THREE.BoxGeometry(1.08, 2.88, 0.12), wood);
  doorRight.name = "doorRight";
  doorRight.position.set(0.62, -0.62, 0.58);
  root.add(doorRight);

  for (const side of [-1, 1]) {
    for (let index = 0; index < 4; index += 1) {
      const strap = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.18, 0.18), iron);
      strap.name = `strap_${side}_${index}`;
      strap.position.set(side * 0.62, -1.6 + index * 0.88, 0.7);
      root.add(strap);
    }

    const banner = new THREE.Mesh(new THREE.PlaneGeometry(0.76, 2.8, 8, 18), cloth);
    banner.name = side === -1 ? "gateBannerLeft" : "gateBannerRight";
    banner.position.set(side * 2.28, 0.32, 0.52);
    root.add(banner);
  }

  setShadowFlags(root);
  return scene;
}

async function writeGltfFile(targetPath, scene, animations = []) {
  const exported = await exportScene(scene, animations);
  await writeFile(targetPath, JSON.stringify(exported, null, 2), "utf8");
}

async function main() {
  await mkdir(fightersDir, { recursive: true });
  await mkdir(propsDir, { recursive: true });

  const fighterAsset = createFighterAsset();
  await writeGltfFile(path.join(fightersDir, "gladiator_base.gltf"), fighterAsset.scene, fighterAsset.animations);
  await writeGltfFile(path.join(propsDir, "imperial_box.gltf"), createImperialBoxAsset());
  await writeGltfFile(path.join(propsDir, "arena_gate.gltf"), createArenaGateAsset());

  console.log("Generated local arena assets.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
