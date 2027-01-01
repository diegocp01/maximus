from __future__ import annotations

import json
import os
import re
import sys
import time
from dataclasses import dataclass
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo

from flask import Flask, jsonify, render_template, request, send_from_directory


BASE_DIR = Path(__file__).resolve().parent
THREE_ROOT = BASE_DIR / "node_modules" / "three"
ENV_FILE = BASE_DIR / ".env"
DEFAULT_FIGHT_HISTORY_PATH = BASE_DIR / "data" / "fight_history.json"
ET_ZONE = ZoneInfo("America/New_York")
ALLOWED_ACTIONS = (
    "attack", "thrust_high", "thrust_low", "thrust_arm", "quick_jab", "lunge",
    "slash_high", "slash_body", "slash_low", "slash_arm", "overhead", "guard_break",
    "riposte", "counter_cut", "counter_low", "feint_high", "feint_low",
    "block", "guard_high", "guard_low", "guard_inside", "guard_outside", "parry_left", "parry_right",
    "advance", "retreat", "circle_left", "circle_right", "angle_left", "angle_right",
    "dodge_left", "dodge_right", "backstep", "duck", "recover", "regrip", "idle", "left", "right",
)
TRIGGERS = ("none", "attacked", "guarded", "miss", "counter", "near", "far", "tired", "off_balance", "after")
TACTICAL_INTENTS = (
    "pressure",
    "close_range",
    "hold_range",
    "bait_whiff",
    "punish",
    "defend",
    "recover",
)
OPENAI_URL = "https://api.openai.com/v1/responses"
ANTHROPIC_URL = "https://api.anthropic.com/v1/messages"
ACTION_SCHEMA = {
    "type": "object",
    "properties": {
        "action": {"type": "string", "enum": list(ALLOWED_ACTIONS)},
        "when": {"type": "string", "enum": list(TRIGGERS)},
        "then": {"type": "string", "enum": list(ALLOWED_ACTIONS)},
        "intent": {"type": "string", "enum": list(TACTICAL_INTENTS)},
        "predictedOpponentAction": {"type": "string", "enum": list(ALLOWED_ACTIONS)},
        "predictionConfidence": {"type": "number", "minimum": 0, "maximum": 1},
        "targetRange": {"type": "number", "minimum": 0, "maximum": 12},
        "publicNote": {"type": "string", "minLength": 1, "maxLength": 96},
    },
    "required": [
        "action",
        "when",
        "then",
        "intent",
        "predictedOpponentAction",
        "predictionConfidence",
        "targetRange",
        "publicNote",
    ],
    "additionalProperties": False,
}
TEST_MODE = any(argument == "-test" for argument in sys.argv[1:])
TEST_OPENING_BOOK = {
    "p1": ["advance", "feint_high", "thrust_low", "circle_left", "guard_high", "riposte", "angle_right", "slash_body", "block", "lunge"],
    "p2": ["circle_right", "guard_high", "guard_high", "backstep", "slash_high", "parry_left", "advance", "attack", "circle_right", "guard_low"],
}


def read_cli_port(arguments: list[str]) -> int | None:
    for index, argument in enumerate(arguments):
        if argument.startswith("--port="):
            candidate = argument.split("=", 1)[1].strip()
        elif argument in {"--port", "-p"} and index + 1 < len(arguments):
            candidate = arguments[index + 1].strip()
        else:
            continue

        try:
            value = int(candidate)
        except ValueError:
            return None

        return value if value > 0 else None

    return None


CLI_PORT = read_cli_port(sys.argv[1:])


def load_env_file(path: Path) -> None:
    if not path.exists():
        return

    for raw_line in path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#"):
            continue

        if line.startswith("export "):
            line = line[7:].strip()

        if "=" not in line:
            continue

        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip()

        if value and value[0] in {"'", '"'} and value[-1] == value[0]:
            value = value[1:-1]

        os.environ.setdefault(key, value)


load_env_file(ENV_FILE)


@dataclass(frozen=True)
class ControllerProfile:
    provider: str
    label: str
    display_name: str
    api_key_env: str
    model_env: str
    default_model: str
    fighter_id: str


class AIProviderError(RuntimeError):
    pass


