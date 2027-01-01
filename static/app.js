import { createReplay } from "./replay.js";
import { createDecals } from "./decals.js";
import {
  dressGladiator,
  recordShieldStrike,
  updateCondition,
  updateSkirt,
  loadFighterTextures,
  updateSoftHorsehairPhysics,
} from "./fighter-art.js";
import { sampleBlade, seatBlade } from "./contact.js";
import { recordWound } from "./fighter-condition.js";
import {
  HZ,
  STEP,
  moves,
  resetCombat,
  distance,
  advanceBody,
  constrainPair,
  randomStream,
  spar,
  stateFor,
  pairedDecisions,
  installPlan,
  nextOrder,
  execute,
} from "./tactics.js";
import { poseCombatant, solveWeapons } from "./combat-rig.js";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { buildColosseum } from "./colosseum.js";
import { createLens } from "./lens.js";
import { createArenaAudio } from "./arena-audio.js";

const canvas = document.querySelector("#scene");
const p1AgentNameEl = document.querySelector("#p1AgentName");
const p2AgentNameEl = document.querySelector("#p2AgentName");
const p1HealthBar = document.querySelector("#p1HealthBar");
const p2HealthBar = document.querySelector("#p2HealthBar");
const p1HealthText = document.querySelector("#p1HealthText");
const p2HealthText = document.querySelector("#p2HealthText");
const decisionFeedEl = document.querySelector("#decisionFeed");
const decisionFeedListEl = document.querySelector("#decisionFeedList");
const decisionFeedToggleEl = document.querySelector("#decisionFeedToggle");
const duelStateEl = document.querySelector("#duelState");
const hypeButton = document.querySelector("#hypeButton");
const restartButton = document.querySelector("#restartButton");
const winnerOverlayEl = document.querySelector("#winnerOverlay");
const winnerTitleEl = document.querySelector("#winnerTitle");
const winnerSubEl = document.querySelector("#winnerSub");
const p1HealthGhostEl = document.querySelector("#p1HealthGhost");
const p2HealthGhostEl = document.querySelector("#p2HealthGhost");
const loadingOverlayEl = document.querySelector("#loadingOverlay");

const DECISION_FEED_COLLAPSED_KEY = "maximus.decisionFeedCollapsed";

function readStoredDecisionFeedCollapsed() {
  try {
    const saved = window.localStorage?.getItem(DECISION_FEED_COLLAPSED_KEY);
    return saved !== "false";
  } catch {
    return true;
  }
}

function setDecisionFeedCollapsed(collapsed) {
  if (!decisionFeedEl || !decisionFeedToggleEl) {
    return;
  }

  decisionFeedEl.classList.toggle("is-collapsed", collapsed);
  if (!collapsed && window.MAXIMUS_DEBUG) renderDecisionFeed();
  decisionFeedToggleEl.setAttribute("aria-expanded", collapsed ? "false" : "true");
  decisionFeedToggleEl.setAttribute("aria-label", collapsed ? "Show live decisions" : "Hide live decisions");
  decisionFeedToggleEl.setAttribute("title", collapsed ? "Show live decisions" : "Hide live decisions");

  try {
    window.localStorage?.setItem(DECISION_FEED_COLLAPSED_KEY, String(collapsed));
  } catch {
    // Non-essential preference; ignore private-mode/storage failures.
  }
}

setDecisionFeedCollapsed(readStoredDecisionFeedCollapsed());
decisionFeedToggleEl?.addEventListener("click", () => {
  setDecisionFeedCollapsed(!decisionFeedEl?.classList.contains("is-collapsed"));
});

const appConfig = window.MAXIMUS_CONFIG ?? {};
document.body.dataset.testMode = appConfig.testMode ? "on" : "off";
const fighterConfigs = Array.isArray(appConfig.fighters) ? appConfig.fighters : [];
const fighterConfigById = new Map(fighterConfigs.map((fighter) => [fighter.id, fighter]));
const AI_INTERVAL_MS =
  Number.isFinite(Number(appConfig.decisionIntervalMs)) && Number(appConfig.decisionIntervalMs) > 0
    ? Number(appConfig.decisionIntervalMs)
    : 900;
const TEST_OPENING =
  appConfig.testOpening && typeof appConfig.testOpening === "object" ? appConfig.testOpening : null;
const TEST_MODE = Boolean(appConfig.testMode);
const HISTORY_ENABLED = !TEST_MODE;
const FIGHTER_VISUAL_SCALE = 1.357;
const ASSET_MANIFEST_URL =
  typeof appConfig.assetManifestUrl === "string" && appConfig.assetManifestUrl
    ? appConfig.assetManifestUrl
    : "/static/assets/manifest.json";
const REQUESTED_QUALITY_PRESET =
  typeof appConfig.sceneQualityPreset === "string" && appConfig.sceneQualityPreset
    ? appConfig.sceneQualityPreset
    : "balanced";
const IS_COMPACT_TOUCH_DEVICE = window.matchMedia(
  "(max-width: 760px), (pointer: coarse) and (max-width: 1024px)",
).matches;
const DEVICE_MEMORY_GB = Number(navigator.deviceMemory || 0);
const IS_MEMORY_CONSTRAINED = DEVICE_MEMORY_GB > 0 && DEVICE_MEMORY_GB <= 4;
const IS_CONSTRAINED_DEVICE = IS_COMPACT_TOUCH_DEVICE || IS_MEMORY_CONSTRAINED;
const manifest = await fetch(ASSET_MANIFEST_URL)
  .then((response) => {
    if (!response.ok) throw new Error("Missing asset manifest");
    return response.json();
  })
  .catch(assetError);
const sceneQuality = {
  ...(manifest.qualityPresets[REQUESTED_QUALITY_PRESET] ?? manifest.qualityPresets.balanced),
};
if (IS_CONSTRAINED_DEVICE)
  Object.assign(sceneQuality, {
    pixelRatioMax: 1.45,
    pixelBudget: 1450000,
    shadowMapSize: 1024,
  });

function readOpeningActions(fighterId) {
  if (!TEST_MODE || !TEST_OPENING?.fighters || typeof TEST_OPENING.fighters !== "object") {
    return [];
  }

  const moves = TEST_OPENING.fighters[fighterId];
  if (!Array.isArray(moves)) {
    return [];
  }

  return moves.map((action) => normalizeAiAction(typeof action === "string" ? action.toLowerCase() : "idle"));
}

const scene = new THREE.Scene();
const renderer = new THREE.WebGLRenderer({ canvas, powerPreference: "high-performance" });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.94;
const camera = new THREE.PerspectiveCamera(40, 1, 0.14, 140);
const lens = createLens(renderer, scene, camera, sceneQuality);
const clock = new THREE.Timer();
clock.connect(document);
const arenaRoot = new THREE.Group();
scene.add(arenaRoot);

const tempMatrix = new THREE.Matrix4();
const tempQuaternion = new THREE.Quaternion();
const petalScale = new THREE.Vector3(1, 1, 1);
const petalRotation = new THREE.Euler();

const tempColor = new THREE.Color();

const GAME = {
  moveSpeed: 5.6,
  moveAcceleration: 31,
  impulseFriction: 8.8,
  sandSurfaceY: 0.08,
  radius: 7.2,
  minSpacing: 4.3,
  openingSpacing: 5.1,
  preferredSpacing: 4.85,
  blockVisualTime: 0.54,
  maxHealth: 100,
};

const ATTACKS = { punch: { range: 5.18 } };
const IMPACT_EFFECT_TIME = 0.52;

const matchState = {
  isOver: false,
  winner: null,
  winnerId: null,
  replay: null,
  spectacleLevel: 1,
  impact: { strength: 0, timeLeft: 0, kind: "block", direction: 1, position: new THREE.Vector3() },
  crowdReaction: { serial: 0, strength: 0, struck: null, kind: "block" },
  director: {
    koTime: 0,
    hitStopTime: 0,
    shakeTime: 0,
    shakeDuration: 0.001,
    shakeStrength: 0,
    shakeDirection: 1,
  },
  assetsReady: false,
  assetStatus: "loading",
  fightStarted: false,
  startedAtEpochMs: Date.now(),
  startedPerformanceMs: performance.now(),
  historySaved: false,
  historySaveState: HISTORY_ENABLED ? "armed" : "disabled",
  autoRestartAt: 0,
  decisionFeed: [],
  crowdSurge: 0,
  crowdKoSurge: 0,
  windProfile: null,
};

function createMatchWindProfile(seed = Math.random()) {
  const direction = seed * Math.PI * 2;
  const strength = 0.58 + Math.random() * 0.52;
  const tempo = 0.58 + Math.random() * 0.38;
  const gustiness = 0.72 + Math.random() * 0.88;
  const skirtLift = 0.28 + Math.random() * 0.34;
  return {
    direction,
    strength,
    tempo,
    gustiness,
    skirtLift,
    phase: Math.random() * Math.PI * 2,
    x: Math.cos(direction),
    z: Math.sin(direction),
  };
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function damp(current, target, smoothing) {
  return current + (target - current) * smoothing;
}

function mix(current, target, amount) {
  return current + (target - current) * amount;
}

function easeOutQuad(value) {
  return 1 - (1 - value) * (1 - value);
}

function smoothstep(edge0, edge1, value) {
  const normalized = clamp((value - edge0) / Math.max(edge1 - edge0, 0.0001), 0, 1);
  return normalized * normalized * (3 - normalized * 2);
}

function roundNumber(value, digits = 2) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function formatActionLabel(action) {
  if (!action) {
    return "idle";
  }

  return `${action}`.replaceAll("_", " ").replace(/^\w/, (character) => character.toUpperCase());
}

function formatIntentLabel(intent) {
  const labels = {
    pressure: "Pressure",
    close_range: "Close range",
    hold_range: "Hold range",
    bait_whiff: "Bait whiff",
    punish: "Punish",
    defend: "Defend",
    recover: "Recover",
  };
  return labels[intent] || "Reading";
}

function formatConfidence(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) {
    return "50%";
  }
  return `${Math.round(clamp(numeric, 0, 1) * 100)}%`;
}

function canonicalReadAction(action) {
  return normalizeAiAction(action);
}

function readAccuracyLabel(player) {
  const total = player.ai.readTotal ?? 0;
  if (!total) {
    return "0/0";
  }
  return `${player.ai.readCorrect ?? 0}/${total}`;
}

function formatSourceLabel(source) {
  if (source === "live") {
    return "live AI";
  }
  if (source === "fallback") {
    return "local fallback";
  }
  if (source === "scripted") {
    return "opening book";
  }
  if (source === "disabled") {
    return "idle";
  }
  return source || "system";
}

function brandDisplayLabel(controller) {
  if (controller?.provider === "openai") {
    return "OpenAI GPT";
  }
  if (controller?.provider === "anthropic") {
    return "Anthropic Claude";
  }
  return controller?.displayName || controller?.label || "AI Fighter";
}

function compactHudModelLabel(player) {
  const controller = player.controller;
  let model = controller?.model || controller?.label || "model";
  if (controller?.provider === "openai") {
    model = model.replace(/^gpt/i, "GPT");
  } else if (controller?.provider === "anthropic") {
    model = model.replace(/-202\d+$/, "").replace(/-4-5\b/, "-4.5");
  }
  return model;
}

