# Colosseum art direction

The [lighting and staging study](art-direction.jpg) is a design reference. The duel is rendered live. The arena uses original built-in ImageGen artwork mapped to a curved tier profile, animated crowds, and real-time geometry for the floor, debris, weapons and gladiators. The [fighter atlas prompts](../scripts/fighter-art-prompts.md) document the material and shield sources.

## Anatomy and equipment

The [anatomy study](anatomy-study.webp) compares the slope from the neck to the shoulder in guard and under load. The rig keeps the shoulder joint inside that contour and lets the elbow drop behind the shield. The chest and upper arm share a shading transition as the deltoid turns. The biceps band sits below the widest part of the muscle.

The [horsehair and armor study](armor-study.webp) guides how the hair breaks into swept locks, loose tips and individual flyaways. The bronze shows contrasting worn edges and darker recesses. The lower right study sets the width of the single leather belt, the shape of the wreath medallion and the overlap between the clipped leather strips and the two woven hems. The game animates and lights the strands and fittings in 3D. Both studies are ImageGen references.

### Leg proportions and movement

The [ImageGen movement study](leg-study.webp) shows an athlete in a neutral pose, a lunge and a push-off. The standing front view gives approximate proportions from the shoe sole to the top of the head. The game uses the sole to the inside crown of the helmet, excluding the outer shell and horsehair. The measurements below use a straight leg. The game bends the knees in guard.

| Landmark above the floor | Study | Earlier rig | Revised rig |
| --- | ---: | ---: | ---: |
| Hip | 54% | 49.0% | 54.0% |
| Knee | 31% | 25.6% | 29.4% |
| Ankle | 8% | 2.7% | 5.6% |

The reference places its ankle marker high on a running shoe. The rig pivots lower, inside the heel cuff of the flat sandal. The revised shoulder-to-grip distance is 29.8% of stature. At rest the unarmored thigh, knee, calf and ankle taper measure about 10.1%, 5.9%, 6.9% and 3.4% of stature across. The quadriceps widen high on the outside and taper toward the inner knee. The lower belt follows the abdominal wall. The linen and leather hang close at rest and lift over each leg as it advances.

The ankle skin blends onto the foot as the heel lifts. The kneecap slides with flexion, while the quadriceps tense under load. The combat rig measures leg reach from both bones and the sole offset, then lowers the pelvis as weight transfers to the leading foot. The [motion checks](../scripts/verify_motion.mjs) measure both builds and track planted toe slip, knee alignment, reach and combat contacts.

<details>
<summary>Built-in ImageGen prompt</summary>

Create an educational character-rigging reference sheet for animators, in the style of a sports biomechanics textbook illustration. Wide landscape sheet of four full-body views of the same adult male athletic training mannequin wearing a solid slate-blue long-sleeved running suit with full length track tights and lightweight flat shoes, on a gray studio floor with a subtle grid. White circular markers on the outside of hips, knees and ankles and a narrow seam line down the side of each trouser leg. All four figures rendered as simple matte 3D sculptures with accurate human sports anatomy, same height and scale. Show the shape and taper of thigh, kneecap, calf and ankle through the sportswear. First standing neutral front view. Second standing neutral profile. Third facing right in a fencing lunge, weight on front leg and long back leg, both shoes on floor. Fourth in three quarter view pushing off rear toes to step forward, heel lifting, knees bent. Show every figure head to toe. Full opaque sports uniform. No props, no labels, no lettering. Soft raking sidelight, accurate ground shadows.

</details>

## Framing and lighting

Cinematic art direction REFERENCE still for an original Roman gladiatorial duel in the immense, fully intact Flavian Amphitheater. Live action costume drama on 65mm anamorphic film, photo-real on-set naturalism. Wide 16:9 composition, clean, no text or graphics, no UI. Low intimate ringside view from shin height looking slightly up, sees both fighters from crest to sandals, their bodies fill 75% frame height. Two muscular adult gladiators face each other in profile ready to fight, balanced grounded broad agile stance on gritty ochre arena sand. Both are fully equipped with ancient bronze gladiator helmets, ornate visors with many small round grill holes hide their faces, one vivid garnet red arched horsehair crest on left, other deep indigo crest on right. Their costumes are minimal sleeveless leather gladiator chest harnesses over bronze toned skin, intricate aged leather thigh-length pteruges armored skirts over tunics, engraved bronze greaves, layered wrist wraps, sandals, crimson and cobalt cloth accents. Round engraved bronze buckler on left character and curved rectangular dark navy Roman scutum with brass wings on right, short straight swords. They are poised with their gladii touching. The immense intact curved travertine and marble arches, cheering thousands, sumptuous imperial balcony in center, crimson and gold eagle standards and cream canvas velarium sails with countless little rigging lines backlit above. Warm, powerful low afternoon sun glinting from high left as rim light and slightly from behind, casting long shadows towards right foreground, patches of sweeping deep shadow on stands and sand. Warm dust rolling off feet, dust glints floating in air. Cool contrast in shadows, sun-bleached palette, shallow depth isolating the figures, very detailed tactile scratched metal, regal deep red and bronze against pale sky. Raw, grounded historical realism with an epic sense of proportion. Original anonymous subjects. No logos, no modern elements, no blood.

## Architectural plate

ImageGen supplied a cylindrical panoramic reference of the Flavian amphitheater. A second pass cleared the tiers, imperial box and arcades of spectators and their shadows. The [empty architectural plate](../static/assets/arena/flavian-empty.webp) sits behind the modeled stairways. [Travertine relief](../scripts/travertine.py) provides small-scale surface variation.

## Arena floor

Generate a high resolution square photometric PBR scanned surface, directly orthographic TOP DOWN over distressed tan fine powdery sand on the floor of a Roman combat arena. It is a flat seamless TILEABLE diffuse albedo texture, edge to edge covering 4 by 4 meters of real ground. Fine light ochre sandy dust, desaturated golden tawny brown hue, lots of distressed scuffs in different directions, dragged long curved scrape grooves, worn disturbed dirt patches, varying grain, clusters of irregular tiny pale and grey pea-sized stones, tiny bright mineral flecks, barely visible overlapping broken irregular sandal impressions. A few faint sandy shallow ridges. Should be subtly nonuniform, incredibly realistic small details. Dry, rough, tactile. Color is natural light warm buff across image, NO dunes or beach or water ripples, no brick, no horizon, no rocks larger than a small pebble, no grass, no borders, no writing or logos, absolutely no large features, birds eye flat even neutral light no cast shadows, no sun gradient. Looks like real macro ground photography scanned to create high end terrestrial videogame texture.

## Spectators

The audience uses 3D geometry at all distances. Each tunic, head and pair of limbs has depth and turns with the body. The Stands camera loads six higher-resolution builds with an ImageGen [diffuse texture for facial features](../static/assets/arena/portraits.webp). UVs follow the eyes and mouth of each head. The regular duel draws the same seating plan with a shared low-resolution model.

## Fighter materials

The [costume studies](../scripts/fighter-art-prompts.md) guide geometry, crest shape, color, straps and shield relief. Extra ImageGen swatches show a 14 cm field of sun-exposed skin, 18 cm of worn linen and 24 cm of scuffed hide. The game maps the swatches independently of the larger dye patterns. The final repeat sizes are 14 cm for skin, 41 cm for linen and 30 cm for hide. The larger cloth repeat keeps the weave visible at fighting distance. The CUDA bake calculates surface slopes, roughness and occlusion from these swatches.
