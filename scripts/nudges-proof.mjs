// Fitty nudges proof — npm run proof:nudges
//
// The daily engagement push (functions/src/pushJobs.ts decideNudge, the
// workout reminder, fittyNudgeLines.ts, nudgeTiming.ts, nudgeLearning.ts),
// driven over simulated days of half-hourly job runs. Pure: no emulator.
//
// Every check runs twice:
//   1. on the real code, where it must PASS, and
//   2. as a CONTROL on a copy of functions/src with the old behaviour put back
//      (written to functions/.proof-variants/, deleted afterwards), where the
//      same check must FAIL. A control that cannot apply its edit stops the run.

process.env.GCLOUD_PROJECT ||= 'demo-fitflow'; // firebase-admin is imported (never called)
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';

const C = { g: '\x1b[32m', r: '\x1b[31m', d: '\x1b[2m', b: '\x1b[1m', x: '\x1b[0m' };
let pass = 0, fail = 0;
const out = (ok, label, detail) => {
  if (ok) pass++; else fail++;
  console.log(`  ${ok ? `${C.g}PASS${C.x}` : `${C.r}FAIL${C.x}`} ${label}${detail ? ` ${C.d}— ${String(detail).slice(0, 240)}${C.x}` : ''}`);
};
const section = (s) => console.log(`\n${C.b}${s}${C.x}`);

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(ROOT, 'functions', 'src');
const VARIANTS = join(ROOT, 'functions', '.proof-variants');

const loadFrom = async (dir) => {
  const imp = (f) => import(pathToFileURL(join(dir, f)).href);
  const [jobs, lines, timing, learning] = await Promise.all([
    imp('pushJobs.ts'), imp('fittyNudgeLines.ts'), imp('nudgeTiming.ts'), imp('nudgeLearning.ts'),
  ]);
  return { ...jobs, ...lines, ...timing, ...learning };
};

/** A copy of functions/src with `edits` applied; each edit must match exactly once. */
const variant = async (name, edits) => {
  const dir = join(VARIANTS, name);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  for (const f of readdirSync(SRC)) if (f.endsWith('.ts')) cpSync(join(SRC, f), join(dir, f));
  for (const { file, from, to } of edits) {
    const p = join(dir, file);
    const src = readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
    const n = src.split(from).length - 1;
    if (n !== 1) throw new Error(`control "${name}": edit in ${file} matched ${n} times: ${from.slice(0, 80)}`);
    writeFileSync(p, src.replace(from, to));
  }
  return loadFrom(dir);
};

const REAL = await loadFrom(SRC);

/** Runs `check(M)` on the real code (must pass) and on the control (must fail). */
const proven = async (label, check, controlName, edits) => {
  let r;
  try { r = await check(REAL); } catch (e) { r = { ok: false, detail: `threw ${e?.message}` }; }
  out(r.ok, label, r.detail);
  const M = await variant(controlName, edits);
  let c;
  try { c = await check(M); } catch (e) { c = { ok: false, detail: `threw ${e?.message}` }; }
  out(!c.ok, `CONTROL (${controlName}): the same check FAILS on the old behaviour`, c.ok ? 'control passed: the check cannot fail' : c.detail);
};

// ── Simulation ───────────────────────────────────────────────────────────────
const HOUR = 3_600_000, DAY = 86_400_000;
const START = Date.UTC(2026, 11, 1, 0, 0);
const localOf = (t, tz) => new Date(t + tz * HOUR);
const dayKeyOf = (t, tz) => localOf(t, tz).toISOString().slice(0, 10);
const ord = (k) => Math.floor(Date.parse(`${k}T00:00:00Z`) / DAY);

/**
 * One user through `days` local days of half-hourly runs of both jobs.
 * plan(dayIdx) → { act: localHour | null, meal?: boolean }.
 */
