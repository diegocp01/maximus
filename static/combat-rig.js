// World-space constraints on top of the authored animation clips. Both fighters
// share these temporaries: three.js solves their hierarchies sequentially.
import { Matrix4, Quaternion, Vector3, MathUtils } from "three";
import { cuts } from "./assets/fighters/swordplay.js";
import { idle, gait } from "./assets/fighters/motion.js";
import { transfer, retreat, regain } from "./assets/fighters/ajian.js";

const { clamp, lerp, smoothstep } = MathUtils;
const inverse = new Matrix4();
const basis = new Matrix4();
const axis = new Vector3();
const joint = new Vector3();
const direction = new Vector3();
const pole = new Vector3();
const target = new Vector3();
const normal = new Vector3();
const up = new Vector3();
const right = new Vector3();
const hand = new Vector3();
const grip = new Vector3();
const crossing = new Vector3();
const rest = new Vector3(0, -1, 0);
const rotation = new Quaternion();
const FRONT = 0.96;
const REAR = 1.04;
const TRACK = 0.4;
const MIN_STRIDE = 0.61;
const MAX_STRIDE = 2.49;
function turn(v, p) {
  return v.applyAxisAngle(vertical, p.yaw);
}

function around(v, p) {
  v.x -= p.x;
  v.z -= p.z;
  turn(v, p);
  v.x += p.x;
  v.z += p.z;
  return v;
}

const vertical = new Vector3(0, 1, 0);

function sample(clip, frame, channel) {
  const first = Math.floor(frame);
  return lerp(clip[first][channel], clip[(first + 1) % clip.length][channel], frame - first) * 0.001;
}

// Layer a planted weight transfer under the breathing cycle. Use Ajian's
// two-step loss of balance on impact, scaled down for a fighter in guard.
// Both the catch and its counter-rotation finish inside the existing stun.
function capturePose(player, feet, dt, fatigue) {
  const m = player.fighter.motion;
  m.idleFrame = ((m.idleFrame ?? m.phase * 10) + dt * 24 * (1 + fatigue * 0.17)) % idle.length;
  m.shiftFrame = ((m.shiftFrame ?? m.phase * 12) + dt * 10) % transfer.length;
  const strength =
    player.hurtTimer > 0
      ? 0.33
      : player.reactionType === "block"
        ? 0.14
        : player.reactionType === "parry"
          ? 0.09
          : 0;
  const catchFrame = (regain.length - 1) * clamp(1 - player.reactionTimer / player.reactionDuration, 0, 1);
  const shift = 0.61 - (player.attack || player.blockTimer > 0 ? 0.34 : 0);
  const mix = feet.active ? Math.sin(Math.PI * feet.t) : 0;
  const step = feet.retreat ? retreat : gait;
  const pose = (m.captured ??= new Float32Array(10));
  const follow = 1 - Math.exp(-dt * 30);
  for (let i = 0; i < pose.length; i++) {
    const rest = sample(idle, m.idleFrame, i) + sample(transfer, m.shiftFrame, i) * (i === 8 ? 0.16 : shift);
    let value = lerp(rest, sample(step, feet.frame, i), mix);
    if (strength) value += sample(regain, catchFrame, i) * strength * player.reactionStrength;
    pose[i] = lerp(pose[i], value, follow);
  }
  return pose;
}

// Map the captured wrist, elbow and trunk to the current strike clock.
// The IK pass takes over near impact, then fades back to the recorded arc.
function sampleCut(m, attack) {
  const stroke = (m.stroke ??= new Float32Array(7));
  const clip = cuts[attack?.take];
  if (!clip) {
    m.cutWeight = 0;
    return stroke;
  }
  const t = attack.elapsed,
    hit = attack.hitStart;
  const phase = t <= hit ? t / hit : 1 + (t - hit) / (attack.duration - hit);
  const frame = clamp(12 * phase, 0, 24);
  for (let i = 0; i < stroke.length; i++) stroke[i] = sample(clip, frame, i);
  m.cutWeight = smoothstep(phase, 0, 0.34) * (1 - smoothstep(phase, 1.38, 1.98));
  if (attack.bindAt != null) m.cutWeight *= 1 - smoothstep(t - attack.bindAt, 0, 0.07);
  return stroke;
}

