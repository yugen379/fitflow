#!/usr/bin/env node
// The Play web bundle, built locally as CI builds it: production, native shell, no Stripe. The crash-report and food-search keys are read
// from the env file given (never printed). Then: npx cap sync android; cd android; gradlew bundleRelease; verify-android-artifact.mjs --play
//   node scripts/build-play-local.mjs <env file>
import { readFileSync, existsSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const file = readFileSync(process.argv[2], 'utf8');
const value = (k) => (file.match(new RegExp(`^${k}=(.*)$`, 'm'))?.[1] ?? '').trim().replace(/^["']|["']$/g, '');
const env = { ...process.env, VITE_NATIVE_SHELL: 'true', VITE_APP_ENV: 'production', VITE_PLAY_STORE_BUILD: 'true' };
for (const k of ['VITE_STRIPE_CHECKOUT_URL', 'VITE_STRIPE_PORTAL_URL', 'VITE_STRIPE_PRICE_MONTHLY', 'VITE_STRIPE_PRICE_YEARLY']) env[k] = '';
for (const k of ['VITE_SENTRY_DSN', 'VITE_USDA_API_KEY']) { env[k] = value(k); if (!env[k]) { console.error(`${k} is missing`); process.exit(1); } }
const r = spawnSync('npm run build', { env, stdio: 'inherit', shell: true });
if (r.status) process.exit(r.status);
// old demo rigs are for zz-preview only: not in a store build
if (existsSync('dist/animations/demo')) { rmSync('dist/animations/demo', { recursive: true }); console.log('demo rigs left out'); }
