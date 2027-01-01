import assert from "node:assert/strict";
import { gallery } from "../static/seats.js";
import { createAudienceMotion } from "../static/audience-motion.js";

const seats = gallery();
const hit = { serial: 1, strength: 0.95, kind: "body", struck: "p1" };
const state = { crowdReaction: hit, spectacleLevel: 1, isOver: false };
const crowd = createAudienceMotion(seats);
const data = crowd.texture.image.data;
const start = data.slice();
crowd.update(0, state);
const responding = [],
  choices = new Set(),
  delays = new Set();
for (let i = 0; i < seats.length; i++) {
  const k = i * 4;
  if (data[k] === start[k]) continue;
  responding.push(k);
  choices.add(Math.abs(data[k + 2]));
  delays.add(Math.floor(data[k] * 30));
}
assert.ok(responding.length > seats.length * 0.1 && responding.length < seats.length * 0.6);
assert.equal(choices.size, 7);
assert.ok(delays.size > 20);
const first = data.slice();
hit.serial++;
crowd.update(0.05, state);
for (const k of responding) assert.deepEqual(data.subarray(k, k + 4), first.subarray(k, k + 4));
assert.notDeepEqual(data, first);

// One busy seat and its neighbors must keep their own clocks. An identical
// sequence with the final seat removed leaves all other choices identical.
const partial = createAudienceMotion(seats.slice(0, -1));
hit.serial = 1;
partial.update(0, state);
hit.serial++;
partial.update(0.05, state);
for (let i = 1; i <= 120; i++) {
  if (i % 9 === 0) hit.serial++;
  state.spectacleLevel = i > 60 ? 1.65 : 1;
  crowd.update(i / 8, state);
  partial.update(i / 8, state);
}
const end = (seats.length - 1) * 4;
assert.deepEqual(data.subarray(0, end), partial.texture.image.data.subarray(0, end));

state.isOver = true;
const prior = data.slice();
crowd.update(16, state);
crowd.update(22, state);
assert.deepEqual(crowd.ovation.toArray(), [16, -1]);
assert.deepEqual(data, prior);
state.isOver = false;
crowd.update(23, state);
assert.deepEqual(crowd.ovation.toArray(), [16, 23]);
crowd.update(25, state);
assert.equal(crowd.ovation.x, -1);
console.log({
  seats: seats.length,
  firstHit: responding.length,
  actions: choices.size,
  onsetFramesAt30Hz: delays.size,
});
