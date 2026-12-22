// Shared by the proofs that open a page on their own Vite dev server.
//
// On the first open of a server with no dependency cache, Vite crawls every .html file in the repo (about 23: zz-preview,
// dist, android...) and holds all files until that scan and the pre-bundling are done: 50-105 s measured on
// 2026-12-22, longer than the proofs' page.goto timeouts. So each proof names what it opens, and opens it once first.
//
// A harness page is virtual (it is served by the proof's plugin), and Vite skips an `entries` path that is not a file:
// harnessDeps gives it the harness's own imports instead.

/** `optimizeDeps` for a harness: its /src imports are what Vite scans, its package imports are pre-bundled. */
export const harnessDeps = (code) => {
  const entries = new Set();
  const include = new Set();
  for (const [, id] of code.matchAll(/^\s*import\s+(?:[^'"]*?\sfrom\s+)?['"]([^'"]+)['"]/gm)) {
    if (/^\/src\/.+\.(tsx?|jsx?)$/.test(id)) entries.add(id.slice(1));
    else if (/^(@[\w-]+\/)?[a-z][\w.-]*(\/|$)/i.test(id) && !id.startsWith('virtual:')) include.add(id);
  }
  if (!entries.size) throw new Error('harnessDeps: no /src import found in the harness');
  return { entries: [...entries], include: [...include] };
};

/** Opens the page once in a context of its own and closes it: no check runs here, and nothing it does is measured. */
export const warmPage = async (browser, url, timeout = 300000) => {
  const t0 = Date.now();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    const page = await ctx.newPage();
    await page.goto(url, { waitUntil: 'load', timeout });
    // lazily loaded parts may still ask for a dependency; a page that never goes idle is fine
    await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
  } finally { await ctx.close(); }
  console.log(`dev server warm after ${((Date.now() - t0) / 1000).toFixed(1)} s`);
};
