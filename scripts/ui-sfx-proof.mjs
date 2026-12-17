// UI sound proof — npm run proof:uisfx
//
// Owner 2026-12-17: "a sound on every button and reward moment ... still honours mute".
// Drives the real app (signed in against the emulators, same wiring as proof:ui) and counts
// the UI sounds src/lib/uiSfx.ts plays: its own log AND the real Web Audio node starts on its
// audio context (both must agree). Every check has a CONTROL that re-injects the old or wrong
// behaviour through the emulator-only test flags (window.__uiSfx.flags) and must FAIL.
//
//   a primary button, a tab, a switch, a water log  -> exactly one UI sound each
//   a celebration screen's button                    -> no UI sound (it has its own)
//   sound switched off                               -> zero
//   a fast double tap                                -> one
//   a touch scroll that starts on a button           -> none
//   page load (code calling .click())                -> none
//   every sound is under 120 ms and quieter than the quietest celebration cue
//
// Run: npm run proof:uisfx   (boots the emulators and the dev server itself)

import { spawn, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';
import admin from 'firebase-admin';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';

const C = { g: '\x1b[32m', r: '\x1b[31m', d: '\x1b[2m', b: '\x1b[1m', x: '\x1b[0m' };
let pass = 0, fail = 0;
const check = (n, c, d = '') => {
  if (c) { pass++; console.log(`  ${C.g}PASS${C.x} ${n}${d ? ` ${C.d}(${d})${C.x}` : ''}`); }
  else { fail++; console.log(`  ${C.r}FAIL${C.x} ${n}${d ? ` ${C.d}— ${d}${C.x}` : ''}`); }
};
/** A control: the measured value must make the real check's condition FALSE. */
const control = (n, realCondition, d = '') => check(`CONTROL: ${n} (the check fails on it)`, !realCondition, d);

const cfg = JSON.parse(readFileSync(new URL('../firebase-applet-config.json', import.meta.url), 'utf8'));
const BASE = 'http://127.0.0.1:3000';
const EMAIL = 'uisfx@fitflow.test';
const PASSWORD = 'uisfx-password-123';

let server;
const shutdown = () => {
  const pid = server?.pid;
  if (!pid) return;
  try {
    if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore' });
    else server.kill();
  } catch { /* already gone */ }
};
process.on('exit', shutdown);
process.on('unhandledRejection', (e) => { console.error('UNCAUGHT:', e?.stack ?? e); shutdown(); process.exit(1); });
const finish = (code) => { shutdown(); process.exit(code); };

// ── Seed ─────────────────────────────────────────────────────────────────────
const signUp = await fetch(`http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=${cfg.apiKey}`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: EMAIL, password: PASSWORD, returnSecureToken: true }),
}).then((r) => r.json()).catch((e) => ({ error: String(e) }));
const UID = signUp.localId;
if (!UID) { console.error('Could not create the emulator test user:', JSON.stringify(signUp)); process.exit(1); }
process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
admin.initializeApp({ projectId: cfg.projectId });
const db = getFirestore(admin.app(), cfg.firestoreDatabaseId);
const daysAgo = (n) => Timestamp.fromMillis(Date.now() - n * 86400000);
await db.doc(`users/${UID}`).set({
  uid: UID, displayName: 'Sfx Tester', photoURL: '', email: EMAIL, subscriptionType: 'free',
  trialStartedAt: Timestamp.now(), age: 30, weight: 70, height: 175, goal: 'fat_loss',
  healthConditions: ['None'], dietaryPreferences: ['None'], streak: 3, currentStreak: 3,
  badges: ['pioneer', 'hydration_hero'], points: 420, level: 3, createdAt: daysAgo(10),
  notificationsEnabled: false, activeChallenges: [],
});
await db.doc(`public_profiles/${UID}`).set({ displayName: 'Sfx Tester', photoURL: '', points: 420, streak: 3, level: 3, goal: 'fat_loss' });