const simulate = (M, { uid = 'u', tz = 0, days = 20, plan, base = {} }) => {
  const u = { fcmToken: 't', tzOffsetHours: tz, currentStreak: 0, ...base };
  const sends = [];
  const day0 = ord(dayKeyOf(START, tz));
  for (let t = START; t < START + days * DAY; t += 30 * 60_000) {
    const loc = localOf(t, tz);
    const today = dayKeyOf(t, tz);
    const dIdx = ord(today) - day0;
    const p = plan(dIdx) || {};
    if (loc.getUTCMinutes() < 30 && p.act === loc.getUTCHours()) {
      if (u.lastActiveDay !== today) {
        const gap = u.lastActiveDay ? ord(today) - ord(u.lastActiveDay) : null;
        u.currentStreak = gap === 1 ? u.currentStreak + 1 : 1;
        u.lastActiveDay = today;
        u.winbackLastTier = 0;
        // learnActivityHour: first action of the day only.
        if (!(u.activityHours && today in u.activityHours)) Object.assign(u, M.activityUpdateFor(u, today, t));
      }
      if (p.meal) u.lastMealAt = { toMillis: () => t };
    }
    // Workout reminders: the job only reads users whose reminder hour is 30 minutes out.
    if (u.preferredWorkoutTime && M.pushFieldsFor(u).pushReminderHourUtc === new Date(t + 30 * 60_000).getUTCHours()) {
      const r = M.decideWorkoutReminder(u, t, uid);
      if (r) { sends.push({ type: r.type, day: today, hour: loc.getUTCHours(), dIdx }); Object.assign(u, r.update); }
    }
    const n = M.decideNudge(u, t, uid);
    if (n) {
      sends.push({ type: n.type, day: today, hour: loc.getUTCHours(), dIdx, lineId: n.data?.lineId, title: n.title, body: n.body });
      Object.assign(u, n.update);
    }
  }
  return { sends, user: u };
};

let seed = 9157;
// High bits only: the low bits of this LCG alternate 0,1,0,1.
const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return Math.floor((seed / 0x80000000) * n); };
const TZS = [-8, -3.5, 0, 1, 5.5, 5.75, 8, 9.5, 12.75];

console.log(`\n${C.b}── Fitty nudges proof ──${C.x}`);

// ── 1. Learning the usual hour ───────────────────────────────────────────────
section('1 · Learning the usual hour (learnActivityHour → activityHours → median)');
await proven('first activity of each day wins, 14-day window, median of the hours',
  (M) => {
    let u = { tzOffsetHours: 8 };
    // Day d: first action at local hour H[d], a second action later the same day.
    const H = [6, 18, 18, 19, 17, 18, 20, 18, 7, 18, 19, 18, 18, 17, 21, 18];
    for (let d = 0; d < H.length; d++) {
      const day = new Date(Date.UTC(2026, 11, 1 + d)).toISOString().slice(0, 10);
      const at = Date.UTC(2026, 11, 1 + d, H[d] - 8, 5);
      for (const later of [0, 3 * HOUR]) Object.assign(u, M.activityUpdateFor(u, day, at + later));
    }
    const days = Object.keys(u.activityHours).sort();
    // Last 14 days = days 2..15: hours sorted → 7,17,17,18,18,18,18,18,18,18,19,19,20,21; lower median (index 6) = 18.
    const ok = days.length === 14 && days[0] === '2026-12-03' && u.activityHours['2026-12-09'] === 7 &&
      u.usualActivityHour === 18 && M.usualHourOf({ '2026-12-01': 9, '2026-12-02': 10 }) === null;
    return { ok, detail: JSON.stringify(u.activityHours) + ` usual=${u.usualActivityHour}` };
  },
  'last-write-wins', [{ file: 'nudgeTiming.ts', from: 'if (!(day in map)) map[day] = hour;', to: 'map[day] = hour;' }]);

