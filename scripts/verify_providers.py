"""Exercise both structured response adapters without making network requests."""
import json
import io
import subprocess
import sys
from contextlib import redirect_stdout
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root))
sys.argv.append("-test")
import app
import benchmark_models as bench

client = app.app.test_client()
actions = json.loads(subprocess.check_output(
    ["node", "--input-type=module", "-e",
     'import {moves} from "./static/tactics.js"; console.log(JSON.stringify(Object.keys(moves)))'],
    cwd=root,
))
assert list(app.ALLOWED_ACTIONS) == actions
state = {"opponent": {"lastAction":"guard_high"}, "memory":{"recent":[["guard_high","blocked",.4]]}}
decision = {"action":"feint_high", "when":"guarded", "then":"thrust_low", "intent":"punish",
            "predictedOpponentAction":"guard_high", "predictionConfidence":.83,
            "targetRange":4.7, "publicNote":"Draw the shield high."}
with patch.object(app, "urlopen", side_effect=AssertionError("Network forbidden")):
    for action in actions:
        assert app.normalize_decision_packet(dict(decision, action=action),state)["action"] == action
    invalid = app.normalize_decision_packet(dict(decision, when="unexpected", then="unexpected"),state)
    assert (invalid["when"], invalid["then"]) == ("none","idle")
    for name, adapter, result in [
        ("openai",app.request_openai_action,{"output_text":json.dumps(decision)}),
        ("anthropic",app.request_anthropic_action,{"content":[{"type":"tool_use","input":decision}]}),
    ]:
        with patch.object(app,"post_json",return_value=result) as post, \
             patch.object(app,"current_model",return_value=app.CONTROLLERS[name].default_model):
            assert adapter(app.CONTROLLERS[name],"fixture",state) == decision
            request = post.call_args.kwargs["payload"]
            schema = request["text"]["format"]["schema"] if name=="openai" else request["tools"][0]["input_schema"]
            assert set(decision) == set(schema["required"]) == set(schema["properties"])
            assert "memory" in json.dumps(request)
            assert request.get("max_tokens",request.get("max_output_tokens")) >= 200
        response = client.post("/api/ai-action",json={"provider":name,"state":state})
        assert response.json["source"] == "fallback"
print("Both provider adapters, all actions, trigger sanitization and offline routing passed.")

states = bench.snapshots()
assert len(states) == 5 and len(set(bench.CASES)) == 9
assert {c.model for c in bench.CASES if c.tier == "ultrafast"} == {"gpt-6.2-sol"}
assert not bench.valid_order({"action": "block"})
for change in ({"predictionConfidence": True}, {"targetRange": 15}, {"publicNote": " "},
               {"action": "unknown"}, {"then": "bad"}, {"unexpected": "field"}):
    assert not bench.valid_order({**decision, **change})

def fixture(url, headers, payload):
    text = json.dumps(decision)
    if url == app.OPENAI_URL:
        assert payload["reasoning"]["effort"] == ("low" if payload["model"] == "gpt-6.2-sol" else "none")
        return {"model": payload["model"], "status": "completed", "output_text": text,
                "service_tier": payload["service_tier"]}
    assert url == app.ANTHROPIC_URL and "tool_choice" not in payload
    assert payload["service_tier"] == "standard_only"
    assert payload["thinking"]["type"] == ("disabled" if "haiku" in payload["model"] else "between_tools")
    schema = payload["output_config"]["format"]["schema"]
    assert "maximum" not in schema["properties"]["targetRange"]
    return {"model": payload["model"], "stop_reason": "end_turn", "usage": {"service_tier": "standard"},
            "content": [{"type": "text", "text": text}]}

keys = dict.fromkeys(app.CONTROLLERS, "secret-fixture")
output = io.StringIO()
with redirect_stdout(output), patch.object(app, "urlopen", side_effect=AssertionError("Network forbidden")):
    with patch.object(app, "post_json", side_effect=fixture) as post:
        samples = bench.run(keys, states, 5, 5000)
        assert post.call_count == 45
        assert all(r["valid"] == 5 for r in bench.report(samples, 5, 5000, 450)["results"])
        fast = next(c for c in bench.CASES if c.tier == "fast")
        response = fixture(*bench.request_for(fast, state, "fixture"))
        assert bench.check_response(fast, dict(response, service_tier="default"), state) == "served standard"
        assert bench.check_response(fast, dict(response, status="incomplete"), state) == "incomplete"
        assert bench.check_response(fast, dict(response, model="other"), state) == "unexpected model"
        with patch.object(bench.time, "perf_counter", side_effect=[0, 5.1]):
            assert bench.trial(fast, state, "fixture", 5000)["status"] == "late"
    def rejected(request, **kwargs):
        raise HTTPError(request.full_url, 401, "unauthorized", {}, io.BytesIO(b"secret-fixture"))
    with patch.object(app, "urlopen", side_effect=rejected) as post:
        samples = bench.run(keys, states, 5, 5000)
        assert post.call_count == 2
        report = bench.report(samples, 5, 5000, 450)
        assert all(r["median_ms"] is None for r in report["results"])
        assert "HTTP 401" in json.dumps(report)
assert "secret-fixture" not in output.getvalue() + json.dumps(report)
print("All nine speed configurations, timing, rejected keys and strict order checks passed offline.")