// ── Dev server ───────────────────────────────────────────────────────────────
if (await fetch(BASE, { signal: AbortSignal.timeout(2000) }).then(() => true).catch(() => false)) {
  console.error(`Something is already serving ${BASE}: close it and run again.`);
  process.exit(1);
}
server = spawn(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['tsx', 'server.ts'], {
  env: { ...process.env, VITE_USE_EMULATORS: 'true' }, stdio: 'ignore', shell: process.platform === 'win32',
});
let up = false;
for (let i = 0; i < 60 && !up; i++) {
  up = await fetch(BASE, { signal: AbortSignal.timeout(3000) }).then((r) => r.ok).catch(() => false);
  if (!up) await new Promise((r) => setTimeout(r, 1000));
}
if (!up) { console.error('dev server never came up on', BASE); finish(1); }

const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });

/** Runs before the app: test flags, quiet pop-ups, and a recorder on every Web Audio source start. */
const initScript = ({ flags, uid }) => {
  window.__uiSfxFlags = flags;
  try { localStorage.setItem('ff_stickers', 'off'); } catch { /* */ }
  // the first-run permissions popup would sit over the Home buttons
  try { localStorage.setItem('ff_perms_prompted_' + uid, '1'); } catch { /* */ }
  try {
    const get = Storage.prototype.getItem;
    Storage.prototype.getItem = function (k) { return String(k).startsWith('ff_weekly_recap_') ? '1' : get.call(this, k); };
  } catch { /* */ }
  window.__starts = [];
  for (const N of [OscillatorNode, AudioBufferSourceNode]) {
    const oStart = N.prototype.start, oStop = N.prototype.stop;
    N.prototype.start = function start(when = 0, ...rest) {
      this.__rec = { ctx: this.context, t: performance.now(), startWhen: when || this.context.currentTime, stopWhen: null };
      window.__starts.push(this.__rec);
      return oStart.call(this, when, ...rest);
    };
    N.prototype.stop = function stop(when = 0) { if (this.__rec) this.__rec.stopWhen = when; return oStop.call(this, when); };
  }
  // Code that clicks a button by itself on load (a synthetic, untrusted click): it must stay silent.
  // Once per page load, as soon as the Home tab exists (Home -> Home goes nowhere).
  const poll = setInterval(() => {
    const a = location.pathname === '/' && document.querySelector('#bottom-nav a[href="/"]');
    if (!a) return;
    clearInterval(poll);
    setTimeout(() => {
      a.click();
      window.__loadClicked = true;
      window.__loadClickInfo = `at ${location.pathname}, ${Math.round(performance.now())} ms, win screen open: ${!!document.querySelector('[data-testid="fitty-victory"],[data-testid="grand-finale"]')}, visibility ${document.visibilityState}, after it: log ${window.__uiSfx?.log.length}, skipped [${window.__uiSfx?.skips.join('; ')}], flags ${JSON.stringify(window.__uiSfx?.flags)}`;
    }, 300);
  }, 100);
  setTimeout(() => clearInterval(poll), 30000);
};

const signedInPage = async (flags) => {
  const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, locale: 'en-MY', hasTouch: true });
  await ctx.addInitScript(initScript, { flags, uid: UID });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(BASE, { waitUntil: 'load', timeout: 45000 });
  await page.waitForFunction(() => typeof window.__e2eSignIn === 'function', { timeout: 30000 });
  const ok = await page.evaluate(async ([e, p]) => { try { await window.__e2eSignIn(e, p); return true; } catch (err) { return String(err); } }, [EMAIL, PASSWORD]);
  if (ok !== true) { console.error('sign-in failed:', ok); finish(1); }
  await page.waitForTimeout(3500);
  return { ctx, page, errors };
};

