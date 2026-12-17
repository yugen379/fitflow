// act3.cjs (job 3, 2026-12-17): re-acts the five judged reactions from judge G's round-1 fix list
// (judge_panel/round_1*/VERDICT_ACTING.md): Fitty 3 vs Duo 8. Run ONCE on the committed .k files, then the normal build chain
// (buildver.sh D: feet -> body -> drag -> squash -> eyefix -> camera -> inbetween -> apply). It writes the SOURCE lines each pass
// of that chain reads (#arm for the jumping reactions, the live arm lines otherwise, #drag0 for the helmet tilt), and drops the
// derived notes (#ovl-*) so drag.cjs re-derives its overlap from the new keys. Refuses to run twice ('#act3' marker).
//  1 EYES   per beat, on the lids and pupils (the lens size belongs to eyefix.cjs): a dart toward the star 6 frames before the
//           head turns (pupils slide, both eyes the same way), wide on notice (pupils show, lids pulled open), a happy arc on
//           every cheer (bottom lid up to half the lens), real blinks (both lids meet, 7 frames)
//  2 ENDS   no frozen tail: every reaction ends on a gesture to the viewer (nod + thumbs-up / point / fist-bump / open palms),
//           then an overshoot settle back to the rest pose by frame ~285, then breathing (spine + head drift) to 300
//  3 HANDS  no hands over the torso or on the helmet: the badge chest clasp, the workout head clutch and the cross punch go
//  4 JUMP   (body.cjs / feet.cjs / squash.cjs): symmetric arms, swing back in the crouch, fling, tuck, trail, drop
//  5 NOTICE the star is noticed within 0.1-0.15 s (eyes + body by frame 24-27, head turn starts by ~28); rank looks UP
//  6 GAGS   each reaction its own opening beat and its own gag (streak hero fist pump, chest scoop-toss-catch, rank point up then
//           point at you, badge bow then open-arms thanks, workout two-step then a fist-bump to you)
// Side tilts: the body lean (1:2 rotation, a pivot at the soles) is kept small; the tilt is carried by the spine (8:2/8:3, a
// pivot at the hips) and a hip shift (1:2 x), so weight moves through the hips instead of the ankles.
const fs = require('fs');
const BASE = ['streak', 'chest', 'rank', 'badge', 'workout'];
const JUMPS = ['streak'];   // job 5: the one jump left; body.cjs rewrites their arm lines from '#arm' copies
const fx = v => (+v).toFixed(4).replace(/\.?0+$/, '').replace(/^-0$/, '0') || '0';
// arm poses, right-arm values [shoulder 8:10, elbow 8:11]; the left arm mirrors (2pi - a, -b) unless keyed on its own
const P = {
  rest: [2.6516, -0.0205], perk: [2.55, 0.45], low: [2.75, 0.3], startle: [2.2, -1.0], wide: [1.9, 0.2], cheer: [2.15, -1.3], cheerO: [2.05, -1.45], pointV: [1.9, -0.9], pointVO: [1.82, -1.0],   // job 5 (judge G r3: no T/A-pose resets): perk keeps the arms in, startle = hands up, cheer = fists up by the chest open: [1.95, -0.35],
  vup: [0.55, -0.25], fistup: [0.8, -1.1], fistup2: [0.75, -0.85], // job 4: thumbs-up raised beside the face (2-bone solve from the shoulder at the chest's hold): elbow out to the side at
  // shoulder height, forearm upright; the hand bone turns ~90 deg (handR in the spec) so the thumb picture stands upright
  thumb: [2.003, -2.134], thumbO: [2.06, -2.22], point: [1.45, 0.1],
  pointO: [1.35, 0.2], pointup: [0.25, -0.05], guard: [1.15, -1.45], guard2: [1.1, -1.3], jab: [1.45, -0.6], jabO: [1.4, -0.55],   // job 5 (TPOSE): punches land with a bent elbow, not a straight arm out
 
  hips: [2.4, 0.95], hipsO: [2.34, 1.05], wave: [1.35, -1.0], waveO: [1.4, -0.7], relax: [2.3, -0.35], relaxO: [2.2, -0.45],   // job 4 pride: knuckles on the hip bones, elbows out (hands stay off the torso)
  openO: [1.82, -0.48], back: [2.85, 0.1], catch: [0.75, -0.55], scoop: [2.1, 0.55], scoop2: [2.2, 0.7], toss: [0.4, -0.1],
  bowhang: [2.8, 0.15], thanks: [2.0, -0.5], thanksO: [1.88, -0.62], ready: [1.9, 0.1], pump: [1.6, -1.9], pumpO: [1.7, -2.05],
  bump: [1.5, -0.2], bumpO: [1.38, -0.1], hipL: [2.45, 1.3], flex: [1.55, -1.55], flexO: [1.45, -1.75],
};
const pose = p => (typeof p === 'string' ? P[p] : p);
// '!' in a spec means 'arrive with an overshoot': the interpolator sits on the key the move starts from (keys2xml / Rive)
const arrive = keys => keys.map(([f, p, s = ''], i) => [f, p, s === '!' ? '' : (keys[i + 1] && keys[i + 1][2] === '!' ? '!' : s)]);
const armR = keys0 => { const keys = arrive(keys0); return [0, 1].map(j => keys.map(([f, p, s = '']) => `${f}:${fx(pose(p)[j])}${s}`).join(' ')); };
const armL = keys0 => { const keys = arrive(keys0); return [0, 1].map(j => keys.map(([f, p, s = '']) => { const v = pose(p)[j]; return `${f}:${fx(j ? -v : 6.2832 - v)}${s}`; }).join(' ')); };
const line = (id, prop, keys) => `${id} ${prop} ` + keys.filter((k, i) => !keys[i + 1] || keys[i + 1][0] !== k[0]).map(([f, v, s = '']) => `${f}:${fx(v)}${s}`).join(' ');
// hand pictures: [frame, kind] -> opacity lines of the 6 pictures + the glow of that hand (glow only with the open hand)
const HANDS = { R: { open: '16:30', fist: '16:1', point: '16:2', palm: '16:3', thumb: '16:4', grip: '16:5', glow: '1:44' },
                L: { open: '16:10', fist: '16:11', point: '16:12', palm: '16:13', thumb: '16:14', grip: '16:15', glow: '1:45' } };