CONTROLLERS = {
    "openai": ControllerProfile(
        provider="openai",
        label="OpenAI",
        display_name="OpenAI Legion",
        api_key_env="OPENAI_API_KEY",
        model_env="OPENAI_MODEL",
        default_model="gpt-5-nano",
        fighter_id="p1",
    ),
    "anthropic": ControllerProfile(
        provider="anthropic",
        label="Claude",
        display_name="Claude Vanguard",
        api_key_env="ANTHROPIC_API_KEY",
        model_env="ANTHROPIC_MODEL",
        default_model="claude-haiku-4-5-20251001",
        fighter_id="p2",
    ),
}

app = Flask(
    __name__,
    template_folder=str(BASE_DIR / "templates"),
    static_folder=str(BASE_DIR / "static"),
)

# Revalidate on every page load. Unchanged assets return a 304 while a
# rebuilt model or shader is immediately visible at its existing URL.
app.config["SEND_FILE_MAX_AGE_DEFAULT"] = 0


def build_asset_version() -> str:
    explicit = os.getenv("MAXIMUS_ASSET_VERSION", "").strip()
    if explicit:
        return re.sub(r"[^a-zA-Z0-9._-]", "-", explicit)[:64]

    tracked_assets = (
        BASE_DIR / "static" / "app.js",
        BASE_DIR / "static" / "styles.css",
        BASE_DIR / "static" / "assets" / "manifest.json",
        BASE_DIR / "vendor" / "three" / "package.json",
    )
    latest_mtime = max(
        (path.stat().st_mtime_ns for path in tracked_assets if path.exists()),
        default=0,
    )
    return f"{latest_mtime:x}"


ASSET_VERSION = build_asset_version()


def read_int_env(name: str, default: int, *, minimum: int, maximum: int) -> int:
    raw = os.getenv(name, "").strip()
    if not raw:
        return default

    try:
        value = int(raw)
    except ValueError:
        return default

    return max(minimum, min(maximum, value))


def current_model(profile: ControllerProfile) -> str:
    return os.getenv(profile.model_env, "").strip() or profile.default_model


def openai_reasoning_effort(profile: ControllerProfile) -> str | None:
    if profile.provider != "openai":
        return None

    configured = os.getenv("OPENAI_REASONING_EFFORT", "").strip()
    if configured.lower() in {"0", "false", "no", "off", "none"}:
        return None

    if configured:
        return configured

    return None


def controller_reasoning_metadata(profile: ControllerProfile) -> dict[str, Any]:
    effort = openai_reasoning_effort(profile)
    return {
        "reasoning": bool(effort),
        "reasoningEffort": effort,
    }


def controller_public_config(profile: ControllerProfile) -> dict[str, Any]:
    api_key_present = bool(os.getenv(profile.api_key_env, "").strip())
    return {
        "id": profile.fighter_id,
        "provider": profile.provider,
        "label": profile.label,
        "displayName": profile.display_name,
        "model": current_model(profile),
        "configured": api_key_present and not TEST_MODE,
        **controller_reasoning_metadata(profile),
    }


def build_client_config() -> dict[str, Any]:
    fighters = [
        controller_public_config(CONTROLLERS["openai"]),
        controller_public_config(CONTROLLERS["anthropic"]),
    ]
    live_ready = all(bool(fighter["configured"]) for fighter in fighters) and not TEST_MODE
    return {
        "decisionIntervalMs": read_int_env("AI_DECISION_INTERVAL_MS", 450, minimum=250, maximum=4000),
        "fighters": fighters,
        "decisionTimeoutMs": 1000 * read_int_env("AI_REQUEST_TIMEOUT_SEC", 5, minimum=4, maximum=60),
        "allowedActions": list(ALLOWED_ACTIONS),
        "assetManifestUrl": f"/static/assets/manifest.json?v={ASSET_VERSION}",
        # The Academy mount rewrites these absolute URLs. Each audio file packs
        # multiple cues, decoded only after the first unmuted gesture.
        "audioClips": {
            "combat": f"/static/assets/audio/combat.mp3?v={ASSET_VERSION}",
            "crowd": f"/static/assets/audio/crowd.mp3?v={ASSET_VERSION}",
            "tension": f"/static/assets/audio/tension.mp3?v={ASSET_VERSION}",
        },
        "sceneQualityPreset": os.getenv("SCENE_QUALITY_PRESET", "balanced").strip() or "balanced",
        "fallbackEnabled": True,
        "localFallbackActive": not live_ready,
        "testMode": TEST_MODE,
        "testOpening": {
            "enabled": TEST_MODE,
            "moveCount": len(TEST_OPENING_BOOK["p1"]),
            "summary": "First 10 moves per gladiator are emulated locally, then local fallback decisions continue.",
            "fighters": TEST_OPENING_BOOK,
        },
    }


