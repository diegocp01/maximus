# Maximus

Roman Colosseum duel demo built with Flask and Three.js, now running as an AI-versus-AI arena match.

## Updating AI Academy

Make game changes here. AI Academy serves a snapshot under `apps/gladiator`.
After merging a Maximus PR, run these commands from a Maximus checkout on `main`
with the website on a fresh branch from its own `main`.

```bash
git pull --ff-only origin main
python3 scripts/sync_academy.py /path/to/gptaiacademy_com
python3 scripts/sync_academy.py /path/to/gptaiacademy_com --check
```

Review the website diff, run the Gladiator mount tests, then submit the website
PR with the printed Maximus commit ID. The command never pushes or deploys.
The website owns its Flask mount and bundled Three.js files. When upgrading
Three.js, refresh that bundle too. Local settings and match history stay separate.

## Quick Start

### 1. Create and activate a Python virtual environment

```bash
python3 -m venv .venv
source .venv/bin/activate
```

### 2. Install Python dependencies

```bash
python3 -m pip install --upgrade pip
python3 -m pip install -r requirements.txt
```

### 3. Install frontend dependencies

```bash
npm install
```

### 4. Optional: fill in `.env`

The app is recordable without API keys: missing-key fighters automatically use the local fallback controller. Add real API keys only when you want live model decisions. The app reads `the local `.env` file` on startup.

```bash
cp .env.example .env
```

```dotenv
OPENAI_API_KEY=your_openai_key_here
OPENAI_MODEL=gpt-5-nano
OPENAI_REASONING_EFFORT=none
ANTHROPIC_API_KEY=your_anthropic_key_here
ANTHROPIC_MODEL=claude-haiku-4-5-20251001
AI_DECISION_INTERVAL_MS=450
AI_REQUEST_TIMEOUT_SEC=18
FIGHT_HISTORY_PATH=data/fight_history.json
SCENE_QUALITY_PRESET=balanced
```

### 5. Run the app

```bash
python app.py
```

### 6. Open it locally

