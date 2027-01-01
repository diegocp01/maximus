import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import * as THREE from "three";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, "..");
const fightersDir = path.join(projectRoot, "static", "assets", "fighters");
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

function exportScene(scene, animations = []) {
  return new Promise((resolve, reject) => {
    const exporter = new GLTFExporter();
    exporter.parse(scene, (result) => resolve(result), reject, {
      binary: false,
      includeCustomExtensions: false,
      animations,
    });
  });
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
// Both leg chains and the shield arm are solved directly in combat-rig.js.
// Binding those same joints here would overwrite them on every mixer update.
// ---------------------------------------------------------------------------
const STANCE = {
  pelvisRig: [0, 0.05, 0],
  spineRig: [0.03, 0.22, -0.05],
  neckRig: [0.04, 0.32, 0],
  swordArm: [0.42, 0, 0.3],
  swordElbow: [0, 0, 1.45],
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

  // Weight transfer during the two-step advance.
  const locoT = [0, 0.12, 0.24, 0.36, 0.48, 0.6, 0.72, 0.84, 0.96];
  clips.push(
    buildClip(
      "locomotion",
      0.96,
      {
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

  // Thrust. The hips lead as the spine uncoils.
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

  // Head whip and recoil.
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

  // Brace behind the raised shield.
  const blockT = [0, 0.1, 0.2, 0.32, 0.44];
  clips.push(
    buildClip(
      "block",
      0.44,
      {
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

  // Stagger into the fall.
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

// Only ship the articulated rig and clip data. The two gladiators get their
// distinct surfaces and equipment from static/fighter-art.js at load time.
function createFighterAsset() {
  const scene = new THREE.Scene();
  function joint(parent, name, x = 0, y = 0, z = 0, rotation = STANCE[name]) {
    const group = new THREE.Group();
    group.name = name;
    group.position.set(x, y, z);
    if (rotation) group.rotation.set(...rotation);
    parent.add(group);
    return group;
  }
  const torso = joint(joint(scene, "fighterRoot", 0, 0.02), "torso");
  joint(torso, "pelvisRig", 0, 1.62);
  const spine = joint(torso, "spineRig", 0, 1.98);
  const neck = joint(spine, "neckRig", 0, 1.14, 0.03);
  joint(joint(neck, "helmetRig"), "crest", 0, 0.749, 0.014);

  const sword = joint(spine, "swordArm", 0.583, 0.834, 0.015);
  const elbow = joint(sword, "swordElbow", 0, -0.785);
  joint(joint(elbow, "swordHand", 0, -0.755), "gladius", 0, -0.02);

  const shield = joint(spine, "shieldArm", -0.583, 0.834, 0.015);
  const forearm = joint(shield, "shieldElbow", 0, -0.785);
  joint(forearm, "shieldRound", -0.44, -0.38, 0.04, [0.1, -1.3, 0.05]).scale.setScalar(0.78);
  joint(forearm, "shieldRect", -0.52, -0.44, 0.06, [-0.54, -0.825, -1.174]).scale.setScalar(0.95);

  for (const sign of [-1, 1]) {
    const key = sign < 0 ? "left" : "right";
    const leg = joint(torso, key + "Leg", sign * 0.268, 1.43, sign * 0.025);
    const knee = joint(leg, key + "Knee", 0, -1.27);
    const foot = joint(knee, key + "Foot", 0, -1.23, 0);
    const sandal = joint(foot, key + "LegSandalRig", 0, 0, 0, [0, -Math.PI / 2, 0]);
    sandal.position.set(0.205, -0.161, 0).applyQuaternion(sandal.quaternion);
  }
  return { scene, animations: createFighterClips() };
}

async function writeGltfFile(targetPath, scene, animations = []) {
  const exported = await exportScene(scene, animations);
  await writeFile(targetPath, JSON.stringify(exported), "utf8");
}

async function main() {
  await mkdir(fightersDir, { recursive: true });

  const fighterAsset = createFighterAsset();
  await writeGltfFile(path.join(fightersDir, "gladiator_base.gltf"), fighterAsset.scene, fighterAsset.animations);

  console.log("Generated gladiator rig and animation clips.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