def format_test_opening_summary() -> str:
    lines = ["Test mode enabled: scripted opening book"]
    for fighter_id, moves in TEST_OPENING_BOOK.items():
        label = CONTROLLERS["openai"].label if fighter_id == "p1" else CONTROLLERS["anthropic"].label
        joined_moves = ", ".join(moves)
        lines.append(f"  {label}: {joined_moves}")
    return "\n".join(lines)


def build_matchup_title(config: dict[str, Any]) -> str:
    left = config["fighters"][0]
    right = config["fighters"][1]
    return f"{left['label']} vs {right['label']}"


def build_state_prompt(state: dict[str, Any]) -> str:
    return (
        "Control one gladiator. Win by reducing the opponent to zero health. Both fighters see the same tick. "
        "Choose an action and one local reaction (when, then) while the next decision is in flight. "
        "Use none with idle to skip the reaction. Keep publicNote under ten words, a public plan only. "
        "Predict their next executed action. Adapt using memory.recent [action,result,seconds ago]. "
        "Maximum resources 100. Low balance breaks guard, weak grip reduces power, wounded legs slow movement. "
        "High targets the helmet, low the lead thigh, arm the sword arm. Feints draw guards without contact. "
        "Lunge reaches ~6, other strikes ~5. Blades can miss and the shield covers only its physical area. "
        "Counter moves are quicker after blocking or evading. Parry is brief and turns the shield. "
        "Circle laterally, angle inward, advance or retreat along the duel axis. "
        "targetRange sets desired spacing between orders (4.3-9). "
        "Triggers: attacked during windup, guarded against a raised shield, miss after their miss, "
        "counter in your riposte window, near <5.05, far >5.3, tired under 27 stamina, "
        "off_balance when opponent balance <38, after on completing your action. "
        "Return the structured action only. State " + json.dumps(state, separators=(",", ":"))
    )


def post_json(url: str, headers: dict[str, str], payload: dict[str, Any]) -> dict[str, Any]:
    timeout_seconds = read_int_env("AI_REQUEST_TIMEOUT_SEC", 5, minimum=4, maximum=60)
    body = json.dumps(payload).encode("utf-8")
    request_obj = Request(
        url,
        data=body,
        headers={
            "Content-Type": "application/json",
            **headers,
        },
        method="POST",
    )

    try:
        with urlopen(request_obj, timeout=timeout_seconds) as response:
            raw = response.read().decode("utf-8")
    except HTTPError as exc:
        # Providers may echo part of an invalid API key in their error body.
        exc.close()
        raise AIProviderError(f"Provider returned HTTP {exc.code}.") from exc
    except (URLError, TimeoutError, ConnectionError) as exc:
        raise AIProviderError(str(exc)) from exc

    try:
        parsed = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise AIProviderError("Provider returned invalid JSON.") from exc

    if not isinstance(parsed, dict):
        raise AIProviderError("Provider returned an unexpected payload.")

    return parsed


def normalize_action(candidate: Any) -> str:
    if isinstance(candidate, dict):
        candidate = candidate.get("action")

    if not isinstance(candidate, str):
        raise AIProviderError("Provider returned no action.")

    direct = candidate.strip().lower()
    if direct in ALLOWED_ACTIONS:
        return direct

    if direct.startswith("{"):
        try:
            parsed = json.loads(direct)
        except json.JSONDecodeError:
            parsed = None
        if isinstance(parsed, dict):
            nested = parsed.get("action")
            if isinstance(nested, str) and nested.strip().lower() in ALLOWED_ACTIONS:
                return nested.strip().lower()

    if direct in {"punch", "strike", "sword strike"}:
        return "attack"

    raise AIProviderError(f"Unsupported action received: {candidate!r}")


def clamp_float(value: Any, default: float, minimum: float, maximum: float) -> float:
    try:
        numeric = float(value)
    except (TypeError, ValueError):
        numeric = default

    return max(minimum, min(maximum, numeric))


