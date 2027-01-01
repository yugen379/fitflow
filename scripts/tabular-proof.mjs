/** Every digit has the same width, in all three fonts, as the app sets them (owner, 2027-01-01). Run: npm run proof:tabular */
import { webkit, chromium } from 'playwright';
import fs from 'node:fs';
setTimeout(() => { console.log('FAIL  out of time'); process.exit(1); }, 70000).unref();
const fonts = fs.readFileSync('src/fonts.css', 'utf8').replace(/url\('\.\/(.*?)'\)/g, (_, f) => `url(data:font/woff2;base64,${fs.readFileSync(`src/${f}`, 'base64')})`);
const rule = /html, body \{([^}]*)\}/.exec(fs.readFileSync('src/index.css', 'utf8'))[1].replace(/\/\*[^]*?\*\//g, '').split(';').filter((l) => /font-(variant|feature)/.test(l)).join(';');
const measure = async (rules) => {
  const out = {};
  for (const font of ['Inter', 'Bricolage Grotesque', 'Geist Mono']) for (const weight of [400, 600]) {
    await document.fonts.load(`${weight} 40px "${font}"`, '0123456789');
    const box = document.createElement('div'); box.style.cssText = rules; document.body.append(box);
    const widths = [...'0123456789'].map((d) => {
      const s = document.createElement('span');
      s.style.fontFamily = `"${font}"`; s.style.fontSize = '40px'; s.style.fontWeight = weight; s.style.position = 'absolute'; s.textContent = d.repeat(10);
      box.append(s); return s.getBoundingClientRect().width;
    });
    box.remove(); out[`${font} ${weight}`] = +(Math.max(...widths) - Math.min(...widths)).toFixed(2);
  }
  return { out, loaded: [...document.fonts].filter((f) => f.status === 'loaded').length };
};
let bad = 0; const ok = (name, yes, extra) => { if (!yes) bad += 1; console.log(`${yes ? 'PASS' : 'FAIL'}  ${name}\n      ${extra}`); };
await Promise.all([webkit, chromium].map(async (type) => {
  const b = await type.launch(); const p = await b.newPage();
  await p.setContent(`<style>${fonts}</style><body></body>`, { waitUntil: 'load' });
  const now = await p.evaluate(measure, rule), before = await p.evaluate(measure, 'font-variant-numeric: normal');
  ok(`${type.name()}: ten of any digit are equally wide in every font`, now.loaded >= 3 && Object.values(now.out).every((v) => v < 0.1), JSON.stringify(now));
  ok(`${type.name()}: CONTROL: without the rule they are not`, Object.values(before.out).some((v) => v > 5), JSON.stringify(before.out));
  await b.close();
}));
process.exit(bad ? 1 : 0);