const hands = (side, sched) => {
  const H = HANDS[side], kinds = ['open', 'fist', 'point', 'palm', 'thumb', 'grip'], out = [];
  for (const k of kinds) {
    const keys = [[0, sched[0][1] === k ? 1 : 0]];
    for (let i = 1; i < sched.length; i++) {
      const [f, kind] = sched[i], was = sched[i - 1][1];
      if (was === kind) continue;
      if (k === was) keys.push([f, 1], [f + 2, 0]); else if (k === kind) keys.push([f, 0], [f + 2, 1]);
    }
    keys.push([300, keys[keys.length - 1][1]]); out.push(line(H[k], 'opacity', keys));
    if (k === 'open') out.push(line(H.glow, 'opacity', keys.map(([f, v]) => [f, v * 0.55])));
  }
  return out;
};
// eyes: lids and pupils. lidt rest -25 (open), lidb rest 46; happy = lidb 17; wide = lidt -27 lidb 48 + pupils 0.6;
// blink = lidt 14 + lidb 16 (the lids meet): 5 frames down, held 2, 5 up (0.2 s; smooth.cjs wants >= 5 frames a move)
const EYE = { open: [-25, 46], wide: [-27, 48], happy: [-25, 9],   // job 5 (Claude judge r3: happy must read as a SHAPE at 180 px): the bottom lid rises higher, an upper crescent (was 17; 2 dimmed the beat below the eyelight gate)
  squeeze: [-12, 17], blink: [14, 16], focus: [-8, 40] };
const eyes = beats => {   // beats: [frame, lid state, pupil scale, top-lid tilt]
  const t = [], b = [], p = [], r = [];
  for (const [f, st, pu = 0, tilt = 0] of beats) { t.push([f, EYE[st][0]]); b.push([f, EYE[st][1]]); p.push([f, pu]); r.push([f, tilt]); }
  return [line('E', 'lidt', t), line('E', 'lidb', b), line('E', 'pup', p), line('E', 'lidtr', r)];
};
const blinkAt = f => [[f - 5, 'open'], [f, 'blink'], [f + 2, 'blink'], [f + 7, 'open']];
// pupil dart: dx/dy in lens units, both pupils the same way on screen (the right eye's slot is mirrored: x flips)
const darts = keys => [line('7:56', 'x', keys.map(([f, dx]) => [f, 1 + dx])), line('7:66', 'x', keys.map(([f, dx]) => [f, 1 - dx])),
  line('7:56', 'y', keys.map(([f, , dy = 0]) => [f, 1 + dy])), line('7:66', 'y', keys.map(([f, , dy = 0]) => [f, 1 + dy]))];
// tail breathing: spine and head drift (small, slow), from 'from' to 300
const breathe = (from, spine) => ({ spine: [[from + 10, spine * 0.4], [from + 25, -spine * 0.3], [300, 0]] });
const nod = (fs0, base = 12) => fs0.flatMap(f => [[f, base], [f + 9, base - 6], [f + 18, base + 1], [f + 26, base]]);