function renderDecisionFeed() {
  if (decisionFeedEl.classList.contains("is-collapsed")) return;
  decisionFeedListEl.replaceChildren(
    ...matchState.decisionFeed.map((item, index) => {
      const card = document.createElement("li");
      card.className = `decision-card decision-card-${item.side ?? "left"}`;
      if (item.type) {
        card.classList.add(`decision-card-${item.type}`);
      }
      if (index === 0) {
        card.classList.add("is-newest");
      }
      card.style.setProperty("--age", String(index));

      const head = document.createElement("div");
      head.className = "decision-card-head";

      const action = document.createElement("strong");
      action.className = "decision-card-action";
      action.textContent = item.action;

      const meta = document.createElement("span");
      meta.className = "decision-card-meta";

      const fighter = document.createElement("span");
      fighter.className = "decision-card-fighter";
      fighter.textContent = item.fighter;
      meta.append(fighter);

      if ((item.count ?? 1) > 1) {
        const count = document.createElement("span");
        count.className = "decision-card-count";
        count.textContent = `×${item.count}`;
        meta.append(count);
      }

      head.append(action, meta);

      const detail = document.createElement("span");
      detail.className = "decision-card-detail";
      detail.textContent =
        item.type === "decision"
          ? [item.source, item.read].filter(Boolean).join(" · ")
          : item.read || item.note || "";
      if (item.note) card.title = item.note;

      card.append(head, detail);
      if (item.plan) {
        const plan = document.createElement("span");
        plan.className = "decision-card-detail";
        plan.textContent = item.plan;
        card.append(plan);
      }
      return card;
    }),
  );
}

const FEED_MAX = 5;

function feedSignature(entry) {
  return `${entry.side}::${entry.type}::${entry.action}::${entry.read ?? ""}`;
}

function commitFeedEntry(entry) {
  entry.sig = feedSignature(entry);
  entry.count = 1;
  const feed = matchState.decisionFeed;
  const head = feed[0];
  if (head && head.sig === entry.sig) {
    head.count = (head.count ?? 1) + 1;
    head.id = entry.id;
    head.source = entry.source;
    head.note = entry.note;
  } else {
    feed.unshift(entry);
  }
  matchState.decisionFeed = feed.slice(0, FEED_MAX);
  renderDecisionFeed();
}

function pushDecisionFeed(player, action, result) {
  if (!decisionFeedListEl) {
    return;
  }

  const source = result?.source ?? player.ai.lastSource ?? "fallback";
  if (source === "fallback" && (action === "left" || action === "right" || action === "idle")) {
    return;
  }

  const entry = {
    id: `${player.id}-${performance.now().toFixed(1)}`,
    side: player.id === "p1" ? "left" : "right",
    type: "decision",
    fighter: brandDisplayLabel(player.controller),
    action: formatActionLabel(action),
    read: result?.reacted
      ? `Reaction · ${formatActionLabel(result.when)}`
      : result?.source === "scripted"
        ? ""
        : `${formatIntentLabel(result?.intent ?? player.ai.lastIntent)} • expects ${formatActionLabel(
            result?.predictedOpponentAction ?? player.ai.predictedOpponentAction,
          )} ${formatConfidence(result?.predictionConfidence ?? player.ai.predictionConfidence)}`,
    note: result?.publicNote ?? player.ai.publicNote ?? "",
    plan: source === "live" ? player.ai.publicNote : "",
    source: formatSourceLabel(source) + (result?.latencyMs ? " " + result.latencyMs + "ms" : ""),
  };
  commitFeedEntry(entry);
}

function pushReadOutcomeFeed(player, observedAction, correct) {
  if (!decisionFeedListEl) {
    return;
  }

  const entry = {
    id: `${player.id}-read-${performance.now().toFixed(1)}`,
    side: player.id === "p1" ? "left" : "right",
    type: correct ? "read-correct" : "read-miss",
    fighter: brandDisplayLabel(player.controller),
    action: correct ? "READ CORRECT" : "MISREAD",
    source: readAccuracyLabel(player),
    read: `Expected ${formatActionLabel(player.ai.predictedOpponentAction)} • saw ${formatActionLabel(observedAction)}`,
    note: player.ai.publicNote ?? "",
  };
  commitFeedEntry(entry);
}

function createRadialTexture({
  size = 256,
  innerColor = "rgba(255,255,255,1)",
  outerColor = "rgba(255,255,255,0)",
  innerStop = 0.08,
  outerStop = 1,
}) {
  const canvasEl = document.createElement("canvas");
  canvasEl.width = size;
  canvasEl.height = size;
  const context = canvasEl.getContext("2d");

  if (!context) {
    throw new Error("Canvas texture context unavailable.");
  }

  const gradient = context.createRadialGradient(
    size * 0.5,
    size * 0.5,
    size * innerStop,
    size * 0.5,
    size * 0.5,
    size * 0.5 * outerStop,
  );
  gradient.addColorStop(0, innerColor);
  gradient.addColorStop(0.36, innerColor);
  gradient.addColorStop(1, outerColor);
  context.fillStyle = gradient;
  context.fillRect(0, 0, size, size);

  const texture = new THREE.CanvasTexture(canvasEl);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createBloodSpatterTexture() {
  const canvasEl = document.createElement("canvas");
  canvasEl.width = 384;
  canvasEl.height = 192;
  const context = canvasEl.getContext("2d");

  if (!context) {
    throw new Error("Canvas texture context unavailable.");
  }

  context.clearRect(0, 0, canvasEl.width, canvasEl.height);

  // Blood soaking into sand: a broad faint absorption halo first (damp sand
  // discolors beyond the liquid), then a fresher crimson core that still dries
  // down into the floor without turning neon.
  const haloGradient = context.createRadialGradient(160, 92, 12, 160, 92, 130);
  haloGradient.addColorStop(0, "rgba(126, 44, 28, 0.42)");
  haloGradient.addColorStop(0.55, "rgba(110, 34, 22, 0.28)");
  haloGradient.addColorStop(1, "rgba(88, 34, 20, 0)");
  context.fillStyle = haloGradient;
  context.beginPath();
  context.ellipse(162, 95, 122, 58, -0.08, 0, Math.PI * 2);
  context.fill();

  const coreGradient = context.createRadialGradient(160, 92, 6, 160, 92, 96);
  coreGradient.addColorStop(0, "rgba(128, 18, 14, 0.86)");
  coreGradient.addColorStop(0.45, "rgba(108, 15, 11, 0.64)");
  coreGradient.addColorStop(0.78, "rgba(86, 18, 10, 0.32)");
  coreGradient.addColorStop(1, "rgba(68, 16, 9, 0)");
  context.fillStyle = coreGradient;
  context.beginPath();
  context.ellipse(162, 95, 88, 40, -0.08, 0, Math.PI * 2);
  context.fill();

  const droplets = [
    [58, 74, 16, 8, -0.2, 0.42],
    [88, 116, 12, 6, 0.35, 0.38],
    [118, 52, 9, 5, -0.5, 0.32],
    [238, 64, 14, 7, 0.18, 0.4],
    [264, 112, 18, 8, -0.32, 0.44],
    [304, 88, 10, 5, 0.2, 0.32],
    [330, 126, 6, 4, -0.15, 0.26],
    [34, 102, 6, 4, 0.1, 0.24],
    [206, 138, 7, 4, 0.6, 0.28],
  ];

  for (const [x, y, radiusX, radiusY, rotation, alpha] of droplets) {
    const dropGradient = context.createRadialGradient(x, y, 1, x, y, Math.max(radiusX, radiusY) * 1.4);
    dropGradient.addColorStop(0, `rgba(118, 16, 12, ${alpha})`);
    dropGradient.addColorStop(0.7, `rgba(94, 28, 16, ${alpha * 0.5})`);
    dropGradient.addColorStop(1, "rgba(94, 28, 16, 0)");
    context.fillStyle = dropGradient;
    context.beginPath();
    context.ellipse(x, y, radiusX * 1.4, radiusY * 1.4, rotation, 0, Math.PI * 2);
    context.fill();
  }

  context.strokeStyle = "rgba(104, 14, 10, 0.4)";
  context.lineWidth = 7;
  context.lineCap = "round";
  for (const [startX, startY, endX, endY] of [
    [118, 94, 52, 78],
    [196, 88, 284, 58],
    [182, 105, 308, 128],
    [142, 116, 82, 142],
  ]) {
    context.beginPath();
    context.moveTo(startX, startY);
    context.quadraticCurveTo((startX + endX) * 0.5, startY + (endY - startY) * 0.2, endX, endY);
    context.stroke();
  }

  const texture = new THREE.CanvasTexture(canvasEl);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createBloodDropTexture() {
  const canvasEl = document.createElement("canvas");
  canvasEl.width = 128;
  canvasEl.height = 128;
  const context = canvasEl.getContext("2d");

  if (!context) {
    throw new Error("Canvas texture context unavailable.");
  }

  context.clearRect(0, 0, 128, 128);

  const stain = context.createRadialGradient(64, 66, 2, 64, 66, 44);
  stain.addColorStop(0, "rgba(132, 15, 11, 0.9)");
  stain.addColorStop(0.48, "rgba(118, 18, 12, 0.64)");
  stain.addColorStop(0.74, "rgba(92, 24, 14, 0.36)");
  stain.addColorStop(1, "rgba(92, 24, 14, 0)");
  context.fillStyle = stain;
  context.beginPath();
  context.ellipse(64, 66, 34, 22, -0.22, 0, Math.PI * 2);
  context.fill();

  context.fillStyle = "rgba(78, 7, 6, 0.5)";
  for (const [x, y, rx, ry, rot] of [
    [44, 59, 9, 5, -0.5],
    [64, 67, 16, 9, -0.16],
    [82, 73, 10, 5, 0.32],
    [96, 52, 5, 3, 0.18],
  ]) {
    context.beginPath();
    context.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2);
    context.fill();
  }

  context.strokeStyle = "rgba(96, 10, 8, 0.42)";
  context.lineWidth = 5;
  context.lineCap = "round";
  for (const [sx, sy, ex, ey] of [
    [63, 68, 28, 58],
    [68, 66, 104, 80],
  ]) {
    context.beginPath();
    context.moveTo(sx, sy);
    context.quadraticCurveTo((sx + ex) * 0.5, sy + (ey - sy) * 0.1, ex, ey);
    context.stroke();
  }

  const texture = new THREE.CanvasTexture(canvasEl);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createSandMarkTexture(kind = "footprint") {
  const canvasEl = document.createElement("canvas");
  canvasEl.width = 256;
  canvasEl.height = 256;
  const context = canvasEl.getContext("2d");

  if (!context) {
    throw new Error("Canvas texture context unavailable.");
  }

  context.clearRect(0, 0, 256, 256);
  context.lineCap = "round";
  context.lineJoin = "round";

  if (kind === "scuff") {
    for (let index = 0; index < 7; index += 1) {
      const y = 90 + index * 12 + Math.sin(index * 1.7) * 8;
      const alpha = 0.16 - index * 0.012;
      context.strokeStyle = `rgba(78, 47, 24, ${alpha})`;
      context.lineWidth = 7 - index * 0.45;
      context.beginPath();
      context.moveTo(42, y);
      context.bezierCurveTo(82, y - 24, 142, y + 20, 214, y - 10);
      context.stroke();
    }
  } else if (kind === "impact") {
    const gradient = context.createRadialGradient(128, 128, 4, 128, 128, 120);
    gradient.addColorStop(0, "rgba(78, 45, 22, 0.32)");
    gradient.addColorStop(0.52, "rgba(92, 55, 27, 0.18)");
    gradient.addColorStop(1, "rgba(92, 55, 27, 0)");
    context.fillStyle = gradient;
    context.beginPath();
    context.ellipse(128, 128, 104, 58, -0.18, 0, Math.PI * 2);
    context.fill();

    context.strokeStyle = "rgba(64, 39, 20, 0.13)";
    context.lineWidth = 5;
    for (let index = 0; index < 9; index += 1) {
      const angle = index * 0.68;
      context.beginPath();
      context.moveTo(128 + Math.cos(angle) * 18, 128 + Math.sin(angle) * 10);
      context.lineTo(128 + Math.cos(angle) * (62 + index * 4), 128 + Math.sin(angle) * (28 + index * 3));
      context.stroke();
    }
  } else {
    const soleGradient = context.createRadialGradient(128, 128, 4, 128, 128, 92);
    soleGradient.addColorStop(0, "rgba(70, 42, 22, 0.34)");
    soleGradient.addColorStop(0.62, "rgba(88, 52, 26, 0.2)");
    soleGradient.addColorStop(1, "rgba(88, 52, 26, 0)");
    context.fillStyle = soleGradient;
    context.beginPath();
    context.ellipse(128, 134, 44, 86, -0.08, 0, Math.PI * 2);
    context.fill();

    context.fillStyle = "rgba(56, 34, 18, 0.17)";
    for (let index = 0; index < 5; index += 1) {
      context.beginPath();
      context.ellipse(83 + index * 20, 52 + Math.abs(index - 2) * 4, 8, 10, 0, 0, Math.PI * 2);
      context.fill();
    }

    context.strokeStyle = "rgba(255, 229, 181, 0.05)";
    context.lineWidth = 5;
    context.beginPath();
    context.ellipse(128, 135, 38, 76, -0.08, 0.24, Math.PI * 1.7);
    context.stroke();
  }

  const texture = new THREE.CanvasTexture(canvasEl);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

const softDiscTexture = createRadialTexture({
  innerColor: "rgba(255, 232, 186, 1)",
  outerColor: "rgba(255, 232, 186, 0)",
  innerStop: 0.02,
  outerStop: 1,
});
const smokeTexture = createRadialTexture({
  innerColor: "rgba(226, 185, 118, 0.9)",
  outerColor: "rgba(226, 185, 118, 0)",
  innerStop: 0.08,
  outerStop: 1,
});
const bloodSpatterTexture = createBloodSpatterTexture();
const bloodDropTexture = createBloodDropTexture();
const footprintTexture = createSandMarkTexture("footprint");
const scuffTexture = createSandMarkTexture("scuff");
const impactSandTexture = createSandMarkTexture("impact");

// Shared arena wind: a slow weather swell with gust fronts layered on top, so
// every cloth in the bowl breathes coherently instead of waving independently.
const WIND = { gust: 0.6, low: 0.6, x: 1, z: 0, profile: null };

function sampleWind(elapsed) {
  const profile = matchState.windProfile ?? (matchState.windProfile = createMatchWindProfile(0.37));
  const t = elapsed * profile.tempo;
  const swell = Math.sin(t * 0.16 + 1.3 + profile.phase) * 0.5 + 0.5;
  const gusts = Math.sin(t * 0.47 + Math.sin(t * 0.23 + profile.phase) * 1.7) * 0.5 + 0.5;
  const flutter = Math.sin(t * 1.31 + Math.sin(t * 0.71 + profile.phase) * 2.2) * 0.5 + 0.5;
  WIND.low = 0.25 + swell * 0.45;
  WIND.gust = clamp(
    (0.18 + swell * 0.3 + gusts * gusts * 0.55 * profile.gustiness + flutter * 0.18) * profile.strength,
    0.12,
    1.85,
  );
  WIND.x = profile.x;
  WIND.z = profile.z;
  WIND.profile = profile;
  return WIND;
}

// One instanced pass for all of the near-ground occlusion. A glancing
// angle can hide the projected sun shadow beneath a sandal or shoulder.
function buildContactShadows() {
  const capacity = 24;
  const geometry = new THREE.PlaneGeometry(2, 2);
  const weights = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1);
  geometry.setAttribute("weight", weights);
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    vertexShader: `
      attribute float weight;
      varying float opacity;
      varying vec2 uvShadow;
      void main() {
        opacity = weight;
        uvShadow = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      varying float opacity;
      varying vec2 uvShadow;
      void main() {
        float falloff = max(0., 1. - dot(uvShadow, uvShadow));
        gl_FragColor = vec4(.017, .009, .005, opacity * falloff * falloff);
      }`,
  });
  const patches = new THREE.InstancedMesh(geometry, material, capacity);
  patches.name = "Gladiator contact shadows";
  patches.renderOrder = -96;
  patches.frustumCulled = false;
  arenaRoot.add(patches);

  const transform = new THREE.Object3D();
  let index = 0;
  function patch(x, z, length, width, yaw, opacity) {
    if (opacity <= 0.003) return;
    transform.rotation.set(-Math.PI / 2, 0, yaw);
    transform.position.set(x, GAME.sandSurfaceY + 0.004, z);
    transform.scale.set(length, width, 1);
    transform.updateMatrix();
    weights.setX(index, opacity);
    patches.setMatrixAt(index++, transform.matrix);
  }

  function body(node, length, width, strength, yaw) {
    const m = node.matrixWorld.elements;
    const fade = 1 - smoothstep(0.5, 1.65, m[13]);
    patch(m[12], m[14], length, width, yaw, strength * fade);
  }

  return function updateContactShadows() {
    index = 0;
    for (const p of players) {
      const f = p.fighter;
      patch(f.root.position.x, f.root.position.z, 2.32, 1.12, p.yaw + p.facing * 0.34, 0.22);
      for (const leg of f.footwork.pair) {
        const sole = f.soles[leg.sign > 0 ? 1 : 0];
        sole.updateWorldMatrix(true, false);
        const m = sole.matrixWorld.elements;
        const yaw = Math.atan2(-m[2], m[0]);
        const h = Math.max(0, m[13] + m[5] * sole.geometry.boundingBox.min.y - GAME.sandSurfaceY);
        const pressure = 1 - smoothstep(0, 0.27, h);
        patch(m[12], m[14], 1.13, 0.66, yaw, 0.4 - 0.6 * h);
        patch(m[12], m[14], 0.76, 0.34, yaw, 0.89 * pressure);
        if (p.ko && !matchState.replay)
          patch(leg.target.x, leg.target.z, 0.36, 0.31, yaw, 0.6 * (1 - pressure));
      }
      if (p.ko) {
        const yaw = p.yaw - 0.64 * p.facing;
        f.neckRig.updateWorldMatrix(false, false);
        f.pelvisRig.updateWorldMatrix(false, false);
        f.shield.updateWorldMatrix(false, false);
        f.hand.updateWorldMatrix(false, false);
        body(f.pelvisRig, 1.68, 1.15, 0.76, yaw);
        body(f.spineRig, 1.92, 1.38, 0.8, yaw);
        body(f.neckRig, 1.41, 1.3, 0.91, yaw);
        body(f.shield, 1.4, 0.95, 0.77, yaw);
        body(f.hand, 1.04, 0.62, 0.63, yaw);
      }
    }
    patches.count = index;
    weights.needsUpdate = true;
    patches.instanceMatrix.needsUpdate = true;
  };
}