// ── 2. Timing ────────────────────────────────────────────────────────────────
section('2 · Timing: the reminder goes shortly before the learned hour');
const trainsAt18 = (M, tz) => simulate(M, { uid: `t18_${tz}`, tz, days: 16, plan: (d) => (d === 10 ? {} : { act: 18, meal: true }) });
await proven('a user who starts at 18:00 gets the day\'s push at 17:00 local, every day after learning, in every zone',
  (M) => {
    const bad = [];
    for (const tz of TZS) {
      const { sends } = trainsAt18(M, tz);
      const learned = sends.filter((s) => s.dIdx >= 3 && s.dIdx < 15);
      const daysWith = new Set(learned.map((s) => s.dIdx));
      if (!learned.every((s) => s.hour === 17) || daysWith.size < 11) bad.push(`tz ${tz}: ${learned.map((s) => `${s.dIdx}@${s.hour}`).join(' ')}`);
    }
    return { ok: bad.length === 0, detail: bad.join(' | ') };
  },
  'ignore-learned-hour', [{ file: 'pushJobs.ts', from: 'const slot = nudgeSlotHour(usualHourOf(u.activityHours));', to: 'const slot = null as number | null;' }]);

await proven('fewer than 3 days of data: the fixed hours (streak-risk 19:00) as before',
  (M) => {
    const NOW = Date.UTC(2026, 11, 5, 19, 0);
    const u = { fcmToken: 't', tzOffsetHours: 0, currentStreak: 4, lastActiveDay: '2026-12-04', activityHours: { '2026-12-03': 9, '2026-12-04': 9 } };
    const at = (h) => M.decideNudge(u, Date.UTC(2026, 11, 5, h, 0));
    const ok = at(8) === null && at(18) === null && at(19)?.type === 'streak_risk';
    return { ok, detail: `08→${at(8)?.type} 18→${at(18)?.type} 19→${at(19)?.type}` };
  },
  'learn-from-1-day', [{ file: 'nudgeTiming.ts', from: 'export const MIN_LEARN_DAYS = 3;', to: 'export const MIN_LEARN_DAYS = 1;' }]);

await proven('the indexed slot hour (pushNudgeHourUtc) is a run hour where the local hour IS the slot, all 109 zones × 24 hours',
  (M) => {
    const bad = [];
    for (let tz = -12; tz <= 14; tz += 0.25) for (let usual = 0; usual < 24; usual++) {
      const hours = { '2026-12-01': usual, '2026-12-02': usual, '2026-12-03': usual };
      const utcH = M.pushFieldsFor({ tzOffsetHours: tz, activityHours: hours }).pushNudgeHourUtc;
      const slot = M.nudgeSlotHour(usual);
      const runs = [0, 30].map((m) => Date.UTC(2026, 11, 5, 0, 0) + utcH * HOUR + m * 60_000);
      if (!Number.isInteger(utcH) || !runs.some((t) => M.localHourAt(t, tz) === slot)) bad.push(`tz ${tz} usual ${usual} → ${utcH}`);
    }
    return { ok: bad.length === 0, detail: `${bad.length} mismatches: ${bad.slice(0, 4).join(', ')}` };
  },
  'plain-floor (the pushReminderHourUtc rule)', [{ file: 'nudgeTiming.ts', from: 'const firstRun = Math.ceil(start * 2) / 2;\n  return Math.floor(firstRun) % 24;', to: 'return Math.floor(start);' }]);

// ── 3. Quiet hours ───────────────────────────────────────────────────────────
section('3 · Quiet hours: nothing from 22:00 to 07:59 local');
await proven('users who start at every hour of the day (0-23), 9 zones, never get a push at night',
  (M) => {
    const night = [];
    let total = 0;
    for (const tz of TZS) for (let h = 0; h < 24; h++) {
      const { sends } = simulate(M, { uid: `q${h}_${tz}`, tz, days: 14, plan: (d) => (d % 4 === 3 ? {} : { act: h }) });
      total += sends.length;
      for (const s of sends) if (s.hour < 8 || s.hour >= 22) night.push(`${h}h tz${tz} → ${s.type}@${s.hour}`);
    }
    return { ok: night.length === 0 && total > 1000, detail: `${total} pushes; at night: ${night.slice(0, 4).join(', ')} (${night.length})` };
  },
  'no-clamp-no-guard', [
    { file: 'nudgeTiming.ts', from: 'return Math.min(QUIET_START - 1, Math.max(QUIET_END, usualHour - LEAD_HOURS));', to: 'return (usualHour - LEAD_HOURS + 24) % 24;' },
    { file: 'pushJobs.ts', from: 'if (!isDaytimeHour(hourLocal)) return null;', to: '' },
  ]);

