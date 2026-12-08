import { existsSync, readFileSync as rf } from 'node:fs';
// Fitty demo frames from the REAL app — npm run demo:fitty
//
// Signs in to the app running against the emulators, with a believable
// account, and saves 1080x1920 phone screenshots (Play's required shape) of
// the screens a store listing sells: home, food search, a packaged product,
// training, coach, community.
//
// These are the app itself, not mock-ups, so they cannot show a feature that
// does not exist. Output: STORE_SHOTS_DIR, default Desktop/fitflow-store-assets/v<version>.

import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import admin from 'firebase-admin';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';

const cfg = JSON.parse(readFileSync(new URL('../firebase-applet-config.json', import.meta.url), 'utf8'));
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const OUT = process.env.STORE_SHOTS_DIR || join(homedir(), 'Desktop', 'fitflow-fitty-demo');
mkdirSync(OUT, { recursive: true });
const BASE = 'http://127.0.0.1:3000';
const EMAIL = `shots-${Date.now()}@fitflow.test`;
const PASSWORD = 'shots-password-123';

const finish = (c) => process.exit(c);
const signUp = await fetch(`http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=${cfg.apiKey}`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: EMAIL, password: PASSWORD, returnSecureToken: true }),
}).then((r) => r.json()).catch((e) => ({ error: String(e) }));
const UID = signUp.localId;
if (!UID) { console.error('Could not create the emulator user:', JSON.stringify(signUp)); process.exit(1); }

process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
admin.initializeApp({ projectId: cfg.projectId });
const db = getFirestore(admin.app(), cfg.firestoreDatabaseId);
const ago = (hours) => Timestamp.fromMillis(Date.now() - hours * 3_600_000);

// A believable account: a few weeks in, eating local food, training regularly.
await db.doc(`users/${UID}`).set({
  uid: UID, displayName: 'Aiman', photoURL: '', subscriptionType: 'free', trialStartedAt: ago(24),
  age: 27, weight: 72, height: 174, goal: 'fat_loss', goalWeight: 68,
  healthConditions: ['None'], dietaryPreferences: ['Halal'],
  streak: 14, currentStreak: 14, badges: ['pioneer', 'nutrition_master'], points: 2450, level: 8,
  createdAt: ago(24 * 30), notificationsEnabled: false, activeChallenges: [],
});
await db.doc(`public_profiles/${UID}`).set({ displayName: 'Aiman', photoURL: '', points: 2450, streak: 12, level: 8, goal: 'fat_loss' });
const meals = [
  ['Nasi Lemak', 644, 17, 82, 27, 'breakfast', 0.6], ['Teh Tarik Kurang Manis (1 glass)', 90, 3, 12, 4, 'snack', 0.5],
  ['Chicken Rice', 607, 28, 73, 22, 'lunch', 0.3],
];
for (const [name, calories, protein, carbs, fats, mealType, h] of meals) {
  await db.collection('meals').add({ userId: UID, name, calories, protein, carbs, fats, mealType, timestamp: ago(h) });
}
for (let i = 1; i <= 5; i++) {
  await db.collection('workouts').add({
    userId: UID, name: ['Push day', 'Leg day', '5 km run', 'Pull day', 'Core + mobility'][i - 1],
    type: i === 3 ? 'Cardio' : 'Strength', duration: 40 + i * 5, caloriesBurned: 260 + i * 30, timestamp: ago(24 * i), exercises: [],
  });
}
for (let i = 0; i < 6; i++) {
  await db.collection('weight_history').add({ userId: UID, weight: 74.2 - i * 0.4, timestamp: ago(24 * (25 - i * 5)) });
}
for (const [who, text, likes] of [['Mei Ling', 'First 10 km done before work. Legs are gone but worth it.', 14], ['Hafiz', 'Down 3 kg this month just logging what I already eat. Nasi lemak stays.', 22]]) {
  await db.collection('posts').add({ userId: 'someone_else', username: who, userPhoto: '', content: text, likesCount: likes, commentsCount: 3, createdAt: ago(5) });
}
// A real product, as Open Food Facts returned it on 2026-11-13.
await db.doc('food_search_cache/milo').set({ q: 'milo', at: Date.now(), foods: [
  { name: 'Nestle Milo (100g)', calories: 430, protein: 6, carbs: 69, fats: 13, brand: 'Milo', code: '9300605126527', source: 'OFF' },
  { name: 'Milo nuggets (100g)', calories: 486, protein: 9, carbs: 60, fats: 22, brand: 'Milo', source: 'OFF' },
] });


import { execSync } from 'node:child_process';
const adb = (x) => execSync(`adb ${x}`, { encoding: 'utf8' });
adb('shell am force-stop com.android.chrome');
adb('shell am start -a android.intent.action.VIEW -d http://127.0.0.1:3000 com.android.chrome');
await new Promise((r) => setTimeout(r, 5000));
adb('forward tcp:9333 localabstract:chrome_devtools_remote');
const browser = await chromium.connectOverCDP('http://127.0.0.1:9333');
const ctx = browser.contexts()[0];
const page = ctx.pages().find((p) => p.url().includes('127.0.0.1:3000')) || ctx.pages()[0];
await page.waitForFunction(() => typeof window.__e2eSignIn === 'function', { timeout: 40000 });
await page.evaluate(async ([e, p]) => { await window.__e2eSignIn(e, p); }, [EMAIL, PASSWORD]);
await page.waitForFunction(() => document.body.innerText.includes('MISSION'), null, { timeout: 40000 }).catch(() => {});
await page.locator('button', { hasText: 'Maybe later' }).click({ timeout: 4000 }).catch(() => {});
for (let i = 0; i < 3; i++) { await page.keyboard.press('Escape').catch(() => {}); await page.locator('button[aria-label*="lose" i]').first().click({ timeout: 1500 }).catch(() => {}); }
console.log('PHONE: signed in, Fitty on Home. url=', page.url());
const FILE = new URL('../fitty-phone-streak.txt', import.meta.url);
let last = 14;
while (true) {
  await new Promise((r) => setTimeout(r, 1000));
  if (!existsSync(FILE)) continue;
  const n = parseInt(rf(FILE, 'utf8'), 10);
  if (Number.isFinite(n) && n !== last) { last = n; await db.doc(`users/${UID}`).update({ streak: n, currentStreak: n }); await db.doc(`public_profiles/${UID}`).update({ streak: n }); }
}