// Law of cosines in the upper bone's parent space. Solving in this space
// handles the mirrored fighter without ever decomposing a reflected matrix.
// Pole and target are in world coordinates. End is the lower bone's attachment.
function reach(upper, lower, end, target, pole, legFacing = 0) {
  inverse.copy(upper.parent.matrixWorld).invert();
  const a = lower.position.length();
  const b = end.position.length();
  axis.copy(target).applyMatrix4(inverse).sub(upper.position);
  const d = clamp(axis.length(), Math.abs(a - b) + 0.001, a + b - 0.001);
  axis.normalize();
  const offset = (d * d + a * a - b * b) / (2 * d);
  const height = Math.sqrt(Math.max(0, a * a - offset * offset));
  if (legFacing) {
    // Intersect the possible knee positions with the vertical plane running
    // through heel and toe. As the hips drift sideways the knee stays over
    // the instep, and the patella and greave face the same way as the foot.
    right.crossVectors(vertical, pole).transformDirection(inverse).multiplyScalar(legFacing);
    joint.crossVectors(axis, right).normalize();
    direction.crossVectors(joint, axis);
    const side = clamp(
      ((d - offset) * axis.dot(right)) / Math.max(0.001, direction.dot(right)),
      -height,
      height,
    );
    joint
      .multiplyScalar(Math.sqrt(Math.max(0, height * height - side * side)))
      .addScaledVector(direction, side);
    joint.addScaledVector(axis, offset);
    direction.copy(axis).multiplyScalar(d).sub(joint);
    // Both segments are authored along local -Y with their front on +Z.
    normal.crossVectors(right, up.copy(joint).negate().normalize()).normalize();
    right.crossVectors(up, normal);
    upper.quaternion.setFromRotationMatrix(basis.makeBasis(right, up, normal));
    up.copy(direction).negate().normalize();
    normal.crossVectors(right, up).normalize();
    right.crossVectors(up, normal);
    lower.quaternion.setFromRotationMatrix(basis.makeBasis(right, up, normal));
    lower.quaternion.premultiply(rotation.copy(upper.quaternion).invert());
    return;
  }
  joint.copy(pole).transformDirection(inverse);
  joint
    .addScaledVector(axis, -joint.dot(axis))
    .normalize()
    .multiplyScalar(height)
    .addScaledVector(axis, offset);
  direction.copy(axis).multiplyScalar(d).sub(joint).normalize();
  upper.quaternion.setFromUnitVectors(rest, joint.normalize());
  direction.applyQuaternion(rotation.copy(upper.quaternion).invert());
  lower.quaternion.setFromUnitVectors(axis.copy(end.position).normalize(), direction);
  upper.updateWorldMatrix(false, false);
  lower.updateWorldMatrix(false, false);
}

// Align an attachment's local +Z and +Y using a proper right-handed basis,
// even if the world matrix contains the second fighter's reflection.
function orient(node, forward, vertical) {
  inverse.copy(node.parent.matrixWorld).invert();
  forward.transformDirection(inverse);
  vertical.transformDirection(inverse);
  right.crossVectors(vertical, forward).normalize();
  vertical.crossVectors(forward, right);
  node.quaternion.setFromRotationMatrix(basis.makeBasis(right, vertical, forward));
}

function makeFoot(fighter, sign, p) {
  const { facing } = p;
  const front = sign > 0;
  const hip = front ? fighter.rightLeg : fighter.leftLeg;
  const knee = front ? fighter.rightKnee : fighter.leftKnee;
  const foot = front ? fighter.rightFoot : fighter.leftFoot;
  const sole = fighter.soles[front ? 1 : 0];
  if (!sole.geometry.boundingBox) sole.geometry.computeBoundingBox();
  // Measure the back of the curved heel in ankle space once. A box around
  // the turned-out sandal would leave its heel floating when rolling back.
  sole.parent.updateMatrix();
  sole.updateMatrix();
  basis.multiplyMatrices(sole.parent.matrix, sole.matrix);
  const vertices = sole.geometry.attributes.position;
  const soleDepth = -sole.geometry.boundingBox.min.y - basis.elements[13];
  let heel = 0,
    toe = 0;
  for (let i = 0; i < vertices.count; i++) {
    target.fromBufferAttribute(vertices, i).applyMatrix4(basis);
    if (target.y > -soleDepth + 0.001) continue;
    heel = Math.max(heel, -target.z);
    toe = Math.max(toe, target.z);
  }
  const origin = turn(new Vector3(facing * (front ? FRONT : -REAR), 0, -sign * TRACK), p);
  const turnout = front ? -0.065 : 0.41;
  return {
    hip,
    knee,
    foot,
    sign,
    x: p.x + origin.x,
    z: p.z + origin.z,
    soleDepth,
    heel,
    toe,
    lift: 0,
    pitch: 0,
    thigh: knee.position.length() * fighter.root.scale.y,
    shin: foot.position.length() * fighter.root.scale.y,
    forward: turn(new Vector3(facing * Math.cos(turnout), 0, Math.sin(turnout)), p),
    turnout,
    yaw: p.yaw + facing * (Math.PI / 2 - turnout),
    target: new Vector3(),
    roll: new Quaternion(),
  };
}

