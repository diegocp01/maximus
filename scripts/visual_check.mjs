// Run against python app.py -test --port 5098. This watches a real, unmodified
// round. For fixed-step rig and contact checks use verify_motion.mjs instead.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright-core";

const origin = new URL(`http://127.0.0.1:${Number(process.argv[2] ?? 5098)}`).origin;
const health = await fetch(origin + "/health", { redirect: "error" });
assert.ok(health.ok && (await health.json()).testMode === true, "Start Maximus with -test");
const out = "output/visual-check";
await mkdir(out, { recursive: true });
const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const browser = await chromium.launch({
  executablePath: existsSync(chrome) ? chrome : undefined,
  args: process.platform === "darwin" ? ["--use-angle=metal", "--enable-gpu"] : [],
});

const errors = [];
async function openArena(options) {
  const page = await browser.newPage({ ...options, serviceWorkers: "block" });
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" || message.text().includes("Skipping stale contact shading"))
      errors.push(message.text());
  });
  page.on("response", (response) => {
    if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`);
  });
  await page.route("**/*", (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === origin && request.method() === "GET" && !url.pathname.startsWith("/api/")) {
      return route.continue();
    }
    errors.push(`Blocked ${request.method()} ${url.href}`);
    return route.abort();
  });
  await page.routeWebSocket("**/*", (socket) => {
    errors.push(`Blocked socket ${socket.url()}`);
    return socket.close();
  });
  // Tap only the game's WebAudio graph. Verify decoded cue scheduling and
  // non-silent output after the compressor, without microphone permission.
  await page.addInitScript(() => {
    const start = AudioBufferSourceNode.prototype.start;
    const connect = AudioNode.prototype.connect;
    window.audioProbe = { peak: 0, crowd: 0, blows: 0 };
    AudioBufferSourceNode.prototype.start = function (...args) {
      if (this.loop && this.buffer?.duration > 12) window.audioProbe.crowd++;
      if (this.buffer?.duration > 15 && this.buffer.duration < 16 && args[1] >= 4.35 && args[1] < 6.55)
        window.audioProbe.blows++;
      return start.apply(this, args);
    };
    AudioNode.prototype.connect = function (output, ...args) {
      if (output === this.context.destination) {
        const analyser = this.context.createAnalyser();
        connect.call(this, analyser);
        const data = new Float32Array(analyser.fftSize);
        setInterval(() => {
          analyser.getFloatTimeDomainData(data);
          for (const value of data)
            window.audioProbe.peak = Math.max(window.audioProbe.peak, Math.abs(value));
        }, 160);
      }
      return connect.call(this, output, ...args);
    };
  });
  await page.goto(origin + "/");
  assert.equal(await page.evaluate(() => window.MAXIMUS_CONFIG.testMode), true);
  await page.waitForFunction(() => window.MAXIMUS_DEBUG?.matchState?.fightStarted);
  await page.locator("#loadingOverlay").waitFor({ state: "hidden" });
  await page.evaluate(() => document.fonts.ready);
  return page;
}

function shot(page, name) {
  return page.screenshot({ path: `${out}/${name}.png` });
}

async function checkControls(page) {
  const click = (id) => page.locator("#" + id).click();
  const mode = () => page.locator("#cameraToggle span").textContent();
  const pressed = (id) => page.locator("#" + id).getAttribute("aria-pressed");
  assert.equal(await pressed("soundToggle"), "true");
  await Promise.all([
    page.waitForResponse((r) => r.url().includes("/audio/tension.mp3") && r.ok()),
    page.waitForResponse((r) => r.url().includes("/audio/combat.mp3") && r.ok()),
    page.waitForResponse((r) => r.url().includes("/audio/crowd.mp3") && r.ok()),
    click("soundToggle"),
  ]);
  assert.equal(await pressed("soundToggle"), "false");
  await click("soundToggle");
  assert.equal(await page.evaluate(() => localStorage["maximus.soundMuted"]), "true");
  await click("soundToggle");

  await click("decisionFeedToggle");
  await page.locator("#decisionFeedList li").first().waitFor();
  await page.waitForFunction(() =>
    [...document.querySelectorAll(".condition td")].every((cell) => cell.textContent.length > 0),
  );
  await shot(page, "02-decisions");
  await click("decisionFeedToggle");
  assert.equal(await page.locator(".decision-body").isVisible(), false);
  await click("hypeButton");
  assert.equal(await pressed("hypeButton"), "true");
  assert.ok(await page.evaluate(() => window.MAXIMUS_DEBUG.matchState.spectacleLevel > 1));
  await click("hypeButton");
  assert.equal(await pressed("hypeButton"), "false");

  await page.keyboard.press("c");
  assert.equal(await mode(), "Ringside");
  await click("cameraToggle");
  assert.equal(await mode(), "Wide");
  await click("hideHud");
  await page.locator(".hud").waitFor({ state: "hidden" });
  await page.waitForTimeout(720); // Let the lens finish moving to the wide mark.
  await shot(page, "03-wide");
  const initial = await page.evaluate(() => {
    const { camera } = window.MAXIMUS_DEBUG;
    return { azimuth: camera.rotation.y, fov: camera.fov };
  });
  const drag = async (from, to) => {
    await page.mouse.move(from, 450);
    await page.mouse.down();
    await page.mouse.move(to, 380, { steps: 10 });
    await page.mouse.up();
  };
  await drag(800, 960);
  assert.equal(await mode(), "Free camera");
  await page.waitForFunction(
    (y) => Math.abs(window.MAXIMUS_DEBUG.camera.rotation.y - y) > 0.45,
    initial.azimuth,
  );
  for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -100);
  await page.waitForFunction((fov) => window.MAXIMUS_DEBUG.camera.fov < fov * 0.62, initial.fov);
  await shot(page, "04-close-left");
  await drag(960, 680);
  await page.waitForFunction((y) => window.MAXIMUS_DEBUG.camera.rotation.y - y > 0.45, initial.azimuth);
  await shot(page, "05-close-right");
  assert.equal(await page.locator("footer").isVisible(), false, "Drag accidentally revealed HUD");
  await page.keyboard.press("Escape");
  assert.equal(await mode(), "Director");
  const ready = await page.evaluate(() => {
    const { scene, audience } = window.MAXIMUS_DEBUG;
    return {
      ...audience,
      lazy: !performance
        .getEntriesByType("resource")
        .some(({ name }) => /\/(portraits.webp|citizen.js|stands-view.js)$/.test(name)),
      solid: scene
        .getObjectByName("Cheering throng")
        .children.every((m) => m.isInstancedMesh && m.geometry.index.count === 3 * 64),
    };
  });
  assert.ok(ready.solid && ready.lazy && ready.triangles === 64 * ready.visible && ready.draws <= 26);
  console.log("Duel crowd", ready);
  for (let i = 0; i < 3; i++) await page.keyboard.press("c");
  assert.equal(await mode(), "Stands");
  await page.waitForFunction(() => window.MAXIMUS_DEBUG.audience.lod[2] > 0);
  const crowd = await page.evaluate(() => {
    const group = window.MAXIMUS_DEBUG.scene.getObjectByName("Stands detail");
    const distant = window.MAXIMUS_DEBUG.scene.getObjectByName("Cheering throng");
    const seats = new Map();
    for (const mesh of distant.children) {
      for (let i = 0; i < mesh.count; i++) {
        seats.set(mesh.geometry.attributes.seatId.getX(i), mesh.instanceMatrix.array[i * 16 + 12]);
      }
    }
    const continuous =
      seats.size === window.MAXIMUS_DEBUG.audience.count &&
      group.children.every((mesh) => {
        if (mesh.material.uniforms.gestures !== distant.children[0].material.uniforms.gestures) return false;
        for (let i = 0; i < mesh.count; i++) {
          const id = mesh.geometry.attributes.seatId.getX(i);
          if (seats.get(id) !== mesh.instanceMatrix.array[i * 16 + 12]) return false;
        }
        return true;
      });
    const solid = group.children.every(({ geometry, isInstancedMesh }) => {
      if (!isInstancedMesh || !geometry.index || geometry.index.count < 300) return false;
      geometry.computeBoundingBox();
      const { min, max } = geometry.boundingBox;
      return max.z - min.z > 0.2 && max.y - min.y > 1.5 && max.x - min.x > 0.3;
    });
    const resources = performance.getEntriesByType("resource").map(({ name }) => new URL(name).pathname);
    return {
      ...window.MAXIMUS_DEBUG.audience,
      solid,
      continuous,
      batches: group.children.length,
      oldCrowd: resources.some((x) => /\/(supporters|flavian)\.webp$/.test(x)),
      baked: resources.some((x) => x.endsWith("/seats.bin")),
      materials: resources.filter((x) => x.includes("/forge-")).length,
    };
  });
  assert.ok(crowd.count > 5000 && crowd.visible > 0 && crowd.visible < crowd.count);
  assert.ok(crowd.solid && crowd.continuous && crowd.baked && !crowd.oldCrowd);
  assert.equal(crowd.batches, 18);
  assert.equal(crowd.materials, 2);
  console.log("Audience", crowd);
  await shot(page, "05b-stands");
  await page.keyboard.press("c");
  assert.equal(await mode(), "Close-up");
  await page.waitForTimeout(220);
  await shot(page, "05c-fighters");
  await page.keyboard.press("c");
  assert.equal(await mode(), "Director");
  await page.mouse.click(800, 450);
  await page.locator(".hud").waitFor();
  await page.keyboard.press("h");
  assert.equal(await page.locator(".hud").isVisible(), false);
  await page.keyboard.press("h");
  await page.locator(".hud").waitFor();
}

// Measure only animation frames where the game actually submitted a render.
// Include the impact pauses and screenshot overhead. No synthetic FPS target.
function measureRound(page) {
  return page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const { renderer, matchState, players } = window.MAXIMUS_DEBUG;
        const start = matchState.startedPerformanceMs;
        const times = [];
        let frame;
        function sample(now) {
          if (matchState.startedPerformanceMs !== start) return reject(Error("Unexpected round reset"));
          if (now - start > 120000) return reject(Error("No knockout within two minutes"));
          if (renderer.info.render.frame !== frame) {
            times.push(now);
            frame = renderer.info.render.frame;
          }
          if (!matchState.isOver) return requestAnimationFrame(sample);
          const intervals = times
            .slice(1)
            .map((t, i) => t - times[i])
            .sort((a, b) => a - b);
          resolve({
            winner: matchState.winnerId,
            hp: players.map((p) => p.health),
            seconds: +((now - start) / 1000).toFixed(2),
            fps: +((1000 * intervals.length) / (now - times[0])).toFixed(1),
            p95ms: +intervals[Math.floor(intervals.length * 0.95)].toFixed(1),
          });
        }
        requestAnimationFrame(sample);
      }),
  );
}

async function watchFight(page) {
  const previous = await page.evaluate(() => window.MAXIMUS_DEBUG.matchState.startedPerformanceMs);
  await page.locator("#restartButton").click();
  const start = await page.evaluate(() => window.MAXIMUS_DEBUG.matchState.startedPerformanceMs);
  assert.ok(start > previous, "Restart click did not start a round");
  await page.waitForFunction(() =>
    window.MAXIMUS_DEBUG.players.every((p) => p.health === window.MAXIMUS_DEBUG.GAME.maxHealth),
  );
  const [round] = await Promise.all([
    measureRound(page),
    page
      .waitForFunction(() =>
        window.MAXIMUS_DEBUG.players.some(
          (p) => p.hurtTimer > 0 && p.health < window.MAXIMUS_DEBUG.GAME.maxHealth,
        ),
      )
      .then(async () => {
        await page.waitForFunction(() => window.MAXIMUS_DEBUG.effects.blood.visible);
        await page.waitForTimeout(240);
        await shot(page, "06-hit");
      }),
  ]);
  assert.ok(round.fps > 0 && round.hp.filter((hp) => hp === 0).length === 1);
  await page.waitForTimeout(460);
  await shot(page, "07-knockout");
  await page.waitForFunction(() =>
    window.MAXIMUS_DEBUG.players.some((p) => p.ko && p.fighter.footwork.landed),
  );
  const overlay = page.locator("#winnerOverlay");
  await page.waitForFunction(
    () => document.getElementById("winnerOverlay").getAttribute("aria-hidden") === "false",
  );
  assert.equal(await overlay.getAttribute("aria-hidden"), "false");
  assert.equal(await overlay.getAttribute("data-side"), round.winner);
  assert.match(await page.locator("#winnerTitle").innerText(), /wins/i);
  await page.waitForFunction(() => window.MAXIMUS_DEBUG.koBloodPool.mesh.material.opacity > 0.55);
  const effects = await page.evaluate(() => {
    const { scene, koBloodPool } = window.MAXIMUS_DEBUG;
    return {
      pool: koBloodPool.mesh.visible,
      splashes: scene.getObjectByName("splash").count,
      drops: scene.getObjectByName("drop").count,
      audio: window.audioProbe,
    };
  });
  assert.ok(effects.pool && effects.splashes && effects.drops);
  assert.ok(effects.audio.crowd && effects.audio.blows && effects.audio.peak > 0.01, JSON.stringify(effects));
  console.log("Effects", effects);
  await shot(page, "08-winner");
  assert.ok(
    await page.evaluate(() => {
      const { scene } = window.MAXIMUS_DEBUG;
      const { time, ovation } = scene.getObjectByName("Cheering throng").children[0].material.uniforms;
      return ovation.value.x >= 0 && ovation.value.x < time.value && ovation.value.y < 0;
    }),
    "Winner did not trigger an ovation",
  );
  await page.waitForFunction(() => window.MAXIMUS_DEBUG.matchState.replay?.progress > 0.45, null, {
    timeout: 6500,
  });
  await shot(page, "08b-replay");
  const view = await page.evaluate(() => {
    const { matchState, players, rays, sand, scene } = window.MAXIMUS_DEBUG;
    return {
      hp: players.map((p) => p.health),
      winner: matchState.winnerId,
      rays,
      sand,
      crowd: scene.getObjectByName("Cheering throng").userData.count,
    };
  });
  assert.deepEqual(view.hp, round.hp, "Replay changed the score");
  assert.equal(view.winner, round.winner);
  assert.ok(view.sand.prints > 0 && view.sand.slides > 0 && view.crowd > 3000);
  assert.ok(!view.rays.reason, view.rays.reason);
  console.log("Replay and arena", view);
  await page.waitForFunction(
    (start) => {
      const { matchState, players, GAME } = window.MAXIMUS_DEBUG;
      return (
        !matchState.isOver &&
        matchState.startedPerformanceMs > start &&
        players.every((p) => !p.ko && p.health === GAME.maxHealth)
      );
    },
    start,
    { timeout: 10000 },
  );
  assert.equal(await overlay.getAttribute("aria-hidden"), "true");
  // The overlay has a CSS fade after the round state resets.
  await page.waitForFunction(
    () => getComputedStyle(document.querySelector("#winnerOverlay")).opacity === "0",
  );
  await shot(page, "09-restarted");
  return round;
}

try {
  const desktop = await openArena({ viewport: { width: 1600, height: 900 } });
  await shot(desktop, "01-opening");
  console.log(
    "Desktop",
    await desktop.evaluate(() => {
      const gl = window.MAXIMUS_DEBUG.renderer.getContext();
      const debug = gl.getExtension("WEBGL_debug_renderer_info");
      return {
        gpu: debug && gl.getParameter(debug.UNMASKED_RENDERER_WEBGL),
        size: [gl.drawingBufferWidth, gl.drawingBufferHeight],
        startupMs: Math.round(performance.getEntriesByName("maximus-content-visible")[0]?.startTime),
      };
    }),
  );
  await checkControls(desktop);
  console.log("Controls passed. Watching a full duel.");
  console.log("Automatic restart passed", await watchFight(desktop));
  await desktop.close();

  const portrait = await openArena({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    hasTouch: true,
    isMobile: true,
  });
  await portrait.locator("#hideHud").tap();
  await portrait.locator(".hud").waitFor({ state: "hidden" });
  await portrait.touchscreen.tap(195, 420);
  await portrait.locator(".hud").waitFor();
  assert.ok(await portrait.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await portrait.waitForTimeout(400);
  await shot(portrait, "10-portrait");
  const bounds = await portrait.evaluate(async () => {
    const { camera, players } = window.MAXIMUS_DEBUG;
    const point = camera.position.clone();
    const start = performance.now();
    let margin = 1,
      frames = 0;
    do {
      await new Promise(requestAnimationFrame);
      for (const { fighter } of players) {
        for (const { hip, knee, foot } of fighter.footwork.pair) {
          // Include real compact-device geometry and the projected ankle.
          for (const joint of [hip, knee, foot]) {
            joint.getWorldPosition(point).project(camera);
            margin = Math.min(margin, 1 - Math.abs(point.x), 1 - Math.abs(point.y));
          }
        }
      }
      frames++;
    } while (performance.now() - start < 4500);
    return { frames, margin };
  });
  assert.ok(bounds.margin > 0, "Portrait camera cropped a leg");
  console.log("Portrait framing", bounds);
  for (let i = 0; i < 3; i++) await portrait.locator("#cameraToggle").tap();
  await portrait.waitForFunction(() => window.MAXIMUS_DEBUG.audience.lod[2] > 0);
  await shot(portrait, "11-stands");
  await portrait.locator("#cameraToggle").tap();
  await portrait.waitForTimeout(200);
  await shot(portrait, "12-portrait-detail");
  await portrait.locator("#cameraToggle").tap();
  assert.equal(await portrait.locator("#cameraToggle span").textContent(), "Director");
  // Run a short second case to exercise a real touch skip, separately
  // from the full-length desktop round and its performance sample.
  await portrait.evaluate(() => {
    for (const p of window.MAXIMUS_DEBUG.players) p.health = 1;
  });
  await portrait.locator(".instant-replay").tap({ timeout: 20000 });
  await portrait.waitForFunction(() => !window.MAXIMUS_DEBUG.matchState.replay);
  assert.ok(await portrait.evaluate(() => window.MAXIMUS_DEBUG.matchState.isOver));
  await portrait.waitForFunction(() => !window.MAXIMUS_DEBUG.matchState.isOver, null, { timeout: 5000 });
  await portrait.close();
  assert.deepEqual(errors, []);
  console.log(`Portrait tap passed. No errors or forbidden requests. Screenshots in ${out}`);
} finally {
  if (errors.length) console.error(errors);
  await browser.close();
}
