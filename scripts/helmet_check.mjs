// Zoomed helmet captures for plume iteration (test mode).
// Usage: node helmet_capture.mjs <port> <label>
import { chromium } from "playwright-core";
import { mkdir } from "node:fs/promises";

const port = process.argv[2] ?? "5098";
const label = process.argv[3] ?? "current";
const outDir = "/Users/diegocabezas_macbook_m1/Downloads/code_projects_mac/maximus/output/visual-check/helmet";
await mkdir(outDir, { recursive: true });

const browser = await chromium.launch({
  channel: "chromium",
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

// Pin fighters apart and idle so the helmet holds still.
await page.evaluate(() => {
  const dbg = window.MAXIMUS_DEBUG;
  setInterval(() => {
    if (!dbg?.players) return;
    dbg.players[0].x = -1.6;
    dbg.players[1].x = 1.6;
    for (const p of dbg.players) {
      if ("velocityX" in p) p.velocityX = 0;
      if ("moveInput" in p) p.moveInput = 0;
    }
  }, 16);
});
await page.waitForTimeout(700);

await page.screenshot({ path: `${outDir}/${label}-wide.png` });

// Zoom the canvas onto each helmet via CSS transform.
const zooms = [
  { name: "p1-helmet", origin: "41% 42%" },
  { name: "p2-helmet", origin: "59% 42%" },
];
for (const z of zooms) {
  await page.evaluate((origin) => {
    const canvas = document.querySelector("canvas");
    canvas.style.transform = "scale(5)";
    canvas.style.transformOrigin = origin;
  }, z.origin);
  await page.waitForTimeout(400);
  await page.screenshot({
    path: `${outDir}/${label}-${z.name}.png`,
    clip: { x: 400, y: 120, width: 800, height: 560 },
  });
}

await browser.close();
console.log("helmet captures saved:", label);
