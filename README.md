# Maximus

A real-time Roman arena duel in Three.js and Flask. Watch it [on desktop](maximus-enhanced-desktop.png) or [in portrait](maximus-enhanced-mobile.png).

![Two gladiators fighting in the Maximus arena](maximus-enhanced-desktop.png)

## Run a local duel

Use Python 3.10+, Node 22+ and a WebGL 2 browser. Run from the repository root.

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
npm ci
.venv/bin/python app.py -test --port 5098
```

Open [127.0.0.1:5098](http://127.0.0.1:5098/). In `-test` mode the opening sequence and the subsequent combat decisions run in the browser. Model keys are ignored and fight history stays untouched. All assets, including the Three.js modules, are local. No cloud GPU is required to play.

- Click the speaker to enable the crowd and spatial combat effects. The browser remembers the setting.
- Press **C** to cycle Director, Ringside, Wide, Stands and Close-up. Stands moves through the front rows. Close-up frames the fighters and tracks the leading helmet on narrow screens. Drag to orbit, Shift-drag or move two fingers together to pan, and scroll or pinch to zoom. Press **Esc** to return from free camera to Director.
- Director automatically replays a finishing blow from a second angle. Click **Skip** or press **Esc** to return to the result. Other camera modes and reduced-motion settings bypass the replay.
- Press **H** to hide or restore the interface. Tapping the arena also brings it back.
- Use **Decisions** to see executed actions, their source, stamina, balance and grip. Live orders include a short public plan and provider latency. The circular arrow restarts the duel and the crowd button boosts the spectators' reactions.

## Live controllers

For live matches, add `OPENAI_API_KEY` and/or `ANTHROPIC_API_KEY` to the local `.env` file at the project root. If the file is missing, copy `.env.example` to `.env` first. Start `.venv/bin/python app.py` and visit [127.0.0.1:5050](http://127.0.0.1:5050/). Live provider requests can incur costs. A fighter without a configured key uses local tactics. The title distinguishes local, mixed and live duels.

OpenAI starts on the left and Anthropic on the right. The browser sends both controllers a snapshot of the same simulation tick. It releases their decisions together when both replies are available and the minimum interval has elapsed. The defaults are 450 ms between starts and a shared five-second deadline. A missing, invalid or late reply selects a local plan for that fighter. Restart, knockout and hiding the tab cancel the outstanding pair. Canceling a browser request cannot cancel work already accepted by a provider. A completed normal match is saved to `FIGHT_HISTORY_PATH`, by default `data/fight_history.json`.

The [tactical controller](static/tactics.js) accepts 39 orders. A plan carries one action, a desired range and one optional follow-up. For example, `feint_high` with `when: guarded` and `then: thrust_low` can exploit a raised shield without a second request. The condition can also preempt an uncommitted move. The next accepted plan supersedes unused orders. There are no forced exchanges. A pair of passive controllers can choose to wait. Memory resets at the start of each fight and summarizes the opponent’s last 12 executed actions, including the last six outcomes and their ages.

| Order | Choices |
| --- | --- |
| Sword | attack, thrust_high, thrust_low, thrust_arm, quick_jab, lunge, slash_high, slash_body, slash_low, slash_arm, overhead, guard_break |
| Counter and deception | riposte, counter_cut, counter_low, feint_high, feint_low |
| Shield | block, guard_high, guard_low, guard_inside, guard_outside, parry_left, parry_right |
| Footwork | advance, retreat, circle_left, circle_right, angle_left, angle_right, dodge_left, dodge_right, backstep, duck, left, right |
| Recovery | recover, regrip, idle |

### Compare API response times

Run `.venv/bin/python scripts/benchmark_models.py` for an offline check. Add `--live` to send up to 45 billable requests, including premium tiers. Use `--provider openai` or `--provider anthropic` to limit the test to one provider. The benchmark runs independently of the game and leaves its model choices unchanged.

Each of five rounds shuffles the test order and gives every model the same combat snapshot. Luna and Terra use standard and Fast processing with reasoning off. Sol uses low effort on standard, Fast and Ultrafast. Haiku and Sonnet 5.5 use standard processing with up-front thinking off. A request counts only if it returns a complete, valid order at the requested tier before the game deadline. Compare success counts first, then median latency and the number of replies inside the decision interval. With five rounds, the reported 90th percentile is the slowest valid reply. Individual timings and failure categories are saved to `output/model-latency-*.json`.

## Simulation

- The browser advances combat in 1/120-second ticks. A seeded random stream handles sparring and simultaneous contact ties. Display frames handle hair, clothing, audio and presentation. Identical seeds and tick-stamped inputs reproduce combat on the same runtime. Provider response times and visual effects can vary.
- The [contact solver](static/contact.js) sweeps the posed blade across moving body capsules and a curved shield surface. A thrust commits to a world position during delivery. The guard can intercept it, a step can evade it and a blocked blade rebounds from the surface normal. The body uses collision proxies. The shield uses the base panel curve, excluding small decorative details and dents.
- Stamina pays for actions, balance controls stability and grip changes impact power. Head injuries extend stun, body injuries affect recovery, leg injuries reduce speed and arm injuries weaken grip and slow delivery. Blood marks, equipment damage and bent joints follow the replay. The pool appears on landing and clears at restart.

## Renderer and motion

- The [fighters](static/fighter-art.js) have different builds, skinned elbows and knees, breathing and load-driven muscle shapes. The [surface shaders](static/fighter-condition.js) approximate light scattering and add moving sweat, dust and bruises. Shields retain up to three localized dents and cuts per round. One tooled belt carries sixteen spring-driven leather strips over a double layer of pleated linen. A vertex shader fits the folds and strips around the moving thighs, including during replay. A second set of texture coordinates preserves the scale of skin pores, linen threads, hammered metal and leather grain. Vertex colors carry ray-baked shading in creases and under straps.
- Each [horsehair crest](static/horsehair.js) uses 1,430 independent fibers on desktop or 720 in compact mode. Head acceleration, gravity and gusts bend the anchored strands and trailing tips. The shader uses the local fiber tangent for the highlights. Replays store four signed bytes per strand per sample.
- The [combat rig](static/combat-rig.js) retimes two [100STYLE motion captures](static/assets/fighters/MOTION.md) for idle and crouched locomotion. It plants the feet and adjusts the hips for each step. Three [Ajian Motion examples](static/assets/fighters/MOTION.md) add planted weight shifts, backward steps and recovery after contact. Three [CMU swordplay takes](static/assets/fighters/MOTION.md#swordplay) drive the cuts. The solver handles thrusts, adjusts the grip for moving targets and tests both blade spans for a bind. On return to idle or locomotion, a pose search matches the loop phase to current joint rotations and vertical travel.
- The [arena](static/colosseum.js) combines 19 rows and 52 bays of [modeled stonework](static/cavea.js) with a projected empty gallery. All 5,457 [spectators](static/crowd.js) are solid animated meshes. During combat each instance uses 64 triangles with fixed buffers. A single frustum test per seating sector skips off-camera rows. Only the Stands camera loads the six [closer models](static/citizen.js), their face textures and a local shadow pass. Each spectator [chooses reactions](static/audience-motion.js) on a separate clock with a favorite fighter and time to recover. The GPU interpolates a single cue per seat across camera changes. Everyone rises at victory. Supporters of the winner respond sooner and salute more often. The [art direction study](docs/art-direction.md) includes the ImageGen references and material sources.
- The [sand bed](static/sand-bed.js) keeps a height field for the entire round. A sole lowers the surface under pressure and raises the rim. A sliding heel sweeps a groove through it. The ground, fighters and shadows use different triangle densities according to the view.
- WebGL 2 draws the scene with a Cycles lighting probe. When a hardware WebGPU adapter is available, a [compute shader](static/ground-rays.js) traces 16 rays per ground sample against 24 posed limb and body capsules for additional occlusion and reflected color. The baked light and shadow maps remain available without WebGPU.
- On desktop HDR devices, [temporal antialiasing](static/temporal.js) reprojects prior samples, rejects changes in depth and clips the old color to the local neighborhood and reduces accumulation along fast-moving sword edges. Compact devices use spatial filtering. The [lens](static/lens.js) adds depth of field, highlight scatter and tone mapping. Set `SCENE_QUALITY_PRESET=cinematic` for a higher pixel budget and 4096-pixel desktop shadow map.
- A bounded [replay buffer](static/replay.js) records the last exchange in 3D, including joint orientations, cloth, muscle weights, equipment wear and particles. Playback leaves decisions, health and scoring unchanged.
- [Web Audio](static/arena-audio.js) loads three local banks on demand. Codex Sound supplied 26 combat takes, three deflections, four breaths, four heartbeat samples, a wordless chant, crowd ambience and a knockout cheer. Stereo placement, stone reflections, heartbeat tempo and breathing respond to the match. Force changes the layering and pitch of impacts. Exhaustion can trigger breathing at full health.

## Verification

```sh
npm run verify
npm run check:audience
npm run check:tactics
# With the local -test server running on port 5098
npm run check:motion
npm run check:windows
npm run check:visual
```

The checks use Playwright Core with Chrome on macOS or a Playwright Chromium installation elsewhere (`npx playwright-core install chromium`). The browser checks require test mode and block external requests and API traffic. The window check simulates out-of-order provider replies in the browser and checks the conditional follow-up and stale replies. The motion check advances real poses at 30, 60 and 120 Hz and compares seeded combat at those rates and 144 Hz. It measures planted toe slip, knee alignment and flexion, pelvis motion and the return to guard after a fast reversal. See the [leg proportions and movement study](docs/art-direction.md#leg-proportions-and-movement). The visual check drives the controls, follows an unmodified match through knockout, instant replay and restart, and captures desktop and touch layouts in `output/visual-check/`. It reports frame times on the machine running the test.

## Asset production

The game ships with its runtime assets. `npm run assets` rebuilds only the shared glTF rig and clips. To rebuild the eagle, run `blender -b --factory-startup -P scripts/aquila.py`.

To rebake the environment light on an OptiX host, run `node scripts/probe.mjs` at the project root, then `blender -b --factory-startup --python-exit-code 1 -P probe.py` inside `output/refine/light`. Copy both `baked/imperial.hdr` and `baked/seats.bin` to `static/assets/arena/`. The supplied 1024 × 512 HDR panorama used 512 Cycles samples with up to six bounces and the seating plan used 192 samples per light meter on a Voyager RTX PRO 6000 Blackwell. Append `-- --preview` to the Blender command for a quick low-resolution CPU check.

The [contact bake](scripts/materials/contact.cu) traces 1,024 directions at each vertex of the two builds of each fighter. It tests local triangles on either side of each surface. The browser reads one byte per vertex and applies it during setup. For a topology change, run `node scripts/materials/contact.mjs`, run `python3 contact.py` in the staged `output/refine/contact` folder on a CUDA host with PyTorch, NVRTC and Pillow, then run `node scripts/materials/contact.mjs --pack` at the project root with the resulting `baked/visibility.bin` and `baked/shapes.json` in the staged folder.

The [material bake](scripts/materials/forge.py) builds albedo, normal and roughness atlases at two resolutions. It takes the original square skin, cloth and leather ImageGen swatches, kept outside the runtime as `output/refine/sources/{skin,cloth,leather}.png`, plus the bronze quadrant of the shipped base atlas. With Sharp available, run `node scripts/materials/pack.mjs --stage`, then `python3 forge.py` under `output/refine/bake` on a CUDA host with PyTorch. Run `node scripts/materials/pack.mjs` at the project root to pack the resulting files. The game loads only the matching resolution.

The [CUDA kernel](scripts/sand/quartz.cu) evaluates 256 × 256 two-triangle cells per texel for a 4096 × 4096 sand tile. It integrates 2,199,023,255,552 microscopic triangles into diffuse light, surface slope and specular response. The [bake measurements](scripts/sand/quartz.json) describe one offline RTX PRO 6000 run. The WebGL renderer samples a filtered 2048² data texture and draws the ground, stones, footprints and impact effects in real time.

To reproduce the sand on a CUDA host with PyTorch, NVRTC and Pillow, run `python3 bake.py` from `scripts/sand`. Then from the project root run `npm install --no-save sharp` and `node scripts/sand/pack.mjs`. The high-resolution intermediate can stay in the authoring workspace.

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
