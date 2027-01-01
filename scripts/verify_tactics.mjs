import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";
import {
  moves,
  resetCombat,
  advanceBody,
  constrainPair,
  nextOrder,
  execute,
  installPlan,
  stateFor,
  pairedDecisions,
  STEP,
} from "../static/tactics.js";

const game = {
  radius: 7.2,
  moveSpeed: 5.6,
  moveAcceleration: 31,
  impulseFriction: 8.8,
  minSpacing: 4.3,
  preferredSpacing: 4.85,
};
function player(facing) {
  const p = {
    facing,
    x: -2.5 * facing,
    z: 0,
    health: 100,
    velocityX: 0,
    impulseX: 0,
    moveInput: 0,
    recoverTimer: 0,
    attackCooldown: 0,
    hurtTimer: 0,
    invuln: 0,
    blockTimer: 0,
    reactionTimer: 0,
    ai: { lastAction: "idle", readEpoch: 0 },
  };
  resetCombat(p);
  return p;
}
const a = player(1),
  b = player(-1);
const issue = (p, q, tick) => {
  const order = nextOrder(p, q, tick);
  if (order)
    execute(
      p,
      q,
      order,
      tick,
      (p, type) => (p.attack = { type }),
      (p, g) => (p.guard = g),
    );
};
assert.ok(Object.keys(moves).length >= 30);
for (const action of Object.keys(moves)) {
  const p = player(1);
  installPlan(p, { action }, 1, 120);
  issue(p, b, 1);
  assert.equal(p.ai.lastAction, action);
}
assert.equal(b.observations.length, 12);
const state = stateFor(b, a, 60, game);
assert.equal(state.memory.recent.length, 6);
assert.ok(!("plan" in state.opponent));
resetCombat(b);
assert.equal(b.observations.length, 0);
installPlan(a, { action: "circle_left", when: "attacked", then: "guard_high" }, 1, 100);
issue(a, b, 1);
assert.equal(a.ai.lastAction, "circle_left");
b.attack = { elapsed: 0.03, hitStart: 0.3 };
issue(a, b, 2);
assert.equal(a.ai.lastAction, "guard_high");
assert.equal(nextOrder(a, b, 3), undefined);
b.attack = null;

for (let i = 0; i < 900; i++) {
  if (i % 50 === 0) for (const p of [a, b]) installPlan(p, { action: "circle_right" }, i, 50);
  issue(a, b, i);
  issue(b, a, i);
  const gap = Math.hypot(a.x - b.x, a.z - b.z);
  advanceBody(a, gap, STEP, game, false, i);
  advanceBody(b, gap, STEP, game, false, i);
  constrainPair(a, b, game);
  assert.ok(Math.hypot(a.x - b.x, a.z - b.z) >= game.minSpacing - 1e-6);
}
assert.ok(Math.abs(a.yaw) > 2 * Math.PI);
assert.ok(Math.abs(a.yaw - b.yaw) < 0.00001);

for (const fast of [0, 1]) {
  const requests = [],
    commits = [];
  let clock = 0;
  const scheduler = pairedDecisions({
    now: () => clock,
    interval: 54,
    timeout: 5000,
    request: (side, state, signal, id) =>
      new Promise((resolve) => requests.push({ side, state, signal, id, resolve })),
    commit: (results, tick, id) => commits.push([results, tick, id]),
  });
  const tick = (n) => scheduler.update(n, () => [{ tick: n }, { tick: n }]);
  tick(1);
  requests[fast].resolve("fast");
  clock = 460;
  await setImmediate();
  tick(56);
  assert.equal(commits.length, 0);
  assert.equal(requests.length, 2);
  requests[1 - fast].resolve("slow");
  await setImmediate();
  clock = 775;
  tick(94);
  assert.equal(commits[0][0][fast], "fast");
  assert.equal(commits[0][0][1 - fast], "slow");
  assert.equal(commits[0][1], 94);
  assert.deepEqual(requests[2].state, requests[3].state);
  requests[2].resolve("on time");
  await setImmediate();
  clock = 5800;
  tick(697);
  assert.deepEqual(commits[1][0], ["on time", null]);
  assert.ok(requests[3].signal.aborted);
  scheduler.cancel();
  tick(1);
  for (const req of requests.slice(3, 6)) req.resolve("stale");
  for (const req of requests.slice(6)) req.resolve("new");
  await setImmediate();
  tick(54);
  assert.equal(commits.length, 2);
  tick(55);
  assert.deepEqual(commits[2][0], ["new", "new"]);
  scheduler.cancel();
}
console.log(
  "Passed",
  Object.keys(moves).length,
  "orders, memory, conditional guard, full orbit, both latency orders, timeout and stale replies",
);