function buildImpactEffects() {
  const sparkCount = 130;
  const sparkPositions = new Float32Array(sparkCount * 3);
  sparkPositions.fill(-50);
  const sparkGeometry = new THREE.BufferGeometry();
  sparkGeometry.setAttribute("position", new THREE.BufferAttribute(sparkPositions, 3));
  const sparkData = Array.from({ length: sparkCount }, () => ({ life: 0, vx: 0, vy: 0, vz: 0 }));

  const sparks = new THREE.Points(
    sparkGeometry,
    new THREE.PointsMaterial({
      color: 0xffd27a,
      map: softDiscTexture,
      size: 0.26,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  sparks.frustumCulled = false;
  arenaRoot.add(sparks);

  const bloodCount = 220;
  const bloodPositions = new Float32Array(bloodCount * 3);
  bloodPositions.fill(-50);
  const bloodGeometry = new THREE.BufferGeometry();
  bloodGeometry.setAttribute("position", new THREE.BufferAttribute(bloodPositions, 3));
  const bloodData = Array.from({ length: bloodCount }, () => ({ life: 0, vx: 0, vy: 0, vz: 0 }));

  const blood = new THREE.Points(
    bloodGeometry,
    new THREE.PointsMaterial({
      color: 0x9c0d09,
      map: createRadialTexture({ size: 64, innerStop: 0.43 }),
      size: 0.146,
      transparent: true,
      opacity: 0.94,
      depthWrite: false,
      blending: THREE.NormalBlending,
    }),
  );
  blood.frustumCulled = false;
  blood.name = "Blood droplets";
  arenaRoot.add(blood);

  const gritCount = 120;
  const gritPositions = new Float32Array(gritCount * 3);
  gritPositions.fill(-50);
  const gritGeometry = new THREE.BufferGeometry();
  gritGeometry.setAttribute("position", new THREE.BufferAttribute(gritPositions, 3));
  const gritData = Array.from({ length: gritCount }, () => ({ life: 0, vx: 0, vy: 0, vz: 0 }));

  const grit = new THREE.Points(
    gritGeometry,
    new THREE.PointsMaterial({
      color: 0x8a6a42,
      map: softDiscTexture,
      size: 0.11,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    }),
  );
  grit.frustumCulled = false;
  arenaRoot.add(grit);

  const flash = new THREE.Mesh(
    new THREE.PlaneGeometry(2.8, 2.8),
    new THREE.MeshBasicMaterial({
      color: 0xffd79f,
      map: softDiscTexture,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    }),
  );
  flash.position.y = 1.6;
  arenaRoot.add(flash);

  return {
    sparks,
    sparkData,
    blood,
    bloodData,
    grit,
    gritData,
    flash,
  };
}

function spawnBurstParticles(
  data,
  positions,
  position,
  {
    count,
    speedBase,
    speedSpread,
    direction,
    lifeBase,
    lifeSpread,
    upBias,
    lateralSpread,
    yaw = 0,
    directionalBias = 0.35,
    backscatter = 0,
    originSpreadX = 0.24,
    originSpreadY = 0.3,
    originSpreadZ = 0.2,
  },
) {
  let spawned = 0;
  for (let index = 0; index < data.length && spawned < count; index += 1) {
    const particle = data[index];
    if (particle.life > 0) {
      continue;
    }
    const speed = speedBase + Math.random() * speedSpread;
    const lateral = (Math.random() - 0.5) * lateralSpread;
    particle.vx =
      direction * speed * (directionalBias + Math.random() * 0.65) + (Math.random() - 0.5) * lateralSpread;
    if (backscatter && Math.random() < backscatter) particle.vx *= -0.74;
    particle.vy = upBias * (0.5 + Math.random() * 0.9) + speed * 0.22;
    particle.vz = lateral * Math.cos(yaw) - particle.vx * Math.sin(yaw);
    particle.vx = particle.vx * Math.cos(yaw) + lateral * Math.sin(yaw);
    particle.life = lifeBase + Math.random() * lifeSpread;
    positions.setXYZ(
      index,
      position.x + (Math.random() - 0.5) * originSpreadX,
      position.y + (Math.random() - 0.5) * originSpreadY,
      position.z + (Math.random() - 0.5) * originSpreadZ,
    );
    spawned += 1;
  }
  positions.needsUpdate = true;
}

function spawnImpactParticles(position, direction, kind, strength, yaw) {
  if (!effects) {
    return;
  }

  spawnBurstParticles(effects.gritData, effects.grit.geometry.attributes.position, position, {
    count: Math.round(10 + strength * 12),
    speedBase: 1.8,
    speedSpread: 3.2,
    direction,
    lifeBase: 0.5,
    lifeSpread: 0.5,
    upBias: 3.6,
    lateralSpread: 2.6,
  });

  if (kind === "body") {
    spawnBurstParticles(effects.bloodData, effects.blood.geometry.attributes.position, position, {
      count: Math.round(26 + strength * 24),
      speedBase: 2.1,
      speedSpread: 4.8,
      direction,
      lifeBase: 0.58,
      lifeSpread: 0.72,
      upBias: 2.9,
      lateralSpread: 4.1,
      yaw,
      directionalBias: 0.73,
      backscatter: 0.43,
      originSpreadX: 0.18,
      originSpreadY: 0.42,
      originSpreadZ: 0.41,
    });
    spawnBurstParticles(effects.sparkData, effects.sparks.geometry.attributes.position, position, {
      count: 8,
      speedBase: 1.2,
      speedSpread: 2.2,
      direction,
      lifeBase: 0.16,
      lifeSpread: 0.18,
      upBias: 1.8,
      lateralSpread: 1.6,
    });
  } else {
    spawnBurstParticles(effects.sparkData, effects.sparks.geometry.attributes.position, position, {
      count: Math.round(24 + strength * 24),
      speedBase: 2.4,
      speedSpread: 4.6,
      direction,
      lifeBase: 0.2,
      lifeSpread: 0.3,
      upBias: 3.2,
      lateralSpread: 3.4,
    });
  }
}

function updateBurstParticles(points, data, dt, { gravity, drag, killY, bounce = 0, onGroundHit }) {
  const positions = points.geometry.attributes.position;
  let active = 0;
  const dragFactor = Math.exp(-drag * dt);
  for (let index = 0; index < data.length; index += 1) {
    const particle = data[index];
    if (particle.life <= 0) {
      continue;
    }
    particle.life -= dt;
    if (particle.life <= 0) {
      positions.setXYZ(index, 0, -50, 0);
      continue;
    }
    particle.vy -= gravity * dt;
    particle.vx *= dragFactor;
    particle.vz *= dragFactor;
    const x = positions.getX(index) + particle.vx * dt;
    const y = positions.getY(index) + particle.vy * dt;
    const z = positions.getZ(index) + particle.vz * dt;
    if (y <= killY && particle.vy < 0) {
      onGroundHit?.(x, z);
      if (bounce > 0 && -particle.vy > 1.7) {
        // Skitter across the sand: restitution plus tangential friction.
        particle.vy = -particle.vy * bounce * (0.75 + Math.random() * 0.35);
        particle.vx *= 0.62;
        particle.vz *= 0.62;
        active = index + 1;
        positions.setXYZ(index, x, killY + 0.005, z);
        continue;
      }
      particle.life = 0;
      positions.setXYZ(index, 0, -50, 0);
      continue;
    }
    active = index + 1;
    positions.setXYZ(index, x, y, z);
  }
  points.visible = active > 0;
  points.geometry.setDrawRange(0, active);
  if (active) positions.needsUpdate = true;
}

function buildGroundPuffs() {
  const puffs = [];
  const geometry = new THREE.PlaneGeometry(1, 1);

  for (let index = 0; index < 64; index += 1) {
    const material = new THREE.MeshBasicMaterial({
      color: 0xd9b985,
      map: smokeTexture,
      transparent: true,
      opacity: 0,
      depthTest: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.visible = false;
    mesh.renderOrder = -62;
    arenaRoot.add(mesh);
    puffs.push({
      mesh,
      age: 999,
      life: 1,
      rise: 0,
      driftX: 0,
      driftZ: 0,
      spin: 0,
      baseScaleX: 1,
      baseScaleY: 1,
      baseOpacity: 0,
    });
  }

  return puffs;
}

function spawnGroundPuff(puffs, x, z, strength) {
  const puff = puffs.find((candidate) => candidate.age >= candidate.life);
  if (!puff) {
    return;
  }

  puff.age = 0;
  puff.life = 0.42 + strength * 0.22;
  puff.rise = 0.22 + strength * 0.28;
  puff.driftX = (Math.random() - 0.5) * (0.32 + strength * 0.62);
  puff.driftZ = -0.16 + (Math.random() - 0.5) * (0.28 + strength * 0.42);
  puff.spin = (Math.random() - 0.5) * 1.4;
  puff.baseScaleX = 0.44 + strength * 0.92;
  puff.baseScaleY = 0.3 + strength * 0.68;
  puff.baseOpacity = clamp(0.22 + strength * 0.2, 0.16, 0.46);
  puff.mesh.visible = true;
  puff.mesh.position.set(
    x + (Math.random() - 0.5) * 0.16,
    GAME.sandSurfaceY + 0.075,
    z + (Math.random() - 0.5) * 0.1,
  );
  puff.mesh.material.opacity = puff.baseOpacity;
  puff.mesh.scale.set(puff.baseScaleX, puff.baseScaleY, 1);
}

function updateGroundPuffs(puffs, dt) {
  for (const puff of puffs) {
    puff.age += dt;
    if (puff.age >= puff.life || puff.age < 0) {
      puff.age = puff.life;
      puff.mesh.material.opacity = 0;
      puff.mesh.visible = false;
      continue;
    }

    const progress = puff.age / puff.life;
    const fade = Math.pow(1 - progress, 1.35);
    puff.mesh.position.x += puff.driftX * dt;
    puff.mesh.position.z += puff.driftZ * dt;
    puff.mesh.position.y = GAME.sandSurfaceY + 0.05 + progress * puff.rise;
    puff.mesh.quaternion.copy(camera.quaternion);
    puff.mesh.rotation.z += puff.spin * dt;
    puff.mesh.material.opacity = puff.baseOpacity * fade;
    puff.mesh.scale.set(puff.baseScaleX + progress * 1.65, puff.baseScaleY + progress * 1.25, 1);
  }
}

function buildKoBloodPool() {
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({
      map: bloodSpatterTexture,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = GAME.sandSurfaceY + 0.007;
  mesh.name = "Blood pool";
  mesh.renderOrder = -79;
  mesh.visible = false;
  arenaRoot.add(mesh);
  return { mesh, active: false, age: 0 };
}

function spawnKoBloodPool(pool, x, z) {
  if (!pool) {
    return;
  }
  pool.active = true;
  pool.age = 0;
  pool.mesh.position.set(x, GAME.sandSurfaceY + 0.007, z);
  pool.mesh.rotation.set(-Math.PI / 2, 0, Math.random() * Math.PI);
  pool.mesh.visible = true;
}

function updateKoBloodPool(pool, dt) {
  if (!pool?.active) {
    return;
  }
  pool.age += dt;
  // Spreads fast at first, easing to a broad pool over ~1.8s, then holds.
  const grow = clamp(pool.age / 1.8, 0, 1);
  const eased = 1 - Math.pow(1 - grow, 2.3);
  const scale = 1 + eased * 3.8;
  pool.mesh.scale.set(scale, scale * 0.64, 1);
  pool.mesh.material.opacity = 0.93 * clamp(pool.age / 0.45, 0, 1);
  pool.mesh.material.color.setRGB(1.18, 0.64, 0.62);
}

function clearKoBloodPool(pool) {
  if (!pool) {
    return;
  }
  pool.active = false;
  pool.age = 0;
  pool.mesh.visible = false;
  pool.mesh.material.opacity = 0;
}

// Petals and small tokens the crowd hurls into the arena to salute a knockout.
function buildThrownPetals() {
  const count = 72;
  // A cupped petal with a narrow stem and a notch in the free edge.
  const geometry = new THREE.PlaneGeometry(1, 1, 6, 8);
  const v = geometry.attributes.position;
  for (let i = 0; i < v.count; i++) {
    const u = 2 * v.getX(i),
      t = v.getY(i) + 0.5;
    const edge = Math.sqrt(1 - (2 * t - 1) ** 2);
    v.setXYZ(
      i,
      0.086 * u * (0.15 + edge) * (0.5 + 0.76 * t),
      0.19 * (t - 0.5) - 0.02 * t ** 4 * (1 - Math.abs(u)),
      0.025 * u * u * edge + 0.016 * Math.cos(5 * t),
    );
  }
  geometry.computeVertexNormals();
  const mesh = new THREE.InstancedMesh(
    geometry,
    new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.76 }),
    count,
  );
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  const palette = [0x9b142b, 0xe4bd74, 0xc47622, 0xad1f23, 0x8a0c20, 0xb12c25];
  const data = [];
  for (let i = 0; i < count; i += 1) {
    tempColor.setHex(palette[i % palette.length]);
    mesh.setColorAt(i, tempColor);
    data.push({
      pos: new THREE.Vector3(),
      vel: new THREE.Vector3(),
      spin: 0,
      spinRate: 0,
      tilt: 0,
      rested: false,
    });
  }
  mesh.count = 0;
  if (mesh.instanceColor) {
    mesh.instanceColor.needsUpdate = true;
  }
  arenaRoot.add(mesh);
  return { mesh, data };
}

function spawnThrownPetals(petals, howMany = 48) {
  petals.mesh.count = Math.min(petals.data.length, howMany);
  for (let i = 0; i < petals.mesh.count; ++i) {
    const petal = petals.data[i];
    // Launch from a random point along the near stands, arcing in toward the sand.
    const angle = Math.random() * Math.PI * 2;
    const radius = 16 + Math.random() * 3;
    const startX = Math.cos(angle) * radius;
    const startZ = Math.sin(angle) * radius * 0.72;
    const startY = 6.5 + Math.random() * 3.5;
    petal.pos.set(startX, startY, startZ);
    // Aim toward the arena centre so petals rain onto the fighters, with an
    // initial upward toss and a bit of spread.
    const invLen = 1 / Math.max(0.001, Math.hypot(startX, startZ));
    const inSpeed = 3.6 + Math.random() * 2.6;
    petal.vel.set(-startX * invLen * inSpeed, 1.3 + Math.random() * 1.7, -startZ * invLen * inSpeed);
    petal.vel.x += (Math.random() - 0.5) * 1.5;
    petal.vel.z += (Math.random() - 0.5) * 1.5;
    petal.spin = Math.random() * Math.PI * 2;
    petal.spinRate = (Math.random() - 0.5) * 6;
    petal.tilt = Math.random() * Math.PI;
    petal.rested = false;
  }
}

function updateThrownPetals(petals, dt) {
  let anyActive = false;
  for (let i = 0; i < petals.mesh.count; i += 1) {
    const petal = petals.data[i];
    if (petal.rested) continue;
    anyActive = true;
    petal.vel.y -= 5.6 * dt; // gravity
    // Flutter: gentle horizontal sway as they drift down.
    petal.vel.x += Math.sin(petal.spin * 1.7) * 0.9 * dt;
    petal.vel.z += Math.cos(petal.spin * 1.3) * 0.9 * dt;
    petal.vel.multiplyScalar(1 - 0.32 * dt); // light air drag
    petal.pos.addScaledVector(petal.vel, dt);
    petal.spin += petal.spinRate * dt;
    if (petal.pos.y <= GAME.sandSurfaceY + 0.02) {
      petal.pos.y = GAME.sandSurfaceY + 0.02;
      petal.rested = true; // settle flat on the sand and stay until reset
    }
    const flat = petal.rested;
    petalRotation.set(
      flat ? -Math.PI / 2 : petal.tilt + petal.spin * 0.4,
      petal.spin,
      flat ? 0 : petal.spin * 0.6,
    );
    tempQuaternion.setFromEuler(petalRotation);
    tempMatrix.compose(petal.pos, tempQuaternion, petalScale);
    petals.mesh.setMatrixAt(i, tempMatrix);
  }
  if (anyActive) {
    petals.mesh.instanceMatrix.needsUpdate = true;
  }
}

function announceHit(player, text) {
  const notice = document.getElementById(player.id + "Notice");
  notice.textContent = text;
  notice.animate(
    [{ opacity: 1 }, { opacity: 1, offset: 0.55 }, { opacity: 0, transform: "translateY(5px)" }],
    {
      duration: 760,
    },
  );
}

function namedNode(root, name) {
  return root.getObjectByName(name) ?? null;
}

function configureClipAction(action, name) {
  if (!action) {
    return;
  }

  const oneShotClips = new Set(["punch", "slash", "hurt", "ko", "recover"]);
  if (oneShotClips.has(name)) {
    action.setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = true;
  } else {
    action.setLoop(THREE.LoopRepeat, Infinity);
    action.clampWhenFinished = false;
  }
  action.enabled = true;
}

// Nodes the per-frame motion overlay nudges on top of clip playback. Their
// pure clip pose is restored before every mixer update and re-captured after,
// so overlay deltas can never compound while an action is frozen or clamped
// at its final frame (the mixer only rewrites bindings when time advances).
const OVERLAY_NODE_KEYS = ["swordArm", "swordElbow", "spineRig", "neckRig"];

function restoreFighterClipPose(fighter) {
  if (!fighter.clipPose) {
    return;
  }
  for (const [key, euler] of fighter.clipPose) {
    fighter[key].rotation.set(euler[0], euler[1], euler[2]);
  }
}

function captureFighterClipPose(fighter) {
  if (!fighter.clipPose) {
    fighter.clipPose = OVERLAY_NODE_KEYS.filter((key) => fighter[key]?.rotation).map((key) => [
      key,
      [0, 0, 0],
    ]);
  }
  for (const entry of fighter.clipPose) {
    const rotation = fighter[entry[0]].rotation;
    entry[1][0] = rotation.x;
    entry[1][1] = rotation.y;
    entry[1][2] = rotation.z;
  }
}

// Search a looping take only on transitions. Compare torso and arm poses
// and the direction of pelvis travel. One-shot attacks retain exact timing.
const matchRotation = new THREE.Quaternion();
function matchPhase(fighter, clip, speed) {
  const track = clip.tracks.find((t) => t.name === "torso.position");
  const loop = track.times.length - 1;
  let best = Infinity,
    phase = 0;
  for (let i = 0; i < loop; i++) {
    let cost = 0;
    for (const t of clip.tracks) {
      if (!t.name.endsWith(".quaternion") || t.times.length !== track.times.length) continue;
      const bone = fighter[t.name.split(".")[0]];
      if (bone) cost += 1 - Math.abs(bone.quaternion.dot(matchRotation.fromArray(t.values, i * 4)));
    }
    const previous = (i + loop - 1) % loop;
    const duration = (track.times[i + 1] - track.times[i]) * 2;
    const rise = (speed * (track.values[3 * i + 4] - track.values[3 * previous + 1])) / duration;
    const offset = fighter.torso.position.y - track.values[3 * i + 1];
    cost += 3 * offset ** 2 + 0.04 * (rise - (fighter.rise || 0)) ** 2;
    if (cost < best) {
      best = cost;
      phase = track.times[i];
    }
  }
  return phase;
}

function playFighterClip(fighter, clipName, { restart = false, fade = 0.14, timeScale = 1 } = {}) {
  if (!fighter.actions?.[clipName]) {
    return;
  }

  const nextAction = fighter.actions[clipName];
  // setEffectiveWeight cancels a scheduled fade. Only set it on entry.
  if (fighter.activeClip === clipName && !restart) {
    return;
  }
  nextAction.enabled = true;
  nextAction.setEffectiveTimeScale(timeScale);
  nextAction.setEffectiveWeight(1);

  nextAction.reset();
  if (fighter.activeAction && (clipName === "locomotion" || clipName === "idle"))
    nextAction.time = matchPhase(fighter, nextAction.getClip(), timeScale);
  nextAction.play();
  if (fighter.activeAction && fighter.activeAction !== nextAction) {
    nextAction.crossFadeFrom(fighter.activeAction, fade, false);
  }

  fighter.activeAction = nextAction;
  fighter.activeClip = clipName;
}

function createMotionState() {
  return { phase: Math.random() * Math.PI * 2, block: 0, reaction: 0 };
}

function createAssetBackedFighter({ accentColor, side, shieldType }) {
  const poseRoot = fighterTemplate.scene.clone(true);
  const softHorsehair = dressGladiator(poseRoot, { shieldType, side, detailed: !IS_CONSTRAINED_DEVICE });
  if (side < 0) {
    // Mirror the second fighter so both duelists lead with the sword side.
    // The renderer flips face winding automatically for negative scale.
    poseRoot.scale.x = -1;
  }
  const motionRoot = new THREE.Group();
  motionRoot.name = "fighterMotionRoot";
  motionRoot.add(poseRoot);

  const torso = namedNode(poseRoot, "torso") ?? poseRoot;
  const swordArm = namedNode(poseRoot, "swordArm") ?? torso;
  const shieldArm = namedNode(poseRoot, "shieldArm") ?? torso;
  const swordElbow = namedNode(poseRoot, "swordElbow");
  const shieldElbow = namedNode(poseRoot, "shieldElbow");
  const spineRig = namedNode(poseRoot, "spineRig");
  const pelvisRig = namedNode(poseRoot, "pelvisRig");
  const neckRig = namedNode(poseRoot, "neckRig");
  const gladius = namedNode(poseRoot, "gladius");
  const leftLeg = namedNode(poseRoot, "leftLeg") ?? torso;
  const rightLeg = namedNode(poseRoot, "rightLeg") ?? torso;
  const leftKnee = namedNode(poseRoot, "leftKnee") ?? leftLeg;
  const rightKnee = namedNode(poseRoot, "rightKnee") ?? rightLeg;
  const leftFoot = namedNode(poseRoot, "leftFoot") ?? leftKnee;
  const rightFoot = namedNode(poseRoot, "rightFoot") ?? rightKnee;
  const accentLight = new THREE.PointLight(accentColor, 0.4, 6.5, 2);
  accentLight.position.set(0, 2.9, 0.9);
  motionRoot.add(accentLight);

  motionRoot.scale.setScalar(FIGHTER_VISUAL_SCALE);

  const mixer = fighterTemplate.animations?.length ? new THREE.AnimationMixer(poseRoot) : null;
  const actions = {};
  if (mixer) {
    for (const clip of fighterTemplate.animations) {
      const action = mixer.clipAction(clip);
      configureClipAction(action, clip.name);
      action.stop();
      actions[clip.name] = action;
    }
  }

  const motion = createMotionState();
  const fighter = {
    root: motionRoot,
    motionRoot,
    poseRoot,
    torso,
    swordArm,
    shieldArm,
    swordElbow,
    shieldElbow,
    spineRig,
    pelvisRig,
    neckRig,
    gladius,
    hand: namedNode(poseRoot, "swordHand"),
    shieldHand: namedNode(poseRoot, "shieldFist"),
    shield: namedNode(poseRoot, shieldType === "rect" ? "shieldRect" : "shieldRound"),
    leftLeg,
    rightLeg,
    leftKnee,
    rightKnee,
    leftFoot,
    rightFoot,
    accentLight,
    softHorsehair,
    soles: ["leftLegSandalSole", "rightLegSandalSole"].map((name) => namedNode(poseRoot, name)),
    mixer,
    actions,
    activeAction: null,
    activeClip: null,
    lastAttackRef: null,
    usingClips: Boolean(mixer && Object.keys(actions).length),
    assetBacked: true,
    motion,
  };

  if (fighter.usingClips) {
    playFighterClip(fighter, "idle", { restart: true, fade: 0 });
  }

  return fighter;
}

function createPlayer({ id, label, fighter, x, z, controller, facing, accentColor }) {
  fighter.root.position.set(x, GAME.sandSurfaceY, z);
  arenaRoot.add(fighter.root);

  return {
    id,
    label,
    fighter,
    controller,
    x,
    z,
    y: 0,
    facing,
    accentColor,
    ai: {
      scriptedActions: readOpeningActions(id),
      scriptedIndex: 0,
    },
  };
}

function resetPlayerState(player, x, facing) {
  resetCombat(player);
  player.gearHits = 0;
  const notice = document.getElementById(player.id + "Notice");
  notice.getAnimations().forEach((animation) => animation.cancel());
  notice.textContent = "";
  player.x = x;
  player.z = -0.8;
  player.y = 0;
  player.velocityX = 0;
  player.impulseX = 0;
  player.health = GAME.maxHealth;
  player._hudHealth = undefined;
  player.hurtTimer = 0;
  player.invuln = 0;
  player.attack = null;
  player.recoverTimer = 0;
  const f = player.fighter;
  f.cadence = 0;
  f.footwork = null;
  if (f.usingClips) {
    // Never crossfade through the previous round's final, fallen pose.
    f.mixer.stopAllAction();
    f.mixer.time = 0;
    f.activeAction = f.activeClip = f.clipPose = f.lastAttackRef = null;
    f.motion = createMotionState();
    f.motion.phase = random() * Math.PI * 2;
    playFighterClip(f, "idle", { restart: true, fade: 0 });
  }
  player.blockTimer = 0;
  player.reactionTimer = 0;
  player.reactionDuration = 0.001;
  player.reactionStrength = 0;
  player.reactionType = "none";
  player.attackCooldown = 0;
  player.ko = false;
  player.facing = facing;
  player.moveInput = 0;
  player.ai.lastAction = "idle";
  player.ai.liveDegraded = false;
  player.ai.lastSource = TEST_MODE ? "scripted" : player.controller?.configured ? "live" : "fallback";
  player.ai.lastIntent = "hold_range";
  player.ai.predictedOpponentAction = "idle";
  player.ai.predictionConfidence = 0.5;
  player.ai.targetRange = GAME.preferredSpacing;
  player.ai.publicNote = "Awaiting the first tactical read.";
  player.ai.readCorrect = 0;
  player.ai.readTotal = 0;
  player.ai.readEpoch = 0;
  player.ai.scoredReadEpoch = -1;
  player.ai.lastReadOutcome = "pending";
  player.ai.lastLatencyMs = 0;
  player.ai.scriptedIndex = 0;
}

function applyHealthUI(player, barEl, textEl, ghostEl) {
  if (player._hudHealth === player.health) return;
  const ratio = clamp(player.health / GAME.maxHealth, 0, 1);
  barEl.style.width = `${ratio * 100}%`;
  barEl.classList.toggle("health-low", ratio <= 0.3 && ratio > 0);
  const prevHp = Number.isFinite(player._hudHealth) ? player._hudHealth : player.health;
  if (player.health < prevHp - 0.01) {
    const track = barEl.parentElement;
    if (track) {
      track.classList.remove("health-hit");
      void track.offsetWidth;
      track.classList.add("health-hit");
    }
  }
  player._hudHealth = player.health;
  textEl.textContent = `${Math.round(player.health)}`;

  ghostEl.style.width = barEl.style.width;
}

let winnerOverlayTimer = 0;

function showWinnerOverlay(winner) {
  if (!winnerOverlayEl) {
    return;
  }
  if (winnerTitleEl) {
    winnerTitleEl.textContent = `${winner.label} Wins`;
  }
  if (winnerSubEl) {
    winnerSubEl.textContent = matchReadScoreLine(winner);
  }
  winnerOverlayEl.dataset.side = winner.id;
  window.clearTimeout(winnerOverlayTimer);
  winnerOverlayTimer = window.setTimeout(() => {
    if (matchState.isOver) {
      winnerOverlayEl.classList.add("visible");
      winnerOverlayEl.setAttribute("aria-hidden", "false");
    }
  }, 850);
}

function hideWinnerOverlay() {
  window.clearTimeout(winnerOverlayTimer);
  winnerOverlayEl.classList.remove("visible");
  winnerOverlayEl.setAttribute("aria-hidden", "true");
}

function matchReadScoreLine(winner) {
  if (TEST_MODE) return `Local duel · ${Math.round(winner.health)} health remaining`;
  const loser = players.find((player) => player.id !== winner.id);
  if (!loser || ((winner.ai.readTotal ?? 0) <= 0 && (loser.ai.readTotal ?? 0) <= 0)) {
    return `${winner.controller?.model ?? winner.label} takes the Colosseum`;
  }

  return `Read accuracy ${readAccuracyLabel(winner)} vs ${readAccuracyLabel(loser)} • ${winner.controller?.model ?? winner.label}`;
}

function startAttack(p, type) {
  const move = moves[type];
  const counter = move.counter && p.counterTime > 0;
  const tempo = move.speed * (counter ? 0.76 : 1) * (1 + p.fatigue * 0.17 + p.wounds.arm * 0.026);
  const hitStart = (move.take >= 0 ? 0.305 : 0.28) * tempo;
  const duration = (move.feint ? 0.405 : 0.56) * tempo;
  const recovery = (move.feint ? 0.035 : 0.285) * tempo;
  p.attack = {
    ...move,
    type,
    flavor: move.take >= 0 ? "slash" : "thrust",
    tempo,
    hitStart,
    hitEnd: hitStart + (move.feint ? 0 : 0.107 * tempo),
    duration,
    recovery,
    elapsed: 0,
    hasHit: false,
    power: move.power * (counter ? 1.28 : 1),
    range: ATTACKS.punch.range + (move.advance || 0),
    aim: move.zone === "head" ? 0.45 : move.zone === "leg" ? -0.67 : 0,
  };
  p.recoverTimer = p.blockTimer = p.moveInput = p.counterTime = 0;
  p.attackCooldown = duration + recovery;
  if (move.advance) impulse(p, move.advance * 9.6);
}

function startBlock(p, guard = moves.block) {
  p.guard = guard;
  p.guardAge = 0;
  p.blockTimer = guard.parry ? 0.34 : GAME.blockVisualTime;
}

function normalizeAiAction(action) {
  if (action === "punch" || action === "strike") return "attack";
  return Object.hasOwn(moves, action) ? action : "idle";
}

const cadence = Math.round((AI_INTERVAL_MS * HZ) / 1000);
const deadline = appConfig.decisionTimeoutMs ?? 5000;
const usesNetwork = !TEST_MODE && fighterConfigs.some((controller) => controller.configured);
let random, nextLocal, accumulator;
function localPlan(i, tick) {
  const p = players[i];
  if (p.ai.scriptedIndex < p.ai.scriptedActions.length) {
    return {
      source: "scripted",
      action: p.ai.scriptedActions[p.ai.scriptedIndex++],
      when: "none",
      then: "idle",
      publicNote: "Opening book",
    };
  }
  return spar(p, players[1 - i], tick, random);
}
function commitPlans(results, tick, batch) {
  players.forEach((p, i) => {
    const result =
      results[i]?.source === "live" && Object.hasOwn(moves, results[i].action)
        ? results[i]
        : localPlan(i, tick);
    const degraded = p.controller.configured && result.source !== "live";
    if (p.ai.liveDegraded !== degraded) {
      p.ai.liveDegraded = degraded;
      syncControllerLabels();
    }
    p.ai.batch = batch;
    installPlan(p, result, tick, usesNetwork ? Math.ceil((deadline / 1000) * HZ) + cadence : cadence);
  });
}
const decisions = pairedDecisions({
  interval: cadence,
  timeout: deadline,
  commit: commitPlans,
  async request(i, state, signal, requestId) {
    const p = players[i];
    if (!p.controller.configured) return null;
    const response = await fetch("/api/ai-action", {
      method: "POST",
      signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ provider: p.controller.provider, fighterId: p.id, requestId, state }),
    });
    if (!response.ok) throw Error("Decision unavailable");
    return response.json();
  },
});

document.addEventListener("visibilitychange", () => {
  if (document.hidden) decisions.cancel();
});

function updateControllers(tick) {
  const [a, b] = players;
  if (usesNetwork && document.hidden) return;
  if (usesNetwork) decisions.update(tick, () => [stateFor(a, b, tick, GAME), stateFor(b, a, tick, GAME)]);
  else if (tick >= nextLocal) {
    commitPlans([], tick, tick);
    nextLocal = tick + cadence;
  }
  const orders = [nextOrder(a, b, tick), nextOrder(b, a, tick)];
  for (let i = 0; i < 2; i++) {
    const order = orders[i];
    if (!order) continue;
    const p = players[i];
    execute(p, players[1 - i], order, tick, startAttack, startBlock);
    if (players[1 - i].plan?.source !== "scripted") scoreOpponentRead(p, order.action);
    pushDecisionFeed(p, order.action, p.plan);
  }
}

function scoreOpponentRead(actor, observedAction) {
  const reader = actor.id === "p1" ? players[1] : players[0];
  if (!reader?.ai || (reader.ai.readEpoch ?? 0) <= 0 || reader.ai.scoredReadEpoch === reader.ai.readEpoch) {
    return;
  }

  const expected = canonicalReadAction(reader.ai.predictedOpponentAction);
  const observed = canonicalReadAction(observedAction);
  const correct = expected === observed;
  reader.ai.readTotal = (reader.ai.readTotal ?? 0) + 1;
  reader.ai.readCorrect = (reader.ai.readCorrect ?? 0) + (correct ? 1 : 0);
  reader.ai.scoredReadEpoch = reader.ai.readEpoch;
  reader.ai.lastReadOutcome = correct ? "correct" : "miss";
  pushReadOutcomeFeed(reader, observed, correct);
}

async function reportCompletedMatch(winner, loser) {
  if (!HISTORY_ENABLED || matchState.historySaved) {
    return;
  }

  matchState.historySaved = true;
  matchState.historySaveState = "saving";

  const round = matchState.startedPerformanceMs;
  const endedAtEpochMs = Date.now();
  const durationSeconds = Math.max(0, (performance.now() - matchState.startedPerformanceMs) / 1000);

  try {
    const response = await fetch("/api/fight-report", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        winnerId: winner.id,
        loserId: loser.id,
        startedAtEpochMs: matchState.startedAtEpochMs,
        endedAtEpochMs,
        durationSeconds,
        readStats: Object.fromEntries(
          players.map((player) => [
            player.id,
            {
              correct: player.ai.readCorrect ?? 0,
              total: player.ai.readTotal ?? 0,
              accuracy:
                (player.ai.readTotal ?? 0) > 0
                  ? roundNumber((player.ai.readCorrect ?? 0) / (player.ai.readTotal ?? 1), 3)
                  : null,
            },
          ]),
        ),
      }),
    });

    const result = await response.json();
    if (!response.ok) {
      throw new Error(result.error || "Unable to save fight history");
    }

    if (matchState.startedPerformanceMs === round) matchState.historySaveState = "saved";
  } catch (error) {
    if (matchState.startedPerformanceMs !== round) return;
    matchState.historySaved = false;
    matchState.historySaveState = "error";
    console.warn("Fight history save failed", error);
  }
}

