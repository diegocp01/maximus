"""Measure a complete Maximus order. Only --live can contact providers."""
from __future__ import annotations

import argparse
import json
import math
import os
import random
import statistics
import subprocess
import sys
import time
from collections import Counter
from dataclasses import dataclass
from pathlib import Path
from urllib.error import HTTPError, URLError

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import app


@dataclass(frozen=True)
class Case:
    provider: str
    model: str
    tier: str


CASES = [
    Case("openai", model, tier)
    for model in ("gpt-6-luna", "gpt-6.1-terra", "gpt-6.2-sol")
    for tier in ("standard", "fast", "ultrafast")
    if tier != "ultrafast" or model == "gpt-6.2-sol"
] + [Case("anthropic", f"claude-{family}-5-5", "standard") for family in ("haiku", "sonnet")]


def snapshots():
    return json.loads(subprocess.check_output(
        ["node", "scripts/benchmark_states.mjs"], cwd=ROOT, env={"PATH": os.environ["PATH"]},
    ))


def request_for(case, state, key):
    if case.provider == "openai":
        effort = "low" if case.model == "gpt-6.2-sol" else "none"
        body = app.openai_action_payload(case.model, state, effort)
        body["service_tier"] = "default" if case.tier == "standard" else case.tier
        return app.OPENAI_URL, {"Authorization": f"Bearer {key}"}, body
    body = app.anthropic_action_payload(case.model, state)
    body["service_tier"] = "standard_only"
    return app.ANTHROPIC_URL, {"x-api-key": key, "anthropic-version": "2023-06-01"}, body


def valid_order(packet):
    # Check the raw response before the game's normalizer can fill in defaults.
    fields = app.ACTION_SCHEMA["properties"]
    if not isinstance(packet, dict) or packet.keys() != fields.keys():
        return False
    for name, spec in fields.items():
        value = packet[name]
        if "enum" in spec:
            if value not in spec["enum"]:
                return False
        elif spec["type"] == "number":
            if type(value) not in (int, float) or not spec["minimum"] <= value <= spec["maximum"]:
                return False
        elif not isinstance(value, str) or not value.strip() or len(value) > spec["maxLength"]:
            return False
    return True


def check_response(case, response, state):
    model = response.get("model", "")
    if not isinstance(model, str) or not (model == case.model or model.startswith(case.model + "-")):
        return "unexpected model"
    if case.provider == "openai":
        tier = response.get("service_tier")
        if response.get("status") != "completed":
            return "incomplete"
        raw = app.extract_openai_text(response)
    else:
        tier = response.get("usage", {}).get("service_tier")
        if response.get("stop_reason") != "end_turn":
            return "incomplete"
        raw = "".join(b["text"] for b in response["content"] if b.get("type") == "text")
    actual = {"default": "standard", "priority": "fast"}.get(tier, tier)
    if actual != case.tier:
        return f"served {actual}" if actual in ("standard", "fast", "ultrafast") else "unverified tier"
    packet = json.loads(raw)
    if not valid_order(packet):
        return "invalid order"
    app.normalize_decision_packet(packet, state)
    return "ok"


def trial(case, state, key, deadline):
    start = time.perf_counter()
    try:
        result = app.post_json(*request_for(case, state, key))
        status = check_response(case, result, state)
    except app.AIProviderError as exc:
        cause = exc.__cause__
        if isinstance(cause, HTTPError):
            status = f"HTTP {cause.code}"
        elif isinstance(cause, TimeoutError) or isinstance(getattr(cause, "reason", None), TimeoutError):
            status = "timeout"
        else:
            status = "connection error" if isinstance(cause, (URLError, OSError)) else "invalid response"
    except (ValueError, KeyError, TypeError, AttributeError):
        status = "invalid response"
    ms = (time.perf_counter() - start) * 1000
    if status == "ok" and ms >= deadline:
        status = "late"
    return {"ms": round(ms, 2), "status": status}


def run(keys, states, rounds, deadline):
    rng = random.Random(120)
    cases = [c for c in CASES if c.provider in keys]
    samples = {c: [] for c in cases}
    stopped = set()
    for i in range(rounds):
        rng.shuffle(cases)
        for case in cases:
            if case in stopped:
                continue
            sample = trial(case, states[i % len(states)], keys[case.provider], deadline)
            samples[case].append(sample)
            status = sample["status"]
            print(f"{i+1:2}  {case.model:18} {case.tier:10} {sample['ms']:7.0f} ms  {status}", flush=True)
            if status in {"HTTP 401", "HTTP 402", "HTTP 429", "connection error"}:
                stopped.update(c for c in cases if c.provider == case.provider)
            elif status in {"HTTP 400", "HTTP 403", "HTTP 404", "HTTP 422", "unexpected model"}:
                stopped.add(case)
    return samples


def report(samples, rounds, deadline, interval):
    rows = []
    for case, attempts in samples.items():
        times = sorted(t["ms"] for t in attempts if t["status"] == "ok")
        rows.append({
            "model": case.model, "tier": case.tier, "valid": len(times),
            "within_interval": sum(t <= interval for t in times),
            "median_ms": round(statistics.median(times), 2) if times else None,
            "p90_ms": times[math.ceil(0.90 * len(times)) - 1] if times else None,
            "errors": dict(Counter(t["status"] for t in attempts if t["status"] != "ok")),
            "samples": attempts,
        })
    rows.sort(key=lambda r: (-r["valid"], r["median_ms"] or math.inf))
    return {"rounds": rounds, "deadline_ms": deadline, "interval_ms": interval, "results": rows}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--live", action="store_true", help="Send billable requests, including premium tiers")
    parser.add_argument("--rounds", type=int, choices=range(1, 21), default=5)
    parser.add_argument("--provider", choices=tuple(app.CONTROLLERS))
    args = parser.parse_args()
    keys = {}
    for name, profile in app.CONTROLLERS.items():
        if args.provider and args.provider != name:
            continue
        key = os.getenv(profile.api_key_env, "").strip()
        if key and not key.startswith("your_"):
            keys[name] = key
        else:
            print(f"Missing {profile.api_key_env} in {app.ENV_FILE} or the environment")
    states = snapshots()
    if not args.live:
        for case in CASES:
            if not args.provider or case.provider == args.provider:
                for state in states:
                    request_for(case, state, "dry-run")
                print(case.model, case.tier)
        print(f"Dry run with {len(states)} game states. No requests sent.")
        return 0
    if not keys:
        print("No keys configured. No requests sent.")
        return 2
    config = app.build_client_config()
    deadline, interval = config["decisionTimeoutMs"], config["decisionIntervalMs"]
    samples = run(keys, states, args.rounds, deadline)
    data = report(samples, args.rounds, deadline, interval)
    path = ROOT / "output" / f"model-latency-{time.time_ns()}.json"
    path.parent.mkdir(exist_ok=True)
    path.write_text(json.dumps(data, indent=2) + "\n")
    print(f"\nModel              Tier       Valid   <={interval}ms    Median ms   P90 ms")
    for row in data["results"]:
        print(f"{row['model']:18} {row['tier']:10} {row['valid']:2}/{args.rounds:<3} "
              f"{row['within_interval']:6} {row['median_ms'] or '-':12} {row['p90_ms'] or '-':9}  "
              f"{row['errors'] or ''}")
    print(path)
    return 0 if any(r["valid"] for r in data["results"]) else 1


if __name__ == "__main__":
    sys.exit(main())