// A stance is a pair of planted ankles, not a looping walk animation. Keep
// the support foot where it landed while the other catches the moving hips.
function footwork(player, opponent, dt, onStep) {
  const { fighter: f, x, z, facing } = player;
  const feet = (f.footwork ??= {
    pair: [makeFoot(f, -1, player), makeFoot(f, 1, player)],
    active: null,
    frame: 0,
    previousX: x,
    previousZ: z,
    vx: 0,
    vz: 0,
    t: 0,
    speed: 0,
    landed: false,
  });
  const c = Math.cos(player.yaw),
    s = Math.sin(player.yaw);
  const follow = 1 - Math.exp(-dt * 22);
  feet.vx = lerp(feet.vx, dt ? clamp((x - feet.previousX) / dt, -6, 6) : 0, follow);
  feet.vz = lerp(feet.vz, dt ? clamp((z - feet.previousZ) / dt, -6, 6) : 0, follow);
  feet.previousX = x;
  feet.previousZ = z;
  feet.speed = feet.vx * c - feet.vz * s;
  if (player.ko) return feet;

  const [rear, front] = feet.pair;
  const pace = clamp(Math.hypot(feet.vx, feet.vz) / 5.3, 0, 1);
  const attack = player.attack;
  const gap = Math.hypot(x - opponent.x, z - opponent.z);
  const lunge =
    attack && !attack.feint && attack.elapsed < attack.hitStart ? clamp((gap - 3.85) * 0.42, 0, 0.46) : 0;
  const duration = 0.194 - 0.042 * pace;
  for (const leg of feet.pair) {
    const along = facing * (leg === front ? FRONT + lunge - 0.16 * pace : -REAR + 0.24 * pace);
    leg.gx = x + along * c - leg.sign * TRACK * s;
    leg.gz = z - along * s - leg.sign * TRACK * c;
    leg.error = Math.hypot(leg.gx + feet.vx * duration - leg.x, leg.gz + feet.vz * duration - leg.z);
  }
  if (!feet.active && Math.max(rear.error, front.error) > 0.164) {
    const leading = feet.speed * facing > 0 ? front : rear;
    const foot =
      Math.abs(rear.error - front.error) < 0.08 ? leading : rear.error > front.error ? rear : front;
    feet.duration = duration;
    feet.start = foot.x;
    feet.startZ = foot.z;
    feet.startYaw = foot.yaw;
    feet.retreat = ((foot.gx - foot.x) * c - (foot.gz - foot.z) * s + feet.speed * duration) * facing < 0;
    feet.active = foot;
    feet.t = 0;
  }
  if (feet.active) {
    const foot = feet.active;
    const start = feet.t === 0;
    const t = (feet.t = Math.min(1, feet.t + dt / feet.duration));
    const anchor = foot === front ? rear : front;
    const along = facing * foot.sign;
    const lead = feet.duration * (1.55 - t);
    const dx = foot.gx + feet.vx * lead - anchor.x,
      dz = foot.gz + feet.vz * lead - anchor.z;
    const strideX = along * clamp((dx * c - dz * s) * along, MIN_STRIDE, MAX_STRIDE);
    const strideZ = -foot.sign * clamp(-(dx * s + dz * c) * foot.sign, 0.28, 1.43);
    const weight = start ? 1 : (1 - Math.exp(-dt * 34)) * (1 - smoothstep(t, 0.27, 0.76));
    feet.goal = lerp(feet.goal ?? foot.x, anchor.x + c * strideX + s * strideZ, weight);
    feet.goalZ = lerp(feet.goalZ ?? foot.z, anchor.z - s * strideX + c * strideZ, weight);
    feet.goalYaw = lerp(feet.goalYaw ?? foot.yaw, player.yaw + facing * (Math.PI / 2 - foot.turnout), weight);
    const step = feet.retreat ? retreat : gait;
    const half = step.length / 2;
    feet.frame = (foot.sign < 0 ? half : 0) + t * (half - 1);
    const phase = Math.sin(Math.PI * t);
    const arc = phase * phase;
    const stride = Math.hypot(feet.goal - feet.start, feet.goalZ - feet.startZ);
    const travel = smoothstep(t, 0, 1);
    const path = feet.retreat ? lerp(travel, sample(step, feet.frame, 11), 0.105 * arc) : travel;
    foot.x = lerp(feet.start, feet.goal, path);
    foot.z = lerp(feet.startZ, feet.goalZ, path);
    foot.yaw = lerp(feet.startYaw, feet.goalYaw, travel);
    foot.forward.set(Math.sin(foot.yaw), 0, Math.cos(foot.yaw));
    const captured = sample(step, feet.frame, 10);
    const envelope = Math.min(stride, 1.15) * arc;
    foot.lift = 0.107 * envelope * (0.8 + 0.2 * captured);
    foot.pitch = (feet.retreat ? -0.088 : 0.129) * Math.sin((t - 0.115) * Math.PI * 2) * envelope;
    if (t === 1) {
      foot.lift = 0;
      foot.pitch = 0;
      if (stride > 0.12) {
        onStep(
          player,
          foot.x + 0.25 * foot.forward.x,
          foot.z + 0.25 * foot.forward.z,
          clamp(stride * 0.68, 0.22, 1),
          Math.atan2(foot.forward.z, foot.forward.x * facing),
        );
      }
      feet.active = null;
    }
  }
  return feet;
}