/** UI sounds since `mark`: the uiSfx log and the real node starts on uiSfx's audio context. */
const mark = (page) => page.evaluate(() => ({ log: window.__uiSfx?.log.length ?? 0, starts: window.__starts.length }));
const since = (page, m) => page.evaluate((m) => {
  const h = window.__uiSfx;
  const log = (h?.log ?? []).slice(m.log).map((e) => e.kind);
  const nodes = window.__starts.slice(m.starts).filter((s) => h && s.ctx === h.ctx);
  const spans = nodes.map((s) => (s.stopWhen ?? Infinity) - s.startWhen);
  return { log, nodes: nodes.length, maxSpan: spans.length ? Math.max(...spans) : 0 };
}, m);
const setFlags = (page, f) => page.evaluate((f) => { window.__uiSfx ??= { flags: {}, log: [], skips: [], ctx: null }; Object.assign(window.__uiSfx.flags, f); }, f);
const resetFlags = (page) => page.evaluate(() => { if (window.__uiSfx) window.__uiSfx.flags = {}; });
const fmt = (r) => `log [${r.log.join(', ')}], ${r.nodes} node start(s) on the UI audio context`;
const one = (r, kind) => r.log.length === 1 && r.nodes === 1 && (!kind || r.log[0] === kind);
const visible = (page, sel) => page.locator(sel).locator('visible=true').first();

/** Taps `sel` (Playwright click: a real, trusted click) and returns the UI sounds it made. */
const tap = async (page, sel, wait = 700) => {
  const m = await mark(page);
  let err = '';
  await visible(page, sel).click({ timeout: 8000 }).catch((e) => { err = String(e.message).split('\n').slice(0, 12).join(' | '); });
  await page.waitForTimeout(wait);
  const r = await since(page, m);
  if (err) { r.log.push(`CLICK FAILED on ${sel}: ${err}`); }
  return r;
};

const { page, errors } = await signedInPage({});
try {
console.log(`\n${C.b}── UI sound proof (signed in, real routes) ──${C.x}\n`);

// ── 1. Page load: nothing ────────────────────────────────────────────────────
console.log(`${C.b}Page load${C.x}`);
const loadClicked = await page.waitForFunction(() => window.__loadClicked === true, null, { timeout: 20000 }).then(() => true).catch(() => false);
await page.waitForTimeout(500);
check('the page-load stimulus ran (code clicked the Home tab once the app was up)', loadClicked);
const load = await since(page, { log: 0, starts: 0 });
check('no UI sound on page load (a code .click() on load stays silent)', load.log.length === 0 && load.nodes === 0, fmt(load));

// ── 2. Primary button, sheet button ──────────────────────────────────────────
console.log(`\n${C.b}Buttons${C.x}`);
const WATER_CARD = 'button:has-text("Tap to add")';
const btn = await tap(page, WATER_CARD);
check('tapping a primary button (the Hydration card) plays exactly one UI sound, a tap', one(btn, 'tap'), fmt(btn));
check('it is a real Web Audio sound under 120 ms', btn.nodes === 1 && btn.maxSpan <= 0.12, `span ${(btn.maxSpan * 1000).toFixed(0)} ms`);

// ── 3. Water log ─────────────────────────────────────────────────────────────
const waterBefore = await db.collection('water_logs').where('userId', '==', UID).get().then((s) => s.size);
const water = await tap(page, '[data-sfx="log"]', 1500);
const waterAfter = await db.collection('water_logs').where('userId', '==', UID).get().then((s) => s.size);
check('the water preset really logged water', waterAfter === waterBefore + 1, `${waterBefore} -> ${waterAfter} logs`);
check('logging water plays exactly one UI sound, the log sound', one(water, 'log'), fmt(water));
await setFlags(page, { ignoreSfxAttr: true });
const waterCtl = await tap(page, '[data-sfx="log"]', 1500);
await resetFlags(page);
control('with the button\'s data-sfx ignored it plays a plain tap', one(waterCtl, 'log'), fmt(waterCtl));
const cancel = await tap(page, 'button.btn-ghost:has-text("Cancel")');
check('the sheet\'s Cancel (btn-ghost) plays exactly one tap', one(cancel, 'tap'), fmt(cancel));

// ── 4. Tab bar ───────────────────────────────────────────────────────────────
console.log(`\n${C.b}Tab bar${C.x}`);
const nav = await tap(page, '#bottom-nav a[href="/track"]');
check('tapping a tab plays exactly one UI sound, the nav sound', one(nav, 'nav'), fmt(nav));
await setFlags(page, { off: true });
const navOff = await tap(page, '#bottom-nav a[href="/workout"]');
await resetFlags(page);
control('with the listener off (before this change) a tab is silent', one(navOff, 'nav'), fmt(navOff));
// the same control for the button and the water log
await page.goto(BASE + '/', { waitUntil: 'load' }); await page.waitForTimeout(2500);
await setFlags(page, { off: true });
const btnOff = await tap(page, WATER_CARD);
const waterOff = await tap(page, '[data-sfx="log"]', 1500);
await resetFlags(page);
control('with the listener off the primary button is silent', one(btnOff, 'tap'), fmt(btnOff));
control('with the listener off the water log is silent', one(waterOff, 'log'), fmt(waterOff));
await visible(page, 'button.btn-ghost:has-text("Cancel")').click().catch(() => {});

// ── 5. Double tap ────────────────────────────────────────────────────────────
console.log(`\n${C.b}Double tap${C.x}`);
// Two real clicks; the browser's own click timestamps say how far apart they landed. Only a pair
// under 60 ms is a fair test of the gap rule, so a slower pair (a busy runner) is tried again.
const dblTap = async () => {
  const box = await visible(page, '#bottom-nav a[href="/track"]').boundingBox();
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  let r;
  // the closing water sheet's scrim must be gone: the point has to be on the tab itself
  const onTab = () => page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest('#bottom-nav a[href="/track"]'), [x, y]);
  for (let i = 0; i < 20 && !(await onTab()); i++) await page.waitForTimeout(250);
  for (let attempt = 0; attempt < 6; attempt++) {
    await page.waitForTimeout(300);
    await page.evaluate(() => {
      window.__clickAt = [];
      if (!window.__clickRec) { window.__clickRec = true; document.addEventListener('click', (e) => { if (e.isTrusted) window.__clickAt.push(e.timeStamp); }, true); }
    });
    const m = await mark(page);
    await page.mouse.click(x, y, { clickCount: 2 });
    await page.waitForTimeout(600);
    r = await since(page, m);
    const at = await page.evaluate(() => window.__clickAt);
    r.gap = at.length === 2 ? at[1] - at[0] : NaN;
    if (r.gap < 60) break;
  }
  r.onTab = await onTab();
  r.log.push(`clicks ${r.gap.toFixed(1)} ms apart, on the tab: ${r.onTab}`);
  return r;
};
const dblOk = (r) => r.gap < 60 && r.log.filter((k) => k === 'nav').length === 1 && r.nodes === 1;
const dbl = await dblTap();
check('a fast double tap on a tab (two clicks under 60 ms apart) plays one sound', dblOk(dbl), fmt(dbl));
await setFlags(page, { noThrottle: true });
const dblCtl = await dblTap();
await resetFlags(page);
control('without the 60 ms gap the double tap plays two', dblOk(dblCtl), fmt(dblCtl));

