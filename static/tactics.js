// Local execution is deliberately bounded. A plan has one primary order and
// one contingent order. Nothing from the network executes as code.
export const HZ = 120;
export const STEP = 1 / HZ;
export const distance = (p, q) => Math.hypot(q.x - p.x, q.z - p.z);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const round = (x) => +x.toFixed(2);

function sword(zone, take, speed, power, cost, extra = {}) {
  return { kind: "sword", zone, take, speed, power, cost, ...extra };
}
function step(forward, side, cost = 0, seconds = 0.39, evasion = 0) {
  return { kind: "step", forward, side, cost, seconds, evasion };
}
function guard(height, bias = 0, parry = false) {
  return { kind: "guard", height, bias, parry, cost: parry ? 6 : 2 };
}
export const moves = {
  attack: sword("body", -1, 1, 1, 11),
  thrust_high: sword("head", -1, 1.08, 1.17, 14),
  thrust_low: sword("leg", -1, 1.08, 0.95, 13),
  thrust_arm: sword("arm", -1, 0.91, 0.78, 10),
  quick_jab: sword("body", -1, 0.77, 0.68, 8),
  lunge: sword("body", -1, 1.12, 1.24, 19, { advance: 1.05 }),
  slash_high: sword("head", 0, 1.18, 1.37, 19),
  slash_body: sword("body", 1, 1, 1.11, 14),
  slash_low: sword("leg", 2, 1.09, 1.05, 16),
  slash_arm: sword("arm", 1, 0.97, 0.88, 11),
  overhead: sword("head", 2, 1.37, 1.54, 23, { heavy: true }),
  guard_break: sword("body", 0, 1.29, 1.2, 21, { heavy: true }),
  riposte: sword("body", -1, 0.96, 0.91, 12, { counter: true }),
  counter_cut: sword("arm", 2, 1.02, 0.98, 13, { counter: true }),
  counter_low: sword("leg", 1, 1.06, 0.95, 14, { counter: true }),
  feint_high: sword("head", 0, 0.89, 0, 5, { feint: true }),
  feint_low: sword("leg", -1, 0.84, 0, 4, { feint: true }),
  block: guard(0),
  guard_high: guard(0.72),
  guard_low: guard(-1.02),
  guard_inside: guard(0.08, -0.47),
  guard_outside: guard(-0.08, 0.46),
  parry_left: guard(0.21, -0.31, true),
  parry_right: guard(0.14, 0.32, true),
  advance: step(0.76, 0),
  retreat: step(-0.72, 0),
  circle_left: step(0, -1),
  circle_right: step(0, 1),
  angle_left: step(0.52, -0.76, 3),
  angle_right: step(0.52, 0.76, 3),
  dodge_left: step(-0.1, -1.48, 10, 0.3, 1),
  dodge_right: step(-0.1, 1.48, 10, 0.3, 1),
  backstep: step(-1.18, 0, 9, 0.26, 1),
  duck: step(0, 0, 7, 0.35, 2),
  recover: { kind: "rest", cost: 0 },
  regrip: { kind: "grip", cost: 0 },
  idle: { kind: "wait", cost: 0 },
  left: step(0, 0),
  right: step(0, 0),
};

export function resetCombat(p) {
  Object.assign(p, {
    velocityZ: 0,
    impulseZ: 0,
    yaw: 0,
    stamina: 100,
    balance: 100,
    grip: 100,
    wounds: { head: 0, body: 0, arm: 0, leg: 0 },
    guard: moves.block,
    guardAge: 0,
    step: null,
    stepTime: 0,
    counterTime: 0,
    lastOutcome: "",
    lastOutcomeTick: -1,
    plan: null,
    observations: [],
    fatigue: 0,
    executed: null,
  });
}

// Per-opponent memory contains observations only. A model never sees the
// other side's pending packet, conditional trigger or prediction.
export function observe(p, opponent, action, tick) {
  const event = { action, tick, result: "started" };
  const log = opponent.observations;
  if (log.length === 12) log.shift();
  log.push(event);
  p.executed = event;
}

export function memory(p, tick) {
  const log = p.observations;
  const count = (fn) => log.reduce((n, e) => n + Number(fn(e)), 0);
  const strikes = count((e) => moves[e.action].kind === "sword");
  return {
    recent: log.slice(-6).map((e) => [e.action, e.result, round((tick - e.tick) * STEP)]),
    sampled: log.length,
    guards: count((e) => moves[e.action].kind === "guard"),
    high: count((e) => moves[e.action].zone === "head"),
    low: count((e) => moves[e.action].zone === "leg"),
    strikes,
    misses: count((e) => e.result === "miss"),
    feints: count((e) => moves[e.action].feint === true),
  };
}