function triggerImpact(position, strength, kind = "block", direction = 1, struckPlayer = null) {
  matchState.impact.position.copy(position);
  matchState.impact.strength = strength;
  matchState.impact.kind = kind;
  matchState.impact.direction = direction || 1;
  matchState.impact.timeLeft = IMPACT_EFFECT_TIME;
  matchState.crowdReaction.serial++;
  matchState.crowdReaction.struck = struckPlayer?.id;
  matchState.crowdReaction.strength = strength * (kind === "body" ? 1 : 0.68);
  matchState.crowdReaction.kind = kind;
  matchState.director.hitStopTime = Math.max(
    matchState.director.hitStopTime,
    kind === "body" ? 0.065 : 0.042,
  );
  matchState.director.shakeDuration = kind === "body" ? 0.32 : 0.18;
  matchState.director.shakeTime = matchState.director.shakeDuration;
  matchState.director.shakeStrength = Math.max(
    matchState.director.shakeStrength,
    strength * (kind === "body" ? 0.18 : 0.055),
  );
  matchState.director.shakeDirection = direction || 1;
  if (kind === "body") {
    arenaAudio.thud(clamp(0.28 + strength * 0.7, 0.45, 1.32), struckPlayer);
  } else if (kind === "block") {
    arenaAudio.clash(clamp(0.27 + strength * 0.72, 0.42, 1.26), struckPlayer);
  } else if (kind === "parry") {
    arenaAudio.deflect(strength, position);
  } else {
    arenaAudio.hit(clamp(0.5 + strength * 0.5, 0.4, 1), struckPlayer);
  }
  spawnImpactParticles(position, direction || 1, kind, strength, players[0].yaw);
  if (struckPlayer) {
    spawnGroundPuff(
      groundPuffs,
      struckPlayer.x - direction * 0.08,
      struckPlayer.z - 0.24,
      kind === "body" ? 0.66 : 0.44,
    );
    decals.sand(
      struckPlayer.x - direction * 0.18,
      struckPlayer.z - 0.25,
      struckPlayer.facing,
      "impact",
      kind === "body" ? 0.76 : 0.48,
    );
  }
}

