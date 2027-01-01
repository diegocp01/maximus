// Every contender sees the same perspective, using the browser's live serializer.
import { observe, resetCombat, stateFor } from "../static/tactics.js";

const game = { radius: 7.2, minSpacing: 4.3, preferredSpacing: 4.85 };
function fighter(x) {
  const p = {
    x, z: 0, health: 100, velocityX: 0, hurtTimer: 0, attackCooldown: 0,
    ai: { lastAction: "idle" },
  };
  resetCombat(p);
  return p;
}
const a = fighter(-2.55), b = fighter(2.55);
const states = [stateFor(a, b, 0, game)];
function exchange(tick, action, result) {
  observe(b, a, action, tick);
  b.ai.lastAction = action;
  b.executed.result = result;
}

exchange(64, "feint_high", "miss");
exchange(163, "slash_low", "started");
b.attack = { type: "slash_low", elapsed: 0.14, duration: 0.78 };
b.x = 2.17;
states.push(stateFor(a, b, 180, game));

b.attack = null;
b.executed.result = b.lastOutcome = "miss";
a.counterTime = 0.32;
a.ai.lastAction = "dodge_left";
a.z = 1.1;
states.push(stateFor(a, b, 245, game));

a.counterTime = 0;
exchange(340, "guard_high", "blocked");
Object.assign(b, { blockTimer: 0.31, balance: 29, health: 69, stamina: 39 });
states.push(stateFor(a, b, 368, game));

exchange(540, "thrust_low", "hit");
exchange(630, "retreat", "started");
Object.assign(a, { stamina: 18, grip: 44, health: 37, balance: 46 });
a.wounds.leg = 1;
Object.assign(b, { blockTimer: 0, x: 3.52, velocityX: 2.8 });
states.push(stateFor(a, b, 646, game));
console.log(JSON.stringify(states));