def default_intent_for_action(action: str, state: dict[str, Any]) -> str:
    if action.startswith(("attack", "thrust", "slash", "quick_", "overhead", "guard_break", "counter", "riposte", "feint", "lunge")):
        return "punish" if state.get("opponent", {}).get("attacking") else "pressure"
    if action.startswith(("block", "guard_", "parry_")):
        return "defend"
    if action in {"left", "right", "angle_left", "angle_right", "advance"}:
        return "close_range"
    return "hold_range"


def sanitize_public_note(value: Any, fallback: str) -> str:
    if not isinstance(value, str):
        return fallback

    note = re.sub(r"\s+", " ", value).strip()
    if not note:
        return fallback

    return note[:96]


def build_decision_packet(action: str, state: dict[str, Any], raw_packet: dict[str, Any] | None = None) -> dict[str, Any]:
    raw_packet = raw_packet or {}
    opponent_state = state.get("opponent", {}) if isinstance(state.get("opponent"), dict) else {}
    attacks_state = state.get("attacks", {}) if isinstance(state.get("attacks"), dict) else {}
    distance_state = state.get("distance", {}) if isinstance(state.get("distance"), dict) else {}
    opponent_last_action = opponent_state.get("lastAction")
    predicted_action = raw_packet.get("predictedOpponentAction")
    if not isinstance(predicted_action, str) or predicted_action.strip().lower() not in ALLOWED_ACTIONS:
        predicted_action = opponent_last_action if isinstance(opponent_last_action, str) else "idle"
    predicted_action = normalize_action(predicted_action)
    intent = raw_packet.get("intent")
    if not isinstance(intent, str) or intent.strip().lower() not in TACTICAL_INTENTS:
        intent = default_intent_for_action(action, state)
    else:
        intent = intent.strip().lower()

    ideal_range = safe_number(attacks_state.get("idealSpacing"), 4.85)
    current_range = safe_number(distance_state.get("horizontal"), ideal_range)
    target_range = clamp_float(raw_packet.get("targetRange"), ideal_range or current_range, 0, 12)
    confidence = clamp_float(raw_packet.get("predictionConfidence"), 0.5, 0, 1)
    default_note = {
        "attack": "Apply pressure while the window is open.",
        "block": "Raise the shield against the next exchange.",
        "left": "Close distance without crowding the guard.",
        "right": "Close distance without crowding the guard.",
        "idle": "Hold range and let the cooldown recover.",
    }.get(action, "Keep the exchange controlled.")

    trigger, follow = raw_packet.get("when"), raw_packet.get("then")
    if trigger not in TRIGGERS or follow not in ALLOWED_ACTIONS:
        trigger, follow = "none", "idle"
    return {
        "action": action,
        "when": trigger,
        "then": follow,
        "intent": intent,
        "predictedOpponentAction": predicted_action,
        "predictionConfidence": round(confidence, 2),
        "targetRange": round(target_range, 2),
        "publicNote": sanitize_public_note(raw_packet.get("publicNote"), default_note),
    }


def normalize_decision_packet(candidate: Any, state: dict[str, Any]) -> dict[str, Any]:
    if isinstance(candidate, str) and candidate.strip().startswith("{"):
        try:
            candidate = json.loads(candidate)
        except json.JSONDecodeError:
            pass

    if isinstance(candidate, dict):
        action = normalize_action(candidate)
        return build_decision_packet(action, state, candidate)

    action = normalize_action(candidate)
    return build_decision_packet(action, state)


def extract_openai_text(payload: dict[str, Any]) -> str:
    text = payload.get("output_text")
    if isinstance(text, str) and text.strip():
        return text

    for item in payload.get("output", []):
        if not isinstance(item, dict):
            continue
        for content in item.get("content", []):
            if not isinstance(content, dict):
                continue
            if content.get("type") in {"output_text", "text"} and isinstance(content.get("text"), str):
                return content["text"]

    raise AIProviderError("OpenAI response did not contain text output.")


def openai_action_payload(model: str, state: dict[str, Any], effort: str | None) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "model": model,
        "input": [
            {
                "role": "user",
                "content": [
                    {
                        "type": "input_text",
                        "text": build_state_prompt(state),
                    }
                ],
            }
        ],
        "text": {
            "format": {
                "type": "json_schema",
                "name": "arena_action",
                "strict": True,
                "schema": ACTION_SCHEMA,
            }
        },
        "max_output_tokens": 512,
    }

    if effort:
        payload["reasoning"] = {"effort": effort}
    return payload