Visit [http://127.0.0.1:5050](http://127.0.0.1:5050)

## Test Mode

Run a local emulated fight without API keys:

```bash
python3 app.py -test
```

Test mode plays the scripted opening and allows local fallback movement so the visuals can be checked without paid API calls. Normal mode also falls back locally when keys are missing, so a no-key screen recording still produces a complete duel.

## How The Match Works

- The browser renders the Colosseum and fight animation with Three.js.
- Flask keeps the API keys on the server and calls OpenAI for the left gladiator and Anthropic for the right gladiator.
- The default live setup is tuned for lower latency: `gpt-5-nano` vs `claude-haiku-4-5-20251001`, with OpenAI reasoning disabled by default.
- Each model only receives compact text state, not images.
- The state includes each fighter's position, spacing, health, grounded state, attack cooldown, and current attack.
- Allowed actions are `left`, `right`, `attack`, `block`, and `idle`.
- `attack` is a sword strike. If the defender has their shield up and facing the strike, the block prevents health damage.
- In normal mode, a missing API key uses the local fallback controller so that fighter keeps moving, blocking, attacking, and reacting.

## Development Checks

Regenerate the local fighter/arena assets and syntax-check the renderer:

```bash
npm run verify
```

Run only the asset pipeline:

```bash
npm run assets
```

### Automated visual check (no API cost)

`scripts/visual_check.mjs` drives a full test-mode fight in headless Chromium with GPU rendering and saves screenshots (opening, strike, hit, KO slow-mo, winner overlay, auto-restart) to `output/visual-check/`, while asserting 60fps and zero console errors. One-time setup:

```bash
npm i --no-save playwright playwright-core
npx playwright install chromium
```

Then, with `python3 app.py -test --port 5098` running:

```bash
npm run check:visual          # defaults to port 5098
```

## Visual & Simulation Features

- Anatomically modeled gladiators: sculpted steel cuirass (lorica musculata) with bronze trim and shoulder straps, procedural skin on limbs (mottle, sweat-sheen roughness), articulated shoulder→elbow→wrist arms with finger-gripped gladius, Murmillo galea with brim, eye grilles, and arched horsehair crest, manica armor bands, pteruges, balteus, greaves with strapped sandals, curved scutum / domed parmula. The second fighter is mirrored so both duel sword-side forward.
- Hand-keyed combat animation set on the GLTF rig: guard-stance idle with breathing and weight shifts, two-step advance with knee flexion and ankle roll, hip-led sword thrust with anticipation and follow-through, braced shield block, stagger-and-topple KO collapse, plus a procedural overlay that keeps each fighter's eyes locked on the opponent.
- ACES-tonemapped HDR pipeline with bloom, soft shadows, and environment reflections on armor.
- Atmospheric sky shader with sun disc, drifting procedural clouds, horizon haze, and distance fog, plus volumetric light shafts.
- Procedurally generated tileable PBR textures (no external assets): 1024px arena sand with raked furrows, damp basins, trampled blotches, grain glints, and embedded grit/quartz pebbles; running-bond masonry with recessed mortar joints and rain streaks; brushed/tarnished metal — each with Sobel-derived normal maps and roughness maps.
- Crowd with instanced hair caps, varied skin and tunic dyes, seated lower rows, and shaded far-tier spectator cards.
- Coherent arena wind: a shared gust model drives every cloth (velarium sails, banners, imperial canopy, gate drapes, fighter capes) with pinned-edge cloth response — traveling waves toward the free hem, gust billow, and corner curl. Fighter capes also react to their own movement speed.
- Physically simulated impact particles: golden sparks that bounce and skitter across the sand, blood droplets with gravity that stain the sand where they land, and dark grit debris with restitution that kicks up dust puffs on landing.
- Gust-coupled ambient dust convection and volumetric light-shaft flicker.
- Cinematic grade pass after tone mapping: animated film grain (shadow-weighted), photographic vignette, subtle lens chromatic aberration, and a gentle filmic S-curve.
- Combat feel: hit-stop, KO slow-motion with camera orbit, hurt flash, floating damage popups (`-9`, `BLOCKED`, `MISS`, `K.O.!`), handheld camera sway and FOV punch-in on impacts.
- Arena audio: a procedural WebAudio engine (crowd ambience, clashes, thuds, swings, and a KO roar — no asset files) layered with recorded samples for the crowd bed/roar and steel-on-steel blocks, falling back to synthesis when a clip can't load. A 🔊 toggle in the arena corner enables/disables all sound and remembers the choice; audio only starts after the first interaction (browser autoplay policy).
- HUD: Cinzel/Inter typography, delayed-damage ghost health bars, low-health pulse, FIGHT intro flash, and a cinematic winner overlay.
- Live-source indicator: each fighter's model line shows `• live` while real API decisions drive it, flips to a pulsing red `API DOWN, local fallback driving` (with a red panel border) the moment a call fails, and recovers automatically when live calls resume. Test mode shows `test mode, no API calls`; a missing key shows `LOCAL FALLBACK, no API key`.
- `SCENE_QUALITY_PRESET` supports `balanced` (default, locked to 60fps) and `cinematic` (denser crowd/dust, stronger bloom, plus half-resolution GTAO ambient occlusion — expect ~45fps on integrated GPUs).

## Notes

- The Flask server defaults to port `5050`.
- The app serves local Three.js files from `node_modules`, so `npm install` is required.
- The spectator HUD is intentionally minimal: Player A/OpenAI health and Player B/Claude health only.
- In normal mode, every completed fight is appended to [data/fight_history.json](/Users/diegocabezas_macbook_m1/Downloads/code_projects_mac/maximus/data/fight_history.json) with ET timestamps, model metadata, reasoning info, winner, and duration.
- If you want Flask auto-reload while developing, run:

```bash
FLASK_DEBUG=1 python3 app.py
```


