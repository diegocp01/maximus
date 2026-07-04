// Close-up captures of the fighters for visual detail iteration (test mode).
// Usage: node scripts/closeup_check.mjs [port]
import { chromium } from "playwright-core";
import { mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";

const port = process.argv[2] ?? "5098";
const outDir = "output/visual-check/closeup";
await mkdir(outDir, { recursive: true });

const chromePath = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const browser = await chromium.launch({
  channel: "chromium",
  ...(existsSync(chromePath) ? { channel: undefined, executablePath: chromePath } : {}),
  headless: true,
  args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"],
});
const page = await browser.newPage({
  viewport: { width: 1600, height: 900 },
  deviceScaleFactor: 2,
});

page.on("pageerror", (error) => console.log("PAGEERROR:", error.message));
await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: "networkidle" });
await page.waitForFunction(() => window.MAXIMUS_DEBUG?.matchState?.assetStatus === "ready", {
  timeout: 30000,
  polling: 100,
});
await page.waitForTimeout(900);

const clip = { x: 480, y: 260, width: 640, height: 420 };

await page.screenshot({ path: `${outDir}/c1-stance.png`, clip });

await page
  .waitForFunction(
    () => window.MAXIMUS_DEBUG.players.some((p) => p.attack && p.attack.elapsed > 0.2 && p.attack.elapsed < 0.34),
    { timeout: 30000, polling: 25 },
  )
  .catch(() => {});
await page.screenshot({ path: `${outDir}/c2-strike.png`, clip });

await page
  .waitForFunction(() => window.MAXIMUS_DEBUG.players.some((p) => p.blockTimer > 0.2), {
    timeout: 30000,
    polling: 25,
  })
  .catch(() => {});
await page.screenshot({ path: `${outDir}/c3-block.png`, clip });

await page
  .waitForFunction(() => window.MAXIMUS_DEBUG.players.some((p) => Math.abs(p.velocityX) > 2), {
    timeout: 30000,
    polling: 25,
  })
  .catch(() => {});
await page.screenshot({ path: `${outDir}/c4-walk.png`, clip });

await page
  .waitForFunction(() => window.MAXIMUS_DEBUG.matchState.isOver, { timeout: 120000, polling: 60 })
  .catch(() => {});
await page.waitForTimeout(900);
await page.screenshot({ path: `${outDir}/c5-ko.png`, clip });

await browser.close();
console.log("closeups saved");
