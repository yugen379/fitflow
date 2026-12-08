# Fitty hi-res source art — prompts

Why: the in-app Fitty is cut from a 512x512 image (rendered 420x460), so it can never look "copy-pasted sharp".
Animation polish cannot add detail that the source does not have. Fix = new source art at >= 2048 px tall.

## Rules for every image
- ONE character only, full body, centred, front view, arms slightly out, nothing cropped.
- Plain pure-white background (#FFFFFF), no floor, no shadow, no text, no frame, no UI.
- Keep ribbons and crystal shards, but do NOT let them reach the image edge.
- Same face, armour and proportions as the approved Fitty (dark faceted armour, glowing eyes, chest X-core).
- Output 2048x2048 or larger, PNG if possible.

## Prompt (swap the colour per tier)
"Full-body hero render of the FitFlow mascot Fitty: sleek dark faceted armour, glowing {COLOUR} eyes, glowing {COLOUR} X-shaped chest core,
translucent {COLOUR} energy ribbons swirling around both arms and legs, floating {COLOUR} crystal shards, hovering pose, arms slightly out,
front view, ultra detailed, crisp edges, soft rim light, isolated on a pure white background, no shadow, no text, 2048x2048."

COLOUR per tier: green (day 1-6) / red-orange (day 7) / cyan (day 14) / purple + gold (day 30+).
Also one image each for LOW (dim, slumped head) and EXHAUSTED (kneeling, almost no glow).

## Optional (best result): layered parts
Ask for the same character as separate parts on white: head, torso, upper arm, forearm+hand, leg, ribbons, shards.
Layered parts let the app animate real arm waves and ribbon motion (see src/components/fitty/slice-layers.py).
