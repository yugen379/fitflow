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
//   once the files have loaded, every sound is a recorded take (a buffer, not the synth),
//   and no take plays twice in a row (50 taps)
//   every take and synth: taps/tabs <= 80 ms, switches <= 120 ms, confirmations <= 250 ms,
//   a fast attack, and quieter than the quietest celebration cue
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
      this.__rec = { ctx: this.context, t: performance.now(), startWhen: when || this.context.currentTime, stopWhen: null, node: N.name };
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
check('it is a real Web Audio sound of at most 80 ms', btn.nodes === 1 && btn.maxSpan <= 0.08, `span ${(btn.maxSpan * 1000).toFixed(0)} ms`);

// ── 3. Water log ─────────────────────────────────────────────────────────────
const waterBefore = await db.collection('water_logs').where('userId', '==', UID).get().then((s) => s.size);
const water = await tap(page, '[data-sfx="water"]', 1500);
const waterAfter = await db.collection('water_logs').where('userId', '==', UID).get().then((s) => s.size);
check('the water preset really logged water', waterAfter === waterBefore + 1, `${waterBefore} -> ${waterAfter} logs`);
check('logging water plays exactly one UI sound, the water drop', one(water, 'water'), fmt(water));
await setFlags(page, { ignoreSfxAttr: true });
const waterCtl = await tap(page, '[data-sfx="water"]', 1500);
await resetFlags(page);
control('with the button\'s data-sfx ignored it plays a plain tap', one(waterCtl, 'water'), fmt(waterCtl));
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
const waterOff = await tap(page, '[data-sfx="water"]', 1500);
await resetFlags(page);
control('with the listener off the primary button is silent', one(btnOff, 'tap'), fmt(btnOff));
control('with the listener off the water log is silent', one(waterOff, 'water'), fmt(waterOff));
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

// ── 9. Recorded takes: the file plays once loaded, and never the same take twice in a row ──
console.log(`\n${C.b}Recorded takes and variety${C.x}`);
const KINDS = ['tap', 'nav', 'toggle', 'success', 'log', 'water', 'error'];
const LIMIT_MS = { tap: 80, nav: 80, toggle: 120, success: 250, log: 250, water: 250, error: 250 };
/** Plays `kind` n times through the app's own player, 80 ms apart (past the 60 ms gap): the takes and node types. */
const playMany = (kind, n) => page.evaluate(async ([kind, n]) => {
  const h = window.__uiSfx; const at = h.log.length; const s0 = window.__starts.length;
  for (let i = 0; i < n; i++) { h.play(kind, 'proof'); await new Promise((r) => setTimeout(r, 80)); }
  await new Promise((r) => setTimeout(r, 300));
  return {
    takes: h.log.slice(at).map((e) => e.take),
    nodes: window.__starts.slice(s0).filter((s) => s.ctx === h.ctx).map((s) => s.node),
  };
}, [kind, n]);
// the files load once the audio engine exists (after the first sound); try until every kind plays a take
const loadedNow = () => page.evaluate(async (kinds) => {
  const m = await import('/src/lib/uiSfx.ts');
  const h = window.__uiSfx; const n = h.log.length;
  for (const k of kinds) { h.play(k, 'warm-up'); await new Promise((r) => setTimeout(r, 80)); }
  const takes = h.log.slice(n).map((e) => e.take);
  return { ok: takes.length === kinds.length && takes.every((t) => t !== 'synth') && kinds.every((k) => m.uiTakes(k).length >= 2), takes };
}, KINDS);
let loaded = { ok: false, takes: [] };
for (let i = 0; i < 12 && !loaded.ok; i++) { loaded = await loadedNow(); if (!loaded.ok) await page.waitForTimeout(1500); }
check('every sound\'s recorded takes load (2-3 per sound)', loaded.ok, `last warm-up takes [${loaded.takes.join(' ')}]`);
const repeats = (t) => t.filter((x, i) => i > 0 && x === t[i - 1]).length;
const fileOk = (r) => r.takes.length > 0 && r.takes.every((t) => t !== 'synth') && r.nodes.length === r.takes.length && r.nodes.every((n) => n === 'AudioBufferSourceNode');
for (const kind of KINDS) {
  const r = await playMany(kind, kind === 'tap' ? 50 : 12);
  const used = [...new Set(r.takes)];
  check(`${kind}: ${r.takes.length} plays are all recorded takes on a buffer source, never the synth`, fileOk(r),
    `takes [${r.takes.slice(0, 12).join(' ')}${r.takes.length > 12 ? ' …' : ''}], nodes [${[...new Set(r.nodes)].join(', ')}]`);
  check(`${kind}: ${used.length} takes used and never the same one twice in a row`, used.length >= 2 && repeats(r.takes) === 0,
    `${used.join(', ')}; ${repeats(r.takes)} repeat(s)`);
}
// a real click after loading plays a take too
const realTap = await tap(page, '#bottom-nav a[href="/track"]');
const realTake = await page.evaluate(() => window.__uiSfx.log.at(-1)?.take);
check('a real tap on a tab plays a recorded take', one(realTap, 'nav') && realTake !== 'synth', `${fmt(realTap)}; take ${realTake}`);
await page.goto(BASE + '/', { waitUntil: 'load' }); await page.waitForTimeout(2500);
await page.keyboard.press('Shift');
// the controls need the takes loaded on this fresh page, or they would "fail" for the wrong reason
let pre = { takes: [], nodes: [] };
for (let i = 0; i < 12 && !fileOk(pre); i++) { if (i) await page.waitForTimeout(1500); pre = await playMany('tap', 4); }
check('precondition for the controls: on the reloaded page the tap plays recorded takes', fileOk(pre), `takes [${pre.takes.join(' ')}]`);
await setFlags(page, { synthOnly: true });
const synthCtl = await playMany('tap', 6);
await resetFlags(page);
control('a player that never uses the files (the synth only) plays no recorded take', fileOk(synthCtl), `takes [${synthCtl.takes.join(' ')}], nodes [${[...new Set(synthCtl.nodes)].join(', ')}]`);
await setFlags(page, { noVariety: true });
const sameCtl = await playMany('tap', 50);
await resetFlags(page);
check('the same-take control plays recorded takes (not the synth)', sameCtl.takes.length === 50 && !sameCtl.takes.includes('synth'), `${sameCtl.takes.length} plays`);
control('a player that always picks the same take repeats it', [...new Set(sameCtl.takes)].length >= 2 && repeats(sameCtl.takes) === 0,
  `${[...new Set(sameCtl.takes)].join(', ')}; ${repeats(sameCtl.takes)} repeat(s)`);