function snapshot(p) {
  return {
    x: round(p.x),
    z: round(p.z),
    velocityX: round(p.velocityX),
    velocityZ: round(p.velocityZ),
    health: p.health,
    stamina: Math.round(p.stamina),
    balance: Math.round(p.balance),
    grip: Math.round(p.grip),
    injuries: { ...p.wounds },
    grounded: true,
    attacking: p.attack?.type ?? null,
    attackProgress: p.attack ? round(p.attack.elapsed / p.attack.duration) : 0,
    hurt: p.hurtTimer > 0,
    blocking: p.blockTimer > 0,
    recovering: p.recoverTimer > 0,
    attackCooldown: round(p.attackCooldown),
    counterSeconds: round(p.counterTime),
    lastAction: p.ai.lastAction,
    lastOutcome: p.lastOutcome,
  };
}

export function stateFor(p, q, tick, game) {
  return {
    tick,
    timeSeconds: round(tick * STEP),
    arena: { radius: game.radius, minSpacing: game.minSpacing },
    self: {
      ...snapshot(p),
      canAttack: !p.attack && p.hurtTimer <= 0 && p.attackCooldown <= 0 && p.stamina >= 8,
      canBlock: !p.attack && p.hurtTimer <= 0 && p.balance >= 8,
    },
    opponent: snapshot(q),
    memory: memory(p, tick),
    distance: { signed: round(q.x - p.x), horizontal: round(distance(p, q)) },
    attacks: { attackRange: 5.18, idealSpacing: game.preferredSpacing },
  };
}

export function installPlan(p, result, tick, lifetime) {
  p.plan = { ...result, tick, until: tick + lifetime, primary: false, reacted: false };
  p.ai.lastSource = result.source;
  p.ai.lastIntent = result.intent || "hold_range";
  p.ai.predictedOpponentAction = result.predictedOpponentAction || "idle";
  p.ai.predictionConfidence = result.predictionConfidence ?? 0.5;
  p.ai.targetRange = clamp(result.targetRange ?? 4.85, 4.3, 9);
  p.ai.publicNote = result.publicNote || result.note || "";
  p.ai.lastLatencyMs = result.latencyMs ?? 0;
  p.ai.readEpoch++;
}

function matches(when, p, q, tick) {
  switch (when) {
    case "attacked":
      return !!q.attack && q.attack.elapsed < q.attack.hitStart;
    case "guarded":
      return q.blockTimer > 0;
    case "miss":
      return q.lastOutcome === "miss" && tick - q.lastOutcomeTick < 62;
    case "counter":
      return p.counterTime > 0;
    case "near":
      return distance(p, q) < 5.05;
    case "far":
      return distance(p, q) > 5.3;
    case "tired":
      return p.stamina < 27;
    case "off_balance":
      return q.balance < 38;
    case "after":
      return p.plan.primary && !p.attack && !p.step && p.blockTimer <= 0;
    default:
      return false;
  }
}

// Compute both orders before applying either. No seat gets to observe a
// decision made on this tick and instantly react to it.
export function nextOrder(p, q, tick) {
  const plan = p.plan;
  if (!plan || tick >= plan.until || p.hurtTimer > 0 || p.attack || p.ko) return;
  if (!plan.reacted && plan.when && matches(plan.when, p, q, tick)) plan.triggered = true;
  const conditional = plan.triggered && !plan.reacted;
  if (plan.primary && !conditional) return;
  const action = conditional ? plan.then : plan.action;
  const move = moves[action];
  if (!move || move.cost > p.stamina || p.step?.evasion) return;
  if (move.kind === "sword" && (p.attackCooldown > 0 || (p.blockTimer > 0.04 && !p.counterTime))) return;
  if (move.kind === "guard" && (p.balance < 8 || p.blockTimer > 0.08)) return;
  if (move.kind === "step" && p.step && !move.evasion) return;
  // Accompany an explicit attack with an approach to its working distance.
  if (move.kind === "sword" && !move.feint && distance(p, q) > 5.16 + (move.advance || 0)) return;
  return { action, conditional };
}

