import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

const canvas = document.querySelector("#scene");
const p1AgentNameEl = document.querySelector("#p1AgentName");
const p2AgentNameEl = document.querySelector("#p2AgentName");
const p1ModelTextEl = document.querySelector("#p1ModelText");
const p2ModelTextEl = document.querySelector("#p2ModelText");
const p1HealthBar = document.querySelector("#p1HealthBar");
const p2HealthBar = document.querySelector("#p2HealthBar");
const p1HealthText = document.querySelector("#p1HealthText");
const p2HealthText = document.querySelector("#p2HealthText");
const p1DecisionTextEl = document.querySelector("#p1DecisionText");
const p2DecisionTextEl = document.querySelector("#p2DecisionText");
const p1PlanTextEl = document.querySelector("#p1PlanText");
const p2PlanTextEl = document.querySelector("#p2PlanText");
const p1ReadTextEl = document.querySelector("#p1ReadText");
const p2ReadTextEl = document.querySelector("#p2ReadText");
const p1StatusTextEl = document.querySelector("#p1StatusText");
const p2StatusTextEl = document.querySelector("#p2StatusText");
const decisionFeedEl = document.querySelector("#decisionFeed") ?? document.querySelector(".decision-feed");
const decisionFeedListEl = document.querySelector("#decisionFeedList");
let decisionFeedToggleEl = document.querySelector("#decisionFeedToggle");
const crowdPulseEl = document.querySelector("#crowdPulse");
const comboMeterEl = document.querySelector("#comboMeter");
const duelStateEl = document.querySelector("#duelState");
const fxModeEl = document.querySelector("#fxMode");
const roundBannerEl = document.querySelector("#roundBanner");
const roundSubtextEl = document.querySelector("#roundSubtext");
const hypeButton = document.querySelector("#hypeButton");
const restartButton = document.querySelector("#restartButton");
const testModeBadgeEl = document.querySelector("#testModeBadge");
const openingSummaryEl = document.querySelector("#openingSummary");
const openingProgressEl = document.querySelector("#openingProgress");
const p1OpeningListEl = document.querySelector("#p1OpeningList");
const p2OpeningListEl = document.querySelector("#p2OpeningList");
const p1OpeningStatusEl = document.querySelector("#p1OpeningStatus");
const p2OpeningStatusEl = document.querySelector("#p2OpeningStatus");
const winnerOverlayEl = document.querySelector("#winnerOverlay");
const winnerTitleEl = document.querySelector("#winnerTitle");
const winnerSubEl = document.querySelector("#winnerSub");
const fightFlashEl = document.querySelector("#fightFlash");
const p1HealthGhostEl = document.querySelector("#p1HealthGhost");
const p2HealthGhostEl = document.querySelector("#p2HealthGhost");
const p1PanelEl = document.querySelector(".player-panel-left");
const p2PanelEl = document.querySelector(".player-panel-right");
const loadingOverlayEl = document.querySelector("#loadingOverlay");

if (
  !canvas ||
  !p1AgentNameEl ||
  !p2AgentNameEl ||
  !p1ModelTextEl ||
  !p2ModelTextEl ||
  !p1HealthBar ||
  !p2HealthBar ||
  !p1HealthText ||
  !p2HealthText ||
  !p1DecisionTextEl ||
  !p2DecisionTextEl ||
  !p1StatusTextEl ||
  !p2StatusTextEl ||
  !crowdPulseEl ||
  !comboMeterEl ||
  !duelStateEl ||
  !fxModeEl ||
  !roundBannerEl ||
  !roundSubtextEl ||
  !hypeButton ||
  !restartButton
) {
  throw new Error("Arena HUD failed to initialize.");
}

const DECISION_FEED_COLLAPSED_KEY = "maximus.decisionFeedCollapsed";

function ensureDecisionFeedToggle() {
  if (!decisionFeedEl || decisionFeedToggleEl) {
    return;
  }

  decisionFeedEl.id = decisionFeedEl.id || "decisionFeed";
  const existingTitle = decisionFeedEl.querySelector(".decision-feed-title");
  const header = document.createElement("div");
  header.className = "decision-feed-header";

  if (existingTitle) {
    existingTitle.replaceWith(header);
    header.append(existingTitle);
  } else {
    const title = document.createElement("div");
    title.className = "decision-feed-title";
    title.textContent = "Live Decisions";
    header.append(title);
    decisionFeedEl.prepend(header);
  }

  decisionFeedToggleEl = document.createElement("button");
  decisionFeedToggleEl.id = "decisionFeedToggle";
  decisionFeedToggleEl.className = "decision-feed-toggle";
  decisionFeedToggleEl.type = "button";
  decisionFeedToggleEl.setAttribute("aria-controls", decisionFeedListEl?.id || "decisionFeedList");
  decisionFeedToggleEl.innerHTML =
    '<span class="decision-feed-toggle-icon" aria-hidden="true"></span><span class="sr-only">Toggle live decisions</span>';
  header.append(decisionFeedToggleEl);
}

function readStoredDecisionFeedCollapsed() {
  const compact = window.matchMedia("(max-width: 760px)").matches;
  try {
    const saved = window.localStorage?.getItem(DECISION_FEED_COLLAPSED_KEY);
    return saved == null ? compact : saved === "true";
  } catch {
    return compact;
  }
}

function setDecisionFeedCollapsed(collapsed) {
  if (!decisionFeedEl || !decisionFeedToggleEl) {
    return;
  }

  decisionFeedEl.classList.toggle("is-collapsed", collapsed);
  decisionFeedToggleEl.setAttribute("aria-expanded", collapsed ? "false" : "true");
  decisionFeedToggleEl.setAttribute("aria-label", collapsed ? "Show live decisions" : "Hide live decisions");
  decisionFeedToggleEl.setAttribute("title", collapsed ? "Show live decisions" : "Hide live decisions");

  try {
    window.localStorage?.setItem(DECISION_FEED_COLLAPSED_KEY, String(collapsed));
  } catch {
    // Non-essential preference; ignore private-mode/storage failures.
  }
}

ensureDecisionFeedToggle();
setDecisionFeedCollapsed(readStoredDecisionFeedCollapsed());
decisionFeedToggleEl?.addEventListener("click", () => {
  setDecisionFeedCollapsed(!decisionFeedEl?.classList.contains("is-collapsed"));
});

const appConfig = window.MAXIMUS_CONFIG ?? {};
document.body.dataset.testMode = appConfig.testMode ? "on" : "off";
const fighterConfigs = Array.isArray(appConfig.fighters) ? appConfig.fighters : [];
const fighterConfigById = new Map(fighterConfigs.map((fighter) => [fighter.id, fighter]));
const AI_ACTIONS =
  Array.isArray(appConfig.allowedActions) && appConfig.allowedActions.length
    ? appConfig.allowedActions
    : ["left", "right", "attack", "block", "idle"];
const AI_INTERVAL_MS =
  Number.isFinite(Number(appConfig.decisionIntervalMs)) && Number(appConfig.decisionIntervalMs) > 0
    ? Number(appConfig.decisionIntervalMs)
    : 900;
const AI_MOVE_HOLD_MS = Math.max(520, Math.round(AI_INTERVAL_MS * 1.05));
const AI_PENDING_MOVE_GRACE_MS = Math.max(620, Math.round(AI_INTERVAL_MS * 1.25));
const TEST_OPENING = appConfig.testOpening && typeof appConfig.testOpening === "object" ? appConfig.testOpening : null;
const TEST_MODE = Boolean(appConfig.testMode && TEST_OPENING?.enabled);
const HISTORY_ENABLED = !TEST_MODE;
const ENABLE_SWORD_TRAIL = false;
const FIGHTER_VISUAL_SCALE = 1.357;
const LIVE_MODE_READY = fighterConfigs.every((fighter) => fighter?.configured);
const LOCAL_FALLBACK_ACTIVE = Boolean(appConfig.localFallbackActive || !LIVE_MODE_READY);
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
const DEFAULT_QUALITY_PRESET = {
  crowdNearRows: 5,
  crowdFarRows: 8,
  crowdPerRowNear: 156,
  crowdPerRowFar: 176,
  dustCount: 460,
  pixelRatioMax: 2,
  bloomStrength: 0.045,
  bloomRadius: 0.22,
  bloomThreshold: 1.05,
  shadowMapSize: 4096,
  gtao: false,
};
let sceneQuality = { ...DEFAULT_QUALITY_PRESET };
let preloadedAssetManifest = null;

function applyDeviceQualityLimits(preset) {
  if (!IS_CONSTRAINED_DEVICE) {
    return preset;
  }

  return {
    ...preset,
    crowdNearRows: Math.min(preset.crowdNearRows, 4),
    crowdFarRows: Math.min(preset.crowdFarRows, 4),
    crowdPerRowNear: Math.min(preset.crowdPerRowNear, 76),
    crowdPerRowFar: Math.min(preset.crowdPerRowFar, 92),
    dustCount: Math.min(preset.dustCount, 180),
    pixelRatioMax: Math.min(preset.pixelRatioMax, 1.25),
    shadowMapSize: Math.min(preset.shadowMapSize, 1024),
    bloomStrength: 0,
    gtao: false,
  };
}

async function preloadQualityPreset() {
  try {
    const response = await fetch(ASSET_MANIFEST_URL);
    if (!response.ok) {
      return;
    }

    preloadedAssetManifest = await response.json();
    const presetName = REQUESTED_QUALITY_PRESET || preloadedAssetManifest.defaultQualityPreset || "balanced";
    const manifestPreset = preloadedAssetManifest.qualityPresets?.[presetName];
    if (manifestPreset && typeof manifestPreset === "object") {
      sceneQuality = applyDeviceQualityLimits({ ...sceneQuality, ...manifestPreset });
    }
  } catch (error) {
    console.warn("Scene quality manifest unavailable; using built-in visual preset.", error);
  } finally {
    sceneQuality = applyDeviceQualityLimits(sceneQuality);
  }
}

await preloadQualityPreset();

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
scene.background = new THREE.Color(0x7fb3dc);
scene.fog = new THREE.Fog(0xb2a597, 23, 62);

const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: !IS_CONSTRAINED_DEVICE,
  alpha: false,
  powerPreference: "high-performance",
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, sceneQuality.pixelRatioMax));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.94;

if (!IS_CONSTRAINED_DEVICE) {
  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.24;
  pmremGenerator.dispose();
} else {
  // PMREM shader compilation is disproportionately expensive on phones and
  // can block the first frame for several seconds. Direct arena lights still
  // give the lightweight arena materials their shape and contrast.
  scene.environment = null;
  scene.environmentIntensity = 0.18;
}

const camera = new THREE.PerspectiveCamera(40, window.innerWidth / window.innerHeight, 0.1, 400);
camera.position.set(0, 6.65, 19.6);

const clock = new THREE.Timer();
clock.connect(document);
const arenaRoot = new THREE.Group();
scene.add(arenaRoot);
const gltfLoader = new GLTFLoader();
const textureLoader = new THREE.TextureLoader();
let composer = null;
let bloomPass = null;
let gradePass = null;
const sceneAssets = {
  manifest: null,
  textures: {},
  fighterTemplate: null,
  imperialBoxTemplate: null,
  arenaGateTemplate: null,
};
const detailedFighterTemplatePromise = preloadedAssetManifest?.fighters?.base
  ? gltfLoader.loadAsync(preloadedAssetManifest.fighters.base).then(
      (asset) => ({ asset, error: null }),
      (error) => ({ asset: null, error }),
    )
  : null;

const tempMatrix = new THREE.Matrix4();
const tempQuaternion = new THREE.Quaternion();
const tempScale = new THREE.Vector3();
const tempJolt = new THREE.Vector3();
const tempColor = new THREE.Color();
const tempCrowdPosition = new THREE.Vector3();
const tempCrowdOffset = new THREE.Vector3();
const tempShadowLocalOffset = new THREE.Vector3();
const tempEuler = new THREE.Euler();
const worldUpAxis = new THREE.Vector3(0, 1, 0);

const cameraDirector = {
  neutralBlend: 0,
};

const GAME = {
  gravity: 34,
  moveSpeed: 7.8,
  moveAcceleration: 54,
  stopFriction: 15,
  airAcceleration: 14,
  airFriction: 3.2,
  impulseFriction: 8.8,
  maxFallSpeed: 18,
  sandSurfaceY: 0.08,
  groundY: 0.185,
  footClearanceY: 0.035,
  minX: -7.2,
  maxX: 7.2,
  minSpacing: 2.9,
  preferredSpacing: 3.34,
  guardSpacing: 3.72,
  resetSpacing: 3.86,
  contactStiffness: 10,
  contactDamping: 0.6,
  contactVisualTime: 0.38,
  blockVisualTime: 0.54,
  duelBeatMs: 700,
  tacticCooldownMs: 430,
  maxHealth: 100,
  cameraRailMaxX: 0,
  cameraLookMaxX: 0.85,
};

const FRONT_GAP_ANGLE = Math.PI * 1.02;
const FRONT_GAP_CENTER = Math.PI * 0.5;
const FRONT_GAP_START = FRONT_GAP_CENTER + FRONT_GAP_ANGLE * 0.5;
const FRONT_CLEAR_ANGLE = Math.PI * 1.18;
const CLEAN_REAR_WALL_CENTER = -Math.PI * 0.5;
// Wrap the rear architecture far enough around both sides that its endpoints
// stay outside ultrawide camera framing instead of appearing as hard cutoffs.
const CLEAN_REAR_WALL_SPAN = Math.PI * 0.96;
const CLEAN_REAR_WALL_START = CLEAN_REAR_WALL_CENTER - CLEAN_REAR_WALL_SPAN * 0.5;
const CLEAN_REAR_CYLINDER_START = Math.PI * 0.5 - (CLEAN_REAR_WALL_START + CLEAN_REAR_WALL_SPAN);
const CROWD_REAR_WALL_DEPTH = -10.5;
const USE_CURVED_REAR_ARENA = true;
const REGULAR_WALL_HEIGHT_SCALE = 1.18;
const BANNER_WALL_HEIGHT_SCALE = 1.15;

const ATTACKS = {
  punch: {
    duration: 0.56,
    windupEnd: 0.24,
    hitStart: 0.2,
    hitEnd: 0.39,
    damage: 9,
    range: 3.76,
    knockback: 3.1,
    launch: 0.2,
    recovery: 0.3,
    label: "Sword strike landed",
  },
};
const IMPACT_EFFECT_TIME = 0.52;

const matchState = {
  isOver: false,
  winner: null,
  winnerId: null,
  spectacleLevel: 1,
  combo: { owner: null, count: 0, expiresAt: 0 },
  impact: { strength: 0, timeLeft: 0, kind: "block", direction: 1, position: new THREE.Vector3() },
  crowdReaction: { timeLeft: 0, duration: 1, strength: 0, angle: 0, kind: "block" },
  director: { koTime: 0, hitStopTime: 0, shakeTime: 0, shakeDuration: 0.001, shakeStrength: 0, shakeDirection: 1 },
  verdictThumb: 1,
  assetsReady: false,
  assetStatus: "loading",
  fightStarted: false,
  startedAtEpochMs: Date.now(),
  startedPerformanceMs: performance.now(),
  lastExchangeAt: 0,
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

function ellipsePoint(radiusX, radiusZ, angle, y = 0) {
  return new THREE.Vector3(Math.cos(angle) * radiusX, y, Math.sin(angle) * radiusZ);
}

function ellipseTangent(radiusX, radiusZ, angle) {
  return new THREE.Vector3(-Math.sin(angle) * radiusX, 0, Math.cos(angle) * radiusZ).normalize();
}

function inwardYaw(point) {
  return Math.atan2(-point.x, -point.z);
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function damp(current, target, smoothing) {
  return current + (target - current) * smoothing;
}

function approach(current, target, maxDelta) {
  if (current < target) {
    return Math.min(current + maxDelta, target);
  }
  return Math.max(current - maxDelta, target);
}

function mix(current, target, amount) {
  return current + (target - current) * amount;
}

function easeOutQuad(value) {
  return 1 - (1 - value) * (1 - value);
}

function easeInQuad(value) {
  return value * value;
}

function smoothstep(edge0, edge1, value) {
  const normalized = clamp((value - edge0) / Math.max(edge1 - edge0, 0.0001), 0, 1);
  return normalized * normalized * (3 - normalized * 2);
}

function phasePulse(value, start, peak, end) {
  if (value <= start || value >= end) {
    return 0;
  }
  if (value <= peak) {
    return smoothstep(start, peak, value);
  }
  return 1 - smoothstep(peak, end, value);
}

function roundNumber(value, digits = 2) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function isInAngularGap(angle, center, width) {
  const delta = Math.atan2(Math.sin(angle - center), Math.cos(angle - center));
  return Math.abs(delta) <= width * 0.5;
}

function isInFrontGap(angle) {
  return isInAngularGap(angle, FRONT_GAP_CENTER, FRONT_GAP_ANGLE);
}

function isInFrontClearLane(angle) {
  return isInAngularGap(angle, FRONT_GAP_CENTER, FRONT_CLEAR_ANGLE);
}

function isInRearCleanWall(angle) {
  return isInAngularGap(angle, CLEAN_REAR_WALL_CENTER, CLEAN_REAR_WALL_SPAN);
}

function canAttackNow(player) {
  return (
    !matchState.isOver &&
    !player.ko &&
    player.attackCooldown <= 0 &&
    !player.attack &&
    player.hurtTimer <= 0 &&
    player.blockTimer <= 0.04
  );
}

function formatActionLabel(action) {
  if (!action) {
    return "idle";
  }
  if (action === "attack") {
    return "Attack";
  }
  if (action === "punch") {
    return "Attack";
  }
  if (action === "block") {
    return "Block";
  }
  return `${action}`.replace(/^\w/, (character) => character.toUpperCase());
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
  const normalized = normalizeAiAction(action);
  return normalized === "punch" ? "attack" : normalized;
}

function readAccuracyLabel(player) {
  const total = player.ai.readTotal ?? 0;
  if (!total) {
    return "0/0";
  }
  return `${player.ai.readCorrect ?? 0}/${total}`;
}

function readOutcomeLabel(outcome) {
  if (outcome === "correct") {
    return "READ CORRECT";
  }
  if (outcome === "miss") {
    return "MISREAD";
  }
  return "READ PENDING";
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
  if (source === "combat") {
    return "combat read";
  }
  return source || "system";
}

function syncPlanReadout(player, planTextEl, readTextEl) {
  if (!planTextEl || !readTextEl) {
    return;
  }

  const intent = formatIntentLabel(player.ai.lastIntent);
  const target = Number.isFinite(player.ai.targetRange) ? ` @ ${player.ai.targetRange.toFixed(1)}m` : "";
  const planLine = `Plan: ${intent}${target}`;
  const readLine = `Read: ${formatActionLabel(player.ai.predictedOpponentAction)} ${formatConfidence(
    player.ai.predictionConfidence,
  )} · ${readAccuracyLabel(player)}`;

  if (planTextEl.textContent !== planLine) {
    planTextEl.textContent = planLine;
  }
  if (readTextEl.textContent !== readLine) {
    readTextEl.textContent = readLine;
  }
  readTextEl.dataset.outcome = player.ai.lastReadOutcome ?? "pending";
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

function modelLineFor(player) {
  const controller = player.controller;
  const model = controller?.model || "model not set";
  if (TEST_MODE) {
    return `${model} • test mode, no API calls`;
  }
  if (!controller?.configured) {
    return `${model} • LOCAL FALLBACK, no API key`;
  }
  if (player.ai.liveDegraded) {
    return `${model} • API DOWN, local fallback driving`;
  }
  return `${model} • live`;
}

function compactHudModelLabel(player) {
  const controller = player.controller;
  let model = controller?.model || controller?.label || "model";
  if (controller?.provider === "openai") {
    model = model.replace(/^gpt/i, "GPT");
  } else if (controller?.provider === "anthropic") {
    model = model.replace(/-202\d+$/, "").replace(/-4-5\b/, "-4.5");
  }
  const mode = TEST_MODE || !controller?.configured || LOCAL_FALLBACK_ACTIVE ? "no API" : "LIVE";
  return `${model} [${mode}]`;
}

function syncModelLine(player, modelTextEl, panelEl) {
  const line = modelLineFor(player);
  if (modelTextEl.dataset.line !== line) {
    modelTextEl.dataset.line = line;
    modelTextEl.textContent = line;
  }
  const apiDown = Boolean(!TEST_MODE && player.controller?.configured && player.ai.liveDegraded);
  const notLive = Boolean(!TEST_MODE && (!player.controller?.configured || player.ai.liveDegraded));
  modelTextEl.classList.toggle("api-down", apiDown);
  modelTextEl.classList.toggle("not-live", notLive && !apiDown);
  panelEl?.classList.toggle("api-down", apiDown);
}

function renderDecisionFeed() {
  if (!decisionFeedListEl) {
    return;
  }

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
      detail.textContent = item.read || item.note || item.source || "";

      card.append(head, detail);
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
    read: `${formatIntentLabel(result?.intent ?? player.ai.lastIntent)} • expects ${formatActionLabel(
      result?.predictedOpponentAction ?? player.ai.predictedOpponentAction,
    )} ${formatConfidence(result?.predictionConfidence ?? player.ai.predictionConfidence)}`,
    note: result?.publicNote ?? player.ai.publicNote ?? "",
    source: formatSourceLabel(source),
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

function formatStatusLine(player) {
  if (player.ai.pending) {
    return "Status: Thinking...";
  }

  const sourceLabel = formatSourceLabel(player.ai.lastSource);
  const latencyLabel = player.ai.lastLatencyMs > 0 ? ` • ${player.ai.lastLatencyMs}ms` : "";
  const readLabel = player.ai.readTotal > 0 ? ` • ${readOutcomeLabel(player.ai.lastReadOutcome)} ${readAccuracyLabel(player)}` : "";
  return `Status: ${sourceLabel}${latencyLabel}${readLabel} • ${player.ai.lastNote}`;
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

function createBeamTexture() {
  const canvasEl = document.createElement("canvas");
  canvasEl.width = 128;
  canvasEl.height = 512;
  const context = canvasEl.getContext("2d");

  if (!context) {
    throw new Error("Canvas texture context unavailable.");
  }

  const gradient = context.createLinearGradient(0, 0, 0, 512);
  gradient.addColorStop(0, "rgba(255, 242, 210, 0)");
  gradient.addColorStop(0.16, "rgba(255, 238, 202, 0.4)");
  gradient.addColorStop(0.5, "rgba(255, 219, 165, 1)");
  gradient.addColorStop(0.88, "rgba(255, 215, 150, 0.22)");
  gradient.addColorStop(1, "rgba(255, 210, 140, 0)");
  context.fillStyle = gradient;
  context.fillRect(0, 0, 128, 512);

  const texture = new THREE.CanvasTexture(canvasEl);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createSlashTexture() {
  const canvasEl = document.createElement("canvas");
  canvasEl.width = 512;
  canvasEl.height = 128;
  const context = canvasEl.getContext("2d");

  if (!context) {
    throw new Error("Canvas texture context unavailable.");
  }

  const gradient = context.createLinearGradient(0, 0, 512, 0);
  gradient.addColorStop(0, "rgba(255, 245, 220, 0)");
  gradient.addColorStop(0.18, "rgba(255, 246, 226, 0.6)");
  gradient.addColorStop(0.52, "rgba(255, 205, 130, 1)");
  gradient.addColorStop(0.82, "rgba(255, 180, 100, 0.2)");
  gradient.addColorStop(1, "rgba(255, 170, 90, 0)");
  context.fillStyle = gradient;
  context.fillRect(0, 0, 512, 128);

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
const beamTexture = createBeamTexture();
const slashTexture = createSlashTexture();
const bloodSpatterTexture = createBloodSpatterTexture();
const bloodDropTexture = createBloodDropTexture();
const footprintTexture = createSandMarkTexture("footprint");
const scuffTexture = createSandMarkTexture("scuff");
const impactSandTexture = createSandMarkTexture("impact");

function configureRepeatTexture(texture, repeatX, repeatY, { srgb = true } = {}) {
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeatX, repeatY);
  if (srgb) {
    texture.colorSpace = THREE.SRGBColorSpace;
  }
  texture.anisotropy = Math.min(renderer.capabilities.getMaxAnisotropy(), 8);
  return texture;
}

function noiseHash2(x, y, seed) {
  const s = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453;
  return s - Math.floor(s);
}

function periodicValueNoise(x, y, period, seed) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const wrap = (value) => ((value % period) + period) % period;
  const a = noiseHash2(wrap(xi), wrap(yi), seed);
  const b = noiseHash2(wrap(xi + 1), wrap(yi), seed);
  const c = noiseHash2(wrap(xi), wrap(yi + 1), seed);
  const d = noiseHash2(wrap(xi + 1), wrap(yi + 1), seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function tileableFbm(u, v, baseCells, octaves, seed) {
  let total = 0;
  let amplitude = 0.5;
  let normalizer = 0;
  let cells = baseCells;
  for (let octave = 0; octave < octaves; octave += 1) {
    total += periodicValueNoise(u * cells, v * cells, cells, seed + octave * 19.7) * amplitude;
    normalizer += amplitude;
    amplitude *= 0.55;
    cells *= 2;
  }
  return total / normalizer;
}

function createHeightField(size, sampler) {
  const field = new Float32Array(size * size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      field[y * size + x] = sampler(x / size, y / size);
    }
  }
  return field;
}

function sampleHeightField(field, size, u, v) {
  const x = Math.min(Math.floor(u * size), size - 1);
  const y = Math.min(Math.floor(v * size), size - 1);
  return field[y * size + x];
}

function fieldToCanvas(field, size, colorize) {
  const canvasEl = document.createElement("canvas");
  canvasEl.width = size;
  canvasEl.height = size;
  const context = canvasEl.getContext("2d");
  const image = context.createImageData(size, size);
  const data = image.data;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const fieldIndex = y * size + x;
      const index = fieldIndex * 4;
      const [r, g, b] = colorize(field[fieldIndex], x / size, y / size);
      data[index] = r;
      data[index + 1] = g;
      data[index + 2] = b;
      data[index + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
  return canvasEl;
}

function lerpChannel(a, b, t) {
  return Math.round(a + (b - a) * t);
}

function fieldToNormalCanvas(field, size, strength) {
  // Wrap-aware Sobel so the tangent-space normal map tiles like its source field.
  const canvasEl = document.createElement("canvas");
  canvasEl.width = size;
  canvasEl.height = size;
  const context = canvasEl.getContext("2d");
  const image = context.createImageData(size, size);
  const data = image.data;
  for (let y = 0; y < size; y += 1) {
    const ym = ((y - 1 + size) % size) * size;
    const yp = ((y + 1) % size) * size;
    const yc = y * size;
    for (let x = 0; x < size; x += 1) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const dx = (field[yc + xp] - field[yc + xm]) * strength;
      const dy = (field[yp + x] - field[ym + x]) * strength;
      const inv = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      const index = (yc + x) * 4;
      data[index] = Math.round((-dx * inv * 0.5 + 0.5) * 255);
      data[index + 1] = Math.round((dy * inv * 0.5 + 0.5) * 255);
      data[index + 2] = Math.round((inv * 0.5 + 0.5) * 255);
      data[index + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
  return canvasEl;
}

function instancedCanvasTexture(canvasEl, repeatX, repeatY, { srgb = true } = {}) {
  const texture = new THREE.CanvasTexture(canvasEl);
  return configureRepeatTexture(texture, repeatX, repeatY, { srgb });
}

function createProceduralTextureSet() {
  const size = 512;

  // Pale, compacted arena sand: long raked waves do most of the visual work,
  // with subdued grain, footprints, and pebbles so the floor stays close to
  // the bright ivory reference instead of reading as loose orange dirt.
  const sandSize = 1024;
  const pebbleField = createHeightField(sandSize, (u, v) => tileableFbm(u, v, 210, 1, 57));
  const pebbleAt = (u, v) => sampleHeightField(pebbleField, sandSize, u, v);
  const wrappedDelta = (a, b) => {
    const delta = a - b;
    return delta - Math.round(delta);
  };
  const trampledFootDepression = (u, v) => {
    let strongest = 0;
    for (let row = 0; row < 4; row += 1) {
      for (let col = 0; col < 6; col += 1) {
        const jitterX = noiseHash2(col, row, 611) - 0.5;
        const jitterY = noiseHash2(col, row, 773) - 0.5;
        const centerU = (col + 0.5 + jitterX * 0.42) / 6;
        const centerV = (row + 0.5 + jitterY * 0.36) / 4;
        const angle = (noiseHash2(col, row, 929) - 0.5) * 1.8;
        const dx = wrappedDelta(u, centerU);
        const dy = wrappedDelta(v, centerV);
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        const localX = dx * cos + dy * sin;
        const localY = -dx * sin + dy * cos;
        const sole = 1 - smoothstep(0.82, 1.08, (localX / 0.032) ** 2 + (localY / 0.082) ** 2);
        const heel = 1 - smoothstep(0.72, 1.02, (localX / 0.028) ** 2 + ((localY + 0.045) / 0.04) ** 2);
        const ball = 1 - smoothstep(0.72, 1.02, (localX / 0.04) ** 2 + ((localY - 0.038) / 0.035) ** 2);
        // Kept subtle: the tile repeats 10x8 across the arena, so strong
        // prints read as an obvious polka-dot pattern at gameplay distance.
        strongest = Math.max(strongest, clamp(sole * 0.26 + heel * 0.22 + ball * 0.19, 0, 1));
      }
    }
    return strongest;
  };
  const rippleWave = (u, v) => {
    const warp = tileableFbm(u, v, 7, 2, 149);
    const comb =
      Math.sin((v + warp * 0.055) * Math.PI * 118 + u * 8.5) * 0.58 +
      Math.sin((v + warp * 0.035) * Math.PI * 64 - u * 5.4) * 0.32 +
      Math.sin((u + warp * 0.04) * Math.PI * 36 + v * 4.1) * 0.1;
    const fineRidges = Math.pow(Math.max(0, Math.sin((v + warp * 0.045) * Math.PI * 144 + u * 10.5)), 4);
    const windDrag =
      Math.pow(Math.max(0, Math.sin((v + warp * 0.085) * Math.PI * 92 + u * 13.5)), 3.4) * 0.55 +
      Math.pow(Math.max(0, Math.sin((v + warp * 0.12) * Math.PI * 42 + u * 4.5 + 1.8)), 5.2) * 0.25;
    return clamp(comb * 0.5 + 0.5, 0, 1) * 0.44 + fineRidges * 0.34 + windDrag * 0.22;
  };
  // These deterministic masks are reused by multiple color/height passes.
  // Compute them once instead of repeating the expensive FBM and footprint
  // loops for every generated texture; the resulting pixels stay the same.
  const footField = createHeightField(sandSize, trampledFootDepression);
  const rippleField = createHeightField(sandSize, rippleWave);
  const trampleField = createHeightField(sandSize, (u, v) => tileableFbm(u, v, 14, 3, 83));
  const dampField = createHeightField(sandSize, (u, v) => tileableFbm(u, v, 3, 2, 67));
  const footAt = (u, v) => sampleHeightField(footField, sandSize, u, v);
  const rippleAt = (u, v) => sampleHeightField(rippleField, sandSize, u, v);
  const trampleAt = (u, v) => sampleHeightField(trampleField, sandSize, u, v);
  const dampAt = (u, v) => sampleHeightField(dampField, sandSize, u, v);
  const sandField = createHeightField(sandSize, (u, v) => {
    const basins = tileableFbm(u, v, 3, 3, 23);
    const trample = trampleAt(u, v);
    const rakeWarp = tileableFbm(u, v, 5, 2, 31);
    // rake now reads across the whole floor: a subtle baseline everywhere plus
    // a stronger pass where the mask peaks, finer lines (freq 52 -> 68)
    const rakeMask = 0.4 + smoothstep(0.4, 0.64, tileableFbm(u, v, 4, 2, 101)) * 0.6;
    const rake = (Math.sin((v + rakeWarp * 0.18) * Math.PI * 68 + u * 7) * 0.5 + 0.5) * rakeMask;
    const crossRake = (Math.sin((u + rakeWarp * 0.14) * Math.PI * 44 + v * 5) * 0.5 + 0.5) * rakeMask * 0.4;
    // crisper per-grain speckle (2 -> 3 octaves) plus a fine micro pass so the
    // sand stops reading as soft blur
    const grain = tileableFbm(u, v, 240, 3, 11);
    const microGrain = tileableFbm(u, v, 360, 2, 29);
    // long wind-blown drag furrows: 3 low-frequency periodic ridges
    const furrow =
      Math.sin(v * Math.PI * 4 + u * 1.1) * 0.5 +
      Math.sin(v * Math.PI * 6 - u * 0.8) * 0.5 +
      Math.sin(v * Math.PI * 5 + u * 1.7 + 1.2) * 0.5;
    const furrowRidge = clamp((furrow / 1.5) * 0.5 + 0.5, 0, 1) * 0.05;
    const disturbedWave = rippleAt(u, v);
    const footDepression = footAt(u, v);
    const footRim = smoothstep(0.16, 0.46, footDepression) * (1 - smoothstep(0.5, 0.9, footDepression));
    let height =
      basins * 0.12 + trample * 0.08 + rake * 0.24 + crossRake * 0.04 +
      grain * 0.12 + microGrain * 0.04 + furrowRidge * 1.8 + disturbedWave * 0.34 +
      footRim * 0.025 - footDepression * 0.035;
    const pebble = pebbleAt(u, v);
    if (pebble > 0.84) {
      height += (pebble - 0.84) * 1.25;
    }
    return clamp(height, 0, 1);
  });
  const sandCanvas = fieldToCanvas(sandField, sandSize, (height, u, v) => {
    const warmPatch = tileableFbm(u, v, 2, 2, 47);
    const dustPatch = tileableFbm(u, v, 6, 2, 53);
    const damp = 1 - smoothstep(0.3, 0.55, dampAt(u, v));
    const trampleDark = smoothstep(0.52, 0.78, trampleAt(u, v));
    const disturbedWave = rippleAt(u, v);
    const footDepression = footAt(u, v);
    const footRim = smoothstep(0.16, 0.44, footDepression) * (1 - smoothstep(0.5, 0.88, footDepression));
    // Ivory limestone sand with a restrained warm cast. The lighting adds the
    // remaining warmth; baking ochre into this map made the old floor muddy.
    let r = lerpChannel(214, 246, height);
    let g = lerpChannel(207, 240, height);
    let b = lerpChannel(190, 225, height);
    const ridgeSparkle = Math.pow(clamp(disturbedWave, 0, 1), 3.2);
    const waveShadow = (disturbedWave - 0.48) * 10;
    r = clamp(r + warmPatch * 3 - 1.5 + dustPatch * 1.5 - 0.75 + waveShadow, 0, 255);
    g = clamp(g + warmPatch * 2 - 1 + dustPatch * 1.5 - 0.75 + waveShadow * 0.86, 0, 255);
    b = clamp(b + warmPatch * 1.5 - 0.75 + dustPatch * 2 - 1 + waveShadow * 0.72, 0, 255);
    if (ridgeSparkle > 0.38) {
      r = lerpChannel(r, 252, (ridgeSparkle - 0.38) * 0.18);
      g = lerpChannel(g, 247, (ridgeSparkle - 0.38) * 0.16);
      b = lerpChannel(b, 231, (ridgeSparkle - 0.38) * 0.14);
    }
    if (footDepression > 0) {
      r = lerpChannel(r, Math.round(r * 0.92), footDepression * 0.16);
      g = lerpChannel(g, Math.round(g * 0.92), footDepression * 0.16);
      b = lerpChannel(b, Math.round(b * 0.93), footDepression * 0.16);
    }
    if (footRim > 0) {
      r = lerpChannel(r, 250, footRim * 0.05);
      g = lerpChannel(g, 243, footRim * 0.045);
      b = lerpChannel(b, 224, footRim * 0.04);
    }
    if (damp > 0) {
      r = lerpChannel(r, Math.round(r * 0.97), damp * 0.24);
      g = lerpChannel(g, Math.round(g * 0.97), damp * 0.24);
      b = lerpChannel(b, Math.round(b * 0.975), damp * 0.24);
    }
    if (trampleDark > 0) {
      r = lerpChannel(r, Math.round(r * 0.95), trampleDark * 0.16);
      g = lerpChannel(g, Math.round(g * 0.95), trampleDark * 0.16);
      b = lerpChannel(b, Math.round(b * 0.955), trampleDark * 0.16);
    }
    const pebble = pebbleAt(u, v);
    if (pebble > 0.84) {
      const t = clamp((pebble - 0.84) * 7, 0, 1);
      if (noiseHash2(Math.floor(u * 210), Math.floor(v * 210), 77) > 0.75) {
        r = lerpChannel(r, 238, t * 0.42);
        g = lerpChannel(g, 232, t * 0.42);
        b = lerpChannel(b, 215, t * 0.42);
      } else {
        r = lerpChannel(r, 164, t * 0.38);
        g = lerpChannel(g, 153, t * 0.38);
        b = lerpChannel(b, 133, t * 0.38);
      }
    }
    // Retain grain in direct sun without adding a fragment pass.
    const grain = (pebble - 0.5) * 32 + (height - 0.55) * 66 - damp * 14 - footDepression * 26;
    return [r + grain, g + grain, b + grain];
  });
  // Reference-style story marks painted over the color map only (no relief):
  // broad rake/drag arcs, faded old footprints, and dried dark patches.
  // Kept inset from the canvas edges so the repeat tiling shows no seams.
  {
    const g = sandCanvas.getContext("2d");
    const markRand = (index, salt) => noiseHash2(index, salt, 407);
    // Raked wind ripples: sunlit crest stroke with a shaded trough just below,
    // like the reference. Integer sine periods across the canvas keep the
    // horizontal tiling seamless.
    const rippleStroke = (y0, amp, periods, phase, shift) => {
      g.beginPath();
      g.moveTo(-8, y0 + shift + Math.sin(phase) * amp);
      for (let x = 0; x <= 1032; x += 16) {
        g.lineTo(x, y0 + shift + Math.sin((x / 1024) * Math.PI * 2 * periods + phase) * amp);
      }
      g.stroke();
    };
    for (let index = 0; index < 56; index += 1) {
      const y0 = index * 18.3 + markRand(index, 20) * 9;
      const amp = 5 + markRand(index, 21) * 6;
      const periods = 3 + Math.floor(markRand(index, 22) * 4);
      const phase = markRand(index, 23) * 6.3;
      g.lineWidth = 3.6;
      g.strokeStyle = `rgba(255, 251, 235, ${0.055 + markRand(index, 24) * 0.04})`;
      rippleStroke(y0, amp, periods, phase, 0);
      g.lineWidth = 3;
      g.strokeStyle = `rgba(130, 114, 84, ${0.045 + markRand(index, 25) * 0.04})`;
      rippleStroke(y0, amp, periods, phase, 5);
    }
    g.lineWidth = 10;
    for (let index = 0; index < 8; index += 1) {
      g.strokeStyle = `rgba(132, 116, 88, ${0.035 + markRand(index, 1) * 0.035})`;
      const startAngle = markRand(index, 2) * 6.3;
      g.beginPath();
      g.arc(
        512 + (markRand(index, 3) - 0.5) * 560,
        512 + (markRand(index, 4) - 0.5) * 560,
        140 + markRand(index, 5) * 220,
        startAngle,
        startAngle + 1.2 + markRand(index, 6) * 1.6,
      );
      g.stroke();
    }
    for (let index = 0; index < 52; index += 1) {
      const x = 60 + markRand(index, 7) * 904;
      const y = 60 + markRand(index, 8) * 904;
      g.save();
      g.translate(x, y);
      g.rotate(markRand(index, 9) * 6.3);
      g.fillStyle = `rgba(118, 102, 76, ${0.03 + markRand(index, 10) * 0.035})`;
      g.beginPath();
      g.ellipse(0, -8, 6.4, 11, 0, 0, 7);
      g.fill();
      g.beginPath();
      g.ellipse(0, 8, 5.2, 6.4, 0, 0, 7);
      g.fill();
      g.restore();
    }
    for (let index = 0; index < 12; index += 1) {
      g.fillStyle = "rgba(116, 72, 52, 0.028)";
      g.beginPath();
      g.arc(80 + markRand(index, 11) * 864, 80 + markRand(index, 12) * 864, 20 + markRand(index, 13) * 44, 0, 7);
      g.fill();
    }
  }
  const sandNormalCanvas = fieldToNormalCanvas(sandField, sandSize, 6.5);
  const sandRoughCanvas = fieldToCanvas(sandField, sandSize, (height, u, v) => {
    const glint = tileableFbm(u, v, 230, 1, 19);
    const damp = 1 - smoothstep(0.3, 0.55, dampAt(u, v));
    let gray = 240 - damp * 26;
    if (glint > 0.82) {
      gray -= (glint - 0.82) * 420;
    }
    gray = Math.round(clamp(gray, 132, 250));
    return [gray, gray, gray];
  });

  // Weathered travertine for the seating bowl: banding, pits, hairline fractures.
  const stoneSize = 1024;
  const stoneField = createHeightField(stoneSize, (u, v) => {
    const bands = Math.sin((v + tileableFbm(u, v, 4, 3, 61) * 0.32) * Math.PI * 10) * 0.5 + 0.5;
    const mottle = tileableFbm(u, v, 9, 4, 41);
    const pits = tileableFbm(u, v, 60, 2, 71);
    const fracture = tileableFbm(u, v, 22, 3, 13);
    let height = mottle * 0.48 + bands * 0.24 + pits * 0.16 + fracture * 0.12;
    if (pits > 0.76) {
      height -= (pits - 0.76) * 1.7;
    }
    if (fracture < 0.18) {
      height -= (0.18 - fracture) * 1.2;
    }
    return clamp(height, 0, 1);
  });
  const stoneCanvas = fieldToCanvas(stoneField, stoneSize, (height, u, v) => {
    const tint = tileableFbm(u, v, 2, 2, 83);
    const stain = tileableFbm(u, v, 5, 3, 29);
    let r = clamp(lerpChannel(172, 226, height) + tint * 5 - 2, 0, 255);
    let g = clamp(lerpChannel(168, 222, height) + tint * 5 - 2, 0, 255);
    let b = clamp(lerpChannel(156, 210, height) + tint * 7 - 3, 0, 255);
    if (stain > 0.62) {
      const t = clamp((stain - 0.62) * 1.6, 0, 1) * 0.16;
      r = lerpChannel(r, 145, t);
      g = lerpChannel(g, 142, t);
      b = lerpChannel(b, 132, t);
    }
    return [r, g, b];
  });
  const stoneNormalCanvas = fieldToNormalCanvas(stoneField, stoneSize, 5.2);
  const stoneRoughCanvas = fieldToCanvas(stoneField, stoneSize, (height) => {
    const gray = Math.round(clamp(214 + (1 - height) * 34, 180, 248));
    return [gray, gray, gray];
  });
  const stoneBumpCanvas = fieldToCanvas(stoneField, stoneSize, (height) => {
    const gray = Math.round(height * 255);
    return [gray, gray, gray];
  });

  // Running-bond masonry for the retaining wall: recessed mortar joints,
  // per-block tone shifts, chipped edges, and rain streaking.
  const blockRows = 5;
  const blockCols = 6;
  const blockSize = 1024;
  const blockField = createHeightField(blockSize, (u, v) => {
    const row = Math.floor(v * blockRows);
    const offset = row % 2 === 0 ? 0 : 0.5;
    const cu = u * blockCols + offset;
    const col = Math.floor(cu);
    const fu = cu - col;
    const fv = v * blockRows - row;
    const joint = Math.min(
      Math.min(fu, 1 - fu) * blockCols * 1.9,
      Math.min(fv, 1 - fv) * blockRows * 3.4,
      1,
    );
    const blockTone = noiseHash2(((col % blockCols) + blockCols) % blockCols, row, 5) * 0.16;
    const weather = tileableFbm(u, v, 7, 4, 91);
    const chip = tileableFbm(u, v, 44, 2, 17);
    let height = 0.3 + Math.pow(joint, 0.65) * 0.42 + blockTone + weather * 0.16;
    if (chip > 0.8) {
      height -= (chip - 0.8) * 1.5;
    }
    // 7 pilasters per tile (divides repeatX=14 evenly); ~9% width with smoothstep edges
    const pilasterU = (u * 7) % 1;
    const pilasterMask = smoothstep(0.0, 0.045, pilasterU) * (1 - smoothstep(0.045, 0.09, pilasterU));
    height += pilasterMask * 0.12;
    // cornice band near the top with a recessed groove just below
    if (v > 0.86) {
      height += smoothstep(0.86, 0.91, v) * 0.14;
    }
    if (v > 0.78 && v < 0.84) {
      height -= smoothstep(0.78, 0.81, v) * (1 - smoothstep(0.81, 0.84, v)) * 0.1;
    }
    // blind-arch lunettes in upper third, 4 per tile (integer for seamless wrap)
    if (v > 0.62) {
      const archU = (u * 4) % 1;
      const archCenter = Math.abs(archU - 0.5) * 2;
      const archV = (v - 0.62) / 0.38;
      const archMask = Math.max(0, 1 - Math.sqrt(archCenter * archCenter + Math.pow(archV - 1, 2)) / 1.0);
      height += smoothstep(0, 0.18, archMask) * 0.07;
    }
    return clamp(height, 0, 1);
  });
  const blockCanvas = fieldToCanvas(blockField, blockSize, (height, u, v) => {
    const tint = tileableFbm(u, v, 3, 2, 37);
    const streak = tileableFbm(u, v, 12, 3, 67);
    let r = clamp(lerpChannel(112, 245, height) + tint * 30 - 14, 0, 255);
    let g = clamp(lerpChannel(98, 242, height) + tint * 27 - 12, 0, 255);
    let b = clamp(lerpChannel(80, 225, height) + tint * 24 - 10, 0, 255);
    if (streak > 0.64) {
      const t = clamp((streak - 0.64) * 1.7, 0, 1) * 0.18;
      r = lerpChannel(r, 148, t);
      g = lerpChannel(g, 143, t);
      b = lerpChannel(b, 128, t);
    }
    // cool mineral base-wash: low walls keep dusty warmth, upper tiers pick up
    // more grey-blue sky bounce so stone separates from sand.
    const coolRise = smoothstep(0.18, 0.9, v);
    const ochreFade = Math.max(0, 1 - v * 2.6);
    r = clamp(Math.round(r * (1 - ochreFade * 0.04) + ochreFade * 3 - coolRise * 2), 0, 255);
    g = clamp(Math.round(g * (1 - ochreFade * 0.025) + ochreFade * 2 + coolRise * 1), 0, 255);
    b = clamp(Math.round(b + coolRise * 7), 0, 255);
    return [r, g, b];
  });
  const blockNormalCanvas = fieldToNormalCanvas(blockField, blockSize, 6);
  const blockRoughCanvas = fieldToCanvas(blockField, blockSize, (height) => {
    const gray = Math.round(clamp(208 + (1 - height) * 40, 178, 250));
    return [gray, gray, gray];
  });

  // Worked bronze/steel: brushed grain, hammer dents, tarnish blotches.
  const metalField = createHeightField(size, (u, v) => {
    const brush = tileableFbm(u * 0.16, v, 52, 3, 97);
    const wear = tileableFbm(u, v, 6, 3, 103);
    const dent = tileableFbm(u, v, 18, 2, 7);
    let height = brush * 0.5 + wear * 0.32 + dent * 0.18;
    if (dent > 0.82) {
      height -= (dent - 0.82) * 1.3;
    }
    return clamp(height, 0, 1);
  });
  const metalCanvas = fieldToCanvas(metalField, size, (height, u, v) => {
    const tarnish = tileableFbm(u, v, 4, 2, 113);
    const gray = lerpChannel(128, 236, height);
    let r = gray;
    let g = gray;
    let b = Math.min(255, gray + 5);
    if (tarnish > 0.64) {
      const t = clamp((tarnish - 0.64) * 1.7, 0, 1) * 0.5;
      r = lerpChannel(r, 142, t);
      g = lerpChannel(g, 118, t);
      b = lerpChannel(b, 92, t);
    }
    return [r, g, b];
  });
  const metalNormalCanvas = fieldToNormalCanvas(metalField, size, 2.6);
  const metalRoughCanvas = fieldToCanvas(metalField, size, (height, u, v) => {
    const wearPatch = tileableFbm(u, v, 5, 2, 119);
    const gray = Math.round(clamp(96 + (1 - height) * 70 + wearPatch * 60, 70, 235));
    return [gray, gray, gray];
  });
  const metalBumpCanvas = fieldToCanvas(metalField, size, (height) => {
    const gray = Math.round(height * 255);
    return [gray, gray, gray];
  });

  // Hammered armor steel: dish marks from the smith's hammer, faint brush
  // lines, and dull worn patches that break up large plates.
  const armorField = createHeightField(size, (u, v) => {
    const hammer = tileableFbm(u, v, 26, 2, 171);
    const brush = tileableFbm(u * 0.22, v, 64, 2, 173);
    const wear = tileableFbm(u, v, 5, 3, 179);
    return clamp(hammer * 0.55 + brush * 0.25 + wear * 0.2, 0, 1);
  });
  const armorCanvas = fieldToCanvas(armorField, size, (height, u, v) => {
    const tarnish = tileableFbm(u, v, 4, 2, 181);
    let r = lerpChannel(176, 248, height);
    let g = lerpChannel(176, 248, height);
    let b = Math.min(255, lerpChannel(180, 250, height) + 3);
    if (tarnish < 0.34) {
      const t = clamp((0.34 - tarnish) * 2.2, 0, 1) * 0.4;
      r = lerpChannel(r, 132, t);
      g = lerpChannel(g, 126, t);
      b = lerpChannel(b, 116, t);
    }
    return [r, g, b];
  });
  const armorNormalCanvas = fieldToNormalCanvas(armorField, size, 2.2);
  const armorRoughCanvas = fieldToCanvas(armorField, size, (height, u, v) => {
    const dull = tileableFbm(u, v, 6, 2, 191);
    const gray = Math.round(clamp(98 + (1 - height) * 64 + dull * 66, 78, 230));
    return [gray, gray, gray];
  });

  // Sun-worn skin: pore-level mottle, larger tonal patches, sweat-sheen
  // roughness breakup so bare torsos stop reading as flat plastic.
  const skinField = createHeightField(size, (u, v) => {
    const pores = tileableFbm(u, v, 64, 3, 131);
    const mottle = tileableFbm(u, v, 9, 3, 137);
    const fibers = tileableFbm(u, v, 22, 2, 139);
    return clamp(pores * 0.42 + mottle * 0.42 + fibers * 0.16, 0, 1);
  });
  const skinCanvas = fieldToCanvas(skinField, size, (height, u, v) => {
    const flush = tileableFbm(u, v, 4, 2, 149);
    const r = clamp(lerpChannel(198, 234, height) + flush * 14 - 7, 0, 255);
    const g = clamp(lerpChannel(172, 208, height) + flush * 6 - 3, 0, 255);
    const b = clamp(lerpChannel(150, 186, height) + flush * 2 - 1, 0, 255);
    return [r, g, b];
  });
  const skinBumpCanvas = fieldToCanvas(skinField, size, (height) => {
    const gray = Math.round(height * 255);
    return [gray, gray, gray];
  });
  const skinRoughCanvas = fieldToCanvas(skinField, size, (height, u, v) => {
    const sweat = tileableFbm(u, v, 6, 2, 151);
    const gray = Math.round(clamp(192 - sweat * 74 + height * 34, 104, 235));
    return [gray, gray, gray];
  });

  return {
    armor: instancedCanvasTexture(armorCanvas, 2, 2),
    armorNormal: instancedCanvasTexture(armorNormalCanvas, 2, 2, { srgb: false }),
    armorRough: instancedCanvasTexture(armorRoughCanvas, 2, 2, { srgb: false }),
    skin: instancedCanvasTexture(skinCanvas, 2, 2),
    skinBump: instancedCanvasTexture(skinBumpCanvas, 2, 2, { srgb: false }),
    skinRough: instancedCanvasTexture(skinRoughCanvas, 2, 2, { srgb: false }),
    groundSand: instancedCanvasTexture(sandCanvas, 14, 14),
    groundSandNormal: instancedCanvasTexture(sandNormalCanvas, 14, 14, { srgb: false }),
    groundSandRough: instancedCanvasTexture(sandRoughCanvas, 14, 14, { srgb: false }),
    arenaSand: instancedCanvasTexture(sandCanvas, 10, 8),
    arenaSandNormal: instancedCanvasTexture(sandNormalCanvas, 10, 8, { srgb: false }),
    arenaSandRough: instancedCanvasTexture(sandRoughCanvas, 10, 8, { srgb: false }),
    wallStone: instancedCanvasTexture(blockCanvas, 14, 1.4),
    wallStoneNormal: instancedCanvasTexture(blockNormalCanvas, 14, 1.4, { srgb: false }),
    wallStoneRough: instancedCanvasTexture(blockRoughCanvas, 14, 1.4, { srgb: false }),
    bowlStone: instancedCanvasTexture(stoneCanvas, 22, 2),
    bowlStoneNormal: instancedCanvasTexture(stoneNormalCanvas, 22, 2, { srgb: false }),
    bowlStoneRough: instancedCanvasTexture(stoneRoughCanvas, 22, 2, { srgb: false }),
    seatStone: instancedCanvasTexture(stoneCanvas, 1, 1),
    seatStoneNormal: instancedCanvasTexture(stoneNormalCanvas, 1, 1, { srgb: false }),
    seatStoneRough: instancedCanvasTexture(stoneRoughCanvas, 1, 1, { srgb: false }),
    propStone: instancedCanvasTexture(stoneCanvas, 2, 2),
    propStoneNormal: instancedCanvasTexture(stoneNormalCanvas, 2, 2, { srgb: false }),
    propStoneBump: instancedCanvasTexture(stoneBumpCanvas, 2, 2, { srgb: false }),
    metal: instancedCanvasTexture(metalCanvas, 3, 3),
    metalNormal: instancedCanvasTexture(metalNormalCanvas, 3, 3, { srgb: false }),
    metalRough: instancedCanvasTexture(metalRoughCanvas, 3, 3, { srgb: false }),
    metalBump: instancedCanvasTexture(metalBumpCanvas, 3, 3, { srgb: false }),
  };
}

const proceduralTextures = createProceduralTextureSet();

// Final filmic grade applied after tone mapping: a restrained S-curve,
// light split-tone, soft vignette, and fine grain. Keep lens artifacts subtle
// so UI text and arena edges stay crisp.
const CinematicGradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    time: { value: 0 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float time;
    varying vec2 vUv;

    float hash(vec2 p) {
      p = fract(p * vec2(443.897, 441.423));
      p += dot(p, p + 19.19);
      return fract(p.x * p.y);
    }

    void main() {
      vec2 centered = vUv - 0.5;
      float r2 = dot(centered, centered);

      // The offscreen composer bypasses canvas MSAA. Smooth high-contrast
      // silhouettes in the existing grade pass without blurring sand detail.
      vec2 texel = 0.56 / vec2(textureSize(tDiffuse, 0));
      vec3 color = texture2D(tDiffuse, vUv).rgb;
      vec3 north = texture2D(tDiffuse, vUv + vec2(0., texel.y)).rgb;
      vec3 south = texture2D(tDiffuse, vUv - vec2(0., texel.y)).rgb;
      vec3 east = texture2D(tDiffuse, vUv + vec2(texel.x, 0.)).rgb;
      vec3 west = texture2D(tDiffuse, vUv - vec2(texel.x, 0.)).rgb;
      vec3 contrast = max(abs(north - south), abs(east - west));
      float edge = smoothstep(0.08, 0.33, max(max(contrast.r, contrast.g), contrast.b));
      color = mix(color, 0.25 * (north + south + east + west), edge * 0.72);

      color = mix(color, color * color * (3.0 - 2.0 * color), 0.12);
      float luma = dot(color, vec3(0.2126, 0.7152, 0.0722));
      color = mix(vec3(luma), color, 0.94);

      // filmic split-tone: shadows drift cool, highlights stay sunlit without
      // pushing the whole scene into yellow.
      float tone = smoothstep(0.2, 0.75, luma);
      color *= mix(vec3(0.93, 0.98, 1.08), vec3(1.03, 1.0, 0.96), tone);

      float focus = 1.0 - smoothstep(0.04, 0.5, distance(vUv, vec2(0.5, 0.46)));
      color *= 1.0 + focus * 0.015;
      color *= 1.0 - smoothstep(0.05, 0.52, r2) * 0.29;

      // gentle S-curve contrast
      color = clamp((color - 0.5) * 1.07 + 0.495, 0.0, 1.0);

      float grain = hash(vUv * vec2(1287.4, 718.2) + fract(time * 61.7)) - 0.5;
      color += grain * 0.012 * (0.35 + 0.65 * (1.0 - clamp(luma, 0.0, 1.0)));

      gl_FragColor = vec4(color, 1.0);
    }
  `,
};

// Idempotent helper: constructs the GTAO pass if it isn't already present
// and inserts it at index 1 (after RenderPass, before bloom) so late-resolving
// presets (e.g. cinematic loaded from manifest) get the same pass order as an
// upfront gtao:true preset.
function ensureGtaoPass() {
  // GTAO is intentionally retired: far-distance fog provides the separation
  // without an extra geometry pass. Keep the helper as a compatibility no-op
  // for existing quality manifests that still include a gtao flag.
}

function setupPostProcessing() {
  if (IS_CONSTRAINED_DEVICE) {
    return;
  }

  composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  if (sceneQuality.gtao) {
    ensureGtaoPass();
  }
  bloomPass = new UnrealBloomPass(
    new THREE.Vector2(window.innerWidth, window.innerHeight),
    sceneQuality.bloomStrength,
    sceneQuality.bloomRadius,
    sceneQuality.bloomThreshold,
  );
  composer.addPass(bloomPass);
  // Depth-of-field retired: far-distance fog now provides depth separation,
  // and dropping the DoF pre-pass removes the mid-ground mush + buys fps.
  composer.addPass(new OutputPass());
  gradePass = new ShaderPass(CinematicGradeShader);
  composer.addPass(gradePass);
}

function updateQualityPreset(preset) {
  sceneQuality = applyDeviceQualityLimits({ ...sceneQuality, ...preset });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, sceneQuality.pixelRatioMax));
  if (typeof lighting !== "undefined" && lighting?.sunLight) {
    lighting.sunLight.shadow.mapSize.set(sceneQuality.shadowMapSize, sceneQuality.shadowMapSize);
  }
  if (bloomPass) {
    bloomPass.strength = sceneQuality.bloomStrength;
    bloomPass.radius = sceneQuality.bloomRadius;
    bloomPass.threshold = sceneQuality.bloomThreshold;
  }
}

function tagAnimatedCloth(mesh, { phase = 0, amplitude = 0.03 } = {}) {
  if (!mesh?.geometry?.attributes?.position) {
    return mesh;
  }
  mesh.geometry = mesh.geometry.clone();
  mesh.userData.base = Float32Array.from(mesh.geometry.attributes.position.array);
  mesh.userData.phase = phase;
  mesh.userData.amplitude = amplitude;
  return mesh;
}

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

// Pinned-edge cloth response: vertices stay fixed at the mounted (top) edge and
// gain freedom toward the hem, with waves traveling down the cloth, gust
// pressure bowing the free end downwind, and loose corners curling.
function applyClothWind(mesh, elapsed, gust, { speed = 1.6, amplitude = 0.14, waveLength = 3.2, billow = 0.3, phase = 0 } = {}) {
  const positions = mesh.geometry?.attributes?.position;
  const base = mesh.userData.base;
  if (!positions || !base) {
    return;
  }
  if (mesh.userData.clothSpan === undefined) {
    let minY = Infinity;
    let maxY = -Infinity;
    let maxX = 0.001;
    for (let index = 0; index < positions.count; index += 1) {
      const y = base[index * 3 + 1];
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
      maxX = Math.max(maxX, Math.abs(base[index * 3]));
    }
    mesh.userData.clothMaxY = maxY;
    mesh.userData.clothHalfWidth = maxX;
    mesh.userData.clothSpan = Math.max(maxY - minY, 0.001);
  }
  const maxY = mesh.userData.clothMaxY;
  const span = mesh.userData.clothSpan;
  const halfWidth = mesh.userData.clothHalfWidth;
  const energy = 0.45 + gust * 0.9;
  for (let index = 0; index < positions.count; index += 1) {
    const x = base[index * 3];
    const y = base[index * 3 + 1];
    const z = base[index * 3 + 2];
    const pin = clamp((maxY - y) / span, 0, 1);
    const sway = pin * Math.sqrt(pin);
    const travel = elapsed * speed * (0.8 + gust * 0.5) - pin * waveLength + phase;
    const wave = Math.sin(travel) * amplitude * sway * energy;
    const cross = Math.sin(travel * 0.62 + x * 1.7) * amplitude * 0.45 * sway * energy;
    const edge = Math.abs(x) / halfWidth;
    const curl = Math.sin(elapsed * speed * 2.3 + x * 2.6 + phase) * amplitude * 0.5 * sway * edge * edge * gust;
    const stream = gust * billow * sway;
    positions.setXYZ(
      index,
      x + wave * 0.3,
      y + Math.abs(wave + stream) * pin * 0.22,
      z + wave + cross + curl + stream,
    );
  }
  positions.needsUpdate = true;
}

function cloneMaterialIfNeeded(mesh) {
  if (!mesh?.isMesh || !mesh.material) {
    return;
  }
  if (Array.isArray(mesh.material)) {
    mesh.material = mesh.material.map((material) => material.clone());
    return;
  }
  mesh.material = mesh.material.clone();
}

setupPostProcessing();

let mobileFirstPaintGroup = null;
if (IS_CONSTRAINED_DEVICE) {
  // Put a tiny, GPU-cheap arena silhouette on screen before the detailed
  // Colosseum is assembled. This avoids showing a blocking loader during the
  // synchronous geometry work on slower mobile browsers.
  mobileFirstPaintGroup = new THREE.Group();
  const previewFloor = new THREE.Mesh(
    new THREE.PlaneGeometry(34, 34),
    new THREE.MeshBasicMaterial({ color: 0xc5a57b }),
  );
  previewFloor.rotation.x = -Math.PI * 0.5;
  previewFloor.position.set(0, 0, -2);
  const previewWall = new THREE.Mesh(
    new THREE.PlaneGeometry(32, 10),
    new THREE.MeshBasicMaterial({ color: 0x9a755f }),
  );
  previewWall.position.set(0, 4.5, -12);
  mobileFirstPaintGroup.add(previewFloor, previewWall);
  scene.add(mobileFirstPaintGroup);
  camera.lookAt(0, 2.8, -4);
  renderer.render(scene, camera);
  hideLoadingOverlay();
  await new Promise((resolve) => requestAnimationFrame(resolve));
}

function buildSky() {
  const skyDome = new THREE.Mesh(
    new THREE.SphereGeometry(260, 48, 24),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        topColor: { value: new THREE.Color(0x2f6fa8) },
        horizonColor: { value: new THREE.Color(0xb7a18d) },
        hazeColor: { value: new THREE.Color(0xb99474) },
        sunColor: { value: new THREE.Color(0xffc07a) },
        sunDirection: { value: new THREE.Vector3(40, 14, 16).normalize() },
        time: { value: 0 },
      },
      vertexShader: `
        varying vec3 vWorldPosition;
        void main() {
          vec4 worldPosition = modelMatrix * vec4(position, 1.0);
          vWorldPosition = worldPosition.xyz;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        varying vec3 vWorldPosition;
        uniform vec3 topColor;
        uniform vec3 horizonColor;
        uniform vec3 hazeColor;
        uniform vec3 sunColor;
        uniform vec3 sunDirection;
        uniform float time;

        float hash21(vec2 p) {
          p = fract(p * vec2(234.34, 435.345));
          p += dot(p, p + 34.23);
          return fract(p.x * p.y);
        }

        float valueNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          float a = hash21(i);
          float b = hash21(i + vec2(1.0, 0.0));
          float c = hash21(i + vec2(0.0, 1.0));
          float d = hash21(i + vec2(1.0, 1.0));
          return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
        }

        float fbm(vec2 p) {
          float total = 0.0;
          float amplitude = 0.52;
          for (int i = 0; i < 5; i++) {
            total += valueNoise(p) * amplitude;
            p = p * 2.06 + vec2(13.7, 7.1);
            amplitude *= 0.5;
          }
          return total;
        }

        void main() {
          vec3 dir = normalize(vWorldPosition);
          float heightMix = smoothstep(-0.06, 0.72, dir.y);
          vec3 color = mix(horizonColor, topColor, heightMix);

          // warm dusty haze hugging the horizon
          float haze = 1.0 - smoothstep(0.0, 0.26, dir.y);
          color = mix(color, hazeColor, haze * 0.24);

          float sunAmount = clamp(dot(dir, sunDirection), 0.0, 1.0);

          float antiSun = clamp(dot(dir, -sunDirection), 0.0, 1.0);
          color = mix(color, vec3(0.145, 0.290, 0.431), antiSun * 0.12);

          // drifting cumulus layer
          vec2 cloudUv = dir.xz / max(dir.y + 0.16, 0.09);
          float cloudField = fbm(cloudUv * 1.35 + vec2(time * 0.011, time * 0.004));
          float cloudDetail = fbm(cloudUv * 3.4 - vec2(time * 0.017, time * 0.006));
          float cloudShape = cloudField * 0.72 + cloudDetail * 0.28;
          float cloudMask = smoothstep(0.5, 0.78, cloudShape) * smoothstep(0.015, 0.14, dir.y);
          float cloudShade = smoothstep(0.42, 0.88, cloudShape);
          vec3 cloudColor = mix(vec3(1.0, 0.99, 0.965), vec3(0.74, 0.77, 0.83), cloudShade);
          cloudColor = mix(cloudColor, vec3(0.95, 0.84, 0.70), sunAmount * 0.34);
          cloudColor += sunColor * pow(sunAmount, 5.0) * 0.18;
          color = mix(color, cloudColor, cloudMask * 0.68);

          // sun glow and disc
          float glow = pow(sunAmount, 14.0) * 0.32 + pow(sunAmount, 80.0) * 0.38;
          float disc = smoothstep(0.99935, 0.99965, sunAmount);
          color += sunColor * glow * (1.0 - cloudMask * 0.7);
          color += sunColor * disc * 3.0 * (1.0 - cloudMask);

          gl_FragColor = vec4(color, 1.0);
        }
      `,
    }),
  );
  skyDome.frustumCulled = false;
  // Painted first (before the no-depth sand floor at -100) so the floor's
  // texture shows over the sky without the floor ever writing depth, see
  // the sandMaterial comment in buildArenaShell.
  skyDome.renderOrder = -200;
  scene.add(skyDome);

  const hemi = new THREE.HemisphereLight(0xc4dcff, 0xe5b083, IS_CONSTRAINED_DEVICE ? 1.04 : 0.52);
  scene.add(hemi);

  const sunLight = new THREE.DirectionalLight(0xffd49e, 3.1);
  sunLight.position.set(31, 25, 12);
  sunLight.shadow.radius = 2;
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(sceneQuality.shadowMapSize, sceneQuality.shadowMapSize);
  sunLight.shadow.camera.near = 1;
  sunLight.shadow.camera.far = 180;
  sunLight.shadow.camera.left = -32;
  sunLight.shadow.camera.right = 32;
  sunLight.shadow.camera.top = 28;
  sunLight.shadow.camera.bottom = -28;
  sunLight.shadow.bias = -0.0004;
  sunLight.shadow.normalBias = 0.024;
  scene.add(sunLight);

  const fill = new THREE.PointLight(0xd9eaff, 1.9, 44, 2.3);
  fill.position.set(0, 9.5, -3);
  scene.add(fill);

  const rimLight = new THREE.DirectionalLight(0xffe5c7, 1.3);
  rimLight.position.set(-17, 12, -35);
  scene.add(rimLight);

  const bounceLight = new THREE.DirectionalLight(0xffdfba, 0.26);
  bounceLight.position.set(-8, -6, 14);
  scene.add(bounceLight);

  return { skyDome, sunLight, fill, rimLight, bounceLight };
}

function buildTerrain() {
  const footShadowMaterial = new THREE.MeshBasicMaterial({
    color: 0x1e120a,
    map: softDiscTexture,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
    depthTest: true,
  });
  const footShadows = new THREE.InstancedMesh(
    new THREE.CircleGeometry(1, 24),
    footShadowMaterial,
    4,
  );
  footShadows.name = "gladiatorFootContactShadows";
  footShadows.renderOrder = -96;
  footShadows.frustumCulled = false;
  arenaRoot.add(footShadows);
  return { ground: null, scuffRing: null, duelShadow: null, honorMark: null, footShadows };
}

function buildSunBeams() {
  const beams = [];
  const placements = [
    { x: 6, y: 17, z: -7, width: 3.4, height: 38, opacity: 0.14, tilt: -0.5 },
    { x: 9, y: 17, z: -9, width: 4.6, height: 38, opacity: 0.17, tilt: -0.52 },
    { x: 12, y: 16, z: -6, width: 3, height: 38, opacity: 0.13, tilt: -0.48 },
    { x: 16, y: 18, z: -10, width: 4, height: 38, opacity: 0.12, tilt: -0.54 },
  ];

  for (const [index, placement] of placements.entries()) {
    const beam = new THREE.Mesh(
      new THREE.PlaneGeometry(placement.width, placement.height),
      new THREE.MeshBasicMaterial({
        color: 0xffe9c0,
        map: beamTexture,
        transparent: true,
        opacity: placement.opacity,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        fog: false,
      }),
    );
    beam.position.set(placement.x, placement.y, placement.z);
    beam.rotation.z = placement.tilt;
    beam.rotation.y = 0.12 * (index - 1.5);
    beam.renderOrder = 4;
    beam.userData.baseOpacity = placement.opacity;
    beam.userData.phase = index * 1.7;
    beam.userData.offsetX = placement.x;
    beam.userData.offsetY = placement.y;
    scene.add(beam);
    beams.push(beam);
  }

  return beams;
}

// Soft moving shade cast by the velarium onto the sand: sells the canopy
// overhead and breaks up the large open floor.
function buildCanopyShadows() {
  const patches = [];
  const placements = [
    { x: -9, z: -4, scale: 7.5, phase: 0.4 },
    { x: 2, z: -7.5, scale: 9, phase: 1.7 },
    { x: 9.5, z: -2, scale: 6.5, phase: 3.1 },
    { x: -2.5, z: 4.5, scale: 8, phase: 4.6 },
    { x: 5.5, z: 5.8, scale: 7, phase: 2.4 },
    { x: -7, z: 2.5, scale: 6, phase: 5.9 },
  ];
  for (const placement of placements) {
    const patch = new THREE.Mesh(
      new THREE.CircleGeometry(1, 28),
      new THREE.MeshBasicMaterial({
        color: 0x271c10,
        map: smokeTexture,
        transparent: true,
        opacity: 0.16,
        depthWrite: false,
      }),
    );
    patch.rotation.x = -Math.PI / 2;
    patch.scale.set(placement.scale * 1.35, placement.scale, 1);
    patch.position.set(placement.x, 0.082, placement.z);
    patch.userData = placement;
    arenaRoot.add(patch);
    patches.push(patch);
  }
  return patches;
}

// Ground braziers cluttered the arena floor; the only torches now live beside
// the emperor in the imperial box. Keep the API stable for the animation loop.
function buildBraziers() {
  return { flames: [] };
}

// A handful of birds circling high over the bowl.
function buildBirds() {
  const material = new THREE.MeshBasicMaterial({ color: 0x23211f, side: THREE.DoubleSide, fog: false });
  const birds = [];
  for (let index = 0; index < 6; index += 1) {
    const bird = new THREE.Group();
    const wings = [];
    for (const side of [-1, 1]) {
      const wing = new THREE.Mesh(new THREE.PlaneGeometry(0.85, 0.24), material);
      wing.position.x = side * 0.42;
      wing.rotation.x = -Math.PI / 2;
      wing.userData.side = side;
      bird.add(wing);
      wings.push(wing);
    }
    bird.userData = {
      radius: 16 + index * 4.2,
      height: index < 3 ? 18 + index * 1.5 : 26 + (index % 3) * 5,
      speed: (0.05 + (index % 4) * 0.014) * (index % 2 === 0 ? 1 : -1),
      phase: index * 1.7,
      flap: 5.5 + (index % 3) * 1.6,
      wings,
    };
    scene.add(bird);
    birds.push(bird);
  }
  return birds;
}

// Bake low frequency occlusion once. The detail maps still catch moving light.
function shadeSurface(geometry, material, shade) {
  const uv = geometry.attributes.uv;
  const colors = new Float32Array(uv.count * 3);
  for (let i = 0; i < uv.count; i += 1) {
    colors.fill(shade(uv.getX(i), uv.getY(i)), i * 3, i * 3 + 3);
  }
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  material.vertexColors = true;
}

function buildArenaShell() {
  const stoneMaterial = new THREE.MeshPhysicalMaterial({
    color: 0xdad3c2,
    roughness: 0.86,
    metalness: 0.03,
    clearcoat: 0.06,
    map: proceduralTextures.seatStone,
    normalMap: proceduralTextures.seatStoneNormal,
    normalScale: new THREE.Vector2(0.7, 0.7),
    roughnessMap: proceduralTextures.seatStoneRough,
  });
  const darkStoneMaterial = new THREE.MeshStandardMaterial({
    color: 0xb8b0a0,
    roughness: 0.96,
    metalness: 0.02,
    map: proceduralTextures.bowlStone,
    normalMap: proceduralTextures.bowlStoneNormal,
    normalScale: new THREE.Vector2(0.8, 0.8),
    roughnessMap: proceduralTextures.bowlStoneRough,
  });
  const sandMaterial = new THREE.MeshStandardMaterial({
    color: 0xeddbc0,
    map: proceduralTextures.arenaSand,
    normalMap: proceduralTextures.arenaSandNormal,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: proceduralTextures.arenaSandRough,
    roughness: 0.96,
    metalness: 0,
    side: THREE.DoubleSide,
    depthTest: true,
    // depthWrite stays OFF and the material stays opaque: fighter feet dip
    // below the plane during stance/steps, so any depth interaction (writing
    // depth, or drawing after the fighters in the transparent pass) slices
    // their legs at the sand line. The floor must only ever paint over the
    // skydome, which draws first (renderOrder -200), and never over
    // anything else.
    depthWrite: false,
  });
  sandMaterial.name = "singlePlaneSandLookMaterial";

  const arenaFloorGeometry = new THREE.PlaneGeometry(38, 26, 128, 96);
  const floorPositions = arenaFloorGeometry.attributes.position;
  for (let index = 0; index < floorPositions.count; index += 1) {
    const x = floorPositions.getX(index);
    const z = floorPositions.getY(index);
    const edgeFade = 1 - smoothstep(11.4, 13, Math.abs(z));
    const lane = Math.exp(-(z * z) / 10);
    const broad = Math.sin(x * 0.48 + Math.sin(z * 0.22) * 1.8) * 0.009;
    const raked = Math.sin(z * 2.25 + x * 0.28) * 0.007 + Math.sin(z * 4.6 + x * 0.42) * 0.003;
    floorPositions.setZ(index, (broad + raked * (0.42 + lane * 0.58)) * edgeFade);
  }
  // Broad patches of worn sand break up the repeating detail texture.
  shadeSurface(arenaFloorGeometry, sandMaterial, (u, v) => {
    const wear = tileableFbm(u, v, 9, 4, 75);
    const edge = smoothstep(0.30, 0.52, Math.hypot(u - 0.5, v - 0.5));
    return 0.54 + wear * 0.65 - edge * 0.3;
  });
  arenaFloorGeometry.computeVertexNormals();
  const arenaFloor = new THREE.Mesh(arenaFloorGeometry, sandMaterial);
  arenaFloor.name = "singlePlaneSandLookFloor";
  arenaFloor.rotation.x = -Math.PI / 2;
  arenaFloor.position.y = GAME.sandSurfaceY;
  arenaFloor.renderOrder = -100;
  arenaFloor.receiveShadow = true;
  arenaRoot.add(arenaFloor);

  const rearWallSpan = CLEAN_REAR_WALL_SPAN;
  const rearWallStart = CLEAN_REAR_WALL_START;
  const rearCylinderStart = CLEAN_REAR_CYLINDER_START;
  const pureRearBrickWall = true;
  const backWallWidth = 48.0;
  const backWallZ = -9.22;

  const retainingWall = new THREE.Mesh(
    new THREE.BoxGeometry(backWallWidth, 1.8, 0.52),
    new THREE.MeshStandardMaterial({
      color: 0xe3ddcf,
      roughness: 0.92,
      metalness: 0.02,
      map: proceduralTextures.wallStone,
      normalMap: proceduralTextures.wallStoneNormal,
      normalScale: new THREE.Vector2(1.2, 1.2),
      roughnessMap: proceduralTextures.wallStoneRough,
    }),
  );
  retainingWall.position.set(0, 1.02, backWallZ);
  retainingWall.castShadow = true;
  retainingWall.receiveShadow = true;
  if (!USE_CURVED_REAR_ARENA) {
    arenaRoot.add(retainingWall);
  }

  const rearWallMaterial = new THREE.MeshStandardMaterial({
    color: 0xe3ddcf,
    roughness: 0.93,
    metalness: 0.02,
    map: proceduralTextures.wallStone,
    normalMap: proceduralTextures.wallStoneNormal,
    normalScale: new THREE.Vector2(0.9, 0.9),
    roughnessMap: proceduralTextures.wallStoneRough,
    side: THREE.DoubleSide,
  });
  const rearPodiumWall = new THREE.Mesh(
    new THREE.CylinderGeometry(1, 1, 4.5, 96, 1, true, rearCylinderStart, rearWallSpan),
    rearWallMaterial,
  );
  rearPodiumWall.name = "rearPodiumWall";
  rearPodiumWall.scale.set(20.35, 1, 14.05);
  rearPodiumWall.position.y = 2.38;
  rearPodiumWall.castShadow = true;
  rearPodiumWall.receiveShadow = true;
  if (!pureRearBrickWall) {
    arenaRoot.add(rearPodiumWall);
  }

  const rearWallCap = new THREE.Mesh(
    new THREE.CylinderGeometry(1, 1, 0.42, 96, 1, true, rearCylinderStart, rearWallSpan),
    darkStoneMaterial,
  );
  rearWallCap.name = "rearPodiumWallCap";
  rearWallCap.scale.set(20.62, 1, 14.28);
  rearWallCap.position.y = 4.76;
  rearWallCap.castShadow = true;
  rearWallCap.receiveShadow = true;
  if (!pureRearBrickWall) {
    arenaRoot.add(rearWallCap);
  }

  const rearWallBaseShadow = new THREE.Mesh(
    new THREE.RingGeometry(0.94, 1.02, 96, 1, rearWallStart, rearWallSpan),
    new THREE.MeshBasicMaterial({
      color: 0x2d241b,
      map: smokeTexture,
      transparent: true,
      opacity: 0.18,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  rearWallBaseShadow.name = "rearPodiumWallBaseShadow";
  rearWallBaseShadow.rotation.x = -Math.PI / 2;
  rearWallBaseShadow.scale.set(20.0, 14.0, 1);
  rearWallBaseShadow.position.y = 0.11;
  if (!pureRearBrickWall) {
    arenaRoot.add(rearWallBaseShadow);
  }

  const rearArenaWallMaterial = new THREE.MeshStandardMaterial({
    color: 0xc3bcad,
    roughness: 0.94,
    metalness: 0.015,
    map: proceduralTextures.wallStone,
    normalMap: proceduralTextures.wallStoneNormal,
    normalScale: new THREE.Vector2(1.1, 1.1),
    roughnessMap: proceduralTextures.wallStoneRough,
    side: THREE.DoubleSide,
  });
  const regularWallBottomY = 0.12;
  const regularWallHeight = 5.46 * REGULAR_WALL_HEIGHT_SCALE;
  const regularWallTopY = regularWallBottomY + regularWallHeight;
  const rearArenaWall = new THREE.Mesh(
    new THREE.CylinderGeometry(1, 1, regularWallHeight, 160, 32, true, rearCylinderStart, rearWallSpan),
    rearArenaWallMaterial,
  );
  shadeSurface(rearArenaWall.geometry, rearArenaWallMaterial, (u, v) => {
    const dust = tileableFbm(u, v, 12, 3, 17);
    const recess = smoothstep(0, 0.18, v) * (1 - smoothstep(0.88, 1, v));
    return (0.39 + 0.61 * recess) * (0.56 + dust * 0.65);
  });
  rearArenaWall.name = "rearArenaFighterBackWall";
  rearArenaWall.scale.set(18.8, 1, 12.8);
  rearArenaWall.position.y = regularWallBottomY + regularWallHeight * 0.5;
  rearArenaWall.castShadow = true;
  rearArenaWall.receiveShadow = true;
  if (USE_CURVED_REAR_ARENA) {
    arenaRoot.add(rearArenaWall);
  }

  const rearArenaWallCap = new THREE.Mesh(
    new THREE.CylinderGeometry(1, 1, 0.3, 96, 1, true, rearCylinderStart, rearWallSpan),
    darkStoneMaterial,
  );
  rearArenaWallCap.name = "rearArenaFighterBackWallCap";
  rearArenaWallCap.scale.set(19.12, 1, 13.08);
  rearArenaWallCap.position.y = regularWallTopY + 0.1;
  rearArenaWallCap.castShadow = true;
  rearArenaWallCap.receiveShadow = true;
  if (USE_CURVED_REAR_ARENA) {
    arenaRoot.add(rearArenaWallCap);
  }

  const continuousBackWall = new THREE.Mesh(
    new THREE.BoxGeometry(backWallWidth, 5.395, 0.58),
    rearArenaWallMaterial,
  );
  continuousBackWall.name = "continuousCurvedBackWall";
  continuousBackWall.position.set(0, 2.8025, backWallZ - 0.08);
  continuousBackWall.castShadow = true;
  continuousBackWall.receiveShadow = true;
  if (!USE_CURVED_REAR_ARENA) {
    arenaRoot.add(continuousBackWall);
  }

  const continuousBackWallCap = new THREE.Mesh(
    new THREE.BoxGeometry(54.6, 0.26, 0.58),
    darkStoneMaterial,
  );
  continuousBackWallCap.name = "continuousHorizontalBackWallCap";
  continuousBackWallCap.position.set(0, 5.625, -9.35);
  continuousBackWallCap.castShadow = true;
  continuousBackWallCap.receiveShadow = true;
  if (!pureRearBrickWall) {
    arenaRoot.add(continuousBackWallCap);
  }

  const upperGalleryMaterial = new THREE.MeshStandardMaterial({
    color: 0xe4ddcd,
    roughness: 0.9,
    metalness: 0.01,
    map: proceduralTextures.wallStone,
    normalMap: proceduralTextures.wallStoneNormal,
    normalScale: new THREE.Vector2(0.36, 0.36),
    roughnessMap: proceduralTextures.wallStoneRough,
  });
  const upperGalleryShadowMaterial = new THREE.MeshStandardMaterial({
    color: 0x8f866f,
    roughness: 0.94,
    metalness: 0.015,
    map: proceduralTextures.bowlStone,
    normalMap: proceduralTextures.bowlStoneNormal,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughnessMap: proceduralTextures.bowlStoneRough,
  });
  const continuousBackWallUpperLedge = new THREE.Mesh(
    new THREE.BoxGeometry(55.2, 0.28, 0.68),
    upperGalleryShadowMaterial,
  );
  continuousBackWallUpperLedge.name = "continuousHorizontalBackWallUpperLedge";
  continuousBackWallUpperLedge.position.set(0, 5.92, -9.42);
  continuousBackWallUpperLedge.castShadow = true;
  continuousBackWallUpperLedge.receiveShadow = true;
  if (!pureRearBrickWall) {
    arenaRoot.add(continuousBackWallUpperLedge);
  }

  const continuousBackWallUpperGallery = new THREE.Mesh(
    new THREE.BoxGeometry(55, 1.05, 0.5),
    upperGalleryMaterial,
  );
  continuousBackWallUpperGallery.name = "continuousHorizontalBackWallUpperGallery";
  continuousBackWallUpperGallery.position.set(0, 6.48, -9.48);
  continuousBackWallUpperGallery.castShadow = true;
  continuousBackWallUpperGallery.receiveShadow = true;
  if (!pureRearBrickWall) {
    arenaRoot.add(continuousBackWallUpperGallery);
  }

  const continuousBackWallUpperCap = new THREE.Mesh(
    new THREE.BoxGeometry(55.5, 0.18, 0.58),
    upperGalleryShadowMaterial,
  );
  continuousBackWallUpperCap.name = "continuousHorizontalBackWallUpperCap";
  continuousBackWallUpperCap.position.set(0, 7.12, -9.47);
  continuousBackWallUpperCap.castShadow = true;
  continuousBackWallUpperCap.receiveShadow = true;
  if (!pureRearBrickWall) {
    arenaRoot.add(continuousBackWallUpperCap);
  }

  // Reference-style wall crown: a rounded pale coping rail lying along the top
  // of the brick wall, with a recessed parapet band behind it before the crowd
  // terraces (the "cap torus + tier front" look from the Ludus Magnus ref).
  const backWallCoping = new THREE.Mesh(
    new THREE.CylinderGeometry(0.3, 0.3, backWallWidth + 0.9, 14),
    stoneMaterial,
  );
  backWallCoping.name = "backWallCopingRail";
  backWallCoping.rotation.z = Math.PI / 2;
  backWallCoping.position.set(0, 5.6, backWallZ - 0.08);
  backWallCoping.castShadow = true;
  backWallCoping.receiveShadow = true;
  if (!USE_CURVED_REAR_ARENA) {
    arenaRoot.add(backWallCoping);
  }

  const backWallParapetBand = new THREE.Mesh(
    new THREE.BoxGeometry(backWallWidth, 0.95, 0.5),
    upperGalleryMaterial,
  );
  backWallParapetBand.name = "backWallParapetBand";
  backWallParapetBand.position.set(0, 6.32, backWallZ - 0.72);
  backWallParapetBand.castShadow = true;
  backWallParapetBand.receiveShadow = true;
  if (!USE_CURVED_REAR_ARENA) {
    arenaRoot.add(backWallParapetBand);
  }

  const backWallParapetCap = new THREE.Mesh(
    new THREE.BoxGeometry(backWallWidth + 0.5, 0.16, 0.62),
    upperGalleryShadowMaterial,
  );
  backWallParapetCap.name = "backWallParapetCap";
  backWallParapetCap.position.set(0, 6.87, backWallZ - 0.72);
  backWallParapetCap.castShadow = true;
  backWallParapetCap.receiveShadow = true;
  if (!USE_CURVED_REAR_ARENA) {
    arenaRoot.add(backWallParapetCap);
  }

  const galleryApronMaterial = new THREE.MeshStandardMaterial({
    color: 0xd8d0c1,
    roughness: 0.92,
    metalness: 0.012,
    map: proceduralTextures.wallStone,
    normalMap: proceduralTextures.wallStoneNormal,
    normalScale: new THREE.Vector2(0.48, 0.48),
    roughnessMap: proceduralTextures.wallStoneRough,
    side: THREE.DoubleSide,
  });
  const galleryCourseMaterial = new THREE.MeshStandardMaterial({
    color: 0xaaa18f,
    roughness: 0.95,
    metalness: 0.015,
    map: proceduralTextures.bowlStone,
    normalMap: proceduralTextures.bowlStoneNormal,
    normalScale: new THREE.Vector2(0.32, 0.32),
    side: THREE.DoubleSide,
  });

  // "Banner wall": the differentiated balcony wall sitting above the regular
  // fighter-facing wall. All of its vertical measurements scale from the
  // regular wall top so the two architectural storeys remain joined.
  const bannerWallBaseY = regularWallTopY;
  const curvedBackWallParapetBase = new THREE.Mesh(
    new THREE.CylinderGeometry(1, 1, 0.28 * BANNER_WALL_HEIGHT_SCALE, 128, 1, true, rearCylinderStart, rearWallSpan),
    galleryCourseMaterial,
  );
  curvedBackWallParapetBase.name = "curvedBackWallGalleryBase";
  curvedBackWallParapetBase.scale.set(19.34, 1, 13.18);
  curvedBackWallParapetBase.position.y = bannerWallBaseY + 0.14 * BANNER_WALL_HEIGHT_SCALE;
  curvedBackWallParapetBase.castShadow = true;
  curvedBackWallParapetBase.receiveShadow = true;

  const curvedBackWallParapet = new THREE.Mesh(
    new THREE.CylinderGeometry(1, 1, 1.18 * BANNER_WALL_HEIGHT_SCALE, 128, 1, true, rearCylinderStart, rearWallSpan),
    galleryApronMaterial,
  );
  curvedBackWallParapet.name = "curvedBackWallParapet";
  curvedBackWallParapet.scale.set(19.16, 1, 13.02);
  curvedBackWallParapet.position.y = bannerWallBaseY + 0.69 * BANNER_WALL_HEIGHT_SCALE;
  curvedBackWallParapet.castShadow = true;
  curvedBackWallParapet.receiveShadow = true;

  const curvedBackWallParapetCourse = new THREE.Mesh(
    new THREE.CylinderGeometry(1, 1, 0.1 * BANNER_WALL_HEIGHT_SCALE, 128, 1, true, rearCylinderStart, rearWallSpan),
    galleryCourseMaterial,
  );
  curvedBackWallParapetCourse.name = "curvedBackWallGalleryCourse";
  curvedBackWallParapetCourse.scale.set(19.25, 1, 13.1);
  curvedBackWallParapetCourse.position.y = bannerWallBaseY + 0.74 * BANNER_WALL_HEIGHT_SCALE;
  curvedBackWallParapetCourse.castShadow = true;
  curvedBackWallParapetCourse.receiveShadow = true;

  const curvedBackWallParapetCap = new THREE.Mesh(
    new THREE.CylinderGeometry(1, 1, 0.24 * BANNER_WALL_HEIGHT_SCALE, 128, 1, true, rearCylinderStart, rearWallSpan),
    galleryCourseMaterial,
  );
  curvedBackWallParapetCap.name = "curvedBackWallParapetCap";
  curvedBackWallParapetCap.scale.set(19.42, 1, 13.25);
  curvedBackWallParapetCap.position.y = bannerWallBaseY + 1.38 * BANNER_WALL_HEIGHT_SCALE;
  curvedBackWallParapetCap.castShadow = true;
  curvedBackWallParapetCap.receiveShadow = true;

  const curvedBackWallGalleryWalk = new THREE.Mesh(
    new THREE.RingGeometry(0.965, 1.018, 128, 1, rearWallStart, rearWallSpan),
    galleryApronMaterial,
  );
  curvedBackWallGalleryWalk.name = "curvedBackWallGalleryWalk";
  curvedBackWallGalleryWalk.rotation.x = -Math.PI / 2;
  curvedBackWallGalleryWalk.scale.set(19.2, 13.08, 1);
  curvedBackWallGalleryWalk.position.y = bannerWallBaseY + 1.51 * BANNER_WALL_HEIGHT_SCALE;
  curvedBackWallGalleryWalk.receiveShadow = true;

  if (USE_CURVED_REAR_ARENA) {
    arenaRoot.add(
      curvedBackWallParapetBase,
      curvedBackWallParapet,
      curvedBackWallParapetCourse,
      curvedBackWallParapetCap,
      curvedBackWallGalleryWalk,
    );
  }

  const rearWallDetailMaterial = new THREE.MeshStandardMaterial({
    color: 0xb8ae9c,
    roughness: 0.93,
    metalness: 0.015,
    map: proceduralTextures.propStone,
    normalMap: proceduralTextures.propStoneNormal,
    normalScale: new THREE.Vector2(0.42, 0.42),
  });
  const rearWallStainMaterial = new THREE.MeshBasicMaterial({
    color: 0x4a3b2d,
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const detailFrontZ = -9.05;

  const backWallCoursePositions = [
    { y: 1.0, width: 54.4, height: 0.13, depth: 0.24 },
    { y: 2.68, width: 53.8, height: 0.09, depth: 0.18 },
    { y: 4.34, width: 54.2, height: 0.11, depth: 0.2 },
    { y: 5.28, width: 54.8, height: 0.16, depth: 0.26 },
    { y: 6.0, width: 55.2, height: 0.14, depth: 0.24 },
    { y: 6.96, width: 55.2, height: 0.13, depth: 0.22 },
  ];
  for (const course of backWallCoursePositions) {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(course.width, course.height, course.depth),
      rearWallDetailMaterial,
    );
    mesh.name = "continuousBackWallStoneCourse";
    mesh.position.set(0, course.y, detailFrontZ);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    if (!pureRearBrickWall) {
      arenaRoot.add(mesh);
    }
  }

  const rearWallStains = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), rearWallStainMaterial, 42);
  for (let index = 0; index < rearWallStains.count; index += 1) {
    const x = -25 + ((index * 7.13) % 50);
    const y = 0.92 + ((index * 1.37) % 5.75);
    const w = 0.45 + ((index * 17) % 9) * 0.09;
    const h = 0.28 + ((index * 11) % 8) * 0.08;
    tempQuaternion.setFromEuler(new THREE.Euler(0, 0, ((index % 5) - 2) * 0.03));
    tempMatrix.compose(new THREE.Vector3(x, y, -9.025), tempQuaternion, tempScale.set(w, h, 1));
    rearWallStains.setMatrixAt(index, tempMatrix);
  }
  rearWallStains.instanceMatrix.needsUpdate = true;
  if (!pureRearBrickWall) {
    arenaRoot.add(rearWallStains);
  }

  const continuousBackWallBaseShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(54, 1.2),
    new THREE.MeshBasicMaterial({
      color: 0x2d241b,
      map: smokeTexture,
      transparent: true,
      opacity: 0.12,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  continuousBackWallBaseShadow.name = "continuousHorizontalBackWallBaseShadow";
  continuousBackWallBaseShadow.rotation.x = -Math.PI / 2;
  continuousBackWallBaseShadow.position.set(0, 0.12, -9.08);
  if (!pureRearBrickWall) {
    arenaRoot.add(continuousBackWallBaseShadow);
  }

  const jointMaterial = new THREE.MeshStandardMaterial({
    color: 0xc7bba8,
    roughness: 1,
    metalness: 0.01,
  });
  const brickJoints = new THREE.InstancedMesh(new THREE.BoxGeometry(0.72, 0.032, 0.045), jointMaterial, 800);
  let jointIndex = 0;
  const masonryBands = [
    { radiusX: 19.82, radiusZ: 13.72, yStart: 0.45, yStep: 0.36, rows: 5, segments: 112 },
    { radiusX: 20.26, radiusZ: 14.1, yStart: 1.95, yStep: 0.48, rows: 3, segments: 96 },
  ];

  for (const band of masonryBands) {
    for (let row = 0; row < band.rows; row += 1) {
      const y = band.yStart + row * band.yStep;
      const offset = row % 2 === 0 ? 0 : 0.5;
      for (let segment = 0; segment < band.segments; segment += 1) {
        const angle = ((segment + offset) / band.segments) * Math.PI * 2;
        if (!isInRearCleanWall(angle)) {
          continue;
        }
        const position = ellipsePoint(band.radiusX, band.radiusZ, angle, y);
        const tangent = ellipseTangent(band.radiusX, band.radiusZ, angle);
        const yaw = Math.atan2(tangent.x, tangent.z);
        const scaleX = 0.82 + ((segment + row) % 3) * 0.16;
        tempQuaternion.setFromEuler(new THREE.Euler(0, yaw, 0));
        tempScale.set(scaleX, 1, 1);
        tempMatrix.compose(position, tempQuaternion, tempScale);
        brickJoints.setMatrixAt(jointIndex, tempMatrix);
        jointIndex += 1;
        if (jointIndex >= brickJoints.count) {
          break;
        }
      }
      if (jointIndex >= brickJoints.count) {
        break;
      }
    }
    if (jointIndex >= brickJoints.count) {
      break;
    }
  }

  // String-course: continuous proud band at wall top (y≈1.85), ~120 segments
  const courseSegments = 120;
  const courseRX = 19.9;
  const courseRZ = 13.8;
  const courseY = 1.85;
  for (let seg = 0; seg < courseSegments; seg += 1) {
    const angle = (seg / courseSegments) * Math.PI * 2;
    if (!isInRearCleanWall(angle) || pureRearBrickWall) {
      continue;
    }
    const position = ellipsePoint(courseRX, courseRZ, angle, courseY);
    const tangent = ellipseTangent(courseRX, courseRZ, angle);
    const yaw = Math.atan2(tangent.x, tangent.z);
    tempQuaternion.setFromEuler(new THREE.Euler(0, yaw, 0));
    tempScale.set(1.12, 2.8, 2.2);
    tempMatrix.compose(position, tempQuaternion, tempScale);
    brickJoints.setMatrixAt(jointIndex, tempMatrix);
    jointIndex += 1;
    if (jointIndex >= brickJoints.count) {
      break;
    }
  }

  // Bronze shield frieze riding the cornice ring, one every ~2 wall
  // segments, skipping the front lane (item 5). ~1 in 5 shields painted dark
  // red or blue via setColorAt for a little heraldic variety.
  {
    const friezeMaterial = new THREE.MeshStandardMaterial({
      color: 0xac7a3c,
      roughness: 0.46,
      metalness: 0.8,
    });
    const friezeRX = 19.95;
    const friezeRZ = 13.85;
    const friezeY = 2.0;
    // keep painted shields bright enough to survive the warm grade, the
    // original 0x6b1f18/0x1f3a6b read as black holes among the crowd
    const darkAccents = [0xa8402a, 0x5d76a8];

    const friezeCandidates = [];
    for (let seg = 0; seg < courseSegments; seg += 2) {
      const angle = (seg / courseSegments) * Math.PI * 2;
      if (!isInRearCleanWall(angle) || pureRearBrickWall) {
        continue;
      }
      friezeCandidates.push(angle);
    }

    const friezeShields = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.32, 0.32, 0.06, 16),
      friezeMaterial,
      friezeCandidates.length,
    );
    const friezeBosses = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.09, 8, 8),
      friezeMaterial,
      friezeCandidates.length,
    );
    friezeShields.castShadow = true;
    friezeBosses.castShadow = true;

    for (let i = 0; i < friezeCandidates.length; i += 1) {
      const angle = friezeCandidates[i];
      const position = ellipsePoint(friezeRX, friezeRZ, angle, friezeY);
      const tangent = ellipseTangent(friezeRX, friezeRZ, angle);
      const yaw = Math.atan2(tangent.x, tangent.z);
      const outward = position.clone().setY(0).normalize();

      // mount flush against the cornice, facing the arena interior
      tempQuaternion.setFromEuler(new THREE.Euler(Math.PI / 2, yaw, 0));
      tempMatrix.compose(position, tempQuaternion, tempScale.set(1, 1, 1));
      friezeShields.setMatrixAt(i, tempMatrix);

      const bossPos = position.clone().addScaledVector(outward, -0.04);
      tempMatrix.compose(bossPos, tempQuaternion, tempScale.set(1, 1, 1));
      friezeBosses.setMatrixAt(i, tempMatrix);

      if (i % 5 === 0) {
        tempColor.setHex(darkAccents[(i / 5) % darkAccents.length]);
      } else {
        tempColor.setHex(0xac7a3c);
        tempColor.offsetHSL((Math.random() - 0.5) * 0.04, (Math.random() - 0.5) * 0.12, (Math.random() - 0.5) * 0.12);
      }
      friezeShields.setColorAt(i, tempColor);
      friezeBosses.setColorAt(i, tempColor);
    }

    friezeShields.instanceMatrix.needsUpdate = true;
    friezeBosses.instanceMatrix.needsUpdate = true;
    if (friezeShields.instanceColor) {
      friezeShields.instanceColor.needsUpdate = true;
    }
    if (friezeBosses.instanceColor) {
      friezeBosses.instanceColor.needsUpdate = true;
    }
    arenaRoot.add(friezeShields, friezeBosses);
  }

  // Dentil row: small blocks just below the string-course (~120 segments)
  const dentilSegments = 120;
  const dentilRX = 19.88;
  const dentilRZ = 13.78;
  const dentilY = 1.72;
  for (let seg = 0; seg < dentilSegments; seg += 1) {
    const angle = (seg / dentilSegments) * Math.PI * 2;
    if (!isInRearCleanWall(angle) || pureRearBrickWall) {
      continue;
    }
    if (seg % 2 === 0) {
      continue;
    }
    const position = ellipsePoint(dentilRX, dentilRZ, angle, dentilY);
    const tangent = ellipseTangent(dentilRX, dentilRZ, angle);
    const yaw = Math.atan2(tangent.x, tangent.z);
    tempQuaternion.setFromEuler(new THREE.Euler(0, yaw, 0));
    tempScale.set(0.62, 1.6, 1.8);
    tempMatrix.compose(position, tempQuaternion, tempScale);
    brickJoints.setMatrixAt(jointIndex, tempMatrix);
    jointIndex += 1;
    if (jointIndex >= brickJoints.count) {
      break;
    }
  }

  brickJoints.count = jointIndex;
  brickJoints.instanceMatrix.needsUpdate = true;
  brickJoints.receiveShadow = true;
  arenaRoot.add(brickJoints);

  // Retaining-wall pilasters + recessed plaques (item 3): evenly spaced
  // vertical pilaster faces every ~9°, skipping the front lane and the three
  // hero-gate angles, plus small recessed plaques between alternating pairs.
  {
    const pilasterMaterial = new THREE.MeshStandardMaterial({
      color: 0xd2c9b8,
      roughness: 0.9,
      metalness: 0.02,
    });
    const plaqueMaterial = new THREE.MeshStandardMaterial({
      color: 0xbfb4a1,
      roughness: 0.95,
      metalness: 0.01,
    });
    const gateAngles = [-Math.PI * 0.2, -Math.PI * 0.8, -Math.PI * 0.5];
    const gateAvoidWidth = 0.06 * Math.PI;
    const pilasterSegments = 40; // 360 / 40 = 9° spacing
    const wallRX = 19.7;
    const wallRZ = 13.6;
    const wallY = 1.02;
    const pilasterRX = wallRX - 0.15;
    const pilasterRZ = wallRZ - 0.13;
    const plaqueRX = wallRX - 0.04;
    const plaqueRZ = wallRZ - 0.03;

    const pilasterCandidates = [];
    for (let seg = 0; seg < pilasterSegments; seg += 1) {
      const angle = (seg / pilasterSegments) * Math.PI * 2;
      if (!isInRearCleanWall(angle) || pureRearBrickWall) {
        continue;
      }
      if (gateAngles.some((gateAngle) => isInAngularGap(angle, gateAngle, gateAvoidWidth))) {
        continue;
      }
      pilasterCandidates.push(angle);
    }

    const pilasters = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.32, 1.74, 0.14),
      pilasterMaterial,
      pilasterCandidates.length,
    );
    const plaques = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.66, 0.5, 0.05),
      plaqueMaterial,
      Math.max(pilasterCandidates.length - 1, 0),
    );
    pilasters.castShadow = true;
    pilasters.receiveShadow = true;
    plaques.receiveShadow = true;

    let plaqueIndex = 0;
    for (let i = 0; i < pilasterCandidates.length; i += 1) {
      const angle = pilasterCandidates[i];
      const position = ellipsePoint(pilasterRX, pilasterRZ, angle, wallY);
      const tangent = ellipseTangent(pilasterRX, pilasterRZ, angle);
      const yaw = Math.atan2(tangent.x, tangent.z);
      tempQuaternion.setFromEuler(new THREE.Euler(0, yaw, 0));
      tempMatrix.compose(position, tempQuaternion, tempScale.set(1, 1, 1));
      pilasters.setMatrixAt(i, tempMatrix);
      tempColor.setHex(0xffffff);
      tempColor.offsetHSL(0, 0, (Math.random() - 0.5) * 0.05);
      pilasters.setColorAt(i, tempColor);

      // plaque centered between this pilaster and the next survivor, every
      // other gap so they don't crowd the wall
      if (i % 2 === 0 && i + 1 < pilasterCandidates.length) {
        const nextAngle = pilasterCandidates[i + 1];
        const midAngle = (angle + nextAngle) * 0.5;
        const plaquePos = ellipsePoint(plaqueRX, plaqueRZ, midAngle, wallY);
        const plaqueTangent = ellipseTangent(plaqueRX, plaqueRZ, midAngle);
        const plaqueYaw = Math.atan2(plaqueTangent.x, plaqueTangent.z);
        tempQuaternion.setFromEuler(new THREE.Euler(0, plaqueYaw, 0));
        tempMatrix.compose(plaquePos, tempQuaternion, tempScale.set(1, 1, 1));
        plaques.setMatrixAt(plaqueIndex, tempMatrix);
        tempColor.setHex(0xffffff);
        tempColor.offsetHSL(0, 0, (Math.random() - 0.5) * 0.06);
        plaques.setColorAt(plaqueIndex, tempColor);
        plaqueIndex += 1;
      }
    }
    pilasters.count = pilasterCandidates.length;
    plaques.count = plaqueIndex;
    pilasters.instanceMatrix.needsUpdate = true;
    plaques.instanceMatrix.needsUpdate = true;
    if (pilasters.instanceColor) {
      pilasters.instanceColor.needsUpdate = true;
    }
    if (plaques.instanceColor) {
      plaques.instanceColor.needsUpdate = true;
    }
    arenaRoot.add(pilasters, plaques);
  }

  const bowlLayers = [
    {
      y: 4.2,
      height: 6.2,
      radiusX: 31.5,
      radiusZ: 23.5,
      material: new THREE.MeshPhysicalMaterial({
        color: 0xb9b1a2,
        roughness: 0.84,
        metalness: 0.03,
        clearcoat: 0.04,
        map: proceduralTextures.bowlStone,
        normalMap: proceduralTextures.bowlStoneNormal,
        normalScale: new THREE.Vector2(0.85, 0.85),
        roughnessMap: proceduralTextures.bowlStoneRough,
      }),
    },
    {
      y: 8.9,
      height: 4.9,
      radiusX: 29.9,
      radiusZ: 22.1,
      material: new THREE.MeshStandardMaterial({
        color: 0x9c9789,
        roughness: 0.9,
        metalness: 0.02,
        map: proceduralTextures.bowlStone,
        normalMap: proceduralTextures.bowlStoneNormal,
        normalScale: new THREE.Vector2(0.85, 0.85),
        roughnessMap: proceduralTextures.bowlStoneRough,
      }),
    },
    { y: 12.4, height: 3.2, radiusX: 28.1, radiusZ: 20.8, material: darkStoneMaterial },
  ];

  for (const layer of bowlLayers) {
    const mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(
        1,
        1,
        layer.height,
        128,
        1,
        true,
        CLEAN_REAR_CYLINDER_START,
        CLEAN_REAR_WALL_SPAN,
      ),
      layer.material,
    );
    mesh.scale.set(layer.radiusX, 1, layer.radiusZ);
    mesh.position.y = layer.y;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    arenaRoot.add(mesh);
  }

  // Cornice courses at the tier seams so the bowl reads as stacked storeys with
  // distinct tiers instead of one stamped slab, each casts a strong horizontal
  // shadow line. Crowd terrace rows sit between these lines.
  const tierCornices = [
    { y: 7.35, radiusX: 31.9, radiusZ: 23.9, height: 0.55 },
    { y: 11.45, radiusX: 30.3, radiusZ: 22.5, height: 0.5 },
    { y: 14.1, radiusX: 28.5, radiusZ: 21.2, height: 0.62 },
  ];
  for (const cornice of tierCornices) {
    const ring = new THREE.Mesh(
      new THREE.CylinderGeometry(1, 1, cornice.height, 128, 1, true, CLEAN_REAR_CYLINDER_START, CLEAN_REAR_WALL_SPAN),
      darkStoneMaterial,
    );
    ring.scale.set(cornice.radiusX, 1, cornice.radiusZ);
    ring.position.y = cornice.y;
    ring.castShadow = true;
    ring.receiveShadow = true;
    arenaRoot.add(ring);
  }

  // Weathering: scattered darker stained / missing blocks on the bowl faces so
  // the tiers stop reading as one uniform stamp; front lane skipped.
  {
    const stainMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.98,
      metalness: 0,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
    });
    const stainRings = [
      { radiusX: 31.4, radiusZ: 23.4, yLo: 2.0, yHi: 6.8, count: 34 },
      { radiusX: 29.8, radiusZ: 22.0, yLo: 7.2, yHi: 10.9, count: 26 },
    ];
    const stainTotal = stainRings.reduce((sum, r) => sum + r.count, 0);
    const stains = new THREE.InstancedMesh(new THREE.PlaneGeometry(1.1, 1.4), stainMaterial, stainTotal);
    let stainIndex = 0;
    for (const ring of stainRings) {
      for (let i = 0; i < ring.count; i += 1) {
        const angle = Math.random() * Math.PI * 2;
        if (!isInRearCleanWall(angle)) {
          continue;
        }
        const y = ring.yLo + Math.random() * (ring.yHi - ring.yLo);
        const position = ellipsePoint(ring.radiusX, ring.radiusZ, angle, y);
        const yaw = inwardYaw(position);
        tempQuaternion.setFromEuler(new THREE.Euler(0, yaw, 0));
        tempScale.set(0.6 + Math.random() * 1.1, 0.6 + Math.random() * 1.3, 1);
        tempMatrix.compose(position, tempQuaternion, tempScale);
        stains.setMatrixAt(stainIndex, tempMatrix);
        const dark = 0.28 + Math.random() * 0.34;
        tempColor.setRGB(dark * 0.42, dark * 0.36, dark * 0.3);
        stains.setColorAt(stainIndex, tempColor);
        stainIndex += 1;
      }
    }
    stains.count = stainIndex;
    stains.instanceMatrix.needsUpdate = true;
    if (stains.instanceColor) {
      stains.instanceColor.needsUpdate = true;
    }
    arenaRoot.add(stains);
  }

  // Continuous concrete stair terraces: long stepped rings (riser + tread)
  // instead of the old per-segment seat blocks, so the bowl reads as real
  // coliseum stairs. Row heights match the old seat-block tops exactly, so
  // the crowd keeps sitting on the treads. Same front clear lane as before.
  const stairRows = 16;
  const stairSegments = 192;
  const stairArcStart = CLEAN_REAR_WALL_START;
  const stairArcLength = CLEAN_REAR_WALL_SPAN;
  const stairPositions = [];
  const stairUvs = [];
  const stairColors = [];
  const stairIndices = [];
  const stairColor = new THREE.Color();

  // One quad strip per surface (riser = vertical face, tread = walking
  // surface). Strips share ring vertices for smooth shading around the bowl
  // but not with each other, keeping the step edge crisp.
  const pushStairStrip = (row, innerA, innerB, innerY, outerA, outerB, outerY, vLo, vHi) => {
    const base = stairPositions.length / 3;
    for (let i = 0; i <= stairSegments; i += 1) {
      const angle = stairArcStart + (i / stairSegments) * stairArcLength;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const u = (i / stairSegments) * 64;
      stairPositions.push(cos * innerA, innerY, sin * innerB, cos * outerA, outerY, sin * outerB);
      stairUvs.push(u, vLo, u, vHi);
      // per-course tonal wear so the tiers stop reading as one flat slab
      const wear = ((row % 3) - 1) * 0.022 + (((i * 7 + row * 13) % 5) - 2) * 0.012;
      stairColor.setHex(0xffffff).offsetHSL(0, 0, wear);
      stairColors.push(stairColor.r, stairColor.g, stairColor.b, stairColor.r, stairColor.g, stairColor.b);
    }
    for (let i = 0; i < stairSegments; i += 1) {
      const a = base + i * 2;
      const b = base + i * 2 + 1;
      const c = base + i * 2 + 2;
      const d = base + i * 2 + 3;
      stairIndices.push(a, c, b, b, c, d);
    }
  };

  for (let row = 0; row < stairRows; row += 1) {
    // Lower terrace steps sit in front of the plain fighter wall from this
    // camera and read like stray side stairs. Keep stair geometry only above
    // the wall where the crowd begins.
    if (row < 8) {
      continue;
    }
    const innerA = 20.03 + row * 0.78;
    const innerB = 13.43 + row * 0.68;
    const treadY = 0.95 + row * 0.63;
    const riserY = treadY - 0.63;
    pushStairStrip(row, innerA, innerB, riserY, innerA, innerB, treadY, 0, 0.44);
    pushStairStrip(row, innerA, innerB, treadY, innerA + 0.78, innerB + 0.68, treadY, 0.44, 1.1);
  }

  const stairGeometry = new THREE.BufferGeometry();
  stairGeometry.setAttribute("position", new THREE.Float32BufferAttribute(stairPositions, 3));
  stairGeometry.setAttribute("uv", new THREE.Float32BufferAttribute(stairUvs, 2));
  stairGeometry.setAttribute("color", new THREE.Float32BufferAttribute(stairColors, 3));
  stairGeometry.setIndex(stairIndices);
  stairGeometry.computeVertexNormals();

  const stairMaterial = stoneMaterial.clone();
  stairMaterial.vertexColors = true;
  const seats = new THREE.Mesh(stairGeometry, stairMaterial);
  seats.name = "terraceStairs";
  seats.castShadow = true;
  seats.receiveShadow = true;
  arenaRoot.add(seats);

  return { arenaFloor, retainingWall, rearPodiumWall, rearWallCap, seats, brickJoints };

}

function buildArchRow({ count, radiusX, radiusZ, y, postHeight, archWidth, depth }) {
  const postMaterial = new THREE.MeshStandardMaterial({
    color: 0xb8b0a1,
    roughness: 0.92,
    metalness: 0.02,
    map: proceduralTextures.propStone,
    normalMap: proceduralTextures.propStoneNormal,
    normalScale: new THREE.Vector2(0.7, 0.7),
  });
  const statueMaterial = new THREE.MeshStandardMaterial({
    color: 0xd4d0c4,
    roughness: 0.88,
    metalness: 0.02,
  });
  // warmed from 0x1d130c/0.62 so the filled niches read as occupied shadow,
  // not an inky void, now that every surviving opening gets a filler
  const shadowMaterial = new THREE.MeshBasicMaterial({
    color: 0x241811,
    transparent: true,
    opacity: 0.66,
    side: THREE.DoubleSide,
  });
  const bronzeMaterial = new THREE.MeshStandardMaterial({
    color: 0xac7a3c,
    roughness: 0.48,
    metalness: 0.78,
  });
  const ceramicMaterial = new THREE.MeshStandardMaterial({
    color: 0xcfc6b6,
    roughness: 0.82,
    metalness: 0.03,
  });

  const posts = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.42, postHeight, depth),
    postMaterial,
    count * 2,
  );
  // semicircular arches spanning each opening instead of flat lintels
  const arches = new THREE.InstancedMesh(
    new THREE.TorusGeometry(archWidth * 0.36, 0.17, 8, 14, Math.PI),
    postMaterial,
    count,
  );
  const shadows = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(archWidth * 0.78, postHeight * 0.74),
    shadowMaterial,
    count,
  );
  // every surviving opening now gets a filler, cycling statue / bronze
  // shield / urn by index % 3, allocation bumped from ceil(count/6) to
  // ceil(count/3) to cover the wider statue share
  const statueBodies = new THREE.InstancedMesh(
    new THREE.CapsuleGeometry(0.22, 0.95, 4, 8),
    statueMaterial,
    Math.ceil(count / 3) + 2,
  );
  const statueHeads = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.15, 8, 8),
    statueMaterial,
    Math.ceil(count / 3) + 2,
  );
  // bronze wall shields fill the second third of openings
  const wallShields = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.34, 0.34, 0.05, 16),
    bronzeMaterial,
    Math.ceil(count / 3) + 2,
  );
  // pale ceramic urns fill the final third of openings
  const urns = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.12, 0.18, 0.5, 10),
    ceramicMaterial,
    Math.ceil(count / 3) + 2,
  );
  // carved relief: keystones + sills per opening, capitals + bases per post
  // (≤4 new instanced families, reusing postMaterial with subtle per-instance
  // HSL variance so the arcade reads as one carved facade)
  const keystones = new THREE.InstancedMesh(
    new THREE.BoxGeometry(archWidth * 0.34, 0.32, depth * 0.9),
    postMaterial,
    count,
  );
  const sills = new THREE.InstancedMesh(
    new THREE.BoxGeometry(archWidth * 0.86, 0.1, depth * 1.15),
    postMaterial,
    count,
  );
  const capitals = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.56, 0.14, depth * 1.15),
    postMaterial,
    count * 2,
  );
  const bases = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.56, 0.14, depth * 1.15),
    postMaterial,
    count * 2,
  );
  posts.castShadow = true;
  posts.receiveShadow = true;
  arches.castShadow = true;
  arches.receiveShadow = true;
  statueBodies.castShadow = true;
  statueHeads.castShadow = true;
  wallShields.castShadow = true;
  urns.castShadow = true;
  keystones.castShadow = true;
  sills.castShadow = true;
  sills.receiveShadow = true;
  capitals.castShadow = true;
  bases.castShadow = true;

  let postIndex = 0;
  let archIndex = 0;
  let statueIndex = 0;
  let shieldIndex = 0;
  let urnIndex = 0;
  let keystoneIndex = 0;
  let sillIndex = 0;
  let capitalIndex = 0;
  let baseIndex = 0;
  for (let index = 0; index < count; index += 1) {
    const angle = (index / count) * Math.PI * 2;
    if (!isInRearCleanWall(angle)) {
      continue;
    }
    const center = ellipsePoint(radiusX, radiusZ, angle, y);
    const tangent = ellipseTangent(radiusX, radiusZ, angle);
    const yaw = inwardYaw(center);
    const lateral = tangent.clone().multiplyScalar(archWidth * 0.34);
    const outward = center.clone().setY(0).normalize();

    for (const sign of [-1, 1]) {
      const postPos = center.clone().addScaledVector(lateral, sign);
      tempQuaternion.setFromEuler(new THREE.Euler(0, yaw, 0));
      tempScale.set(1, 1, 1);
      tempMatrix.compose(postPos, tempQuaternion, tempScale);
      posts.setMatrixAt(postIndex, tempMatrix);

      // capital atop the post, base at its foot, simple carved relief so
      // piers read as columns instead of plain slabs
      const capitalPos = postPos.clone();
      capitalPos.y += postHeight * 0.5 + 0.06;
      tempMatrix.compose(capitalPos, tempQuaternion, tempScale.set(1, 1, 1));
      capitals.setMatrixAt(capitalIndex, tempMatrix);
      tempColor.setHex(0xffffff);
      tempColor.offsetHSL(0, 0, (Math.random() - 0.5) * 0.05);
      capitals.setColorAt(capitalIndex, tempColor);
      capitalIndex += 1;

      const basePos = postPos.clone();
      basePos.y -= postHeight * 0.5 + 0.06;
      tempMatrix.compose(basePos, tempQuaternion, tempScale.set(1, 1, 1));
      bases.setMatrixAt(baseIndex, tempMatrix);
      tempColor.setHex(0xffffff);
      tempColor.offsetHSL(0, 0, (Math.random() - 0.5) * 0.05);
      bases.setColorAt(baseIndex, tempColor);
      baseIndex += 1;

      postIndex += 1;
    }

    const archPos = center.clone();
    archPos.y += postHeight * 0.32;
    tempQuaternion.setFromEuler(new THREE.Euler(0, yaw, 0));
    tempMatrix.compose(archPos, tempQuaternion, tempScale.set(1, 1, depth * 0.5));
    arches.setMatrixAt(archIndex, tempMatrix);

    const shadowPos = center.clone().addScaledVector(outward, -0.55);
    shadowPos.y -= 0.18;
    tempQuaternion.setFromEuler(new THREE.Euler(0, yaw, 0));
    tempMatrix.compose(shadowPos, tempQuaternion, tempScale.set(1, 1, 1));
    shadows.setMatrixAt(archIndex, tempMatrix);

    // keystone at the crown of the arch, pulled slightly proud of the wall
    const keystonePos = center.clone().addScaledVector(outward, -0.1);
    keystonePos.y += postHeight * 0.32 + archWidth * 0.36 + 0.1;
    tempQuaternion.setFromEuler(new THREE.Euler(0, yaw, 0));
    tempMatrix.compose(keystonePos, tempQuaternion, tempScale.set(1, 1, 1));
    keystones.setMatrixAt(keystoneIndex, tempMatrix);
    tempColor.setHex(0xffffff);
    tempColor.offsetHSL(0, 0, (Math.random() - 0.5) * 0.05);
    keystones.setColorAt(keystoneIndex, tempColor);
    keystoneIndex += 1;

    // thin sill ledge under the opening
    const sillPos = center.clone().addScaledVector(outward, -0.06);
    sillPos.y -= postHeight * 0.5 - 0.03;
    tempQuaternion.setFromEuler(new THREE.Euler(0, yaw, 0));
    tempMatrix.compose(sillPos, tempQuaternion, tempScale.set(1, 1, 1));
    sills.setMatrixAt(sillIndex, tempMatrix);
    tempColor.setHex(0xffffff);
    tempColor.offsetHSL(0, 0, (Math.random() - 0.5) * 0.05);
    sills.setColorAt(sillIndex, tempColor);
    sillIndex += 1;
    archIndex += 1;

    const fillerKind = index % 3;
    if (fillerKind === 0 && statueIndex < statueBodies.count) {
      const statuePos = center.clone().addScaledVector(outward, -0.32);
      statuePos.y -= postHeight * 0.5 - 0.78;
      tempQuaternion.setFromEuler(new THREE.Euler(0, yaw + ((index % 4) - 1.5) * 0.1, 0));
      tempMatrix.compose(statuePos, tempQuaternion, tempScale.set(1, 1, 1));
      statueBodies.setMatrixAt(statueIndex, tempMatrix);
      const headPos = statuePos.clone();
      headPos.y += 0.78;
      tempMatrix.compose(headPos, tempQuaternion, tempScale.set(1, 1, 1));
      statueHeads.setMatrixAt(statueIndex, tempMatrix);
      statueIndex += 1;
    } else if (fillerKind === 1 && shieldIndex < wallShields.count) {
      const shieldPos = center.clone().addScaledVector(outward, -0.24);
      shieldPos.y -= postHeight * 0.14;
      // rotate the disc to hang flat against the wall, facing the interior
      tempQuaternion.setFromEuler(new THREE.Euler(Math.PI / 2, yaw, 0));
      tempMatrix.compose(shieldPos, tempQuaternion, tempScale.set(1, 1, 1));
      wallShields.setMatrixAt(shieldIndex, tempMatrix);
      tempColor.setHex(0xac7a3c);
      tempColor.offsetHSL((Math.random() - 0.5) * 0.04, (Math.random() - 0.5) * 0.12, (Math.random() - 0.5) * 0.12);
      wallShields.setColorAt(shieldIndex, tempColor);
      shieldIndex += 1;
    } else if (fillerKind === 2 && urnIndex < urns.count) {
      const urnPos = center.clone().addScaledVector(outward, -0.3);
      urnPos.y -= postHeight * 0.5 - 0.32;
      tempQuaternion.setFromEuler(new THREE.Euler(0, yaw + ((index % 3) - 1) * 0.15, 0));
      tempMatrix.compose(urnPos, tempQuaternion, tempScale.set(1, 1, 1));
      urns.setMatrixAt(urnIndex, tempMatrix);
      tempColor.setHex(0xffffff);
      tempColor.offsetHSL(0, 0, (Math.random() - 0.5) * 0.06);
      urns.setColorAt(urnIndex, tempColor);
      urnIndex += 1;
    }
  }

  posts.count = postIndex;
  arches.count = archIndex;
  shadows.count = archIndex;
  statueBodies.count = statueIndex;
  statueHeads.count = statueIndex;
  wallShields.count = shieldIndex;
  urns.count = urnIndex;
  keystones.count = keystoneIndex;
  sills.count = sillIndex;
  capitals.count = capitalIndex;
  bases.count = baseIndex;
  posts.instanceMatrix.needsUpdate = true;
  arches.instanceMatrix.needsUpdate = true;
  shadows.instanceMatrix.needsUpdate = true;
  statueBodies.instanceMatrix.needsUpdate = true;
  statueHeads.instanceMatrix.needsUpdate = true;
  wallShields.instanceMatrix.needsUpdate = true;
  urns.instanceMatrix.needsUpdate = true;
  keystones.instanceMatrix.needsUpdate = true;
  sills.instanceMatrix.needsUpdate = true;
  capitals.instanceMatrix.needsUpdate = true;
  bases.instanceMatrix.needsUpdate = true;
  if (wallShields.instanceColor) {
    wallShields.instanceColor.needsUpdate = true;
  }
  if (urns.instanceColor) {
    urns.instanceColor.needsUpdate = true;
  }
  if (keystones.instanceColor) {
    keystones.instanceColor.needsUpdate = true;
  }
  if (sills.instanceColor) {
    sills.instanceColor.needsUpdate = true;
  }
  if (capitals.instanceColor) {
    capitals.instanceColor.needsUpdate = true;
  }
  if (bases.instanceColor) {
    bases.instanceColor.needsUpdate = true;
  }
  arenaRoot.add(
    posts,
    arches,
    shadows,
    statueBodies,
    statueHeads,
    wallShields,
    urns,
    keystones,
    sills,
    capitals,
    bases,
  );

  // continuous entablature: cornice above and stylobate below the arcade so
  // the openings read as one carved facade instead of floating blocks
  for (const band of [
    { y: y + postHeight * 0.5 + 0.32, height: 0.62, grow: 0.34 },
    { y: y - postHeight * 0.5 - 0.18, height: 0.48, grow: 0.22 },
  ]) {
    const ring = new THREE.Mesh(
      new THREE.CylinderGeometry(1, 1, band.height, 128, 1, true, CLEAN_REAR_CYLINDER_START, CLEAN_REAR_WALL_SPAN),
      postMaterial,
    );
    ring.scale.set(radiusX + band.grow, 1, radiusZ + band.grow);
    ring.position.y = band.y;
    ring.castShadow = true;
    ring.receiveShadow = true;
    arenaRoot.add(ring);
  }
}

function buildUpperRearArcade() {
  const group = new THREE.Group();
  group.name = 'upper-rear-arcade';
  group.position.set(0, 0, -22.85);

  const stoneMaterial = new THREE.MeshStandardMaterial({
    color: 0xc9bdab,
    roughness: 0.94,
    metalness: 0.02,
    map: proceduralTextures.propStone,
    normalMap: proceduralTextures.propStoneNormal,
    normalScale: new THREE.Vector2(0.55, 0.55),
  });
  const warmStoneMaterial = stoneMaterial.clone();
  warmStoneMaterial.color.setHex(0xb69f83);
  const shadowMaterial = new THREE.MeshBasicMaterial({
    color: 0x1f1711,
    transparent: true,
    opacity: 0.7,
    side: THREE.DoubleSide,
  });

  const totalWidth = 58;
  const baseY = 10.05;
  const bayCount = 14;
  const bayWidth = totalWidth / bayCount;
  const openingWidth = bayWidth * 0.66;
  const postHeight = 2.35;
  const archRadius = openingWidth * 0.44;
  const z = 0;

  const lowerBand = new THREE.Mesh(new THREE.BoxGeometry(totalWidth + 2.4, 0.38, 0.72), warmStoneMaterial);
  lowerBand.position.set(0, baseY - 0.16, z + 0.02);
  lowerBand.castShadow = true;
  lowerBand.receiveShadow = true;
  group.add(lowerBand);

  const upperBand = new THREE.Mesh(new THREE.BoxGeometry(totalWidth + 2.8, 0.54, 0.82), stoneMaterial);
  upperBand.position.set(0, baseY + postHeight + archRadius + 0.46, z + 0.02);
  upperBand.castShadow = true;
  upperBand.receiveShadow = true;
  group.add(upperBand);

  const roofLip = new THREE.Mesh(new THREE.BoxGeometry(totalWidth + 4.0, 0.22, 1.22), warmStoneMaterial);
  roofLip.position.set(0, baseY + postHeight + archRadius + 0.9, z - 0.02);
  roofLip.castShadow = true;
  roofLip.receiveShadow = true;
  group.add(roofLip);

  for (let index = 0; index <= bayCount; index += 1) {
    const x = -totalWidth * 0.5 + index * bayWidth;
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.34, postHeight, 0.72), stoneMaterial);
    post.position.set(x, baseY + postHeight * 0.5, z);
    post.castShadow = true;
    post.receiveShadow = true;
    group.add(post);

    const capital = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.16, 0.82), warmStoneMaterial);
    capital.position.set(x, baseY + postHeight + 0.08, z);
    capital.castShadow = true;
    capital.receiveShadow = true;
    group.add(capital);
  }

  for (let index = 0; index < bayCount; index += 1) {
    const x = -totalWidth * 0.5 + bayWidth * (index + 0.5);

    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(openingWidth * 0.94, postHeight + archRadius * 0.95), shadowMaterial);
    shadow.position.set(x, baseY + postHeight * 0.52, z + 0.39);
    group.add(shadow);

    const arch = new THREE.Mesh(new THREE.TorusGeometry(archRadius, 0.16, 8, 24, Math.PI), stoneMaterial);
    arch.position.set(x, baseY + postHeight, z + 0.42);
    arch.castShadow = true;
    arch.receiveShadow = true;
    group.add(arch);

    const sill = new THREE.Mesh(new THREE.BoxGeometry(openingWidth * 1.06, 0.12, 0.82), warmStoneMaterial);
    sill.position.set(x, baseY + 0.15, z + 0.03);
    sill.castShadow = true;
    sill.receiveShadow = true;
    group.add(sill);

    const keystone = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.46, 0.92), warmStoneMaterial);
    keystone.position.set(x, baseY + postHeight + archRadius + 0.02, z + 0.04);
    keystone.castShadow = true;
    keystone.receiveShadow = true;
    group.add(keystone);
  }

  arenaRoot.add(group);
  return group;
}

function buildImperialBox() {
  const group = new THREE.Group();
  group.position.set(0, 2.15, -12.15);
  arenaRoot.add(group);
  const showWallFacingImperialBase = false;

  const stoneMaterial = new THREE.MeshStandardMaterial({
    color: 0xbdb4a6,
    roughness: 0.92,
    metalness: 0.03,
    map: proceduralTextures.propStone,
    normalMap: proceduralTextures.propStoneNormal,
    normalScale: new THREE.Vector2(0.7, 0.7),
  });
  const redMaterial = new THREE.MeshStandardMaterial({
    color: 0x8f2a1f,
    roughness: 0.8,
    metalness: 0.02,
    side: THREE.DoubleSide,
    emissive: new THREE.Color(0x2a0806),
    emissiveIntensity: 0.5,
  });
  const goldMaterial = new THREE.MeshStandardMaterial({
    color: 0xa98242,
    roughness: 0.42,
    metalness: 0.72,
    emissive: new THREE.Color(0x6a4a14),
    emissiveIntensity: 0.18,
  });

  const base = new THREE.Mesh(new THREE.BoxGeometry(11.6, 4.35, 4.8), stoneMaterial);
  base.position.y = 2.18;
  base.castShadow = true;
  base.receiveShadow = true;
  if (showWallFacingImperialBase) {
    group.add(base);
  }

  const royalFacade = new THREE.Mesh(new THREE.BoxGeometry(9.55, 2.02, 0.42), redMaterial);
  royalFacade.position.set(0, 3.88, 2.47);
  royalFacade.castShadow = true;
  royalFacade.receiveShadow = true;
  if (showWallFacingImperialBase) {
    group.add(royalFacade);
  }

  const royalFacadeTop = new THREE.Mesh(new THREE.BoxGeometry(9.75, 0.18, 0.5), goldMaterial);
  royalFacadeTop.position.set(0, 4.96, 2.48);
  royalFacadeTop.castShadow = true;
  if (showWallFacingImperialBase) {
    group.add(royalFacadeTop);
  }

  const royalFacadeBase = new THREE.Mesh(new THREE.BoxGeometry(9.35, 0.14, 0.44), goldMaterial);
  royalFacadeBase.position.set(0, 2.82, 2.48);
  royalFacadeBase.castShadow = true;
  if (showWallFacingImperialBase) {
    group.add(royalFacadeBase);
  }

  const balcony = new THREE.Mesh(new THREE.BoxGeometry(7.8, 1.65, 2.7), stoneMaterial);
  balcony.position.set(0, 5.5, 0.25);
  balcony.castShadow = true;
  balcony.receiveShadow = true;
  if (showWallFacingImperialBase) {
    group.add(balcony);
  }

  const recess = new THREE.Mesh(
    new THREE.BoxGeometry(6.2, 2.8, 1.6),
    new THREE.MeshBasicMaterial({ color: 0x24160f }),
  );
  recess.position.set(0, 5.35, -0.95);
  if (showWallFacingImperialBase) {
    group.add(recess);
  }

  const gate = new THREE.Mesh(
    new THREE.PlaneGeometry(2.6, 3),
    new THREE.MeshBasicMaterial({
      color: 0x2a1c14,
      side: THREE.DoubleSide,
    }),
  );
  gate.position.set(0, 1.8, 2.42);
  if (showWallFacingImperialBase) {
    group.add(gate);
  }

  // Keep the fighter-facing rear wall pure brick: no royal-box stairs or
  // platform should protrude through the wall behind the gladiators.

  for (const x of [-4.32, 4.32]) {
    const column = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 3.32, 20), goldMaterial);
    column.position.set(x, 6.12, 2.08);
    column.castShadow = true;
    group.add(column);

    const capital = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.18, 0.46), goldMaterial);
    capital.position.set(x, 7.84, 2.08);
    capital.castShadow = true;
    group.add(capital);

    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.16, 0.44), goldMaterial);
    foot.position.set(x, 4.42, 2.08);
    foot.castShadow = true;
    group.add(foot);
  }

  const parapet = new THREE.Mesh(new THREE.BoxGeometry(8.7, 0.22, 0.35), redMaterial);
  parapet.position.set(0, 5.05, 2.08);
  parapet.castShadow = true;
  group.add(parapet);

  const parapetTrim = new THREE.Mesh(new THREE.BoxGeometry(8.8, 0.08, 0.42), goldMaterial);
  parapetTrim.position.set(0, 5.2, 2.08);
  parapetTrim.castShadow = true;
  group.add(parapetTrim);

  const canopyRoof = new THREE.Mesh(new THREE.BoxGeometry(9.95, 0.28, 3.95), redMaterial);
  canopyRoof.position.set(0, 7.9, 0.38);
  canopyRoof.castShadow = true;
  group.add(canopyRoof);

  const canopyFringe = new THREE.Mesh(new THREE.BoxGeometry(10.1, 0.1, 0.16), goldMaterial);
  canopyFringe.position.set(0, 7.72, 2.38);
  canopyFringe.castShadow = true;
  group.add(canopyFringe);

  const canopyFront = new THREE.Mesh(new THREE.PlaneGeometry(9.95, 0.46, 28, 8), redMaterial);
  canopyFront.position.set(0, 7.46, 2.45);
  canopyFront.userData.base = Float32Array.from(canopyFront.geometry.attributes.position.array);
  canopyFront.userData.phase = 0.7;
  canopyFront.userData.amplitude = 0.08;
  group.add(canopyFront);

  const banner = new THREE.Mesh(new THREE.PlaneGeometry(8.45, 0.58, 30, 8), redMaterial);
  banner.position.set(0, 7.4, 2.72);
  banner.userData.base = Float32Array.from(banner.geometry.attributes.position.array);
  banner.userData.phase = 0.28;
  banner.userData.amplitude = 0.04;
  group.add(banner);

  for (const side of [-1, 1]) {
    const sideDrape = new THREE.Mesh(
      new THREE.PlaneGeometry(0.46, 4, 8, 16),
      redMaterial,
    );
    sideDrape.position.set(side * 4.82, 5.52, 2.22);
    sideDrape.rotation.y = side * Math.PI * 0.06;
    sideDrape.userData.base = Float32Array.from(sideDrape.geometry.attributes.position.array);
    sideDrape.userData.phase = 0.9 + side * 0.45;
    sideDrape.userData.amplitude = 0.08;
    group.add(sideDrape);
  }

  for (const side of [-1, 1]) {
    const standardPole = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 5.3, 10), goldMaterial);
    standardPole.position.set(side * 4.88, 5.92, 2.28);
    standardPole.castShadow = true;
    group.add(standardPole);

    const standardTop = new THREE.Mesh(new THREE.SphereGeometry(0.16, 18, 18), goldMaterial);
    standardTop.position.set(side * 4.88, 8.56, 2.28);
    group.add(standardTop);
  }

  for (let index = 0; index < 7; index += 1) {
    const spectator = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.12, 0.52, 4, 8),
      new THREE.MeshStandardMaterial({
        color: index % 2 === 0 ? 0xdcc6a1 : 0x9f3a2b,
        roughness: 0.92,
      }),
    );
    spectator.position.set(-2.5 + index * 0.82, 4.45, 1.65);
    spectator.castShadow = true;
    group.add(spectator);
  }

  for (let index = 0; index < 6; index += 1) {
    const spectator = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.1, 0.42, 4, 8),
      new THREE.MeshStandardMaterial({
        color: index % 2 === 0 ? 0xc9b185 : 0x7f2c22,
        roughness: 0.94,
      }),
    );
    spectator.position.set(-2.05 + index * 0.82, 5.22, 1.02);
    spectator.castShadow = true;
    group.add(spectator);
  }

  const emblemMount = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.48, 0.14, 32), stoneMaterial);
  emblemMount.name = "imperialEmblemMount";
  emblemMount.rotation.x = Math.PI / 2;
  emblemMount.position.set(0, 3.9, 2.65);
  emblemMount.castShadow = true;
  emblemMount.receiveShadow = true;
  group.add(emblemMount);

  const emblemMountRim = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.035, 8, 28), goldMaterial);
  emblemMountRim.name = "imperialEmblemMountRim";
  emblemMountRim.position.set(0, 3.9, 2.74);
  emblemMountRim.castShadow = true;
  group.add(emblemMountRim);

  const emblemBracket = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.68, 0.14), goldMaterial);
  emblemBracket.name = "imperialEmblemBracket";
  emblemBracket.position.set(0, 4.44, 2.7);
  emblemBracket.castShadow = true;
  emblemBracket.receiveShadow = true;
  group.add(emblemBracket);

  const emblemBracketCap = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.14, 0.22), goldMaterial);
  emblemBracketCap.name = "imperialEmblemBracketCap";
  emblemBracketCap.position.set(0, 4.76, 2.72);
  emblemBracketCap.castShadow = true;
  group.add(emblemBracketCap);

  const emblemRing = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.045, 10, 24), goldMaterial);
  emblemRing.position.set(0, 3.9, 2.76);
  group.add(emblemRing);

  const emblem = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.08, 20), goldMaterial);
  emblem.rotation.x = Math.PI / 2;
  emblem.position.set(0, 3.9, 2.77);
  group.add(emblem);

  return { canopyFront, banner, group };
}

function buildVelarium() {
  const poleMaterial = new THREE.MeshStandardMaterial({
    color: 0x7a5b3b,
    roughness: 1,
    metalness: 0.02,
  });

  const sailGeometry = new THREE.PlaneGeometry(4.2, 6.2, 18, 12);
  const ropeMaterial = new THREE.MeshStandardMaterial({ color: 0x8a7253, roughness: 1, metalness: 0 });
  const ropeTarget = new THREE.Vector3();
  // all rigging ropes share one instanced unit cylinder, stretched per rope
  const ropes = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.022, 0.022, 1, 5), ropeMaterial, 22);
  const ropeHelper = new THREE.Object3D();
  let ropeIndex = 0;
  const sails = [];

  for (let index = 0; index < 22; index += 1) {
    const angle = (index / 22) * Math.PI * 2;
    if (index % 6 === 2 || !isInRearCleanWall(angle)) {
      continue;
    }
    const anchor = ellipsePoint(30.2, 22.5, angle, 16.5);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 4.6, 8), poleMaterial);
    pole.position.copy(anchor);
    pole.castShadow = true;
    arenaRoot.add(pole);

    // rigging rope running from the pole top down toward the bowl center
    ropeTarget.set(anchor.x * 0.48, 13.2, anchor.z * 0.48);
    const ropeStart = anchor.clone().setY(18.6);
    const ropeLength = ropeStart.distanceTo(ropeTarget);
    ropeHelper.position.copy(ropeStart).add(ropeTarget).multiplyScalar(0.5);
    ropeHelper.scale.set(1, ropeLength, 1);
    ropeHelper.lookAt(ropeTarget);
    ropeHelper.rotateX(Math.PI / 2);
    ropeHelper.updateMatrix();
    ropes.setMatrixAt(ropeIndex, ropeHelper.matrix);
    ropeIndex += 1;

    const sail = new THREE.Mesh(
      sailGeometry.clone(),
      new THREE.MeshStandardMaterial({
        // cream canvas with a faint lift on the shaded side so backlit sails
        // read as sunlit cloth rather than grey slabs
        color: index % 2 === 0 ? 0xe7dcc0 : 0xdccfab,
        emissive: 0x4a4438,
        roughness: 0.92,
        metalness: 0.01,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.97,
      }),
    );
    sail.position.copy(anchor).addScaledVector(anchor.clone().setY(0).normalize(), -1.4 - (index % 3) * 0.2);
    sail.position.y += 1.05 - (index % 2) * 0.18;
    sail.rotation.y = inwardYaw(anchor);
    sail.rotation.x = Math.PI * (0.34 + (index % 4) * 0.018);
    sail.userData.base = Float32Array.from(sail.geometry.attributes.position.array);
    sail.userData.phase = index * 0.37;
    sail.userData.amplitude = 0.16 + (index % 3) * 0.04;
    sail.userData.speed = 0.9 + (index % 4) * 0.12;
    sails.push(sail);
    arenaRoot.add(sail);
  }

  ropes.count = ropeIndex;
  ropes.instanceMatrix.needsUpdate = true;
  arenaRoot.add(ropes);

  return sails;
}

function buildBanners() {
  const bannerMaterial = new THREE.MeshStandardMaterial({
    color: 0xa52d1f,
    roughness: 0.8,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });
  const bannerBarMaterial = new THREE.MeshStandardMaterial({
    color: 0x3a2a1a,
    roughness: 0.85,
    metalness: 0.06,
  });

  const banners = [];
  for (let index = 0; index < 18; index += 1) {
    const angle = (index / 18) * Math.PI * 2;
    if (!isInRearCleanWall(angle)) {
      continue;
    }
    const banner = new THREE.Mesh(
      new THREE.PlaneGeometry(2.4, 4.8, 12, 18),
      bannerMaterial.clone(),
    );
    banner.material.color.setHex(index % 3 === 0 ? 0xa52d1f : index % 3 === 1 ? 0xba4a2a : 0x8d2419);
    const anchor = ellipsePoint(25.9, 19.1, angle, 12.4);
    banner.position.copy(anchor);
    banner.rotation.y = inwardYaw(anchor);
    banner.userData.base = Float32Array.from(banner.geometry.attributes.position.array);
    banner.userData.phase = index * 0.52;
    banner.userData.amplitude = 0.12 + (index % 4) * 0.03;
    banner.userData.twist = 0.05 + (index % 3) * 0.03;
    const upperBar = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.72, 6), bannerBarMaterial);
    upperBar.position.set(0, 2.45, 0.02);
    upperBar.rotation.z = Math.PI / 2;
    banner.add(upperBar);
    banners.push(banner);
    arenaRoot.add(banner);
  }

  // Lower-tier banners behind the fighters at retaining wall height
  for (let index = 0; index < 8; index += 1) {
    const angle = (index / 8) * Math.PI * 2;
    if (!isInRearCleanWall(angle)) {
      continue;
    }
    const lowerBanner = new THREE.Mesh(
      new THREE.PlaneGeometry(1.6, 2.8, 8, 12),
      bannerMaterial.clone(),
    );
    lowerBanner.material.color.setHex(index % 3 === 0 ? 0xa52d1f : index % 3 === 1 ? 0xba4a2a : 0x8d2419);
    const lowerAnchor = ellipsePoint(20.15, 13.95, angle, 2.2);
    lowerBanner.position.copy(lowerAnchor);
    lowerBanner.rotation.y = inwardYaw(lowerAnchor);
    lowerBanner.userData.base = Float32Array.from(lowerBanner.geometry.attributes.position.array);
    lowerBanner.userData.phase = index * 0.67 + 1.3;
    lowerBanner.userData.amplitude = 0.09 + (index % 4) * 0.025;
    lowerBanner.userData.twist = 0.04 + (index % 3) * 0.03;
    const lowerBar = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 1.82, 6), bannerBarMaterial);
    lowerBar.position.set(0, 1.45, 0.02);
    lowerBar.rotation.z = Math.PI / 2;
    lowerBanner.add(lowerBar);
    banners.push(lowerBanner);
    arenaRoot.add(lowerBanner);
  }

  return banners;
}

function buildPennants() {
  // Static section pennants: fixed "caught by the wind" pose baked directly
  // into the shared flag geometry, no cloth sim, no per-frame updates.
  const poleMaterial = new THREE.MeshStandardMaterial({
    color: 0x3a2a1a,
    roughness: 0.85,
    metalness: 0.04,
  });
  const flagMaterial = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.78,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });
  const flagColors = [0xb5261c, 0xc9a227, 0x1f7a72]; // red / gold / teal

  const poleGeometry = new THREE.CylinderGeometry(0.025, 0.03, 2.2, 6);
  const flagGeometry = new THREE.PlaneGeometry(0.4, 0.7, 4, 1);
  const flagPos = flagGeometry.attributes.position;
  for (let i = 0; i < flagPos.count; i += 1) {
    const x = flagPos.getX(i);
    // fixed billow along the fly of the flag (baked once, shared by all instances)
    flagPos.setZ(i, Math.sin((x / 0.2) * Math.PI * 0.5) * 0.09);
  }
  flagGeometry.computeVertexNormals();

  // reuse the seat-tier math from buildArenaShell so pennants land on-tier at
  // the existing aisle gaps (seat segment % 13 === 0 or 1), off the front lane
  const seatSegments = 104;
  const aisleStride = 13;
  const backRows = [6, 7, 8, 9, 10, 11, 12, 13];
  const placements = [];
  for (const row of backRows) {
    const radiusX = 20.5 + row * 0.78 + 0.3;
    const radiusZ = 13.9 + row * 0.68 + 0.3;
    const baseY = 0.78 + row * 0.63;
    for (let aisle = 0; aisle < seatSegments / aisleStride; aisle += 1) {
      const segment = aisle * aisleStride + 0.5;
      const angle = (segment / seatSegments) * Math.PI * 2;
      if (!isInRearCleanWall(angle)) {
        continue;
      }
      placements.push({ angle, radiusX, radiusZ, baseY, colorIndex: (row + aisle) % flagColors.length });
    }
  }

  const poles = new THREE.InstancedMesh(poleGeometry, poleMaterial, placements.length);
  const flags = new THREE.InstancedMesh(flagGeometry, flagMaterial, placements.length);
  poles.castShadow = true;
  flags.castShadow = false;

  for (let i = 0; i < placements.length; i += 1) {
    const placement = placements[i];
    const anchor = ellipsePoint(placement.radiusX, placement.radiusZ, placement.angle, placement.baseY);
    const yaw = inwardYaw(anchor);

    tempEuler.set(0, 0, 0);
    tempQuaternion.setFromEuler(tempEuler);
    tempCrowdPosition.copy(anchor);
    tempCrowdPosition.y += 1.1;
    tempMatrix.compose(tempCrowdPosition, tempQuaternion, tempScale.set(1, 1, 1));
    poles.setMatrixAt(i, tempMatrix);

    tempEuler.set(0, yaw, 0.32);
    tempQuaternion.setFromEuler(tempEuler);
    tempCrowdPosition.copy(anchor);
    tempCrowdPosition.y += 2.05;
    tempMatrix.compose(tempCrowdPosition, tempQuaternion, tempScale.set(1, 1, 1));
    flags.setMatrixAt(i, tempMatrix);
    tempColor.setHex(flagColors[placement.colorIndex]);
    flags.setColorAt(i, tempColor);
  }

  poles.instanceMatrix.needsUpdate = true;
  flags.instanceMatrix.needsUpdate = true;
  if (flags.instanceColor) {
    flags.instanceColor.needsUpdate = true;
  }
  arenaRoot.add(poles, flags);
  return { poles, flags };
}

function setCrowdDetailInstance(mesh, index, person, position, yaw, lift, side = 0) {
  tempCrowdPosition.copy(position);
  const rightX = Math.cos(yaw);
  const rightZ = -Math.sin(yaw);
  const forwardX = Math.sin(yaw);
  const forwardZ = Math.cos(yaw);
  const hj = person.heightJitter ?? 1;
  const lean = person.lean ?? 0;
  const seated = Boolean(person.seated);
  const positiveLift = Math.max(lift, 0);
  const liftScale = seated ? 0.46 : 0.72;

  if (side === 0 || side === 2) {
    tempCrowdPosition.y += (seated ? 0.34 : 0.42) * person.scale.y * hj + lift * liftScale + (side === 2 ? 0.04 : 0);
    tempScale.setScalar((0.78 + person.intensity * 0.2) * (seated ? 0.94 : 1) * (side === 2 ? 1.04 : 1));
    tempEuler.set(side === 2 ? -0.14 : seated ? -0.08 : 0, yaw, lean);
    tempQuaternion.setFromEuler(tempEuler);
  } else if (side === 4) {
    tempCrowdPosition.y += (seated ? 0.34 : 0.42) * person.scale.y * hj + lift * liftScale + 0.155;
    tempScale.setScalar((0.78 + person.intensity * 0.2) * (seated ? 0.94 : 1));
    tempEuler.set(0, yaw, lean);
    tempQuaternion.setFromEuler(tempEuler);
  } else if (side === 5) {
    tempCrowdOffset.set(forwardX * 0.08, -0.18 * hj + positiveLift * 0.08, forwardZ * 0.08);
    tempCrowdPosition.add(tempCrowdOffset);
    tempEuler.set(-0.18, yaw, lean);
    tempQuaternion.setFromEuler(tempEuler);
    tempScale.set(0.92 * (person.widthJitter ?? 1), 0.72, 1.04);
  } else if (side === 6) {
    tempCrowdPosition.y -= 0.13 - Math.abs(lift) * 0.08;
    tempEuler.set(0, yaw, lean);
    tempQuaternion.setFromEuler(tempEuler);
    tempScale.set(1.05 * (person.widthJitter ?? 1), person.heightJitter ?? 1, 0.9);
  } else {
    const raised = positiveLift * person.armLift;
    tempCrowdOffset.set(
      rightX * side * (seated ? 0.17 : 0.16) + forwardX * (seated ? 0.08 : 0.02),
      (seated ? 0.08 : 0.2) * hj + raised * (seated ? 0.5 : 0.42),
      rightZ * side * (seated ? 0.17 : 0.16) + forwardZ * (seated ? 0.08 : 0.02),
    );
    tempCrowdPosition.add(tempCrowdOffset);
    tempEuler.set(seated ? -0.08 + raised * 0.42 : 0.18 + raised * 0.3, yaw, lean + side * (0.62 + raised * 0.7));
    tempQuaternion.setFromEuler(tempEuler);
    tempScale.set(0.82, seated ? 0.72 + raised * 0.46 : 0.8 + raised * 0.36, 0.82);
  }

  tempMatrix.compose(tempCrowdPosition, tempQuaternion, tempScale);
  mesh.setMatrixAt(index, tempMatrix);
}

function buildCrowd() {
  // Two additional occupied courses keep the upper gradas visually full. The
  // arena shell builds matching tread geometry through row 15.
  const nearRows = Math.max(sceneQuality.crowdNearRows, IS_CONSTRAINED_DEVICE ? 5 : 10);
  const farRows = IS_CONSTRAINED_DEVICE ? Math.max(sceneQuality.crowdFarRows, 3) : Math.max(sceneQuality.crowdFarRows, 8);
  const nearPerRow = IS_CONSTRAINED_DEVICE
    ? Math.max(sceneQuality.crowdPerRowNear, 64)
    : Math.max(sceneQuality.crowdPerRowNear, 168);
  const farPerRow = IS_CONSTRAINED_DEVICE
    ? Math.max(sceneQuality.crowdPerRowFar, 72)
    : Math.max(sceneQuality.crowdPerRowFar, 176);

  const nearCrowd = new THREE.InstancedMesh(
    new THREE.CapsuleGeometry(0.14, 0.52, 4, 8),
    new THREE.MeshStandardMaterial({
      color: 0xd1c2a8,
      roughness: 0.96,
      metalness: 0.02,
    }),
    nearRows * nearPerRow,
  );
  nearCrowd.castShadow = true;

  const nearHeads = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.13, 8, 8),
    new THREE.MeshStandardMaterial({
      color: 0xc89468,
      roughness: 0.94,
      metalness: 0.01,
    }),
    nearRows * nearPerRow,
  );
  nearHeads.castShadow = true;

  const nearArms = new THREE.InstancedMesh(
    new THREE.CapsuleGeometry(0.035, 0.36, 3, 6),
    new THREE.MeshStandardMaterial({
      color: 0xb99368,
      roughness: 0.96,
      metalness: 0.01,
    }),
    nearRows * nearPerRow * 2,
  );
  nearArms.castShadow = true;

  const nearHair = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.142, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.58),
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.92,
      metalness: 0.01,
    }),
    nearRows * nearPerRow,
  );

  // straw/leather sun hats on ~35% of near spectators, one slot per near
  // person, non-hat slots hidden once at build time (item 7)
  const nearHats = new THREE.InstancedMesh(
    new THREE.ConeGeometry(0.13, 0.12, 8),
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.88,
      metalness: 0.02,
    }),
    nearRows * nearPerRow,
  );

  // contact shadows and A-line robes ground each spectator on their tier
  const nearShade = new THREE.InstancedMesh(
    new THREE.CircleGeometry(0.27, 10),
    new THREE.MeshBasicMaterial({ color: 0x16100b, transparent: true, opacity: 0.34, depthWrite: false }),
    nearRows * nearPerRow,
  );
  const nearRobes = new THREE.InstancedMesh(
    new THREE.ConeGeometry(0.21, 0.56, 8, 1, true),
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.94, metalness: 0.01 }),
    nearRows * nearPerRow,
  );
  const nearLaps = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.34, 0.12, 0.42),
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.94, metalness: 0.01 }),
    nearRows * nearPerRow,
  );
  nearLaps.castShadow = true;

  const farCrowd = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(0.52, 0.88),
    new THREE.MeshBasicMaterial({
      color: 0xd2c6ad,
      transparent: true,
      opacity: 0.92,
      alphaTest: 0.14,
      map: sceneAssets.textures.crowdCard ?? null,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
    farRows * farPerRow,
  );

  function hideInstance(mesh, index) {
    tempQuaternion.setFromEuler(new THREE.Euler(0, 0, 0));
    tempMatrix.compose(new THREE.Vector3(0, -40, 0), tempQuaternion, new THREE.Vector3(0, 0, 0));
    mesh.setMatrixAt(index, tempMatrix);
  }

  // straw/leather hat tones for the near-crowd hat family (item 7)
  const hatColorPalette = [0xb79a58, 0x8f7350, 0x6f5a42, 0xc0b08e, 0x5f5649, 0x94784c];

  function populateLayer({ rows, perRow, radiusXStart, radiusZStart, baseYStart, radiusXStep, radiusZStep, baseYStep, densityNear, densityFar, mesh, isCard }) {
    const data = [];
    let index = 0;
    const seatSegmentsForCrowd = 104;

    for (let row = 0; row < rows; row += 1) {
      const radiusX = radiusXStart + row * radiusXStep;
      const radiusZ = radiusZStart + row * radiusZStep;
      const baseY = baseYStart + row * baseYStep;
      const density = THREE.MathUtils.lerp(densityNear, densityFar, rows <= 1 ? 1 : row / (rows - 1));
      const rowT = rows <= 1 ? 1 : row / (rows - 1);

      for (let segment = 0; segment < perRow; segment += 1) {
        const seatSlot = isCard ? segment : (segment / perRow) * seatSegmentsForCrowd + (row % 2) * 0.36;
        const angle = isCard
          ? (segment / perRow) * Math.PI * 2
          : ((seatSlot % seatSegmentsForCrowd) / seatSegmentsForCrowd) * Math.PI * 2;
        const inSeatAisle = false;
        if (!isInRearCleanWall(angle) || inSeatAisle || Math.random() > density) {
          hideInstance(mesh, index);
          data.push({
            hidden: true,
            angle: 0,
            radiusX,
            radiusZ,
            baseY,
            yaw: 0,
            scale: new THREE.Vector3(),
            phase: 0,
            intensity: 0,
            section: 0,
            billboard: isCard,
            hasHat: false,
            hatHex: 0x000000,
          });
          index += 1;
          continue;
        }

        const slotAngularWidth = (Math.PI * 2) / perRow;
        const angleJitter = (Math.random() - 0.5) * (isCard ? 0.28 : 0.12) * slotAngularWidth;
        const placedAngle = angle + angleJitter;
        const seated = !isCard && Math.random() > 0.12 + rowT * 0.04;
        const placedRadiusX = radiusX + (Math.random() - 0.5) * (isCard ? 0.34 : 0.07) + (seated ? -0.08 : 0.02);
        const placedRadiusZ = radiusZ + (Math.random() - 0.5) * (isCard ? 0.28 : 0.05) + (seated ? -0.05 : 0.02);
        const placedBaseY = baseY + (seated ? -0.08 : 0.08) + Math.random() * (isCard ? 0.08 : 0.04);
        const placedZ = Math.sin(placedAngle) * placedRadiusZ;
        if (!USE_CURVED_REAR_ARENA && placedZ > CROWD_REAR_WALL_DEPTH) {
          // The seating bowl curves toward the camera at both ends, while the
          // fighter wall is now flat. Hide only seats that cross in front of
          // that wall plane so no spectators appear to float on its side ledges.
          hideInstance(mesh, index);
          data.push({
            hidden: true,
            angle: placedAngle,
            radiusX: placedRadiusX,
            radiusZ: placedRadiusZ,
            baseY: placedBaseY,
            yaw: 0,
            scale: new THREE.Vector3(),
            phase: 0,
            intensity: 0,
            section: 0,
            billboard: isCard,
            hasHat: false,
            hatHex: 0x000000,
          });
          index += 1;
          continue;
        }
        const position = ellipsePoint(placedRadiusX, placedRadiusZ, placedAngle, placedBaseY);
        const tangent = ellipseTangent(radiusX, radiusZ, placedAngle);
        const yaw = Math.atan2(tangent.x, tangent.z);
        const slotHj = 0.88 + Math.random() * 0.26;
        const widthJitter = 0.9 + Math.random() * 0.22;
        const slotLean = (Math.random() - 0.5) * (seated ? 0.08 : 0.14);
        const scale = isCard
          ? new THREE.Vector3(1.28 + Math.random() * 0.26, 0.82 + Math.random() * 0.34, 1)
          : new THREE.Vector3(widthJitter * (seated ? 1.22 : 1.08), (seated ? 0.54 : 0.94 + Math.random() * 0.34) * slotHj, seated ? 1.05 : 0.82);
        const section = Math.floor(segment / 24);

        tempQuaternion.setFromEuler(new THREE.Euler(0, yaw, slotLean));
        tempMatrix.compose(position, tempQuaternion, scale);
        mesh.setMatrixAt(index, tempMatrix);

        const palette =
          section % 4 === 0
            ? [0xe0d8c7, 0x933329, 0x1f6571, 0x4d6c47]
            : section % 4 === 1
              ? [0xa74738, 0x28527d, 0xd3c8b2, 0x2f6a57]
              : section % 4 === 2
                ? [0xd8d0bb, 0x5e3357, 0x23736a, 0x9a3c34]
                : [0x7a6b58, 0x274f46, 0xe0d8c7, 0x7f2e38];
        tempColor.setHex(palette[(row + segment) % palette.length]);
        tempColor.offsetHSL(0, 0, (((row * 7 + segment * 3) % 5) - 2) * 0.025);
        tempColor.lerp(new THREE.Color(0x777b74), isCard ? 0.05 : 0.14);
        tempColor.multiplyScalar(THREE.MathUtils.lerp(1.0, 0.7, rowT));
        mesh.setColorAt(index, tempColor);

        data.push({
          hidden: false,
          angle: placedAngle,
          radiusX: placedRadiusX,
          radiusZ: placedRadiusZ,
          baseY: placedBaseY,
          yaw,
          scale,
          phase: Math.random() * Math.PI * 2,
          intensity: (0.35 + Math.random() * 0.6) * (seated ? 0.45 : 1),
          section,
          billboard: isCard,
          seated,
          row,
          widthJitter,
          waveBias: 0.75 + Math.random() * 0.65,
          responseChance: isCard ? 0.24 + Math.random() * 0.34 : seated ? 0.18 + Math.random() * 0.3 : 0.34 + Math.random() * 0.42,
          responseDelay: Math.random() * 0.42,
          responseGroup: Math.floor(Math.random() * 7),
          cheerOffset: Math.random() * 2.4,
          armLift: 0.82 + Math.random() * 0.44,
          skinHex: [0xc99566, 0xd7ab7c, 0x9b6f4a, 0xe0bd8d, 0x7c5436, 0xb37e52][(row + segment * 2) % 6],
          tunicHex: (() => {
            const tc = new THREE.Color(palette[(row * 2 + segment) % palette.length]);
            tc.lerp(new THREE.Color(0x777b74), 0.14);
            tc.multiplyScalar(THREE.MathUtils.lerp(1.0, 0.7, rowT));
            return tc.getHex();
          })(),
          heightJitter: slotHj,
          lean: slotLean,
          hasHat: !isCard && Math.random() < 0.35,
          hatHex: hatColorPalette[(row * 5 + segment * 3) % hatColorPalette.length],
        });
        index += 1;
      }
    }

    mesh.count = index;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) {
      mesh.instanceColor.needsUpdate = true;
    }
    return data;
  }

  const nearData = populateLayer({
    rows: nearRows,
    perRow: nearPerRow,
    // Fill every visible rear terrace above the fighter wall. The arena now
    // uses a rear-only arc, so open aisle gaps read as missing crowd.
    radiusXStart: 20.65,
    radiusZStart: 13.95,
    baseYStart: 5.92,
    radiusXStep: 0.78,
    radiusZStep: 0.68,
    baseYStep: 0.63,
    densityNear: 1,
    densityFar: 1,
    mesh: nearCrowd,
    isCard: false,
  });

  const farData = populateLayer({
    rows: farRows,
    perRow: farPerRow,
    radiusXStart: 25.8,
    radiusZStart: 17.9,
    baseYStart: 10.1,
    radiusXStep: 0.74,
    radiusZStep: 0.58,
    baseYStep: 0.66,
    densityNear: 1,
    densityFar: 0.96,
    mesh: farCrowd,
    isCard: true,
  });

  const hairColors = [0x241a12, 0x3a2718, 0x16110e, 0x553922, 0x6e6258, 0x2e2017, 0x857463, 0x44291a];
  for (let index = 0; index < nearData.length; index += 1) {
    const person = nearData[index];
    if (person.hidden) {
      hideInstance(nearHeads, index);
      hideInstance(nearHair, index);
      hideInstance(nearShade, index);
      hideInstance(nearRobes, index);
      hideInstance(nearLaps, index);
      hideInstance(nearArms, index * 2);
      hideInstance(nearArms, index * 2 + 1);
      hideInstance(nearHats, index);
      continue;
    }
    const position = ellipsePoint(person.radiusX, person.radiusZ, person.angle, person.baseY);
    setCrowdDetailInstance(nearHeads, index, person, position, person.yaw, 0, 0);
    setCrowdDetailInstance(nearHair, index, person, position, person.yaw, 0, 2);
    setCrowdDetailInstance(nearArms, index * 2, person, position, person.yaw, 0, -1);
    setCrowdDetailInstance(nearArms, index * 2 + 1, person, position, person.yaw, 0, 1);
    if (person.hasHat) {
      setCrowdDetailInstance(nearHats, index, person, position, person.yaw, 0, 4);
      tempColor.setHex(person.hatHex);
      nearHats.setColorAt(index, tempColor);
    } else {
      hideInstance(nearHats, index);
    }

    tempCrowdPosition.copy(position);
    tempCrowdPosition.y += -0.4 * person.scale.y + 0.045;
    tempQuaternion.setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
    tempMatrix.compose(tempCrowdPosition, tempQuaternion, tempScale.set(1, 1, 1));
    nearShade.setMatrixAt(index, tempMatrix);

    if (person.seated) {
      hideInstance(nearRobes, index);
      setCrowdDetailInstance(nearLaps, index, person, position, person.yaw, 0, 5);
    } else {
      hideInstance(nearLaps, index);
      setCrowdDetailInstance(nearRobes, index, person, position, person.yaw, 0, 6);
    }

    tempColor.setHex(person.skinHex);
    nearHeads.setColorAt(index, tempColor);
    tempColor.setHex(hairColors[(index * 7 + person.section * 3) % hairColors.length]);
    nearHair.setColorAt(index, tempColor);
    tempColor.setHex(person.tunicHex);
    nearArms.setColorAt(index * 2, tempColor);
    nearArms.setColorAt(index * 2 + 1, tempColor);
    nearRobes.setColorAt(index, tempColor);
    nearLaps.setColorAt(index, tempColor);
  }
  nearHeads.count = nearData.length;
  nearHair.count = nearData.length;
  nearHats.count = nearData.length;
  nearShade.count = nearData.length;
  nearRobes.count = nearData.length;
  nearLaps.count = nearData.length;
  nearShade.instanceMatrix.needsUpdate = true;
  nearRobes.instanceMatrix.needsUpdate = true;
  nearLaps.instanceMatrix.needsUpdate = true;
  if (nearRobes.instanceColor) {
    nearRobes.instanceColor.needsUpdate = true;
  }
  if (nearLaps.instanceColor) {
    nearLaps.instanceColor.needsUpdate = true;
  }
  nearArms.count = nearData.length * 2;
  nearHeads.instanceMatrix.needsUpdate = true;
  nearHair.instanceMatrix.needsUpdate = true;
  nearHats.instanceMatrix.needsUpdate = true;
  nearArms.instanceMatrix.needsUpdate = true;
  if (nearHeads.instanceColor) {
    nearHeads.instanceColor.needsUpdate = true;
  }
  if (nearHair.instanceColor) {
    nearHair.instanceColor.needsUpdate = true;
  }
  if (nearHats.instanceColor) {
    nearHats.instanceColor.needsUpdate = true;
  }
  if (nearArms.instanceColor) {
    nearArms.instanceColor.needsUpdate = true;
  }

  arenaRoot.add(nearCrowd, nearHeads, nearHair, nearHats, nearShade, nearRobes, nearLaps, nearArms, farCrowd);

  return { nearCrowd, nearHeads, nearHair, nearHats, nearShade, nearRobes, nearLaps, nearArms, nearData, farCrowd, farData };
}

function buildGateDepthDressings() {
  // The lower rear wall should read as plain brick with only the two guards in
  // front. Do not add side-gate bars, door glows, columns, or stair dressings.
  return [];

  // All three hero gates read as flat black voids: each archVoid box
  // (createArenaGateAsset in scripts/generate_assets.mjs) sits proud of the
  // door leaves, so its opaque front face is what the camera actually sees.
  // Dress side voids with a static iron portcullis + a warm depth glow so they
  // reads as an occupied passage instead of a hole. Both pieces are pushed
  // forward of the gate's own geometry so they are never occluded by the
  // void's opaque face. The rear-center dressing is omitted so the fighter
  // back wall stays a clean brick surface.
  const gatePlacements = [
    { angle: -Math.PI * 0.2, radiusX: 18.8, radiusZ: 13.6, y: 2.42, scale: 0.96 },
    { angle: -Math.PI * 0.8, radiusX: 18.8, radiusZ: 13.6, y: 2.42, scale: 0.96 },
  ];

  // warm depth glow behind the bars, reusing the existing warm radial preset
  // (see smokeTexture / createRadialTexture ~597/836), subtle, static, no flicker
  const glowMaterial = new THREE.MeshBasicMaterial({
    map: smokeTexture,
    color: 0xffb066,
    transparent: true,
    opacity: 0.35,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
    side: THREE.DoubleSide,
  });
  const barMaterial = new THREE.MeshStandardMaterial({
    color: 0x2e2a26,
    roughness: 0.55,
    metalness: 0.62,
  });

  const dressings = [];
  for (const placement of gatePlacements) {
    // archVoid is BoxGeometry(2.6, 3.3, 1.08) in createArenaGateAsset, this
    // is the opening the bars/glow need to fill once scaled to the placement.
    const openingWidth = 2.6 * placement.scale;
    const openingHeight = 3.3 * placement.scale;
    const centerY = placement.y - 0.45 * placement.scale; // archVoid local y-offset * scale

    const anchor = ellipsePoint(placement.radiusX - 0.6, placement.radiusZ - 0.7, placement.angle, centerY);
    const yaw = inwardYaw(anchor);

    const group = new THREE.Group();
    group.position.copy(anchor);
    group.rotation.y = yaw;
    arenaRoot.add(group);

    const glow = new THREE.Mesh(
      new THREE.PlaneGeometry(openingWidth * 1.15, openingHeight * 1.15),
      glowMaterial,
    );
    glow.position.set(0, 0, 0.15);
    group.add(glow);

    // static iron portcullis: 8 vertical + 4 horizontal bars sized to the
    // measured gate opening above, pulled forward of the gate face
    const vertCount = 8;
    const horizCount = 4;
    const barHeight = openingHeight * 0.94;
    const barWidth = openingWidth * 0.94;
    const bars = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.05, barHeight, 0.05),
      barMaterial,
      vertCount + horizCount,
    );
    bars.castShadow = false;
    bars.receiveShadow = false;

    let barIndex = 0;
    for (let i = 0; i < vertCount; i += 1) {
      const t = i / (vertCount - 1);
      const x = -barWidth * 0.5 + barWidth * t;
      tempEuler.set(0, 0, 0);
      tempQuaternion.setFromEuler(tempEuler);
      tempCrowdPosition.set(x, 0, 0.4);
      tempMatrix.compose(tempCrowdPosition, tempQuaternion, tempScale.set(1, 1, 1));
      bars.setMatrixAt(barIndex, tempMatrix);
      barIndex += 1;
    }
    for (let i = 0; i < horizCount; i += 1) {
      const t = i / (horizCount - 1);
      const y = -barHeight * 0.5 + barHeight * t;
      tempEuler.set(0, 0, Math.PI / 2);
      tempQuaternion.setFromEuler(tempEuler);
      tempCrowdPosition.set(0, y, 0.4);
      tempScale.set(1, barWidth / barHeight, 1);
      tempMatrix.compose(tempCrowdPosition, tempQuaternion, tempScale);
      bars.setMatrixAt(barIndex, tempMatrix);
      barIndex += 1;
    }
    bars.instanceMatrix.needsUpdate = true;
    group.add(bars);

    dressings.push({ group, bars, glow });
  }

  return dressings;
}

function buildDiscardedProps() {
  // Loose floor debris is disabled: it was reading as accidental clutter near
  // the gates and competing with the clean contact floor.
  return;

  // Battle debris lies flat in the sand: dropped shields, splintered planks,
  // and half-buried stones, nothing stands upright to catch the eye.
  const props = [
    { x: -12.5, z: 7.8, r: 0.36 },
    { x: 13.4, z: 6.2, r: -0.55 },
    { x: -15.1, z: -0.8, r: -0.22 },
    { x: 15.6, z: -2.1, r: 0.41 },
    { x: -13.8, z: -5.8, r: 0.48 },
    { x: 14.5, z: -6.4, r: -0.38 },
  ];

  // Gate cluster: 3 leaning spears, 2 stacked shields, 1 dropped helmet
  // placed near the rear-center hero gate, off the duel axis
  const gateCenter = ellipsePoint(17.2, 11.9, -Math.PI * 0.5, 0);
  const gateSpears = [
    { x: gateCenter.x - 1.8, z: gateCenter.z - 0.4, r: 0.28, lean: 0.22 },
    { x: gateCenter.x + 0.6, z: gateCenter.z - 0.6, r: -0.41, lean: 0.18 },
    { x: gateCenter.x + 2.1, z: gateCenter.z + 0.3, r: 0.15, lean: 0.25 },
  ];
  const gateShields = [
    { x: gateCenter.x - 0.5, z: gateCenter.z + 0.5, r: 0.12 },
    { x: gateCenter.x - 0.5, z: gateCenter.z + 0.5, r: 0.08 },
  ];
  const gateHelmet = { x: gateCenter.x + 1.2, z: gateCenter.z + 0.2, r: 0.7 };

  // shields: 6 debris + 2 gate stacked = 8 total instances
  const shieldCount = props.length + gateShields.length;
  const shields = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.74, 0.78, 0.07, 24),
    new THREE.MeshStandardMaterial({ color: 0x6f675f, roughness: 0.64, metalness: 0.48 }),
    shieldCount,
  );
  shields.castShadow = true;
  shields.receiveShadow = true;

  // planks: 6 debris + 3 gate spear shafts = 9 total instances
  const plankCount = props.length + gateSpears.length;
  const planks = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.14, 0.05, 2.1),
    new THREE.MeshStandardMaterial({ color: 0x4f3722, roughness: 0.95, metalness: 0.01 }),
    plankCount,
  );
  planks.receiveShadow = true;

  // rocks: 6 debris + 1 gate helmet = 7 total instances
  const rockCount = props.length + 1;
  const rocks = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.26, 12, 10),
    new THREE.MeshStandardMaterial({ color: 0x6b6157, roughness: 1, metalness: 0 }),
    rockCount,
  );
  rocks.receiveShadow = true;

  // chains: 8 instances
  const chains = new THREE.InstancedMesh(
    new THREE.TorusGeometry(0.22, 0.03, 8, 20),
    new THREE.MeshStandardMaterial({ color: 0x6f675f, roughness: 0.64, metalness: 0.48 }),
    8,
  );

  const _q = new THREE.Quaternion();
  const _s = new THREE.Vector3();
  const _m = new THREE.Matrix4();

  for (let i = 0; i < props.length; i += 1) {
    const item = props[i];
    _q.setFromEuler(new THREE.Euler(0.05, item.r, 0.04));
    _s.set(1, 1, 1);
    _m.compose(new THREE.Vector3(item.x, 0.06, item.z), _q, _s);
    shields.setMatrixAt(i, _m);

    _q.setFromEuler(new THREE.Euler(0, item.r * 1.4, 0));
    _s.set(1, 1, 1);
    _m.compose(new THREE.Vector3(item.x * 0.92, 0.04, item.z + 1.15), _q, _s);
    planks.setMatrixAt(i, _m);

    _q.setFromEuler(new THREE.Euler(0, item.r * 2.2, 0));
    _s.set(1.1, 0.32, 0.85);
    _m.compose(new THREE.Vector3(item.x * 0.96 + 0.3, 0.03, item.z - 0.9), _q, _s);
    rocks.setMatrixAt(i, _m);
  }

  // gate stacked shields
  for (let i = 0; i < gateShields.length; i += 1) {
    const gs = gateShields[i];
    _q.setFromEuler(new THREE.Euler(0.05, gs.r, 0.04));
    _s.set(1, 1, 1);
    _m.compose(new THREE.Vector3(gs.x, 0.06 + i * 0.08, gs.z), _q, _s);
    shields.setMatrixAt(props.length + i, _m);
    const bronzeColor = new THREE.Color(0x8d7244);
    shields.setColorAt(props.length + i, bronzeColor);
  }

  // gate spears as thin scaled planks (shaft) + metal tip via rock family
  for (let i = 0; i < gateSpears.length; i += 1) {
    const gs = gateSpears[i];
    _q.setFromEuler(new THREE.Euler(gs.lean, gs.r, 0));
    _s.set(0.18, 1, 0.18);
    _m.compose(new THREE.Vector3(gs.x, 0.9, gs.z), _q, _s);
    planks.setMatrixAt(props.length + i, _m);
    const leatherColor = new THREE.Color(0x7a4820);
    planks.setColorAt(props.length + i, leatherColor);
  }

  // gate helmet: rock instance with bronze tint
  _q.setFromEuler(new THREE.Euler(0, gateHelmet.r, 0));
  _s.set(0.88, 0.62, 0.88);
  _m.compose(new THREE.Vector3(gateHelmet.x, 0.16, gateHelmet.z), _q, _s);
  rocks.setMatrixAt(props.length, _m);
  rocks.setColorAt(props.length, new THREE.Color(0x8d7244));

  // chains, use seeded positions to match original deterministic layout
  const chainRng = [0.41, 0.72, 0.18, 0.56, 0.83, 0.29, 0.64, 0.07];
  for (let i = 0; i < 8; i += 1) {
    _q.setFromEuler(new THREE.Euler(Math.PI / 2, chainRng[i] * Math.PI, 0));
    _s.set(1, 1, 1);
    _m.compose(
      new THREE.Vector3((i % 2 === 0 ? -1 : 1) * (11.5 + chainRng[i] * 5.4), 0.08, -8 + i * 2.2),
      _q,
      _s,
    );
    chains.setMatrixAt(i, _m);
  }

  shields.instanceMatrix.needsUpdate = true;
  if (shields.instanceColor) shields.instanceColor.needsUpdate = true;
  planks.instanceMatrix.needsUpdate = true;
  if (planks.instanceColor) planks.instanceColor.needsUpdate = true;
  rocks.instanceMatrix.needsUpdate = true;
  if (rocks.instanceColor) rocks.instanceColor.needsUpdate = true;
  chains.instanceMatrix.needsUpdate = true;

  arenaRoot.add(shields);
  arenaRoot.add(planks);
  arenaRoot.add(rocks);
  arenaRoot.add(chains);
}

const ARENA_GUARD_POSTS = [
  { x: -10.8, z: -8.6, yaw: 0.7, side: 1 },
  { x: -8.9, z: -10.2, yaw: 0.3, side: -1 },
  { x: 10.7, z: -8.7, yaw: -0.7, side: -1 },
  { x: 8.8, z: -10.2, yaw: -0.3, side: 1 },
];

function buildGuardSpear({ scale = 1, handSide = 1 } = {}) {
  const group = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: 0x4a321f, roughness: 0.9, metalness: 0.01 });
  const iron = new THREE.MeshStandardMaterial({ color: 0x9aa0a6, roughness: 0.36, metalness: 0.82 });
  const bronze = new THREE.MeshStandardMaterial({ color: 0x9a6c31, roughness: 0.44, metalness: 0.7 });

  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.024 * scale, 0.024 * scale, 2.9 * scale, 8), wood);
  shaft.position.y = 1.48 * scale;
  group.add(shaft);

  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.055 * scale, 0.26 * scale, 8), iron);
  tip.position.y = 3.06 * scale;
  group.add(tip);

  const butt = new THREE.Mesh(new THREE.ConeGeometry(0.038 * scale, 0.16 * scale, 8), bronze);
  butt.rotation.x = Math.PI;
  butt.position.y = -0.04 * scale;
  group.add(butt);

  group.position.set(handSide * 0.32 * scale, 0.02 * scale, 0.04 * scale);
  group.rotation.z = handSide * 0.035;
  group.traverse((child) => {
    if (child.isMesh) {
      child.castShadow = true;
      child.receiveShadow = true;
    }
  });
  return group;
}

function buildProceduralArenaGuard({ side = 1 } = {}) {
  // Same silhouette language as the gladiator fallback: separated torso, arms,
  // knees, sandals, armor, and cloth, but dressed as arena security.
  const tunic = new THREE.MeshStandardMaterial({ color: 0x6e2a20, roughness: 0.92, metalness: 0.02 });
  const cloak = new THREE.MeshStandardMaterial({ color: 0x471b18, roughness: 0.88, metalness: 0.01, side: THREE.DoubleSide });
  const skin = new THREE.MeshStandardMaterial({ color: 0xbb8154, roughness: 0.85, metalness: 0 });
  const bronze = new THREE.MeshPhysicalMaterial({ color: 0xa87937, roughness: 0.42, metalness: 0.72, clearcoat: 0.08 });
  const leather = new THREE.MeshStandardMaterial({ color: 0x442819, roughness: 0.86, metalness: 0.04 });
  const darkMetal = new THREE.MeshStandardMaterial({ color: 0x4d3328, roughness: 0.58, metalness: 0.55 });

  const guard = new THREE.Group();
  guard.name = "proceduralArenaGuard";

  const torso = new THREE.Group();
  torso.position.y = 0.08;
  guard.add(torso);

  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.24, 0.78, 5, 12), skin);
  body.position.y = 1.08;
  body.scale.set(1.12, 1, 0.78);
  torso.add(body);

  const cuirass = new THREE.Mesh(new THREE.CapsuleGeometry(0.255, 0.56, 4, 12), bronze);
  cuirass.position.y = 1.18;
  cuirass.scale.set(1.08, 1, 0.68);
  torso.add(cuirass);

  const belt = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.026, 8, 18), darkMetal);
  belt.rotation.x = Math.PI / 2;
  belt.position.y = 0.82;
  torso.add(belt);

  const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.24, 0.42, 14), tunic);
  skirt.position.y = 0.64;
  torso.add(skirt);

  for (const offset of [-0.15, 0, 0.15]) {
    const flap = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.36, 0.026), tunic);
    flap.position.set(offset, 0.42, 0.18);
    flap.rotation.x = -0.12;
    torso.add(flap);
  }

  const cape = new THREE.Mesh(new THREE.PlaneGeometry(0.58, 1.04, 2, 8), cloak);
  cape.position.set(0, 0.95, -0.22);
  cape.rotation.x = 0.14;
  torso.add(cape);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.16, 14, 12), skin);
  head.position.y = 1.72;
  torso.add(head);

  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.18, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.6), bronze);
  helmet.position.y = 1.78;
  torso.add(helmet);

  const crest = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.24, 0.36), tunic);
  crest.position.y = 1.98;
  torso.add(crest);

  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.048, 0.07), darkMetal);
  visor.position.set(0, 1.7, 0.14);
  torso.add(visor);

  for (const armSide of [-1, 1]) {
    const shoulder = new THREE.Mesh(new THREE.SphereGeometry(0.115, 12, 10), bronze);
    shoulder.position.set(armSide * 0.34, 1.28, 0.02);
    shoulder.scale.set(1.18, 0.82, 1);
    torso.add(shoulder);

    const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.34, 4, 8), skin);
    upper.position.set(armSide * 0.42, 1.04, 0.03);
    upper.rotation.z = armSide * 0.18;
    torso.add(upper);

    const forearm = new THREE.Mesh(new THREE.CapsuleGeometry(0.052, 0.34, 4, 8), skin);
    forearm.position.set(armSide * 0.45, 0.74, 0.05);
    forearm.rotation.z = armSide * -0.06;
    torso.add(forearm);

    const bracer = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.064, 0.13, 10), leather);
    bracer.position.set(armSide * 0.46, 0.63, 0.05);
    torso.add(bracer);
  }

  const shield = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.055, 22), tunic);
  shield.rotation.set(Math.PI / 2, 0, 0);
  shield.position.set(-side * 0.45, 0.92, 0.24);
  torso.add(shield);
  const shieldRim = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.018, 8, 22), bronze);
  shieldRim.position.z = 0.034;
  shield.add(shieldRim);
  const shieldBoss = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 8), bronze);
  shieldBoss.position.z = 0.05;
  shieldBoss.scale.z = 0.45;
  shield.add(shieldBoss);

  guard.add(buildGuardSpear({ handSide: side }));

  for (const legSide of [-1, 1]) {
    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.42, 4, 8), skin);
    thigh.position.set(legSide * 0.14, 0.46, 0.02 + legSide * 0.02);
    thigh.rotation.z = legSide * 0.1;
    torso.add(thigh);

    const knee = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), skin);
    knee.position.set(legSide * 0.16, 0.22, 0.04);
    knee.scale.set(1, 0.76, 0.86);
    torso.add(knee);

    const calf = new THREE.Mesh(new THREE.CapsuleGeometry(0.058, 0.42, 4, 8), skin);
    calf.position.set(legSide * 0.17, 0.0, 0.03);
    calf.rotation.z = legSide * -0.06;
    torso.add(calf);

    const greave = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.28, 0.075), bronze);
    greave.position.set(legSide * 0.17, 0.04, 0.08);
    torso.add(greave);

    const foot = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 8), leather);
    foot.position.set(legSide * 0.18, -0.27, 0.13);
    foot.scale.set(1.75, 0.34, 0.68);
    foot.rotation.y = legSide * 0.28;
    torso.add(foot);
  }

  guard.traverse((child) => {
    if (child.isMesh) {
      child.castShadow = true;
      child.receiveShadow = true;
    }
  });

  return guard;
}

function buildGuards() {
  const group = new THREE.Group();
  group.name = "arenaSecurityGuards";

  for (const post of ARENA_GUARD_POSTS) {
    const guard = buildProceduralArenaGuard({ side: post.side });
    guard.position.set(post.x, GAME.sandSurfaceY + 0.05, post.z);
    guard.rotation.y = post.yaw;
    group.add(guard);
  }

  arenaRoot.add(group);
  return group;
}

function buildDust() {
  const count = Math.max(80, Math.round(sceneQuality.dustCount * 0.45));
  const positions = new Float32Array(count * 3);
  const dustData = [];

  for (let index = 0; index < count; index += 1) {
    const angle = Math.random() * Math.PI * 2;
    const radius = 2.5 + Math.random() * 15;
    const y = 0.16 + Math.random() * 1.38;
    positions[index * 3] = Math.cos(angle) * radius;
    positions[index * 3 + 1] = y;
    positions[index * 3 + 2] = Math.sin(angle) * radius * 0.65;
    dustData.push({
      angle,
      radius,
      baseY: y,
      speed: 0.12 + Math.random() * 0.22,
      wobble: Math.random() * Math.PI * 2,
    });
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));

  const material = new THREE.PointsMaterial({
    color: 0xc79255,
    map: softDiscTexture,
    size: 0.16,
    transparent: true,
    opacity: 0.18,
    depthWrite: false,
    alphaTest: 0.04,
  });

  const dust = new THREE.Points(geometry, material);
  arenaRoot.add(dust);

  return { dust, dustData };
}

// Procedural arena audio. Everything is synthesized through WebAudio, so there
// are no asset files to ship and it works offline / in test mode. The context
// is only created after a real user gesture; before that (and in headless
// runs) every call is a silent no-op, no autoplay warnings, no errors.
function createArenaAudio(clipUrls = {}) {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  let enabled = Boolean(AudioCtx);
  let gestureSeen = false;
  let muted = false;
  let ctx = null;
  let master = null;
  let crowdGain = null;
  let synthCrowdGain = null;
  let sampleCrowdGain = null;
  let noiseBuffer = null;
  let crowdBuffer = null;
  const MASTER_LEVEL = 0.72;

  // Recorded clips (block, crowd) decoded lazily after the first gesture. Any
  // that fail to load stay null and the matching synthesized effect is used, so
  // the arena still has sound offline / in headless test runs.
  const samples = { block: null, crowd: null };
  let samplesRequested = false;
  let crowdBedStarted = false;

  function makeNoiseBuffer(seconds = 2, warmth = 0.2) {
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < length; i += 1) {
      const white = Math.random() * 2 - 1;
      last = last * 0.982 + white * 0.018;
      data[i] = white * (1 - warmth) * 0.7 + last * warmth * 4.2;
    }
    return buffer;
  }

  function applyMasterLevel(immediate = false) {
    if (!master || !ctx) {
      return;
    }
    const target = muted ? 0 : MASTER_LEVEL;
    if (immediate) {
      master.gain.setValueAtTime(target, ctx.currentTime);
    } else {
      // Short ramp so muting/unmuting never clicks.
      master.gain.setTargetAtTime(target, ctx.currentTime, 0.04);
    }
  }

  function loadSamples() {
    if (samplesRequested || !ctx) {
      return;
    }
    samplesRequested = true;
    for (const [name, url] of Object.entries(clipUrls || {})) {
      if (!url || !(name in samples)) {
        continue;
      }
      fetch(url)
        .then((res) => (res.ok ? res.arrayBuffer() : Promise.reject(new Error(`audio ${res.status}`))))
        .then((data) => ctx.decodeAudioData(data))
        .then((decoded) => {
          samples[name] = decoded;
          if (name === "crowd") {
            startCrowdBed();
          }
        })
        .catch(() => {
          // Keep the synthesized fallback for this effect.
        });
    }
  }

  function startCrowdBed() {
    // Once the recorded arena loop decodes, fade it in and duck the synthesized
    // voice bands to a faint underlay. setCrowdLevel keeps driving overall level.
    if (crowdBedStarted || !ctx || !samples.crowd || !sampleCrowdGain) {
      return;
    }
    crowdBedStarted = true;
    const bed = ctx.createBufferSource();
    bed.buffer = samples.crowd;
    bed.loop = true;
    bed.connect(sampleCrowdGain);
    bed.start();
    const now = ctx.currentTime;
    sampleCrowdGain.gain.setTargetAtTime(1.8, now, 0.8);
    synthCrowdGain?.gain.setTargetAtTime(0.14, now, 0.8);
  }

  // One-shot playback of a decoded clip. Slight rate jitter per call keeps
  // repeated blocks/roars from sounding like a copy-pasted loop.
  function playSample(buffer, { gain = 1, rate = 1, offset = 0, duration = null, fadeOut = 0 } = {}) {
    if (!buffer || !ensure()) {
      return;
    }
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = rate;
    const g = ctx.createGain();
    g.gain.setValueAtTime(Math.max(gain, 0.0002), now);
    src.connect(g).connect(master);
    const startOffset = buffer.duration > 0 ? offset % buffer.duration : 0;
    src.start(now, Math.max(0, startOffset));
    if (duration != null) {
      if (fadeOut > 0) {
        g.gain.setValueAtTime(Math.max(gain, 0.0002), now + Math.max(0, duration - fadeOut));
        g.gain.exponentialRampToValueAtTime(0.0006, now + duration);
      }
      src.stop(now + duration + 0.02);
    }
  }

  function ensure() {
    if (!enabled || !gestureSeen) {
      return false;
    }
    if (!ctx) {
      try {
        ctx = new AudioCtx();
      } catch (err) {
        enabled = false;
        return false;
      }
      master = ctx.createGain();
      master.gain.value = muted ? 0 : MASTER_LEVEL;
      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -18;
      compressor.knee.value = 18;
      compressor.ratio.value = 4;
      compressor.attack.value = 0.004;
      compressor.release.value = 0.18;
      master.connect(compressor).connect(ctx.destination);
      noiseBuffer = makeNoiseBuffer(2, 0.16);
      crowdBuffer = makeNoiseBuffer(5, 0.86);

      // crowdGain is the overall crowd level (driven by setCrowdLevel). Two beds
      // feed it: the synthesized voice bands below (always present, the offline
      // fallback) and the recorded arena loop, which fades in via startCrowdBed()
      // once decoded and ducks the synth bands to a faint underlay.
      crowdGain = ctx.createGain();
      crowdGain.gain.value = 0.0001;
      crowdGain.connect(master);
      synthCrowdGain = ctx.createGain();
      synthCrowdGain.gain.value = 1;
      synthCrowdGain.connect(crowdGain);
      sampleCrowdGain = ctx.createGain();
      sampleCrowdGain.gain.value = 0.0001;
      sampleCrowdGain.connect(crowdGain);

      // Layer several differently paced vocal-frequency bands. Their slow,
      // unsynchronised swells read as many distant voices rather than wind or
      // a single static noise loop.
      [
        { freq: 190, q: 0.55, gain: 0.62, rate: 0.87, lfo: 0.13, depth: 0.13 },
        { freq: 430, q: 0.72, gain: 0.42, rate: 1.04, lfo: 0.19, depth: 0.1 },
        { freq: 880, q: 0.8, gain: 0.2, rate: 1.19, lfo: 0.27, depth: 0.055 },
      ].forEach((voiceBand) => {
        const bed = ctx.createBufferSource();
        bed.buffer = crowdBuffer;
        bed.loop = true;
        bed.playbackRate.value = voiceBand.rate;
        const filter = ctx.createBiquadFilter();
        filter.type = "bandpass";
        filter.frequency.value = voiceBand.freq;
        filter.Q.value = voiceBand.q;
        const bandGain = ctx.createGain();
        bandGain.gain.value = voiceBand.gain;
        const lfo = ctx.createOscillator();
        lfo.type = "sine";
        lfo.frequency.value = voiceBand.lfo;
        const lfoDepth = ctx.createGain();
        lfoDepth.gain.value = voiceBand.depth;
        lfo.connect(lfoDepth).connect(bandGain.gain);
        bed.connect(filter).connect(bandGain).connect(synthCrowdGain);
        bed.start();
        lfo.start();
      });

      // Kick off recorded-clip decoding and, if the crowd loop is already
      // available, swap it in for the synthesized bed.
      loadSamples();
      startCrowdBed();
    }
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
    return ctx.state === "running";
  }

  function burst({ type = "noise", freq = 200, dur = 0.12, gain = 0.4, filter = null, sweep = 0 }) {
    if (!ensure()) {
      return;
    }
    const now = ctx.currentTime;
    const g = ctx.createGain();
    g.gain.setValueAtTime(Math.max(gain, 0.0002), now);
    g.gain.exponentialRampToValueAtTime(0.0006, now + dur);
    let src;
    if (type === "noise") {
      src = ctx.createBufferSource();
      src.buffer = noiseBuffer;
      src.loop = true;
    } else {
      src = ctx.createOscillator();
      src.type = type;
      src.frequency.setValueAtTime(freq, now);
      if (sweep) {
        src.frequency.exponentialRampToValueAtTime(Math.max(20, freq * sweep), now + dur);
      }
    }
    let node = src;
    if (filter) {
      const f = ctx.createBiquadFilter();
      f.type = filter.type;
      f.frequency.value = filter.freq;
      if (filter.q != null) {
        f.Q.value = filter.q;
      }
      node = src.connect(f);
    }
    node.connect(g).connect(master);
    src.start(now);
    src.stop(now + dur + 0.02);
  }

  return {
    get enabled() {
      return enabled;
    },
    get muted() {
      return muted;
    },
    // Enable/disable all arena sound. Works before the context exists (the flag
    // is applied when it is created) and ramps to avoid clicks once it does.
    setMuted(next) {
      muted = Boolean(next);
      applyMasterLevel();
      return muted;
    },
    resume() {
      gestureSeen = true;
      ensure();
    },
    clash(strength = 1) {
      // Recorded steel-on-steel block when the clip is loaded; a small random
      // pitch/gain jitter keeps rapid parries from sounding identical. Falls back
      // to the synthesized clash below when the sample is unavailable.
      if (samples.block) {
        playSample(samples.block, {
          gain: clamp(strength, 0.35, 1.1) * 0.85,
          rate: 0.94 + Math.random() * 0.12,
        });
        return;
      }
      const pitch = 0.96 + Math.random() * 0.08;
      // Sword on shield: a dry scrape/strike plus short, inharmonic metal
      // resonances. Keeping every layer brief avoids a bell or arcade beep.
      burst({ type: "noise", dur: 0.038, gain: 0.2 * strength, filter: { type: "bandpass", freq: 3400 * pitch, q: 0.75 } });
      burst({ type: "noise", dur: 0.065, gain: 0.09 * strength, filter: { type: "bandpass", freq: 460 * pitch, q: 0.65 } });
      burst({ type: "triangle", freq: 620 * pitch, dur: 0.1, gain: 0.045 * strength, sweep: 0.72, filter: { type: "highpass", freq: 360 } });
      burst({ type: "sine", freq: 970 * pitch, dur: 0.075, gain: 0.025 * strength, sweep: 0.78, filter: { type: "highpass", freq: 560 } });
    },
    thud(strength = 1) {
      const pitch = 0.94 + Math.random() * 0.1;
      // Body contact: mostly low, filtered transients with a quiet chest thump.
      // This replaces the long 150 Hz oscillator that sounded like a cartoon boing.
      burst({ type: "noise", dur: 0.085, gain: 0.24 * strength, filter: { type: "lowpass", freq: 760 * pitch } });
      burst({ type: "noise", dur: 0.045, gain: 0.075 * strength, filter: { type: "bandpass", freq: 1550 * pitch, q: 0.7 } });
      burst({ type: "sine", freq: 82 * pitch, dur: 0.13, gain: 0.13 * strength, sweep: 0.58, filter: { type: "lowpass", freq: 180 } });
    },
    hit(strength = 1) {
      burst({ type: "sine", freq: 240, dur: 0.12, gain: 0.26 * strength, sweep: 0.45 });
      burst({ type: "noise", dur: 0.08, gain: 0.1 * strength, filter: { type: "bandpass", freq: 800, q: 1 } });
    },
    swing(strength = 1) {
      burst({ type: "noise", dur: 0.15, gain: 0.05 * strength, filter: { type: "bandpass", freq: 520, q: 0.8 } });
    },
    roar() {
      if (!ensure()) {
        return;
      }
      // Big recorded crowd reaction on a knockout, started from a random offset
      // and layered over the swelling ambient bed. Synth roar is the fallback.
      if (samples.crowd) {
        const headroom = Math.max(0, samples.crowd.duration - 3);
        playSample(samples.crowd, {
          gain: 0.9,
          rate: 0.99 + Math.random() * 0.03,
          offset: Math.random() * headroom,
          duration: 2.8,
          fadeOut: 1.7,
        });
        return;
      }
      const now = ctx.currentTime;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0006, now);
      g.gain.exponentialRampToValueAtTime(0.5, now + 0.35);
      g.gain.exponentialRampToValueAtTime(0.02, now + 2.4);
      const src = ctx.createBufferSource();
      src.buffer = noiseBuffer;
      src.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = "bandpass";
      f.frequency.setValueAtTime(420, now);
      f.frequency.exponentialRampToValueAtTime(900, now + 0.6);
      f.Q.value = 0.6;
      src.connect(f).connect(g).connect(master);
      src.start(now);
      src.stop(now + 2.6);
    },
    setCrowdLevel(level) {
      if (!crowdGain || !ctx) {
        return;
      }
      const target = clamp(0.022 + level * 0.052, 0.012, 0.13);
      crowdGain.gain.setTargetAtTime(target, ctx.currentTime, 0.65);
    },
  };
}

function buildImpactEffects() {
  const sparkCount = 130;
  const sparkPositions = new Float32Array(sparkCount * 3);
  sparkPositions.fill(-50);
  const sparkGeometry = new THREE.BufferGeometry();
  sparkGeometry.setAttribute("position", new THREE.BufferAttribute(sparkPositions, 3));
  const sparkData = Array.from({ length: sparkCount }, () => ({ life: 0, maxLife: 1, vx: 0, vy: 0, vz: 0 }));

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
  const bloodData = Array.from({ length: bloodCount }, () => ({ life: 0, maxLife: 1, vx: 0, vy: 0, vz: 0 }));

  const blood = new THREE.Points(
    bloodGeometry,
    new THREE.PointsMaterial({
      color: 0xa1120c,
      map: softDiscTexture,
      size: 0.21,
      transparent: true,
      opacity: 0.94,
      depthWrite: false,
      blending: THREE.NormalBlending,
    }),
  );
  blood.frustumCulled = false;
  arenaRoot.add(blood);

  const gritCount = 120;
  const gritPositions = new Float32Array(gritCount * 3);
  gritPositions.fill(-50);
  const gritGeometry = new THREE.BufferGeometry();
  gritGeometry.setAttribute("position", new THREE.BufferAttribute(gritPositions, 3));
  const gritData = Array.from({ length: gritCount }, () => ({ life: 0, maxLife: 1, vx: 0, vy: 0, vz: 0 }));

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

  const dustRing = new THREE.Mesh(
    new THREE.RingGeometry(0.8, 1.26, 48),
    new THREE.MeshBasicMaterial({
      color: 0xd5a46a,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
    }),
  );
  dustRing.rotation.x = -Math.PI / 2;
  dustRing.position.y = GAME.sandSurfaceY + 0.02;
  dustRing.visible = false;
  arenaRoot.add(dustRing);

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

  const bodySplash = new THREE.Mesh(
    new THREE.PlaneGeometry(3.7, 1.85),
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      map: bloodSpatterTexture,
      transparent: true,
      opacity: 0,
      depthTest: false,
      depthWrite: false,
      blending: THREE.NormalBlending,
      side: THREE.DoubleSide,
    }),
  );
  bodySplash.position.y = 1.55;
  bodySplash.renderOrder = 999;
  arenaRoot.add(bodySplash);

  const bloodFloorMarks = buildBloodFloorMarks();

  return {
    sparks,
    sparkData,
    sparkCount,
    blood,
    bloodData,
    bloodCount,
    bloodFloorMarks,
    grit,
    gritData,
    gritCount,
    dustRing,
    flash,
    bodySplash,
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
    directionalBias = 0.35,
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
    particle.vx = direction * speed * (directionalBias + Math.random() * 0.65) + (Math.random() - 0.5) * lateralSpread;
    particle.vy = upBias * (0.5 + Math.random() * 0.9) + speed * 0.22;
    particle.vz = lateral;
    particle.maxLife = lifeBase + Math.random() * lifeSpread;
    particle.life = particle.maxLife;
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

function spawnImpactParticles(position, direction, kind, strength) {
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
      count: Math.round(58 + strength * 54),
      speedBase: 2.1,
      speedSpread: 4.8,
      direction,
      lifeBase: 0.58,
      lifeSpread: 0.72,
      upBias: 2.9,
      lateralSpread: 1.9,
      directionalBias: 0.82,
      originSpreadX: 0.18,
      originSpreadY: 0.42,
      originSpreadZ: 0.28,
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
        positions.setXYZ(index, x, killY + 0.005, z);
        continue;
      }
      particle.life = 0;
      positions.setXYZ(index, 0, -50, 0);
      continue;
    }
    positions.setXYZ(index, x, y, z);
  }
  positions.needsUpdate = true;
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
  puff.mesh.position.set(x + (Math.random() - 0.5) * 0.16, GAME.sandSurfaceY + 0.075, z + (Math.random() - 0.5) * 0.1);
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

function buildSandMarks() {
  const marks = [];
  const geometry = new THREE.PlaneGeometry(1, 1);

  for (let index = 0; index < 96; index += 1) {
    const material = new THREE.MeshBasicMaterial({
      color: 0x6c492b,
      map: footprintTexture,
      transparent: true,
      opacity: 0,
      depthTest: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const mark = new THREE.Mesh(geometry, material);
    mark.rotation.x = -Math.PI / 2;
    mark.position.y = GAME.sandSurfaceY + 0.004;
    mark.renderOrder = -82;
    mark.visible = false;
    arenaRoot.add(mark);
    marks.push({
      mesh: mark,
      age: 999,
      life: 1,
      kind: "footprint",
      baseOpacity: 0,
      baseScaleX: 1,
      baseScaleY: 1,
    });
  }

  return marks;
}

function buildBloodFloorMarks() {
  const marks = [];
  const geometry = new THREE.PlaneGeometry(1, 1);

  for (let index = 0; index < 120; index += 1) {
    const material = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      map: index % 3 === 0 ? bloodSpatterTexture : bloodDropTexture,
      transparent: true,
      opacity: 0,
      depthTest: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const mark = new THREE.Mesh(geometry, material);
    mark.rotation.x = -Math.PI / 2;
    mark.position.y = GAME.sandSurfaceY + 0.006;
    mark.renderOrder = -80;
    mark.visible = false;
    arenaRoot.add(mark);
    marks.push({
      mesh: mark,
      age: 999,
      life: 1,
      baseOpacity: 0,
      baseScaleX: 1,
      baseScaleY: 1,
      settle: 1,
    });
  }

  return marks;
}

const BLOOD_FLOOR_DRY_SECONDS = 22;

function spawnBloodFloorMark(marks, x, z, direction = 1, strength = 0.5, kind = "drop") {
  if (!marks?.length) {
    return;
  }

  const mark =
    marks.find((candidate) => candidate.age >= candidate.life) ??
    marks.reduce((oldest, candidate) => (candidate.age > oldest.age ? candidate : oldest), marks[0]);

  const smear = kind === "smear";
  const splash = kind === "splash";
  mark.age = 0;
  mark.life = Infinity;
  mark.baseOpacity = clamp((splash ? 0.78 : smear ? 0.7 : 0.62) + strength * 0.18, 0.44, 0.92);
  mark.baseScaleX = (splash ? 0.62 : smear ? 0.46 : 0.16) + strength * (splash ? 0.42 : smear ? 0.32 : 0.2);
  mark.baseScaleY = (splash ? 0.38 : smear ? 0.18 : 0.12) + strength * (splash ? 0.26 : smear ? 0.16 : 0.12);
  mark.settle = 1.02 + Math.random() * 0.08;
  mark.mesh.position.set(x, GAME.sandSurfaceY + 0.006 + Math.random() * 0.002, z);
  mark.mesh.rotation.set(-Math.PI / 2, 0, direction > 0 ? -Math.PI / 2 : Math.PI / 2);
  mark.mesh.rotation.z += (Math.random() - 0.5) * (splash ? 1.4 : 0.7);
  mark.mesh.material.map = splash || smear ? bloodSpatterTexture : bloodDropTexture;
  mark.mesh.material.opacity = mark.baseOpacity;
  mark.mesh.scale.set(mark.baseScaleX, mark.baseScaleY, 1);
  mark.mesh.visible = true;
}

function spawnBloodFloorSplash(marks, x, z, direction = 1, strength = 1) {
  if (!marks?.length) {
    return;
  }

  spawnBloodFloorMark(marks, x + direction * 0.25, z, direction, 0.75 + strength * 0.35, "splash");
  const smearCount = Math.round(3 + strength * 3);
  for (let index = 0; index < smearCount; index += 1) {
    const travel = Math.pow(Math.random(), 0.65) * (0.75 + strength * 1.2);
    const fan = (Math.random() - 0.5) * (0.45 + travel * 0.45);
    spawnBloodFloorMark(marks, x + direction * (0.2 + travel), z + fan, direction, 0.42 + Math.random() * 0.5, "smear");
  }
}

function updateBloodFloorMarks(marks, dt) {
  for (const mark of marks) {
    if (mark.age >= mark.life) {
      mark.mesh.visible = false;
      mark.mesh.material.opacity = 0;
      continue;
    }

    mark.age += dt;
    const progress = clamp(mark.age / BLOOD_FLOOR_DRY_SECONDS, 0, 1);
    const darken = 1 - smoothstep(0.08, 0.5, progress) * 0.16;
    const dryMatte = 1 - smoothstep(0.4, 1, progress) * 0.08;
    mark.mesh.material.opacity = mark.baseOpacity * dryMatte;
    mark.mesh.material.color.setRGB(0.95 * darken, 0.055 * darken, 0.04 * darken);
    const settle = mix(1, mark.settle, smoothstep(0, 0.22, progress));
    mark.mesh.scale.set(mark.baseScaleX * settle, mark.baseScaleY * settle, 1);
  }
}

function clearBloodFloorMarks(marks) {
  for (const mark of marks ?? []) {
    mark.age = mark.life;
    mark.mesh.visible = false;
    mark.mesh.material.opacity = 0;
  }
}

// A dark pool that spreads under a fighter once he is knocked down and stays
// (like the floor spatter) until the next fight clears the sand.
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
  const scale = 0.7 + eased * 3.0;
  pool.mesh.scale.set(scale, scale * 0.64, 1);
  pool.mesh.material.opacity = 0.74 * clamp(pool.age / 0.45, 0, 1);
  pool.mesh.material.color.setRGB(0.4, 0.02, 0.014);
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
  const geometry = new THREE.CircleGeometry(0.13, 6);
  const mesh = new THREE.InstancedMesh(
    geometry,
    new THREE.MeshBasicMaterial({ vertexColors: false, side: THREE.DoubleSide, transparent: true, opacity: 0.96 }),
    count,
  );
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  const palette = [0xd9436b, 0xf0f0e6, 0xf2c14e, 0xc23b52, 0xe89ab4, 0xf7e7a1];
  const data = [];
  for (let i = 0; i < count; i += 1) {
    tempColor.setHex(palette[i % palette.length]);
    mesh.setColorAt(i, tempColor);
    data.push({ active: false, pos: new THREE.Vector3(0, -50, 0), vel: new THREE.Vector3(), spin: 0, spinRate: 0, tilt: 0, rested: false });
  }
  hideAllPetals(mesh, data);
  if (mesh.instanceColor) {
    mesh.instanceColor.needsUpdate = true;
  }
  arenaRoot.add(mesh);
  return { mesh, data, count };
}

function hideAllPetals(mesh, data) {
  for (let i = 0; i < data.length; i += 1) {
    tempQuaternion.identity();
    tempMatrix.compose(new THREE.Vector3(0, -50, 0), tempQuaternion, new THREE.Vector3(0.001, 0.001, 0.001));
    mesh.setMatrixAt(i, tempMatrix);
  }
  mesh.instanceMatrix.needsUpdate = true;
}

function spawnThrownPetals(petals, howMany = 48) {
  if (!petals) {
    return;
  }
  let spawned = 0;
  for (const petal of petals.data) {
    if (spawned >= howMany) {
      break;
    }
    if (petal.active) {
      continue;
    }
    // Launch from a random point along the near stands, arcing in toward the sand.
    const angle = Math.random() * Math.PI * 2;
    const radius = 9 + Math.random() * 4;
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
    petal.active = true;
    spawned += 1;
  }
}

function updateThrownPetals(petals, dt) {
  if (!petals) {
    return;
  }
  let anyActive = false;
  for (let i = 0; i < petals.data.length; i += 1) {
    const petal = petals.data[i];
    if (!petal.active) {
      continue;
    }
    anyActive = true;
    if (!petal.rested) {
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
    }
    const flat = petal.rested;
    tempQuaternion.setFromEuler(
      new THREE.Euler(flat ? -Math.PI / 2 : petal.tilt + petal.spin * 0.4, petal.spin, flat ? 0 : petal.spin * 0.6),
    );
    tempScale.set(1, 1, 1);
    tempMatrix.compose(petal.pos, tempQuaternion, tempScale);
    petals.mesh.setMatrixAt(i, tempMatrix);
  }
  if (anyActive) {
    petals.mesh.instanceMatrix.needsUpdate = true;
  }
}

function clearThrownPetals(petals) {
  if (!petals) {
    return;
  }
  for (const petal of petals.data) {
    petal.active = false;
    petal.rested = false;
    petal.pos.set(0, -50, 0);
  }
  hideAllPetals(petals.mesh, petals.data);
}

function markConfig(kind, strength) {
  if (kind === "scuff") {
    return {
      texture: scuffTexture,
      width: 0.88 + strength * 0.42,
      length: 0.36 + strength * 0.18,
      opacity: 0.16 + strength * 0.08,
      life: 24 + strength * 7,
      color: 0x6d4828,
    };
  }

  if (kind === "impact") {
    return {
      texture: impactSandTexture,
      width: 0.95 + strength * 0.38,
      length: 0.62 + strength * 0.28,
      opacity: 0.18 + strength * 0.08,
      life: 28 + strength * 7,
      color: 0x624023,
    };
  }

  if (kind === "blood") {
    return {
      texture: bloodSpatterTexture,
      width: 0.74 + strength * 0.38,
      length: 0.46 + strength * 0.24,
      opacity: 0.7 + strength * 0.12,
      life: Infinity,
      color: 0xffffff,
    };
  }

  if (kind === "bloodDrop") {
    return {
      texture: bloodDropTexture,
      width: 0.18 + strength * 0.34,
      length: 0.14 + strength * 0.3,
      opacity: 0.72 + strength * 0.16,
      life: Infinity,
      color: 0xffffff,
    };
  }

  if (kind === "landing") {
    return {
      texture: impactSandTexture,
      width: 0.74 + strength * 0.24,
      length: 0.48 + strength * 0.18,
      opacity: 0.16 + strength * 0.07,
      life: 22 + strength * 6,
      color: 0x684527,
    };
  }

  return {
    texture: footprintTexture,
    width: 0.34 + strength * 0.1,
    length: 0.7 + strength * 0.16,
    opacity: 0.14 + strength * 0.07,
    life: 26 + strength * 8,
    color: 0x6c492b,
  };
}

function spawnSandMark(marks, x, z, facing, kind = "footprint", strength = 1, lateral = 0) {
  if (!marks?.length) {
    return;
  }

  const mark =
    marks.find((candidate) => candidate.age >= candidate.life) ??
    marks.reduce((oldest, candidate) => (candidate.age > oldest.age ? candidate : oldest), marks[0]);

  if (!mark) {
    return;
  }

  const config = markConfig(kind, strength);
  const jitter = (Math.random() - 0.5) * 0.18;
  mark.age = 0;
  mark.life = config.life;
  mark.baseOpacity = config.opacity;
  mark.kind = kind;
  mark.mesh.position.set(x, GAME.sandSurfaceY + 0.004 + Math.random() * 0.002, z + lateral);
  mark.mesh.rotation.set(-Math.PI / 2, 0, (facing === 1 ? -Math.PI / 2 : Math.PI / 2) + jitter);
  mark.baseScaleX = config.width * (0.92 + Math.random() * 0.16);
  mark.baseScaleY = config.length * (0.9 + Math.random() * 0.18);
  mark.mesh.scale.set(mark.baseScaleX, mark.baseScaleY, 1);
  mark.mesh.material.map = config.texture;
  mark.mesh.material.color.setHex(config.color);
  mark.mesh.material.opacity = config.opacity;
  mark.mesh.material.needsUpdate = true;
  mark.mesh.visible = true;
}

function updateSandMarks(marks, dt) {
  for (const mark of marks) {
    mark.age += dt;
    if (mark.age >= mark.life) {
      mark.mesh.material.opacity = 0;
      mark.mesh.visible = false;
      continue;
    }

    const bloodLike = mark.kind === "blood" || mark.kind === "bloodDrop";
    const progress = bloodLike ? clamp(mark.age / BLOOD_FLOOR_DRY_SECONDS, 0, 1) : mark.age / mark.life;
    const fade = bloodLike ? 1 - smoothstep(0.4, 1, progress) * 0.08 : 1 - Math.pow(progress, 1.7);
    const settle = mark.kind === "footprint" ? 1 : bloodLike ? 1 + progress * 0.018 : 1 + progress * 0.06;
    mark.mesh.material.opacity = mark.baseOpacity * fade;
    mark.mesh.scale.set(mark.baseScaleX * settle, mark.baseScaleY * settle, 1);
  }
}

function clearSandMarks(marks) {
  for (const mark of marks) {
    mark.age = mark.life;
    mark.mesh.material.opacity = 0;
    mark.mesh.visible = false;
  }
}

function buildDamagePopups() {
  const popups = [];
  for (let index = 0; index < 10; index += 1) {
    const canvasEl = document.createElement("canvas");
    canvasEl.width = 256;
    canvasEl.height = 128;
    const texture = new THREE.CanvasTexture(canvasEl);
    texture.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: texture,
        transparent: true,
        opacity: 0,
        depthTest: true,
        depthWrite: false,
        fog: false,
        toneMapped: false,
      }),
    );
    sprite.scale.set(1.5, 0.75, 1);
    sprite.renderOrder = 1200;
    sprite.visible = false;
    arenaRoot.add(sprite);
    popups.push({ sprite, texture, canvasEl, age: 1, life: 1, baseScale: 1, driftX: 0 });
  }
  return popups;
}

function drawPopupText(popup, text, color) {
  const context = popup.canvasEl.getContext("2d");
  context.clearRect(0, 0, 256, 128);
  context.font = "900 60px 'Cinzel', 'Arial Black', serif";
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.lineWidth = 11;
  context.lineJoin = "round";
  context.strokeStyle = "rgba(22, 9, 4, 0.94)";
  context.strokeText(text, 128, 66);
  context.fillStyle = color;
  context.fillText(text, 128, 66);
  popup.texture.needsUpdate = true;
}

function spawnDamagePopup(x, y, z, text, color, scale = 1) {
  const popup = damagePopups.find((candidate) => candidate.age >= candidate.life) ?? damagePopups[0];
  drawPopupText(popup, text, color);
  popup.age = 0;
  popup.life = 0.95;
  popup.baseScale = scale;
  popup.driftX = (Math.random() - 0.5) * 0.5;
  popup.sprite.position.set(x, y, z);
  popup.sprite.visible = true;
  popup.sprite.material.opacity = 0;
}

function updateDamagePopups(dt) {
  for (const popup of damagePopups) {
    if (popup.age >= popup.life) {
      if (popup.sprite.visible) {
        popup.sprite.visible = false;
        popup.sprite.material.opacity = 0;
      }
      continue;
    }
    popup.age += dt;
    const progress = clamp(popup.age / popup.life, 0, 1);
    const appear = smoothstep(0, 0.14, progress);
    const fade = 1 - smoothstep(0.55, 1, progress);
    popup.sprite.material.opacity = appear * fade;
    popup.sprite.position.y += dt * (1.5 - progress * 0.8);
    popup.sprite.position.x += popup.driftX * dt;
    const pop = (1.32 - easeOutQuad(Math.min(progress * 3, 1)) * 0.32) * popup.baseScale;
    popup.sprite.scale.set(1.5 * pop, 0.75 * pop, 1);
  }
}

function createFighter({ accentColor, armorColor, side, shieldType }) {
  const root = new THREE.Group();
  const torso = new THREE.Group();
  root.add(torso);
  const clothPieces = [];

  const skin = new THREE.MeshStandardMaterial({ color: 0xd4a273, roughness: 0.95 });
  const armor = new THREE.MeshPhysicalMaterial({
    color: armorColor,
    roughness: 0.34,
    metalness: 0.68,
    clearcoat: 0.34,
  });
  const cloth = new THREE.MeshStandardMaterial({
    color: accentColor,
    roughness: 0.8,
    metalness: 0.02,
  });
  const bronze = new THREE.MeshPhysicalMaterial({
    color: 0xb8894a,
    roughness: 0.36,
    metalness: 0.7,
    clearcoat: 0.2,
  });
  const darkMetal = new THREE.MeshPhysicalMaterial({
    color: 0xcfd2d6,
    roughness: 0.32,
    metalness: 0.86,
    clearcoat: 0.18,
  });
  const plumeFiber = new THREE.MeshStandardMaterial({
    color: accentColor,
    roughness: 1,
    metalness: 0,
  });
  const toenail = new THREE.MeshStandardMaterial({ color: 0xf0d8bd, roughness: 0.78 });

  const chest = new THREE.Mesh(new THREE.CapsuleGeometry(0.72, 1.95, 5, 12), skin);
  chest.position.y = 2.6;
  chest.castShadow = true;
  torso.add(chest);

  const cuirass = new THREE.Mesh(new THREE.CapsuleGeometry(0.76, 1.35, 4, 12), armor);
  cuirass.position.y = 2.55;
  cuirass.scale.set(1, 1, 0.68);
  cuirass.castShadow = true;
  torso.add(cuirass);

  const belt = new THREE.Mesh(new THREE.TorusGeometry(0.72, 0.06, 10, 28), bronze);
  belt.rotation.x = Math.PI / 2;
  belt.position.y = 1.94;
  torso.add(belt);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.42, 28, 22), armor);
  head.position.y = 4.05;
  head.scale.set(1.04, 0.9, 1.12);
  head.castShadow = true;
  torso.add(head);

  const helmetBand = new THREE.Mesh(new THREE.TorusGeometry(0.43, 0.035, 10, 36), darkMetal);
  helmetBand.position.set(0, 4.03, 0);
  helmetBand.scale.set(1.05, 1.18, 1);
  helmetBand.rotation.x = Math.PI / 2;
  helmetBand.castShadow = true;
  torso.add(helmetBand);

  const crest = new THREE.Group();
  crest.position.set(0, 4.47, 0);
  torso.add(crest);
  const crestHolder = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.14, 1.02), darkMetal);
  crestHolder.castShadow = true;
  crest.add(crestHolder);
  for (let index = 0; index < 11; index += 1) {
    const t = index / 10;
    const arc = Math.sin(t * Math.PI);
    const z = -0.48 + index * 0.096;
    const clump = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), plumeFiber);
    clump.position.set(((index % 3) - 1) * 0.035, 0.13 + arc * 0.2, z);
    clump.scale.set(0.95 + arc * 0.45, 1.55 + arc * 0.8, 0.72);
    clump.castShadow = true;
    crest.add(clump);
    const strand = new THREE.Mesh(new THREE.CapsuleGeometry(0.018, 0.34 + arc * 0.16, 4, 7), plumeFiber);
    strand.position.set((index % 2 === 0 ? -1 : 1) * (0.085 + arc * 0.03), 0.17 + arc * 0.22, z);
    strand.rotation.set((t - 0.5) * 0.75, 0, (index % 2 === 0 ? -1 : 1) * (0.24 + arc * 0.16));
    strand.castShadow = true;
    crest.add(strand);
  }

  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.16, 0.18), bronze);
  visor.position.set(0, 3.95, 0.38);
  torso.add(visor);

  const shoulderLeft = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.24, 0.52), armor);
  shoulderLeft.position.set(-0.78, 3.24, 0);
  shoulderLeft.castShadow = true;
  torso.add(shoulderLeft);

  const shoulderRight = shoulderLeft.clone();
  shoulderRight.position.x = 0.78;
  torso.add(shoulderRight);

  const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.84, 0.62, 1.05, 20), cloth);
  skirt.position.y = 1.56;
  skirt.castShadow = true;
  torso.add(skirt);

  const swordArm = new THREE.Group();
  swordArm.position.set(0.92 * side, 2.9, 0.12);
  torso.add(swordArm);

  const swordUpper = new THREE.Mesh(new THREE.CapsuleGeometry(0.13, 0.96, 4, 8), armor);
  swordUpper.rotation.z = Math.PI / 2;
  swordUpper.castShadow = true;
  swordArm.add(swordUpper);

  const blade = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.07, 2.7), bronze);
  blade.position.set(1.42 * side, -0.08, 0);
  blade.rotation.z = Math.PI / 2;
  blade.castShadow = true;
  swordArm.add(blade);

  const weaponTrail = new THREE.Mesh(
    new THREE.PlaneGeometry(2.8, 0.85),
    new THREE.MeshBasicMaterial({
      color: accentColor,
      map: slashTexture,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    }),
  );
  weaponTrail.position.set(1.36 * side, -0.06, -0.12);
  weaponTrail.rotation.set(0, 0, Math.PI / 2);
  weaponTrail.visible = ENABLE_SWORD_TRAIL;
  swordArm.add(weaponTrail);

  const shieldArm = new THREE.Group();
  shieldArm.position.set(-0.88 * side, 2.82, 0.2);
  torso.add(shieldArm);

  const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.14, 0.96, 4, 8), armor);
  arm.rotation.z = Math.PI / 2;
  arm.castShadow = true;
  shieldArm.add(arm);

  let shield;
  if (shieldType === "rect") {
    shield = new THREE.Mesh(new THREE.BoxGeometry(1.16, 1.64, 0.16), armor);
    shield.position.set(-0.92 * side, -0.02, 0.04);
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.26, 0.04), bronze);
    bar.position.set(0, 0, 0.11);
    shield.add(bar);
    const trim = new THREE.Mesh(new THREE.BoxGeometry(1.22, 1.7, 0.04), bronze);
    trim.position.set(0, 0, 0.1);
    shield.add(trim);
  } else {
    shield = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 0.18, 32), armor);
    shield.rotation.z = Math.PI / 2;
    shield.position.set(-0.82 * side, 0, 0);
    const boss = new THREE.Mesh(new THREE.SphereGeometry(0.18, 16, 16), bronze);
    boss.position.set(0, 0, 0.12);
    shield.add(boss);
    const trim = new THREE.Mesh(new THREE.TorusGeometry(0.76, 0.05, 8, 30), bronze);
    trim.rotation.x = Math.PI / 2;
    trim.position.set(0, 0, 0.1);
    shield.add(trim);
  }
  shield.castShadow = true;
  shieldArm.add(shield);

  const leftLeg = new THREE.Group();
  leftLeg.position.set(-0.35, 1.1, 0);
  torso.add(leftLeg);

  const rightLeg = new THREE.Group();
  rightLeg.position.set(0.35, 1.1, 0);
  torso.add(rightLeg);

  const leftThigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 1.22, 5, 10), skin);
  leftThigh.position.y = -0.72;
  leftThigh.castShadow = true;
  leftLeg.add(leftThigh);

  const rightThigh = leftThigh.clone();
  rightLeg.add(rightThigh);

  const leftGreave = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.78, 0.24), bronze);
  leftGreave.position.set(0, -1.2, 0.06);
  leftLeg.add(leftGreave);

  const rightGreave = leftGreave.clone();
  rightLeg.add(rightGreave);

  for (const [legGroup, kneeSide] of [
    [leftLeg, -1],
    [rightLeg, 1],
  ]) {
    const kneeJoint = new THREE.Mesh(new THREE.SphereGeometry(0.18, 16, 12), skin);
    kneeJoint.name = kneeSide < 0 ? "fallbackLeftKneeJoint" : "fallbackRightKneeJoint";
    kneeJoint.position.set(0, -1.2, 0.035);
    kneeJoint.scale.set(1.08, 0.72, 0.92);
    kneeJoint.castShadow = true;
    legGroup.add(kneeJoint);

    const patella = new THREE.Mesh(new THREE.SphereGeometry(0.105, 12, 8), skin);
    patella.name = kneeSide < 0 ? "fallbackLeftPatella" : "fallbackRightPatella";
    patella.position.set(0, -1.18, 0.19);
    patella.scale.set(1.15, 0.48, 0.36);
    patella.castShadow = true;
    legGroup.add(patella);
  }

  for (const [legGroup, footSide] of [
    [leftLeg, -1],
    [rightLeg, 1],
  ]) {
    const foot = new THREE.Group();
    foot.position.set(0, -1.66, 0.0);
    legGroup.add(foot);

    // Reference-style human foot (mirrors the GLTF rig in
    // scripts/generate_assets.mjs): a single long, thin, FLAT sandal built
    // long-along local +x, then yawed by footShape so heel->toe reads across the
    // screen in profile toward the opponent, instead of the old chunky block
    // that foreshortened into a horse-hoof stub. The -0.9 yaw cancels the ~0.9rad
    // cumulative body turn of the 3/4 stance (see generate_assets.mjs for the
    // measured derivation); this fallback only flashes before the GLTF loads, so
    // the value is the primary rig's best-effort match. Dark leather caliga
    // contrasts with the skin leg, skin toes/heel peek out front and back.
    // Local axes: +x = heel(-)->toe(+), y = up, z = lateral width.
    const footLeather = new THREE.MeshStandardMaterial({ color: 0x4c2d1a, roughness: 0.9 });
    const footLeatherMid = new THREE.MeshStandardMaterial({ color: 0x7a4a2b, roughness: 0.85 });
    const footShape = new THREE.Group();
    footShape.rotation.set(0, -0.9 + footSide * 0.28, 0);
    foot.add(footShape);

    const addFootMesh = (geo, mat, pos, rot) => {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(...pos);
      if (rot) mesh.rotation.set(...rot);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      footShape.add(mesh);
      return mesh;
    };

    // Coherent fallback silhouette: one thin sole, one instep, one toe shelf.
    // Avoid bead-toes here too; the GLTF uses shallow cuts instead.
    addFootMesh(new THREE.SphereGeometry(0.14, 18, 10), footLeather, [0.2, -0.155, 0], null).scale.set(4.85, 0.1, 1.04);
    addFootMesh(new THREE.SphereGeometry(0.16, 22, 12), skin, [0.13, -0.055, footSide * -0.012], null).scale.set(2.72, 0.44, 0.66);
    addFootMesh(new THREE.SphereGeometry(0.13, 18, 10), skin, [0.53, -0.055, footSide * -0.004], null).scale.set(1.68, 0.24, 1.04);
    addFootMesh(new THREE.SphereGeometry(0.09, 14, 10), skin, [-0.28, -0.064, footSide * 0.01], null).scale.set(0.94, 0.42, 0.66);
    addFootMesh(new THREE.SphereGeometry(0.055, 14, 8), skin, [0.74, -0.045, footSide * -0.108], null).scale.set(0.95, 0.24, 0.58);

    for (let creaseIndex = 0; creaseIndex < 4; creaseIndex += 1) {
      addFootMesh(
        new THREE.BoxGeometry(0.01, 0.012, 0.07 - creaseIndex * 0.008),
        toenail,
        [0.72 - creaseIndex * 0.018, -0.018, footSide * (-0.068 + creaseIndex * 0.044)],
        [0, footSide * 0.08, 0],
      ).scale.set(0.7, 0.45, 1);
    }

    for (const [strapX, strapLength, strapRadius] of [
      [-0.08, 0.24, 0.024],
      [0.22, 0.31, 0.026],
      [0.42, 0.3, 0.024],
    ]) {
      addFootMesh(new THREE.CapsuleGeometry(strapRadius, strapLength, 4, 8), footLeatherMid, [strapX, 0.012, 0], [
        Math.PI / 2,
        0,
        footSide * 0.035,
      ]);
    }
  }

  for (const offset of [-0.22, 0.22]) {
    const clothStrip = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 1.25, 2, 8), cloth);
    clothStrip.position.set(offset, 1.18, 0.56);
    tagAnimatedCloth(clothStrip, { phase: offset > 0 ? 0.2 : 0.8, amplitude: 0.03 });
    torso.add(clothStrip);
    clothPieces.push(clothStrip);
  }

  const arenaMarker = new THREE.Mesh(
    new THREE.RingGeometry(1.05, 1.36, 40),
    new THREE.MeshBasicMaterial({
      color: accentColor,
      map: smokeTexture,
      transparent: true,
      opacity: 0.1,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  arenaMarker.rotation.x = -Math.PI / 2;
  arenaMarker.position.y = 0.06;
  arenaMarker.visible = false;
  root.add(arenaMarker);

  const groundShadow = new THREE.Mesh(
    new THREE.CircleGeometry(1.34, 36),
    new THREE.MeshBasicMaterial({
      color: 0x1f1209,
      map: softDiscTexture,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      depthTest: true,
    }),
  );
  groundShadow.rotation.x = -Math.PI / 2;
  groundShadow.position.y = 0.04;
  groundShadow.renderOrder = -97;
  groundShadow.visible = true;
  root.add(groundShadow);

  const accentLight = new THREE.PointLight(accentColor, 0.75, 7, 2);
  accentLight.position.set(0, 2.8, 0.8);
  root.add(accentLight);

  root.scale.setScalar(FIGHTER_VISUAL_SCALE);
  const motion = createMotionState();

  return {
    root,
    motionRoot: root,
    poseRoot: root,
    torso,
    swordArm,
    shieldArm,
    leftLeg,
    rightLeg,
    arenaMarker,
    groundShadow,
    weaponTrail,
    accentLight,
    clothPieces,
    motion,
    flashMaterials: collectFlashMaterials(root),
    lastHurtFlash: 0,
    usingClips: false,
    assetBacked: false,
  };
}

function namedNode(root, name) {
  return root.getObjectByName(name) ?? null;
}

function collectNamedNodes(root, prefix) {
  const results = [];
  root.traverse((child) => {
    if (child.name && child.name.startsWith(prefix)) {
      results.push(child);
    }
  });
  return results;
}

function createHorsehairTexture(accentColor, variant = 0, mode = "arc") {
  const canvasEl = document.createElement("canvas");
  canvasEl.width = 256;
  canvasEl.height = 256;
  const context = canvasEl.getContext("2d");
  const color = new THREE.Color(accentColor);
  const r = Math.round(color.r * 255);
  const g = Math.round(color.g * 255);
  const b = Math.round(color.b * 255);
  const rand = (index, salt = 0) => {
    const value = Math.sin((index + 1) * 91.17 + (variant + 3) * 37.41 + salt * 19.73) * 43758.5453;
    return value - Math.floor(value);
  };
  const strandStroke = (rootX, rootY, midX, midY, tipX, tipY, alpha, width, shade) => {
    const gradient = context.createLinearGradient(rootX, rootY, tipX, tipY);
    gradient.addColorStop(0, `rgba(${Math.round(r * shade * 0.8)}, ${Math.round(g * shade * 0.8)}, ${Math.round(b * shade * 0.8)}, ${alpha})`);
    gradient.addColorStop(0.45, `rgba(${Math.round(r * shade)}, ${Math.round(g * shade)}, ${Math.round(b * shade)}, ${alpha})`);
    gradient.addColorStop(1, `rgba(${Math.round(r * shade)}, ${Math.round(g * shade)}, ${Math.round(b * shade)}, ${alpha * 0.5})`);
    context.strokeStyle = gradient;
    // Two passes fake a taper: thick root-to-mid stroke under a thin full-length one.
    context.lineWidth = width;
    context.beginPath();
    context.moveTo(rootX, rootY);
    context.quadraticCurveTo(midX, midY, (midX + tipX) * 0.5, (midY + tipY) * 0.5);
    context.stroke();
    context.lineWidth = Math.max(0.4, width * 0.55);
    context.beginPath();
    context.moveTo(rootX, rootY);
    context.quadraticCurveTo(midX, midY, tipX, tipY);
    context.stroke();
  };

  context.clearRect(0, 0, 256, 256);
  context.lineCap = "round";
  context.lineJoin = "round";

  // NOTE: these textures render vertically flipped (flipY:false on panels and
  // sprites), so canvas-down is render-up. Roots drawn at the canvas TOP sit at
  // the visual BOTTOM of the plume, and vice versa.

  // Soft core mass so gaps between strands don't punch through to the sky.
  context.filter = "blur(10px)";
  for (let index = 0; index < 14; index += 1) {
    const x = 96 + rand(index, 1) * 64;
    const y = mode === "drape" ? 128 + rand(index, 2) * 64 : 88 + rand(index, 2) * 60;
    const radiusX = 18 + rand(index, 3) * 22;
    const radiusY = 24 + rand(index, 4) * 26;
    const gradient = context.createRadialGradient(x, y, 2, x, y, Math.max(radiusX, radiusY));
    gradient.addColorStop(0, `rgba(${Math.round(r * 0.72)}, ${Math.round(g * 0.72)}, ${Math.round(b * 0.72)}, ${0.14 + rand(index, 5) * 0.1})`);
    gradient.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
    context.fillStyle = gradient;
    context.beginPath();
    context.ellipse(x, y, radiusX, radiusY, rand(index, 6) * Math.PI * 0.2, 0, Math.PI * 2);
    context.fill();
  }
  context.filter = "none";

  if (mode === "drape") {
    // Hanging side locks: roots at the canvas bottom (renders at the sprite
    // top, against the comb), strands fall render-down bowing slightly outward.
    for (let index = 0; index < 150; index += 1) {
      const rootX = 84 + rand(index, 7) * 88;
      const rootY = 210 - rand(index, 8) * 14;
      const drop = 96 + rand(index, 9) * 74;
      const bow = (rootX - 128) * (0.3 + rand(index, 10) * 0.2) + (rand(index, 24) - 0.5) * 14;
      const tipX = rootX + bow;
      const tipY = rootY - drop;
      const midX = rootX + bow * 0.22;
      const midY = rootY - drop * (0.5 + rand(index, 12) * 0.12);
      strandStroke(rootX, rootY, midX, midY, tipX, tipY, 0.3 + rand(index, 13) * 0.4, 0.7 + rand(index, 14) * 1.0, 0.62 + rand(index, 15) * 0.55);
    }
  } else {
    // Fountain arc: strands rise from a tight root band (canvas top = render
    // bottom), then the tips hook back canvas-up (= render-down droop). Strands
    // rooted off-center bend further and droop lower, center ones stay taller.
    // Undercoat first: short thick strands packing the body of the plume.
    const sweep = (rand(0, 40) - 0.5) * 18;
    for (let index = 0; index < 190; index += 1) {
      const rootX = 84 + rand(index, 27) * 88;
      const rootY = 58 + rand(index, 28) * 14;
      const lean = (rootX - 128) / 46;
      const rise = 56 + rand(index, 29) * 44;
      const bend = lean * (10 + rand(index, 30) * 10) + sweep * 0.6;
      strandStroke(rootX, rootY, rootX + bend * 0.3, rootY + rise, rootX + bend, rootY + rise - 6 - rand(index, 31) * 10, 0.4 + rand(index, 32) * 0.35, 1.4 + rand(index, 33) * 1.1, 0.5 + rand(index, 34) * 0.5);
    }
    for (let index = 0; index < 400; index += 1) {
      const rootX = 82 + rand(index, 7) * 92;
      const rootY = 56 + rand(index, 8) * 12;
      const lean = (rootX - 128) / 46;
      const rise = (78 + rand(index, 9) * 24) * (1 - Math.abs(lean) * 0.14);
      const bend = lean * (13 + rand(index, 10) * 13) + sweep + (rand(index, 24) - 0.5) * 12;
      const droop = (8 + rand(index, 25) * 16) * (0.4 + Math.abs(lean) * 0.7);
      const apexY = rootY + rise;
      const midX = rootX + bend * 0.25;
      const tipX = rootX + bend;
      const tipY = apexY - droop;
      strandStroke(rootX, rootY, midX, apexY, tipX, tipY, 0.32 + rand(index, 13) * 0.42, 0.9 + rand(index, 14) * 1.1, 0.68 + rand(index, 15) * 0.6);
    }

    // A few stray hairs fighting gravity so the silhouette isn't a solid comb.
    for (let index = 0; index < 12; index += 1) {
      const sideSign = rand(index, 16) > 0.5 ? -1 : 1;
      const baseX = 128 + sideSign * (10 + rand(index, 17) * 44);
      const baseY = 58 + rand(index, 18) * 14;
      const tipX = baseX + sideSign * (26 + rand(index, 19) * 30);
      const tipY = baseY + 96 + rand(index, 20) * 52;
      context.strokeStyle = `rgba(${r}, ${g}, ${b}, ${0.12 + rand(index, 21) * 0.14})`;
      context.lineWidth = 0.4 + rand(index, 22) * 0.35;
      context.beginPath();
      context.moveTo(baseX, baseY);
      context.quadraticCurveTo(baseX + sideSign * rand(index, 23) * 20, (baseY + tipY) * 0.55, tipX, tipY);
      context.stroke();
    }
  }

  const texture = new THREE.CanvasTexture(canvasEl);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.flipY = false;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.needsUpdate = true;
  return texture;
}

function createHorsehairRibbonTexture(accentColor, variant = 0) {
  const canvasEl = document.createElement("canvas");
  canvasEl.width = 1024;
  canvasEl.height = 512;
  const context = canvasEl.getContext("2d");
  const color = new THREE.Color(accentColor);
  const red = Math.round(color.r * 255);
  const green = Math.round(color.g * 255);
  const blue = Math.round(color.b * 255);
  const rand = (index, salt = 0) => {
    const value = Math.sin((index + 1) * 73.19 + (variant + 5) * 41.73 + salt * 23.11) * 43758.5453;
    return value - Math.floor(value);
  };
  const strandPath = (index, width, alpha, lengthScale = 1) => {
    const rootX = ((index + rand(index, 1) * 0.9) / 1750) * canvasEl.width;
    const t = rootX / canvasEl.width;
    const crown = Math.sin(t * Math.PI);
    const rootY = rand(index, 2) * 15;
    const length = (300 + crown * 58 + rand(index, 3) * 146) * lengthScale;
    const direction = t < 0.5 ? -1 : 1;
    const edgeSplay = Math.pow(Math.abs(t - 0.5) * 2, 1.45);
    const sweep = direction * (4 + edgeSplay * 23 + rand(index, 4) * 12);
    const disorder = (rand(index, 5) - 0.5) * 22;
    const tipX = rootX + sweep + disorder;
    const tipY = Math.min(canvasEl.height - 5, rootY + length);
    const midX = rootX + sweep * 0.24 + disorder * 0.18;
    const midY = rootY + length * (0.58 + rand(index, 6) * 0.12);
    const shade = 0.64 + rand(index, 7) * 0.72;
    const gradient = context.createLinearGradient(rootX, rootY, tipX, tipY);
    gradient.addColorStop(0, `rgba(${Math.round(red * shade * 0.65)}, ${Math.round(green * shade * 0.65)}, ${Math.round(blue * shade * 0.65)}, ${alpha})`);
    gradient.addColorStop(0.55, `rgba(${Math.round(red * shade)}, ${Math.round(green * shade)}, ${Math.round(blue * shade)}, ${alpha * 0.9})`);
    gradient.addColorStop(1, `rgba(${Math.round(red * shade * 1.08)}, ${Math.round(green * shade * 1.08)}, ${Math.round(blue * shade * 1.08)}, 0)`);
    context.strokeStyle = gradient;
    context.lineWidth = width;
    context.beginPath();
    context.moveTo(rootX, rootY);
    context.quadraticCurveTo(midX, midY, tipX, tipY);
    context.stroke();
  };

  context.clearRect(0, 0, canvasEl.width, canvasEl.height);
  context.lineCap = "round";
  context.lineJoin = "round";

  // A translucent undercoat closes pinholes without turning the crest into a
  // solid slab. The sharper passes below preserve hundreds of visible hairs.
  context.filter = "blur(7px)";
  const undercoatCount = 96;
  for (let index = 0; index < undercoatCount; index += 1) {
    const distributedIndex = index * (1749 / (undercoatCount - 1));
    strandPath(distributedIndex, 18 + rand(index, 8) * 12, 0.055 + rand(index, 9) * 0.035, 0.8 + rand(index, 10) * 0.18);
  }
  context.filter = "none";
  for (let index = 0; index < 1750; index += 1) {
    strandPath(index, 0.55 + rand(index, 11) * 1.45, 0.2 + rand(index, 12) * 0.44, 0.86 + rand(index, 13) * 0.19);
  }

  // Long, low-opacity flyaways give the outline the fuzzy, imperfect edge of
  // horsehair rather than the evenly clipped edge of a brush or plastic comb.
  for (let index = 0; index < 95; index += 1) {
    strandPath(index * 17 + 3, 0.4 + rand(index, 14) * 0.55, 0.12 + rand(index, 15) * 0.18, 1.02 + rand(index, 16) * 0.17);
  }

  const texture = new THREE.CanvasTexture(canvasEl);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.flipY = false;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

function attachSoftHorsehairPlume(root, accentColor) {
  const crest = namedNode(root, "crest");
  if (!crest || crest.userData.softHorsehairAttached) {
    return namedNode(root, "softHorsehairPlume");
  }
  crest.userData.softHorsehairAttached = true;

  for (const hardPlume of [
    ...collectNamedNodes(root, "crestPlume"),
    ...collectNamedNodes(root, "crestPlumeDenseBase"),
    ...collectNamedNodes(root, "crestPlumeWispyTip"),
  ]) {
    hardPlume.visible = false;
  }

  // The GLTF's tall metal comb was sized for the old oversized plume; the
  // shorter hair can't hide it, so keep only the low crestHolderBase mount.
  for (const combPart of [
    namedNode(root, "crestHolderVerticalComb"),
    namedNode(root, "crestCombTopRail"),
    ...collectNamedNodes(root, "crestCombSlat"),
  ]) {
    if (combPart) {
      combPart.visible = false;
    }
  }
  const holderBase = namedNode(root, "crestHolderBase");
  if (holderBase) {
    holderBase.scale.z = 0.9;
    holderBase.position.y -= 0.03;
  }

  const holderMaterial = holderBase?.material?.clone?.() ?? new THREE.MeshPhysicalMaterial({
    color: 0xaeb2b7,
    roughness: 0.38,
    metalness: 0.88,
    clearcoat: 0.12,
  });

  // A true front-to-back semicircular crest frame. The old soft plume sat on
  // a straight box, so from gameplay angles it inevitably read as one flat
  // horizontal line.
  const holderArch = new THREE.Group();
  holderArch.name = "softHorsehairCrestArch";
  crest.add(holderArch);
  const outerCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, -0.035, -0.46),
    new THREE.Vector3(0, 0.2, -0.34),
    new THREE.Vector3(0, 0.36, 0),
    new THREE.Vector3(0, 0.2, 0.34),
    new THREE.Vector3(0, -0.035, 0.46),
  ], false, "catmullrom", 0.45);
  const innerCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, -0.055, -0.39),
    new THREE.Vector3(0, 0.125, -0.28),
    new THREE.Vector3(0, 0.255, 0),
    new THREE.Vector3(0, 0.125, 0.28),
    new THREE.Vector3(0, -0.055, 0.39),
  ], false, "catmullrom", 0.45);
  for (const [name, curve, radius] of [
    ["outer", outerCurve, 0.019],
    ["inner", innerCurve, 0.012],
  ]) {
    const rail = new THREE.Mesh(new THREE.TubeGeometry(curve, 36, radius, 8, false), holderMaterial);
    rail.name = `softHorsehairCrestRail_${name}`;
    rail.castShadow = true;
    rail.receiveShadow = true;
    holderArch.add(rail);
  }
  const upAxis = new THREE.Vector3(0, 1, 0);
  for (let index = 1; index < 8; index += 1) {
    const t = index / 8;
    const outerPoint = outerCurve.getPoint(t);
    const innerPoint = innerCurve.getPoint(t);
    const direction = outerPoint.clone().sub(innerPoint);
    const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, direction.length(), 7), holderMaterial);
    strut.name = `softHorsehairCrestStrut_${index}`;
    strut.position.copy(outerPoint).add(innerPoint).multiplyScalar(0.5);
    strut.quaternion.setFromUnitVectors(upAxis, direction.normalize());
    strut.castShadow = true;
    holderArch.add(strut);
  }

  const group = new THREE.Group();
  group.name = "softHorsehairPlume";
  group.position.set(0, 0.01, 0);
  crest.add(group);

  // Five translucent ribbon layers share the curved holder's topology. This
  // keeps the hair continuous around the helmet while preserving soft volume
  // from oblique camera angles.
  const dynamicRibbons = [];
  const ribbonTextures = [
    createHorsehairRibbonTexture(accentColor, 210),
    createHorsehairRibbonTexture(accentColor, 211),
  ];
  const ribbonSegments = 52;
  for (let layer = 0; layer < 5; layer += 1) {
    const positions = [];
    const uvs = [];
    const indices = [];
    const xOffset = (layer - 2) * 0.023;
    const layerScale = 0.94 + ((layer * 7) % 5) * 0.018;
    for (let index = 0; index <= ribbonSegments; index += 1) {
      const t = index / ribbonSegments;
      const crown = Math.sin(t * Math.PI);
      const rootPoint = outerCurve.getPoint(t);
      const tangent = outerCurve.getTangent(t).normalize();
      const outward = new THREE.Vector3(0, tangent.z, -tangent.y).normalize();
      const irregularity = Math.sin(index * 12.9898 + layer * 4.13) * 0.017
        + Math.sin(index * 5.31 + layer * 9.7) * 0.009;
      const height = (0.32 + crown * 0.12 + irregularity) * layerScale;
      const gravitySag = 0.035 + Math.pow(1 - crown, 1.35) * 0.095 + ((index * 11 + layer * 7) % 5) * 0.004;
      rootPoint.x = xOffset;
      rootPoint.addScaledVector(outward, -0.006 + layer * 0.0015);
      const tipPoint = rootPoint.clone().addScaledVector(outward, height);
      tipPoint.y -= gravitySag;
      tipPoint.x += Math.sin(t * 17.3 + layer * 1.9) * 0.012;
      positions.push(rootPoint.x, rootPoint.y, rootPoint.z, tipPoint.x, tipPoint.y, tipPoint.z);
      uvs.push(t, 0, t, 1);
      if (index < ribbonSegments) {
        const rootIndex = index * 2;
        const tipIndex = rootIndex + 1;
        const nextRootIndex = rootIndex + 2;
        const nextTipIndex = rootIndex + 3;
        indices.push(rootIndex, nextRootIndex, tipIndex, tipIndex, nextRootIndex, nextTipIndex);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    const material = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      map: ribbonTextures[layer % ribbonTextures.length],
      transparent: true,
      opacity: layer === 2 ? 0.94 : 0.62,
      alphaTest: 0.018,
      depthWrite: false,
      depthTest: true,
      side: THREE.DoubleSide,
      fog: true,
      toneMapped: false,
    });
    const ribbon = new THREE.Mesh(geometry, material);
    ribbon.name = `softHorsehairRibbon_${layer}`;
    ribbon.rotation.y = (layer - 2) * 0.035;
    ribbon.renderOrder = 36 + layer;
    group.add(ribbon);
    dynamicRibbons.push({
      geometry,
      basePositions: Float32Array.from(positions),
      layer,
    });
  }

  // Fine three-dimensional strands break up the edge and encode the same
  // gravity curve in geometry, keeping the plume hairy from oblique angles.
  const strandPositions = [];
  for (let index = 0; index < 88; index += 1) {
    const t = (index + 0.35 + ((index * 17) % 9) * 0.035) / 88;
    const rootPoint = outerCurve.getPoint(clamp(t, 0, 1));
    const tangent = outerCurve.getTangent(clamp(t, 0, 1)).normalize();
    const outward = new THREE.Vector3(0, tangent.z, -tangent.y).normalize();
    rootPoint.x = (((index * 29) % 17) - 8) * 0.007;
    const length = 0.25 + ((index * 13) % 11) * 0.012 + Math.sin(t * Math.PI) * 0.07;
    const lateral = (((index * 31) % 15) - 7) * 0.006;
    const control = rootPoint.clone().addScaledVector(outward, length * 0.72);
    control.x += lateral * 0.5;
    const tip = rootPoint.clone().addScaledVector(outward, length).addScaledVector(tangent, lateral);
    tip.x += lateral;
    tip.y -= 0.045 + (1 - Math.max(0, outward.y)) * 0.13 + ((index * 19) % 9) * 0.006;
    let previous = rootPoint;
    for (let segment = 1; segment <= 5; segment += 1) {
      const u = segment / 5;
      const inverse = 1 - u;
      const point = rootPoint.clone().multiplyScalar(inverse * inverse)
        .addScaledVector(control, 2 * inverse * u)
        .addScaledVector(tip, u * u);
      strandPositions.push(previous.x, previous.y, previous.z, point.x, point.y, point.z);
      previous = point;
    }
  }
  const strandGeometry = new THREE.BufferGeometry();
  strandGeometry.setAttribute("position", new THREE.Float32BufferAttribute(strandPositions, 3));
  const strands = new THREE.LineSegments(
    strandGeometry,
    new THREE.LineBasicMaterial({
      color: accentColor,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
      depthTest: true,
      toneMapped: false,
    }),
  );
  strands.name = "softHorsehairFineStrands";
  strands.renderOrder = 45;
  group.add(strands);

  group.userData.hairRibbons = dynamicRibbons;
  group.userData.hairPhysics = {
    angle: 0,
    angularVelocity: 0,
    lastVelocityX: 0,
    phase: (accentColor & 0xff) * 0.017,
  };
  return group;
}

function updateSoftHorsehairPhysics(fighter, player, elapsed, dt) {
  const hair = fighter.softHorsehair;
  const physics = hair?.userData?.hairPhysics;
  if (!hair || !physics || dt <= 0) {
    return;
  }

  const step = Math.min(dt, 0.033);
  const acceleration = clamp((player.velocityX - physics.lastVelocityX) / Math.max(step, 0.008), -18, 18);
  physics.lastVelocityX = player.velocityX;
  const impactKick = player.hurtTimer > 0.01 ? -player.facing * 0.1 : 0;
  const target = clamp(
    -acceleration * 0.0065 - player.velocityX * 0.012 + impactKick + Math.sin(elapsed * 1.55 + physics.phase) * 0.014,
    -0.16,
    0.16,
  );
  physics.angularVelocity += (target - physics.angle) * 24 * step;
  physics.angularVelocity *= Math.exp(-8.2 * step);
  physics.angle += physics.angularVelocity * step;

  hair.position.x = physics.angle * 0.035;
  hair.rotation.z = physics.angle * 0.1;
  for (const ribbon of hair.userData.hairRibbons ?? []) {
    const position = ribbon.geometry.attributes.position;
    const points = position.count / 2;
    position.array.set(ribbon.basePositions);
    for (let index = 0; index < points; index += 1) {
      const t = index / (points - 1);
      const crown = Math.sin(t * Math.PI);
      const phase = elapsed * (1.7 + ribbon.layer * 0.035) + t * 10.4 + physics.phase;
      const flutter = Math.sin(phase) * 0.006 + Math.sin(phase * 1.83) * 0.003;
      const sway = physics.angle * (0.68 + crown * 0.48 + ribbon.layer * 0.025) + flutter;
      const rootOffset = index * 6;
      const tipOffset = rootOffset + 3;
      position.array[rootOffset] += sway * 0.012;
      position.array[tipOffset] += sway * 0.13;
      position.array[tipOffset + 1] -= Math.abs(sway) * 0.045;
      position.array[tipOffset + 2] += sway * (t < 0.5 ? -0.028 : 0.028);
    }
    position.needsUpdate = true;
  }
}

function configureLoadedMesh(mesh) {
  if (!mesh?.isMesh) {
    return;
  }
  cloneMaterialIfNeeded(mesh);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
}

function disposeObjectTree(object) {
  object?.traverse?.((child) => {
    if (child.geometry?.dispose) {
      child.geometry.dispose();
    }

    const materials = Array.isArray(child.material) ? child.material : child.material ? [child.material] : [];
    for (const material of materials) {
      material.dispose?.();
    }
  });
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
const OVERLAY_NODE_KEYS = [
  "swordArm",
  "swordElbow",
  "shieldArm",
  "shieldElbow",
  "spineRig",
  "neckRig",
  "leftLeg",
  "rightLeg",
  "leftKnee",
  "rightKnee",
  "leftFoot",
  "rightFoot",
];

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
    fighter.clipPose = OVERLAY_NODE_KEYS.filter((key) => fighter[key]?.rotation).map((key) => [key, [0, 0, 0]]);
  }
  for (const entry of fighter.clipPose) {
    const rotation = fighter[entry[0]].rotation;
    entry[1][0] = rotation.x;
    entry[1][1] = rotation.y;
    entry[1][2] = rotation.z;
  }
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

  nextAction.reset().play();
  if (fighter.activeAction && fighter.activeAction !== nextAction) {
    nextAction.crossFadeFrom(fighter.activeAction, fade, false);
  }

  fighter.activeAction = nextAction;
  fighter.activeClip = clipName;
}

function createMotionState() {
  return {
    bob: 0,
    leanX: 0,
    leanZ: 0,
    poseYaw: 0,
    posePitch: 0,
    poseRoll: 0,
    rootBob: 0,
    rootJolt: 0,
    landing: 0,
    impact: 0,
    plant: 0,
    contact: 0,
    block: 0,
    reaction: 0,
    breath: 0,
    sway: 0,
    followThrough: 0,
    shieldLag: 0,
    swordLag: 0,
    headYaw: 0,
    headPitch: 0,
    stepPhase: Math.random() * Math.PI * 2,
    wasGrounded: true,
    lastMoveInput: 0,
    lastAttackType: null,
    lastFacing: 1,
  };
}

function collectFlashMaterials(root) {
  const seen = new Set();
  const entries = [];
  root.traverse((child) => {
    if (!child.isMesh || !child.material) {
      return;
    }
    const materials = Array.isArray(child.material) ? child.material : [child.material];
    for (const material of materials) {
      if (!material.emissive || seen.has(material)) {
        continue;
      }
      seen.add(material);
      entries.push({
        material,
        baseHex: material.emissive.getHex(),
        baseIntensity: material.emissiveIntensity ?? 1,
      });
    }
  });
  return entries;
}

function applyHurtFlash(fighter, player) {
  if (!fighter.flashMaterials || !(fighter.lastHurtFlash > 0)) {
    fighter.lastHurtFlash = 0;
    return;
  }

  for (const entry of fighter.flashMaterials) {
    entry.material.emissive.setHex(entry.baseHex);
    entry.material.emissiveIntensity = entry.baseIntensity;
  }
  fighter.lastHurtFlash = 0;
}

function clampLimbRotation(node, minX, maxX, maxY = 0.2, maxZ = 0.5) {
  if (!node?.rotation) {
    return;
  }

  node.rotation.x = clamp(node.rotation.x, minX, maxX);
  node.rotation.y = clamp(node.rotation.y, -maxY, maxY);
  node.rotation.z = clamp(node.rotation.z, -maxZ, maxZ);
}

// The shield arm is rotation-only in the new rig; keep it inside an
// anatomically plausible guard cone so overlay boosts never dislocate it.
function clampShieldArmPose(node) {
  if (!node?.rotation) {
    return;
  }

  node.rotation.x = clamp(node.rotation.x, -0.3, 0.6);
  node.rotation.y = clamp(node.rotation.y, 0.02, 1.05);
  // cap the cross-body sweep so the shield can never be carried past the
  // chest midline into the torso (block drives max the z channel, and 0.28
  // still pressed the rim into the pecs, measured on the held-block pose)
  node.rotation.z = clamp(node.rotation.z, -1.0, 0.12);
}

function clampShieldElbowPose(node) {
  if (!node?.rotation) {
    return;
  }

  // The shield is strapped to this forearm. Deep flexion pulls the shield
  // through the chest, so keep the elbow in a braced outside-forearm cone
  // (-1.28 was the measured penetration corner in held blocks).
  node.rotation.x = clamp(node.rotation.x, -1.08, -0.18);
  node.rotation.y = clamp(node.rotation.y, -0.08, 0.18);
  node.rotation.z = clamp(node.rotation.z, -0.16, 0.16);
}

function clampShieldGuardPose(fighter) {
  clampShieldArmPose(fighter?.shieldArm);
  clampShieldElbowPose(fighter?.shieldElbow);
}

function applyFighterVariant(root, { accentColor, armorColor, shieldType, side }) {
  const shieldRound = namedNode(root, "shieldRound");
  const shieldRect = namedNode(root, "shieldRect");
  if (shieldRound) {
    shieldRound.visible = shieldType !== "rect";
  }
  if (shieldRect) {
    shieldRect.visible = shieldType === "rect";
  }

  root.traverse((child) => {
    if (!child.isMesh) {
      return;
    }

    configureLoadedMesh(child);
    if (/^step_\d+$/.test(child.name ?? "")) {
      child.visible = false;
      return;
    }

    const material = Array.isArray(child.material) ? child.material[0] : child.material;
    if (!material) {
      return;
    }

    const childName = child.name.toLowerCase();
    const parentName = child.parent?.name?.toLowerCase() ?? "";
    const isHelmetOrCrestMesh =
      childName.includes("helm") ||
      childName.includes("helmet") ||
      childName.includes("cheek") ||
      childName.includes("eye") ||
      childName.includes("chin") ||
      childName.includes("crest") ||
      parentName.includes("helmet") ||
      parentName.includes("crest");
    const isShieldMesh = childName.includes("shield") || parentName.includes("shield");

    if (child.name.includes("Greave")) {
      // Bronze ocrea (shin guard) instead of the generic mirror-chrome armor
      // treatment, greaves are cast/worked bronze, not polished plate.
      material.color.setHex(0x9c6f38);
      if ("metalness" in material) {
        material.metalness = 0.72;
      }
      if ("roughness" in material) {
        material.roughness = 0.44;
      }
      material.envMapIntensity = 0.8;
      material.needsUpdate = true;
    } else if (material.name.includes("mat_muscle_shadow")) {
      material.color.setHex(side > 0 ? 0x9a6046 : 0x875039);
      if ("roughness" in material) {
        material.roughness = 0.82;
      }
      material.needsUpdate = true;
    } else if (material.name.includes("mat_skin")) {
      // Sun-tanned, oiled skin: mottled tone, sweat-sheen roughness breakup.
      material.color.setHex(side > 0 ? 0xc89274 : 0xb67f68);
      // Bake soft creases at muscle transitions. Geometry is shared by
      // the two rigs, so build each vertex attribute only once.
      const geometry = child.geometry;
      if (/Thigh$|Calf$|UpperArm$|Forearm$/.test(child.name)) {
        if (!geometry.attributes.color) {
          geometry.computeBoundingBox();
          const { min, max } = geometry.boundingBox;
          const positions = geometry.attributes.position;
          const tones = new Float32Array(positions.count * 3);
          for (let i = 0; i < positions.count; i += 1) {
            const t = (positions.getY(i) - min.y) / Math.max(0.001, max.y - min.y);
            const occlusion = smoothstep(0, 0.28, Math.min(t, 1 - t));
            tones.fill(0.65 + 0.35 * occlusion, 3 * i, 3 * i + 3);
          }
          geometry.setAttribute("color", new THREE.BufferAttribute(tones, 3));
        }
        material.vertexColors = true;
      }
      material.map = proceduralTextures.skin ?? null;
      material.bumpMap = proceduralTextures.skinBump ?? null;
      material.bumpScale = 0.013;
      material.roughnessMap = proceduralTextures.skinRough ?? null;
      if ("roughness" in material) {
        material.roughness = 0.86;
      }
      if ("clearcoat" in material) {
        material.clearcoat = 0.12;
        material.clearcoatRoughness = 0.6;
      }
      material.needsUpdate = true;
    } else if (material.name.includes("mat_leather")) {
      material.bumpMap = proceduralTextures.skinBump ?? null;
      material.bumpScale = 0.05;
      material.roughnessMap = proceduralTextures.skinRough ?? null;
      if ("roughness" in material) {
        material.roughness = 0.74;
      }
      material.envMapIntensity = 0.38;
      material.needsUpdate = true;
    } else if (material.name.includes("mat_plume_fiber")) {
      const indexMatch = child.name.match(/_(\d+)$/);
      const fiberIndex = indexMatch ? Number.parseInt(indexMatch[1], 10) : 0;
      const fiberTone = ((fiberIndex * 37) % 19) / 18;
      material.color.setHex(accentColor);
      material.color.offsetHSL(fiberTone * 0.018 - 0.012, fiberTone * 0.1 - 0.04, fiberTone * 0.12 - 0.08);
      material.map = null;
      material.bumpMap = proceduralTextures.skinBump ?? null;
      material.bumpScale = 0.16;
      material.roughnessMap = proceduralTextures.skinRough ?? null;
      if ("roughness" in material) {
        material.roughness = 1;
      }
      if ("metalness" in material) {
        material.metalness = 0;
      }
      if (material.emissive) {
        material.emissive.setHex(accentColor);
        material.emissiveIntensity = 0.02;
      }
      material.envMapIntensity = 0.02;
      material.needsUpdate = true;
    } else if (material.name.includes("mat_cloth")) {
      const referenceCloth = side > 0 ? 0x8d241f : 0x151411;
      material.color.setHex(referenceCloth);
      if (sceneAssets.textures.cloth) {
        material.map = sceneAssets.textures.cloth;
        material.bumpMap = sceneAssets.textures.cloth;
        material.bumpScale = 0.04;
        material.needsUpdate = true;
      }
    } else if (material.name.includes("mat_armor")) {
      const isHelmetMesh = isHelmetOrCrestMesh;
      const isArmOrShoulderArmor =
        childName.includes("bracer") ||
        childName.includes("pauldron") ||
        childName.includes("manica");
      material.color.setHex(isHelmetMesh ? 0xc4c3bd : isArmOrShoulderArmor ? 0x8d8272 : 0x9d9484);
      if (material.emissive) {
        material.emissive.setHex(isHelmetMesh ? 0x1c2022 : 0x26231f);
        material.emissiveIntensity = isHelmetMesh ? 0.015 : 0.025;
      }
      if ("metalness" in material) {
        material.metalness = isHelmetMesh ? 0.76 : isArmOrShoulderArmor ? 0.78 : 0.72;
      }
      if ("roughness" in material) {
        material.roughness = isHelmetMesh ? 0.64 : 0.5;
      }
      if ("clearcoat" in material) {
        material.clearcoat = isHelmetMesh ? 0.06 : 0.1;
      }
      material.map = proceduralTextures.armor;
      material.normalMap = proceduralTextures.armorNormal;
      material.normalScale = new THREE.Vector2(isHelmetMesh ? 0.42 : 0.58, isHelmetMesh ? 0.42 : 0.58);
      material.roughnessMap = proceduralTextures.armorRough;
      material.envMapIntensity = isHelmetMesh ? 0.42 : 0.62;
      material.needsUpdate = true;
    } else if (material.name.includes("mat_dark_metal")) {
      material.color.setHex(isHelmetOrCrestMesh ? 0xcfd2d6 : isShieldMesh ? (side > 0 ? 0xcab48a : 0x99b5cb) : side > 0 ? 0xdedbd0 : 0xc9d7e2);
      if (material.emissive) {
        material.emissive.setHex(isHelmetOrCrestMesh ? 0x30353a : isShieldMesh ? (side > 0 ? 0x4a3824 : 0x2d3f4d) : side > 0 ? 0x403c34 : 0x303a42);
        material.emissiveIntensity = isHelmetOrCrestMesh ? 0.035 : isShieldMesh ? 0.05 : 0.07;
      }
      if ("metalness" in material) {
        material.metalness = isHelmetOrCrestMesh ? 0.88 : 0.86;
      }
      if ("roughness" in material) {
        material.roughness = isHelmetOrCrestMesh ? 0.4 : 0.46;
      }
      if ("clearcoat" in material) {
        material.clearcoat = isHelmetOrCrestMesh ? 0.08 : 0.06;
      }
      material.map = isHelmetOrCrestMesh ? proceduralTextures.armor : null;
      material.normalMap = proceduralTextures.metalNormal;
      material.normalScale = new THREE.Vector2(isHelmetOrCrestMesh ? 0.42 : 0.38, isHelmetOrCrestMesh ? 0.42 : 0.38);
      material.roughnessMap = proceduralTextures.metalRough;
      material.envMapIntensity = isHelmetOrCrestMesh ? 0.68 : 0.58;
      material.needsUpdate = true;
      // shield faces are open lathe/cylinder surfaces; the camera mostly sees
      // their backs on the near fighter, so culling makes the parmula an empty ring
      if (child.name === "rectShieldFace" || child.parent?.name === "shieldRound") {
        material.side = THREE.DoubleSide;
      }
      if (child.name === "rectShieldFace" && sceneAssets.textures.shieldRect) {
        material.map = sceneAssets.textures.shieldRect;
        material.color.setHex(side > 0 ? 0xd1b98a : 0xa9c7dc);
        material.needsUpdate = true;
      }
      if (child.parent?.name === "shieldRound" && sceneAssets.textures.shieldRound) {
        material.map = sceneAssets.textures.shieldRound;
        material.color.setHex(side > 0 ? 0xd1b98a : 0xa9c7dc);
        material.needsUpdate = true;
      }
    } else if (material.name.includes("mat_bronze")) {
      if (isHelmetOrCrestMesh) {
        material.color.setHex(0xb9b9b5);
      } else {
        material.color.offsetHSL(0, 0, side > 0 ? -0.02 : 0.01);
      }
      material.map = sceneAssets.textures.metal ?? proceduralTextures.metal;
      material.normalMap = proceduralTextures.metalNormal;
      material.normalScale = new THREE.Vector2(isHelmetOrCrestMesh ? 0.38 : 0.32, isHelmetOrCrestMesh ? 0.38 : 0.32);
      material.roughnessMap = proceduralTextures.metalRough;
      if ("metalness" in material) {
        material.metalness = isHelmetOrCrestMesh ? 0.82 : 0.72;
      }
      if ("roughness" in material) {
        material.roughness = isHelmetOrCrestMesh ? 0.42 : 0.5;
      }
      if ("clearcoat" in material) {
        material.clearcoat = isHelmetOrCrestMesh ? 0.08 : 0.06;
      }
      material.envMapIntensity = isHelmetOrCrestMesh ? 0.68 : 0.58;
      material.needsUpdate = true;
    }

    // Arena dust settles on everything below the knee: each mesh owns a
    // cloned material, so darken and matte the feet and shins per-mesh.
    if (
      !child.name.includes("Greave") &&
      ["Sandal", "BareFoot", "ForefootPad", "ToeShelf", "BigToePad", "ToeCut", "Ankle", "Calf", "Strap_"].some((part) =>
        child.name.includes(part),
      )
    ) {
      const isLeatherFootPart =
        child.name.includes("Sandal") || child.name.includes("Strap_") || child.name.includes("AnkleWrap") || child.name.includes("AnkleKnot");
      // Dust leather heavily, but keep exposed skin warm and readable so the
      // lower silhouette does not collapse into one hoof-like brown block.
      material.color.offsetHSL(isLeatherFootPart ? 0.01 : 0.002, isLeatherFootPart ? -0.07 : -0.01, isLeatherFootPart ? -0.16 : 0.01);
      if ("roughness" in material) {
        material.roughness = Math.min(1, material.roughness + (isLeatherFootPart ? 0.34 : 0.12));
      }
      material.needsUpdate = true;
    }
  });
}

function createAssetBackedFighter({ accentColor, armorColor, side, shieldType }) {
  const template = sceneAssets.fighterTemplate?.scene;
  if (!template) {
    return createFighter({ accentColor, armorColor, side, shieldType });
  }

  const poseRoot = template.clone(true);
  applyFighterVariant(poseRoot, { accentColor, armorColor, shieldType, side });
  const softHorsehair = attachSoftHorsehairPlume(poseRoot, accentColor);
  const poseBounds = new THREE.Box3().setFromObject(poseRoot);
  if (Number.isFinite(poseBounds.min.y)) {
    poseRoot.position.y -= poseBounds.min.y;
  }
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
  // The torso and belt rotate independently. Extend the existing hip mesh
  // inside both of them so their edges stay joined during a deep lean.
  const waist = namedNode(poseRoot, "pelvisCore");
  if (waist) {
    waist.position.y = 0.055;
    waist.scale.set(0.97, 1.06, 0.76);
  }
  const neckRig = namedNode(poseRoot, "neckRig");
  const gladius = namedNode(poseRoot, "gladius");
  const leftLeg = namedNode(poseRoot, "leftLeg") ?? torso;
  const rightLeg = namedNode(poseRoot, "rightLeg") ?? torso;
  const leftKnee = namedNode(poseRoot, "leftKnee") ?? leftLeg;
  const rightKnee = namedNode(poseRoot, "rightKnee") ?? rightLeg;
  const leftFoot = namedNode(poseRoot, "leftFoot") ?? leftKnee;
  const rightFoot = namedNode(poseRoot, "rightFoot") ?? rightKnee;
  // Place the heel below each ankle along the sandal's own forward axis.
  // The feet have different yaw angles and share a mirrored parent.
  for (const foot of [leftFoot, rightFoot]) {
    const sandal = foot.children.find((node) => node.name.endsWith("SandalRig"));
    if (sandal) {
      sandal.position.set(0.20, 0, 0).applyQuaternion(sandal.quaternion);
    }
  }
  const clothPieces = [
    ...collectNamedNodes(poseRoot, "pteruges_"),
    ...collectNamedNodes(poseRoot, "clothStrip"),
  ];

  clothPieces.forEach((mesh, index) => {
    const isSkirt = mesh.name.startsWith("pteruges_");
    const stripIndex = Number.parseInt(mesh.name.split("_").at(-1), 10);
    tagAnimatedCloth(mesh, {
      phase: Number.isFinite(stripIndex) ? stripIndex * 0.42 : index * 0.28,
      amplitude: isSkirt ? 0.018 : 0.02,
    });
    if (isSkirt) {
      mesh.userData.isSkirtCloth = true;
      mesh.userData.skirtIndex = Number.isFinite(stripIndex) ? stripIndex : index;
      mesh.userData.smoothedClothGust = 0.34;
    }
  });

  const arenaMarker = new THREE.Mesh(
    new THREE.RingGeometry(1.02, 1.16, 42),
    new THREE.MeshBasicMaterial({
      color: accentColor,
      map: smokeTexture,
      transparent: true,
      opacity: 0.1,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  arenaMarker.rotation.x = -Math.PI / 2;
  arenaMarker.position.y = 0.06;
  arenaMarker.visible = false;
  motionRoot.add(arenaMarker);

  const groundShadow = new THREE.Mesh(
    new THREE.CircleGeometry(1.38, 36),
    new THREE.MeshBasicMaterial({
      color: 0x1f1209,
      map: softDiscTexture,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
      depthTest: true,
    }),
  );
  groundShadow.rotation.x = -Math.PI / 2;
  groundShadow.position.y = 0.04;
  groundShadow.renderOrder = -97;
  groundShadow.visible = true;
  motionRoot.add(groundShadow);

  const accentLight = new THREE.PointLight(accentColor, 0.4, 6.5, 2);
  accentLight.position.set(0, 2.9, 0.9);
  motionRoot.add(accentLight);

  const weaponTrail = new THREE.Mesh(
    new THREE.PlaneGeometry(1.9, 0.8),
    new THREE.MeshBasicMaterial({
      color: accentColor,
      map: slashTexture,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    }),
  );
  weaponTrail.position.set(0, -0.95, 0);
  weaponTrail.rotation.set(0, 0, Math.PI / 2);
  weaponTrail.visible = ENABLE_SWORD_TRAIL;
  (gladius ?? swordArm).add(weaponTrail);

  motionRoot.scale.setScalar(FIGHTER_VISUAL_SCALE);

  const mixer = sceneAssets.fighterTemplate.animations?.length ? new THREE.AnimationMixer(poseRoot) : null;
  const actions = {};
  if (mixer) {
    for (const clip of sceneAssets.fighterTemplate.animations) {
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
    leftLeg,
    rightLeg,
    leftKnee,
    rightKnee,
    leftFoot,
    rightFoot,
    arenaMarker,
    groundShadow,
    weaponTrail,
    accentLight,
    clothPieces,
    softHorsehair,
    soles: ["leftLegSandalSole", "rightLegSandalSole"].map((name) => namedNode(poseRoot, name)),
    mixer,
    actions,
    activeAction: null,
    activeClip: null,
    lastAttackRef: null,
    wasHurt: false,
    wasBlocking: false,
    wasThreatened: false,
    wasAirborne: false,
    wasKo: false,
    flashMaterials: collectFlashMaterials(poseRoot),
    lastHurtFlash: 0,
    usingClips: Boolean(mixer && Object.keys(actions).length),
    assetBacked: true,
    motion,
  };

  if (fighter.usingClips) {
    playFighterClip(fighter, "idle", { restart: true, fade: 0 });
  }

  return fighter;
}

function swapPlayerFighter(player, fighter) {
  if (player.fighter?.root) {
    if (player.fighter.mixer) {
      player.fighter.mixer.stopAllAction();
    }
    arenaRoot.remove(player.fighter.root);
    disposeObjectTree(player.fighter.root);
  }
  player.fighter = fighter;
  fighter.root.position.set(player.x, GAME.groundY + player.y, player.z);
  arenaRoot.add(fighter.root);
}

async function loadTextureAsset(url, { repeat = null, srgb = true } = {}) {
  const texture = await textureLoader.loadAsync(url);
  if (repeat) {
    configureRepeatTexture(texture, repeat[0], repeat[1], { srgb });
  } else if (srgb) {
    texture.colorSpace = THREE.SRGBColorSpace;
  }
  return texture;
}

function buildImperialBoxFromAsset() {
  const template = sceneAssets.imperialBoxTemplate?.scene;
  if (!template) {
    return buildImperialBox();
  }

  const group = template.clone(true);
  group.position.set(0, 2.15, -12.15);
  const hiddenWallFacingBoxNodes = new Set([
    "base",
    "royalBalconyFront",
    "royalBalconyGoldLip",
    "royalBalconyBaseLip",
    "loggiaShade",
    "mainGate",
  ]);
  // dedicated fine-repeat stone for the box so large faces don't stretch
  // texture features into blob shapes
  let boxStone = null;
  if (sceneAssets.textures.stone) {
    boxStone = sceneAssets.textures.stone.clone();
    boxStone.repeat.set(5, 2.5);
    boxStone.needsUpdate = true;
  }
  group.traverse((child) => {
    if (!child.isMesh) {
      return;
    }
    configureLoadedMesh(child);
    const nodeName = child.name ?? "";
    if (/^step_\d+$/.test(nodeName) || hiddenWallFacingBoxNodes.has(nodeName)) {
      child.visible = false;
      return;
    }
    if (child.material?.name?.includes("mat_stone") && boxStone) {
      child.material.map = boxStone;
      child.material.normalMap = sceneAssets.textures.stoneNormal ?? null;
      if (child.material.normalScale) {
        child.material.normalScale.set(0.5, 0.5);
      }
      child.material.needsUpdate = true;
    }
    // plain deep crimson canvas, patterned maps at this scale read as
    // stains rather than weave
    if (child.material?.name?.includes("mat_royal_cloth") || child.material?.name?.includes("royal")) {
      child.material.color.setHex(0x6e211a);
      child.material.roughness = 0.95;
      if ("emissive" in child.material) {
        child.material.emissive = new THREE.Color(0x2a0806);
        child.material.emissiveIntensity = 0.5;
      }
      child.material.needsUpdate = true;
    }
    const matName = child.material?.name ?? "";
    if (matName.includes("mat_gold") || matName.includes("gold") || matName.includes("emblem")) {
      child.material.color.setHex(0xb98a3c);
      child.material.roughness = 0.42;
      if ("metalness" in child.material) {
        child.material.metalness = 0.72;
      }
      if ("emissive" in child.material) {
        child.material.emissive = new THREE.Color(0x6a4a14);
        child.material.emissiveIntensity = 0.45;
      }
      child.material.needsUpdate = true;
    }
  });

  const recessBackPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(5.65, 2.95),
    new THREE.MeshStandardMaterial({
      color: 0x21100d,
      roughness: 0.96,
      metalness: 0,
      emissive: new THREE.Color(0x170706),
      emissiveIntensity: 0.35,
    }),
  );
  recessBackPlane.name = "imperialRecess";
  recessBackPlane.position.set(0, 6.18, -1.16);
  recessBackPlane.receiveShadow = true;
  group.add(recessBackPlane);

  const interiorGlowTex = createRadialTexture({
    innerColor: "rgba(255, 184, 102, 0.9)",
    outerColor: "rgba(255, 184, 102, 0)",
    innerStop: 0.08,
    outerStop: 1,
  });
  const interiorGlow = new THREE.Mesh(
    new THREE.PlaneGeometry(2.8, 1.9),
    new THREE.MeshBasicMaterial({
      color: 0xffb866,
      map: interiorGlowTex,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    }),
  );
  interiorGlow.position.set(0, 5.95, -1.1);
  group.add(interiorGlow);

  const goldAccentMat = new THREE.MeshStandardMaterial({
    color: 0xb98a3c,
    roughness: 0.42,
    metalness: 0.72,
    emissive: new THREE.Color(0x6a4a14),
    emissiveIntensity: 0.45,
  });

  const imperialStoneMat = namedNode(group, "loggiaPierLeft")?.material ??
    new THREE.MeshStandardMaterial({ color: 0xc4b79f, roughness: 0.9, metalness: 0.02 });

  // Seat the gold emblem on a shallow masonry boss and connect it to the
  // underside of the loggia. Without this backing, the torus reads like a
  // floating gameplay marker instead of part of the imperial architecture.
  const medallionStoneMat = imperialStoneMat.clone();
  medallionStoneMat.color?.multiplyScalar(0.88);
  medallionStoneMat.roughness = 0.94;
  const emblemMount = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.48, 0.14, 32), medallionStoneMat);
  emblemMount.name = "imperialEmblemMount";
  emblemMount.rotation.x = Math.PI / 2;
  emblemMount.position.set(0, 3.9, 2.62);
  emblemMount.castShadow = true;
  emblemMount.receiveShadow = true;
  group.add(emblemMount);

  const emblemMountRim = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.035, 8, 28), goldAccentMat);
  emblemMountRim.name = "imperialEmblemMountRim";
  emblemMountRim.position.set(0, 3.9, 2.7);
  emblemMountRim.castShadow = true;
  group.add(emblemMountRim);

  const emblemBracket = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.68, 0.14), goldAccentMat);
  emblemBracket.name = "imperialEmblemBracket";
  emblemBracket.position.set(0, 4.44, 2.68);
  emblemBracket.castShadow = true;
  emblemBracket.receiveShadow = true;
  group.add(emblemBracket);

  const emblemBracketCap = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.14, 0.22), goldAccentMat);
  emblemBracketCap.name = "imperialEmblemBracketCap";
  emblemBracketCap.position.set(0, 4.76, 2.71);
  emblemBracketCap.castShadow = true;
  group.add(emblemBracketCap);

  // Pull the emperor and throne forward as a single readable focal group. The
  // source asset is intentionally detailed, but its original scale disappeared
  // at the gameplay camera distance.
  const royalFocus = new THREE.Group();
  royalFocus.name = "royalFocus";
  royalFocus.position.set(0, 5.82, 0.42);
  royalFocus.scale.setScalar(1.2);
  const royalFocusNames = [
    "throneDais",
    "throneSeat",
    "throneBack",
    "throneCrest",
    "throneArmLeft",
    "throneArmRight",
    "emperorLap",
    "emperorTorso",
    "emperorSash",
    "emperorArmLeft",
    "emperorArmRight",
    "emperorHead",
    "emperorLaurel",
  ];
  for (const nodeName of royalFocusNames) {
    const node = namedNode(group, nodeName);
    if (!node) {
      continue;
    }
    node.parent?.remove(node);
    node.position.sub(royalFocus.position);
    royalFocus.add(node);
  }
  group.add(royalFocus);

  // Keep the throne static while giving the emperor his own animation rig.
  // All positions are already expressed in royalFocus space, so reparenting
  // at an identity transform preserves the authored seated pose.
  const emperorBody = new THREE.Group();
  emperorBody.name = "emperorBodyRig";
  const emperorBodyNames = [
    "emperorLap",
    "emperorTorso",
    "emperorSash",
    "emperorArmLeft",
    "emperorArmRight",
    "emperorHead",
    "emperorLaurel",
  ];
  for (const nodeName of emperorBodyNames) {
    const node = namedNode(royalFocus, nodeName);
    if (!node) {
      continue;
    }
    node.parent?.remove(node);
    emperorBody.add(node);
  }
  royalFocus.add(emperorBody);

  const emperorHead = namedNode(emperorBody, "emperorHead");
  const emperorLaurel = namedNode(emperorBody, "emperorLaurel");
  const faceDarkMat = new THREE.MeshStandardMaterial({ color: 0x2a1710, roughness: 0.92, metalness: 0.01 });
  const eyeWhiteMat = new THREE.MeshStandardMaterial({ color: 0xf2ead8, roughness: 0.86, metalness: 0 });
  if (emperorHead) {
    // The original asset used one unmarked sphere. Eyes, pupils, brows, nose,
    // mouth and beard make the face readable even at the gameplay camera.
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.032, 10, 8), eyeWhiteMat);
      eye.name = `emperorEye_${side < 0 ? "l" : "r"}`;
      eye.scale.z = 0.48;
      eye.position.set(side * 0.078, 0.035, 0.215);
      emperorHead.add(eye);

      const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 6), faceDarkMat);
      pupil.position.set(side * 0.078, 0.035, 0.237);
      emperorHead.add(pupil);

      const brow = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.014, 0.014), faceDarkMat);
      brow.position.set(side * 0.078, 0.092, 0.221);
      brow.rotation.z = side * -0.12;
      emperorHead.add(brow);
    }

    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.034, 0.095, 8), emperorHead.material);
    nose.name = "emperorNose";
    nose.rotation.x = Math.PI / 2;
    nose.position.set(0, -0.006, 0.258);
    emperorHead.add(nose);

    const beard = new THREE.Mesh(new THREE.SphereGeometry(0.19, 14, 10), faceDarkMat);
    beard.name = "emperorBeard";
    beard.scale.set(0.9, 0.48, 0.32);
    beard.position.set(0, -0.135, 0.135);
    emperorHead.add(beard);

    const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.014, 0.012), faceDarkMat);
    mouth.name = "emperorMouth";
    mouth.position.set(0, -0.078, 0.235);
    emperorHead.add(mouth);

    // A proper crown silhouette sits above the existing laurel wreath.
    const crownBand = new THREE.Mesh(new THREE.CylinderGeometry(0.255, 0.245, 0.1, 16, 1, true), goldAccentMat);
    crownBand.name = "emperorCrownBand";
    crownBand.position.y = 0.205;
    crownBand.castShadow = true;
    emperorHead.add(crownBand);
    for (let index = 0; index < 7; index += 1) {
      const angle = (index / 7) * Math.PI * 2;
      const point = new THREE.Mesh(new THREE.ConeGeometry(0.046, 0.16, 5), goldAccentMat);
      point.name = `emperorCrownPoint_${index}`;
      point.position.set(Math.sin(angle) * 0.205, 0.33, Math.cos(angle) * 0.205);
      point.castShadow = true;
      emperorHead.add(point);
    }
    const crownJewel = new THREE.Mesh(
      new THREE.SphereGeometry(0.038, 10, 8),
      new THREE.MeshStandardMaterial({ color: 0x6f234b, roughness: 0.5, metalness: 0.22 }),
    );
    crownJewel.name = "emperorCrownJewel";
    crownJewel.position.set(0, 0.22, 0.252);
    emperorHead.add(crownJewel);

    if (emperorLaurel) {
      emperorLaurel.parent?.remove(emperorLaurel);
      emperorLaurel.position.sub(emperorHead.position);
      emperorHead.add(emperorLaurel);
    }
  }

  const emperorLegs = [];
  const emperorLegMat = namedNode(emperorBody, "emperorTorso")?.material ??
    new THREE.MeshStandardMaterial({ color: 0xe9e2d2, roughness: 0.9, metalness: 0.01 });
  for (const side of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.095, 0.42, 4, 8), emperorLegMat);
    leg.name = `emperorLeg_${side < 0 ? "l" : "r"}`;
    leg.position.set(side * 0.16, -0.62, 0.05);
    leg.scale.y = 0.08;
    leg.visible = false;
    leg.castShadow = true;
    emperorBody.add(leg);
    emperorLegs.push(leg);
  }

  // Emperor's verdict: a purpose-built right arm that stays hidden through the
  // bout and swings out over the arena on a knockout, thumb turned up (the
  // victor is honored) or down. Built as its own limb so the gesture reads
  // cleanly regardless of the source rig's resting pose.
  const emperorRestArm = namedNode(emperorBody, "emperorArmRight");
  const verdictSkinMat = new THREE.MeshStandardMaterial({ color: 0xcf9d6c, roughness: 0.7, metalness: 0.02 });
  const verdictSleeveMat = new THREE.MeshStandardMaterial({ color: 0xe9e2d2, roughness: 0.9, metalness: 0.01 });
  const verdictArm = new THREE.Group();
  verdictArm.name = "emperorVerdictArm";
  verdictArm.position.set(0.42, 0.16, 0.02);
  verdictArm.scale.setScalar(1.28);
  verdictArm.visible = false;
  // Geometry is authored pointing along +z (toward the arena); the updater
  // tilts the whole group to raise the reach.
  const verdictSleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.084, 0.42, 12), verdictSleeveMat);
  verdictSleeve.rotation.x = Math.PI / 2;
  verdictSleeve.position.z = 0.21;
  verdictArm.add(verdictSleeve);
  const verdictForearm = new THREE.Mesh(new THREE.CylinderGeometry(0.078, 0.07, 0.34, 12), verdictSkinMat);
  verdictForearm.rotation.x = Math.PI / 2;
  verdictForearm.position.z = 0.56;
  verdictArm.add(verdictForearm);
  const verdictFist = new THREE.Mesh(new THREE.SphereGeometry(0.1, 12, 10), verdictSkinMat);
  verdictFist.scale.set(1, 0.92, 1.05);
  verdictFist.position.z = 0.75;
  verdictArm.add(verdictFist);
  // Thumb on a pivot so a single rotation flips the verdict up or down.
  const verdictThumbPivot = new THREE.Group();
  verdictThumbPivot.position.set(0, 0, 0.75);
  const verdictThumb = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.028, 0.17, 8), verdictSkinMat);
  verdictThumb.position.y = 0.11;
  verdictThumbPivot.add(verdictThumb);
  verdictArm.add(verdictThumbPivot);
  emperorBody.add(verdictArm);

  const emperorLeftArm = namedNode(emperorBody, "emperorArmLeft");
  const emperorLap = namedNode(emperorBody, "emperorLap");

  const verdict = {
    arm: verdictArm,
    restArm: emperorRestArm,
    thumbPivot: verdictThumbPivot,
    focus: emperorBody,
    body: emperorBody,
    head: emperorHead,
    leftArm: emperorLeftArm,
    legs: emperorLegs,
    lap: emperorLap,
    bodyRestPosition: emperorBody.position.clone(),
    bodyRestRotation: emperorBody.rotation.clone(),
    headRestRotation: emperorHead?.rotation.clone() ?? new THREE.Euler(),
    leftArmRestRotation: emperorLeftArm?.rotation.clone() ?? new THREE.Euler(),
    restArmRestRotation: emperorRestArm?.rotation.clone() ?? new THREE.Euler(),
    lapRestRotation: emperorLap?.rotation.clone() ?? new THREE.Euler(),
    focusRestRotX: emperorBody.rotation.x,
    standT: 0,
    idlePhase: 2.7,
    t: 0,
  };

  // A shallow upper platform and balustrade make this read as an imperial
  // loggia without bringing stairs or gates back onto the arena-facing wall.
  const loggiaFloor = new THREE.Mesh(new THREE.BoxGeometry(8.65, 0.24, 2.55), imperialStoneMat);
  loggiaFloor.name = "loggiaFloor";
  loggiaFloor.position.set(0, 4.67, 0.75);
  loggiaFloor.castShadow = true;
  loggiaFloor.receiveShadow = true;
  group.add(loggiaFloor);

  const frontRail = new THREE.Mesh(new THREE.BoxGeometry(8.55, 0.14, 0.18), goldAccentMat);
  frontRail.name = "imperialFrontRail";
  frontRail.position.set(0, 5.34, 2.06);
  frontRail.castShadow = true;
  group.add(frontRail);
  for (const x of [-3.55, -2.75, -1.95, 1.95, 2.75, 3.55]) {
    const baluster = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.1, 0.58, 10), goldAccentMat);
    baluster.position.set(x, 5.02, 2.06);
    baluster.castShadow = true;
    group.add(baluster);
  }

  for (const side of [-1, 1]) {
    const innerColumn = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.19, 2.7, 18), goldAccentMat);
    innerColumn.name = `imperialInnerColumn_${side > 0 ? "r" : "l"}`;
    innerColumn.position.set(side * 2.25, 6.25, 1.18);
    innerColumn.castShadow = true;
    group.add(innerColumn);

    const columnBase = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.29, 0.14, 16), goldAccentMat);
    columnBase.position.set(side * 2.25, 4.88, 1.18);
    group.add(columnBase);

    const columnCapital = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.18, 0.48), goldAccentMat);
    columnCapital.position.set(side * 2.25, 7.62, 1.18);
    columnCapital.castShadow = true;
    group.add(columnCapital);
  }

  const entablature = new THREE.Mesh(new THREE.BoxGeometry(5.4, 0.18, 0.52), goldAccentMat);
  entablature.name = "imperialEntablature";
  entablature.position.set(0, 7.72, 1.18);
  entablature.castShadow = true;
  group.add(entablature);

  // Keep the canopy projection shallow. The previous tall front panel hid the
  // emperor and made the atrium read as one large red rectangle.
  const roofSourceMaterial = namedNode(group, "canopyRoof")?.material;
  const canopyJutRoof = new THREE.Mesh(
    new THREE.BoxGeometry(9.55, 0.24, 1.8),
    roofSourceMaterial ??
      new THREE.MeshStandardMaterial({ color: 0x6e211a, roughness: 0.88, metalness: 0.02 }),
  );
  canopyJutRoof.name = "canopyJutRoof";
  canopyJutRoof.position.set(0, 7.87, 3.08);
  canopyJutRoof.castShadow = true;
  canopyJutRoof.receiveShadow = true;
  group.add(canopyJutRoof);

  const jutDrape = new THREE.Mesh(
    new THREE.PlaneGeometry(8.45, 0.58, 18, 3),
    new THREE.MeshStandardMaterial({
      color: 0x9c3b32,
      roughness: 0.92,
      metalness: 0.01,
      side: THREE.DoubleSide,
      emissive: new THREE.Color(0x2a0806),
      emissiveIntensity: 0.35,
    }),
  );
  jutDrape.name = "canopyJutDrape";
  jutDrape.position.set(0, 7.43, 3.98);
  jutDrape.castShadow = true;
  jutDrape.receiveShadow = true;
  group.add(jutDrape);
  tagAnimatedCloth(jutDrape, { phase: 0.15, amplitude: 0.035 });

  for (const side of [-1, 1]) {
    const gatheredCurtain = new THREE.Mesh(
      new THREE.PlaneGeometry(0.72, 2.65, 8, 16),
      jutDrape.material,
    );
    gatheredCurtain.name = `imperialGatheredCurtain_${side > 0 ? "r" : "l"}`;
    gatheredCurtain.position.set(side * 3.98, 6.18, 3.99);
    gatheredCurtain.rotation.z = side * -0.055;
    gatheredCurtain.castShadow = true;
    group.add(gatheredCurtain);
    tagAnimatedCloth(gatheredCurtain, { phase: side > 0 ? 0.44 : 0.83, amplitude: 0.045 });

    const curtainTie = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.035, 8, 14), goldAccentMat);
    curtainTie.position.set(side * 3.98, 6.1, 4.02);
    curtainTie.rotation.y = Math.PI / 2;
    group.add(curtainTie);
  }

  for (const side of [-1, 1]) {
    const jutPost = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 4.35, 10), goldAccentMat);
    jutPost.name = `canopyJutPost_${side > 0 ? "r" : "l"}`;
    jutPost.position.set(side * 4.5, 5.57, 3.7);
    jutPost.castShadow = true;
    group.add(jutPost);
    const jutFinial = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), goldAccentMat);
    jutFinial.name = `canopyJutFinial_${side > 0 ? "r" : "l"}`;
    jutFinial.position.set(side * 4.5, 7.85, 3.7);
    group.add(jutFinial);
  }

  const canopyFront = tagAnimatedCloth(namedNode(group, "canopyFront"), { phase: 0.7, amplitude: 0.1 });
  const banner = tagAnimatedCloth(namedNode(group, "bannerLeft"), { phase: 0.28, amplitude: 0.07 });
  tagAnimatedCloth(namedNode(group, "bannerRight"), { phase: 0.6, amplitude: 0.07 });
  tagAnimatedCloth(namedNode(group, "sideDrapeLeft"), { phase: 0.45, amplitude: 0.08 });
  tagAnimatedCloth(namedNode(group, "sideDrapeRight"), { phase: 0.92, amplitude: 0.08 });

  // Throne torches: two gold stands standing on the loggia floor either side
  // of the emperor, so the flames frame him instead of floating beside the box
  // (placed in the box's own local frame, so orientation-safe). Static
  // billboards, no per-frame cost.
  const boxFlameTex = createRadialTexture({
    innerColor: "rgba(255, 200, 120, 0.95)",
    outerColor: "rgba(255, 110, 24, 0)",
  });
  for (const side of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.11, 1.7, 10), goldAccentMat);
    post.position.set(side * 1.55, 5.64, 1.05);
    post.castShadow = true;
    group.add(post);
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.1, 0.26, 12), goldAccentMat);
    cup.position.set(side * 1.55, 6.58, 1.05);
    group.add(cup);
    const flame = new THREE.Mesh(
      new THREE.PlaneGeometry(0.8, 1.2),
      new THREE.MeshBasicMaterial({
        map: boxFlameTex,
        color: 0xffc074,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        fog: false,
      }),
    );
    flame.position.set(side * 1.55, 7.02, 1.05);
    group.add(flame);
  }

  arenaRoot.add(group);
  return { canopyFront, banner, group, verdict };
}

function clearHeroGates(gates) {
  for (const gate of gates) {
    arenaRoot.remove(gate);
    disposeObjectTree(gate);
  }
  gates.length = 0;
}

function buildHeroGates() {
  const gates = [];
  // Side gates used to sit behind the guards and broke the plain-wall read.
  // Keep the API stable for the animation loop, but add no gate meshes.
  return gates;

  const template = sceneAssets.arenaGateTemplate?.scene;
  if (!template) {
    return gates;
  }

  // Prune any gate-ember flames from a previous call before adding new ones.
  if (typeof braziers !== "undefined") {
    for (let fi = braziers.flames.length - 1; fi >= 0; fi -= 1) {
      if (braziers.flames[fi].userData.isGateFlame) {
        braziers.flames.splice(fi, 1);
      }
    }
  }

  const gateTorchFlameGeo = new THREE.PlaneGeometry(0.72, 1.25);
  const gateTorchFlameMat = new THREE.MeshBasicMaterial({
    color: 0xffa64d,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    fog: false,
  });
  const gateGlowTex = createRadialTexture({
    innerColor: "rgba(255, 154, 64, 0.9)",
    outerColor: "rgba(255, 154, 64, 0)",
    innerStop: 0.08,
    outerStop: 1,
  });
  const gateGlowMat = new THREE.MeshBasicMaterial({
    color: 0xff9a40,
    map: gateGlowTex,
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
  });

  // Gate placement follows the rear wall arc instead of the old side wrap:
  // both portals sit behind the guard line, leaving the foreground sand open.
  // The rear-center gate is intentionally omitted so the fighter-facing back
  // wall stays a clean uninterrupted brick surface.
  const placements = [
    { angle: -Math.PI * 0.27, radiusX: 18.8, radiusZ: 13.6, y: 2.42, scale: 0.96 },
    { angle: -Math.PI * 0.73, radiusX: 18.8, radiusZ: 13.6, y: 2.42, scale: 0.96 },
  ];

  for (const placement of placements) {
    const gate = template.clone(true);
    const anchor = ellipsePoint(placement.radiusX, placement.radiusZ, placement.angle, placement.y);
    gate.position.copy(anchor);
    gate.rotation.y = inwardYaw(anchor);
    gate.scale.setScalar(placement.scale);
    gate.traverse((child) => {
      if (!child.isMesh) {
        return;
      }
      configureLoadedMesh(child);
      if (child.material?.name?.includes("mat_gate_stone") && sceneAssets.textures.stone) {
        child.material.map = sceneAssets.textures.stone;
        child.material.bumpMap = sceneAssets.textures.stoneBump ?? sceneAssets.textures.stone;
        child.material.bumpScale = 0.12;
        child.material.needsUpdate = true;
      }
      if (child.material?.name?.includes("mat_gate_cloth")) {
        tagAnimatedCloth(child, { phase: placement.angle, amplitude: 0.06 });
      }
    });
    // Gate torch dressing: 2 flame billboards flanking the arch + 1 warm glow disc.
    for (let torchSide = -1; torchSide <= 1; torchSide += 2) {
      const gateEmberFlame = new THREE.Mesh(gateTorchFlameGeo, gateTorchFlameMat.clone());
      gateEmberFlame.name = "gateEmberFlame";
      gateEmberFlame.position.set(torchSide * 1.5, 1.0, 0);
      gateEmberFlame.userData.phase = placement.angle * 1.7 + torchSide * 1.4;
      gateEmberFlame.userData.isGateFlame = true;
      gate.add(gateEmberFlame);
      if (typeof braziers !== "undefined") {
        braziers.flames.push(gateEmberFlame);
      }
    }
    const gateEmberGlow = new THREE.Mesh(
      new THREE.PlaneGeometry(2.4, 2.4),
      gateGlowMat.clone(),
    );
    gateEmberGlow.name = "gateEmberGlow";
    gateEmberGlow.position.set(0, 2.6, -0.4);
    gate.add(gateEmberGlow);

    gates.push(gate);
    arenaRoot.add(gate);
  }

  return gates;
}

async function enhanceVisualsWithAssets(players, sceneObjects, { fightersOnly = false } = {}) {
  try {
    if (preloadedAssetManifest) {
      sceneAssets.manifest = preloadedAssetManifest;
    } else {
      const manifestResponse = await fetch(ASSET_MANIFEST_URL, { cache: "no-cache" });
      if (!manifestResponse.ok) {
        throw new Error(`Manifest ${manifestResponse.status}`);
      }
      sceneAssets.manifest = await manifestResponse.json();
    }
    const presetName = REQUESTED_QUALITY_PRESET || sceneAssets.manifest.defaultQualityPreset || "balanced";
    const manifestPreset = sceneAssets.manifest.qualityPresets?.[presetName];
    if (manifestPreset && typeof manifestPreset === "object") {
      updateQualityPreset(manifestPreset);
      // Late-resolved preset may enable GTAO (e.g. cinematic); ensure the pass
      // is inserted at the correct composer position even though setupPostProcessing
      // already ran with the earlier (balanced/default) sceneQuality snapshot.
      if (sceneQuality.gtao) {
        ensureGtaoPass();
      }
    }

    const proceduralKeys = new Set(["sand", "stone", "metal"]);
    const textureEntries = Object.entries(sceneAssets.manifest.textures ?? {}).filter(
      ([key]) => !proceduralKeys.has(key),
    );
    const loadedTextures = await Promise.all(
      textureEntries.map(async ([key, url]) => {
        const repeat = key === "cloth" ? [4, 4] : null;
        const texture = await loadTextureAsset(url, { repeat, srgb: true });
        return [key, texture];
      }),
    );
    sceneAssets.textures = Object.fromEntries(loadedTextures);
    sceneAssets.textures.sand = proceduralTextures.arenaSand;
    sceneAssets.textures.stone = proceduralTextures.propStone;
    sceneAssets.textures.stoneBump = proceduralTextures.propStoneBump;
    sceneAssets.textures.stoneNormal = proceduralTextures.propStoneNormal;
    sceneAssets.textures.metal = proceduralTextures.metal;
    sceneAssets.textures.metalBump = proceduralTextures.metalBump;
    sceneAssets.textures.metalNormal = proceduralTextures.metalNormal;
    sceneAssets.textures.metalRough = proceduralTextures.metalRough;

    const fighterLoadResult = detailedFighterTemplatePromise
      ? await detailedFighterTemplatePromise
      : {
          asset: await gltfLoader.loadAsync(sceneAssets.manifest.fighters.base),
          error: null,
        };
    if (fighterLoadResult.error || !fighterLoadResult.asset) {
      throw fighterLoadResult.error ?? new Error("Detailed fighter model was empty.");
    }
    const fighterTemplate = fighterLoadResult.asset;
    sceneAssets.fighterTemplate = fighterTemplate;

    const upgradedFighters = [
      createAssetBackedFighter({
        accentColor: 0xa72b23,
        armorColor: 0xd8d1bf,
        side: 1,
        shieldType: "round",
      }),
      createAssetBackedFighter({
        accentColor: 0x3e6a9e,
        armorColor: 0xc4d5e4,
        side: -1,
        shieldType: "rect",
      }),
    ];
    swapPlayerFighter(players[0], upgradedFighters[0]);
    swapPlayerFighter(players[1], upgradedFighters[1]);

    // The emperor is centered in portrait too. Skip the off-camera gates
    // there and keep the procedural balcony if decorative assets fail.
    const [imperialBoxTemplate, arenaGateTemplate] = await Promise.all([
      gltfLoader.loadAsync(sceneAssets.manifest.heroProps.imperialBox).catch(() => null),
      fightersOnly ? null : gltfLoader.loadAsync(sceneAssets.manifest.heroProps.arenaGate).catch(() => null),
    ]);
    if (!imperialBoxTemplate) return true;
    sceneAssets.imperialBoxTemplate = imperialBoxTemplate;
    sceneAssets.arenaGateTemplate = arenaGateTemplate;

    arenaRoot.remove(sceneObjects.imperialBox.group);
    disposeObjectTree(sceneObjects.imperialBox.group);
    sceneObjects.imperialBox = buildImperialBoxFromAsset();
    imperialBox = sceneObjects.imperialBox;

    if (arenaGateTemplate) {
      clearHeroGates(sceneObjects.heroGates);
      sceneObjects.heroGates = buildHeroGates();
    }

    if (sceneObjects.crowdPack?.farCrowd?.material && sceneAssets.textures.crowdCard) {
      sceneObjects.crowdPack.farCrowd.material.map = sceneAssets.textures.crowdCard;
      sceneObjects.crowdPack.farCrowd.material.needsUpdate = true;
    }
    return true;
  } catch (error) {
    console.error("Detailed gladiator assets failed to load.", error);
    return false;
  }
}

function createPlayer({
  id,
  label,
  fighter,
  x,
  z,
  controller,
  facing,
  accentColor,
}) {
  fighter.root.position.set(x, GAME.groundY, z);
  arenaRoot.add(fighter.root);

  return {
    id,
    label,
    fighter,
    controller,
    x,
    z,
    y: 0,
    velocityX: 0,
    velocityY: 0,
    impulseX: 0,
    moveInput: 0,
    facing,
    health: GAME.maxHealth,
    hurtTimer: 0,
    invuln: 0,
    attack: null,
    recoverTimer: 0,
    stepTime: 0,
    footDustTimer: 0,
    footprintTimer: 0,
    footprintSide: id === "p1" ? -1 : 1,
    wasGrounded: true,
    landImpact: 0,
    contactTimer: 0,
    contactDirection: 0,
    contactPenetration: 0,
    contactImpulse: 0,
    contactPuffCooldown: 0,
    blockTimer: 0,
    blockDirection: 0,
    lastTacticAt: -Infinity,
    reactionTimer: 0,
    reactionDuration: 0.001,
    reactionStrength: 0,
    reactionDirection: 0,
    reactionType: "none",
    attackCooldown: 0,
    ko: false,
    accentColor,
    ai: {
      nextDecisionAt: 0,
      pending: false,
      moveAction: "idle",
      moveUntil: 0,
      lastAction: "idle",
      liveDegraded: false,
      lastSource: TEST_MODE ? "scripted" : controller?.configured ? "live" : "fallback",
      lastIntent: "hold_range",
      predictedOpponentAction: "idle",
      predictionConfidence: 0.5,
      targetRange: GAME.preferredSpacing,
      publicNote: "Awaiting the first tactical read.",
      readCorrect: 0,
      readTotal: 0,
      readEpoch: 0,
      scoredReadEpoch: -1,
      lastReadOutcome: "pending",
      lastNote: TEST_MODE
        ? "Opening book armed"
        : controller?.configured
          ? "Awaiting model action"
          : "No API key. Local fallback is driving the fighter.",
      lastLatencyMs: 0,
      scriptedActions: readOpeningActions(id),
      scriptedIndex: 0,
    },
  };
}

function resetPlayerState(player, x, facing) {
  player.x = x;
  player.z = -0.8;
  player.y = 0;
  player.velocityX = 0;
  player.velocityY = 0;
  player.impulseX = 0;
  player.health = GAME.maxHealth;
  player.ghostHealth = GAME.maxHealth;
  player.hurtTimer = 0;
  player.invuln = 0;
  player.attack = null;
  player.recoverTimer = 0;
  player.stepTime = 0;
  player.fighter.cadence = 0;
  player.fighter.floorLift = undefined;
  player.fighter.support = 0;
  player.footDustTimer = 0;
  player.footprintTimer = 0;
  player.footprintSide = player.id === "p1" ? -1 : 1;
  player.wasGrounded = true;
  player.landImpact = 0;
  player.contactTimer = 0;
  player.contactDirection = 0;
  player.contactPenetration = 0;
  player.contactImpulse = 0;
  player.contactPuffCooldown = 0;
  player.blockTimer = 0;
  player.blockDirection = 0;
  player.lastTacticAt = -Infinity;
  player.reactionTimer = 0;
  player.reactionDuration = 0.001;
  player.reactionStrength = 0;
  player.reactionDirection = 0;
  player.reactionType = "none";
  player.attackCooldown = 0;
  player.ko = false;
  player.facing = facing;
  player.moveInput = 0;
  player.ai.nextDecisionAt = 0;
  player.ai.pending = false;
  player.ai.moveAction = "idle";
  player.ai.moveUntil = 0;
  player.ai.lastAction = "idle";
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
  player.ai.lastNote = TEST_MODE
    ? "Opening book armed"
    : player.controller?.configured
      ? "Awaiting model action"
      : "No API key. Local fallback is driving the fighter.";
  player.ai.lastLatencyMs = 0;
  player.ai.scriptedIndex = 0;
}

function applyHealthUI(player, barEl, textEl, ghostEl = null) {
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

  if (ghostEl) {
    if (!Number.isFinite(player.ghostHealth)) {
      player.ghostHealth = player.health;
    }
    if (player.health >= player.ghostHealth) {
      player.ghostHealth = player.health;
    } else {
      const gap = player.ghostHealth - player.health;
      player.ghostHealth = Math.max(player.health, player.ghostHealth - Math.max(7, gap * 2.2) / 60);
    }
    ghostEl.style.width = `${clamp(player.ghostHealth / GAME.maxHealth, 0, 1) * 100}%`;
  }
}

let winnerOverlayTimer = 0;

function showWinnerOverlay(winner) {
  if (!winnerOverlayEl) {
    return;
  }
  if (winnerTitleEl) {
    winnerTitleEl.textContent = `${brandDisplayLabel(winner.controller)} Wins`;
  }
  if (winnerSubEl) {
    winnerSubEl.textContent = matchReadScoreLine(winner);
  }
  winnerOverlayEl.dataset.side = winner.id;
  window.clearTimeout(winnerOverlayTimer);
  winnerOverlayTimer = window.setTimeout(() => {
    if (matchState.isOver) {
      winnerOverlayEl.classList.add("visible");
    }
  }, 850);
}

function hideWinnerOverlay() {
  window.clearTimeout(winnerOverlayTimer);
  winnerOverlayEl?.classList.remove("visible");
}

function matchReadScoreLine(winner) {
  const loser = players.find((player) => player.id !== winner.id);
  if (!loser || ((winner.ai.readTotal ?? 0) <= 0 && (loser.ai.readTotal ?? 0) <= 0)) {
    return `${winner.controller?.model ?? winner.label} takes the Colosseum`;
  }

  return `Read accuracy ${readAccuracyLabel(winner)} vs ${readAccuracyLabel(loser)} • ${winner.controller?.model ?? winner.label}`;
}

function flashFightBanner(text) {
  if (!fightFlashEl) {
    return;
  }
  fightFlashEl.textContent = text;
  fightFlashEl.classList.remove("visible");
  void fightFlashEl.offsetWidth;
  fightFlashEl.classList.add("visible");
}

function startAttack(player, type, nowMs = performance.now()) {
  const attackType = ATTACKS[type] ? type : "punch";
  const definition = ATTACKS[attackType];
  player.ai.lastAction = attackType;
  player.ai.lastSource = "combat";
  player.ai.lastNote = "Combat read: sword strike";
  player.ai.lastLatencyMs = 0;
  pushDecisionFeed(player, attackType, { source: "combat" });
  player.attack = {
    type: attackType,
    // visual variety only: same timings, but ~45% of strikes play as an
    // overhead slash instead of a thrust
    flavor: Math.random() < 0.45 ? "slash" : "thrust",
    elapsed: 0,
    hasHit: false,
    whiffNoted: false,
    windupImpulseApplied: false,
    extensionImpulseApplied: false,
    ...definition,
  };
  player.recoverTimer = 0;
  player.blockTimer = 0;
  player.moveInput = 0;
  player.ai.moveAction = "idle";
  player.ai.moveUntil = nowMs;
  player.lastTacticAt = nowMs;
  matchState.lastExchangeAt = nowMs;
  player.attackCooldown = definition.duration + definition.recovery;
  arenaAudio.swing(0.85);
}

function normalizeAiAction(action) {
  if (action === "attack" || action === "punch" || action === "strike") {
    return "punch";
  }
  return AI_ACTIONS.includes(action) ? action : "idle";
}

function moveDirectionForAction(action) {
  return action === "right" ? 1 : action === "left" ? -1 : 0;
}

function actionForDirection(direction) {
  return direction > 0 ? "right" : direction < 0 ? "left" : "idle";
}

function duelBeatIndex(nowMs) {
  return Math.floor(nowMs / GAME.duelBeatMs);
}

function hasDuelInitiative(player, nowMs) {
  return (duelBeatIndex(nowMs) + (player.id === "p1" ? 0 : 1)) % 2 === 0;
}

function shouldCommitDefense(player, nowMs) {
  return (duelBeatIndex(nowMs) + (player.id === "p1" ? 1 : 0)) % 5 === 0;
}

function chooseRangeAttack(player, distance, nowMs) {
  return "punch";
}

function directionTowardOpponent(player, opponent) {
  return opponent.x >= player.x ? "right" : "left";
}

function attackRangeForAction(action) {
  return action === "attack" || action === "punch" ? ATTACKS.punch.range : 0;
}

function isAttackAction(action) {
  return action === "attack" || action === "punch";
}

function canStartRequestedAttack(player, opponent, action) {
  if (!isAttackAction(action) || !canAttackNow(player)) {
    return false;
  }
  return Math.abs(opponent.x - player.x) <= attackRangeForAction(action) + 0.08;
}

function startBlock(player, direction, nowMs = performance.now(), note = "Guard raised", force = false, logDecision = true) {
  if (!force && nowMs - player.lastTacticAt < GAME.tacticCooldownMs * 0.48) {
    return;
  }
  player.lastTacticAt = nowMs;
  if (logDecision) {
    player.ai.lastAction = "block";
    player.ai.lastSource = "combat";
    player.ai.lastLatencyMs = 0;
    pushDecisionFeed(player, "block", { source: "combat" });
  }
  player.ai.lastNote = note;
  player.blockTimer = Math.max(player.blockTimer, GAME.blockVisualTime);
  player.blockDirection = direction;
  player.impulseX += direction * 0.16;
  player.ai.moveAction = "idle";
  player.moveInput = 0;
  player.ai.lastNote = note;
}

function applyDuelAwareness(player, opponent, nowMs) {
  if (matchState.isOver || player.ko) {
    player.moveInput = 0;
    return;
  }

  const gap = opponent.x - player.x;
  const distance = Math.abs(gap);
  const directionToOpponent = gap >= 0 ? 1 : -1;
  const moveDirection = Math.sign(player.moveInput || 0);
  const movingToward = moveDirection !== 0 && moveDirection === directionToOpponent;
  const opponentMovingToward =
    Math.abs(opponent.velocityX) > 0.35 && Math.sign(opponent.velocityX) === -directionToOpponent;
  const recentExchange = nowMs - matchState.lastExchangeAt < 780;
  const guardFloor = player.blockTimer > 0 || opponent.blockTimer > 0 ? GAME.guardSpacing : GAME.minSpacing;
  const inStrikeBand = distance <= ATTACKS.punch.range && distance >= GAME.minSpacing - 0.18;
  const inBodyCrowd = distance < guardFloor + 0.18;
  const threatenedByActiveAttack =
    opponent.attack &&
    opponent.attack.elapsed >= opponent.attack.windupEnd * 0.28 &&
    opponent.attack.elapsed <= opponent.attack.hitEnd + 0.08 &&
    inAttackRange(opponent, player, opponent.attack);

  if (threatenedByActiveAttack && !player.attack && player.hurtTimer <= 0) {
    player.moveInput = 0;
    startBlock(player, opponent.facing, nowMs, "Reading attack: shield up", true);
    return;
  }

  if (inBodyCrowd && !player.attack) {
    player.moveInput = 0;
    if (opponent.attack || opponentMovingToward) {
      startBlock(player, opponent.facing, nowMs, "Close guard: shield up", false);
    } else if (inStrikeBand && canAttackNow(player) && hasDuelInitiative(player, nowMs)) {
      startAttack(player, chooseRangeAttack(player, distance, nowMs), nowMs);
      player.ai.lastNote = "Close guard: counter strike";
    } else {
      player.ai.lastNote = "Close guard: holding ground";
    }
    return;
  }

  if (recentExchange && !player.attack && player.hurtTimer <= 0 && distance < GAME.resetSpacing) {
    const shouldReset =
      player.blockTimer > 0 ||
      opponent.blockTimer > 0 ||
      player.recoverTimer > 0 ||
      opponent.recoverTimer > 0 ||
      player.ai.lastAction === "block" ||
      opponent.ai.lastAction === "block";
    if (shouldReset && nowMs - player.lastTacticAt > GAME.tacticCooldownMs * 0.68) {
      player.ai.moveAction = "idle";
      player.ai.moveUntil = nowMs;
      player.moveInput = 0;
      startBlock(player, opponent.facing, nowMs, "Resetting guard: shield up", false);
      return;
    }
  }

  if (movingToward && distance <= GAME.preferredSpacing + 0.28) {
    player.ai.moveAction = "idle";
    player.ai.moveUntil = nowMs;
    player.moveInput = 0;
    if (inStrikeBand && canAttackNow(player) && hasDuelInitiative(player, nowMs)) {
      startAttack(player, chooseRangeAttack(player, distance, nowMs), nowMs);
      player.ai.lastNote = "Spacing guard: strike instead of crowding";
    } else {
      player.ai.lastNote = "Spacing guard: hold range";
    }
    return;
  }

  if (inStrikeBand && canAttackNow(player) && !opponent.hurtTimer) {
    const shouldCounter =
      opponent.attack ||
      opponentMovingToward ||
      player.ai.lastAction === "idle" ||
      Math.abs(player.moveInput) <= 0.02;
    if (shouldCounter && hasDuelInitiative(player, nowMs)) {
      player.moveInput = 0;
      player.ai.moveAction = "idle";
      player.ai.moveUntil = nowMs;
      startAttack(player, chooseRangeAttack(player, distance, nowMs), nowMs);
      player.ai.lastNote = opponent.attack ? "Countering attack" : "Holding range and striking";
    } else if (Math.abs(player.moveInput) <= 0.02 && distance <= GAME.preferredSpacing + 0.1) {
      player.ai.lastNote = "Guarding the exchange";
    }
  }
}

function buildAiState(player, opponent, elapsed) {
  const signedDistance = roundNumber(opponent.x - player.x);

  return {
    timeSeconds: roundNumber(elapsed),
    arena: {
      minX: GAME.minX,
      maxX: GAME.maxX,
      minSpacing: GAME.minSpacing,
    },
    self: {
      x: roundNumber(player.x),
      y: roundNumber(player.y),
      velocityX: roundNumber(player.velocityX),
      health: roundNumber(player.health),
      grounded: player.y <= 0.001,
      facing: player.facing === 1 ? "right" : "left",
      canAttack: canAttackNow(player),
      canBlock: player.y <= 0.001 && !player.ko && !player.attack && player.hurtTimer <= 0.05,
      attackCooldown: roundNumber(player.attackCooldown),
      attacking: player.attack?.type ?? null,
      attackProgress: player.attack ? roundNumber(player.attack.elapsed / player.attack.duration, 2) : 0,
      hurt: player.hurtTimer > 0,
      blocking: player.blockTimer > 0,
      recovering: player.recoverTimer > 0,
      tooClose: Math.abs(signedDistance) < GAME.minSpacing + 0.18,
      lastAction: player.ai.lastAction,
      consecutiveBlocks: player.ai.consecutiveBlocks ?? 0,
    },
    opponent: {
      x: roundNumber(opponent.x),
      y: roundNumber(opponent.y),
      velocityX: roundNumber(opponent.velocityX),
      health: roundNumber(opponent.health),
      grounded: opponent.y <= 0.001,
      facing: opponent.facing === 1 ? "right" : "left",
      attacking: opponent.attack?.type ?? null,
      attackProgress: opponent.attack ? roundNumber(opponent.attack.elapsed / opponent.attack.duration, 2) : 0,
      hurt: opponent.hurtTimer > 0,
      blocking: opponent.blockTimer > 0,
      lastAction: opponent.ai.lastAction,
    },
    distance: {
      signed: signedDistance,
      horizontal: roundNumber(Math.abs(signedDistance)),
    },
    attacks: {
      attackRange: ATTACKS.punch.range,
      shieldBlockPreventsDamage: true,
      idealSpacing: GAME.preferredSpacing,
    },
    allowedActions: AI_ACTIONS,
  };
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

function commitAiAction(player, action, result, nowMs) {
  const nextAction = normalizeAiAction(action);
  scoreOpponentRead(player, nextAction);
  player.ai.consecutiveBlocks = nextAction === "block" ? (player.ai.consecutiveBlocks ?? 0) + 1 : 0;
  player.ai.lastAction = nextAction;
  player.ai.lastSource = result.source ?? "fallback";
  player.ai.lastIntent = result.intent ?? (nextAction === "block" ? "defend" : isAttackAction(nextAction) ? "pressure" : "hold_range");
  player.ai.predictedOpponentAction = normalizeAiAction(result.predictedOpponentAction ?? "idle");
  player.ai.predictionConfidence = clamp(Number(result.predictionConfidence ?? 0.5), 0, 1);
  player.ai.targetRange = Number.isFinite(Number(result.targetRange)) ? Number(result.targetRange) : GAME.preferredSpacing;
  player.ai.publicNote = result.publicNote ?? result.note ?? "Decision received";
  player.ai.readEpoch = (player.ai.readEpoch ?? 0) + 1;
  player.ai.scoredReadEpoch = -1;
  player.ai.lastReadOutcome = "pending";
  player.ai.lastNote = result.note ?? "Decision received";
  player.ai.lastLatencyMs = Number.isFinite(result.latencyMs) ? result.latencyMs : 0;
  if (!TEST_MODE && player.controller?.configured && result.source !== "scripted") {
    player.ai.liveDegraded = result.source !== "live";
  }
  pushDecisionFeed(player, nextAction, result);

  if (nextAction === "left" || nextAction === "right") {
    player.ai.moveAction = nextAction;
    player.ai.moveUntil = nowMs + AI_MOVE_HOLD_MS;
  } else {
    player.ai.moveAction = "idle";
    player.ai.moveUntil = nowMs;
  }

  if (nextAction === "block") {
    const opponent = player.id === "p1" ? players[1] : players[0];
    startBlock(player, opponent.facing, nowMs, result.note ?? "Model chose block", true, false);
  } else if (isAttackAction(nextAction)) {
    const opponent = player.id === "p1" ? players[1] : players[0];
    const distance = Math.abs(opponent.x - player.x);
    if (canStartRequestedAttack(player, opponent, nextAction)) {
      startAttack(player, nextAction, nowMs);
    } else if (canAttackNow(player)) {
      const toward = directionTowardOpponent(player, opponent);
      player.ai.moveAction = toward;
      player.ai.moveUntil = nowMs + Math.max(AI_MOVE_HOLD_MS, 760);
      player.ai.lastNote = `${result.note ?? "Decision received"} • closing before ${nextAction}`;
      player.moveInput = toward === "right" ? 1 : -1;
      player.attackCooldown = Math.max(player.attackCooldown, 0.16);
      if (distance <= GAME.preferredSpacing + 0.24) {
        startAttack(player, chooseRangeAttack(player, distance, nowMs), nowMs);
      }
    }
  }
}

function hasRemainingOpeningMoves(player) {
  return TEST_MODE && player.ai.scriptedIndex < player.ai.scriptedActions.length;
}

function openingPhaseActive() {
  return TEST_MODE && players.some((player) => hasRemainingOpeningMoves(player));
}

function totalOpeningMoves() {
  return players.reduce((total, player) => total + player.ai.scriptedActions.length, 0);
}

function completedOpeningMoves() {
  return players.reduce(
    (total, player) => total + Math.min(player.ai.scriptedIndex, player.ai.scriptedActions.length),
    0,
  );
}

function nextOpeningAction(player) {
  return player.ai.scriptedActions[player.ai.scriptedIndex] ?? null;
}

function consumeOpeningAction(player, nowMs) {
  if (!hasRemainingOpeningMoves(player)) {
    return false;
  }

  const moveNumber = player.ai.scriptedIndex + 1;
  const moveTotal = player.ai.scriptedActions.length;
  const action = player.ai.scriptedActions[player.ai.scriptedIndex];
  player.ai.scriptedIndex += 1;

  commitAiAction(
    player,
    action,
    {
      source: "scripted",
      note:
        moveNumber >= moveTotal
          ? LIVE_MODE_READY
            ? `Opening book complete • live AI takes over next`
            : `Opening book complete • local fallback takes over next`
          : `Opening book ${moveNumber}/${moveTotal}`,
      latencyMs: 0,
    },
    nowMs,
  );
  player.ai.nextDecisionAt = nowMs + AI_INTERVAL_MS;
  return true;
}

function buildOpeningStatus(player) {
  if (!TEST_MODE) {
    return "";
  }

  const total = player.ai.scriptedActions.length;
  if (!total) {
    return "Live AI only";
  }

  if (hasRemainingOpeningMoves(player)) {
    const moveNumber = player.ai.scriptedIndex + 1;
    return `Next scripted move ${moveNumber}/${total}: ${formatActionLabel(nextOpeningAction(player))}`;
  }

  return LIVE_MODE_READY ? "Opening book complete • live AI online" : "Opening book complete • local fallback online";
}

function renderOpeningMoves(listEl, player) {
  if (!listEl) {
    return;
  }

  const useCardTrack = listEl.classList.contains("move-track");
  const sideClass = player.id === "p1" ? "left" : "right";
  const activePhase = openingPhaseActive();
  const renderKey = [
    useCardTrack ? "cards" : "list",
    sideClass,
    activePhase ? "scripted" : "done",
    player.ai.scriptedIndex,
    player.ai.scriptedActions.join(","),
  ].join("|");

  if (listEl.dataset.renderKey === renderKey) {
    return;
  }
  listEl.dataset.renderKey = renderKey;

  if (!player.ai.scriptedActions.length) {
    listEl.innerHTML = useCardTrack
      ? `<span class="move-chip move-chip-${sideClass} move-chip-empty"><span class="move-chip-label">${LIVE_MODE_READY ? "Live AI only" : "Local fallback only"}</span></span>`
      : `<span class="opening-move opening-move-empty">${LIVE_MODE_READY ? "Live AI only" : "Local fallback only"}</span>`;
    return;
  }

  listEl.innerHTML = player.ai.scriptedActions
    .map((action, index) => {
      let state = "queued";
      if (index < player.ai.scriptedIndex) {
        state = "done";
      } else if (activePhase && index === player.ai.scriptedIndex) {
        state = "current";
      }

      if (useCardTrack) {
        return `
          <span class="move-chip move-chip-${sideClass} move-chip-${state}" data-state="${state}" data-action="${action}">
            <span class="move-chip-index">${index + 1}</span>
            <span class="move-chip-label">${formatActionLabel(action)}</span>
          </span>
        `;
      }

      return `
        <span class="opening-move opening-move-${state}" data-state="${state}" data-action="${action}">
          <span class="opening-move-index">${index + 1}</span>
          <span class="opening-move-label">${formatActionLabel(action)}</span>
        </span>
      `;
    })
    .join("");
}

function updateOpeningBoard() {
  if (!TEST_MODE) {
    document.body.dataset.openingPhase = "live";
    return;
  }

  const activePhase = openingPhaseActive();
  const completed = completedOpeningMoves();
  const total = totalOpeningMoves();
  document.body.dataset.openingPhase = activePhase ? "scripted" : "live";

  if (testModeBadgeEl) {
    testModeBadgeEl.textContent = activePhase
      ? "Test Mode • Scripted Opening"
      : LIVE_MODE_READY
        ? "Test Mode • Live AI"
        : "Test Mode • Local Fallback";
  }

  if (openingSummaryEl) {
    openingSummaryEl.textContent = activePhase
      ? TEST_OPENING?.summary || "First 10 moves per gladiator are emulated locally before the next decision layer takes over."
      : LIVE_MODE_READY
        ? "Scripted opening complete. Live model-vs-model decisions are now controlling both gladiators."
        : "Scripted opening complete. Missing-key fighters are now using local fallback decisions.";
  }

  if (openingProgressEl) {
    openingProgressEl.textContent = `Opening book ${completed} / ${total} moves`;
  }

  if (p1OpeningStatusEl) {
    p1OpeningStatusEl.textContent = buildOpeningStatus(players[0]);
  }

  if (p2OpeningStatusEl) {
    p2OpeningStatusEl.textContent = buildOpeningStatus(players[1]);
  }

  renderOpeningMoves(p1OpeningListEl, players[0]);
  renderOpeningMoves(p2OpeningListEl, players[1]);
}

function updateRoundNarrative() {
  if (matchState.isOver) {
    return;
  }

  if (openingPhaseActive()) {
    roundBannerEl.textContent = "Opening Book";
    roundSubtextEl.textContent =
      "The first 10 moves for each gladiator are emulated locally so you can inspect the choreography before the next decision layer takes over.";
    fxModeEl.textContent = "Scripted opener + text state + sparks";
    return;
  }

  roundBannerEl.textContent = "Fight";
  roundSubtextEl.textContent =
    TEST_MODE && totalOpeningMoves() > 0
      ? LIVE_MODE_READY
        ? "Opening book complete. Both server-side models are now improvising from live text-state packets."
        : "Opening book complete. API keys are missing, so local fallback decisions are driving the duel."
      : LIVE_MODE_READY
        ? "First gladiator to empty the opponent health wins. Both sides are driven by server-side LLM decisions."
        : "No API keys detected. Local fallback is driving a full-speed recordable duel.";
  fxModeEl.textContent =
    matchState.spectacleLevel > 1.3
      ? "Text state + dust + sparks +"
      : LOCAL_FALLBACK_ACTIVE
        ? "Local fallback + dust + sparks"
        : "Text state + dust + sparks";
}

async function requestAiDecision(player, opponent, elapsed, nowMs) {
  if (!player.controller || player.ai.pending || matchState.isOver || player.ko) {
    return;
  }

  player.ai.pending = true;
  player.ai.lastNote = "Thinking";

  try {
    const response = await fetch("/api/ai-action", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        provider: player.controller.provider,
        fighterId: player.id,
        state: buildAiState(player, opponent, elapsed),
      }),
    });

    const result = await response.json();
    if (!response.ok) {
      throw new Error(result.error || "AI request failed");
    }

    commitAiAction(player, result.action, result, performance.now());
  } catch (error) {
    commitAiAction(
      player,
      "idle",
      {
        source: "fallback",
        note: error instanceof Error ? error.message : "AI request failed",
        latencyMs: 0,
      },
      performance.now(),
    );
  } finally {
    const decisionFinishedAt = performance.now();
    player.ai.pending = false;
    player.ai.nextDecisionAt = decisionFinishedAt + AI_INTERVAL_MS;
  }
}

async function reportCompletedMatch(winner, loser) {
  if (!HISTORY_ENABLED || matchState.historySaved) {
    return;
  }

  matchState.historySaved = true;
  matchState.historySaveState = "saving";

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

    matchState.historySaveState = "saved";
  } catch (error) {
    matchState.historySaved = false;
    matchState.historySaveState = "error";
    console.warn("Fight history save failed", error);
  }
}

function updateCombo(ownerId, now) {
  if (matchState.combo.owner === ownerId && matchState.combo.expiresAt > now) {
    matchState.combo.count += 1;
  } else {
    matchState.combo.owner = ownerId;
    matchState.combo.count = 1;
  }
  matchState.combo.expiresAt = now + 1.2;
}

function triggerImpact(position, strength, kind = "block", direction = 1, struckPlayer = null) {
  matchState.impact.position.copy(position);
  matchState.impact.strength = strength;
  matchState.impact.kind = kind;
  matchState.impact.direction = direction || 1;
  matchState.impact.timeLeft = IMPACT_EFFECT_TIME;
  matchState.crowdReaction.angle = Math.atan2(position.z, position.x);
  matchState.crowdReaction.duration = kind === "body" ? 1.12 : 0.86;
  matchState.crowdReaction.timeLeft = matchState.crowdReaction.duration;
  matchState.crowdReaction.strength = strength * (kind === "body" ? 1 : 0.68);
  matchState.crowdReaction.kind = kind;
  matchState.director.hitStopTime = Math.max(matchState.director.hitStopTime, kind === "body" ? 0.065 : 0.042);
  matchState.director.shakeDuration = kind === "body" ? 0.32 : 0.18;
  matchState.director.shakeTime = matchState.director.shakeDuration;
  matchState.director.shakeStrength = Math.max(
    matchState.director.shakeStrength,
    strength * (kind === "body" ? 0.18 : 0.055),
  );
  matchState.director.shakeDirection = direction || 1;
  if (kind === "body") {
    arenaAudio.thud(clamp(0.7 + strength * 0.5, 0.5, 1.3));
  } else if (kind === "block") {
    arenaAudio.clash(clamp(0.6 + strength * 0.5, 0.4, 1.1));
  } else {
    arenaAudio.hit(clamp(0.5 + strength * 0.5, 0.4, 1));
  }
  spawnImpactParticles(position, direction || 1, kind, strength);
  if (struckPlayer) {
    spawnGroundPuff(
      groundPuffs,
      struckPlayer.x - direction * 0.08,
      struckPlayer.z - 0.24,
      kind === "body" ? 0.66 : 0.44,
    );
    spawnSandMark(
      sandMarks,
      struckPlayer.x - direction * 0.18,
      struckPlayer.z - 0.25,
      struckPlayer.facing,
      "impact",
      kind === "body" ? 0.76 : 0.48,
    );
  }
}

function setReaction(player, { type, direction, strength, duration }) {
  player.reactionType = type;
  player.reactionDirection = direction;
  player.reactionStrength = strength;
  player.reactionDuration = Math.max(duration, 0.001);
  player.reactionTimer = Math.max(player.reactionTimer, duration);
}

function attackReach(attacker, attack) {
  const progress = clamp(attack.elapsed / attack.duration, 0, 1);
  const activeStart = attack.hitStart / attack.duration;
  const activeEnd = attack.hitEnd / attack.duration;
  const strike = phasePulse(progress, Math.max(activeStart - 0.08, 0), activeStart + 0.04, activeEnd + 0.08);
  const load = smoothstep(0, activeStart, progress);
  const restingReach = 1.55;
  const committedReach = attack.range + 0.2;
  return mix(restingReach, committedReach, clamp(strike * 1.06 + load * 0.16, 0, 1));
}

function attackTargetX(attacker, defender, target) {
  if (target === "shield") {
    return defender.x - attacker.facing * 0.72;
  }
  return defender.x - attacker.facing * 0.08;
}

function impactContactPoint(attacker, defender, attack, target = "body") {
  const frontOffset = target === "shield" ? 0.84 : 0.58;
  const height = target === "shield" ? 1.64 : 1.58;
  const zOffset = target === "shield" ? -0.36 : -0.3;
  return new THREE.Vector3(
    defender.x - attacker.facing * frontOffset,
    height + defender.y * 0.2,
    defender.z + zOffset,
  );
}

function attackContact(attacker, defender, attack, target = "body") {
  const gap = defender.x - attacker.x;
  const sameDirection = Math.sign(gap || attacker.facing) === attacker.facing;
  const vertical = Math.abs(defender.y - attacker.y);
  if (!sameDirection || vertical > 1.25) {
    return false;
  }

  const targetX = attackTargetX(attacker, defender, target);
  const reachDistance = Math.abs(targetX - attacker.x);
  const reach = attackReach(attacker, attack);
  const contactRadius = target === "shield" ? 0.62 : 0.52;
  const minimumReach = 1.36;
  return reachDistance >= minimumReach && reachDistance <= reach + contactRadius;
}

function canBlockAttack(attacker, defender, attack) {
  if (defender.ko || defender.y > 0.08) {
    return false;
  }
  if (defender.attack) {
    return false;
  }
  if (defender.blockTimer <= 0) {
    return false;
  }
  if (defender.facing !== -attacker.facing) {
    return false;
  }
  if (!attackContact(attacker, defender, attack, "shield")) {
    return false;
  }
  return true;
}

function applyWhiffedAttack(attacker, defender, attack) {
  attacker.recoverTimer = Math.max(attacker.recoverTimer, 0.16);
  attacker.impulseX += attacker.facing * 0.14;
  setReaction(attacker, {
    type: "whiff",
    direction: attacker.facing,
    strength: 0.34,
    duration: 0.22,
  });
  spawnGroundPuff(groundPuffs, attacker.x + attacker.facing * 0.6, attacker.z - 0.22, 0.58);
  spawnSandMark(
    sandMarks,
    attacker.x + attacker.facing * 0.42,
    attacker.z - 0.24,
    attacker.facing,
    "scuff",
    0.62,
  );
  if (!defender.attack && defender.hurtTimer <= 0 && defender.blockTimer <= 0.04) {
    defender.ai.nextDecisionAt = Math.min(defender.ai.nextDecisionAt, performance.now() + 140);
    defender.ai.lastNote = "Opponent whiffed: counter window";
  }
  spawnDamagePopup(attacker.x + attacker.facing * 1.1, 3.4, attacker.z, "MISS", "#d8cfc2", 0.66);
  duelStateEl.textContent = "Whiffed";
}

function applyBlockedHit(attacker, defender, attack) {
  defender.blockTimer = Math.max(defender.blockTimer, GAME.blockVisualTime);
  defender.blockDirection = attacker.facing;
  defender.invuln = Math.max(defender.invuln, 0.16);
  defender.impulseX += attacker.facing * 0.86;
  attacker.impulseX -= attacker.facing * 0.46;
  defender.velocityX += attacker.facing * 0.28;
  attacker.velocityX -= attacker.facing * 0.22;
  attacker.ai.moveAction = actionForDirection(-attacker.facing);
  attacker.ai.moveUntil = Math.max(attacker.ai.moveUntil, performance.now() + 430);
  attacker.moveInput = -attacker.facing * 0.78;
  defender.ai.moveAction = "idle";
  defender.ai.moveUntil = performance.now() + 180;
  defender.attackCooldown = Math.min(defender.attackCooldown, 0.12);
  defender.ai.nextDecisionAt = Math.min(defender.ai.nextDecisionAt, performance.now() + 120);
  defender.ai.lastNote = "Blocked clean: riposte window";
  attacker.recoverTimer = Math.max(attacker.recoverTimer, 0.24);
  setReaction(defender, {
    type: "block",
    direction: attacker.facing,
    strength: 0.76,
    duration: 0.34,
  });
  setReaction(attacker, {
    type: "blocked",
    direction: -attacker.facing,
    strength: 0.5,
    duration: 0.26,
  });
  triggerImpact(
    impactContactPoint(attacker, defender, attack, "shield"),
    0.66,
    "block",
    attacker.facing,
    defender,
  );
  spawnSandMark(sandMarks, defender.x - attacker.facing * 0.12, defender.z - 0.22, defender.facing, "scuff", 0.68);
  spawnDamagePopup(defender.x, 3.3 + defender.y, defender.z, "BLOCKED", "#ffd87a", 0.7);
  matchState.crowdSurge = Math.max(matchState.crowdSurge ?? 0, 0.8);
  duelStateEl.textContent = "Blocked";
}

function applyHit(attacker, defender, attack) {
  if (defender.invuln > 0 || defender.ko) {
    return;
  }

  if (canBlockAttack(attacker, defender, attack)) {
    applyBlockedHit(attacker, defender, attack);
    return;
  }

  defender.health = clamp(defender.health - attack.damage, 0, GAME.maxHealth);
  matchState.lastExchangeAt = performance.now();
  matchState.crowdSurge = 1.5;
  defender.hurtTimer = 0.44;
  defender.invuln = 0.4;
  defender.moveInput = 0;
  defender.ai.moveAction = actionForDirection(attacker.facing);
  defender.ai.moveUntil = performance.now() + 450;
  defender.moveInput = attacker.facing * 0.68;
  attacker.ai.moveAction = "idle";
  attacker.ai.moveUntil = performance.now() + 260;
  defender.impulseX += attacker.facing * 1.32;
  attacker.impulseX += attacker.facing * 0.18;
  defender.velocityX += attacker.facing * 0.64;
  attacker.velocityX *= 0.22;
  attacker.impulseX *= 0.72;
  const hitGap = Math.abs(defender.x - attacker.x);
  const desiredHitGap = GAME.minSpacing + 0.24;
  if (hitGap < desiredHitGap) {
    const correction = desiredHitGap - hitGap;
    attacker.x = clamp(attacker.x - attacker.facing * correction * 0.12, GAME.minX, GAME.maxX);
    defender.x = clamp(defender.x + attacker.facing * correction * 0.88, GAME.minX, GAME.maxX);
  }
  defender.contactTimer = Math.max(defender.contactTimer, GAME.contactVisualTime);
  defender.contactDirection = attacker.facing;
  defender.contactImpulse = Math.max(defender.contactImpulse, 3.65);
  attacker.contactTimer = Math.max(attacker.contactTimer, GAME.contactVisualTime * 0.28);
  attacker.contactDirection = -attacker.facing;
  attacker.contactImpulse = Math.max(attacker.contactImpulse, 0.7);
  setReaction(defender, {
    type: attack.type,
    direction: attacker.facing,
    strength: 1.02,
    duration: 0.42,
  });
  setReaction(attacker, {
    type: "followThrough",
    direction: attacker.facing,
    strength: 0.28,
    duration: 0.22,
  });
  defender.velocityY = Math.max(defender.velocityY, attack.launch);
  triggerImpact(
    impactContactPoint(attacker, defender, attack, "body"),
    0.95,
    "body",
    attacker.facing,
    defender,
  );
  spawnGroundPuff(groundPuffs, attacker.x, attacker.z - 0.18, 0.56);
  spawnBloodFloorSplash(effects?.bloodFloorMarks, defender.x, defender.z + 0.05, attacker.facing, 1.22);
  spawnSandMark(sandMarks, defender.x - attacker.facing * 0.18, defender.z - 0.26, defender.facing, "impact", 0.96);
  spawnSandMark(sandMarks, attacker.x + attacker.facing * 0.44, attacker.z - 0.18, attacker.facing, "scuff", 0.76);
  updateCombo(attacker.id, clock.getElapsed());
  spawnDamagePopup(defender.x, 3.4 + defender.y, defender.z, `-${attack.damage}`, "#ff5240", 0.85);
  duelStateEl.textContent = attack.label;

  if (defender.health <= 0) {
    defender.ko = true;
    matchState.isOver = true;
    matchState.winner = attacker.label;
    matchState.winnerId = attacker.id;
    // Verdict: a dominant victor (still healthy) turns the thumb down on the
    // outmatched loser; a hard-fought win earns the loser a thumb up.
    matchState.verdictThumb = attacker.health >= 55 ? -1 : 1;
    matchState.director.koTime = 1.9;
    // Whole-arena payoff: everyone rises for the knockout and the crowd hurls
    // petals into the sand; a dominant win (thumb down) gets an extra shower.
    matchState.crowdKoSurge = 1;
    matchState.autoRestartAt = performance.now() + 5200;
    spawnKoBloodPool(koBloodPool, defender.x + attacker.facing * 0.3, defender.z + 0.05);
    spawnThrownPetals(thrownPetals, matchState.verdictThumb < 0 ? 60 : 42);
    arenaAudio.roar();
    roundBannerEl.textContent = `${attacker.label} Wins`;
    roundSubtextEl.textContent = "Match over. A new duel will begin automatically.";
    duelStateEl.textContent = "Knockout";
    spawnDamagePopup(defender.x, 3.8 + defender.y, defender.z, "K.O.!", "#ffd24a", 1.15);
    showWinnerOverlay(attacker);
    void reportCompletedMatch(attacker, defender);
  }
}

function facingFor(player, opponent) {
  return player.x <= opponent.x ? 1 : -1;
}

function inAttackRange(attacker, defender, attack) {
  return attackContact(attacker, defender, attack, "body");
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
      onGroundHit: (x, z) => {
        spawnBloodFloorMark(
          effects.bloodFloorMarks,
          x,
          z,
          matchState.impact.direction || (Math.random() > 0.5 ? 1 : -1),
          0.22 + Math.random() * 0.54,
          Math.random() < 0.18 ? "smear" : "drop",
        );
      },
    });
    updateBloodFloorMarks(effects.bloodFloorMarks, dt);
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

    if (matchState.impact.timeLeft <= 0) {
      effects.dustRing.material.opacity = 0;
      effects.flash.material.opacity = 0;
      effects.bodySplash.material.opacity = 0;
      return;
    }

    matchState.impact.timeLeft = Math.max(0, matchState.impact.timeLeft - dt);
    const normalized = matchState.impact.timeLeft / IMPACT_EFFECT_TIME;
    const radius = (1 - normalized) * (1.4 + matchState.impact.strength * matchState.spectacleLevel);
    const bodyImpact = matchState.impact.kind === "body";

    effects.dustRing.material.color.setHex(bodyImpact ? 0x4d0b08 : 0xd5a46a);
    effects.flash.material.color.setHex(bodyImpact ? 0x5e0606 : 0xffd79f);

    effects.dustRing.position.x = matchState.impact.position.x;
    effects.dustRing.position.z = matchState.impact.position.z;
    effects.dustRing.scale.setScalar(1 + radius * 0.7);
    effects.dustRing.material.opacity = (bodyImpact ? 0.16 : 0.24) * normalized;
    effects.flash.position.set(
      matchState.impact.position.x,
      matchState.impact.position.y,
      matchState.impact.position.z,
    );
    effects.flash.lookAt(camera.position);
    effects.flash.material.opacity = (bodyImpact ? 0 : 0.46) * normalized * matchState.impact.strength;
    effects.flash.scale.setScalar((bodyImpact ? 0.5 : 0.85) + radius * (bodyImpact ? 0.18 : 0.46));
    effects.bodySplash.position.set(
      matchState.impact.position.x + matchState.impact.direction * 0.62,
      matchState.impact.position.y + 0.08,
      matchState.impact.position.z + 0.24,
    );
    effects.bodySplash.lookAt(camera.position);
    effects.bodySplash.rotation.z += Math.sin(clock.getElapsed() * 5) * 0.1;
    effects.bodySplash.material.opacity = bodyImpact ? clamp(0.92 * normalized * matchState.impact.strength, 0, 1) : 0;
    effects.bodySplash.scale.set(1.55 + radius * 0.38, 0.95 + radius * 0.18, 1);
  };
}

function updateAssetDrivenFighter(player, opponent, dt) {
  const fighter = player.fighter;
  if (!fighter.usingClips || !fighter.mixer) {
    return false;
  }

  const grounded = player.y <= 0.001;
  const threatened =
    Boolean(opponent.attack) &&
    !player.attack &&
    !player.ko &&
    inAttackRange(opponent, player, opponent.attack);

  let clipName = "idle";
  let restart = false;
  let timeScale = 1;
  let fade = 0.16;

  if (player.ko) {
    clipName = "ko";
    restart = !fighter.wasKo;
    timeScale = 0.92;
    fade = 0.08;
  } else if (matchState.isOver && matchState.winnerId === player.id) {
    clipName = "victory";
    timeScale = 1;
    fade = 0.3;
  } else if (player.blockTimer > 0.02) {
    clipName = "block";
    restart = !fighter.wasBlocking;
    timeScale = 1.18;
    fade = 0.05;
  } else if (player.hurtTimer > 0.01) {
    clipName = "hurt";
    restart = !fighter.wasHurt;
    timeScale = 1.12;
    fade = 0.06;
  } else if (player.attack?.type === "punch") {
    clipName = player.attack.flavor === "slash" ? "slash" : "punch";
    restart = fighter.lastAttackRef !== player.attack;
    timeScale = 1.0;
    fade = 0.05;
  } else if (threatened) {
    clipName = "block";
    restart = !fighter.wasThreatened;
    timeScale = 1;
    fade = 0.08;
  } else if (player.recoverTimer > 0.035) {
    clipName = "recover";
    restart = fighter.activeClip !== "recover";
    timeScale = 0.94;
    fade = 0.09;
  } else if (Math.abs(player.velocityX) > 0.24 || Math.abs(player.moveInput) > 0.08) {
    clipName = "locomotion";
    const strideSpeed = clamp(Math.abs(player.velocityX) / GAME.moveSpeed, 0, 1.2);
    // Reverse the walking cycle while backing up. Ease through direction
    // changes so a short AI input does not snap the legs to a new phase.
    const direction = Math.sign(player.velocityX * player.facing);
    const cadence = direction * Math.min(1.85, strideSpeed * 2.1);
    const previous = fighter.activeClip === "locomotion" ? fighter.cadence : 0;
    fighter.cadence = damp(previous, cadence, 1 - Math.exp(-dt * 18));
    timeScale = fighter.cadence;
    fade = 0.18;
  }

  restoreFighterClipPose(fighter);
  playFighterClip(fighter, clipName, { restart, timeScale, fade });
  if (fighter.activeAction) {
    if (clipName === "block" && player.blockTimer > 0.02 && fighter.activeAction.time >= 0.2) {
      // Hold the braced pose: pin the time but keep a tiny timescale so the
      // mixer keeps evaluating (a true zero stops property writes entirely).
      fighter.activeAction.time = 0.2;
      fighter.activeAction.setEffectiveTimeScale(0.0001);
    } else {
      fighter.activeAction.setEffectiveTimeScale(timeScale);
    }
  }
  fighter.mixer.update(dt);
  captureFighterClipPose(fighter);

  fighter.lastAttackRef = player.attack ?? null;
  fighter.wasHurt = player.hurtTimer > 0.01;
  fighter.wasBlocking = player.blockTimer > 0.02;
  fighter.wasThreatened = threatened;
  fighter.wasAirborne = !grounded;
  fighter.wasKo = player.ko;
  return true;
}

function applyFighterMotionOverlay(player, opponent, elapsed, dt) {
  const fighter = player.fighter;
  const motion = fighter.motion ?? (fighter.motion = createMotionState());
  const motionRoot = fighter.motionRoot ?? fighter.root;
  const poseRoot = fighter.poseRoot ?? motionRoot;
  const grounded = player.y <= 0.001;
  const velocityRatio = clamp(Math.abs(player.velocityX) / GAME.moveSpeed, 0, 1.25);
  const moveMagnitude = Math.max(Math.abs(player.moveInput) * 0.55, velocityRatio);
  const moveDelta = player.moveInput - motion.lastMoveInput;
  const attackType = player.attack?.type ?? null;
  const attackProgress = player.attack ? clamp(player.attack.elapsed / player.attack.duration, 0, 1) : 0;
  const activeStart = player.attack ? player.attack.hitStart / player.attack.duration : 0.35;
  const activeEnd = player.attack ? player.attack.hitEnd / player.attack.duration : 0.55;
  const attackLoad = player.attack ? phasePulse(attackProgress, 0, Math.max(activeStart - 0.08, 0.12), activeStart + 0.04) : 0;
  const attackStrike = player.attack ? phasePulse(attackProgress, Math.max(activeStart - 0.06, 0), activeStart + 0.05, Math.min(activeEnd + 0.08, 1)) : 0;
  const attackRecover = player.attack ? smoothstep(activeEnd, 1, attackProgress) : 0;
  const attackPulse = player.attack ? Math.max(attackLoad * 0.58, attackStrike, Math.sin(attackProgress * Math.PI) * 0.34) : 0;
  const contactPulse =
    clamp(player.contactTimer / GAME.contactVisualTime, 0, 1) *
    clamp(0.22 + player.contactPenetration * 1.35 + player.contactImpulse * 0.03, 0, 1.05);
  const blockPulse = clamp(player.blockTimer / GAME.blockVisualTime, 0, 1);
  const reactionPulse =
    player.reactionTimer > 0
      ? easeOutQuad(clamp(player.reactionTimer / player.reactionDuration, 0, 1)) * player.reactionStrength
      : 0;
  const landingPulse = clamp(player.landImpact, 0, 1.25);
  const threatened =
    Boolean(opponent.attack) &&
    !player.attack &&
    !player.ko &&
    inAttackRange(opponent, player, opponent.attack);
  const justLanded = grounded && !motion.wasGrounded;
  const justLifted = !grounded && motion.wasGrounded;
  const recoil = player.hurtTimer > 0.01 ? 1 : 0;
  const facingFlip = motion.lastFacing !== player.facing;
  const stepWave = Math.sin(player.stepTime * 1.45 + motion.stepPhase);
  const plantWave = Math.pow(Math.abs(stepWave), 1.45);
  const breathWave = Math.sin(elapsed * 1.18 + motion.stepPhase * 0.63);
  const travelWave = Math.sin(elapsed * 0.74 + motion.stepPhase * 1.4);
  const stridePulse = clamp(moveMagnitude + Math.abs(moveDelta) * 0.5, 0, 1);

  motion.landing = damp(motion.landing, justLanded ? 0.85 + landingPulse * 0.5 : landingPulse * 0.18, 0.24);
  motion.impact = damp(motion.impact, recoil, 0.18);
  motion.plant = damp(motion.plant, grounded ? plantWave * stridePulse : 0, 0.18);
  motion.contact = damp(motion.contact, contactPulse, 0.22);
  motion.block = damp(motion.block, blockPulse, 0.28);
  motion.reaction = damp(motion.reaction, reactionPulse, 0.24);
  motion.breath = damp(
    motion.breath,
    (grounded ? 0.005 : 0.002) * breathWave + moveMagnitude * 0.0015,
    0.08,
  );
  motion.rootJolt = damp(
    motion.rootJolt,
    clamp(
      (facingFlip ? player.facing * 0.03 : 0) +
        (attackType === "punch" ? player.facing * attackStrike * 0.045 : 0) +
        recoil * player.facing * 0.06 -
        player.reactionDirection * motion.reaction * 0.08 +
        (threatened ? player.facing * 0.012 : 0) +
        player.contactDirection * contactPulse * 0.036,
      -0.2,
      0.2,
    ),
    0.09,
  );
  motion.sway = damp(
    motion.sway,
    clamp(
      moveDelta * 0.07 +
        (threatened ? player.facing * 0.025 : 0) +
        (attackType === "punch" ? player.facing * attackStrike * 0.03 : 0) +
        player.reactionDirection * motion.reaction * 0.04 +
        player.contactDirection * contactPulse * 0.036,
      -0.22,
      0.22,
    ),
    0.12,
  );
  motion.leanX = damp(
    motion.leanX,
    clamp(
      (grounded ? -moveMagnitude * 0.052 : -0.1) +
        (attackType === "punch" ? -0.045 * attackStrike + 0.035 * attackLoad : 0) +
        (recoil ? 0.08 : 0) +
        motion.reaction * 0.08 +
        motion.block * 0.04 +
        (justLanded ? 0.035 : 0) +
        contactPulse * 0.024,
      -0.24,
      0.24,
    ),
    0.14,
  );
  motion.leanZ = damp(
    motion.leanZ,
    clamp(
      player.moveInput * -0.095 +
        (threatened ? player.facing * 0.05 : 0) +
        (attackType === "punch" ? player.facing * 0.04 * attackStrike : 0) +
        (recoil ? -player.facing * 0.03 : 0) -
        player.reactionDirection * motion.reaction * 0.07 +
        player.contactDirection * contactPulse * 0.04,
      -0.26,
      0.26,
    ),
    0.14,
  );
  motion.rootBob = damp(
    motion.rootBob,
    grounded
      ? -motion.plant * (0.032 + stridePulse * 0.045) +
          breathWave * 0.004 +
          travelWave * 0.002 * stridePulse -
          motion.block * 0.026 -
          motion.reaction * 0.022
      : -0.07 + attackPulse * 0.008,
    0.12,
  );
  motion.posePitch = damp(
    motion.posePitch,
    clamp(
      (grounded ? -moveMagnitude * 0.028 : -0.06) +
        (attackType === "punch" ? -0.075 * attackStrike + 0.04 * attackLoad : 0) +
        (recoil ? 0.06 : 0) +
        motion.block * 0.055 +
        motion.reaction * 0.045 +
        (justLanded ? 0.03 : 0),
      -0.24,
      0.24,
    ),
    0.1,
  );
  motion.poseRoll = damp(
    motion.poseRoll,
    clamp(
      motion.sway * 0.55 +
        (threatened ? player.facing * 0.035 : 0) +
        (recoil ? -player.facing * 0.02 : 0) -
        player.reactionDirection * motion.reaction * 0.06 +
        player.contactDirection * contactPulse * 0.032,
      -0.18,
      0.18,
    ),
    0.12,
  );
  motion.poseYaw = damp(
    motion.poseYaw,
    clamp(
      moveDelta * 0.025 +
        (facingFlip ? player.facing * 0.04 : 0) +
        attackStrike * player.facing * 0.024 -
        player.reactionDirection * motion.reaction * 0.05,
      -0.14,
      0.14,
    ),
    0.1,
  );
  motion.shieldLag = damp(
    motion.shieldLag,
    clamp(
      (threatened ? 0.1 : 0) +
        motion.block * 0.24 +
        (moveMagnitude * 0.03) -
        recoil * 0.02,
      -0.06,
      0.32,
    ),
    0.12,
  );
  motion.swordLag = damp(
    motion.swordLag,
    clamp(
      (attackType === "punch" ? 0.2 * attackStrike - 0.08 * attackLoad : 0) +
        stridePulse * 0.02 -
        moveMagnitude * 0.01,
      -0.1,
      0.24,
    ),
    0.12,
  );
  motion.followThrough = damp(
    motion.followThrough,
    player.attack ? Math.max(attackStrike, attackRecover * 0.5) : 0,
    0.18,
  );

  motionRoot.position.x = player.x + motion.rootJolt + motion.sway * 0.04 - player.reactionDirection * motion.reaction * 0.035;
  const desiredRootY =
    GAME.groundY +
    player.y +
    motion.rootBob -
    motion.landing * 0.075 -
    landingPulse * 0.025 -
    motion.impact * 0.035 -
    motion.contact * 0.018;
  motionRoot.position.y = Math.max(GAME.groundY + player.y, desiredRootY);
  motionRoot.position.z =
    player.z +
    motion.breath * 0.5 +
    motion.followThrough * 0.01 -
    motion.block * 0.02;
  motionRoot.rotation.x = motion.leanX + (justLifted ? -0.03 : 0) + (justLanded ? 0.02 : 0);
  motionRoot.rotation.z =
    motion.leanZ +
    motion.sway * 0.35 +
    player.contactDirection * motion.contact * 0.052 -
    player.reactionDirection * motion.reaction * 0.06;

  if (poseRoot !== motionRoot) {
    poseRoot.rotation.x = motion.posePitch;
    poseRoot.rotation.y = motion.poseYaw;
    poseRoot.rotation.z = motion.poseRoll;
    poseRoot.position.x = motion.sway * 0.02 - player.reactionDirection * motion.reaction * 0.025;
    poseRoot.position.y = Math.max(GAME.footClearanceY, motion.breath - motion.landing * 0.025 - motion.contact * 0.015);
    poseRoot.position.z = motion.followThrough * 0.012;
  }

  if (fighter.weaponTrail) {
    fighter.weaponTrail.position.y = -0.95 - (attackType === "punch" ? attackStrike * 0.18 : 0) - motion.swordLag * 0.1;
    fighter.weaponTrail.rotation.z = Math.PI / 2 + motion.followThrough * 0.14;
  }

  if (fighter.usingClips) {
    // Limb overlays act in clip space, where +x always faces the duel axis
    // (the second fighter's rig is mirrored), so no facing flip is needed.
    const attackDrive = attackType === "punch" ? attackStrike : 0;
    const guardDrive = Math.max(threatened ? 0.5 : 0, motion.block * 0.85, player.hurtTimer > 0 ? 0.25 : 0);

    fighter.swordArm.rotation.z += attackDrive * 0.28 - attackLoad * 0.08;
    fighter.swordArm.rotation.x += -attackDrive * 0.1;
    if (fighter.swordElbow) {
      fighter.swordElbow.rotation.z += -attackDrive * 0.22 + attackLoad * 0.16;
    }
    if (fighter.spineRig) {
      fighter.spineRig.rotation.y += -attackDrive * 0.2 + attackLoad * 0.12 + player.contactDirection * contactPulse * 0.05;
      fighter.spineRig.rotation.z += -attackDrive * 0.05 + motion.reaction * 0.05;
    }

    fighter.shieldArm.rotation.y += guardDrive * 0.28;
    fighter.shieldArm.rotation.z += guardDrive * 0.32;
    fighter.shieldArm.rotation.x += motion.block * 0.1;
    if (fighter.shieldElbow) {
      fighter.shieldElbow.rotation.x += -guardDrive * 0.12;
    }
    clampShieldGuardPose(fighter);

    // Eyes stay locked on the opponent: tighten the gaze when they close in,
    // glance down when they fall, track them into the air.
    if (fighter.neckRig) {
      const duelGap = Math.abs(opponent.x - player.x);
      motion.headYaw = damp(
        motion.headYaw,
        clamp((3.6 - duelGap) * 0.05, -0.1, 0.16) + attackDrive * 0.06 - motion.reaction * 0.08,
        0.1,
      );
      motion.headPitch = damp(
        motion.headPitch,
        (opponent.ko ? 0.32 : 0) + motion.block * 0.08 - (opponent.y > 0.4 ? 0.14 : 0),
        0.12,
      );
      fighter.neckRig.rotation.y += motion.headYaw;
      fighter.neckRig.rotation.x += motion.headPitch;
    }

    const stanceBend = motion.block * 0.12 + motion.reaction * 0.05 + motion.plant * 0.05;
    if (fighter.leftKnee) {
      fighter.leftKnee.rotation.x += stanceBend;
    }
    if (fighter.rightKnee) {
      fighter.rightKnee.rotation.x += stanceBend * 0.72 + attackDrive * 0.04;
    }
    // Foot leveling: the staggered guard stance leaves the rear (left) foot
    // persistently pitched toe-down (measured heel->toe world.y ~ -0.41, never
    // flatter than -0.18), reading as a hoof/tip-toe. A negative rotation.x
    // raises the toe, so bias each foot back toward flat here. This is the same
    // node channel the clips/overlays use, so it mirrors correctly for p2. Kept
    // gentle so an actual walk step's heel-toe roll still reads.
    if (fighter.leftFoot) {
      fighter.leftFoot.rotation.x += -motion.plant * 0.055 - 0.26;
    }
    if (fighter.rightFoot) {
      fighter.rightFoot.rotation.x += -motion.plant * 0.05 + motion.block * 0.035 - 0.08;
    }

    // Idle life: subtle breathing + weight-shift layered on the settled clip
    // pose. Applied here, post-capture, identically to the guard/attack drives
    // above, so restoreFighterClipPose zeroes it out next frame and nothing
    // compounds through a frozen action (no kneeling regression). idleLife damps
    // to 0 the instant the fighter acts, so it never fights an action animation.
    const idleActive =
      grounded &&
      !player.attack &&
      player.hurtTimer <= 0.01 &&
      player.blockTimer <= 0.02 &&
      !player.ko &&
      !threatened &&
      moveMagnitude < 0.08;
    fighter.idleLife = damp(fighter.idleLife ?? 0, idleActive ? 1 : 0, 0.08);
    const idleLife = fighter.idleLife;
    if (idleLife > 0.001) {
      const idleBreath = Math.sin(elapsed * 1.5 + motion.stepPhase) * idleLife;
      const idleShift = Math.sin(elapsed * 0.62 + motion.stepPhase * 1.3) * idleLife;
      if (fighter.spineRig) {
        fighter.spineRig.rotation.x += idleBreath * 0.015;
        fighter.spineRig.rotation.z += idleShift * 0.01;
      }
      if (fighter.neckRig) {
        fighter.neckRig.rotation.x += idleBreath * 0.01;
      }
      fighter.shieldArm.rotation.x += idleBreath * 0.018;
      fighter.shieldArm.rotation.z += idleShift * 0.014;
      clampShieldGuardPose(fighter);
      fighter.swordArm.rotation.x += -idleBreath * 0.012;
      if (fighter.leftKnee) {
        fighter.leftKnee.rotation.x += idleShift * 0.02;
      }
      if (fighter.rightKnee) {
        fighter.rightKnee.rotation.x += -idleShift * 0.02;
      }
      if (fighter.leftFoot) {
        fighter.leftFoot.rotation.x += idleShift * 0.012;
      }
      if (fighter.rightFoot) {
        fighter.rightFoot.rotation.x += -idleShift * 0.012;
      }
    }
    clampLimbRotation(fighter.leftLeg, -0.75, 0.7, 0.2, 0.5);
    clampLimbRotation(fighter.rightLeg, -0.75, 0.7, 0.2, 0.5);
    clampLimbRotation(fighter.leftKnee, 0.0, 1.5, 0.06, 0.06);
    clampLimbRotation(fighter.rightKnee, 0.0, 1.5, 0.06, 0.06);
    clampLimbRotation(fighter.leftFoot, -0.85, 0.65, 0.1, 0.1);
    clampLimbRotation(fighter.rightFoot, -0.85, 0.65, 0.1, 0.1);
    clampShieldGuardPose(fighter);
  }

  if (fighter.accentLight) {
    fighter.accentLight.position.y = 2.75 + motion.breath * 1.4 + motion.followThrough * 0.12;
    fighter.accentLight.position.x = player.facing * motion.sway * 0.9;
    fighter.accentLight.position.z = 0.7 + motion.rootBob * 0.8;
    fighter.accentLight.intensity = clamp(
      0.34 +
        motion.breath * 2.5 +
        motion.followThrough * 0.14 +
        motion.impact * 0.2 +
        motion.block * 0.08 +
        motion.reaction * 0.1 +
        (threatened ? 0.05 : 0) +
        attackStrike * 0.1,
      0.22,
      0.72,
    );
  }

  applyHurtFlash(fighter, player);

  motion.wasGrounded = grounded;
  motion.lastMoveInput = player.moveInput;
  motion.lastAttackType = attackType;
  motion.lastFacing = player.facing;
}

const lighting = buildSky();
const sunShadowDirection = new THREE.Vector3(
  -lighting.sunLight.position.x,
  0,
  -lighting.sunLight.position.z,
).normalize();
const sunShadowAngle = Math.atan2(sunShadowDirection.z, sunShadowDirection.x);
const sunShadowStretch = clamp(
  Math.hypot(lighting.sunLight.position.x, lighting.sunLight.position.z) / Math.max(lighting.sunLight.position.y, 1),
  1.7,
  2.8,
);
const terrain = buildTerrain();
const footShadows = terrain.footShadows;
const arenaShell = buildArenaShell();

if (IS_CONSTRAINED_DEVICE) {
  // Paint the lit arena shell immediately. The remaining decorative layers
  // can populate after the first frame without keeping a phone behind a
  // full-screen loading card.
  if (mobileFirstPaintGroup) {
    scene.remove(mobileFirstPaintGroup);
    disposeObjectTree(mobileFirstPaintGroup);
    mobileFirstPaintGroup = null;
  }
  renderer.render(scene, camera);
  await new Promise((resolve) => requestAnimationFrame(resolve));
}

buildArchRow({ count: 56, radiusX: 31.6, radiusZ: 23.7, y: 3.05, postHeight: 4.4, archWidth: 2.05, depth: 1.1 });
buildArchRow({ count: 64, radiusX: 29.7, radiusZ: 21.9, y: 8.2, postHeight: 3.2, archWidth: 1.7, depth: 0.92 });
buildArchRow({ count: 68, radiusX: 31.2, radiusZ: 23.2, y: 13.1, postHeight: 3.3, archWidth: 1.72, depth: 0.92 });
let imperialBox = buildImperialBox();
const sails = buildVelarium();
const banners = buildBanners();
const pennants = buildPennants();
const crowdPack = buildCrowd();
buildDiscardedProps();
const gateDepthDressings = buildGateDepthDressings();
let guards = buildGuards();
const dustPack = buildDust();
const effects = buildImpactEffects();
const sunBeams = buildSunBeams();
const canopyShadows = buildCanopyShadows();
const braziers = buildBraziers();
const birds = buildBirds();
const groundPuffs = buildGroundPuffs();
const sandMarks = buildSandMarks();
const koBloodPool = buildKoBloodPool();
const thrownPetals = buildThrownPetals();
const damagePopups = buildDamagePopups();
const arenaAudio = createArenaAudio(appConfig.audioClips);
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
    return window.localStorage?.getItem(SOUND_MUTED_KEY) === "true";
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
    const icon = soundToggleEl.querySelector(".sound-toggle-icon");
    if (icon) {
      icon.textContent = mutedState ? "🔇" : "🔊";
    }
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
const sceneObjects = {
  terrain,
  arenaShell,
  imperialBox,
  crowdPack,
  guards,
  heroGates: [],
  arenaFloor: arenaShell.arenaFloor,
  retainingWall: arenaShell.retainingWall,
};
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
      armorColor: 0xd8d1bf,
      side: 1,
      shieldType: "round",
    }),
    x: -1.85,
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
      armorColor: 0xc4d5e4,
      side: -1,
      shieldType: "rect",
    }),
    x: 1.85,
    z: -0.8,
    controller: claudeController,
    facing: -1,
    accentColor: 0x3e6a9e,
  }),
];

window.MAXIMUS_DEBUG = { players, matchState, GAME, ATTACKS };

const updateImpactEffects = buildImpactEffectsUpdater(effects);

function hudModelName(controller) {
  return controller?.model || controller?.label || "Model";
}

function syncControllerLabels() {
  p1AgentNameEl.textContent = compactHudModelLabel(players[0]);
  p2AgentNameEl.textContent = compactHudModelLabel(players[1]);

  syncModelLine(players[0], p1ModelTextEl, p1PanelEl);
  syncModelLine(players[1], p2ModelTextEl, p2PanelEl);
  syncPlanReadout(players[0], p1PlanTextEl, p1ReadTextEl);
  syncPlanReadout(players[1], p2PlanTextEl, p2ReadTextEl);
}

function resetMatch({ startFight = matchState.assetsReady } = {}) {
  matchState.isOver = false;
  matchState.winner = null;
  matchState.winnerId = null;
  matchState.combo.owner = null;
  matchState.combo.count = 0;
  matchState.combo.expiresAt = 0;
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
  matchState.lastExchangeAt = performance.now() - (matchState.fightStarted ? 1800 : 0);
  matchState.historySaved = false;
  matchState.historySaveState = HISTORY_ENABLED ? "armed" : "disabled";
  matchState.autoRestartAt = 0;
  matchState.decisionFeed = [];
  matchState.windProfile = createMatchWindProfile();
  decisionFeedListEl?.replaceChildren();
  roundBannerEl.textContent = matchState.fightStarted ? (TEST_MODE ? "Opening Book" : "Fight") : "Loading Arena";
  roundSubtextEl.textContent = !matchState.fightStarted
    ? "Preparing the full visual arena before the opening clash."
    : TEST_MODE
    ? LIVE_MODE_READY
      ? "The first 10 moves for each gladiator are emulated locally, then live model-vs-model play resumes."
      : "The first 10 moves for each gladiator are emulated locally, then local fallback decisions continue the duel."
    : LIVE_MODE_READY
      ? "First gladiator to empty the opponent health wins. Server-side models decide the moves."
      : "No API keys detected. Local fallback is driving a full-speed recordable duel.";
  duelStateEl.textContent = matchState.fightStarted ? "Opening clash" : "Preparing arena";
  clearSandMarks(sandMarks);
  clearBloodFloorMarks(effects?.bloodFloorMarks);
  clearKoBloodPool(koBloodPool);
  clearThrownPetals(thrownPetals);
  matchState.crowdKoSurge = 0;
  resetPlayerState(players[0], -1.85, 1);
  resetPlayerState(players[1], 1.85, -1);
  if (!matchState.fightStarted) {
    for (const player of players) {
      player.ai.nextDecisionAt = Number.POSITIVE_INFINITY;
      player.ai.lastAction = "idle";
      player.ai.lastNote = "Preparing arena visuals";
    }
  }
  applyHealthUI(players[0], p1HealthBar, p1HealthText, p1HealthGhostEl);
  applyHealthUI(players[1], p2HealthBar, p2HealthText, p2HealthGhostEl);
  hideWinnerOverlay();
  if (matchState.fightStarted) {
    flashFightBanner("FIGHT");
  }
  syncControllerLabels();
  updateOpeningBoard();
  updateRoundNarrative();
}

function updateEmperorVerdict(dt, elapsed) {
  const verdict = imperialBox?.verdict;
  if (!verdict) {
    return;
  }
  const koActive = matchState.isOver && matchState.director.koTime > 0;
  const idleActive = matchState.fightStarted && !matchState.isOver;

  // A slow, deterministic performance keeps the emperor alive without making
  // him compete with the duel: he scans the arena, shifts in the throne,
  // gestures, and rises briefly every few cycles.
  const standCycle = (elapsed + verdict.idlePhase) % 22;
  const standTarget = idleActive
    ? smoothstep(7.2, 8.8, standCycle) * (1 - smoothstep(12.1, 13.6, standCycle))
    : 0;
  verdict.standT = mix(verdict.standT, standTarget, 1 - Math.pow(0.045, dt));
  const stand = verdict.standT;
  const gestureCycle = (elapsed + verdict.idlePhase * 1.7) % 9.5;
  const gesture = idleActive ? phasePulse(gestureCycle, 1.9, 3.05, 5.0) : 0;
  const breath = Math.sin(elapsed * 1.35 + verdict.idlePhase);
  const glance = Math.sin(elapsed * 0.31 + verdict.idlePhase) * 0.78
    + Math.sin(elapsed * 0.73) * 0.22;

  if (verdict.body) {
    verdict.body.position.copy(verdict.bodyRestPosition);
    verdict.body.position.x += Math.sin(elapsed * 0.22 + verdict.idlePhase) * 0.035;
    verdict.body.position.y += stand * 0.48 + breath * 0.008;
    verdict.body.rotation.set(
      verdict.bodyRestRotation.x - stand * 0.035 + breath * 0.012,
      verdict.bodyRestRotation.y + glance * 0.055,
      verdict.bodyRestRotation.z + Math.sin(elapsed * 0.27) * 0.018,
    );
  }
  if (verdict.head) {
    verdict.head.rotation.set(
      verdict.headRestRotation.x + Math.sin(elapsed * 0.47) * 0.045 - stand * 0.035,
      verdict.headRestRotation.y + glance * 0.24,
      verdict.headRestRotation.z + Math.sin(elapsed * 0.36 + 0.8) * 0.035,
    );
  }
  if (verdict.leftArm) {
    verdict.leftArm.rotation.set(
      verdict.leftArmRestRotation.x - gesture * 0.52 + breath * 0.025,
      verdict.leftArmRestRotation.y + gesture * 0.18,
      verdict.leftArmRestRotation.z - gesture * 0.42,
    );
  }
  if (verdict.restArm) {
    verdict.restArm.rotation.set(
      verdict.restArmRestRotation.x - gesture * 0.18 - breath * 0.02,
      verdict.restArmRestRotation.y - gesture * 0.12,
      verdict.restArmRestRotation.z + gesture * 0.22,
    );
  }
  if (verdict.lap) {
    verdict.lap.rotation.copy(verdict.lapRestRotation);
    verdict.lap.rotation.x -= stand * 0.14;
  }
  for (const [index, leg] of (verdict.legs ?? []).entries()) {
    leg.visible = stand > 0.015;
    leg.scale.y = 0.08 + stand * 0.92;
    leg.rotation.z = (index === 0 ? -1 : 1) * stand * 0.08;
  }

  // Ease in over the first ~0.5s of the knockout beat, then hold the pose.
  const target = koActive ? clamp((1.9 - matchState.director.koTime) / 0.5, 0, 1) : 0;
  verdict.t = mix(verdict.t, target, 1 - Math.pow(0.0004, dt));
  const t = verdict.t;
  const showing = t > 0.01;
  verdict.arm.visible = showing;
  if (verdict.restArm) {
    verdict.restArm.visible = !showing;
  }
  const raise = t * t * (3 - 2 * t);
  // +x tilts the reach down (arm at rest on the lap); ease up to horizontal.
  verdict.arm.rotation.x = mix(0.62, -0.05, raise);
  // Yaw the reach toward the arena's near corner so the arm is seen more in
  // profile than as a foreshortened stub pointing at the camera.
  verdict.arm.rotation.y = mix(0.0, -0.34, raise);
  // The emperor leans forward to deliver judgment from whichever subtle idle
  // posture he occupied when the knockout happened.
  verdict.focus.rotation.x -= raise * 0.1;
  // Turn the thumb from a sideways "deliberating" angle to the final verdict.
  const down = matchState.verdictThumb < 0;
  verdict.thumbPivot.rotation.z = mix(Math.PI / 2, down ? Math.PI : 0, raise);
}

function updateAmbient(dt, elapsed) {
  const wind = sampleWind(elapsed);
  updateEmperorVerdict(dt, elapsed);

  for (const sail of sails) {
    applyClothWind(sail, elapsed, wind.gust, {
      speed: sail.userData.speed * 1.5,
      amplitude: sail.userData.amplitude,
      waveLength: 2.6,
      billow: 0.3,
      phase: sail.userData.phase,
    });
  }

  imperialBox.group.traverse((child) => {
    if (!child.geometry?.attributes?.position || !child.userData.base) {
      return;
    }
    applyClothWind(child, elapsed, wind.gust, {
      speed: 1.7,
      amplitude: child.userData.amplitude ?? 0.08,
      waveLength: 2.9,
      billow: 0.16,
      phase: child.userData.phase ?? 0,
    });
  });

  for (const gate of sceneObjects.heroGates) {
    gate.traverse((child) => {
      if (!child.geometry?.attributes?.position || !child.userData.base) {
        return;
      }
      applyClothWind(child, elapsed, wind.gust, {
        speed: 2.1,
        amplitude: child.userData.amplitude ?? 0.06,
        waveLength: 2.4,
        billow: 0.12,
        phase: child.userData.phase ?? 0,
      });
    });
  }

  const bannerGust = wind.gust * (0.7 + matchState.spectacleLevel * 0.3);
  for (const banner of banners) {
    applyClothWind(banner, elapsed, bannerGust, {
      speed: 2.0,
      amplitude: banner.userData.amplitude + banner.userData.twist * 0.5,
      waveLength: 3.4,
      billow: 0.34,
      phase: banner.userData.phase,
    });
  }

  const crowdReaction = matchState.crowdReaction;
  const crowdReactionAge = crowdReaction.duration - crowdReaction.timeLeft;
  // Whole-arena stand-up on a knockout: a sustained rise plus a synchronized
  // jump, on top of the existing localized reaction wave.
  const koSurge = matchState.crowdKoSurge ?? 0;
  const koStand = koSurge * koSurge; // ease-in so it snaps up then relaxes
  for (const layer of [
    { mesh: crowdPack.nearCrowd, data: crowdPack.nearData },
    { mesh: crowdPack.farCrowd, data: crowdPack.farData },
  ]) {
    const hasNearDetails = layer.mesh === crowdPack.nearCrowd && crowdPack.nearHeads && crowdPack.nearArms;
    for (let index = 0; index < layer.data.length; index += 1) {
      const person = layer.data[index];
      if (person.hidden) {
        continue;
      }
      const sectionPhase = person.section * 0.9 + (person.responseGroup ?? 0) * 0.73;
      const sectionPulse = Math.max(0, Math.sin(elapsed * 0.86 + sectionPhase));
      const sectionWave = sectionPulse * 0.052 * (person.responseChance ?? 0.45);
      const cheer =
        Math.max(0, Math.sin(elapsed * (0.72 + person.intensity * 0.34) + person.phase + (person.cheerOffset ?? 0))) *
        0.085 *
        (person.responseChance ?? 0.45) *
        (0.7 + matchState.spectacleLevel * 0.3 + (matchState.crowdSurge ?? 0) * 0.5);

      const angleDelta = Math.abs(Math.atan2(Math.sin(person.angle - crowdReaction.angle), Math.cos(person.angle - crowdReaction.angle)));
      const groupDelay = ((person.responseGroup ?? 0) % 7) * 0.045;
      const waveDelay = (person.row ?? 0) * 0.085 + angleDelta * 0.12 + (person.responseDelay ?? 0) + groupDelay;
      const responseGate = (person.responseChance ?? 0.45) > 0.32 ? 1 : 0;
      const reactionWave =
        crowdReaction.timeLeft > 0
          ? phasePulse(crowdReactionAge, waveDelay, waveDelay + 0.16, waveDelay + 0.72) *
            crowdReaction.strength *
            (person.waveBias ?? 1) *
            (person.responseChance ?? 0.45) *
            responseGate
          : 0;

      // Knockout jump: a bouncing rise everyone joins, phase-staggered so it
      // reads as a roaring crowd rather than a single rigid motion.
      const koBounce = koStand > 0
        ? koStand * (0.62 + 0.38 * Math.max(0, Math.sin(elapsed * 6.5 + person.phase * 1.3)))
        : 0;
      // Seated spectators lurch to their feet, rise off the bench and stretch
      // toward standing height for the duration of the surge.
      const koStandUp = person.seated ? koStand : 0;

      const localMotion = cheer + sectionWave + reactionWave;
      const motionLift =
        Math.abs(localMotion) * (person.billboard ? 0.15 : person.seated ? 0.12 : 0.3) +
        koBounce * (person.billboard ? 0.3 : 0.42) +
        koStandUp * 0.18;
      const position = ellipsePoint(person.radiusX, person.radiusZ, person.angle, person.baseY + motionLift);
      const yaw = person.yaw + cheer * 0.14 + sectionWave * 0.1 + reactionWave * 0.08;
      tempQuaternion.setFromEuler(new THREE.Euler(0, yaw, person.lean ?? 0));
      tempScale.copy(person.scale);
      tempScale.y +=
        Math.abs(localMotion) * (person.billboard ? 0.12 : person.seated ? 0.08 : 0.24) +
        koStandUp * 0.46 +
        koBounce * 0.12;
      tempMatrix.compose(position, tempQuaternion, tempScale);
      layer.mesh.setMatrixAt(index, tempMatrix);
      if (hasNearDetails) {
        const lift = localMotion + koBounce * 0.6;
        setCrowdDetailInstance(crowdPack.nearHeads, index, person, position, yaw, lift, 0);
        setCrowdDetailInstance(crowdPack.nearHair, index, person, position, yaw, lift, 2);
        // Both arms thrust up together during the knockout roar.
        setCrowdDetailInstance(crowdPack.nearArms, index * 2, person, position, yaw, localMotion + koBounce * 0.7, -1);
        setCrowdDetailInstance(crowdPack.nearArms, index * 2 + 1, person, position, yaw, -localMotion + koBounce * 0.7, 1);
        if (person.hasHat) {
          setCrowdDetailInstance(crowdPack.nearHats, index, person, position, yaw, lift, 4);
        }
        if (person.seated && crowdPack.nearLaps) {
          setCrowdDetailInstance(crowdPack.nearLaps, index, person, position, yaw, lift, 5);
        } else if (crowdPack.nearRobes) {
          setCrowdDetailInstance(crowdPack.nearRobes, index, person, position, yaw, lift, 6);
        }
      }
    }
    layer.mesh.instanceMatrix.needsUpdate = true;
    if (hasNearDetails) {
      crowdPack.nearHeads.instanceMatrix.needsUpdate = true;
      crowdPack.nearHair.instanceMatrix.needsUpdate = true;
      crowdPack.nearHats.instanceMatrix.needsUpdate = true;
      crowdPack.nearArms.instanceMatrix.needsUpdate = true;
      crowdPack.nearRobes.instanceMatrix.needsUpdate = true;
      crowdPack.nearLaps.instanceMatrix.needsUpdate = true;
    }
  }

  const dustPositions = dustPack.dust.geometry.attributes.position;
  for (let index = 0; index < dustPack.dustData.length; index += 1) {
    const mote = dustPack.dustData[index];
    const swirl = elapsed * mote.speed + mote.wobble;
    dustPositions.setXYZ(
      index,
      Math.cos(mote.angle + swirl * 0.32) * mote.radius + Math.sin(swirl * 0.53 + mote.wobble) * wind.gust * 0.9,
      mote.baseY + Math.sin(swirl) * 0.18 + Math.sin(swirl * 2.7 + mote.wobble * 1.4) * 0.07 + wind.gust * 0.14,
      Math.sin(mote.angle + swirl * 0.28) * mote.radius * 0.66 + Math.cos(swirl * 0.41 + mote.wobble) * wind.gust * 0.5,
    );
  }
  dustPositions.needsUpdate = true;

  for (const beam of sunBeams) {
    beam.material.opacity =
      beam.userData.baseOpacity +
      Math.sin(elapsed * 0.72 + beam.userData.phase) * 0.05 * matchState.spectacleLevel +
      (wind.gust - 0.6) * 0.012;
    beam.position.x = beam.userData.offsetX + Math.sin(elapsed * 0.34 + beam.userData.phase) * 0.6;
    beam.position.y = beam.userData.offsetY + Math.cos(elapsed * 0.26 + beam.userData.phase) * 0.4;
  }

  for (const patch of canopyShadows) {
    const drift = patch.userData;
    patch.position.x = drift.x + Math.sin(elapsed * 0.05 + drift.phase) * 1.7;
    patch.position.z = drift.z + Math.cos(elapsed * 0.04 + drift.phase * 1.3) * 1.2;
    patch.material.opacity = 0.13 + wind.gust * 0.03 + Math.sin(elapsed * 0.4 + drift.phase) * 0.02;
  }

  for (const flame of braziers.flames) {
    const flick =
      Math.sin(elapsed * 12.7 + flame.userData.phase * 3.1) * 0.5 +
      Math.sin(elapsed * 23.3 + flame.userData.phase) * 0.5;
    // Uniform scale pulse (0.07–0.16 range) compensates for removed PointLight warmth.
    const pulse = 1 + flick * 0.115;
    flame.scale.set(pulse * (1 + flick * 0.07), pulse * (1 + flick * 0.16 + wind.gust * 0.08), pulse);
    flame.material.opacity = 0.66 + flick * 0.14;
  }

  for (const bird of birds) {
    const flight = bird.userData;
    const angle = elapsed * flight.speed + flight.phase;
    bird.position.set(
      Math.cos(angle) * flight.radius,
      flight.height + Math.sin(elapsed * 0.5 + flight.phase) * 1.4,
      Math.sin(angle) * flight.radius * 0.7 - 4,
    );
    bird.rotation.y = -angle + (flight.speed > 0 ? 0 : Math.PI);
    const flap = Math.sin(elapsed * flight.flap + flight.phase) * 0.5;
    for (const wing of flight.wings) {
      wing.rotation.y = wing.userData.side * flap;
    }
  }

  matchState.crowdSurge = Math.max(0, (matchState.crowdSurge ?? 0) - dt * 0.9);
  matchState.crowdKoSurge = Math.max(0, (matchState.crowdKoSurge ?? 0) - dt * 0.3);
  matchState.crowdReaction.timeLeft = Math.max(0, matchState.crowdReaction.timeLeft - dt);
  // Feed the ambient crowd bed: louder with the hype level, hit spikes, and a
  // big swell on a knockout.
  arenaAudio.setCrowdLevel(
    (matchState.spectacleLevel - 1) * 0.5 +
      (matchState.crowdSurge ?? 0) * 0.4 +
      (matchState.crowdKoSurge ?? 0) * 1.0,
  );

  if (lighting.skyDome) {
    lighting.skyDome.material.uniforms.time.value = elapsed;
  }
  lighting.sunLight.intensity = 3.1 + matchState.spectacleLevel * 0.14;
  lighting.fill.intensity = 1.7 + matchState.spectacleLevel * 0.28;
  lighting.rimLight.intensity = 1.3 + matchState.spectacleLevel * 0.08;
}

function updateAiController(player, opponent, elapsed, nowMs) {
  if (!matchState.fightStarted) {
    player.moveInput = 0;
    return;
  }
  if (matchState.isOver || player.ko) {
    player.moveInput = 0;
    return;
  }

  if (!player.ai.pending && nowMs >= player.ai.nextDecisionAt) {
    if (!consumeOpeningAction(player, nowMs)) {
      void requestAiDecision(player, opponent, elapsed, nowMs);
    }
  }

  const hasMoveAction = player.ai.moveAction === "right" || player.ai.moveAction === "left";
  const pendingMoveGrace =
    player.ai.pending && hasMoveAction && nowMs <= player.ai.moveUntil + AI_PENDING_MOVE_GRACE_MS;

  if (player.ai.moveUntil > nowMs || pendingMoveGrace) {
    player.moveInput = player.ai.moveAction === "right" ? 1 : player.ai.moveAction === "left" ? -1 : 0;
  } else {
    player.moveInput = 0;
  }

  applyDuelAwareness(player, opponent, nowMs);
}

function updateAiControllers(elapsed, nowMs) {
  // Launch both model requests in the same frame; each resolves independently.
  updateAiController(players[0], players[1], elapsed, nowMs);
  updateAiController(players[1], players[0], elapsed, nowMs);
}

function forceCloseRangeExchange(nowMs) {
  if (!matchState.fightStarted) {
    return;
  }
  if (matchState.isOver || nowMs - matchState.lastExchangeAt < 1450) {
    return;
  }

  const [left, right] = players;
  if (left.ko || right.ko || left.attack || right.attack || left.hurtTimer > 0 || right.hurtTimer > 0) {
    return;
  }

  const distance = Math.abs(right.x - left.x);
  if (distance > ATTACKS.punch.range + 0.08) {
    for (const [player, opponent] of [
      [left, right],
      [right, left],
    ]) {
      if (player.attackCooldown > 0 || player.blockTimer > 0) {
        continue;
      }
      const toward = directionTowardOpponent(player, opponent);
      player.ai.moveAction = toward;
      player.ai.moveUntil = nowMs + 520;
      player.moveInput = toward === "right" ? 1 : -1;
      player.ai.lastNote = "Referee: close distance";
    }
    return;
  }

  const attacker = hasDuelInitiative(left, nowMs) ? left : right;
  const defender = attacker === left ? right : left;
  if (canAttackNow(attacker)) {
    startAttack(attacker, chooseRangeAttack(attacker, distance, nowMs), nowMs);
    attacker.ai.lastNote = "Referee: forced close exchange";
  } else if (!defender.attack && defender.hurtTimer <= 0) {
    startBlock(defender, attacker.facing, nowMs, "Referee: shield guard", false);
  }
}

function updatePlayerPhysics(player, opponent, dt) {
  player.facing = facingFor(player, opponent);
  player.attackCooldown = Math.max(0, player.attackCooldown - dt);
  player.recoverTimer = Math.max(0, player.recoverTimer - dt);
  player.hurtTimer = Math.max(0, player.hurtTimer - dt);
  player.invuln = Math.max(0, player.invuln - dt);
  player.landImpact = Math.max(0, player.landImpact - dt * 4.4);
  player.contactTimer = Math.max(0, player.contactTimer - dt);
  player.contactPuffCooldown = Math.max(0, player.contactPuffCooldown - dt);
  player.blockTimer = Math.max(0, player.blockTimer - dt);
  player.reactionTimer = Math.max(0, player.reactionTimer - dt);
  if (player.reactionTimer <= 0) {
    player.reactionType = "none";
  }
  player.contactPenetration = damp(player.contactPenetration, 0, 0.18);
  player.contactImpulse = damp(player.contactImpulse, 0, 0.16);

  const grounded = player.y <= 0.001;
  player.velocityY = Math.max(player.velocityY - GAME.gravity * dt, -GAME.maxFallSpeed);
  player.y += player.velocityY * dt;
  if (player.y <= 0) {
    const landingSpeed = Math.abs(Math.min(player.velocityY, 0));
    player.y = 0;
    if (landingSpeed > 2.2) {
      player.landImpact = Math.max(player.landImpact, clamp((landingSpeed - 2.2) / 9.5, 0, 1.25));
    }
    player.velocityY = 0;
  }
  const isGrounded = player.y <= 0.001;

  const gap = opponent.x - player.x;
  const distance = Math.abs(gap);
  const directionToOpponent = gap >= 0 ? 1 : -1;
  const crowding = clamp((GAME.preferredSpacing - distance) / Math.max(GAME.preferredSpacing - GAME.minSpacing, 0.001), 0, 1);
  let effectiveMoveInput = player.moveInput;
  if (!player.attack && Math.sign(effectiveMoveInput || 0) === directionToOpponent && crowding > 0) {
    effectiveMoveInput = mix(effectiveMoveInput, -directionToOpponent * 0.35, crowding);
  }
  const controlScalar = player.attack ? 0.16 : player.blockTimer > 0 ? 0.36 : player.recoverTimer > 0 ? 0.56 : 1;
  const hurtScalar = player.hurtTimer > 0 ? 0.28 : 1;
  const targetVelocityX = effectiveMoveInput * GAME.moveSpeed * controlScalar * hurtScalar;
  const acceleration = isGrounded ? GAME.moveAcceleration : GAME.airAcceleration;
  player.velocityX = approach(player.velocityX, targetVelocityX, acceleration * dt);
  if (isGrounded) {
    const frictionScale = Math.abs(player.moveInput) > 0.02 ? 0.18 : 1;
    player.velocityX *= Math.exp(-GAME.stopFriction * frictionScale * dt);
  } else {
    player.velocityX *= Math.exp(-GAME.airFriction * dt);
  }
  player.x += (player.velocityX + player.impulseX) * dt;
  player.impulseX *= Math.exp(-GAME.impulseFriction * dt);
  const clampedX = clamp(player.x, GAME.minX, GAME.maxX);
  if (clampedX !== player.x) {
    player.velocityX = 0;
    player.impulseX = 0;
    player.x = clampedX;
  }

  const stepSpeed = clamp(Math.abs(player.velocityX) / GAME.moveSpeed, 0, 1.25);
  if (stepSpeed > 0.04 && isGrounded) {
    player.stepTime += dt * (5.8 + stepSpeed * 6.2);
  } else {
    player.stepTime += dt * 1.45;
  }

  if (!player.wasGrounded && isGrounded) {
    spawnGroundPuff(groundPuffs, player.x, player.z - 0.12, 1);
    spawnSandMark(sandMarks, player.x - player.facing * 0.04, player.z - 0.12, player.facing, "landing", 1.08);
    spawnSandMark(sandMarks, player.x - player.facing * 0.2, player.z - 0.28, player.facing, "scuff", 0.75);
  }

  if (stepSpeed > 0.12 && isGrounded) {
    player.footDustTimer -= dt;
    player.footprintTimer -= dt;
    if (player.footDustTimer <= 0) {
      spawnGroundPuff(groundPuffs, player.x - player.facing * 0.18, player.z - 0.14, 0.4 + stepSpeed * 0.18);
      player.footDustTimer = 0.1;
    }
    if (player.footprintTimer <= 0) {
      const side = player.footprintSide;
      spawnSandMark(
        sandMarks,
        player.x - player.facing * 0.24,
        player.z - 0.16,
        player.facing,
        "footprint",
        0.82 + stepSpeed * 0.18,
        side * 0.16,
      );
      player.footprintSide *= -1;
      player.footprintTimer = 0.18;
    }
  } else {
    player.footDustTimer = Math.max(0, player.footDustTimer - dt);
    player.footprintTimer = Math.max(0, player.footprintTimer - dt);
  }

  player.wasGrounded = isGrounded;
}

function resolvePlayerSpacing(playerA, playerB, dt) {
  const distance = playerB.x - playerA.x;
  const normal = distance >= 0 ? 1 : -1;
  const leftPlayer = normal >= 0 ? playerA : playerB;
  const rightPlayer = normal >= 0 ? playerB : playerA;
  const separation = Math.max(Math.abs(distance), 0.001);
  const eitherBlocking = playerA.blockTimer > 0 || playerB.blockTimer > 0;
  const eitherRecovering = playerA.recoverTimer > 0 || playerB.recoverTimer > 0 || playerA.hurtTimer > 0 || playerB.hurtTimer > 0;
  const requiredSpacing = eitherBlocking ? GAME.guardSpacing : eitherRecovering ? GAME.minSpacing + 0.18 : GAME.minSpacing;
  const penetration = requiredSpacing - separation;
  if (penetration <= 0) {
    return;
  }

  const center = (leftPlayer.x + rightPlayer.x) * 0.5;
  let targetLeft = center - requiredSpacing * 0.5;
  let targetRight = center + requiredSpacing * 0.5;

  if (targetLeft < GAME.minX) {
    targetRight += GAME.minX - targetLeft;
    targetLeft = GAME.minX;
  }
  if (targetRight > GAME.maxX) {
    targetLeft -= targetRight - GAME.maxX;
    targetRight = GAME.maxX;
  }

  leftPlayer.x = clamp(targetLeft, GAME.minX, GAME.maxX);
  rightPlayer.x = clamp(targetRight, GAME.minX, GAME.maxX);

  const remainingGap = rightPlayer.x - leftPlayer.x;
  if (remainingGap < requiredSpacing - 0.001) {
    const remaining = requiredSpacing - remainingGap;
    const leftRoom = leftPlayer.x - GAME.minX;
    const rightRoom = GAME.maxX - rightPlayer.x;
    const pushLeft = Math.min(leftRoom, remaining * 0.5);
    const pushRight = Math.min(rightRoom, remaining - pushLeft);
    leftPlayer.x -= pushLeft;
    rightPlayer.x += pushRight;
  }

  const relativeVelocity = (playerB.velocityX + playerB.impulseX) - (playerA.velocityX + playerA.impulseX);
  const closingSpeed = Math.max(0, -relativeVelocity * normal);
  const contactImpulse = penetration * GAME.contactStiffness + closingSpeed * GAME.contactDamping;
  const aTryingIntoB = Math.sign(playerA.moveInput || 0) === normal;
  const bTryingIntoA = Math.sign(playerB.moveInput || 0) === -normal;
  if (aTryingIntoB) {
    playerA.velocityX *= 0.18;
    playerA.impulseX *= 0.36;
  } else {
    playerA.velocityX *= 0.55;
    playerA.impulseX *= 0.62;
  }
  if (bTryingIntoA) {
    playerB.velocityX *= 0.18;
    playerB.impulseX *= 0.36;
  } else {
    playerB.velocityX *= 0.55;
    playerB.impulseX *= 0.62;
  }

  for (const [player, direction] of [
    [playerA, -normal],
    [playerB, normal],
  ]) {
    player.contactTimer = Math.max(player.contactTimer, GAME.contactVisualTime);
    player.contactDirection = direction;
    player.contactPenetration = Math.max(player.contactPenetration, penetration);
    player.contactImpulse = Math.max(player.contactImpulse, contactImpulse);
  }

  if (penetration > 0.08 && playerA.contactPuffCooldown <= 0 && playerB.contactPuffCooldown <= 0) {
    const centerX = (playerA.x + playerB.x) * 0.5;
    const puffStrength = clamp(0.46 + penetration * 0.8 + contactImpulse * 0.04, 0.5, 1.15);
    spawnGroundPuff(groundPuffs, centerX, playerA.z - 0.18, puffStrength);
    spawnSandMark(sandMarks, centerX, playerA.z - 0.2, normal, "scuff", puffStrength);
    playerA.contactPuffCooldown = 0.16 + dt;
    playerB.contactPuffCooldown = 0.16 + dt;
  }
}

function updateAttackState(attacker, defender, dt) {
  if (!matchState.fightStarted) {
    return;
  }
  if (!attacker.attack || matchState.isOver || attacker.ko || defender.ko) {
    return;
  }

  attacker.attack.elapsed += dt;
  const { attack } = attacker;
  const attackProgress = clamp(attack.elapsed / attack.duration, 0, 1);
  const extensionTime = attack.windupEnd * 0.8;
  if (!attack.windupImpulseApplied && attack.elapsed >= extensionTime) {
    attack.windupImpulseApplied = true;
    const gap = Math.abs(defender.x - attacker.x);
    const reachNeed = clamp(gap - GAME.preferredSpacing, 0, 0.3);
    const crowdBrake = clamp((GAME.preferredSpacing - gap) / Math.max(GAME.preferredSpacing - GAME.minSpacing, 0.001), 0, 1);
    attacker.impulseX += attacker.facing * 0.38 * (0.25 + reachNeed) - attacker.facing * crowdBrake * 0.24;
    spawnSandMark(sandMarks, attacker.x - attacker.facing * 0.38, attacker.z - 0.18, attacker.facing, "scuff", 0.62);
  }

  if (!attack.extensionImpulseApplied && attack.elapsed >= attack.hitStart) {
    attack.extensionImpulseApplied = true;
    defender.contactTimer = Math.max(defender.contactTimer, GAME.contactVisualTime * 0.45);
    defender.contactDirection = attacker.facing;
    defender.contactImpulse = Math.max(defender.contactImpulse, 1.36);
    attacker.reactionType = "commit";
  }

  if (
    !attack.hasHit &&
    attack.elapsed >= attack.hitStart &&
    attack.elapsed <= attack.hitEnd &&
    (canBlockAttack(attacker, defender, attack) || inAttackRange(attacker, defender, attack))
  ) {
    attack.hasHit = true;
    applyHit(attacker, defender, attack);
  }

  if (!attack.hasHit && !attack.whiffNoted && attack.elapsed > attack.hitEnd) {
    attack.whiffNoted = true;
    applyWhiffedAttack(attacker, defender, attack);
  }

  if (attack.elapsed >= attack.duration) {
    attacker.recoverTimer = Math.max(attacker.recoverTimer, (attack.recovery ?? 0.2) * (attack.hasHit ? 1 : 1.24));
    attacker.attack = null;
  } else if (!attack.hasHit && attackProgress > 0.78 && attack.elapsed > attack.hitEnd) {
    attacker.recoverTimer = Math.max(attacker.recoverTimer, 0.08);
  }
}

function debugResolveStrikeScenario({ block = false, type = "punch" } = {}) {
  const attacker = players[1];
  const defender = players[0];
  const attackType = ATTACKS[type] ? type : "punch";
  const attackDefinition = ATTACKS[attackType];
  const nowMs = performance.now();

  for (const player of players) {
    player.health = GAME.maxHealth;
    player.x = player.id === "p1" ? -1.45 : 1.45;
    player.y = 0;
    player.velocityX = 0;
    player.velocityY = 0;
    player.impulseX = 0;
    player.moveInput = 0;
    player.attack = null;
    player.attackCooldown = 0;
    player.hurtTimer = 0;
    player.invuln = 0;
    player.blockTimer = 0;
    player.recoverTimer = 0;
    player.contactTimer = 0;
    player.reactionTimer = 0;
    player.ko = false;
    player.ai.pending = false;
    player.ai.moveAction = "idle";
    player.ai.moveUntil = nowMs;
    player.ai.nextDecisionAt = nowMs + 60000;
  }

  attacker.facing = -1;
  defender.facing = 1;
  attacker.attack = {
    ...attackDefinition,
    type: attackType,
    elapsed: attackDefinition.hitStart + 0.06,
    hasHit: false,
    windupImpulseApplied: true,
    extensionImpulseApplied: true,
  };

  if (block) {
    startBlock(defender, attacker.facing, nowMs, "Debug scenario: block", true, true);
  }

  const beforeHealth = defender.health;
  applyHit(attacker, defender, attacker.attack);
  attacker.attack.hasHit = true;

  return {
    block,
    type: attacker.attack.type,
    beforeHealth,
    afterHealth: defender.health,
    damage: beforeHealth - defender.health,
    impactKind: matchState.impact.kind,
    impactDirection: matchState.impact.direction,
    impactPosition: {
      x: roundNumber(matchState.impact.position.x, 3),
      y: roundNumber(matchState.impact.position.y, 3),
      z: roundNumber(matchState.impact.position.z, 3),
    },
    attacker: {
      x: roundNumber(attacker.x, 3),
      velocityX: roundNumber(attacker.velocityX, 3),
      impulseX: roundNumber(attacker.impulseX, 3),
    },
    defender: {
      x: roundNumber(defender.x, 3),
      velocityX: roundNumber(defender.velocityX, 3),
      impulseX: roundNumber(defender.impulseX, 3),
    },
    blockTimer: defender.blockTimer,
    duelState: duelStateEl.textContent,
  };
}

Object.assign(window.MAXIMUS_DEBUG, {
  debugResolveStrikeScenario,
});

// Use the actual animated sole bounds, including the mirrored right rig.
// Only move the rendered root. The simulation keeps its original positions.
function soleHeight(sole) {
  sole.updateWorldMatrix(true, false);
  const m = sole.matrixWorld.elements;
  if (!sole.geometry.boundingBox) sole.geometry.computeBoundingBox();
  const { min, max } = sole.geometry.boundingBox;
  return m[13] + Math.min(m[1] * min.x, m[1] * max.x)
    + Math.min(m[5] * min.y, m[5] * max.y) + Math.min(m[9] * min.z, m[9] * max.z);
}

// In a standing guard both feet support the body. Lower the hips toward
// the higher foot and flex the other knee while preserving both bone lengths.
// Solve in the hip parent's space so the same math works for the mirrored rig.
const legDown = new THREE.Vector3();
const thigh = new THREE.Vector3();
const shin = new THREE.Vector3();
const ankle = new THREE.Vector3();
const kneeTarget = new THREE.Vector3();
const bend = new THREE.Quaternion();

function flexLeg(hip, knee, foot, lift) {
  if (knee.parent !== hip || foot.parent !== knee) return;
  thigh.copy(knee.position).applyQuaternion(hip.quaternion);
  shin.copy(foot.position).applyQuaternion(knee.quaternion).applyQuaternion(hip.quaternion);
  ankle.addVectors(thigh, shin).addScaledVector(legDown, -lift / FIGHTER_VISUAL_SCALE);
  const reach = ankle.length();
  if (reach < 0.01) return;
  ankle.normalize();
  const along = (thigh.lengthSq() - shin.lengthSq() + reach * reach) / (2 * reach);
  const width = Math.sqrt(Math.max(0, thigh.lengthSq() - along * along));
  // The knee points toward the front of the local rig even at full extension.
  kneeTarget.set(0, 0, 1).addScaledVector(ankle, -ankle.z).normalize();
  kneeTarget.multiplyScalar(width).addScaledVector(ankle, along);
  ankle.multiplyScalar(reach).sub(kneeTarget);
  bend.setFromUnitVectors(thigh.normalize(), kneeTarget.normalize());
  hip.quaternion.premultiply(bend);
  shin.applyQuaternion(bend).normalize();
  bend.setFromUnitVectors(shin, ankle.normalize());
  bend.premultiply(tempQuaternion.copy(hip.quaternion).invert()).multiply(hip.quaternion);
  knee.quaternion.premultiply(bend);
}

// Ease the sole toward the sand normal during support, keeping the clip's
// heel-to-toe roll while the foot is swinging.
const ankleUp = new THREE.Vector3();
const floorNormal = new THREE.Vector3();
function levelFoot(foot, support) {
  foot.parent.updateWorldMatrix(true, false);
  const m = foot.parent.matrixWorld.elements;
  floorNormal.set(m[1], m[5], m[9]).normalize();
  ankleUp.set(0, 1, 0).applyQuaternion(foot.quaternion);
  bend.setFromUnitVectors(ankleUp, floorNormal).multiply(foot.quaternion);
  foot.quaternion.slerp(bend, support);
}

function settleFeet(player, dt) {
  const f = player.fighter;
  if (!f.soles?.[0] || !f.soles[1] || !f.usingClips) return;
  const standing = !player.ko && player.y < 0.001 && !player.attack &&
    player.hurtTimer <= 0 && Math.abs(player.velocityX) < 0.35 && !matchState.isOver;
  f.support = damp(f.support ?? 0, standing ? 1 : 0, 1 - Math.exp(-dt * 14));
  // Express ground normal in the animated torso's frame, including reflection.
  f.leftLeg.parent.updateWorldMatrix(true, false);
  const m = f.leftLeg.parent.matrixWorld.elements;
  legDown.set(-m[1], -m[5], -m[9]).normalize();
  if (f.support > 0.001) {
    levelFoot(f.leftFoot, f.support);
    levelFoot(f.rightFoot, f.support);
  }
  const left = soleHeight(f.soles[0]);
  const right = soleHeight(f.soles[1]);
  const base = Math.min(left, right);
  const sink = Math.min(0.38, Math.abs(left - right)) * f.support;
  let contact = base;
  if (sink > 0.001) {
    if (left < right) flexLeg(f.leftLeg, f.leftKnee, f.leftFoot, sink);
    else flexLeg(f.rightLeg, f.rightKnee, f.rightFoot, sink);
    levelFoot(left < right ? f.leftFoot : f.rightFoot, f.support);
    contact = Math.min(soleHeight(f.soles[0]), soleHeight(f.soles[1]));
  }
  const target = player.ko ? 0 : clamp(GAME.sandSurfaceY + player.y - contact, -0.35, 1.4);
  const prev = f.floorLift ?? target;
  f.floorLift = damp(prev, target, 1 - Math.exp(-dt * (target > prev ? 42 : 19)));
  // Lift the model only, leaving the ground marker and broad shadow in place.
  f.poseRoot.position.y += f.floorLift / f.root.scale.y;
}

function animatePlayer(player, opponent, elapsed, dt) {
  const fighter = player.fighter;
  const step = Math.sin(player.stepTime * 1.8);
  const grounded = player.y <= 0.001;
  const walkAmount = grounded ? clamp(Math.abs(player.velocityX) / GAME.moveSpeed, 0, 1) * 0.45 : 0;

  fighter.root.position.set(player.x, GAME.groundY + player.y, player.z);
  fighter.root.rotation.y = damp(
    fighter.root.rotation.y,
    player.facing === 1 ? 0.9 : -0.9,
    0.18,
  );

  let swordZ = -0.25;
  let swordX = 0.06;
  let shieldZ = 0.16;
  let shieldX = 0;
  let leftLegX = step * walkAmount;
  let rightLegX = -step * walkAmount;
  let trailOpacity = 0;
  let trailScale = 0.7;

  if (!grounded) {
    leftLegX = 0.28;
    rightLegX = -0.18;
  }

  if (player.attack?.type === "punch") {
    const progress = clamp(player.attack.elapsed / player.attack.duration, 0, 1);
    const eased = easeOutQuad(progress);
    swordZ = -1.18 * eased;
    swordX = 0.18 * eased;
    shieldZ = 0.28 - eased * 0.08;
    shieldX = eased * 0.12;
    leftLegX = 0.12;
    rightLegX = -0.08;
    trailOpacity = ENABLE_SWORD_TRAIL ? Math.sin(progress * Math.PI) * 0.82 : 0;
    trailScale = 0.95 + eased * 0.6;
  }

  const assetDriven = updateAssetDrivenFighter(player, opponent, dt);
  if (!assetDriven) {
    const torsoTilt = player.hurtTimer > 0 ? Math.sin(elapsed * 38) * 0.08 : -player.moveInput * 0.07;
    fighter.torso.rotation.z = damp(fighter.torso.rotation.z, torsoTilt, 0.18);
    fighter.torso.rotation.x = damp(fighter.torso.rotation.x, grounded ? walkAmount * 0.06 : -0.12, 0.16);
    fighter.torso.rotation.y = damp(fighter.torso.rotation.y, -player.moveInput * 0.04, 0.14);
    fighter.swordArm.rotation.z = damp(fighter.swordArm.rotation.z, swordZ, 0.2);
    fighter.swordArm.rotation.x = damp(fighter.swordArm.rotation.x, swordX, 0.2);
    fighter.shieldArm.rotation.z = damp(fighter.shieldArm.rotation.z, shieldZ, 0.18);
    fighter.shieldArm.rotation.x = damp(fighter.shieldArm.rotation.x, shieldX + player.hurtTimer * 0.1, 0.18);
    fighter.leftLeg.rotation.x = damp(fighter.leftLeg.rotation.x, leftLegX, 0.2);
    fighter.rightLeg.rotation.x = damp(fighter.rightLeg.rotation.x, rightLegX, 0.2);
  }

  applyFighterMotionOverlay(player, opponent, elapsed, dt);
  settleFeet(player, dt);
  updateSoftHorsehairPhysics(fighter, player, elapsed, dt);

  const contactPulse = clamp(player.contactTimer / GAME.contactVisualTime, 0, 1);
  const landingPulse = clamp(player.landImpact, 0, 1.25);
  const markerScale = 1 + (player.attack ? 0.18 : 0) + (player.hurtTimer > 0 ? 0.12 : 0);
  fighter.arenaMarker.position.y = GAME.sandSurfaceY + 0.004 - fighter.root.position.y;
  fighter.arenaMarker.rotation.x = -Math.PI / 2 - fighter.root.rotation.x;
  fighter.arenaMarker.rotation.z = -fighter.root.rotation.z;
  fighter.arenaMarker.scale.setScalar(markerScale);
  fighter.arenaMarker.material.opacity = player.invuln > 0 ? 0.5 : 0.22;
  const shadowOffsetLength = 0.42 + player.y * 0.52 + contactPulse * 0.08;
  tempShadowLocalOffset
    .set(
      sunShadowDirection.x * shadowOffsetLength,
      0,
      sunShadowDirection.z * shadowOffsetLength,
    )
    .applyAxisAngle(worldUpAxis, -fighter.root.rotation.y);
  fighter.groundShadow.position.set(
    tempShadowLocalOffset.x,
    GAME.sandSurfaceY + 0.003 - fighter.root.position.y,
    tempShadowLocalOffset.z,
  );
  fighter.groundShadow.rotation.x = -Math.PI / 2 - fighter.root.rotation.x;
  fighter.groundShadow.rotation.z = sunShadowAngle - fighter.root.rotation.y - fighter.root.rotation.z;
  fighter.groundShadow.visible = true;
  const shadowSpread = 1.18 + player.y * 0.18 - landingPulse * 0.1 + contactPulse * 0.07;
  fighter.groundShadow.scale.set(shadowSpread * sunShadowStretch, shadowSpread * 0.52, 1);
  fighter.groundShadow.material.opacity = clamp(0.34 - player.y * 0.1 + landingPulse * 0.08 + contactPulse * 0.04, 0.1, 0.42);
  if (fighter.weaponTrail) {
    fighter.weaponTrail.visible = ENABLE_SWORD_TRAIL;
    fighter.weaponTrail.material.opacity = ENABLE_SWORD_TRAIL ? trailOpacity : 0;
    fighter.weaponTrail.scale.set(trailScale, 1, 1);
    fighter.weaponTrail.rotation.y = 0;
  }

  const motionEnergy = clamp(Math.abs(player.velocityX) / GAME.moveSpeed, 0, 1);
  const hurtEnergy = player.hurtTimer > 0 ? 0.5 : 0;
  for (const child of fighter.clothPieces ?? []) {
    const isSkirt = Boolean(child.userData.isSkirtCloth);
    const profile = WIND.profile ?? matchState.windProfile ?? createMatchWindProfile(0.37);
    const windFacing = isSkirt
      ? Math.sin((child.userData.skirtIndex ?? 0) * 0.42 + profile.direction + player.facing * 0.35)
      : 0;
    const targetGust = isSkirt
      ? WIND.low * (0.34 + profile.skirtLift * 0.18) + motionEnergy * 0.28 + hurtEnergy * 0.18
      : WIND.gust * 0.55 + motionEnergy * 0.85 + hurtEnergy;
    const damping = isSkirt ? 1 - Math.exp(-dt * 4.2) : 1;
    child.userData.smoothedClothGust = isSkirt
      ? mix(child.userData.smoothedClothGust ?? targetGust, targetGust, damping)
      : targetGust;
    const clothGust = child.userData.smoothedClothGust;
    applyClothWind(child, elapsed, clothGust, {
      speed: (isSkirt ? 0.82 : 3.6) * profile.tempo + motionEnergy * (isSkirt ? 0.28 : 2.2),
      amplitude: (child.userData.amplitude ?? 0.03) * (isSkirt ? 0.72 + profile.skirtLift * 0.12 : 1.7),
      waveLength: isSkirt ? 4.8 : 2.3,
      billow: (isSkirt ? 0.045 + profile.skirtLift * 0.035 + Math.abs(windFacing) * 0.02 : 0.08) + motionEnergy * (isSkirt ? 0.035 : 0.22),
      phase: (child.userData.phase ?? 0) + profile.phase * (isSkirt ? 0.35 : 1) + windFacing * (isSkirt ? 0.18 : 0.9),
    });
  }
}

function updateCamera(dt) {
  const midpointX = (players[0].x + players[1].x) * 0.5;
  const spread = Math.abs(players[0].x - players[1].x);
  const maxJump = Math.max(players[0].y, players[1].y);
  const aggressor =
    players[0].attack && !players[1].attack ? players[0] : players[1].attack && !players[0].attack ? players[1] : null;
  matchState.director.koTime = Math.max(0, matchState.director.koTime - dt);

  const impactWeight =
    matchState.impact.timeLeft > 0
      ? clamp(matchState.impact.timeLeft / IMPACT_EFFECT_TIME, 0, 1) * matchState.impact.strength
      : 0;
  const cameraImpactWeight = impactWeight * 0.14;
  const koProgress = matchState.isOver ? clamp((1.9 - matchState.director.koTime) / 1.9, 0, 1) : 0;
  const koPush = easeOutQuad(koProgress);
  const bodyHitProgress =
    matchState.impact.kind === "body" && matchState.impact.timeLeft > 0
      ? 1 - clamp(matchState.impact.timeLeft / IMPACT_EFFECT_TIME, 0, 1)
      : 1;
  const hitPunch =
    matchState.impact.kind === "body"
      ? phasePulse(bodyHitProgress, 0, 0.12, 0.46) * matchState.impact.strength * matchState.spectacleLevel
      : 0;
  const closeDuelWeight = clamp((3.8 - spread) / 3.8, 0, 1);
  const mobileWeight = clamp((820 - window.innerWidth) / 460, 0, 1);

  const inCameraAction = Boolean(
    players[0].attack ||
      players[1].attack ||
      players[0].hurtTimer > 0 ||
      players[1].hurtTimer > 0 ||
      players[0].blockTimer > 0 ||
      players[1].blockTimer > 0 ||
      players[0].reactionTimer > 0 ||
      players[1].reactionTimer > 0 ||
      players[0].y > 0.12 ||
      players[1].y > 0.12,
  );
  const neutralTarget = matchState.fightStarted && !matchState.isOver && !inCameraAction && impactWeight <= 0.01 ? 1 : 0;
  cameraDirector.neutralBlend = damp(
    cameraDirector.neutralBlend,
    neutralTarget,
    neutralTarget > cameraDirector.neutralBlend ? 0.018 : 0.12,
  );

  const swayTime = clock.getElapsed();
  const neutralEase = smoothstep(0, 1, cameraDirector.neutralBlend);
  const neutralFrameScale = 1 - mobileWeight * 0.55;
  const microHandheldX = (Math.sin(swayTime * 0.43) * 0.07 + Math.sin(swayTime * 1.27) * 0.025) * 0.42;
  const microHandheldY = (Math.sin(swayTime * 0.61 + 1.4) * 0.045 + Math.sin(swayTime * 1.73) * 0.015) * 0.42;
  const neutralOrbitX = Math.sin(swayTime * 0.62 + 0.4) * 0.38 * neutralEase * neutralFrameScale;
  const neutralBreathY = Math.sin(swayTime * 0.37 + 0.9) * 0.045 * neutralEase * neutralFrameScale;
  const neutralBreathZ = Math.sin(swayTime * 0.48 - 0.7) * 0.34 * neutralEase * neutralFrameScale;
  const neutralLookX = -neutralOrbitX * 0.12;
  const koOrbit = matchState.isOver ? Math.sin(koProgress * Math.PI * 0.82) * 0.82 * koPush : 0;

  const railX = clamp(midpointX * 0.18, -GAME.cameraRailMaxX, GAME.cameraRailMaxX);
  const desiredX = railX + microHandheldX + neutralOrbitX + koOrbit;
  const desiredY = 6.15 + microHandheldY + neutralBreathY + maxJump * 0.16 - Math.max(0, 2.8 - spread) * 0.025 + koPush * 0.42 + mobileWeight * 0.85;
  // Stay inside the near stands. Portrait follows the pair and widens the
  // lens as they separate instead of dollying through the front rows.
  const desiredZ = 17.3 + Math.min(spread, 7) * 0.22 + neutralBreathZ
    - cameraImpactWeight * 0.08 - hitPunch * 0.34 - koPush * 1.1 + mobileWeight * 1.45;
  const baseLookX = clamp(
    midpointX * 0.08 + (aggressor ? aggressor.facing * 0.18 : 0) + neutralLookX,
    -GAME.cameraLookMaxX,
    GAME.cameraLookMaxX,
  );
  const baseLookY = 3.75 + maxJump * 0.12 + neutralBreathY * 0.35 + mobileWeight * 0.14;
  const baseLookZ = -2.9 - Math.max(0, 2 - spread) * 0.08 - neutralBreathZ * 0.18;
  const impactLookBlend = clamp(cameraImpactWeight * 0.16, 0, 0.055);
  const follow = clamp((1.85 - camera.aspect) / 1.1, 0, 1);
  const trackedX = mix(baseLookX, midpointX, 0.38 + 0.62 * follow);
  const desiredLookX = mix(trackedX, matchState.impact.position.x, impactLookBlend);
  const desiredLookY = mix(baseLookY, matchState.impact.position.y, impactLookBlend * 0.7);
  const desiredLookZ = mix(baseLookZ, matchState.impact.position.z - 0.22, impactLookBlend);

  const tracking = 1 - Math.exp(-dt * 5);
  camera.position.x = damp(camera.position.x, desiredX, tracking);
  camera.position.y = damp(camera.position.y, desiredY, tracking);
  camera.position.z = damp(camera.position.z, desiredZ, tracking);
  const lens = 40 - closeDuelWeight * 1.4 - hitPunch * 1.9 - koPush * 2.2 + mobileWeight * 6;
  const fit = 2 * Math.atan((spread + 4.9) / (2 * desiredZ * camera.aspect)) * THREE.MathUtils.RAD2DEG;
  camera.fov = damp(camera.fov, Math.max(lens, Math.min(96, fit)), 1 - Math.exp(-dt * 8));
  camera.updateProjectionMatrix();

  matchState.director.shakeTime = Math.max(0, matchState.director.shakeTime - dt);
  const shakeProgress =
    matchState.director.shakeDuration > 0
      ? clamp(matchState.director.shakeTime / matchState.director.shakeDuration, 0, 1)
      : 0;
  const impactJolt =
    matchState.impact.timeLeft > 0
      ? matchState.impact.strength * (matchState.impact.kind === "body" ? 0.052 : 0.022) * matchState.spectacleLevel
      : 0;
  const shakeJolt = Math.pow(shakeProgress, 1.45) * matchState.director.shakeStrength;
  if (shakeProgress <= 0) {
    matchState.director.shakeStrength = 0;
  }
  const joltStrength = impactJolt + shakeJolt;
  tempJolt.set(
    (Math.sin(clock.getElapsed() * 58) * 0.56 + matchState.director.shakeDirection * 0.44) * joltStrength,
    Math.cos(clock.getElapsed() * 43) * joltStrength * 0.38,
    Math.sin(clock.getElapsed() * 37 + 0.3) * joltStrength * 0.5,
  );
  camera.position.add(tempJolt);
  camera.lookAt(desiredLookX, desiredLookY, desiredLookZ);
  camera.position.sub(tempJolt);
}

function updateHUD() {
  applyHealthUI(players[0], p1HealthBar, p1HealthText, p1HealthGhostEl);
  applyHealthUI(players[1], p2HealthBar, p2HealthText, p2HealthGhostEl);
  syncModelLine(players[0], p1ModelTextEl, p1PanelEl);
  syncModelLine(players[1], p2ModelTextEl, p2PanelEl);
  syncPlanReadout(players[0], p1PlanTextEl, p1ReadTextEl);
  syncPlanReadout(players[1], p2PlanTextEl, p2ReadTextEl);
  p1DecisionTextEl.textContent = `Decision: ${formatActionLabel(players[0].ai.lastAction)}`;
  p2DecisionTextEl.textContent = `Decision: ${formatActionLabel(players[1].ai.lastAction)}`;
  p1StatusTextEl.textContent = formatStatusLine(players[0]);
  p2StatusTextEl.textContent = formatStatusLine(players[1]);

  const time = clock.getElapsed();
  if (matchState.combo.owner && matchState.combo.expiresAt > time) {
    comboMeterEl.textContent = `${matchState.combo.owner.toUpperCase()} x${matchState.combo.count}`;
  } else {
    comboMeterEl.textContent = "None";
  }

  const totalHealth = players[0].health + players[1].health;
  const intensity = 74 + Math.round((1 - totalHealth / (GAME.maxHealth * 2)) * 24 * matchState.spectacleLevel);
  crowdPulseEl.textContent = `${clamp(intensity, 74, 99)}% roaring`;
  updateOpeningBoard();
  updateRoundNarrative();
}

const shadowTransform = new THREE.Object3D();

function updateFootShadows() {
  let index = 0;
  for (const { fighter } of players) {
    if (!fighter.soles) continue;
    for (const sole of fighter.soles) {
      if (!sole) continue;
      const height = Math.max(0, soleHeight(sole) - GAME.sandSurfaceY);
      const m = sole.matrixWorld.elements;
      const contact = 1 - smoothstep(0, 0.64, height);
      shadowTransform.rotation.set(-Math.PI / 2, 0, Math.atan2(-m[2], m[0]));
      shadowTransform.position.set(m[12], GAME.sandSurfaceY + 0.002, m[14]);
      shadowTransform.scale.set(0.94 * contact, 0.39 * contact, 1);
      shadowTransform.updateMatrix();
      footShadows.setMatrixAt(index++, shadowTransform.matrix);
    }
  }
  footShadows.count = index;
  footShadows.instanceMatrix.needsUpdate = true;
}

function animate(timestamp) {
  clock.update(timestamp);
  const dt = Math.min(Math.max(clock.getDelta(), 0), 0.033);
  const elapsed = clock.getElapsed();
  const nowMs = performance.now();
  const hitStopped = matchState.director.hitStopTime > 0;
  const koWeight = matchState.director.koTime > 0 ? clamp(matchState.director.koTime / 1.9, 0, 1) : 0;
  const slowMoScale = matchState.isOver && koWeight > 0 ? mix(1, 0.3, easeOutQuad(koWeight)) : 1;
  const simDt = hitStopped ? 0 : dt * slowMoScale;
  const fxDt = hitStopped ? dt * 0.18 : dt * slowMoScale;
  matchState.director.hitStopTime = Math.max(0, matchState.director.hitStopTime - dt);

  if (matchState.isOver && matchState.autoRestartAt > 0 && nowMs >= matchState.autoRestartAt) {
    resetMatch();
  }

  updateAmbient(dt, elapsed);

  if (!hitStopped) {
    updateAiControllers(elapsed, nowMs);
    forceCloseRangeExchange(nowMs);
  }

  updatePlayerPhysics(players[0], players[1], simDt);
  updatePlayerPhysics(players[1], players[0], simDt);
  resolvePlayerSpacing(players[0], players[1], simDt);
  players[0].facing = facingFor(players[0], players[1]);
  players[1].facing = facingFor(players[1], players[0]);

  if (duelBeatIndex(nowMs) % 2 === 0) {
    updateAttackState(players[0], players[1], simDt);
    updateAttackState(players[1], players[0], simDt);
  } else {
    updateAttackState(players[1], players[0], simDt);
    updateAttackState(players[0], players[1], simDt);
  }

  animatePlayer(players[0], players[1], elapsed, simDt);
  animatePlayer(players[1], players[0], elapsed, simDt);

  updateFootShadows();
  updateGroundPuffs(groundPuffs, fxDt);
  updateSandMarks(sandMarks, dt);
  updateKoBloodPool(koBloodPool, fxDt);
  updateThrownPetals(thrownPetals, dt);
  updateImpactEffects(fxDt);
  updateDamagePopups(dt);
  updateCamera(dt);
  updateHUD();

  if (gradePass) {
    gradePass.uniforms.time.value = elapsed;
  }
  if (composer) {
    composer.render();
  } else {
    renderer.render(scene, camera);
  }
  requestAnimationFrame(animate);
}

function onResize() {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, sceneQuality.pixelRatioMax));
  renderer.setSize(window.innerWidth, window.innerHeight);
  if (composer) {
    composer.setSize(window.innerWidth, window.innerHeight);
  }
  if (bloomPass) {
    bloomPass.setSize(window.innerWidth, window.innerHeight);
  }
}

hypeButton.addEventListener("click", () => {
  matchState.spectacleLevel = matchState.spectacleLevel > 1.3 ? 1 : 1.65;
  hypeButton.textContent = matchState.spectacleLevel > 1.3 ? "Calm Crowd" : "Boost Crowd";
});

restartButton.addEventListener("click", () => {
  resetMatch({ startFight: matchState.assetsReady });
});

window.addEventListener("resize", onResize);

if (document.fonts?.load) {
  // Kick off the Cinzel webfont load alongside the scene asset load so the
  // canvas-drawn damage popups (drawPopupText) pick it up once ready.
  document.fonts.load("900 60px Cinzel");
}

function hideLoadingOverlay() {
  if (!loadingOverlayEl?.classList.contains("is-hidden")) {
    performance.mark?.("maximus-content-visible");
  }
  loadingOverlayEl?.classList.add("is-hidden");
  loadingOverlayEl?.setAttribute("aria-hidden", "true");
}

function showDetailedFighterLoadError() {
  if (!loadingOverlayEl) {
    return;
  }

  const title = loadingOverlayEl.querySelector(".loading-title");
  const subtitle = loadingOverlayEl.querySelector(".loading-subtitle");
  if (title) {
    title.textContent = "Gladiators Couldn't Load";
  }
  if (subtitle) {
    subtitle.textContent = "Reload to retry the detailed fighter models";
  }
  loadingOverlayEl.classList.remove("is-hidden");
  loadingOverlayEl.classList.add("is-error");
  loadingOverlayEl.setAttribute("aria-hidden", "false");
}

async function prepareVisualsAndStartFight() {
  resetMatch({ startFight: false });

  // The arena shell can paint immediately, but the primitive construction
  // meshes must never be presented as the fighters. Keep them hidden until
  // the full anatomical gladiator model has loaded and replaced both roots.
  players.forEach((player) => {
    player.fighter.root.visible = false;
  });
  matchState.assetsReady = false;
  matchState.assetStatus = "loading";
  hideLoadingOverlay();

  await new Promise((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(resolve));
  });

  const upgraded = await enhanceVisualsWithAssets(players, sceneObjects, {
    fightersOnly: IS_CONSTRAINED_DEVICE,
  });
  matchState.assetsReady = upgraded;
  matchState.assetStatus = upgraded ? "ready" : "error";
  if (upgraded) {
    resetMatch({ startFight: true });
    return;
  }

  showDetailedFighterLoadError();
}

void prepareVisualsAndStartFight();
animate();