// ── 4. One push a day across every kind ──────────────────────────────────────
section('4 · One push per user per local day, across every kind (workout reminder included)');
await proven('400 users, 30 days, random activity, workout reminders on: never 2 pushes in a local day',
  (M) => {
    seed = 77;
    const per = {};
    const kinds = {};
    for (let i = 0; i < 400; i++) {
      const tz = TZS[i % TZS.length];
      const actHours = Array.from({ length: 30 }, () => (rnd(3) === 0 ? null : 7 + rnd(14)));
      const meals = Array.from({ length: 30 }, () => rnd(2) === 0);
      const base = rnd(2) ? { preferredWorkoutTime: `${String(8 + rnd(12)).padStart(2, '0')}:00` } : {};
      const { sends } = simulate(M, { uid: `c${i}`, tz, days: 30, base, plan: (d) => ({ act: actHours[d], meal: meals[d] }) });
      for (const s of sends) { per[`${i}|${s.day}`] = (per[`${i}|${s.day}`] || 0) + 1; kinds[s.type] = (kinds[s.type] || 0) + 1; }
    }
    const doubles = Object.entries(per).filter(([, n]) => n > 1);
    const allKinds = ['workout_reminder', 'streak_risk', 'winback', 'meal_nudge'].every((k) => kinds[k] > 50);
    return { ok: doubles.length === 0 && allKinds, detail: `${doubles.length} days with 2+ pushes (e.g. ${doubles.slice(0, 2).map((d) => d.join('=')).join(', ')}); kinds ${JSON.stringify(kinds)}` };
  },
  'per-kind-guards-only', [{ file: 'pushJobs.ts', from: 'u.lastNudgeDay === localDay || u.streakRiskNotifiedDate', to: 'u.streakRiskNotifiedDate' }]);

// ── 5. Five days, then pause ─────────────────────────────────────────────────
section('5 · Missed-streak nudges: 1 a day for 5 days, then pause until the user is back');
const pauseUser = (M, prefs) => simulate(M, {
  uid: 'pause', tz: 8, days: 34, base: prefs ? { notifPrefs: prefs } : {},
  plan: (d) => (d <= 5 || d === 26 ? { act: 9, meal: true } : {}),
});
await proven('active days 0-5, away 6-25, back on 26, away again: pushes on days 6-10 and 27-31 only, one each',
  (M) => {
    const { sends } = pauseUser(M);
    const days = sends.filter((s) => s.dIdx >= 6).map((s) => s.dIdx);
    const want = [6, 7, 8, 9, 10, 27, 28, 29, 30, 31];
    const ok = JSON.stringify(days) === JSON.stringify(want) && sends.find((s) => s.dIdx === 6)?.type === 'streak_risk' &&
      sends.filter((s) => s.dIdx >= 7 && s.dIdx <= 10).every((s) => s.type === 'winback');
    return { ok, detail: sends.filter((s) => s.dIdx >= 6).map((s) => `d${s.dIdx}:${s.type}@${s.hour}`).join(' ') };
  },
  'old-30-day-win-back-window', [{ file: 'pushJobs.ts', from: 'export const COMEBACK_DAYS = 5;', to: 'export const COMEBACK_DAYS = 30;' }]);