export function execute(p, q, order, tick, attack, block) {
  const { action, conditional } = order;
  const move = moves[action];
  p.plan.primary = true;
  p.plan.reacted ||= conditional;
  p.step = null;
  p.stepTime = 0;
  p.blockTimer = 0;
  p.stamina -= move.cost;
  p.ai.lastAction = action;
  observe(p, q, action, tick);
  if (move.kind === "sword") attack(p, action);
  else if (move.kind === "guard") block(p, move);
  else {
    p.step = move;
    p.stepTime = move.seconds ?? 0.38;
    if (move.evasion) p.balance = Math.max(0, p.balance - 7);
  }
}

// A repeatable sparring opponent for -test and missing credentials.
export function spar(p, q, tick, random) {
  const history = memory(p, tick);
  const r = random(),
    range = distance(p, q);
  const read = history.guards >= 3 ? "block" : q.ai.lastAction;
  const defensive =
    history.high > history.low ? "guard_high" : history.low > history.high ? "guard_low" : "block";
  const choose = () => {
    if (p.stamina < 18) return "recover";
    if (p.grip < 40) return "regrip";
    if (p.counterTime > 0.05) return r < 0.6 ? "riposte" : "counter_cut";
    if (range > 5.6) return range < 6.2 && r < 0.54 ? "lunge" : "advance";
    if (q.attack && r < 0.49) return r < 0.32 ? defensive : r < 0.41 ? "dodge_left" : "dodge_right";
    if (p.attackCooldown > 0.27 || r < 0.16) return random() < 0.5 ? "circle_left" : "circle_right";
    if (history.guards >= 3 && r < 0.64) return r < 0.42 ? "guard_break" : "feint_high";
    if (history.misses >= 2 && r < 0.38) return "backstep";
    if (r < 0.3) return defensive;
    if (r < 0.42) return random() < 0.5 ? "angle_left" : "angle_right";
    const pool = [
      "thrust_low",
      "thrust_arm",
      "quick_jab",
      "slash_body",
      "slash_high",
      "slash_low",
      "attack",
      "overhead",
    ];
    return pool[Math.floor(random() * pool.length)];
  };
  const action = choose();
  const kind = moves[action].kind;
  const feint = moves[action].feint;
  return {
    action,
    source: "fallback",
    targetRange: 4.78,
    when: feint ? "after" : kind === "guard" ? "counter" : kind === "step" ? "near" : "attacked",
    then: feint ? "thrust_low" : kind === "guard" ? "riposte" : kind === "step" ? "slash_body" : defensive,
    predictedOpponentAction: read,
    predictionConfidence: 0.45,
    intent: kind === "sword" ? "pressure" : kind === "guard" ? "defend" : "hold_range",
    publicNote: history.guards >= 3 ? "Watch the guard and break its rhythm." : "Read the next exchange.",
  };
}

// A single in-flight pair, released together at a tick boundary. Deadline
// uses real time, so a stalled tab cannot extend the life of an old answer.
export function pairedDecisions({ interval, timeout, request, commit, now = () => performance.now() }) {
  let batch,
    serial = 0;
  function cancel() {
    batch?.controller.abort();
    batch = null;
  }
  function update(tick, snapshots) {
    if (batch) {
      if (tick < batch.earliest) return;
      if (batch.pending && now() < batch.deadline) return;
      const finished = batch;
      batch = null;
      finished.controller.abort();
      commit(finished.answers, tick, finished.id);
    }

    const pair = (batch = {
      id: ++serial,
      controller: new AbortController(),
      answers: [null, null],
      deadline: now() + timeout,
      earliest: tick + interval,
      pending: 2,
    });
    snapshots().forEach((state, i) => {
      request(i, state, pair.controller.signal, pair.id)
        .then((answer) => {
          if (batch === pair && now() <= pair.deadline) pair.answers[i] = answer;
        })
        .catch(() => {})
        .finally(() => {
          pair.pending--;
        });
    });
  }
  return { update, cancel };
}

export function randomStream(seed) {
  let value = seed >>> 0;
  return () => {
    value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
    return value / 4294967296;
  };
}

// Local +X follows the line joining the fighters. Yaw is continuous through
// the ±π seam. "Facing" stays the rig's handedness throughout a full orbit.
export function faceOpponent(p, q) {
  const angle = Math.atan2((p.z - q.z) * p.facing, (q.x - p.x) * p.facing);
  p.yaw += Math.atan2(Math.sin(angle - p.yaw), Math.cos(angle - p.yaw));
}