function solveLegs(player, ground, fall, feet, dt) {
  const { fighter: f, facing, z, y } = player;
  const scale = f.root.scale.y;
  const torso = f.torso;
  torso.updateWorldMatrix(true, false);
  let lowerBy = 0;
  for (const leg of feet.pair) {
    const { sign } = leg;
    // Pivot the back sandal on the ball of the foot as the hips pass it.
    const extension =
      ((player.x - leg.x) * Math.cos(player.yaw) - (z - leg.z) * Math.sin(player.yaw)) * facing;
    const peel = sign < 0 ? 0.245 * smoothstep(extension, 0.98, 1.8) : 0;
    const roll = lerp(-peel - leg.pitch, sign > 0 ? 1 : 0.84, fall);
    // Account for toe clearance inside the captured swing arc. Adding
    // clearance twice made the ankle kick as the sandal changed pitch.
    const contactY = leg.soleDepth * Math.cos(roll) + (roll > 0 ? leg.heel : -leg.toe) * Math.sin(roll);
    const pivotY = leg.soleDepth * Math.cos(peel) + leg.toe * Math.sin(peel);
    const footY = ground + y + Math.max(scale * contactY, scale * pivotY + leg.lift * (1 - fall));
    around(target.set(player.x + facing * (2.22 + 0.36 * sign), footY, z - sign * TRACK), player);
    leg.target.set(lerp(leg.x, target.x, fall), footY, lerp(leg.z, target.z, fall));
    const pivot = scale * (leg.toe * (1 - Math.cos(peel)) + leg.soleDepth * Math.sin(peel));
    leg.target.addScaledVector(leg.forward, pivot * (1 - fall));
    leg.roll.setFromAxisAngle(axis.set(1, 0, 0), -roll);
    target.copy(leg.hip.position).applyMatrix4(torso.matrixWorld);
    const dx = target.x - leg.target.x;
    const dz = target.z - leg.target.z;
    // The hip may sit to either side of the heel-to-toe plane. Reserve the
    // corresponding part of the thigh length before checking vertical reach.
    const sideways = (dx * leg.forward.z - dz * leg.forward.x) * (1 - fall);
    const projected = Math.sqrt(Math.max(0, leg.thigh ** 2 - sideways ** 2));
    // Retain flexion in the sagittal plane, including on a wide plant.
    const reach = projected + leg.shin - lerp(0.049, 0.007, fall);
    const available = Math.sqrt(Math.max(0, reach ** 2 - dx * dx - dz * dz + sideways ** 2));
    const gap = target.y - footY - available;
    const cushion = 0.19 * (1 - fall);
    const drop = gap >= cushion ? gap : gap <= -cushion ? 0 : (gap + cushion) ** 2 / (4 * cushion);
    lowerBy = Math.max(lowerBy, drop);
  }
  // Recover gradually when the limiting foot leaves the ground.
  lowerBy = feet.drop = Math.max(lowerBy, (feet.drop ?? 0) * Math.exp(-dt * 10) * (1 - fall));
  if (lowerBy > 0) {
    f.poseRoot.position.y -= lowerBy / scale;
    torso.updateWorldMatrix(true, false);
  }
  for (const leg of feet.pair) {
    reach(leg.hip, leg.knee, leg.foot, leg.target, leg.forward, facing);
    leg.hip.updateWorldMatrix(false, false);
    leg.knee.updateWorldMatrix(false, false);
    normal.set(0, 0, 1).applyQuaternion(leg.roll);
    up.set(0, 1, 0).applyQuaternion(leg.roll);
    normal.applyAxisAngle(vertical, leg.yaw);
    up.applyAxisAngle(vertical, leg.yaw);
    orient(leg.foot, normal, up);
  }
}

