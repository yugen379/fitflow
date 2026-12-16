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
- `node acting/actproof.cjs` (job 3, judge G round 1) : per judged reaction, by forward kinematics (`acting/fk.cjs`):
  eye acting (a held happy lid, a wide beat, a real blink, a pupil dart before the head turn), no frozen tail (every 0.25 s of
  the last 1.5 s moves, a nod + an arm gesture to the viewer, arms settled to rest through an overshoot), hands never over the
  torso or on the helmet, the star noticed within 0.15 s (rank looks up), no two reactions in the same pose at 0.25 s.
  Control: the job-2 scene (c4a9bd3) fails 37 of 65.

Job 3 re-acting (2026-12-17): `node acting/act3.cjs` rewrote the source lines of the five judged reactions ONCE (it refuses a
second run); `node acting/heads.cjs` (earlier head turns), then the build; `node acting/startoss.cjs && bash acting/apply.sh
chest` keys the chest star (scoop, toss, catch) from where his hands are in the built scene. `acting/make/wsheet.sh` takes
FR= (sheet label rate: 4 for the judge's 0.25 s steps).

New head angles (step2-A's turnaround, ~15 deg apart): put each image on the 320x400 head canvas of `tools/head_seq.cjs`
(helmet top y 8, eye line 180 px below, neck x 160, transparent), save it under `art/headseq/`, then
`node acting/headviews.cjs add <yaw> <pitch> art/headseq/<file>.webp` for a new angle, or
`node acting/headviews.cjs replace s16 art/headseq/<file>.webp` for real art at an angle the set has (s16 = +15, s20 = +30,
s24 = +45, s08 = -15, s04 = -30, s00 = -45). `node acting/heads.cjs` then sweeps through every view (neighbours further than one
step apart cross-fade), `node acting/headsproof.cjs`, then the build. A PATH target past +-45 deg is step 12 + yaw / 3.75.
- `node acting/ftmeasure.cjs scene.rml --before <old scene.rml> --min 2` : forearm/chest overlap lag, shard overshoot+settle.
- `node acting/smooth.cjs --gate` : 60 fps FK of head/lenses/chest (jerk, pops), >= 4 in-betweens and eased keys on every
  pose change, head turns <= 2 angle steps a frame over >= 6 frames with 6-frame cross-fades.