// ── 10. Length and loudness (rendered offline, so the numbers are the real waveforms) ──
console.log(`\n${C.b}Sound files and levels${C.x}`);
const levels = await page.evaluate(async (KINDS) => {
  const m = await import('/src/lib/uiSfx.ts');
  const rate = 44100;
  const measure = async (draw) => {
    const oc = new OfflineAudioContext(1, rate * 1, rate);
    await draw(oc);
    const data = (await oc.startRendering()).getChannelData(0);
    let peak = 0, first = -1, last = -1;
    for (let i = 0; i < data.length; i++) { const a = Math.abs(data[i]); if (a > peak) peak = a; if (a > 0.001) { if (first < 0) first = i; last = i; } }
    // attack: from the first sound to the first sample at half the peak
    let half = first; while (half >= 0 && half < data.length && Math.abs(data[half]) < peak / 2) half++;
    // loudness: RMS from where it rises past -30 dB of its peak to where it falls under -50 dB (as the master script)
    let a = 0; while (a < data.length && Math.abs(data[a]) < peak * 0.0316) a++;
    let b = data.length - 1; while (b > a && Math.abs(data[b]) < peak * 0.00316) b--;
    let sq = 0; for (let i = a; i <= b; i++) sq += data[i] * data[i];
    const rmsDb = 20 * Math.log10(Math.sqrt(sq / Math.max(1, b - a + 1)) || 1e-9);
    return { peak, rmsDb, ms: first < 0 ? 0 : ((last - first) / rate) * 1000, onsetMs: first < 0 ? NaN : (first / rate - 0.01) * 1000, attackMs: first < 0 ? NaN : ((half - first) / rate) * 1000 };
  };
  const file = async (oc, path) => oc.decodeAudioData(await (await fetch(`/sounds/${path}.mp3`)).arrayBuffer());
  const out = {};
  for (const kind of KINDS) {
    out[`${kind} (synth)`] = { kind, ...(await measure((oc) => m.scheduleUiSound(oc, kind, 0.01))) };
    for (const take of m.uiTakes(kind)) out[take] = { kind, ...(await measure(async (oc) => m.scheduleUiSound(oc, kind, 0.01, await file(oc, `ui/${take}`)))) };
  }
  // the quietest celebration cue: winSfx sfx.tick(), odometer_tick at gain 0.45
  const ref = await measure(async (oc) => {
    const s = oc.createBufferSource(); s.buffer = await file(oc, 'odometer_tick');
    const g = oc.createGain(); g.gain.value = 0.45; s.connect(g).connect(oc.destination); s.start(0.01); s.stop(0.08);
  });
  // a long file through the UI player is cut to the sound's limit
  const capped = await measure(async (oc) => m.scheduleUiSound(oc, 'tap', 0.01, await file(oc, 'card_pop')));
  // controls: a celebration cue (card_pop as winSfx plays it, up to 0.45 s), a slow-attack file,
  // and the loudest take 5x louder
  const longCue = await measure(async (oc) => {
    const s = oc.createBufferSource(); s.buffer = await file(oc, 'card_pop');
    const g = oc.createGain(); g.gain.value = 0.6; s.connect(g).connect(oc.destination); s.start(0.01, 0.015); s.stop(0.46);
  });
  const swell = await measure(async (oc) => {
    const s = oc.createBufferSource(); s.buffer = await file(oc, 'ui/success_1');
    const g = oc.createGain(); g.gain.setValueAtTime(0.0001, 0.01); g.gain.linearRampToValueAtTime(0.18, 0.09);
    s.connect(g).connect(oc.destination); s.start(0.01); s.stop(0.25);
  });
  const loud = await measure(async (oc) => {
    const boost = oc.createGain(); boost.gain.value = 5; boost.connect(oc.destination);
    const proxy = { destination: boost, createGain: () => oc.createGain(), createOscillator: () => oc.createOscillator(), createBufferSource: () => oc.createBufferSource() };
    m.scheduleUiSound(proxy, 'tap', 0.01, await file(oc, 'ui/tap_1'));
  });
  // a take left 3 dB hotter than the others (an unmatched file)
  const hot = await measure(async (oc) => {
    const boost = oc.createGain(); boost.gain.value = 1.413; boost.connect(oc.destination);
    const proxy = { destination: boost, createGain: () => oc.createGain(), createOscillator: () => oc.createOscillator(), createBufferSource: () => oc.createBufferSource() };
    m.scheduleUiSound(proxy, 'tap', 0.01, await file(oc, 'ui/tap_2'));
  });
  return { out, ref, capped, longCue, swell, loud, hot };
}, KINDS);
// audible: at least 2 ms over the floor and a peak of at least 0.02 (Kenney's click_002 and click_004
// are real 4 ms clicks; the old "> 5 ms" floor was written for the synth and failed them)
const lenOk = (r, limit) => r.ms >= 2 && r.peak >= 0.02 && r.ms <= limit;
const attackOk = (r) => r.onsetMs <= 5 && r.attackMs <= 12;
for (const [k, r] of Object.entries(levels.out)) {
  const lim = LIMIT_MS[r.kind];
  check(`${k}: audible, ${r.ms.toFixed(0)} ms (2-${lim}), onset ${r.onsetMs.toFixed(1)} ms (<= 5), half level after ${r.attackMs.toFixed(1)} ms (<= 12), peak ${r.peak.toFixed(3)} under the quietest celebration cue ${levels.ref.peak.toFixed(3)}`,
    lenOk(r, lim) && attackOk(r) && r.peak < levels.ref.peak);
}
check(`a long file played as a tap is cut to ${levels.capped.ms.toFixed(0)} ms (<= 80)`, lenOk(levels.capped, 80));
control(`a celebration cue (card_pop) runs ${levels.longCue.ms.toFixed(0)} ms, past the 250 ms limit`, lenOk(levels.longCue, 250));
control(`a take faded in over 80 ms reaches half level after ${levels.swell.attackMs.toFixed(1)} ms`, attackOk(levels.swell));
control(`the loudest take (tap_1) at 5x peaks ${levels.loud.peak.toFixed(3)}`, levels.loud.peak < levels.ref.peak);
// loudness matched: the takes of one sound within 1.5 dB of each other, and all takes within 2 dB
const takeRows = Object.entries(levels.out).filter(([k]) => !k.includes('synth'));
const spread = (rows) => { const v = rows.map(([, r]) => r.rmsDb); return Math.max(...v) - Math.min(...v); };
for (const kind of KINDS) {
  const rows = takeRows.filter(([, r]) => r.kind === kind);
  check(`${kind}: its takes are loudness-matched within ${spread(rows).toFixed(2)} dB (<= 1.5)`, spread(rows) <= 1.5,
    rows.map(([k, r]) => `${k} ${r.rmsDb.toFixed(1)} dB`).join(', '));
}
check(`all ${takeRows.length} takes are loudness-matched within ${spread(takeRows).toFixed(2)} dB (<= 2)`, spread(takeRows) <= 2);
const hotRows = [...takeRows.filter(([k]) => k === 'tap_1' || k === 'tap_3'), ['tap_2 +3 dB', levels.hot]];
control(`a tap take left 3 dB hot spreads the tap takes ${spread(hotRows).toFixed(2)} dB`, spread(hotRows) <= 1.5);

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

// ── 11. Scroll and page load controls (need the listener built differently) ──
console.log(`\n${C.b}Scrolling${C.x}`);
const touchScroll = async (p) => {
  await p.goto(BASE + '/', { waitUntil: 'load' }); await p.waitForTimeout(3000);
  // a real key press unlocks the audio (as a first touch would), so a sound WOULD be allowed
  await p.keyboard.press('Shift');
  const card = visible(p, WATER_CARD);
  await card.scrollIntoViewIfNeeded();
  await p.waitForTimeout(400);
  // a fresh page may still move or be covered on a busy machine: measure once the button really is under the point
  let x, y0, onButton = false;
  for (let i = 0; i < 40 && !onButton; i++) {
    if (i) { await p.waitForTimeout(300); await card.scrollIntoViewIfNeeded(); }
    const box = await card.boundingBox();
    if (!box) continue;
    x = box.x + box.width / 2; y0 = box.y + box.height / 2;
    onButton = await p.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest('button')?.textContent?.match(/tap to add/i), [x, y0]);
  }
  if (!onButton) console.log('  over the button:', await p.evaluate(([x, y]) => document.elementFromPoint(x, y)?.outerHTML.slice(0, 200), [x, y0]));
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
