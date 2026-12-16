// headviews.cjs (2026-12-17, lead: step2-A is making a head turnaround about every 15 deg): slot new head views into the rig.
// Patches scene.rml in place (never regenerates it). The view table heads.cjs sweeps through is read from the scene's Image
// names, so after this script, `node acting/heads.cjs` uses the new views with no other change.
//   node acting/headviews.cjs list
//   node acting/headviews.cjs add <yaw> <pitch> <file>      a NEW angle: ImageAsset + Image head_y<yaw>_p<pitch> next to the
//                                                          others (same canvas transform as head_sNN), opacity 0
//   node acting/headviews.cjs replace <tag> <file>          real art for an angle the set already has (e.g. +15 = s16):
//                                                          the view keeps its id, so every key stays
// yaw: degrees, + = screen-right (steps > 12, "his left"), - = screen-left; pitch: + = chin up (pitch views are kept out of
// the yaw sweep for now: heads.cjs filters pitch 0). <file> is relative to rive/fitty_rig and must already be on the 320x400
// head canvas of tools/head_seq.cjs (helmet top y 8, eye line 180 px below it, neck x 160, transparent background).
const fs = require('fs'), path = require('path');
const file = process.env.HEADS_SCENE || path.join(__dirname, '..', 'scene.rml');
let s = fs.readFileSync(file, 'utf8');
const VIEW = /<Image [^>]*name="head_(s(\d\d)|y([-+]\d+)_p([-+]\d+))" id="([^"]+)"\/>/g;
const views = () => [...s.matchAll(VIEW)].map(m => ({ tag: m[1], id: m[5], yaw: m[2] !== undefined ? (+m[2] - 12) * 3.75 : +m[3], pitch: m[2] !== undefined ? 0 : +m[4], at: m.index, len: m[0].length, xml: m[0] }));
const freeId = (prefix, from) => { let n = from; while (s.includes(`id="${prefix}:${n}"`)) n++; return `${prefix}:${n}`; };
const sign = v => (v >= 0 ? '+' : '-') + String(Math.abs(Math.round(v))).padStart(2, '0');
const [cmd, a1, a2, a3] = process.argv.slice(2);
if (cmd === 'list' || !cmd) { for (const v of views()) console.log(`${v.tag.padEnd(12)} ${v.id.padEnd(6)} yaw ${String(v.yaw).padStart(7)} pitch ${v.pitch}`); process.exit(0); }
const checkFile = f => { if (!f || !fs.existsSync(path.join(__dirname, '..', f))) throw new Error(`no such file under rive/fitty_rig: ${f}`); return f.replace(/\\/g, '/'); };
if (cmd === 'add') {
  const yaw = +a1, pitch = +a2, f = checkFile(a3); if (!isFinite(yaw) || !isFinite(pitch)) throw new Error('yaw and pitch must be numbers');
  const same = views().find(v => Math.abs(v.yaw - yaw) < 0.5 && v.pitch === pitch); if (same) throw new Error(`yaw ${yaw} pitch ${pitch} is already ${same.tag} (${same.id}): use replace ${same.tag} ${f}`);
  const vs = views(), last = vs[vs.length - 1], tag = `y${sign(yaw)}_p${sign(pitch)}`;
  const assetId = freeId('0', 425), imgId = freeId('18', 35);
  const img = last.xml.replace(/assetId="[^"]+"/, `assetId="${assetId}"`).replace(/name="[^"]+"/, `name="head_${tag}"`).replace(/id="[^"]+"\/>$/, `id="${imgId}"/>`).replace(/opacity="[^"]*"/, 'opacity="0"');
  s = s.slice(0, last.at + last.len) + `\n${img}` + s.slice(last.at + last.len);
  const lastAsset = [...s.matchAll(/<ImageAsset file="art\/head[^"]*" name="[^"]+" id="[^"]+"\/>/g)].pop();
  s = s.slice(0, lastAsset.index + lastAsset[0].length) + `\n<ImageAsset file="${f}" name="head-${tag}" id="${assetId}"/>` + s.slice(lastAsset.index + lastAsset[0].length);
  fs.writeFileSync(file, s); console.log(`added head_${tag}: Image ${imgId}, ImageAsset ${assetId} -> ${f}. Next: node acting/heads.cjs (and widen PATH targets past +-45 deg if wanted: step = 12 + yaw / 3.75)`);
} else if (cmd === 'replace') {
  const v = views().find(x => x.tag === a1); if (!v) throw new Error(`no view ${a1}`); const f = checkFile(a2);
  const aid = v.xml.match(/assetId="([^"]+)"/)[1]; const re = new RegExp(`<ImageAsset file="[^"]*"( name="[^"]+" id="${aid}"/>)`);
  if (!re.test(s)) throw new Error(`asset ${aid} not found`); s = s.replace(re, `<ImageAsset file="${f}"$1`);
  fs.writeFileSync(file, s); console.log(`${v.tag} (${v.id}) now shows ${f}; keys unchanged`);
} else throw new Error('usage: list | add <yaw> <pitch> <file> | replace <tag> <file>');