function setReaction(player, { type, strength, duration }) {
  player.reactionType = type;
  player.reactionStrength = strength;
  player.reactionDuration = Math.max(duration, 0.001);
  player.reactionTimer = Math.max(player.reactionTimer, duration);
}

function impulse(p, forward, side = 0) {
  p.impulseX += p.facing * (forward * Math.cos(p.yaw) + side * Math.sin(p.yaw));
  p.impulseZ += p.facing * (-forward * Math.sin(p.yaw) + side * Math.cos(p.yaw));
}

function outcome(p, result) {
  if (p.executed) p.executed.result = result;
  p.lastOutcome = result;
  p.lastOutcomeTick = matchState.tick;
}

function applyWhiffedAttack(p, q) {
  outcome(p, "miss");
  q.counterTime = 0.49;
  p.balance = Math.max(0, p.balance - 11);
  p.recoverTimer = 0.16;
  setReaction(p, { type: "whiff", strength: 0.34, duration: 0.22 });
  spawnGroundPuff(groundPuffs, p.x, p.z, 0.42);
  announceHit(p, "MISS");
  duelStateEl.textContent = "Miss";
}

function applyBlockedHit(p, q, attack, hit) {
  const parry = q.guard.parry && q.blockTimer > 0 && q.guardAge < 0.26;
  const leverage = parry ? 0.38 : attack.heavy ? 1.86 : 1;
  const strength = hit.force;
  const braced = q.blockTimer > 0 ? 1 : 0.58;
  q.balance = Math.max(0, q.balance - (19 * strength * leverage) / braced);
  q.stamina = Math.max(0, q.stamina - 8 * strength * leverage);
  q.gearHits++;
  recordShieldStrike(q, hit.position);
  const broken = q.balance < 8 || q.stamina <= 0;
  q.blockTimer = broken ? 0 : Math.max(0.12, q.blockTimer);
  if (broken) {
    q.hurtTimer = 0.61;
    q.attack = null;
    q.step = null;
  } else q.counterTime = parry ? 0.69 : 0.44;
  const push = strength * leverage * (broken ? 2.4 : 1.26);
  q.impulseX -= hit.normal.x * push;
  q.impulseZ -= hit.normal.z * push;
  impulse(p, -strength * (parry ? 2.2 : 0.94), hit.reflection.z * 0.49);
  p.grip = Math.max(0, p.grip - strength * (parry ? 22 : 8));
  p.attackCooldown += parry ? 0.23 : 0;
  attack.bindAt = attack.elapsed;
  attack.reflection = hit.reflection;
  attack.rebound = hit.reflection.y < 0 ? -1 : 1;
  outcome(p, broken ? "broke guard" : parry ? "deflected" : "blocked");
  if (q.blockTimer > 0) outcome(q, parry ? "parry" : "stopped blade");
  setReaction(q, { type: "block", strength, duration: 0.34 });
  setReaction(p, { type: "blocked", strength: parry ? 1.13 : 0.78, duration: 0.32 });
  triggerImpact(hit.position, strength, parry ? "parry" : "block", p.facing, q);
  decals.sand(q.x, q.z, q.facing, "scuff", 0.68);
  const label = broken ? "Guard broken" : parry ? "Deflected" : "Blocked";
  announceHit(q, label.toUpperCase());
  matchState.crowdSurge = Math.max(matchState.crowdSurge, 0.78 * strength);
  duelStateEl.textContent = label;
}