// ── 6. Switch (toggle) ───────────────────────────────────────────────────────
console.log(`\n${C.b}Switches${C.x}`);
await page.goto(BASE + '/settings', { waitUntil: 'load' }); await page.waitForTimeout(2500);
await page.locator('[data-testid="sound-switch"]').first().waitFor({ state: 'attached', timeout: 20000 }).catch(() => {});
check('Settings renders (with the Sounds switch)', (await page.locator('[data-testid="sound-switch"]').count()) > 0,
  `url ${page.url()}; errors ${errors.slice(0, 3).join(' | ')}; body ${(await page.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 400)}`);
const radio = await tap(page, '[role="radiogroup"][aria-label="Energy unit"] [role="radio"][aria-checked="true"]');
check('tapping a switch (the energy unit) plays exactly one UI sound, the toggle sound', one(radio, 'toggle'), fmt(radio));
await setFlags(page, { off: true });
const radioOff = await tap(page, '[role="radiogroup"][aria-label="Energy unit"] [role="radio"][aria-checked="true"]');
await resetFlags(page);
control('with the listener off the switch is silent', one(radioOff, 'toggle'), fmt(radioOff));

// ── 7. The Sounds switch: off means zero ─────────────────────────────────────
console.log(`\n${C.b}Sound switch (Settings > Display > Sounds)${C.x}`);
const sw = visible(page, '[data-testid="sound-switch"]');
check('Settings has a one-tap Sounds switch, on by default', (await sw.getAttribute('aria-checked')) === 'true');
const turnOff = await tap(page, '[data-testid="sound-switch"]');
check('turning sounds off is silent and saves the switch', turnOff.log.length === 0 && turnOff.nodes === 0
  && (await page.evaluate(() => localStorage.getItem('ff_victory_sound'))) === 'off', fmt(turnOff));
