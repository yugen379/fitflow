// The opening video, cut from the full 15 s film at its REAL speed (owner, 2027-01-01: no speed-up, he must fit, smooth).
// 0 to 6.1 s: he arrives, lands and stands with his whole body in the picture. Only the filmed band is kept, and its top
// and bottom melt into #04060A, so the app can fit it to any screen without a visible box.
import { spawnSync } from 'node:child_process';
const D = 'src/assets/fitty/', FADE = 56, H = 512;
const ff = (...a) => { const r = spawnSync('ffmpeg', ['-v', 'error', '-y', ...a], { encoding: 'utf8' }); if (r.status) throw new Error(r.stderr); };
const edge = `min(1\\,min(Y\\,${H - 1}-Y)/${FADE})`;
ff('-i', `${D}fitty-cinematic-9x16.mp4`, '-f', 'lavfi', '-i', `color=c=0x04060A:s=540x${H}:r=60`, '-f', 'lavfi', '-i', `color=c=black:s=540x${H}:r=60,format=gray,trim=end_frame=1,geq=lum='255*${edge}*${edge}*(3-2*${edge})',loop=-1:1`,
  '-filter_complex', `[0:v]crop=540:${H}:0:210,format=gbrp[v];[1:v]format=gbrp[b];[2:v]format=gbrp[m];[b][v][m]maskedmerge,format=yuv420p[o]`,
  '-map', '[o]', '-an', '-t', '6.1', '-c:v', 'libx264', '-profile:v', 'main', '-preset', 'slow', '-crf', '19', '-movflags', '+faststart', `${D}fitty-intro.mp4`);
ff('-i', `${D}fitty-intro.mp4`, '-frames:v', '1', '-quality', '88', `${D}fitty-intro-poster.webp`);