function solveShield(player, fall, drive, load, breath) {
  const { fighter: f, facing, x, z } = player;
  const brace = f.motion.block;
  const guard = player.guard;
  const sweep = guard.parry ? Math.sin(Math.min(1, player.guardAge / 0.31) * Math.PI) : 0;
  const recoil = player.reactionType === "block" ? f.motion.reaction : 0;
  const sinceHit = player.reactionDuration - player.reactionTimer;
  const ring = recoil * Math.sin(sinceHit * 42) * Math.exp(-sinceHit * 8);
  const advance = -0.245 + brace * 1.81 - drive * 0.16 - recoil * 0.22 + load * 0.11 + f.motion.probe * 0.1;
  const height = f.spineRig.matrixWorld.elements[13] + 0.31 + brace * (0.5 + guard.height) + breath * 0.08;
  target.set(x + facing * advance, height, z + 1.56 - brace * (1.59 - guard.bias * (1 + sweep)));
  hand.set(x - facing * 0.8, 0.49, z + 1.7);
  target.lerp(hand, fall);
  normal.set(
    facing * (0.46 + brace * 0.52),
    0.04 + recoil * 0.28 + fall * 3.8,
    0.88 - brace * 0.71 + ring * 0.29 + guard.bias * brace * (0.38 + sweep),
  );
  normal.normalize();
  up.set(facing * (0.18 - brace * 0.26 + ring * 0.18), 1 - fall, -fall);
  around(target, player);
  turn(normal, player);
  turn(up, player);
  // The shield follows the fist at the inside of the handle. If the arm
  // reaches full extension, keep the handle in the fist rather than pull
  // the board away from the forearm.
  const handle = 0.34 * f.shield.scale.z * f.root.scale.y;
  target.addScaledVector(normal, -handle);
  // The hurt clip throws the shoulder forward. Give the board room to
  // travel with it, then keep the elbow on the inside of the grip plane.
  hand.copy(f.shieldArm.position).applyMatrix4(f.spineRig.matrixWorld);
  axis.subVectors(target, hand);
  target.addScaledVector(normal, Math.max(0, 0.26 - axis.dot(normal)));
  axis.subVectors(target, hand).normalize();
  direction.copy(normal).addScaledVector(axis, -axis.dot(normal));
  pole.set(-facing * (0.54 + 0.22 * brace), -0.99 + 0.27 * brace + 1.15 * fall, 0.27 + 0.08 * brace);
  turn(pole, player);
  const projection = pole.dot(direction) / Math.max(0.001, direction.lengthSq());
  pole.addScaledVector(direction, -Math.max(0, projection + 0.15));
  reach(f.shieldArm, f.shieldElbow, f.shieldHand, target, pole);
  orient(f.shield, normal, up);
  f.shield.position.copy(f.shieldHand.position).addScaledVector(normal, handle / f.root.scale.y);
}

// Aim at anatomy, then commit the point in world space. A sidestep after
// release can clear the edge. No awareness of the defender's guard here.
function aimAt(defender, attack, out) {
  const f = defender.fighter;
  if (attack.zone === "arm") f.swordArm.getWorldPosition(out).y -= 0.16;
  else if (attack.zone === "leg")
    out.lerpVectors(f.rightLeg.getWorldPosition(aHip), f.rightKnee.getWorldPosition(aKnee), 0.58);
  else if (attack.zone === "head") f.neckRig.getWorldPosition(out).y += 0.29;
  else f.spineRig.localToWorld(out.set(0, attack.flavor === "slash" ? 0.66 : 0.365, 0));
  const offset = attack.zone === "arm" ? 0.06 : attack.zone === "leg" ? 0.18 : 0.34;
  out.x += defender.facing * offset * Math.cos(defender.yaw);
  out.z -= defender.facing * offset * Math.sin(defender.yaw);
  return out;
}
const aHip = new Vector3(),
  aKnee = new Vector3();

function crossesBlade(fighter, point) {
  fighter.gladius.worldToLocal(target.copy(point));
  return target.y <= -0.214 && target.y >= -1.69 && target.x ** 2 + target.z ** 2 < 0.003;
}

// Opposed attacks close enough in time can bind at the strong part of
// each blade. Only resolve a parry after checking both actual blade spans.
export function solveWeapons(a, b) {
  const l = a.attack,
    r = b.attack;
  if (
    l &&
    r &&
    !l.hasHit &&
    !r.hasHit &&
    !l.feint &&
    !r.feint &&
    Math.hypot(b.x - a.x, b.z - a.z) <= Math.min(l.range, r.range) + 0.08
  ) {
    const left = l.hitStart - l.elapsed;
    const right = r.hitStart - r.elapsed;
    const lead = Math.min(left, right);
    if (Math.abs(l.aim - r.aim) < 0.8 && Math.abs(left - right) < 0.065 && lead < 0.14 && lead > -0.04) {
      crossing.set(
        (a.x + b.x) / 2 - 0.55 * Math.sin(a.yaw),
        (a.fighter.spineRig.matrixWorld.elements[13] + b.fighter.spineRig.matrixWorld.elements[13]) / 2 +
          1.28 +
          (l.aim + r.aim) * 0.65,
        (a.z + b.z) / 2 - 0.55 * Math.cos(a.yaw),
      );
      const bind = 1 - smoothstep(lead, 0.03, 0.14);
      solveSword(a, b, bind);
      solveSword(b, a, bind);
      if (bind < 1) return null;
      if (crossesBlade(a.fighter, crossing) && crossesBlade(b.fighter, crossing)) return crossing;
    }
  }
  solveSword(a, b);
  solveSword(b, a);
  return null;
}

