import { Quaternion } from "three";
import { updateCondition } from "./fighter-condition.js";

const frames = 148;
const lead = 880,
  tail = 1060,
  delay = 2250,
  duration = 3950;

// Ring buffer of rendered poses, not gameplay. Sampling it from a different
// camera cannot run a decision, change the winner or score another hit.
export function createReplay(players, state, lens, audio, effects, decals, hidden) {
  const button = document.createElement("button");
  button.className = "instant-replay";
  button.type = "button";
  button.innerHTML =
    '<span>Instant replay</span>Skip <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true"><path d="M1 1l7 5-7 5zM9 1h2v10H9z"/></svg>';
  button.title = "Skip replay · Esc";
  button.hidden = true;
  document.querySelector("main").appendChild(button);
  const actors = players.map((p) => ({ fighter: p.fighter, health: 0, gearHits: 0 }));
  const nodes = [],
    blends = [],
    tabs = [];
  const particles = [effects.sparks, effects.blood, effects.grit];
  for (const { fighter } of players)
    fighter.root.traverse((n) => {
      if (
        !n.isMesh ||
        n.name === "gladius" ||
        n.children.length ||
        n === fighter.shield ||
        n === fighter.hand
      )
        nodes.push(n);
      if (n.morphTargetInfluences?.length) blends.push(n.morphTargetInfluences);
      if (n.name.startsWith("pteruges_")) tabs.push(n.instanceMatrix);
    });
  const stride =
    8 +
    10 * nodes.length +
    blends.reduce((sum, b) => sum + b.length, 0) +
    tabs.reduce((sum, tab) => sum + tab.array.length, 0) +
    particles.reduce((sum, p) => sum + 1 + p.geometry.attributes.position.array.length, 0);
  // Record four signed bytes per hair. Replay reconstructs the curved
  // segments from the same rest lengths without rerunning the simulation.
  const crests = players.map((p) => p.fighter.softHorsehair.userData.locks);
  const frame = () => ({ data: new Float32Array(stride), fibers: crests.map((c) => c.sample()) });
  const tape = Array.from({ length: frames }, frame);
  const times = new Float64Array(frames);
  const restore = frame();
  const nextRotation = new Quaternion();
  const visibility = hidden.map((n) => n.visible);
  let end = 0,
    count = 0,
    last = -Infinity,
    impact = 0,
    done = false,
    sounded = false;
  function capture({ data: out, fibers }) {
    for (let c = 0; c < crests.length; c++) crests[c].capture(fibers[c]);
    let i = 0;
    out[i++] = state.tick / 120;
    out[i++] = decals.clock.value;
    for (const p of players) {
      out[i++] = p.health;
      out[i++] = p.gearHits;
      out[i++] = p.stamina;
    }
    for (const n of nodes) {
      n.position.toArray(out, i);
      n.quaternion.toArray(out, i + 3);
      n.scale.toArray(out, i + 7);
      i += 10;
    }
    for (const b of blends) {
      out.set(b, i);
      i += b.length;
    }
    for (const m of tabs) {
      out.set(m.array, i);
      i += m.array.length;
    }
    for (const p of particles) {
      const v = p.geometry.attributes.position.array;
      const size = p.visible ? p.geometry.drawRange.count : 0;
      out[i++] = size;
      if (size) out.set(v, i);
      i += v.length;
    }
  }
  function pose(first, second, f) {
    const a = first.data,
      b = second.data;
    for (let c = 0; c < crests.length; c++) crests[c].pose(first.fibers[c], second.fibers[c], f);
    let i = 0;
    const pick = f < 0.5 ? a : b;
    const read = () => {
      const j = i++;
      return a[j] + (b[j] - a[j]) * f;
    };
    const age = read();
    decals.clock.value = read();
    for (const actor of actors) {
      actor.health = pick[i++];
      actor.gearHits = pick[i++];
      actor.stamina = read();
      updateCondition(actor, 0, 0, age, true);
    }
    for (const n of nodes) {
      n.position.set(read(), read(), read());
      n.quaternion.fromArray(a, i).slerp(nextRotation.fromArray(b, i), f);
      i += 4;
      n.scale.set(read(), read(), read());
    }
    for (const values of blends) for (let j = 0; j < values.length; j++) values[j] = read();
    for (const m of tabs) {
      for (let j = 0; j < m.array.length; j++) m.array[j] = read();
      m.needsUpdate = true;
    }
    for (const p of particles) {
      const size = pick[i++];
      const buf = p.geometry.attributes.position;
      p.visible = size > 0;
      if (size) {
        p.geometry.setDrawRange(0, size);
        buf.array.set(pick.subarray(i, i + size * 3));
        buf.needsUpdate = true;
      }
      i += buf.array.length;
    }
  }
  function record(now) {
    if (done) return;
    if (!lens.autoReplay()) {
      count = 0;
      if (state.isOver) done = true;
      return;
    }
    const hit = state.isOver && !impact;
    if (hit) {
      impact = now;
      if (count < 2 || now - last > 100) {
        done = true;
        return;
      }
      state.autoRestartAt = now + delay + duration + 1250;
    }
    if ((!hit && now - last < 14) || (impact && now > impact + tail)) return;
    times[end] = last = now;
    capture(tape[end]);
    count = Math.min(count + 1, frames);
    end = (end + 1) % frames;
  }
  function finish() {
    done = true;
    if (state.replay) {
      pose(restore, restore, 0);
      hidden.forEach((n, i) => (n.visible = visibility[i]));
      state.replay = null;
      button.hidden = true;
      document.body.classList.remove("replaying");
    }
    if (impact) state.autoRestartAt = Math.min(state.autoRestartAt, performance.now() + 1250);
  }
  function play(now) {
    if (!impact || done) return false;
    const progress = (now - impact - delay) / duration;
    if (!lens.autoReplay() || progress >= 1) {
      finish();
      return false;
    }
    if (progress < 0) return false;
    if (!state.replay) {
      capture(restore);
      hidden.forEach((n, i) => {
        visibility[i] = n.visible;
        n.visible = false;
      });
      state.replay = {};
      button.hidden = false;
      document.body.classList.add("replaying");
    }
    // Smooth speed ramp in and out of the exact time of blade contact.
    const u = progress * 2 - 1;
    const offset = (u < 0 ? lead : tail) * u * (0.56 + 0.44 * u * u);
    const target = impact + offset;
    let hi = (end + frames - count) % frames;
    for (let k = 1; k < count && times[hi] < target; k++) hi = (hi + 1) % frames;
    const lo = hi === (end + frames - count) % frames ? hi : (hi + frames - 1) % frames;
    const f = lo === hi ? 0 : Math.min(1, (target - times[lo]) / (times[hi] - times[lo]));
    pose(tape[lo], tape[hi], f);
    if (!sounded && offset >= 0) {
      sounded = true;
      audio.hit(
        0.9,
        players.find((p) => p.ko),
      );
    }
    state.replay.progress = progress;
    state.replay.offset = offset;
    button.style.setProperty("--progress", progress);
    return true;
  }
  function reset() {
    finish();
    for (const crest of crests) crest.reset();
    end = count = impact = 0;
    last = -Infinity;
    done = sounded = false;
  }
  button.addEventListener("click", finish);
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && state.replay) finish();
  });
  return { record, play, reset };
}