const A = {
  // a_01: the star appears top-left; noticed at once (dart 22, wide 24, head turns 28), the left arm reaches for it, the star
  // flies into him (arms flick wide), he crouches with arms swung back, leaps (symmetric fling, fists at the apex = the hero
  // leap), lands, raises the roof (fists well clear of the helmet), then one big 'yes!' fist pump to you, a nod, and settles
  streak: {
    flash: [[76, 90, 'wide'], [94, 126, 'happy'], [174, 236, 'happy'], [266, 288, 'happy']],
    R: [[0, 'rest'], [12, 'perk'], [26, 'low'], [60, 'low'], [84, 'cheer', '!'], [96, 'cheerO'], [172, 'fistup'], [184, 'cheer'], [196, 'fistup'],
      [208, 'vup'], [226, 'fistup'], [240, 'cheer'], [252, 'vup', '!'], [266, [0.62, -0.45]], [278, 'vup'], [300, 'vup']],   // job 5: ends on a held victory V (close-up: no blank stare)
    L: [[0, 'rest'], [12, 'perk'], [26, 'perk'], [44, [0.45, -0.1], '!'], [66, [0.45, -0.1]], [84, 'cheer', '!'], [96, 'cheerO'],
      [172, 'cheer'], [184, 'fistup'], [196, 'cheer'], [208, 'fistup'], [226, 'cheer'], [240, 'cheer'], [252, 'vup', '!'], [266, [0.62, -0.45]], [278, 'vup'], [300, 'vup']],
    jumpArms: true,
    sway: { x: [[0, 0], [26, 0], [48, -24], [66, -24], [88, 0], [172, 0], [186, 16], [200, -16], [214, 16], [228, 0], [300, 0]],
      rot: [[0, 0], [26, 0], [46, -0.04], [66, -0.04], [86, 0], [172, 0], [186, 0.05], [200, -0.05], [214, 0.05], [228, 0], [300, 0]],
      spine: [[0, 0], [10, -0.03], [24, 0.09], [44, -0.24], [66, -0.24], [86, 0.05], [172, 0], [186, 0.16], [200, -0.16], [214, 0.16], [228, 0],
        [240, -0.06], [256, 0.03], [270, 0], [282, 0.012], [292, -0.01], [300, 0]] },
    head: [[0, 1.5708], [10, 1.42], [22, 1.40], [42, 1.2958],   // job 8: the take, a 0.15 s snap toward the star top-left
    [66, 1.2958], [84, 1.5958], [172, 1.5708], [180, 1.6608], [190, 1.5458], [200, 1.6608],
      [210, 1.5458], [226, 1.5708], [244, 1.64], [262, 1.6], [280, 1.63], [300, 1.62]],   // job 5: a held head tilt to you
    nodx: [[0, 12], [10, 16], [30, 12], [96, 12], [104, 18], [130, 18], [142, 12], ...nod([222, 256]), [290, 12.6], [300, 12]],   // job 5: chin up through the leap
    eyes: [[0, 'open'], [20, 'open'], [24, 'wide', 0.6], [56, 'wide', 0.6], [66, 'open'], [78, 'wide', 0.7], [92, 'happy'], [124, 'happy'],
      [130, 'open'], [168, 'open'], [174, 'happy'], [236, 'happy'], ...blinkAt(255), [266, 'happy'], [286, 'happy'], [298, 'open']],
    dart: [[0, 0], [20, 0], [24, -5, -3], [60, -5, -3], [70, -3, -4], [96, -2, -5], [100, 0, -4], [132, 0, -4], [142, 0], [300, 0]],
    hands: { R: [[0, 'open'], [94, 'fist']], L: [[0, 'open'], [30, 'palm'], [72, 'open'], [94, 'fist']] },
    hero: { R: [[240, 1], [254, 1.2], [300, 1.2]], L: [[240, 1], [254, 1.2], [300, 1.2]] },
    // job 5 (judge G r3: "the jump fires after the star is gone"): the star hovers top-left until the leap and is caught at the apex
    starK: ['1:900 opacity 0:0 18:0 26:1 118:1 130:0 240:0', '1:900 x 0:-150 60:-150 80:-130 100:-90 118:0 240:0', '1:900 y 0:-540 60:-540 80:-560 100:-575 118:-600 130:-640 240:-640',
      '1:900 scaleX 0:0 18:0.4 26:1.2 34:1 118:1 130:2 240:2', '1:900 scaleY 0:0 18:0.4 26:1.2 34:1 118:1 130:2 240:2'],
  },
  // a_02: the star lands low on his right; he startles back, looks and leans down at once, scoops it, tosses it high, watches,
  // leaps and catches it at the top (the star rides his hands, then bursts), then a thumbs-up to you with a double nod
  // job 5 (lead: "chest: double-take, then a hop toward it, then the thumbs-up"): the star pops in low on his right; a 3/4 glance
  // at it (heads.cjs), back to you as if nothing happened, then the double-take SNAP (9 frames: chin up, head tips, lids wide,
  // recoil), a body compress, a small hop toward it (no jump: hips -14 px), scoops it (it bursts in his palm), the thumbs-up
  chest: {
    flash: [[50, 66, 'wide'], [118, 140, 'happy'], [236, 268, 'happy']],   // the live eyes are hidden 10-44 and 76-118 (3/4 views)
    R: [[0, 'rest'], [8, [2.35, 0.4]], [30, 'perk'], [46, [2.45, -1.45], '!'], [56, [2.45, -1.45]], [64, 'low'], [72, 'perk'], [84, 'scoop', '!'], [96, 'scoop2'],
      [108, 'catch'], [120, 'hips', '!'], [150, 'hipsO'], [180, 'hips'], [214, 'hipsO'], [226, 'low'], [238, 'thumb', '!'], [252, 'thumbO'], [266, 'thumb'], [300, 'thumb']],
    L: [[0, 'rest'], [8, [2.35, 0.4]], [30, 'perk'], [46, [2.45, -1.45], '!'], [56, [2.45, -1.45]], [64, 'low'], [72, 'perk'], [84, [2.45, 0.2]], [108, [2.3, 0.2]],
      [120, 'hips', '!'], [150, 'hipsO'], [180, 'hips'], [216, 'hipsO'], [238, [2.36, 1.2]], [300, [2.36, 1.2]]],   // hand on hip, elbow a little wider (HANDS: off the torso)
    sway: { x: [[0, 0], [40, 0], [48, -10], [58, -10], [76, 34], [100, 34], [124, 0], [300, 0]],
      rot: [[0, 0], [40, 0], [48, -0.03], [58, -0.03], [76, 0.05], [100, 0.05], [124, 0], [300, 0]],
      spine: [[0, 0], [10, -0.03], [30, 0], [46, -0.06], [58, -0.04], [64, 0.04], [76, 0.1], [100, 0.12], [114, -0.04], [126, 0], [186, 0], [198, 0.078],
        [210, -0.078], [222, 0.06], [236, 0], [250, 0.03], [262, 0], [280, 0.012], [292, -0.01], [300, 0]] },
    head: [[0, 1.5708], [10, 1.68], [24, 1.64], [40, 1.5708], [49, 1.66], [60, 1.65], [76, 1.63], [100, 1.64], [124, 1.5708], [146, 1.62], [168, 1.53], [190, 1.6408], [202, 1.4908],
      [214, 1.6508], [228, 1.5708], [250, 1.62], [270, 1.5708], [300, 1.5708]],
    nodx: [[0, 12], [10, 9], [24, 10], [40, 12], [49, 15], [60, 14], [70, 12], [90, 8], [104, 8], [118, 12], [132, 14], [146, 11], [160, 14], [174, 11], [188, 13], ...nod([212, 240, 266]), [296, 12.4], [300, 12]],
    eyes: [[0, 'open'], [10, 'focus'], [24, 'focus'], [40, 'open'], [46, 'wide', 0.75], [64, 'wide', 0.75], [72, 'open'], [118, 'happy'], [140, 'happy'],
      [150, 'open'], [210, 'open'], ...blinkAt(224), [232, 'happy'], [266, 'happy'], [280, 'open'], [300, 'open']],
    dart: [[0, 0], [8, 0], [12, 4, 3], [24, 4, 3], [34, 0], [44, 0], [48, 5, 4], [70, 5, 4], [84, 3, 5], [118, 0], [140, 3, 4], [156, 3, 4], [164, 0], [184, 0], [192, 3, 4], [204, 0], [300, 0]],
    hands: { R: [[0, 'open'], [46, 'palm'], [66, 'open'], [84, 'palm'], [114, 'fist'], [228, 'thumb']], L: [[0, 'open'], [46, 'palm'], [66, 'open'], [114, 'fist'], [226, 'open']] },
    handR: [[0, 0.0923], [84, 0.2], [100, 0.2], [112, 0.0923], [216, 0.0923], [236, 1.55], [300, 1.55]],
    hero: { R: [[226, 1], [240, 1.2], [300, 1.2]] },   // job 5: hero hand ~20% bigger on the thumbs-up
    // job 6 (lead): arms in 2.0-3.75 s (hands on the hips, elbows bent); head roll <= ~5 deg (~12 deg with the spine): no broken-neck roll
    // job 6 (eyelight MASK): the eyes' glance toward the low star (socket offset, old .k 3.2 / +2.8) is smaller, so the wide halo stays on the helmet
    eyesX: [[0, 0], [26, 0], [40, 1.2], [74, 1.2], [86, -0.8], [112, -0.8], [128, 0], [300, 0]],
    eyesY: [[0, -28.6], [26, -28.6], [40, -27.6], [74, -27.6], [86, -29.8], [112, -29.8], [128, -28.6], [300, -28.6]],
    baseY: '0:0 63:0 70:-14 77:0 240:0',
    sq: [[54, 1], [62, 0.92], [68, 1.08], [74, 1], [80, 0.94], [88, 1.02], [96, 1], [130, 0.98], [140, 1.01], [150, 0.98], [160, 1.01], [170, 0.98], [180, 1.01], [190, 1], [222, 1], [230, 0.95], [238, 1.03], [246, 1]],
    star: true,
  },
  // a_03: the star rises above his head: he looks UP at once (chin up, eyes up, pupils up) and points at it, throws both arms
  // up, hops with arms up, stands proud for a beat, scans, then points at you with a nod
  // job 5 (lead: "rank: catch the star and hold it up proudly, then hands on hips"): chin snaps up to the star (notice), points,
  // a body compress, the star drops into his raised right hand (he cushions it), he holds it up high with his left fist on his
  // hip, weight on one hip, a 3/4 look up at it (heads.cjs), it bursts, then both hands on hips, chest out, nod
  rank: {
    flash: [[8, 60, 'wide'], [76, 112, 'happy'], [242, 286, 'happy']],
    R: [[0, 'rest'], [12, 'perk'], [34, 'pointup', '!'], [54, 'pointup'], [62, [0.45, -0.4]], [72, 'pointup', '!'], [90, [0.32, -0.12]], [110, 'pointup'],
      [200, 'pointup'], [222, [1.7, -1.4]], [240, 'pointV', '!'], [300, 'pointV']],   // job 5: ends pointing at you (close-up: no hands-on-hips stare)
    L: [[0, 'rest'], [12, 'perk'], [34, [2.4, 0.3]], [60, [2.4, 0.3]], [76, 'hips', '!'], [90, 'hipsO'], [102, 'hips'], [300, 'hips']],
    sway: { x: [[0, 0], [50, 0], [62, -6], [78, 22], [200, 22], [214, 0], [226, 0], [242, -26], [262, -26], [276, 0], [300, 0]],
      rot: [[0, 0], [50, 0], [62, 0], [78, 0.035], [200, 0.035], [214, 0], [226, 0], [242, -0.03], [262, -0.03], [276, 0], [300, 0]],
      spine: [[0, 0], [10, 0.04], [24, 0.078], [50, 0], [60, -0.08], [78, 0.1], [96, 0.06], [200, 0.06], [214, 0], [226, -0.04], [242, -0.1],
        [262, -0.08], [276, 0.02], [288, -0.012], [300, 0]] },
    head: [[0, 1.5708], [30, 1.5708], [50, 1.5208], [78, 1.56], [100, 1.62], [116, 1.6], [150, 1.63], [200, 1.6], [214, 1.5708], [246, 1.6], [262, 1.68], [300, 1.66]],
    nodx: [[0, 12], [10, 17], [60, 17], [66, 14], [76, 19], [100, 20], [116, 19], [132, 20], [146, 19], [160, 20], [180, 19], [200, 20], [214, 12],   // job 8: chin up to the held star, back to you at 214
      ...nod([222, 262]), [294, 12.4], [300, 12]],
    eyesY: [[0, -28.6], [10, -35], [60, -35], [76, -34], [200, -34], [214, -28.6], [300, -28.6]],
    eyes: [[0, 'open'], [8, 'wide', 0.6], [60, 'wide', 0.6], [76, 'happy'], [112, 'happy'], [120, 'open'], [210, 'open'],
      [214, 'open'], [218, 'open', 0.5], ...blinkAt(242).map(b => [b[0], b[1], b[1] === 'open' ? 0.5 : 0]), [252, 'happy'], [286, 'happy'], [298, 'open']],
    dart: [[0, 0], [4, 0], [8, 0, -6], [60, 0, -6], [76, -2, -6], [200, -2, -6], [214, 0], [262, 0], [272, 0], [300, 0]],
    hands: { R: [[0, 'open'], [24, 'point'], [56, 'open'], [66, 'grip'], [204, 'open'], [232, 'point']], L: [[0, 'open'], [72, 'fist']] },
    hero: { R: [[56, 1], [68, 1.2], [200, 1.2], [214, 1], [232, 1], [246, 1.2], [300, 1.2]] },   // job 5: the hand holding the star up ~20% bigger
    baseY: '0:0 240:0',
    sq: [[48, 1], [58, 0.94], [66, 1.05], [74, 1], [90, 0.98], [100, 1.01], [110, 0.98], [120, 1.01], [130, 1], [150, 0.98], [160, 1.01], [170, 0.98], [180, 1.01], [190, 1], [220, 1], [230, 0.95], [240, 1.03], [250, 1]],
    bow: [[0, 1], [226, 1], [242, 1.06], [272, 1.06], [290, 1], [300, 1]],   // pride: chest out (the torso stands taller)
  },
  // a_04: the star appears top-right; noticed at once, he reaches for it, it flies into him and he opens his arms to take it,
  // bows (head down, eyes squeezed happy), rises into an open-armed thank-you (palms out, well clear of his body), nods to
  // you, and settles
  badge: {
    flash: [[92, 106, 'wide'], [112, 134, 'happy'], [176, 226, 'happy'], [252, 280, 'happy']],
    R: [[0, 'rest'], [12, 'perk'], [22, 'perk'], [44, [0.45, -0.05], '!'], [58, [0.62, -0.2]], [72, [0.4, 0.02]], [84, [0.55, -0.12]], [92, [0.45, -0.05]], [108, 'catch', '!'], [124, 'catch'], [140, 'bowhang'],
      [164, 'bowhang'], [186, 'wave', '!'], [200, 'waveO'], [214, 'wave'], [228, 'waveO'], [242, 'wave'], [256, 'waveO'], [270, 'wave'], [300, 'wave']],
    L: [[0, 'rest'], [12, 'perk'], [22, 'perk'], [44, [2.3, 0.25]], [64, [2.4, 0.1]], [80, [2.25, 0.35]], [92, [2.3, 0.25]], [108, 'catch', '!'], [124, 'catch'], [140, 'bowhang'],
      [164, 'bowhang'], [178, [2.2, 0.4]], [194, 'hips', '!'], [300, 'hips']],
    sway: { x: [[0, 0], [12, 8], [26, 8], [52, 28], [66, 34], [80, 22], [92, 28], [122, 0], [170, 0], [190, 12], [214, -6], [238, 12], [262, 0], [300, 0]],   // job 5: a side-to-side beat under the wave (judge: dead time 2.5-4.75 s)
      rot: [[0, 0], [26, 0], [48, 0.04], [92, 0.04], [114, 0], [190, 0], [204, 0.025], [218, -0.025], [230, 0], [300, 0]],
      spine: [[0, 0], [10, -0.05], [22, -0.091], [46, 0.25], [92, 0.25], [114, -0.04], [140, 0], [190, 0], [204, 0.06], [218, -0.06], [232, 0],
        [250, 0.03], [266, 0], [282, 0.012], [292, -0.01], [300, 0]] },
    head: [[0, 1.5708], [10, 1.72], [22, 1.74], [42, 1.8458], [60, 1.80], [76, 1.87], [92, 1.8458], [114, 1.5008], [140, 1.5708], [170, 1.5708], [190, 1.60], [210, 1.54],
      [236, 1.5708], [252, 1.62], [268, 1.5708], [300, 1.5708]],
    nodx: [[0, 12], [12, 15], [26, 12], [92, 12], [97, 18], [110, 13], [120, 12], [140, -7], [162, -7], [182, 13], [194, 12], ...nod([226, 252]), [284, 12], [292, 12.6], [300, 12]],
    eyes: [[0, 'open'], [20, 'open'], [24, 'wide', 0.6], [60, 'wide', 0.6], [72, 'open'], [100, 'wide', 0.7], [112, 'happy'], [132, 'happy'],
      [140, 'squeeze'], [166, 'squeeze'], [180, 'happy'], [226, 'happy'], ...blinkAt(244), [252, 'happy'], [280, 'happy'], [294, 'open']],
    dart: [[0, 0], [20, 0], [24, 5, -3], [66, 5, -3], [76, 0], [300, 0]],
    bow: [[0, 1], [118, 1], [136, 0.84], [154, 0.84], [174, 1], [300, 1]],   // job 5 (judge G r3: the deep bow read as a crouch): shallower
    sq: [[82, 1], [92, 0.95], [102, 1.03], [112, 1], [166, 1], [176, 0.95], [186, 1.03], [198, 1], [206, 0.97], [214, 1.02], [222, 0.97], [230, 1.02], [238, 1]],   // job 5: compress into the surprise snap and the rise
    hands: { R: [[0, 'open'], [30, 'point'], [96, 'open'], [104, 'palm'], [134, 'open'], [180, 'palm']],
      L: [[0, 'open'], [104, 'palm'], [134, 'open'], [180, 'fist']] },
    hero: { R: [[176, 1], [192, 1.2], [300, 1.2]] },   // job 5: the waving hand ~20% bigger
  },
  // a_05: fists up in a guard well clear of the helmet, jabs straight out to each side (no arm across the chest), eyes on the
  // target, a two-beat dance step (hips sway, arms swap up/down), then a fist-bump to you, a nod, and settles
  workout: {
    flash: [[186, 236, 'happy'], [244, 262, 'wide'], [272, 286, 'happy']],
    R: [[0, 'rest'], [10, 'perk'], [34, 'guard', '!'], [46, 'guard2'], [58, 'guard'], [70, 'guard2'], [84, 'jab', '!'], [96, 'guard'], [106, 'jab', '!'],
      [118, 'guard'], [132, 'guard2'], [176, 'guard'], [188, 'fistup', '!'], [200, 'flex', '!'], [210, 'flexO'], [222, 'flex'], [236, 'guard'],
      [250, 'fistup', '!'], [264, 'flex', '!'], [300, 'flex']],   // job 5 (judge G r3: the fist-bump end read as a half-T): ends on a flex, held
    L: [[0, 'rest'], [10, 'perk'], [34, 'guard', '!'], [46, 'guard2'], [58, 'guard'], [70, 'guard2'], [84, 'guard'], [106, 'guard'], [118, 'guard2'],
      [140, 'jab', '!'], [152, 'guard'], [162, 'jab', '!'], [176, 'guard'], [188, [2.3, 0.2]], [200, [2.45, 0.5]], [226, [2.45, 0.5]],
      [240, [2.45, 0.6]], [256, 'hips', '!'], [300, 'hips']],
    sway: { x: [[0, 0], [74, 0], [92, 30], [128, 30], [146, -28], [176, -28], [184, -34], [196, 24], [228, 24], [242, 0], [300, 0]],   // job 5: the step in (weight onto one hip)
      rot: [[0, 0], [74, 0], [90, 0.03], [128, 0.03], [146, -0.03], [176, -0.03], [184, -0.035], [196, 0.045], [228, 0.045], [242, 0], [300, 0]],
      spine: [[0, 0], [18, 0.065], [30, -0.052], [44, 0.078], [58, -0.052], [70, 0.039], [84, 0.182], [96, 0.026], [106, 0.182], [118, 0.026],
        [140, -0.182], [152, -0.026], [162, -0.182], [174, -0.026], [184, -0.09], [196, 0.2], [208, 0.14], [228, 0.14], [240, 0], [252, -0.05],
        [266, 0.02], [280, 0], [290, 0.012], [300, 0]] },
    head: [[0, 1.5708], [18, 1.6808], [28, 1.5108], [40, 1.6208], [70, 1.5708], [84, 1.4458], [96, 1.5458], [106, 1.4458], [118, 1.5458], [140, 1.6958],
      [152, 1.5958], [162, 1.6958], [174, 1.5958], [186, 1.62], [200, 1.50], [228, 1.52], [240, 1.5708], [256, 1.61], [272, 1.5708], [300, 1.5708]],
    nodx: [[0, 12], [8, 16], [20, 12], [30, 12], [186, 12], [192, 15], [200, 6], [210, 10], [220, 9], ...nod([228, 264]), [282, 12],
      [290, 12.6], [300, 12]],
    eyes: [[0, 'open'], [10, 'focus', 0, 0.35], [30, 'focus', 0, 0.35], [42, 'focus', 0, 0.26], [90, 'focus', 0, 0.26], ...blinkAt(100).map(b => [b[0], b[1] === 'open' ? 'focus' : 'blink', 0, b[1] === 'open' ? 0.26 : 0]),
      [130, 'focus', 0, 0.26], [176, 'focus', 0, 0.26], [186, 'happy'], [238, 'happy'], [244, 'wide', 0.6], [262, 'wide', 0.6], [272, 'happy'],
      [286, 'happy'], [298, 'open']],
    dart: [[0, 0], [118, 0], [122, 5, 0], [170, 5, 0], [180, 0], [300, 0]],
    sq: [[174, 1], [184, 0.94], [194, 1.04], [206, 1], [246, 1], [254, 0.96], [262, 1.02], [270, 1]],   // job 5: wind-up compress, the fist pump
    hands: { R: [[0, 'open'], [8, 'fist'], [182, 'open'], [186, 'fist']], L: [[0, 'open'], [8, 'fist'], [182, 'open'], [240, 'fist']] },
    hero: { R: [[180, 1], [194, 1.2], [300, 1.2]] },   // job 5: the pumping fist ~20% bigger
  },
};

