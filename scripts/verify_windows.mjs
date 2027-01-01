// Simulate two live controllers entirely in a browser fixture. Even a failed
// interception could only reach a local -test server with providers disabled.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { chromium } from "playwright-core";
const origin = "http://127.0.0.1:" + Number(process.argv[2] || 5098);
assert.equal((await (await fetch(origin + "/health", { redirect: "error" })).json()).testMode, true);
const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const browser = await chromium.launch({ executablePath: existsSync(chrome) ? chrome : undefined });
try {
  const page = await browser.newPage({ serviceWorkers: "block" });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/*", async (route) => {
    const req = route.request(),
      url = new URL(req.url());
    if (url.origin === origin && req.method() === "GET" && !url.pathname.startsWith("/api/"))
      return route.continue();
    errors.push("Blocked request " + url.pathname);
    return route.abort();
  });
  await page.addInitScript(() => {
    const original = window.fetch;
    window.requests = [];
    window.fetch = (url, options) => {
      if (url !== "/api/ai-action") return original(url, options);
      return new Promise((resolve) => {
        const request = JSON.parse(options.body);
        window.requests.push({
          ...request,
          signal: options.signal,
          reply: (action, when = "none", then = "idle") =>
            resolve(
              Response.json({
                source: "live",
                action,
                when,
                then,
                predictedOpponentAction: "block",
                intent: "defend",
                targetRange: 4.8,
                latencyMs: 123,
                publicNote: "Guard the low line.",
              }),
            ),
        });
      });
    };
    let config;
    Object.defineProperty(window, "MAXIMUS_CONFIG", {
      set(value) {
        config = { ...value, testMode: false, decisionIntervalMs: 450, decisionTimeoutMs: 5000 };
        for (const c of config.fighters) c.configured = true;
      },
      get() {
        return config;
      },
    });
  });
  await page.goto(origin);
  await page.waitForFunction(() => window.requests.length === 2);
  const pair = await page.evaluate(() => {
    window.requests[0].reply("feint_high", "after", "thrust_low");
    return window.requests.map((r) => [r.state.tick, r.state.self.x, r.state.opponent.x, r.requestId]);
  });
  assert.equal(pair[0][0], pair[1][0]);
  assert.equal(pair[0][1], pair[1][2]);
  assert.equal(pair[0][3], pair[1][3]);
  await page.waitForFunction(() => window.MAXIMUS_DEBUG.matchState.tick > 64);
  assert.deepEqual(await page.evaluate(() => window.MAXIMUS_DEBUG.players.map((p) => p.ai.lastAction)), [
    "idle",
    "idle",
  ]);
  await page.evaluate(() => window.requests[1].reply("guard_high"));
  await page.waitForFunction(
    () => window.requests.length === 4 && window.MAXIMUS_DEBUG.players[0].ai.lastAction === "thrust_low",
  );
  const result = await page.evaluate(() => {
    const [a, b] = window.MAXIMUS_DEBUG.players;
    return [a.plan.tick, b.plan.tick, b.observations.map((e) => e.action), a.ai.lastSource];
  });
  assert.equal(result[0], result[1]);
  assert.deepEqual(result[2], ["feint_high", "thrust_low"]);
  assert.equal(result[3], "live");
  await page.evaluate(() => {
    window.requests[2].reply("recover");
    window.requests[3].reply("dodge_right");
  });
  await page.waitForFunction(() => window.requests.length === 6);
  assert.ok(await page.evaluate(() => window.requests[5].state.memory.recent.some((e) => e[0] === "thrust_low")));
  await page.locator("#restartButton").click();
  await page.waitForFunction(() => window.requests.length === 8);
  assert.ok(await page.evaluate(() => window.requests[4].signal.aborted && window.requests[5].signal.aborted));
  await page.evaluate(() => {
    window.requests[4].reply("overhead");
    window.requests[5].reply("guard_low");
  });
  await page.waitForFunction(() => window.MAXIMUS_DEBUG.matchState.tick > 64);
  assert.ok(
    await page.evaluate(() => window.MAXIMUS_DEBUG.players.every((p) => !p.observations.length && p.health === 100)),
  );
  assert.deepEqual(errors, []);
  console.log("Paired tick", result[0], "observed", result[2], "and ignored canceled replies after restart");
} finally {
  await browser.close();
}