const offTab = await tap(page, '#bottom-nav a[href="/track"]');
await page.goto(BASE + '/settings', { waitUntil: 'load' }); await page.waitForTimeout(2500);
const offRadio = await tap(page, '[role="radiogroup"][aria-label="Energy unit"] [role="radio"][aria-checked="true"]');
const offAll = { log: [...offTab.log, ...offRadio.log], nodes: offTab.nodes + offRadio.nodes };
check('with sounds off a tab and a switch play zero sounds', offAll.log.length === 0 && offAll.nodes === 0, fmt(offAll));
await setFlags(page, { ignoreMute: true });
const muteCtl = await tap(page, '[role="radiogroup"][aria-label="Energy unit"] [role="radio"][aria-checked="true"]');
await resetFlags(page);
control('a player that ignores the switch sounds while it is off', muteCtl.log.length === 0 && muteCtl.nodes === 0, fmt(muteCtl));
const turnOn = await tap(page, '[data-testid="sound-switch"]');
check('turning sounds back on plays one toggle sound', one(turnOn, 'toggle'), fmt(turnOn));

// ── 8. Celebrations get no duplicate ─────────────────────────────────────────
console.log(`\n${C.b}Celebration screens${C.x}`);
await page.goto(BASE + '/', { waitUntil: 'load' }); await page.waitForTimeout(3000);
await page.keyboard.press('Shift'); // a real key press: the audio is unlocked, as after a first touch
const openWin = async () => {
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('fitty:victory', { detail: 'workout' })));
  return page.waitForSelector('[data-testid="fitty-victory"]', { timeout: 15000 }).then(() => true).catch(() => false);
};
const stepOf = () => page.evaluate(() => {
  const v = document.querySelector('[data-testid="fitty-victory"]');
  return v ? `${v.getAttribute('data-step')}` : 'closed';
});
// the screen's own CONTINUE (btn-slab), once it is enabled; the click must land (the step moves on)
const tapWin = async () => {
  const b = page.locator('[data-testid="fitty-victory"] button.btn-slab:not([disabled]):not([aria-disabled="true"])').locator('visible=true').last();
  await b.waitFor({ timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(400);
  const before = await stepOf();
  const m = await mark(page);
  let err = '';
  await b.click({ timeout: 8000 }).catch((e) => { err = String(e.message).split('\n')[0]; });
  await page.waitForTimeout(1200);
  const r = await since(page, m);
  r.landed = !err && (await stepOf()) !== before;
  r.note = `step ${before} -> ${await stepOf()}${err ? `; ${err}` : ''}`;
  return r;
};
const opened = await openWin();
check('a full-screen win opens (fitty-victory)', opened);
const win = await tapWin();
check('the CONTINUE tap on the win screen landed', win.landed, win.note);
check('tapping a button on the win screen plays no UI sound (the screen has its own)', win.log.length === 0 && win.nodes === 0, fmt(win));
if ((await stepOf()) === 'closed') { await page.waitForTimeout(800); await openWin(); }
await setFlags(page, { noExclude: true });
const winCtl = await tapWin();
await resetFlags(page);
check('the control\'s tap landed too', winCtl.landed, winCtl.note);
control('without the celebration exclusion the win screen\'s button doubles with a UI sound', winCtl.log.length === 0 && winCtl.nodes === 0, fmt(winCtl));
for (let i = 0; i < 14 && (await stepOf()) !== 'closed'; i++) {
  await page.locator('[data-testid="fitty-victory"] button.btn-slab').last().click({ timeout: 3000 }).catch(() => {});
  await page.waitForTimeout(700);
}

// ── 9. Length and loudness (rendered offline, so the numbers are the real waveforms) ──
console.log(`\n${C.b}Sound files and levels${C.x}`);
const levels = await page.evaluate(async () => {
  const m = await import('/src/lib/uiSfx.ts');
  const rate = 44100;
  const measure = async (draw) => {
    const oc = new OfflineAudioContext(1, rate * 1, rate);
    await draw(oc);
    const data = (await oc.startRendering()).getChannelData(0);
    let peak = 0, first = -1, last = -1;
    for (let i = 0; i < data.length; i++) { const a = Math.abs(data[i]); if (a > peak) peak = a; if (a > 0.001) { if (first < 0) first = i; last = i; } }
    return { peak, ms: first < 0 ? 0 : ((last - first) / rate) * 1000 };
  };
  const file = async (oc, name) => oc.decodeAudioData(await (await fetch(`/sounds/${name}.mp3`)).arrayBuffer());
  const out = {};
  for (const kind of ['tap', 'nav', 'toggle', 'success', 'log', 'error']) {
    out[`${kind} (synth)`] = await measure((oc) => m.scheduleUiSound(oc, kind, 0.01));
    if (kind === 'tap' || kind === 'nav') out[`${kind} (file)`] = await measure(async (oc) => m.scheduleUiSound(oc, kind, 0.01, await file(oc, 'odometer_tick')));
  }
  // the quietest celebration cue: winSfx sfx.tick(), odometer_tick at gain 0.45
  const ref = await measure(async (oc) => {
    const s = oc.createBufferSource(); s.buffer = await file(oc, 'odometer_tick');
    const g = oc.createGain(); g.gain.value = 0.45; s.connect(g).connect(oc.destination); s.start(0.01); s.stop(0.08);
  });
  // controls: a celebration cue (card_pop as winSfx plays it, up to 0.45 s), and the log sound 5x louder
  const longCue = await measure(async (oc) => {
    const s = oc.createBufferSource(); s.buffer = await file(oc, 'card_pop');
    const g = oc.createGain(); g.gain.value = 0.6; s.connect(g).connect(oc.destination); s.start(0.01, 0.015); s.stop(0.46);
  });
  const loud = await measure((oc) => {
    const boost = oc.createGain(); boost.gain.value = 5; boost.connect(oc.destination);
    const proxy = { destination: boost, createGain: () => oc.createGain(), createOscillator: () => oc.createOscillator(), createBufferSource: () => oc.createBufferSource() };
    m.scheduleUiSound(proxy, 'log', 0.01);
  });
  return { out, ref, longCue, loud };
});
const shortOk = (r) => r.ms > 5 && r.ms <= 120;
for (const [k, r] of Object.entries(levels.out)) {
  check(`${k}: audible, ${r.ms.toFixed(0)} ms (<= 120) and peak ${r.peak.toFixed(3)} under the quietest celebration cue ${levels.ref.peak.toFixed(3)}`,
    shortOk(r) && r.peak < levels.ref.peak);
}
control(`a celebration cue (card_pop) runs ${levels.longCue.ms.toFixed(0)} ms`, shortOk(levels.longCue));
control(`the log sound at 5x peaks ${levels.loud.peak.toFixed(3)}`, levels.loud.peak < levels.ref.peak);

console.log(`\n${C.b}Confirmations and errors${C.x}`);
await page.goto(BASE + '/settings', { waitUntil: 'load' }); await page.waitForTimeout(2500);
const sync = await tap(page, 'button:has-text("Sync now")', 2500);
check('a save that lands (Settings > Sync now, its success toast) plays the tap, then the success sound',
  sync.log.join(',') === 'tap,success' && sync.nodes === 2, fmt(sync));
// No route fails on demand against the emulator, so the error sound is played through the app's
// own player (the hook useToast calls for an error toast).
const errTone = async () => page.evaluate(async () => {
  const h = window.__uiSfx; const n = h.log.length;
  await new Promise((r) => setTimeout(r, 100));
  h.play('error', 'proof'); h.play('error', 'proof');
  await new Promise((r) => setTimeout(r, 300));
  return h.log.slice(n).map((e) => e.kind);
});
const err = await errTone();
check('an error plays the error sound (two errors 0 ms apart: the second waits out the gap)', err.join(',') === 'error,error', `[${err.join(', ')}]`);
const toastSrc = readFileSync(new URL('../src/hooks/useToast.tsx', import.meta.url), 'utf8');
check('useToast plays it for every error toast', /variant === 'error'\) uiSound\('error'/.test(toastSrc));

// ── 10. Scroll and page load controls (need the listener built differently) ──
console.log(`\n${C.b}Scrolling${C.x}`);
const touchScroll = async (p) => {
  await p.goto(BASE + '/', { waitUntil: 'load' }); await p.waitForTimeout(3000);
  // a real key press unlocks the audio (as a first touch would), so a sound WOULD be allowed
  await p.keyboard.press('Shift');
  const card = visible(p, WATER_CARD);
  await card.scrollIntoViewIfNeeded();
  await p.waitForTimeout(400);
  const box = await card.boundingBox();
  const x = box.x + box.width / 2, y0 = box.y + box.height / 2;
  const onButton = await p.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest('button')?.textContent?.match(/tap to add/i), [x, y0]);
  const scrollTop = () => p.evaluate(() => Math.max(window.scrollY, document.scrollingElement?.scrollTop ?? 0, ...[...document.querySelectorAll('main, [data-scroll], .overflow-y-auto')].map((e) => e.scrollTop)));
  const top0 = await scrollTop();
  const m = await mark(p);
  const cdp = await p.context().newCDPSession(p);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: y0 }] });
  for (let i = 1; i <= 10; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y0 - i * 25 }] });
    await p.waitForTimeout(16);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await p.waitForTimeout(700);
  const r = await since(p, m);
  return { ...r, onButton, scrolled: (await scrollTop()) - top0 };
};
const scroll = await touchScroll(page);
check('the drag starts on a button (the Hydration card) and really scrolls the page', scroll.onButton && scroll.scrolled > 0, `on button ${scroll.onButton}, scrolled ${scroll.scrolled}px`);
check('a scroll that starts on a button plays no sound', scroll.log.length === 0 && scroll.nodes === 0, fmt(scroll));
check('no page error on the way', errors.length === 0, errors.slice(0, 3).join(' | '));