// ORDER (job 4, judge O item 1: "the eyes move to the target first, then the head (~80-120 ms later), then the body"): the eyes
// leave rest by frame ~2 (a perk: lids open wider, pupils show), the head tracks hold to HEAD0, the body tracks (arms, hands,
// hips, lean, spine, bow) to BODY0; their first 40 frames are squeezed into [t0, 40] so every later beat keeps its frame
const HEAD0 = 7, BODY0 = 12;
const remap = (keys, t0, T1 = 40) => { const out = [keys[0], [t0, keys[0][1]]];
  for (const k of keys.slice(1)) { const f = k[0] < T1 ? Math.max(t0 + 1, Math.round(t0 + k[0] * (T1 - t0) / T1)) : k[0]; const n = [f, ...k.slice(1)];
    if (out[out.length - 1][0] >= f) out[out.length - 1] = n; else out.push(n); } return out; };
for (const r of BASE) {
  const file = `${__dirname}/${r}.k`, a = A[r];
  if (a.eyes[1][0] > 6) a.eyes = [a.eyes[0], [5, 'wide', 0.35], ...a.eyes.slice(1).map((k, i) => i === 0 && k[1] === 'open' ? [k[0], 'wide', 0.35] : k)];
  a.head = remap(a.head, HEAD0); a.nodx = remap(a.nodx, HEAD0); a.R = remap(a.R, BODY0); a.L = remap(a.L, BODY0);
  a.sway = { x: remap(a.sway.x, BODY0), rot: remap(a.sway.rot, BODY0), spine: remap(a.sway.spine, BODY0) };
  a.hands = { R: remap(a.hands.R, BODY0), L: remap(a.hands.L, BODY0) };
  a.L = a.L.map(k => k[0] >= 40 && k[0] < 296 ? [k[0] + 2, ...k.slice(1)] : k);   // the left arm trails the right by 2 frames
  let L = fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean);
  if (L.includes('#act3')) { console.log(r, 'already re-acted (#act3): restore the .k first'); continue; }
  const drop = [/^(R|L) 8:(1[01]|2[01]) rotation /, /^#arm /, /^#ovl-(src|out) /, /^1:2 (x|rotation) /, /^8:[23] rotation /, /^#drag0 8:6 /,
    /^E (lidt|lidb|pup|lidtr) /, /^#flash /, /^8:[234] scaleX /, /^7:[56]6 [xy] /, /^8:5 x /, /^16:([1-5]|1[0-5]|30) opacity /, /^1:4[45] opacity /, /^#amp /, /^#sq /];
  if (a.baseY) drop.push(/^#base 1:2 y /, /^1:2 y /);
  if (a.starK) drop.push(/^1:900 /);
  drop.push(/^8:(12|22) scale[XY] /);
  if (a.eyesY) drop.push(/^(1:910|7:71) y /);
  if (a.eyesX) drop.push(/^(1:910|7:71) x /);
  L = L.filter(l => !drop.some(d => d.test(l)));
  const [r10, r11] = armR(a.R), [l20, l21] = armL(a.L), pre = a.jumpArms ? '#arm ' : '';
  L.push(`${pre}R 8:10 rotation ${r10}`, `${pre}R 8:11 rotation ${r11}`, `${pre}L 8:20 rotation ${l20}`, `${pre}L 8:21 rotation ${l21}`);
  L.push(line('1:2', 'x', a.sway.x), line('1:2', 'rotation', a.sway.rot), line('8:2', 'rotation', a.sway.spine),
    line('8:3', 'rotation', a.sway.spine.map(([f, v]) => [f, v * 0.8])), '#drag0 ' + line('8:6', 'rotation', a.head), line('8:5', 'x', a.nodx));
  L.push(...eyes(a.eyes), ...darts(a.dart), ...hands('R', a.hands.R), ...hands('L', a.hands.L));
  if (a.eyesY) L.push(line('1:910', 'y', a.eyesY), line('7:71', 'y', a.eyesY));
  if (a.eyesX) L.push(line('1:910', 'x', a.eyesX), line('7:71', 'x', a.eyesX));
  // job 4: a bow from the front = the torso foreshortens (Spine/Chest bone length), on top of the head dip
  // the bone scale reaches everything under the Chest: the Neck (8:4) gives the head back most of it (helmet 0.9 tall at the bottom of
  // the bow: the head tips forward too), the hanging arms keep it (they hang toward the viewer, so they foreshorten with the torso)
  if (a.bow) { const s3 = v => 1 - (1 - v) * 0.75, hd = v => 1 - (1 - v) * 0.5;
    L.push(line('8:2', 'scaleX', a.bow), line('8:3', 'scaleX', a.bow.map(([f, v]) => [f, s3(v)])), line('8:4', 'scaleX', a.bow.map(([f, v]) => [f, fx(hd(v) / (v * s3(v)))]))); }
  for (const [f0, f1, kind] of a.flash || []) L.push(`#flash ${f0} ${f1} ${kind}`);
  // job 5: one jump only (streak); the gags' own hip track (a hop of -14 px stays under the -15 px jump threshold) + body compress
  if (a.baseY) L.push('#base 1:2 y ' + a.baseY);
  if (a.starK) L.push(...a.starK);
  for (const [sd, id] of [['R', '8:12'], ['L', '8:22']]) { const h = a.hero && a.hero[sd]; if (!h) continue; const k = [[0, 1], ...h]; if (k[k.length - 1][0] < 300) k.push([300, k[k.length - 1][1]]);
    L.push(line(id, 'scaleX', k), line(id, 'scaleY', k)); }
  a.sq = [[10, 1], [20, 1.02], [34, 1], ...(a.sq || [])];   // job 8 (lead): the opening take, the body rises (0.1 s) as the head snaps
  if (a.sq) L.push('#sq ' + a.sq.map(([f, v]) => `f:v`.replace('f', f).replace('v', v)).join(' '));
  // job 4: the right hand's own wrist turn (the left hand keeps the mirrored old line, explicit L wins)
  if (a.handR) { const i = L.findIndex(l => l.startsWith('R 8:12 rotation ')); if (i < 0) throw new Error(r + ': no R 8:12 line');
    const old = L[i].split(' ').slice(3).map(t => t.split(':')); L.splice(i, 1, line('8:12', 'rotation', a.handR), 'L 8:22 rotation ' + old.map(([f, v]) => `${f}:${fx(-parseFloat(v))}${v.replace(/^[-\d.]+/, '')}`).join(' ')); }
  L.push('#act3');
  fs.writeFileSync(file, L.join('\n') + '\n'); console.log(r, 're-acted');
}