function applyParry(contact) {
  const strength = 0.52 + 0.2 * (players[0].attack.power + players[1].attack.power);
  for (const p of players) {
    const attack = p.attack;
    attack.contact = contact.clone();
    attack.hasHit = true;
    attack.bindAt = attack.elapsed;
    attack.rebound = p.facing;
    p.gearHits += 0.5;
    p.grip = Math.max(0, p.grip - 7 * strength);
    p.balance = Math.max(0, p.balance - 6 * strength);
    p.attackCooldown = Math.min(p.attackCooldown, 0.43);
    impulse(p, -1.54 * strength);
    outcome(p, "clash");
    setReaction(p, { type: "parry", strength, duration: 0.32 });
  }
  triggerImpact(contact, strength, "parry", 1);
  matchState.crowdSurge = Math.max(matchState.crowdSurge, 1.1);
  duelStateEl.textContent = "Blades crossed";
}

function applyHit(attacker, defender, attack, hit) {
  const { zone, force, position } = hit;
  attack.hasHit = true;
  attack.contact = position;
  seatBlade(attacker.fighter, hit);
  attack.strikeZone = zone;
  if (zone === "shield") return applyBlockedHit(attacker, defender, attack, hit);
  attack.retractAt = attack.elapsed + 0.035;
  defender.lastZone = zone;
  const wounded = defender.wounds;
  wounded[zone] = Math.min(5, wounded[zone] + 1);
  attack.damage = Math.round(force * (zone === "head" ? 10 : zone === "body" ? 9 : 7));
  defender.health = Math.max(0, defender.health - attack.damage);
  defender.stamina = Math.max(0, defender.stamina - force * (zone === "body" ? 15 : 6));
  defender.balance = Math.max(0, defender.balance - force * (zone === "leg" ? 34 : 17));
  defender.grip = Math.max(0, defender.grip - force * (zone === "arm" ? 32 : 4));
  defender.hurtTimer = 0.28 + force * 0.1 + 0.016 * wounded.head;
  defender.invuln = 0.33;
  if (defender.attack) outcome(defender, "interrupted");
  defender.attack = defender.step = null;
  defender.blockTimer = defender.counterTime = 0;
  impulse(defender, -3.26 * force);
  outcome(attacker, "hit " + zone);
  matchState.crowdSurge = 1.5;
  recordWound(defender, hit);
  setReaction(defender, { type: attack.flavor, strength: force, duration: 0.42 });
  setReaction(attacker, { type: "followThrough", strength: 0.28, duration: 0.22 });
  triggerImpact(position, force, "body", attacker.facing, defender);
  spawnGroundPuff(groundPuffs, attacker.x, attacker.z, 0.56);
  decals.splash(position.x, position.z, attacker.facing, attacker.yaw);
  decals.sand(defender.x, defender.z, defender.facing, "impact", 0.96);
  announceHit(defender, `-${attack.damage}`);
  duelStateEl.textContent = formatActionLabel(attack.type);
  if (defender.health <= 0) {
    decisions.cancel();
    defender.ko = true;
    matchState.isOver = true;
    matchState.winner = attacker.label;
    matchState.winnerId = attacker.id;
    matchState.director.koTime = 1.9;
    matchState.crowdKoSurge = 1;
    matchState.autoRestartAt = performance.now() + 5200;
    spawnThrownPetals(thrownPetals, attacker.health >= 55 ? 60 : 42);
    arenaAudio.roar();
    duelStateEl.textContent = "Knockout";
    announceHit(defender, "K.O.!");
    showWinnerOverlay(attacker);
    void reportCompletedMatch(attacker, defender);
  }
}

