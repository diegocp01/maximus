// Local visual verification harness (test mode only, no API calls).
// Usage: node scripts/visual_check.mjs [port]
import { chromium } from "playwright-core";
import { mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";

const port = process.argv[2] ?? "5098";
const outDir = "output/visual-check";
await mkdir(outDir, { recursive: true });

const chromePath = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const browser = await chromium.launch({
  channel: "chromium",
  ...(existsSync(chromePath) ? { channel: undefined, executablePath: chromePath } : {}),
  headless: true,
  args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"],
});
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });

const consoleErrors = [];
page.on("console", (message) => {
  if (message.type() === "error") {
    consoleErrors.push(message.text());
  }
});
page.on("pageerror", (error) => consoleErrors.push(`PAGEERROR: ${error.message}`));

await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: "networkidle" });
await page.waitForFunction(() => window.MAXIMUS_DEBUG?.matchState?.assetStatus === "ready", {
  timeout: 30000,
  polling: 100,
});
await page.waitForTimeout(900);
await page.screenshot({ path: `${outDir}/01-opening.png` });

await page.waitForTimeout(9000);
await page.screenshot({ path: `${outDir}/02-mid-fight.png` });

const midState = await page.evaluate(() => {
  const { players, matchState } = window.MAXIMUS_DEBUG;
  return {
    p1: { x: players[0].x.toFixed(2), health: players[0].health, action: players[0].ai.lastAction },
    p2: { x: players[1].x.toFixed(2), health: players[1].health, action: players[1].ai.lastAction },
    isOver: matchState.isOver,
    assetStatus: matchState.assetStatus,
    fightStarted: matchState.fightStarted,
  };
});
console.log("MID STATE:", JSON.stringify(midState));

// Capture a strike moment: wait until someone is attacking.
const sawAttack = await page
  .waitForFunction(
    () => window.MAXIMUS_DEBUG.players.some((player) => player.attack && player.attack.elapsed > 0.18),
    { timeout: 30000, polling: 40 },
  )
  .then(() => true)
  .catch(() => false);
if (sawAttack) {
  await page.screenshot({ path: `${outDir}/03-strike.png` });
}
console.log("SAW ATTACK:", sawAttack);

// Capture a body-hit moment (blood particles + popup).
const sawHit = await page
  .waitForFunction(
    () => window.MAXIMUS_DEBUG.players.some((player) => player.hurtTimer > 0.3),
    { timeout: 45000, polling: 30 },
  )
  .then(() => true)
  .catch(() => false);
if (sawHit) {
  await page.screenshot({ path: `${outDir}/04-hit.png` });
  await page.waitForTimeout(1300);
  await page.screenshot({ path: `${outDir}/04b-blood-floor.png` });
}
console.log("SAW HIT:", sawHit);

// Force a KO: drop p2 health so the next landed hit finishes the match.
await page.evaluate(() => {
  window.MAXIMUS_DEBUG.players[1].health = 5;
});
const koHappened = await page
  .waitForFunction(() => window.MAXIMUS_DEBUG.matchState.isOver, { timeout: 60000, polling: 60 })
  .then(() => true)
  .catch(() => false);
console.log("KO:", koHappened);
if (koHappened) {
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${outDir}/05-ko-slowmo.png` });
  await page.waitForTimeout(2200);
  await page.screenshot({ path: `${outDir}/06-winner-overlay.png` });

  // Auto-restart check.
  const restarted = await page
    .waitForFunction(() => !window.MAXIMUS_DEBUG.matchState.isOver, { timeout: 12000, polling: 120 })
    .then(() => true)
    .catch(() => false);
  console.log("AUTO-RESTART:", restarted);
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${outDir}/07-restarted.png` });
}

const fps = await page.evaluate(
  () =>
    new Promise((resolve) => {
      let frames = 0;
      const start = performance.now();
      function tick() {
        frames += 1;
        if (performance.now() - start < 2000) {
          requestAnimationFrame(tick);
        } else {
          resolve(Math.round((frames / (performance.now() - start)) * 1000));
        }
      }
      requestAnimationFrame(tick);
    }),
);
console.log("FPS:", fps);

console.log("CONSOLE ERRORS:", consoleErrors.length ? JSON.stringify(consoleErrors, null, 2) : "none");
await browser.close();