const ctl = await signedInPage({ allowUntrusted: true });
await ctl.page.waitForFunction(() => window.__loadClicked === true, null, { timeout: 20000 }).catch(() => {});
await ctl.page.waitForTimeout(500);
const loadCtl = await since(ctl.page, { log: 0, starts: 0 });
control('a listener that takes synthetic clicks sounds on page load', loadCtl.log.length === 0 && loadCtl.nodes === 0,
  `${fmt(loadCtl)}; click ${await ctl.page.evaluate(() => window.__loadClickInfo ?? 'never ran')}`);
// the scroll control: a fresh load (no synthetic-click flag), then the listener switched to pointerdown
await ctl.page.addInitScript(() => { window.__uiSfxFlags = { pointerdown: true }; });
const scrollCtl = await touchScroll(ctl.page);
check('the control\'s drag also starts on the button and scrolls', scrollCtl.onButton && scrollCtl.scrolled > 0, `on button ${scrollCtl.onButton}, scrolled ${scrollCtl.scrolled}px`);
control('a pointerdown listener (the obvious build) sounds when a scroll starts on a button', scrollCtl.log.length === 0 && scrollCtl.nodes === 0, fmt(scrollCtl));
} catch (e) {
  // printed on stdout: emulators:exec does not always pass a crash's stderr through
  fail++;
  console.log(`  ${C.r}FAIL${C.x} the run stopped: ${String(e?.stack ?? e).slice(0, 1500)}`);
}

await browser.close();
const total = pass + fail;
console.log(`\n${C.b}Result: ${fail === 0 ? C.g : C.r}${pass}/${total}${C.x}${C.b} checks passed${C.x}`);
console.log(fail === 0 ? `${C.g}${C.b}100% success, zero errors${C.x}\n` : `${C.r}${C.b}${fail} FAILED${C.x}\n`);
finish(fail === 0 ? 0 : 1);
