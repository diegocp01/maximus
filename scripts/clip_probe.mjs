// Probe: capture frames labeled with each fighter's active clip + state.
import { chromium } from "playwright-core";
import { mkdir } from "node:fs/promises";

const port = process.argv[2] ?? "5098";
const outDir = "output/visual-check/probe";
await mkdir(outDir, { recursive: true });

const browser = await chromium.launch({
  channel: "chromium",
  headless: true,
  args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"],
});
const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 2 });
await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: "networkidle" });
await page.waitForTimeout(5200);

const clip = { x: 480, y: 260, width: 640, height: 420 };
for (let i = 0; i < 10; i += 1) {
  const state = await page.evaluate(() => {
    const { players } = window.MAXIMUS_DEBUG;
    return players.map((p) => ({
      clip: p.fighter.activeClip,
      t: p.fighter.activeAction ? p.fighter.activeAction.time.toFixed(2) : "-",
      hurt: p.hurtTimer.toFixed(2),
      block: p.blockTimer.toFixed(2),
      atk: p.attack ? p.attack.elapsed.toFixed(2) : "-",
      recover: p.recoverTimer ? p.recoverTimer.toFixed(2) : "-",
      vel: p.velocityX.toFixed(1),
    }));
  });
  console.log(`frame${i}`, JSON.stringify(state));
  await page.screenshot({ path: `${outDir}/p${i}.png`, clip });
  await page.waitForTimeout(650);
}
await browser.close();
console.log("probe done");
