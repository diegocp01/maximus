# Motion credits

The [100STYLE Dataset](https://www.ianxmason.com/100style/) by Ian Mason, Sebastian Starke and Taku Komura is distributed under [Creative Commons Attribution 4.0 International](https://creativecommons.org/licenses/by/4.0/). The authors published the original recordings on [Zenodo](https://zenodo.org/records/8127870).

Maximus uses two open motion clips from Voyager's mannequin motion library, version 1.

* `vy.motion.idle-relaxed@1` uses frames 869–1065 of `Neutral_ID.bvh`.
* `vy.motion.crouch-walk-100style@1` uses frames 666 through 740 of `Crouched_FW.bvh`.

Voyager excerpted the recordings, retargeted them to its humanoid.v1 mannequin and resampled them at 24 Hz. It separated the root trajectory and corrected contact and seat height on the crouch walk. Maximus combines the captured spine joints, measures neck motion in chest space, removes rest offsets and travel drift, and quantizes movement into `motion.js`. During play the game mirrors and retimes the movement to fit each fighter's steps and layers it with procedural foot placement, shield and sword control. The game ships the adapted motion data under the same license.

## Regenerate the adapted data

The game runs from the checked-in file. To rebuild it with Voyager CLI and the project's Node dependencies, run these commands at the repository root.

```sh
voyager cloud motions add vy.motion.idle-relaxed@1 vy.motion.crouch-walk-100style@1 --project output/combat/source
node scripts/retarget_motion.mjs
```

## Swordplay

The cuts use [CMU Graphics Lab Motion Capture Database](https://mocap.cs.cmu.edu/) subject 02, swordplay trials 07, 08 and 09, collected with support from NSF grant 0196217. The [Metrixel CMU collection](https://huggingface.co/datasets/EntVista/metrixel-cmu-mocap-clean) supplied the cleaned 120 Hz BVH files. These are separate from 100STYLE and carry [CMU's terms](https://mocap.cs.cmu.edu/). The game includes adapted movements. Do not resell the captured data.

| Trial | Frames, zero-based | Contact frame |
| --- | ---: | ---: |
| 02_07 | 55–195 | 144 |
| 02_08 | 145–264 | 212 |
| 02_09 | 190–294 | 242 |

The retargeter measures the right hand and elbow relative to the shoulder, rotates each take into the direction of the strike, and extracts torso lean, shoulder twist and hip rise. It resamples the windup and recovery separately. At runtime, the rig blends these curves with the shield arm, planted feet and geometric constraints on the blade. Thrust and parry trajectories are procedural.

To regenerate the curves, save the three BVHs for the trials above in `output/combat/cmu/` as `02_07.bvh`, `02_08.bvh` and `02_09.bvh`. Run `node scripts/retarget_sword.mjs` from the project root.

## Ajian Motion

The [Ajian Motion 6.5 library](https://github.com/Ajian-Motion/ajian-motion/tree/f2fcfedcf6abe4a17a82ee0635134a606dac328e) supplies three generated movement examples and a portable joint schema. Copyright (c) 2026 Ajian Motion contributors. The [upstream notice](https://github.com/Ajian-Motion/ajian-motion/blob/f2fcfedcf6abe4a17a82ee0635134a606dac328e/NOTICE.md) covers this standalone data under the [MIT license](AJIAN-LICENSE.txt). No Ajian character or engine is included.

| Source example | Source frames, zero-based | Use in Maximus |
| --- | --- | --- |
| 40 · Standing weight shift (`move/shift`) | 0–468, every sixth frame | Transfer the load between planted feet while the fighter watches the opponent. |
| 26 · Step back (`back`) | 15–47 and 49–81, every second frame | Retarget each ankle's lift and braking path over the game's retreat distance. |
| 53 · Recover balance (`regain/CatchFromRush14`) | 60–110, every second frame | Scale the hip dip and upper-body counterrotation to a hit, shield catch or blade parry. |

The converter reads local rotations in joint order, combines the spine and chest, combines the neck and head, and uses the portable rest offsets for ankle positions. It removes net movement for the catch to preserve the game's knockback and blends the weight shift across the loop boundary. During play, the rig samples the resulting `ajian.js` curves alongside the captured breathing and swordplay. Only the swing foot follows the retreat trajectory. Planted feet and weapon contact remain constrained by the rig.

To rebuild, run the following from the repository root. Network access is needed only to retrieve the four source JSON files.

```sh
base="https://raw.githubusercontent.com/Ajian-Motion/ajian-motion/f2fcfedcf6abe4a17a82ee0635134a606dac328e"
mkdir -p output/combat/ajian
for path in rig.json examples/back.json examples/expanded/relaxed-shift.json examples/expanded/balance-step.json
do
  curl -fsSL "$base/$path" -o "output/combat/ajian/${path##*/}"
done
node scripts/retarget_ajian.mjs
```