// ── 6. Opt-outs ──────────────────────────────────────────────────────────────
section('6 · notifPrefs opt-outs are respected');
await proven('streak / comeback / meals switched off: that kind never arrives; all off: nothing at all',
  (M) => {
    const early = (prefs) => simulate(M, { uid: 'early', tz: 0, days: 12, base: prefs ? { notifPrefs: prefs } : {}, plan: (d) => (d === 8 ? {} : { act: 6 }) });
    const typesOf = (r) => new Set(r.sends.map((s) => s.type));
    const on = new Set([...typesOf(pauseUser(M)), ...typesOf(early())]);
    const noStreak = new Set([...typesOf(pauseUser(M, { streak: false })), ...typesOf(early({ streak: false }))]);
    const noComeback = new Set([...typesOf(pauseUser(M, { comeback: false })), ...typesOf(early({ comeback: false }))]);
    const noMeals = new Set([...typesOf(pauseUser(M, { meals: false })), ...typesOf(early({ meals: false }))]);
    const allOff = { streak: false, comeback: false, meals: false, social: false };
    const none = pauseUser(M, allOff).sends.length + early(allOff).sends.length;
    const ok = ['streak_risk', 'winback', 'meal_nudge'].every((k) => on.has(k)) &&
      !noStreak.has('streak_risk') && !noComeback.has('winback') && !noMeals.has('meal_nudge') && none === 0 &&
      M.prefAllows({}, 'streak') && M.prefAllows({ notifPrefs: { streak: true } }, 'streak') && M.prefAllows({ notifPrefs: 'junk' }, 'meals');
    return { ok, detail: `on ${[...on]} | streak off ${[...noStreak]} | comeback off ${[...noComeback]} | meals off ${[...noMeals]} | all off ${none}` };
  },
  'prefs-ignored', [{ file: 'pushJobs.ts', from: 'return !(p && typeof p === "object" && p[key] === false);', to: 'return true;' }]);

// ── 7. Variety ───────────────────────────────────────────────────────────────
section('7 · Variety: never the same line twice in a row');
await proven('300 users × 40 days: no user gets the same line twice in a row, and every line gets used',
  (M) => {
    seed = 5150;
    let repeats = 0, pushes = 0;
    const used = new Set();
    for (let i = 0; i < 300; i++) {
      const acts = Array.from({ length: 40 }, () => (rnd(3) === 0 ? null : 8 + rnd(12)));
      const { sends } = simulate(M, { uid: `v${i}`, tz: TZS[i % TZS.length], days: 40, plan: (d) => ({ act: acts[d] }) });
      const lines = sends.filter((s) => s.lineId).map((s) => s.lineId);
      pushes += lines.length;
      lines.forEach((l, k) => { used.add(l); if (k && l === lines[k - 1]) repeats++; });
    }
    const all = Object.keys(M.LINE_BY_ID);
    const unused = all.filter((l) => !used.has(l));
    return { ok: repeats === 0 && unused.length === 0 && pushes > 3000, detail: `${pushes} pushes, ${repeats} back-to-back repeats, unused: ${unused.join(',')}` };
  },
  'ignore-last-line', [{ file: 'fittyNudgeLines.ts', from: 'const pool = bank.filter((l) => l.id !== lastId);', to: 'const pool = bank.filter(() => true);' }]);

