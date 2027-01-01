import { Vector3, Matrix4, Ray, Line3, MathUtils } from "three";

const { clamp } = MathUtils;
const start = new Vector3(),
  end = new Vector3(),
  velocity = new Vector3();
const a = new Vector3(),
  b = new Vector3(),
  normal = new Vector3();
const inv = new Matrix4(),
  ray = new Ray(),
  bone = new Line3();
const edge = new Vector3(),
  skin = new Vector3(),
  point = new Vector3();

// Intersect the curved panel in its own coordinates. These are the same
// dimensions as buildShield in fighter-art, including the raised umbo.
function panel(shield) {
  const rectangular = shield.name === "shieldRect";
  inv.copy(shield.matrixWorld).invert();
  a.copy(start).applyMatrix4(inv);
  b.copy(end).applyMatrix4(inv);
  const plane = (t) => {
    point.lerpVectors(a, b, t);
    const { x, y, z } = point;
    const r = (x * x + y * y) / 0.656 ** 2;
    return (
      z -
      (rectangular
        ? Math.sqrt(Math.max(0, 0.794 ** 2 - x * x)) - 0.731
        : 0.106 - 0.187 * r + 0.045 * Math.exp(-r / 0.31 ** 2))
    );
  };
  if (plane(0) < 0 || plane(1) > 0) return;
  let lo = 0,
    hi = 1;
  for (let i = 0; i < 11; i++) {
    const mid = (lo + hi) * 0.5;
    if (plane(mid) > 0) lo = mid;
    else hi = mid;
  }
  plane(hi);
  const { x, y } = point;
  if (rectangular ? Math.abs(x) > 0.451 || Math.abs(y) > 0.73 : x * x + y * y > 0.68 ** 2) return;
  normal
    .set(rectangular ? x * 1.36 : x * 0.87, rectangular ? 0 : y * 0.87, 1)
    .transformDirection(shield.matrixWorld);
  return { zone: "shield", t: hi, normal: normal.clone() };
}

// Ray vs finite capsule. Find the first point of entry on the blade, not
// just a nearby joint. All endpoints come from this tick's posed hierarchy.
function body(f, length) {
  ray.origin.copy(start);
  ray.direction.subVectors(end, start).normalize();
  let closest = length + 1,
    zone;
  function test(label, radius, from, to, bottom = 0, top = 0) {
    bone.start.setFromMatrixPosition(from.matrixWorld);
    bone.end.setFromMatrixPosition(to.matrixWorld);
    bone.start.y += bottom;
    bone.end.y += top;
    const r2 = radius * radius;
    if (ray.distanceSqToSegment(bone.start, bone.end, edge, skin) > r2) return;
    let lo = 0,
      hi = Math.min(length, start.distanceTo(edge));
    function inside(d) {
      ray.at(d, point);
      bone.closestPointToPoint(point, true, skin);
      return point.distanceToSquared(skin) <= r2;
    }
    if (!inside(hi)) return;
    for (let i = 0; i < 10; i++) {
      const mid = (lo + hi) / 2;
      if (inside(mid)) hi = mid;
      else lo = mid;
    }
    if (hi < closest) {
      closest = hi;
      zone = label;
      inside(hi);
      normal.subVectors(point, skin).normalize();
    }
  }
  test("head", 0.51, f.neckRig, f.neckRig, 0.21, 0.54);
  test("body", 0.59, f.spineRig, f.neckRig, -0.05, -0.37);
  for (const arm of [f.swordArm, f.shieldArm]) {
    const elbow = arm === f.swordArm ? f.swordElbow : f.shieldElbow;
    test("arm", 0.265, arm, elbow);
    test("arm", 0.205, elbow, arm === f.swordArm ? f.hand : f.shieldHand);
  }
  test("leg", 0.38, f.leftLeg, f.leftKnee);
  test("leg", 0.38, f.rightLeg, f.rightKnee);
  if (zone) return { zone, t: closest / length, normal: normal.clone() };
}

export function sampleBlade(p, q, dt) {
  const strike = p.attack;
  if (!strike || strike.feint || strike.hasHit || strike.elapsed > strike.hitEnd) return;
  const blade = p.fighter.gladius;
  blade.updateWorldMatrix(true, false);
  const base = a.set(0, -0.214, 0).applyMatrix4(blade.matrixWorld);
  const tip = b.set(0, -1.69, 0).applyMatrix4(blade.matrixWorld);
  const prev = (strike.edge ??= { base: base.clone(), tip: tip.clone(), a: base.clone(), b: tip.clone() });
  prev.a.copy(base);
  prev.b.copy(tip);
  velocity.subVectors(tip, prev.tip).divideScalar(dt);
  // Integrate the swept edge during the delivery, including fast transverse cuts.
  const live = strike.elapsed >= strike.hitStart - 0.066 && !q.invuln;
  if (live) {
    const f = q.fighter;
    for (const n of [f.shield, f.neckRig, f.hand, f.shieldHand]) n.updateWorldMatrix(true, false);
    const steps = clamp(
      Math.ceil(Math.max(tip.distanceTo(prev.tip), base.distanceTo(prev.base)) / 0.088),
      1,
      16,
    );
    for (let i = 1; i <= steps; i++) {
      start.lerpVectors(prev.base, prev.a, i / steps);
      end.lerpVectors(prev.tip, prev.b, i / steps);
      const board = panel(f.shield);
      const flesh = body(f, start.distanceTo(end));
      const hit = board && (!flesh || board.t <= flesh.t) ? board : flesh;
      if (!hit) continue;
      hit.position = new Vector3().lerpVectors(start, end, hit.t);
      hit.time = i / steps;
      const approach = velocity.dot(hit.normal);
      hit.force = clamp(
        (0.61 + 0.016 * Math.min(32, Math.abs(approach)) + 0.005 * velocity.length()) *
          strike.power *
          (0.67 + 0.0033 * p.grip),
        0.46,
        1.78,
      );
      hit.reflection = velocity
        .clone()
        .addScaledVector(hit.normal, -1.45 * Math.min(0, approach))
        .normalize();
      return hit;
    }
  }
  prev.base.copy(prev.a);
  prev.tip.copy(prev.b);
}

const down = new Vector3(0, -1, 0);
export function seatBlade(f, hit) {
  // The hand stays on the hilt. Turn only at the wrist, by the fraction
  // lost between the first crossing and the end of this 1/120 second.
  f.hand.getWorldPosition(start);
  normal.subVectors(hit.position, start).normalize();
  normal.transformDirection(inv.copy(f.swordElbow.matrixWorld).invert());
  f.hand.quaternion.setFromUnitVectors(down, normal);
  f.gladius.updateWorldMatrix(true, false);
  f.motion.lastAim.copy(normal.transformDirection(f.swordElbow.matrixWorld));
}