def request_openai_action(profile: ControllerProfile, api_key: str, state: dict[str, Any]) -> dict[str, Any]:
    response = post_json(
        OPENAI_URL,
        headers={"Authorization": f"Bearer {api_key}"},
        payload=openai_action_payload(current_model(profile), state, openai_reasoning_effort(profile)),
    )
    return normalize_decision_packet(extract_openai_text(response), state)


def anthropic_action_payload(model: str, state: dict[str, Any]) -> dict[str, Any]:
    payload = {
        "model": model,
        "max_tokens": 256,
        "messages": [{"role": "user", "content": build_state_prompt(state)}],
    }
    if model in {"claude-sonnet-5-5", "claude-haiku-5-5"}:
        # Sonnet 5.5 rejects forced tool calls. Use the same JSON contract for
        # both models and enforce numeric bounds locally, outside the grammar.
        schema = {**ACTION_SCHEMA, "properties": {
            **ACTION_SCHEMA["properties"],
            "predictionConfidence": {"type": "number", "description": "From 0 to 1"},
            "targetRange": {"type": "number", "description": "From 0 to 12"},
        }}
        return {
            **payload,
            "thinking": {"type": "between_tools" if model == "claude-sonnet-5-5" else "disabled"},
            "output_config": {"effort": "low", "format": {"type": "json_schema", "schema": schema}},
        }
    return {
        **payload,
        "system": "Submit your decision using the submit_action tool.",
        "tools": [{
            "name": "submit_action",
            "description": "Submit the next action and conditional follow-up.",
            "input_schema": ACTION_SCHEMA,
        }],
        "tool_choice": {"type": "tool", "name": "submit_action"},
    }


def request_anthropic_action(profile: ControllerProfile, api_key: str, state: dict[str, Any]) -> dict[str, Any]:
    response = post_json(
        ANTHROPIC_URL,
        headers={
            "x-api-key": api_key,
            "anthropic-version": "2023-06-01",
        },
        payload=anthropic_action_payload(current_model(profile), state),
    )

    for block in response.get("content", []):
        if not isinstance(block, dict):
            continue
        if block.get("type") == "tool_use":
            return normalize_decision_packet(block.get("input"), state)
        if block.get("type") == "text":
            return normalize_decision_packet(block.get("text"), state)

    raise AIProviderError("Anthropic response did not contain a usable action.")


def safe_number(value: Any, default: float = 0.0) -> float:
    if isinstance(value, bool):
        return float(value)
    if isinstance(value, (int, float)):
        return float(value)
    if isinstance(value, str):
        try:
            return float(value)
        except ValueError:
            return default
    return default


def fallback_action(state: dict[str, Any]) -> str:
    self_state = state.get("self", {})
    opponent_state = state.get("opponent", {})
    distance = state.get("distance", {})
    signed_gap = safe_number(distance.get("signed"), 0.0)
    horizontal_gap = safe_number(distance.get("horizontal"), abs(signed_gap))
    move_toward = "advance"
    can_attack = bool(self_state.get("canAttack"))
    grounded = bool(self_state.get("grounded"))
    opponent_attacking = bool(opponent_state.get("attacking"))
    attacks = state.get("attacks", {})
    attack_range = safe_number(attacks.get("attackRange", attacks.get("punchRange")), 5.18)
    min_spacing = safe_number(state.get("arena", {}).get("minSpacing"), 4.3)
    too_close = horizontal_gap < min_spacing + 0.18
    rhythm = int(safe_number(state.get("timeSeconds"), 0.0) * 10) % 5
    recently_blocking = bool(self_state.get("blocking")) or bool(opponent_state.get("blocking"))

    if grounded and opponent_attacking and horizontal_gap <= attack_range + 0.35:
        if can_attack and horizontal_gap <= attack_range and rhythm in {2, 3, 4}:
            return "attack"
        return "block"

    if too_close:
        if grounded and opponent_attacking:
            return "block"
        if can_attack:
            return "attack"
        return "idle"

    if can_attack and horizontal_gap <= attack_range:
        if horizontal_gap < min_spacing + 0.55 and recently_blocking and grounded and rhythm == 1:
            return "block"
        return "attack"

    return move_toward