function solveSword(player, opponent, bind = 0) {
  const { fighter: f, x, z, facing, attack } = player;
  const { fall, load, breath, probe, smooth } = f.motion;
  const bound = attack?.bindAt != null;
  const drive = bound ? 1 - smoothstep(attack.elapsed - attack.bindAt, 0.012, 0.135) : bind || f.motion.drive;
  const deflection = bound ? f.motion.reaction * (1 - drive) : 0;
  const chop = attack?.flavor === "slash";
  const lift = chop ? load : 0;
  const recoil = player.hurtTimer > 0 ? f.motion.reaction : 0;
  const parry = player.reactionType === "blocked" ? f.motion.reaction : 0;
  const guard = f.motion.block;
  const height = f.spineRig.matrixWorld.elements[13];
  const victory = f.activeClip === "victory" ? smoothstep(f.activeAction.time, 0, 0.28) : 0;
  if (victory === 1) {
    f.hand.quaternion.identity();
    return;
  }

  // Intersect the shoulder's reach with a sphere one blade length from
  // contact. A nearby shield catches the tip by folding the arm outward.
  hand.set(
    x + facing * (1.73 - load * 0.71 - guard * 0.68 - recoil * 0.36 + probe * 0.17),
    height + 0.56 + lift * 1.37 + load * 0.23 + guard * 0.13 + breath * 0.07 - probe * 0.11,
    z - 0.68 - guard * 0.32 - load * 0.3,
  );
  around(hand, player);
  const { stroke, cutWeight } = f.motion;
  if (cutWeight) {
    // Fit a captured swing around the shield side of the body. Root yaw
    // and approach are already accounted for by the shoulder transform.
    grip.copy(f.swordArm.position).applyMatrix4(f.spineRig.matrixWorld);
    grip.add(
      turn(
        axis.set(
          facing * (0.24 + 1.28 * Math.max(0.06, stroke[0])),
          1.59 * stroke[1],
          clamp(stroke[2] * 0.99, -1.05, 0.31),
        ),
        player,
      ),
    );
    hand.lerp(grip, 0.84 * cutWeight);
  }
  if (bind || bound) {
    target.copy(bound ? attack.contact : crossing);
    // Open the opposing wrists at different heights so the edges cross
    // instead of running parallel. Pull the grips apart on the rebound.
    if (attack.reflection) {
      // Preserve the wrist position on first contact. The panel normal
      // sends the sword back out of the bind before the elbow retracts.
      attack.boundGrip ??= f.motion.lastGrip.clone();
      hand.lerp(attack.boundGrip, drive);
    } else {
      grip.set(x + facing * 1.89, height + 0.44 + facing * 0.13, z - 0.81);
      hand.lerp(around(grip, player), drive);
    }
    hand.addScaledVector(
      attack.reflection ?? turn(axis.set(facing * 0.28, 0.62, -0.57), player),
      deflection * 0.78,
    );
  } else if (attack) {
    if (attack.contact) target.copy(attack.contact);
    else if (attack.aimPoint) target.copy(attack.aimPoint);
    else {
      aimAt(opponent, attack, target);
      if (attack.elapsed >= attack.hitStart - 0.153) attack.aimPoint = target.clone();
    }
    grip.copy(f.swordArm.position).applyMatrix4(f.spineRig.matrixWorld);
    axis.subVectors(target, grip);
    const distance = Math.max(axis.length(), 0.001);
    const blade = 1.61 * f.root.scale.y;
    const extension = clamp(distance - blade + 0.1, 1.47, 1.99);
    const along = (extension * extension + distance * distance - blade * blade) / (2 * distance);
    axis.normalize();
    turn(direction.set(0, chop ? 0.83 : -0.36, -1), player);
    direction.addScaledVector(axis, -direction.dot(axis)).normalize();
    grip
      .addScaledVector(axis, along)
      .addScaledVector(direction, Math.sqrt(Math.max(0, extension ** 2 - along ** 2)));
    hand.lerp(grip, drive);
    // Chamber the point before extending the elbow. Body and low cuts
    // approach from the side, high cuts keep the overhead arc.
    if (attack.zone !== "arm") {
      const feed = smoothstep(attack.elapsed, attack.hitStart - 0.205, attack.hitStart - 0.112);
      hand.addScaledVector(
        turn(axis.set(0, attack.zone === "leg" ? -0.74 : chop ? -0.66 : -0.13, 0.53), player),
        feed * (1 - 0.35 * drive),
      );
    }
  }
  hand.lerp(around(grip.set(x - facing * 0.52, 0.32, z - 1.86), player), fall);
  if (victory) hand.lerp(f.hand.getWorldPosition(grip), victory);
  // The hand decelerates after an interrupted strike. Blend out damping
  // by the end of the extension to keep the edge exactly on target.
  const follow = Math.max(smooth, drive, victory, fall);
  f.motion.lastGrip ??= hand.clone();
  hand.copy(f.motion.lastGrip.lerp(hand, follow));
  pole.set(-facing * 0.12, -1 + lift * 1.24 + 1.08 * fall, -0.38 - lift * 0.4);
  if (cutWeight) pole.y = lerp(pole.y, stroke[3] - 0.21, 0.68 * cutWeight);
  reach(f.swordArm, f.swordElbow, f.hand, hand, turn(pole, player));

  // Preserve the actual grip. Rotate the hand and the gladius together.
  // Bring a resting point upright as the other fighter closes. Leave
  // blade binds, committed attacks and the shield guard to their own IK.
  const threat = attack || player.ko ? 0 : (opponent.fighter.motion.drive ?? 0) * (1 - guard);
  const angle =
    0.68 +
    threat * 0.49 +
    breath * 0.035 +
    lift * 0.76 -
    load * 0.22 +
    guard * 0.45 -
    recoil * 0.52 +
    parry * 0.4 +
    deflection * (attack?.rebound ?? 0) * 1.65 +
    probe * 0.12 +
    (player.id === "p1" ? 0.08 : -0.1);
  axis.set(facing * Math.cos(angle), Math.sin(angle), player.id === "p1" ? -0.03 : -0.18).normalize();
  if (cutWeight) {
    axis.z += stroke[2] * 0.72 * cutWeight;
    axis.y += stroke[1] * 0.54 * cutWeight;
    axis.normalize();
  }
  turn(axis, player);
  if (attack?.reflection) axis.addScaledVector(attack.reflection, deflection * 1.36).normalize();
  if (attack) {
    grip.copy(f.hand.position).applyMatrix4(f.swordElbow.matrixWorld);
    const aim =
      attack.zone === "head" || bound || bind
        ? drive
        : smoothstep(attack.elapsed, attack.hitStart - 0.177, attack.hitStart - 0.063) *
          (1 - smoothstep(attack.elapsed, attack.retractAt ?? attack.hitEnd, attack.duration));
    axis.lerp(direction.subVectors(target, grip).normalize(), attack.feint ? 0.43 * aim : aim);
  }
  axis.lerp(turn(direction.set(facing, -0.05, -0.37), player), fall).normalize();
  f.motion.lastAim ??= axis.clone();
  axis.copy(f.motion.lastAim.lerp(axis, follow).normalize());
  inverse.copy(f.swordElbow.matrixWorld).invert();
  axis.transformDirection(inverse);
  f.hand.quaternion.setFromUnitVectors(rest, axis);
  if (victory) f.hand.quaternion.slerp(rotation.identity(), victory);
}