// ── 8. The copy bank ─────────────────────────────────────────────────────────
section('8 · The copy bank: 8+ lines a kind, six languages, placeholders, no shame');
const LANGS = ['en', 'ms', 'id', 'es', 'pt', 'hi'];
await proven('every line, every language: present, translated, right placeholders, passes the no-shame word list',
  (M) => {
    const bad = [];
    const ids = new Set();
    for (const [kind, bank] of Object.entries(M.FITTY_LINES)) {
      if (bank.length < 8) bad.push(`${kind} has ${bank.length} lines`);
      for (const line of bank) {
        if (ids.has(line.id)) bad.push(`dup ${line.id}`);
        ids.add(line.id);
        for (const part of ['title', 'body']) for (const l of LANGS) {
          const s = line[part][l];
          if (typeof s !== 'string' || !s.trim()) { bad.push(`${line.id}.${part}.${l} missing`); continue; }
          if (l !== 'en' && s === line[part].en) bad.push(`${line.id}.${part}.${l} untranslated`);
          const ph = (s.match(/\{\w+\}/g) || []).filter((p) => !M.LINE_VARS[kind].includes(p));
          if (ph.length) bad.push(`${line.id}.${part}.${l} placeholder ${ph}`);
          if ((s.match(/\{\w+\}/g) || []).join() !== (line[part].en.match(/\{\w+\}/g) || []).join()) bad.push(`${line.id}.${part}.${l} placeholders differ from English`);
          const hits = M.shameHits(s);
          if (hits.length) bad.push(`${line.id}.${part}.${l} "${hits.join('/')}"`);
          if (s.length > (part === 'title' ? 48 : 110)) bad.push(`${line.id}.${part}.${l} too long (${s.length})`);
        }
      }
    }
    return { ok: bad.length === 0 && Object.keys(M.FITTY_LINES).length === 3, detail: bad.slice(0, 6).join('; ') };
  },
  'old-shaming-streak-line', [{
    file: 'fittyNudgeLines.ts',
    from: '    {\n      id: "streak.8",',
    to: '    { id: "streak.9", title: { en: "🔥 Your {n}-day streak ends at midnight", ms: "🔥 Rentetan {n} hari anda tamat tengah malam ini", id: "🔥 Streak {n} harimu berakhir tengah malam", es: "🔥 Tu racha de {n} días termina a medianoche", pt: "🔥 Sua sequência de {n} dias acaba à meia-noite", hi: "🔥 आपकी {n} दिन की स्ट्रीक आधी रात को खत्म हो जाएगी" }, body: { en: "Don\'t lose it now — a quick log keeps your {n}-day streak alive.", ms: "Jangan lepaskan sekarang — satu log ringkas mengekalkan rentetan {n} hari anda.", id: "Jangan sampai hilang — satu catatan singkat menjaga streak {n} harimu.", es: "No la pierdas ahora: un registro rápido mantiene viva tu racha de {n} días.", pt: "Não perca agora — um registro rápido mantém viva sua sequência de {n} dias.", hi: "इसे अभी मत खोइए — एक छोटा सा लॉग आपकी {n} दिन की स्ट्रीक बचा लेगा।" } },\n    {\n      id: "streak.8",',
  }]);

// Each language's word list catches that language's shaming words (so the
// scan of the other five is not English-only).
const samples = { en: 'Don\'t lose your streak', ms: 'Jangan malas', id: 'Streak hilang', es: 'No la pierdas', pt: 'Não perca agora', hi: 'इसे मत खोइए' };
const missedSamples = Object.entries(samples).filter(([, s]) => REAL.shameHits(s).length === 0).map(([l]) => l);
out(missedSamples.length === 0, 'the no-shame list catches a shaming sentence in each of the six languages', missedSamples.join(','));

// ── 9. Rendering ─────────────────────────────────────────────────────────────
section('9 · Rendering');
{
  const NOW = Date.UTC(2026, 11, 5, 19, 0);
  const u = (language) => ({ fcmToken: 't', tzOffsetHours: 0, currentStreak: 7, lastActiveDay: '2026-12-04', language });
  const en = REAL.decideNudge(u('en'), NOW, 'r1');
  const ms = REAL.decideNudge(u('ms'), NOW, 'r1');
  out(en && ms && en.data.lineId === ms.data.lineId && en.title !== ms.title && !/\{n\}/.test(en.title + en.body + ms.title + ms.body) &&
    REAL.LINE_BY_ID[en.data.lineId].title.ms.replace('{n}', '7') === ms.title,
    'same line for the same user and day in any language; {n} filled', `${en?.title} | ${ms?.title}`);
  out(en?.exp?.copy.experimentId === 'fitty_lines_v1' && en.exp.copy.arm === en.data.lineId && en.exp.dayKey === '2026-12-05' &&
    REAL.decideNudge(u('en'), NOW).exp === undefined,
    'a scheduled push logs its line as the copy arm (pushLog); no uid, no tag', JSON.stringify(en?.exp));
  out(JSON.stringify(en.update) === JSON.stringify({ lastNudgeDay: '2026-12-05', lastNudgeLineId: en.data.lineId, streakRiskNotifiedDate: '2026-12-05' }),
    'the stamp: lastNudgeDay + lastNudgeLineId (+ the old per-kind field)', JSON.stringify(en.update));
}

rmSync(VARIANTS, { recursive: true, force: true });
console.log(`\n${fail ? C.r : C.g}${pass}/${pass + fail} passed${C.x}\n`);
process.exit(fail ? 1 : 0);