export function advanceBody(p, gap, dt, game, over, tick) {
  for (const k of [
    "attackCooldown",
    "recoverTimer",
    "hurtTimer",
    "invuln",
    "blockTimer",
    "reactionTimer",
    "counterTime",
    "stepTime",
  ])
    p[k] = Math.max(0, p[k] - dt);
  if (!p.reactionTimer) p.reactionType = "none";
  if (!p.stepTime) p.step = null;
  if (p.blockTimer) p.guardAge += dt;
  const step = p.step,
    recovering = step?.kind === "rest";
  const hurt = p.hurtTimer > 0,
    free = !hurt && !p.attack && !p.blockTimer;
  const recharge = free ? (recovering ? 36 : step?.kind === "step" ? 9 : 17) : p.blockTimer ? -6 : 0;
  p.stamina = clamp(p.stamina + dt * recharge * (1 - 0.045 * p.wounds.body), 0, 100);
  if (p.stamina === 0) p.blockTimer = 0;
  p.balance = Math.min(100, p.balance + dt * (free ? 23 : hurt ? 0 : 5));
  p.grip = Math.min(100 - 3 * p.wounds.arm, p.grip + dt * (step?.kind === "grip" ? 66 : free ? 5 : 0));
  p.fatigue = 0.67 * (1 - p.stamina / 100) + 0.33 * (1 - p.health / 100);
  let along = p.moveInput,
    side = 0;
  if (p.plan) {
    along = 0;
    if (step) {
      const envelope = step.evasion ? Math.sin((Math.PI * p.stepTime) / step.seconds) : 1;
      along = step.forward ? p.facing * step.forward * envelope : 0;
      side = step.side ? p.facing * step.side * envelope : 0;
      if (p.ai.lastAction === "right") along = 1;
      if (p.ai.lastAction === "left") along = -1;
    } else if (free && tick < p.plan.until) {
      const queued = moves[p.plan.triggered && !p.plan.reacted ? p.plan.then : p.plan.action];
      const approach = !p.plan.primary && queued?.kind === "sword";
      const desired = approach ? Math.min(4.86, p.ai.targetRange) : p.ai.targetRange;
      along = p.facing * clamp((gap - desired) * 1.8, -0.58, approach ? 0.95 : 0.55);
    }
    p.moveInput = along;
  }
  if (!free || over) along = side = 0;
  const pace =
    game.moveSpeed * (1 - 0.07 * p.wounds.leg) * (0.66 + 0.0034 * p.balance) * (1 - 0.23 * p.fatigue);
  const c = Math.cos(p.yaw),
    s = Math.sin(p.yaw);
  const vx = pace * (c * along + s * side * 0.66),
    vz = pace * (-s * along + c * side * 0.66);
  const accel = dt * game.moveAcceleration;
  p.velocityX += clamp(vx - p.velocityX, -accel, accel);
  p.velocityZ += clamp(vz - p.velocityZ, -accel, accel);
  p.x += (p.velocityX + p.impulseX) * dt;
  p.z += (p.velocityZ + p.impulseZ) * dt;
  p.impulseX *= Math.exp(-game.impulseFriction * dt);
  p.impulseZ *= Math.exp(-game.impulseFriction * dt);
}

export function constrainPair(a, b, game) {
  // Project onto both constraints, handing a pinned fighter's share of
  // the correction to the opponent. Also remove inward closing velocity.
  for (const p of [a, b]) {
    const radius = Math.hypot(p.x, p.z);
    if (radius > game.radius) {
      p.x *= game.radius / radius;
      p.z *= game.radius / radius;
    }
  }
  const gap = distance(a, b);
  if (gap < game.minSpacing) {
    const dx = gap ? (b.x - a.x) / gap : 1,
      dz = gap ? (b.z - a.z) / gap : 0;
    const half = game.minSpacing / 2;
    const midX = (a.x + b.x) / 2,
      midZ = (a.z + b.z) / 2;
    const maxLateral = Math.sqrt(game.radius ** 2 - half ** 2);
    const lateral = clamp(midZ * dx - midX * dz, -maxLateral, maxLateral);
    const limit = Math.sqrt(game.radius ** 2 - lateral ** 2) - half;
    const along = clamp(midX * dx + midZ * dz, -limit, limit);
    for (const p of [a, b]) {
      const offset = along - half * p.facing;
      p.x = dx * offset - dz * lateral;
      p.z = dz * offset + dx * lateral;
      const inward = p.velocityX * dx + p.velocityZ * dz;
      if (inward * p.facing > 0) {
        p.velocityX -= inward * dx;
        p.velocityZ -= inward * dz;
      }
    }
  }
  faceOpponent(a, b);
  faceOpponent(b, a);
}
