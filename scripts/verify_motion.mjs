// Run with `python app.py -test --port 5098` and `node scripts/verify_motion.mjs [port]`.
// Uses the real game rig, physics and collision code. No AI or frame-rate benchmark.
import { chromium } from "playwright-core";
import { existsSync } from "node:fs";
import assert from "node:assert/strict";

const origin = new URL(`http://127.0.0.1:${Number(process.argv[2] ?? 5098)}`).origin;
const health = await fetch(origin + "/health", { redirect: "error" });
assert.equal((await health.json()).testMode, true, "Use a local server started with -test");
const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const browser = await chromium.launch({
  executablePath: existsSync(chrome) ? chrome : undefined,
  args: process.platform === "darwin" ? ["--use-angle=metal", "--enable-gpu"] : [],
});
try {
  const page = await browser.newPage({ serviceWorkers: "block" });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/*", (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin === origin && req.method() === "GET" && !url.pathname.startsWith("/api/"))
      return route.continue();
    errors.push(`Unexpected request ${req.method()} ${url.pathname}`);
    return route.abort();
  });
  await page.addInitScript(() => {
    let seed = 13579;
    Math.random = () => ((seed = Math.imul(1664525, seed) + 1013904223) >>> 0) / 2 ** 32;
  });
  await page.goto(origin + "/?motion-test");
  await page.waitForFunction(() => window.MAXIMUS_DEBUG?.motion);
  const report = await page.evaluate(async () => {
    const { Vector3, Line3 } = await import("three");
    const { players, matchState, GAME, ATTACKS, motion } = window.MAXIMUS_DEBUG;
    const { advanceDuel, resetMatch, startAttack, startBlock } = motion;
    const rates = [30, 60, 120];
    const summary = {
      rates,
      steps: 0,
      strikes: 0,
      parries: 0,
      falls: 0,
      maxFootError: 0,
      maxKneeDrift: 0,
      maxKneeStep60: 0,
      maxHipStep60: 0,
      minFlexion: 180,
      maxFlexion: 0,
      maxToeSlip: 0,
      maxBladeError: 0,
    };
    function expect(ok, message) {
      if (!ok) throw new Error(message);
    }
    function soleY(sole) {
      sole.updateWorldMatrix(true, false);
      const m = sole.matrixWorld.elements;
      const v = sole.geometry.attributes.position;
      let y = Infinity;
      // A rotated bounding box can touch sand while the rounded heel floats.
      for (let i = 0; i < v.count; i++) {
        y = Math.min(y, m[13] + m[1] * v.getX(i) + m[5] * v.getY(i) + m[9] * v.getZ(i));
      }
      return y;
    }
    const previous = new WeakMap();
    let elapsed = 0;
    function step(dt) {
      elapsed += dt;
      advanceDuel(dt, elapsed, elapsed * 1000);
      summary.steps++;
      for (const { fighter: f } of players) {
        const error = Math.abs(Math.min(...f.soles.map(soleY)) - GAME.sandSurfaceY);
        summary.maxFootError = Math.max(summary.maxFootError, error);
        expect(error < 0.001, `Foot support error ${error} at step ${summary.steps}`);
        // Keep enough room behind the curved rim for the whole upper arm,
        // including the hurt clip where the shoulder swings toward the board.
        const depth = (node) =>
          -f.shield.worldToLocal(node.getWorldPosition(new Vector3())).z * f.shield.scale.z * f.root.scale.y;
        expect(depth(f.shieldArm) > 0.48 && depth(f.shieldElbow) > 0.4, "Arm crosses shield");
        if (!f.motion.fall) {
          const [rear, front] = f.footwork.pair;
          const span = Math.abs(front.x - rear.x);
          // The feet can pass closer during a fast shuffle but must
          // return to a wide base once the fighter settles.
          expect(span >= 0.6 && span <= 2.5, "Legs spread beyond the supported stride");
        }
        for (const leg of f.footwork.pair) {
          const ratio = leg.shin / leg.thigh;
          expect(ratio > 0.96 && ratio < 1.02, "Thigh to shin proportion changed");
          const actual = leg.foot.getWorldPosition(new Vector3());
          expect(actual.distanceTo(leg.target) < 0.001, "Unreachable ankle");
          if (f.motion.fall > 0) continue;
          // Derive the toe direction from the visible sandal, independently
          // of the IK target. Both mirrored knees should track the instep.
          const sole = f.soles[leg.sign > 0 ? 1 : 0];
          const toe = new Vector3().setFromMatrixColumn(sole.matrixWorld, 0).setY(0).normalize();
          const shin = leg.knee.getWorldPosition(new Vector3()).sub(actual);
          const hip = leg.hip.getWorldPosition(new Vector3());
          const thigh = hip.clone().sub(leg.knee.getWorldPosition(new Vector3()));
          const flex = (thigh.angleTo(shin) * 180) / Math.PI;
          const tip = leg.foot.localToWorld(new Vector3(0, -leg.soleDepth, leg.toe));
          const planted = f.footwork.active !== leg && f.motion.fall === 0;
          const prev = previous.get(leg);
          if (prev) {
            const kneeStep = Math.abs(prev.flex - flex) / (dt * 60);
            summary.maxKneeStep60 = Math.max(summary.maxKneeStep60, kneeStep);
            summary.maxHipStep60 = Math.max(summary.maxHipStep60, Math.abs(prev.y - hip.y) / (dt * 60));
            if (planted && prev.planted)
              summary.maxToeSlip = Math.max(summary.maxToeSlip, prev.tip.distanceTo(tip));
          }
          previous.set(leg, { flex, y: hip.y, tip, planted });
          summary.minFlexion = Math.min(summary.minFlexion, flex);
          summary.maxFlexion = Math.max(summary.maxFlexion, flex);
          const drift = Math.abs(shin.x * toe.z - shin.z * toe.x);
          summary.maxKneeDrift = Math.max(summary.maxKneeDrift, drift);
          expect(drift < 0.001 && shin.y > 0, "Knee no longer tracks the foot");
        }
      }
    }
    function begin(gap, dt) {
      resetMatch({ seed: 43 });
      players[0].x = -gap / 2;
      players[1].x = gap / 2;
      for (let i = 0; i < 20; i++) step(dt);
      expect(
        players.every((p) => p.gearHits === 0),
        "Gear damage persisted across rounds",
      );
    }
    // Use straight bones and the inside of the helmet dome to measure
    // stature independently of pose, camera, armor trim and crest height.
    function checkProportions({ fighter: f }) {
      const leg = f.footwork.pair[0];
      const ankle = leg.soleDepth;
      const knee = ankle + leg.shin / f.root.scale.y;
      const hip = knee + leg.thigh / f.root.scale.y;
      const crown = f.spineRig.position.y + f.neckRig.position.y + 0.375 + 0.316;
      const stature = hip + crown - leg.hip.position.y;
      const reach = (-f.swordElbow.position.y - f.hand.position.y) / stature;
      expect(hip / stature > 0.53 && hip / stature < 0.55, "Hip height outside the full-body reference");
      expect(knee / stature > 0.285 && knee / stature < 0.31, "Knee height outside the full-body reference");
      expect(reach > 0.28 && reach < 0.31, "Shoulder-to-grip length outside the full-body reference");
      function section(mesh, y) {
        const points = mesh.geometry.attributes.position;
        let lo = Infinity,
          hi = -Infinity;
        for (let i = 0; i < points.count; i++) {
          if (Math.abs(points.getY(i) - y) > 0.023) continue;
          lo = Math.min(lo, points.getX(i));
          hi = Math.max(hi, points.getX(i));
        }
        expect(hi > lo, `No measurable section at ${mesh.name} y=${y}`);
        return (hi - lo) / stature;
      }
      const waist = section(f.root.getObjectByName("trunk"), 0);
      const shoulders = (f.swordArm.position.x - f.shieldArm.position.x) / stature;
      const hem = section(f.root.getObjectByName("tunic"), -0.64);
      expect(waist > 0.16 && waist < 0.18 && shoulders > 0.218, "Lost athletic torso taper");
      expect(hem < shoulders, "Relaxed cloth flares wider than the shoulder joints");
      for (const limb of f.footwork.pair) {
        const skin = limb.hip.children.find((child) => child.name.endsWith("Thigh"));
        expect(skin.skeleton.bones[2] === limb.foot, "Ankle skin lost its foot attachment");
        const width = (distance) => section(skin, -distance);
        const thigh = width(0.51),
          patella = width(1.27),
          calf = width(1.7),
          taper = width(2.4);
        expect(
          thigh > 0.098 && thigh < 0.103 && patella > 0.053 && patella < 0.065,
          "Thigh or knee too thick or thin",
        );
        expect(calf > 0.065 && calf < 0.075 && taper > 0.03 && taper < 0.04, "Calf lost its ankle taper");
      }
      return { hip: hip / stature, knee: knee / stature, reach, waist, shoulders, hem };
    }
    begin(GAME.openingSpacing, 1 / 60);
    summary.proportions = players.map(checkProportions);
    function bladeDistance(player, point) {
      const { gladius } = player.fighter;
      const blade = new Line3(
        gladius.localToWorld(new Vector3(0, -0.214, 0)),
        gladius.localToWorld(new Vector3(0, -1.69, 0)),
      );
      return blade.closestPointToPoint(point, true, new Vector3()).distanceTo(point);
    }
    for (const hz of rates) {
      const dt = 1 / hz;
      for (const a of players) {
        const b = players[1 - players.indexOf(a)];
        for (const guard of [true, false])
          for (const take of [-1, 0, 1, 2]) {
            const slash = take >= 0;
            for (const gap of [
              GAME.minSpacing,
              GAME.preferredSpacing,
              GAME.openingSpacing,
              ATTACKS.punch.range + 0.05,
            ]) {
              begin(gap, dt);
              if (guard) startBlock(b);
              startAttack(a, slash ? "slash_body" : "attack");
              const attack = a.attack;
              attack.take = take;
              while (a.attack && !attack.hasHit) step(dt);
              expect(
                attack.hasHit && attack.elapsed >= attack.hitStart - 0.066 && attack.elapsed <= attack.hitEnd,
                `Missed delivery window ${a.id} ${guard} ${gap} ${take}`,
              );
              expect(
                b.health === GAME.maxHealth - (guard ? 0 : attack.damage),
                `Incorrect damage ${a.id} ${guard} ${gap} ${take} ${attack.strikeZone}`,
              );
              const hit = matchState.impact.position;
              const error = bladeDistance(a, hit);
              summary.maxBladeError = Math.max(summary.maxBladeError, error);
              expect(error < 0.003, `Contact missed the blade by ${error} at ${hz} Hz`);
              expect(
                (attack.strikeZone === "shield") === guard && (!guard || b.gearHits === 1),
                "Shield wear does not match the block",
              );
              if (guard) {
                const shield = b.fighter.shield;
                const { x, y, z } = shield.worldToLocal(hit.clone());
                const rect = shield.name === "shieldRect";
                const r = (x * x + y * y) / 0.656 ** 2;
                const face = rect
                  ? Math.sqrt(0.794 ** 2 - x * x) - 0.731
                  : 0.106 - 0.187 * r + 0.045 * Math.exp(-r / 0.31 ** 2);
                expect(
                  rect ? Math.abs(x) < 0.452 && Math.abs(y) < 0.731 : r < 1.08,
                  "Contact outside shield",
                );
                expect(Math.abs(z - face) < 0.003, "Impact missed curved panel");
              }
              summary.strikes++;
              for (let i = 0; i < 40; i++) step(dt);
            }
          }
        for (const gap of [GAME.minSpacing, GAME.openingSpacing]) {
          begin(gap, dt);
          startAttack(a, "slash_body");
          startAttack(b, "attack");
          for (let i = 0; i < hz && !a.attack?.hasHit; i++) step(dt);
          expect(matchState.impact.kind === "parry", "Simultaneous blades missed");
          const point = matchState.impact.position.clone();
          for (const player of players) {
            expect(bladeDistance(player, point) < 0.003, "Contact outside the crossed blades");
            expect(player.gearHits === 0.5 && player.health === GAME.maxHealth, "Incorrect parry damage");
          }
          for (let i = 0; i < Math.ceil(hz * 0.17); i++) step(dt);
          expect(
            players.every((p) => bladeDistance(p, point) > 0.1),
            "Blades did not deflect",
          );
          summary.parries++;
        }
        begin(GAME.openingSpacing, dt);
        b.health = 1;
        startAttack(a, "attack");
        for (let i = 0; i < 2 * hz; i++) step(dt);
        const height = b.fighter.neckRig.getWorldPosition(new Vector3()).y;
        expect(b.ko && b.fighter.footwork.landed && height > 0.35 && height < 1, "Fall did not settle");
        for (const leg of b.fighter.footwork.pair) {
          expect(leg.knee.getWorldPosition(new Vector3()).y > GAME.sandSurfaceY, "Knee below ground");
        }
        summary.falls++;
      }
      begin(6.6, dt);
      for (let i = 0; i < 4 * hz; i++) {
        const t = i / hz;
        players[0].moveInput = t < 0.8 ? -1 : t < 2.2 ? 1 : t < 2.55 ? 0 : t < 2.95 ? -1 : t < 3.5 ? 1 : 0;
        step(dt);
      }
      for (const { fighter: f } of players) {
        const [rear, front] = f.footwork.pair;
        expect(Math.abs(front.x - rear.x) >= 1.5, "Fighter did not recover the guard stance");
      }
      begin(GAME.openingSpacing, dt);
      let sway = 0;
      for (let i = 0; i < 4 * hz; i++) {
        players[0].moveInput = i % (2 * hz) < hz ? -1 : 1;
        players[1].moveInput = -players[0].moveInput;
        step(dt);
        sway = Math.max(sway, Math.abs(players[0].fighter.root.position.z - players[0].z));
        expect(players[1].x - players[0].x >= GAME.minSpacing - 1e-6, "Body penetration");
      }
      expect(sway > 0.01 && sway < 0.11, "Lost weight transfer from the captured gait");
    }
    // Values are normalized to a 60 Hz interval to catch a pop at any
    // simulation rate. Toe position is measured after ankle rotation.
    expect(summary.maxToeSlip < 0.001, "Support foot slid on the sand");
    expect(summary.minFlexion > 14 && summary.maxFlexion < 96, "Leg locked or overfolded");
    expect(summary.maxKneeStep60 < 17, "Knee snapped during transfer");
    expect(summary.maxHipStep60 < 0.13, "Sudden change of pelvis height");
    // Inspect the rendered strands, including their packed replay state.
    // A uniform bend could pass both a root test and a length check.
    summary.crests = players.map(({ fighter }) => {
      const hair = fighter.softHorsehair;
      const locks = hair.userData.locks;
      const positions = hair.geometry.attributes.position.array;
      const calm = { x: 0, z: 0, gust: 0 },
        gust = { x: 0.75, z: 0.66, gust: 0.92 };
      locks.reset();
      locks.advance(0, 1 / 60, calm);
      const rest = positions.slice();
      const snapshot = locks.sample();
      const count = snapshot.length / 4,
        stride = rest.length / count;
      expect(count === 1430 || count === 720, "Crest density changed");
      for (let i = 1; i < 30; i++) locks.advance(i / 60, 1 / 60, gust);
      locks.capture(snapshot);
      const moved = positions.slice();
      const distinct = new Set(new Uint32Array(snapshot.buffer));
      expect(distinct.size > count * 0.6, "Strands are moving together");
      const segment = (p, i) =>
        Math.hypot(...[0, 1, 2].map((k) => (p[i + k] + p[i + 3 + k] - p[i + 6 + k] - p[i + 9 + k]) * 0.5));
      let stretch = 0;
      for (let i = 0; i < rest.length; i += stride) {
        for (let j = 0; j < 6; j++) expect(rest[i + j] === moved[i + j], "Hair root slipped");
        for (let j = i; j < i + stride - 6; j += 6)
          stretch = Math.max(stretch, Math.abs(segment(moved, j) / segment(rest, j) - 1));
      }
      expect(stretch < 0.0001, "Horsehair stretched");
      locks.pose(snapshot, snapshot, 0);
      const error = moved.reduce((acc, v, i) => Math.max(acc, Math.abs(positions[i] - v)), 0);
      expect(error < 0.004, "Plume replay diverged");
      return { count, distinct: distinct.size, stretch, error };
    });
    // A full simulation, including human IK, contacts, local reactions and
    // hit-stop, must produce identical results at different display rates.
    let reference;
    for (const hz of [30, 60, 120, 144]) {
      resetMatch({ seed: 304945 });
      const trace = [];
      let previous = matchState.crowdReaction.serial;
      for (let frame = 0; frame < hz * 25; frame++) {
        motion.run(1 / hz);
        if (matchState.crowdReaction.serial !== previous) {
          previous = matchState.crowdReaction.serial;
          trace.push([matchState.impact.kind, ...players.map((p) => p.health)]);
        }
      }
      const state = JSON.stringify({
        trace,
        tick: matchState.tick,
        actors: players.map((p) => [p.x, p.z, p.yaw, p.balance, p.grip, p.stamina, p.wounds, p.observations]),
      });
      expect(trace.length > 4, "No exchanges during deterministic fight");
      expect(!reference || state === reference, "Seeded fight diverged at " + hz);
      reference = state;
      summary.fixedTicks = matchState.tick;
      summary.contacts = trace.length;
    }
    resetMatch({ seed: 8 });
    const { execute, nextOrder } = await import("/static/tactics.js");
    for (let frame = 0; frame < 900; frame++) {
      if (frame % 50 === 0)
        for (const p of players) {
          const q = players[1 - players.indexOf(p)];
          motion.installPlan(p, { action: "circle_left" }, frame, 50);
          execute(p, q, nextOrder(p, q, frame), frame, startAttack, startBlock);
        }
      advanceDuel(1 / 120);
      for (const p of players) {
        const f = p.fighter;
        expect(
          Math.abs(Math.min(...f.soles.map(soleY)) - GAME.sandSurfaceY) < 0.001,
          "Foot lost support in turn",
        );
        for (const leg of f.footwork.pair) {
          const ankle = leg.foot.getWorldPosition(new Vector3());
          expect(ankle.distanceTo(leg.target) < 0.001, "Ankle unreachable in orbit");
          const toe = leg.foot.localToWorld(new Vector3(0, -leg.soleDepth, leg.toe));
          if (leg !== f.footwork.active && leg.plantedToe)
            expect(toe.distanceTo(leg.plantedToe) < 0.001, "Skating in orbit");
          leg.plantedToe = leg !== f.footwork.active ? toe : null;
        }
      }
    }
    summary.orbit = players[0].yaw;
    expect(Math.abs(summary.orbit) > 2 * Math.PI, "Did not complete a full turn");
    for (const [action, guard, zone] of [
      ["thrust_high", null, "head"],
      ["thrust_arm", null, "arm"],
      ["attack", null, "body"],
      ["thrust_low", "guard_high", "leg"],
      ["thrust_low", "guard_low", "shield"],
      ["feint_high", null, null],
      ["feint_low", null, null],
    ]) {
      resetMatch({ seed: 43 });
      advanceDuel(0.3);
      const [a, b] = players;
      if (guard) startBlock(b, motion.moves[guard]);
      startAttack(a, action);
      const strike = a.attack;
      advanceDuel(0.6);
      expect((strike.strikeZone ?? null) === zone, action + " vs " + guard + " struck " + strike.strikeZone);
      if (!zone || zone === "shield") expect(b.health === 100, "Damage on feint or guard");
      else expect(b.wounds[zone] === 1 && b.health < 100, "Missing injury");
    }
    resetMatch({ seed: 6 });
    advanceDuel(0.3);
    startAttack(players[0], "attack");
    advanceDuel(0.14);
    players[1].z += 1.9;
    advanceDuel(0.5);
    expect(players[1].health === 100 && players[0].lastOutcome === "miss", "Locked attack tracked evasion");
    expect(players[1].counterTime > 0, "No opening after miss");
    return summary;
  });
  assert.deepEqual(errors, []);
  console.log("Motion checks passed", report);
} finally {
  await browser.close();
}
