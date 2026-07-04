// Dump joint state when a fighter looks "sunk" to find what's writing the pose.
import { chromium } from "playwright-core";

const port = process.argv[2] ?? "5098";
const browser = await chromium.launch({
  channel: "chromium",
  headless: true,
  args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"],
});
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: "networkidle" });
await page.waitForTimeout(5200);

for (let i = 0; i < 14; i += 1) {
  const state = await page.evaluate(() => {
    const { players } = window.MAXIMUS_DEBUG;
    return players.map((p) => {
      const f = p.fighter;
      const actions = Object.entries(f.actions ?? {})
        .map(([name, action]) => ({
          name,
          w: action.getEffectiveWeight().toFixed(2),
          t: action.time.toFixed(2),
          on: action.isRunning(),
        }))
        .filter((a) => a.on || Number(a.w) > 0);
      return {
        clip: f.activeClip,
        torsoY: f.torso.position.y.toFixed(2),
        torsoX: f.torso.position.x.toFixed(2),
        torsoRotZ: f.torso.rotation.z.toFixed(2),
        lKnee: f.leftKnee.rotation.x.toFixed(2),
        rKnee: f.rightKnee.rotation.x.toFixed(2),
        lLeg: f.leftLeg.rotation.x.toFixed(2),
        spineX: f.spineRig ? f.spineRig.rotation.x.toFixed(2) : "-",
        spineY: f.spineRig ? f.spineRig.rotation.y.toFixed(2) : "-",
        rootY: f.motionRoot.position.y.toFixed(2),
        py: p.y.toFixed(2),
        actions,
      };
    });
  });
  console.log(`t${i}`, JSON.stringify(state));
  await page.waitForTimeout(600);
}
await browser.close();