function buildImpactEffectsUpdater(effects) {
  return function updateImpact(dt) {
    updateBurstParticles(effects.sparks, effects.sparkData, dt, {
      gravity: 18,
      drag: 2.6,
      killY: 0.05,
      bounce: 0.45,
      onGroundHit: null,
    });
    updateBurstParticles(effects.blood, effects.bloodData, dt, {
      gravity: 22,
      drag: 1.55,
      killY: GAME.sandSurfaceY + 0.012,
      onGroundHit: decals.drop,
    });
    updateBurstParticles(effects.grit, effects.gritData, dt, {
      gravity: 30,
      drag: 1.2,
      killY: 0.07,
      bounce: 0.34,
      onGroundHit: (x, z) => {
        if (Math.random() < 0.1 && typeof groundPuffs !== "undefined") {
          spawnGroundPuff(groundPuffs, x, z, 0.28);
        }
      },
    });

    const impact = matchState.impact;
    impact.timeLeft = Math.max(0, impact.timeLeft - dt);
    const pulse = (impact.timeLeft / IMPACT_EFFECT_TIME) ** 4;
    effects.flash.visible = pulse > 0.01 && impact.kind !== "body";
    if (effects.flash.visible) {
      effects.flash.position.copy(impact.position);
      effects.flash.quaternion.copy(camera.quaternion);
      effects.flash.material.opacity = pulse * impact.strength * 0.62;
      effects.flash.scale.setScalar(0.48 + pulse * 0.22);
    }
  };
}

function updateAssetDrivenFighter(player, dt) {
  const f = player.fighter;
  let clipName = "idle";
  let timeScale = 1;
  let fade = 0.14;
  if (player.ko) {
    clipName = "ko";
    timeScale = 0.92;
    fade = 0.08;
  } else if (player.attack) {
    clipName = player.attack.flavor === "slash" ? "slash" : "punch";
    timeScale = 1 / player.attack.tempo;
    fade = 0.06;
  } else if (matchState.isOver) {
    clipName = "victory";
    fade = 0.3;
  } else if (player.hurtTimer > 0) {
    clipName = "hurt";
    fade = 0.06;
  } else if (player.blockTimer > 0) {
    clipName = "block";
    timeScale = 1.25;
    fade = 0.07;
  } else if (player.recoverTimer > 0.035) {
    clipName = "recover";
    fade = 0.1;
  } else if (Math.hypot(player.velocityX, player.velocityZ) > 0.24) {
    clipName = "locomotion";
    const along =
      (player.velocityX * Math.cos(player.yaw) - player.velocityZ * Math.sin(player.yaw)) * player.facing;
    const cadence =
      ((along < -0.18 ? -1 : 1) * Math.hypot(player.velocityX, player.velocityZ) * 1.8) / GAME.moveSpeed;
    f.cadence = damp(f.cadence ?? 0, cadence, 1 - Math.exp(-dt * 18));
    timeScale = f.cadence;
  }

  restoreFighterClipPose(f);
  const restart = Boolean(player.attack && f.lastAttackRef !== player.attack);
  playFighterClip(f, clipName, { restart, timeScale, fade });
  if (clipName === "block" && f.activeAction.time >= 0.2) {
    f.activeAction.time = 0.2;
    timeScale = 0;
  }
  f.activeAction.setEffectiveTimeScale(timeScale);
  const previousY = f.torso.position.y;
  f.mixer.update(dt);
  f.rise = dt ? clamp((f.torso.position.y - previousY) / dt, -0.65, 0.65) : 0;
  captureFighterClipPose(f);
  f.lastAttackRef = player.attack;
}

function onStep(player, x, z, strength, turn) {
  arenaAudio.step(strength, player);
  decals.sand(x, z, player.facing, "footprint", 0.66 + strength * 0.34, 0, turn);
  spawnGroundPuff(groundPuffs, x, z, strength * 0.54);
}

function onFall(player, x, z) {
  arenaAudio.fall(player);
  spawnGroundPuff(groundPuffs, x, z, 1.08);
  decals.sand(x, z, player.facing, "impact", 1.25);
  spawnKoBloodPool(koBloodPool, x, z);
}

const [lighting, fighterTemplate] = await Promise.all([
  buildColosseum(scene, renderer, sceneQuality, GAME.sandSurfaceY),
  new GLTFLoader().loadAsync(manifest.fighters.base),
  loadFighterTextures(IS_CONSTRAINED_DEVICE),
]).catch(assetError);

const updateFootShadows = buildContactShadows();
const effects = buildImpactEffects();
const groundPuffs = buildGroundPuffs();
const decals = createDecals(
  arenaRoot,
  GAME.sandSurfaceY,
  {
    footprint: footprintTexture,
    impact: impactSandTexture,
    scuff: scuffTexture,
    splash: bloodSpatterTexture,
    drop: bloodDropTexture,
  },
  lighting.bed,
);
const koBloodPool = buildKoBloodPool();
const thrownPetals = buildThrownPetals();
const arenaAudio = createArenaAudio(appConfig.audioClips, camera);
// WebAudio can only start after a user gesture; resume on the first interaction.
for (const evt of ["pointerdown", "keydown", "touchstart"]) {
  window.addEventListener(evt, () => arenaAudio.resume(), { passive: true });
}

// Sound on/off control. The choice persists across reloads. Browsers block audio
// until a gesture, so leaving it "on" only becomes audible after the first click.
const SOUND_MUTED_KEY = "maximus.soundMuted";
const soundToggleEl = document.querySelector("#soundToggle");

function readStoredSoundMuted() {
  try {
    return window.localStorage?.getItem(SOUND_MUTED_KEY) !== "false";
  } catch {
    return false;
  }
}

function applySoundMuted(mutedState, { persist = true } = {}) {
  arenaAudio.setMuted(mutedState);
  if (soundToggleEl) {
    soundToggleEl.classList.toggle("is-muted", mutedState);
    soundToggleEl.setAttribute("aria-pressed", mutedState ? "true" : "false");
    const label = mutedState ? "Enable arena sound" : "Mute arena sound";
    soundToggleEl.setAttribute("aria-label", label);
    soundToggleEl.setAttribute("title", label);
    soundToggleEl.querySelector("span").textContent = mutedState ? "Sound off" : "Sound on";
  }
  if (persist) {
    try {
      window.localStorage?.setItem(SOUND_MUTED_KEY, String(mutedState));
    } catch {
      // Non-essential preference; ignore private-mode/storage failures.
    }
  }
}

applySoundMuted(readStoredSoundMuted(), { persist: false });
soundToggleEl?.addEventListener("click", () => {
  applySoundMuted(!arenaAudio.muted);
});
const openAiController = fighterConfigById.get("p1") ?? {
  id: "p1",
  provider: "openai",
  label: "OpenAI",
  displayName: "OpenAI",
  model: "gpt-5-nano",
  configured: false,
};
const claudeController = fighterConfigById.get("p2") ?? {
  id: "p2",
  provider: "anthropic",
  label: "Claude",
  displayName: "Claude",
  model: "claude-3-5-haiku-20241022",
  configured: false,
};

const players = [
  createPlayer({
    id: "p1",
    label: openAiController.label,
    fighter: createAssetBackedFighter({
      accentColor: 0xa72b23,
      side: 1,
      shieldType: "round",
    }),
    x: -GAME.openingSpacing * 0.5,
    z: -0.8,
    controller: openAiController,
    facing: 1,
    accentColor: 0xa72b23,
  }),
  createPlayer({
    id: "p2",
    label: claudeController.label,
    fighter: createAssetBackedFighter({
      accentColor: 0x3e6a9e,
      side: -1,
      shieldType: "rect",
    }),
    x: GAME.openingSpacing * 0.5,
    z: -0.8,
    controller: claudeController,
    facing: -1,
    accentColor: 0x3e6a9e,
  }),
];

window.MAXIMUS_DEBUG = {
  players,
  matchState,
  GAME,
  ATTACKS,
  camera,
  scene,
  renderer,
  rays: lighting.rays.info,
  sand: lighting.bed.info,
  audience: lighting.audience,
  effects,
  koBloodPool,
};

const updateImpactEffects = buildImpactEffectsUpdater(effects);
const replay = createReplay(players, matchState, lens, arenaAudio, effects, decals, [
  koBloodPool.mesh,
  thrownPetals.mesh,
  effects.flash,
  ...groundPuffs.map((p) => p.mesh),
]);

const duelMode = document.querySelector("#duelMode");
function syncControllerLabels() {
  p1AgentNameEl.textContent = compactHudModelLabel(players[0]);
  p2AgentNameEl.textContent = compactHudModelLabel(players[1]);
  const active = players.filter((p) => !TEST_MODE && p.controller.configured && !p.ai.liveDegraded).length;
  duelMode.textContent = active === 2 ? "Live duel" : active === 1 ? "Mixed duel" : "Local duel";
  for (const p of players) {
    const live = !TEST_MODE && p.controller.configured && !p.ai.liveDegraded;
    document.querySelector("#" + p.id + "AgentName").title = live
      ? "Live model"
      : "Local simulation · No API";
  }
}

