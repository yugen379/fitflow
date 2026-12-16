# Fitty rig build (rive/fitty_rig), kept in the repo 2026-12-16 when the rig went into the app.

Run from `rive/fitty_rig` with Git Bash:

- `bash acting/make/buildver.sh D` builds every reaction (feet -> body -> drag -> eyefix -> camera -> apply), the poke,
  runs `rive . --verify` and `rive inspect`, publishes, and writes `public/animations/demo/fitty_rig_D.riv`.
- The app's live Fitty plays `public/animations/fitty_live.riv`: copy the D build over it after the owner approves a change
  (demo first, CLAUDE.md s5). `public/animations/fitty_rig.riv` (win screens) is a separate, older build; do not overwrite it.
- `bash acting/rebuild.sh` restores the committed round-19 keys and re-runs variants -> heads -> visor first.
- `SKIP=1 OUT=name bash acting/make/wsheet.sh <reaction>` renders a contact sheet (S= output dir, FF= ffmpeg path).