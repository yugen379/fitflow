// Vite for the streak evidence harness (zz-preview/streak/streak.html). Port 5470; CONTROL=noroll serves the
// same page on 5471 with the roll removed (zz-preview/streak/controlRoll.tsx), for the failing control.
import { defineConfig, mergeConfig } from 'vite';
import base from '../vite.config';
import { fileURLToPath } from 'node:url';
const here = (f) => fileURLToPath(new URL(f, import.meta.url));
const control = process.env.CONTROL === 'noroll';
export default defineConfig(async (env) => {
  const cfg = typeof base === 'function' ? await base(env) : base;
  return mergeConfig(cfg, {
    root: here('..'),
    resolve: { alias: [
      { find: /^(\.\.\/)+hooks\/useAuth$/, replacement: here('./mockAuth.ts') },
      { find: /^\.\/useAuth$/, replacement: here('./mockAuth.ts') },
      { find: /^(\.\.\/)+services\/xpService$/, replacement: here('./qa/mockXp.ts') },
      { find: /^(\.\.\/)+services\/leagueService$/, replacement: here('./qa/mockLeague.ts') },
      { find: /^(\.\/|\.\/celebrate\/)categoryStreaks$/, replacement: here('./qa/mockCat.ts') },
      { find: /^(\.\.\/)?(\.\/)?winData$/, replacement: here('./streak/mockWinStreak.ts') },
      ...(control ? [{ find: /^\.\/StreakFxRoll$/, replacement: here('./streak/controlRoll.tsx') }] : []),
    ] },
    // STREAK_PORT: streak-shots.mjs picks a free port in 5470-5479
    server: { port: Number(process.env.STREAK_PORT) || (control ? 5471 : 5470), strictPort: true, host: '127.0.0.1', hmr: false },
  });
});