def choose_action(provider: str, state: dict[str, Any]) -> tuple[dict[str, Any], str, str]:
    profile = CONTROLLERS[provider]
    api_key = os.getenv(profile.api_key_env, "").strip()

    if TEST_MODE:
        return normalize_decision_packet(fallback_action(state), state), "fallback", "Test mode disables live API calls"

    if not api_key:
        return normalize_decision_packet(fallback_action(state), state), "fallback", f"Missing {profile.api_key_env}; using local fallback"

    if provider == "openai":
        return request_openai_action(profile, api_key, state), "live", "OpenAI action received"

    if provider == "anthropic":
        return request_anthropic_action(profile, api_key, state), "live", "Claude action received"

    raise AIProviderError(f"Unsupported provider: {provider}")


def fight_history_path() -> Path:
    configured = os.getenv("FIGHT_HISTORY_PATH", "").strip()
    return Path(configured).expanduser() if configured else DEFAULT_FIGHT_HISTORY_PATH


def ensure_history_store() -> Path:
    path = fight_history_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    if not path.exists():
        payload = {
            "timezone": "America/New_York",
            "updatedAtEt": None,
            "fightCount": 0,
            "fights": [],
        }
        path.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    return path


def read_history_store() -> dict[str, Any]:
    path = ensure_history_store()
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError:
        payload = {}

    if not isinstance(payload, dict):
        payload = {}

    fights = payload.get("fights")
    if not isinstance(fights, list):
        fights = []

    return {
        "timezone": "America/New_York",
        "updatedAtEt": payload.get("updatedAtEt"),
        "fightCount": int(payload.get("fightCount") or len(fights)),
        "fights": fights,
    }


def write_history_store(payload: dict[str, Any]) -> Path:
    path = ensure_history_store()
    temp_path = path.with_suffix(f"{path.suffix}.tmp")
    temp_path.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    temp_path.replace(path)
    return path


def format_et_datetime(value: datetime) -> str:
    return value.astimezone(ET_ZONE).strftime("%Y-%m-%d %I:%M:%S %p %Z")


def safe_float(value: Any, default: float = 0.0) -> float:
    if isinstance(value, bool):
        return float(value)
    if isinstance(value, (int, float)):
        return float(value)
    if isinstance(value, str):
        try:
            return float(value)
        except ValueError:
            return default
    return default


def controller_history_entry(profile: ControllerProfile) -> dict[str, Any]:
    public = controller_public_config(profile)
    return {
        "fighterId": public["id"],
        "provider": public["provider"],
        "label": public["label"],
        "displayName": public["displayName"],
        "model": public["model"],
        "reasoning": public["reasoning"],
        "reasoningEffort": public["reasoningEffort"],
        "configured": public["configured"],
    }


def build_fight_record(payload: dict[str, Any]) -> dict[str, Any]:
    winner_id = str(payload.get("winnerId", "")).strip()
    if winner_id not in {"p1", "p2"}:
        raise ValueError("winnerId must be either 'p1' or 'p2'.")

    duration_seconds = max(0.0, round(safe_float(payload.get("durationSeconds"), 0.0), 3))
    ended_epoch_ms = safe_float(payload.get("endedAtEpochMs"), 0.0)
    if ended_epoch_ms <= 0:
        ended_at = datetime.now(tz=ET_ZONE)
    else:
        ended_at = datetime.fromtimestamp(ended_epoch_ms / 1000, tz=ET_ZONE)

    started_epoch_ms = safe_float(payload.get("startedAtEpochMs"), 0.0)
    if started_epoch_ms > 0:
        started_at = datetime.fromtimestamp(started_epoch_ms / 1000, tz=ET_ZONE)
    else:
        started_at = ended_at - timedelta(seconds=duration_seconds)

    fighters = {
        "p1": controller_history_entry(CONTROLLERS["openai"]),
        "p2": controller_history_entry(CONTROLLERS["anthropic"]),
    }
    winner = fighters[winner_id]
    read_stats_payload = payload.get("readStats")
    read_stats: dict[str, dict[str, Any]] = {}
    if isinstance(read_stats_payload, dict):
        for fighter_id in ("p1", "p2"):
            stats = read_stats_payload.get(fighter_id)
            if not isinstance(stats, dict):
                continue
            total = max(0, int(safe_float(stats.get("total"), 0)))
            correct = max(0, min(total, int(safe_float(stats.get("correct"), 0))))
            accuracy = round(correct / total, 3) if total else None
            read_stats[fighter_id] = {
                "correct": correct,
                "total": total,
                "accuracy": accuracy,
            }

    return {
        "fightNumber": 0,
        "fightDateTimeEt": format_et_datetime(ended_at),
        "fightStartedEt": format_et_datetime(started_at),
        "fightFinishedEt": format_et_datetime(ended_at),
        "durationSeconds": duration_seconds,
        "winnerId": winner_id,
        "winner": {
            "fighterId": winner["fighterId"],
            "provider": winner["provider"],
            "label": winner["label"],
            "displayName": winner["displayName"],
            "model": winner["model"],
            "reasoning": winner["reasoning"],
            "reasoningEffort": winner["reasoningEffort"],
        },
        "fighters": fighters,
        "readStats": read_stats,
    }


