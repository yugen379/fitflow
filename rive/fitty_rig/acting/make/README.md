# Fitty rig build (rive/fitty_rig), kept in the repo 2026-12-16 when the rig went into the app.

Run from `rive/fitty_rig` with Git Bash (the scripts `cd` to their own project, so any worktree works). Heavy runs (builds,
renders) go through `heavy.ps1` (AGENT_RULES).

- `bash acting/make/buildver.sh D` builds every reaction (feet -> body -> drag -> squash -> eyefix -> camera -> inbetween ->
  apply), the poke (feet -> drag -> squash -> eyefix -> inbetween -> apply), runs `rive . --verify` and `rive inspect`,
  publishes, and writes `public/animations/demo/fitty_rig_D.riv`.
- The app's live Fitty plays `public/animations/fitty_live.riv`: copy the D build over it after the owner approves a change
  (demo first, CLAUDE.md s5). `public/animations/fitty_rig.riv` (win screens) is a separate, older build; do not overwrite it.
- `bash acting/rebuild.sh` restores the committed round-19 keys and re-runs variants -> heads -> visor first.
  `node acting/heads.cjs` rewrites the head-turn keys of all 10 reactions (run it after rebuild.sh).
- `SKIP=1 OUT=name bash acting/make/wsheet.sh <reaction>` renders a contact sheet (S= output dir, FF= ffmpeg path;
  T0= start, DT= step, N= frames, W= width for a fine strip).

Proofs (text only, read the built scene.rml; each was shown to FAIL on a control, 2026-12-17):

- `node acting/eyeproof.cjs` : both eyes / pupils equal every frame, ONE swell that fits the socket (acting/socketfit.cjs
  measures the socket opening from scene.rml), rest restored, glow lifted symmetrically; idle / celebrate / hype eyes equal and
  inside the socket; every check is made at every blink value of the Ambient loop; the swell still shows under every mood
  (it rides on the eye slots 19:4-19:7, the moods key the lens).
- `node acting/headsproof.cjs` : head turns never see-through, at most two views at once, <= 7.5 deg a frame.

New head angles (step2-A's turnaround, ~15 deg apart): put each image on the 320x400 head canvas of `tools/head_seq.cjs`
(helmet top y 8, eye line 180 px below, neck x 160, transparent), save it under `art/headseq/`, then
`node acting/headviews.cjs add <yaw> <pitch> art/headseq/<file>.webp` for a new angle, or
`node acting/headviews.cjs replace s16 art/headseq/<file>.webp` for real art at an angle the set has (s16 = +15, s20 = +30,
s24 = +45, s08 = -15, s04 = -30, s00 = -45). `node acting/heads.cjs` then sweeps through every view (neighbours further than one
step apart cross-fade), `node acting/headsproof.cjs`, then the build. A PATH target past +-45 deg is step 12 + yaw / 3.75.
- `node acting/ftmeasure.cjs scene.rml --before <old scene.rml> --min 2` : forearm/chest overlap lag, shard overshoot+settle.
- `node acting/smooth.cjs --gate` : 60 fps FK of head/lenses/chest (jerk, pops), >= 4 in-betweens and eased keys on every
  pose change, head turns <= 2 angle steps a frame over >= 6 frames with 6-frame cross-fades.