function resetMatch({
  startFight = matchState.assetsReady,
  seed = Math.floor(Math.random() * 4294967296),
} = {}) {
  decisions.cancel();
  matchState.seed = seed;
  matchState.tick = accumulator = nextLocal = 0;
  random = randomStream(seed);
  replay.reset();
  matchState.isOver = false;
  matchState.winner = null;
  matchState.winnerId = null;
  matchState.impact.timeLeft = 0;
  matchState.director.koTime = 0;
  matchState.director.hitStopTime = 0;
  matchState.director.shakeTime = 0;
  matchState.director.shakeDuration = 0.001;
  matchState.director.shakeStrength = 0;
  matchState.director.shakeDirection = 1;
  matchState.fightStarted = Boolean(startFight);
  matchState.startedAtEpochMs = Date.now();
  matchState.startedPerformanceMs = performance.now();

  matchState.historySaved = false;
  matchState.historySaveState = HISTORY_ENABLED ? "armed" : "disabled";
  matchState.autoRestartAt = 0;
  matchState.decisionFeed = [];
  matchState.windProfile = createMatchWindProfile();
  decisionFeedListEl?.replaceChildren();
  duelStateEl.textContent = matchState.fightStarted ? "Opening clash" : "Preparing arena";
  decals.reset();
  clearKoBloodPool(koBloodPool);
  thrownPetals.mesh.count = 0;
  for (const data of [effects.sparkData, effects.bloodData, effects.gritData]) {
    for (const particle of data) particle.life = 0;
  }
  for (const points of [effects.sparks, effects.blood, effects.grit]) {
    points.geometry.attributes.position.array.fill(-50);
  }
  for (const puff of groundPuffs) {
    puff.life = 0;
    puff.mesh.visible = false;
  }
  matchState.crowdSurge = 0;
  matchState.crowdKoSurge = 0;
  resetPlayerState(players[0], -GAME.openingSpacing * 0.5, 1);
  resetPlayerState(players[1], GAME.openingSpacing * 0.5, -1);
  for (const p of players) {
    const q = players[p === players[0] ? 1 : 0];
    animatePlayer(p, q, 0, 0);
    presentFighter(p, 0, 0);
  }
  solveWeapons(...players);
  applyHealthUI(players[0], p1HealthBar, p1HealthText, p1HealthGhostEl);
  applyHealthUI(players[1], p2HealthBar, p2HealthText, p2HealthGhostEl);
  hideWinnerOverlay();
  syncControllerLabels();
}

function updateAmbient(dt, elapsed) {
  sampleWind(elapsed);
  lighting.update(
    elapsed,
    matchState,
    WIND.gust,
    (players[0].x + players[1].x) * 0.5,
    (players[0].z + players[1].z) * 0.5,
    players[0].yaw,
  );
  matchState.crowdSurge = Math.max(0, (matchState.crowdSurge ?? 0) - dt * 0.9);
  matchState.crowdKoSurge = Math.max(0, (matchState.crowdKoSurge ?? 0) - dt * 0.3);
  arenaAudio.update(players, matchState, GAME.maxHealth, Boolean(matchState.replay));
}

function updateAttackState(p, q, dt) {
  const attack = p.attack;
  if (!attack) return;
  const before = attack.elapsed;
  attack.elapsed += dt;
  const release = attack.hitStart - 0.11;
  if (before < release && attack.elapsed >= release) {
    arenaAudio.swing(attack.feint ? 0.33 : Math.min(1.3, attack.power), p, attack.flavor);
    if (!attack.feint) impulse(p, clamp((distance(p, q) - GAME.minSpacing) * 0.65, 0, 0.62));
    decals.sand(p.x, p.z, p.facing, "scuff", 0.58);
  }
  if (!attack.hasHit && !attack.whiffNoted && attack.elapsed > attack.hitEnd) {
    attack.whiffNoted = true;
    if (attack.feint) outcome(p, "feint");
    else applyWhiffedAttack(p, q);
  }
  if (attack.elapsed >= attack.duration) {
    p.recoverTimer = attack.recovery;
    p.attack = null;
  }
}

function simulate(dt, driven) {
  const [a, b] = players;
  const tick = ++matchState.tick;
  if (driven && !matchState.isOver) updateControllers(tick);
  const gap = distance(a, b);
  advanceBody(a, gap, dt, GAME, matchState.isOver, tick);
  advanceBody(b, gap, dt, GAME, matchState.isOver, tick);
  constrainPair(a, b, GAME);
  updateAttackState(a, b, dt);
  updateAttackState(b, a, dt);
  animatePlayer(a, b, tick * STEP, dt);
  animatePlayer(b, a, tick * STEP, dt);
  const crossing = solveWeapons(a, b);
  if (matchState.isOver) return;
  if (crossing) return applyParry(crossing);
  const hits = [sampleBlade(a, b, dt), sampleBlade(b, a, dt)];
  // The earlier swept contact wins. Seeded arbitration only for exact ties.
  const first =
    hits[0] && hits[1]
      ? hits[0].time === hits[1].time
        ? Number(random() < 0.5)
        : Number(hits[1].time < hits[0].time)
      : Number(!hits[0]);
  for (const i of [first, 1 - first]) {
    if (hits[i] && players[i].attack && !matchState.isOver)
      applyHit(players[i], players[1 - i], players[i].attack, hits[i]);
  }
}

// Accumulate in tick units. The dramatic pauses consume whole wall ticks
// without advancing the fighters, independent of the display refresh rate.
function advanceDuel(dt, driven = false, presentation = false) {
  accumulator += dt * HZ;
  let steps = 0;
  while (accumulator >= 1 - 1e-8) {
    accumulator -= 1;
    if (presentation && matchState.director.hitStopTime > 0) {
      matchState.director.hitStopTime = Math.max(0, matchState.director.hitStopTime - STEP);
      continue;
    }
    simulate(STEP, driven);
    steps++;
  }
  return steps * STEP;
}

function animatePlayer(player, opponent, elapsed, dt) {
  const fighter = player.fighter;
  if (!fighter.usingClips || (dt <= 0 && fighter.footwork)) return;
  updateAssetDrivenFighter(player, dt);
  poseCombatant(player, opponent, GAME.sandSurfaceY, elapsed, dt, onStep, onFall);
  // As the torso falls away, both heels drag through the same material
  // they stood on. Stamp only after traversing part of a heel width.
  if (player.ko && !fighter.footwork.landed) {
    for (const leg of fighter.footwork.pair) {
      const from = leg.lastHeel ?? leg.x;
      const fromZ = leg.lastZ ?? leg.z;
      if (Math.hypot(leg.target.x - from, leg.target.z - fromZ) > 0.081) {
        lighting.bed.drag(from, leg.target.x, leg.target.z, player.facing, fromZ, player.yaw);
        leg.lastZ = leg.target.z;
        leg.lastHeel = leg.target.x;
      }
    }
  }
}

function presentFighter(player, dt, elapsed) {
  const fighter = player.fighter;
  updateSoftHorsehairPhysics(fighter, WIND, elapsed, dt);
  updateSkirt(fighter, elapsed, WIND, player, dt);
  updateCondition(player, dt, elapsed, matchState.tick * STEP);
}

const statsCells = document.querySelectorAll(".condition td");
function updateHUD() {
  if (!decisionFeedEl.classList.contains("is-collapsed")) {
    let i = 0;
    for (const p of players)
      for (const k of ["stamina", "balance", "grip"]) {
        const value = Math.round(p[k]);
        const cell = statsCells[i++];
        if (cell.textContent !== String(value)) {
          cell.textContent = String(value);
          cell.classList.toggle("critical", value < 25);
        }
      }
  }
  applyHealthUI(players[0], p1HealthBar, p1HealthText, p1HealthGhostEl);
  applyHealthUI(players[1], p2HealthBar, p2HealthText, p2HealthGhostEl);
}

function animate(timestamp) {
  clock.update(timestamp);
  const dt = Math.min(Math.max(clock.getDelta(), 0), 0.2);
  const elapsed = clock.getElapsed();
  const nowMs = performance.now();
  const hitStopped = matchState.director.hitStopTime > 0;
  const koWeight = matchState.director.koTime > 0 ? clamp(matchState.director.koTime / 1.9, 0, 1) : 0;
  const slowMoScale = matchState.isOver && koWeight > 0 ? mix(1, 0.3, easeOutQuad(koWeight)) : 1;
  const simDt = dt * slowMoScale;
  const fxDt = hitStopped ? dt * 0.18 : dt * slowMoScale;

  if (matchState.isOver && matchState.autoRestartAt > 0 && nowMs >= matchState.autoRestartAt) {
    resetMatch();
  }

  const playing = replay.play(nowMs);
  updateAmbient(dt, elapsed);
  if (!playing) {
    const advanced = advanceDuel(simDt, true, true);
    if (advanced > 0) for (const p of players) presentFighter(p, advanced, elapsed);
    updateGroundPuffs(groundPuffs, fxDt);
    decals.advance(dt);
    updateKoBloodPool(koBloodPool, fxDt);
    updateThrownPetals(thrownPetals, dt);
    updateImpactEffects(fxDt);
    replay.record(nowMs);
    updateHUD();
  }
  updateFootShadows();
  lens.render(dt, elapsed, players, matchState);
  lighting.rays.update(players, elapsed);
  requestAnimationFrame(animate);
}

hypeButton.addEventListener("click", () => {
  matchState.spectacleLevel = matchState.spectacleLevel > 1.3 ? 1 : 1.65;
  hypeButton.setAttribute("aria-pressed", String(matchState.spectacleLevel > 1.3));
  hypeButton.title = matchState.spectacleLevel > 1.3 ? "Calm crowd" : "Boost crowd";
});

restartButton.addEventListener("click", () => {
  resetMatch({ startFight: matchState.assetsReady });
});

function hideLoadingOverlay() {
  if (!loadingOverlayEl?.classList.contains("is-hidden")) {
    performance.mark?.("maximus-content-visible");
  }
  loadingOverlayEl?.classList.add("is-hidden");
  loadingOverlayEl?.setAttribute("aria-hidden", "true");
}

function assetError(error) {
  if (!loadingOverlayEl) throw error;

  const title = loadingOverlayEl.querySelector(".loading-title");
  const subtitle = loadingOverlayEl.querySelector(".loading-subtitle");
  if (title) {
    title.textContent = "Arena unavailable";
  }
  if (subtitle) {
    subtitle.textContent = "Reload to retry the arena assets";
  }
  loadingOverlayEl.classList.remove("is-hidden");
  loadingOverlayEl.classList.add("is-error");
  loadingOverlayEl.setAttribute("aria-hidden", "false");
  throw error;
}

matchState.assetsReady = true;
matchState.assetStatus = "ready";
resetMatch();
if (TEST_MODE && new URLSearchParams(location.search).has("motion-test")) {
  // The offline regression test advances this same simulation at fixed
  // intervals, without the decision loop, HTTP requests or rendering.
  window.MAXIMUS_DEBUG.motion = {
    advanceDuel: (dt) => advanceDuel(dt, false, true),
    run: (dt) => advanceDuel(dt, true, true),
    resetMatch,
    startAttack,
    startBlock,
    moves,
    installPlan,
  };
} else {
  animate();
}
hideLoadingOverlay();

const toggleHud = () => document.body.classList.toggle("clean");
document.querySelector("#hideHud").addEventListener("click", toggleHud);
window.addEventListener("keydown", (event) => {
  if (event.code === "KeyH" && !event.metaKey && !event.ctrlKey && !event.repeat) toggleHud();
});
let tapStart;
canvas.addEventListener("pointerdown", (event) => {
  tapStart = [event.clientX, event.clientY];
});
canvas.addEventListener("pointerup", (event) => {
  if (tapStart && Math.hypot(event.clientX - tapStart[0], event.clientY - tapStart[1]) < 4) {
    document.body.classList.remove("clean");
  }
});