def append_fight_record(payload: dict[str, Any]) -> dict[str, Any]:
    history = read_history_store()
    fight_record = build_fight_record(payload)
    fight_record["fightNumber"] = len(history["fights"]) + 1
    history["fights"].append(fight_record)
    history["fightCount"] = len(history["fights"])
    history["updatedAtEt"] = fight_record["fightFinishedEt"]
    path = write_history_store(history)
    return {
        "historyPath": str(path),
        "fightRecord": fight_record,
        "fightCount": history["fightCount"],
    }


@app.get("/")
def index():
    config = build_client_config()
    return render_template(
        "index.html",
        asset_version=ASSET_VERSION,
        app_config=config,
        matchup_title=build_matchup_title(config),
    )


@app.get("/health")
def health():
    config = build_client_config()
    return jsonify(
        {
            "status": "ok",
            "testMode": TEST_MODE,
            "controllers": {
                fighter["provider"]: {
                    "model": fighter["model"],
                    "configured": fighter["configured"],
                }
                for fighter in config["fighters"]
            },
            "fallbackEnabled": config["fallbackEnabled"],
            "localFallbackActive": config["localFallbackActive"],
        }
    )


@app.post("/api/ai-action")
def ai_action():
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify({"error": "Expected a JSON body."}), 400

    provider = str(payload.get("provider", "")).strip().lower()
    state = payload.get("state")

    if provider not in CONTROLLERS:
        return jsonify({"error": "Unknown AI provider."}), 400

    if not isinstance(state, dict):
        return jsonify({"error": "Missing game state."}), 400

    start_time = time.perf_counter()
    try:
        decision, source, note = choose_action(provider, state)
    except AIProviderError as exc:
        decision = normalize_decision_packet(fallback_action(state), state)
        source = "fallback"
        note = str(exc)

    elapsed_ms = int((time.perf_counter() - start_time) * 1000)
    profile = CONTROLLERS[provider]
    print(
        f"[ai-action] provider={provider} model={current_model(profile)} source={source} "
        f"action={decision['action']} intent={decision['intent']} latencyMs={elapsed_ms}",
        flush=True,
    )

    return jsonify(
        {
            "provider": provider,
            "label": profile.label,
            "model": current_model(profile),
            **decision,
            "source": source,
            "note": note,
            "latencyMs": elapsed_ms,
        }
    )


@app.post("/api/fight-report")
def fight_report():
    if TEST_MODE:
        return jsonify({"error": "Fight history saving is disabled in test mode."}), 409

    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify({"error": "Expected a JSON body."}), 400

    try:
        saved = append_fight_record(payload)
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400

    return jsonify(
        {
            "status": "saved",
            **saved,
        }
    )


@app.get("/vendor/three/<path:filename>")
def serve_three(filename: str):
    return send_from_directory(str(THREE_ROOT), filename)


if __name__ == "__main__":
    if TEST_MODE:
        print(format_test_opening_summary())
    else:
        ensure_history_store()
    port = CLI_PORT or int(os.getenv("PORT", "5050"))
    debug = os.getenv("FLASK_DEBUG", "").strip() in {"1", "true", "yes", "on"}
    app.run(debug=debug, use_reloader=debug, port=port, threaded=True)