export function poseCombatant(player, opponent, ground, elapsed, dt, onStep, onFall) {
  const { fighter: f, facing, x, y, z, attack } = player;
  const m = f.motion;
  const feet = footwork(player, opponent, dt, onStep);
  const strike = attack ? attack.hitStart : 0;
  const load = attack
    ? smoothstep(attack.elapsed, 0, strike - 0.09) * (1 - smoothstep(attack.elapsed, strike - 0.09, strike))
    : 0;
  // Keep the point extended until contact or a clean miss. An opponent
  // can step back into reach during the last frames of an attack.
  const release = attack?.bindAt ?? attack?.retractAt ?? attack?.hitEnd;
  const drive = attack
    ? (attack.feint ? 0.42 : 1) *
      smoothstep(attack.elapsed, strike - 0.115, strike) *
      (1 - smoothstep(attack.elapsed, release, attack.bindAt ? release + 0.12 : attack.duration - 0.04))
    : 0;
  const collapse = player.ko ? f.activeAction.time : 0;
  const fall = smoothstep(collapse, 0.14, 0.73);
  const impact = smoothstep(collapse, 0.69, 0.74) * (1 - smoothstep(collapse, 0.74, 0.84));
  const fatigue = player.fatigue;
  const evasion = player.step?.evasion;
  const dip = evasion ? Math.sin((Math.PI * player.stepTime) / player.step.seconds) : 0;
  const duck = dip * (evasion === 2 ? 1 : 0.32);
  const pose = capturePose(player, feet, dt, fatigue);
  const stroke = sampleCut(m, attack);
  m.phase += dt * (2.05 + fatigue * 1.18);
  const breath = Math.sin(m.phase) * (1 + fatigue * 0.56) * (1 - fall);
  const travel = feet.speed * facing;
  const block = player.blockTimer > 0 && !player.ko ? 1 : 0;
  m.block = lerp(m.block, block, 1 - Math.exp(-dt * (block ? 22 : 10)));
  m.probe = Math.sin(m.phase * 1.4) * Math.cos(elapsed * 1.7) * (1 - m.block) * (1 - drive) * (1 - fall);
  m.smooth = 1 - Math.exp(-dt * 24);
  m.reaction = lerp(
    m.reaction,
    (player.reactionStrength * player.reactionTimer) / player.reactionDuration,
    1 - Math.exp(-dt * 32),
  );
  const stagger = player.hurtTimer > 0 ? m.reaction : 0;
  const cut = player.reactionType === "slash" ? stagger : 0;
  const bump = player.reactionType === "block" ? m.reaction : 0;
  const scale = f.root.scale.y;
  const hip = f.leftLeg.position.y;
  // Start from straight-leg height and reserve room for the guard.
  const support = feet.pair[0];
  const stance =
    support.thigh +
    support.shin +
    scale * support.soleDepth -
    0.18 -
    0.134 * Math.min(1, Math.abs(travel) / 4.6) -
    0.14 * m.block -
    0.09 * load -
    0.245 * drive -
    0.06 * stagger -
    0.08 * bump +
    breath * 0.028 +
    pose[0] * 1.3 +
    stroke[6] * m.cutWeight * 1.86 -
    fatigue * 0.095 -
    0.43 * duck -
    0.12 * (1 - player.balance / 100);
  // Let weight settle before recovering from a change in guard.
  m.hipHeight = lerp(m.hipHeight ?? stance, stance, 1 - Math.exp(-dt * 21));
  const hipY = ground + y + lerp(m.hipHeight, 0.51, smoothstep(collapse, 0.09, 0.68)) + impact * 0.075;
  const transfer = 0.34 * drive - 0.085 * load + m.block * 0.06 - 0.13 * stagger;
  m.lean = lerp(m.lean ?? transfer, transfer, m.smooth);
  const weight = m.lean * (1 - fall);
  f.root.position.set(x + facing * weight, ground + y, z + pose[1] * 2.3 * (1 - fall));
  around(f.root.position, player);
  f.root.rotation.set(0, player.yaw + facing * (0.9 + pose[2] * (1 - fall)), 0);
  f.poseRoot.position.set(0, (hipY - f.root.position.y) / scale - hip, 0);

  if (player.ko) {
    // Rotate around the pelvis, not the scene origin. The original clip is
    // keyed about the floor, so its uncorrected legs tunnel under the sand.
    f.torso.rotation.set(-1.56 * fall + impact * 0.045, 0, 0);
    f.torso.position.set(0, hip, 0);
    f.torso.position.sub(axis.set(0, hip, 0).applyQuaternion(f.torso.quaternion));
    f.spineRig.rotation.x *= 1 - fall;
    f.neckRig.rotation.x *= 1 - fall;
    if (collapse >= 0.69 && !feet.landed) {
      feet.landed = true;
      around(target.set(x - facing * 1.5, 0, z - 0.6), player);
      onFall(player, target.x, target.z);
    }
  } else {
    f.spineRig.rotation.x +=
      pose[4] +
      0.14 +
      0.32 * duck +
      breath * 0.024 +
      fatigue * 0.073 +
      travel * 0.014 -
      stagger * 0.13 +
      cut * 0.22;
    f.spineRig.rotation.z += pose[3] + pose[6] - 0.1 - drive * 0.09 + load * 0.05 + bump * 0.08 - cut * 0.1;
    f.spineRig.rotation.y +=
      pose[5] - 0.2 + m.block * 0.59 - drive * 0.15 + stagger * 0.26 - cut * 0.45 + m.probe * 0.055;
    f.spineRig.rotation.x += stroke[4] * m.cutWeight * 0.31;
    f.spineRig.rotation.y += stroke[5] * m.cutWeight * 0.25;
    // Counter-rotate the neck when the ribcage twists, retaining eye contact.
    f.neckRig.rotation.y = 0.56 - f.spineRig.rotation.y + pose[8] + stagger * 0.22;
    f.neckRig.rotation.x += pose[7] + (opponent.ko ? 0.47 : -0.095) + m.block * 0.05 - stagger * 0.17;
    f.neckRig.rotation.z += pose[9];
  }
  solveLegs(player, ground, fall, feet, dt);
  f.spineRig.updateWorldMatrix(false, false);
  solveShield(player, fall, drive, load, breath);
  m.fall = fall;
  m.drive = drive;
  m.load = load;
  m.breath = breath;
}
