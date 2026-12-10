// Android home-screen widget proof (static: reads files, no build, no device).
//
//   npm run proof:widget
//
// Checks the widget is wired end to end and follows the owner's colour rules
// (CLAUDE.md section 5): manifest receiver, provider XML, layouts that RemoteViews can
// inflate, the Capacitor plugin and its registration, the TS bridge (no-op on web/iOS,
// deduplicated, never throws), the Home call, the day-key format shared with
// useDayKey.ts, owner-only sticker art, a pure #000000 surface, and tier colours only
// from the four palettes. Prints PASS/FAIL per check and exits 1 on any failure.

import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const P = (...p) => join(ROOT, ...p);
const read = (rel) => {
  const f = P(rel);
  return existsSync(f) ? readFileSync(f, 'utf8').replace(/\r\n/g, '\n') : '';
};

const RES = 'android/app/src/main/res';
const JAVA = 'android/app/src/main/java/com/fitflow/app';
const manifest = read('android/app/src/main/AndroidManifest.xml');
const info = read(`${RES}/xml/fitflow_widget_info.xml`);
const small = read(`${RES}/layout/widget_fitflow_small.xml`);
const wide = read(`${RES}/layout/widget_fitflow_wide.xml`);
const bg = read(`${RES}/drawable/widget_bg.xml`);
const track = read(`${RES}/drawable/widget_bar_track.xml`);
const fill = read(`${RES}/drawable/widget_bar_fill.xml`);
const strings = read(`${RES}/values/strings.xml`);
const provider = read(`${JAVA}/widget/FitflowWidgetProvider.java`);
const plugin = read(`${JAVA}/widget/FitflowWidgetPlugin.java`);
const mainActivity = read(`${JAVA}/MainActivity.java`);
const bridge = read('src/services/widgetService.ts');
const home = read('src/pages/Home.tsx');
const dayKeyHook = read('src/hooks/useDayKey.ts');
const fittyTier = read('src/components/fitty/fittyTier.ts');
const pkg = read('package.json');

let passed = 0;
let total = 0;
const check = (name, ok, detail = '') => {
  total += 1;
  if (ok) passed += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail ? `  -> ${detail}` : ''}`);
};

// ---- 1. Manifest registration ------------------------------------------------------
const receiver = (manifest.match(/<receiver[^>]*FitflowWidgetProvider[\s\S]*?<\/receiver>/) || [''])[0];
check('manifest: receiver .widget.FitflowWidgetProvider declared', /android:name="\.widget\.FitflowWidgetProvider"/.test(receiver));
check('manifest: receiver exported="true" (the launcher must reach it)', /android:exported="true"/.test(receiver));
check('manifest: APPWIDGET_UPDATE intent-filter', /android\.appwidget\.action\.APPWIDGET_UPDATE/.test(receiver));
check('manifest: meta-data android.appwidget.provider -> @xml/fitflow_widget_info',
  /android:name="android\.appwidget\.provider"[\s\S]*?android:resource="@xml\/fitflow_widget_info"/.test(receiver));

// ---- 2. Provider XML ----------------------------------------------------------------
const attr = (xml, name) => (xml.match(new RegExp(`android:${name}="([^"]*)"`)) || [])[1];
const dp = (v) => parseInt(String(v || ''), 10);
check('provider xml: exists with <appwidget-provider>', /<appwidget-provider/.test(info));
check('provider xml: minWidth/minHeight about 2x2 (100-130dp)',
  dp(attr(info, 'minWidth')) >= 100 && dp(attr(info, 'minWidth')) <= 130 && dp(attr(info, 'minHeight')) >= 100 && dp(attr(info, 'minHeight')) <= 130,
  `${attr(info, 'minWidth')} x ${attr(info, 'minHeight')}`);
check('provider xml: resizable horizontally, up to 4 cells wide (>= 250dp)',
  /horizontal/.test(attr(info, 'resizeMode') || '') && dp(attr(info, 'maxResizeWidth')) >= 250);
const period = Number(attr(info, 'updatePeriodMillis'));
check('provider xml: updatePeriodMillis is 30 min (new day shows 0 without opening the app)', period === 1800000, String(period));
const resExists = (ref) => {
  const m = /^@(drawable|layout)\/(\w+)$/.exec(ref || '');
  if (!m) return false;
  const dirs = readdirSync(P(RES)).filter((d) => d === m[1] || d.startsWith(`${m[1]}-`));
  return dirs.some((d) => readdirSync(P(RES, d)).some((f) => f.split('.')[0] === m[2]));
};
check('provider xml: previewImage resource exists', resExists(attr(info, 'previewImage')), attr(info, 'previewImage'));
check('provider xml: initialLayout resource exists', resExists(attr(info, 'initialLayout')), attr(info, 'initialLayout'));

// ---- 3. Layouts are RemoteViews-safe and share ids ------------------------------------
const REMOTE_OK = new Set(['FrameLayout', 'LinearLayout', 'RelativeLayout', 'GridLayout', 'TextView', 'ImageView', 'ProgressBar', 'ImageButton', 'Button']);
for (const [name, xml] of [['small', small], ['wide', wide]]) {
  const tags = [...xml.matchAll(/<([A-Za-z.]+)[\s>]/g)].map((m) => m[1]).filter((t) => t !== 'xml');
  const bad = tags.filter((t) => !REMOTE_OK.has(t));
  check(`layout ${name}: only RemoteViews-safe views`, xml.length > 0 && bad.length === 0, bad.join(','));
}
const usedIds = [...new Set([...provider.matchAll(/R\.id\.(\w+)/g)].map((m) => m[1]))];
const missingIds = usedIds.flatMap((id) => [['small', small], ['wide', wide]]
  .filter(([, xml]) => !xml.includes(`@+id/${id}"`)).map(([n]) => `${n}:${id}`));
check('layouts: every R.id the provider sets exists in BOTH layouts', usedIds.length >= 8 && missingIds.length === 0, missingIds.join(','));
const usedStrings = [...new Set([...`${provider}${small}${wide}${info}${manifest}`.matchAll(/(?:R\.string\.|@string\/)(\w+)/g)].map((m) => m[1]))];
const missingStrings = usedStrings.filter((s) => !new RegExp(`<string name="${s}"`).test(strings));
check('strings: every widget string resource exists in values/strings.xml', missingStrings.length === 0, missingStrings.join(','));

// ---- 4. Pure black surface, 12dp max corners, no card-in-card -------------------------
check('background: widget_bg is a solid #000000 shape', /<solid android:color="#000000"\s*\/>/.test(bg));
const radius = dp((bg.match(/android:radius="(\d+)dp"/) || [])[1]);
check('background: corners 10-12dp', radius >= 10 && radius <= 12, String(radius));
for (const [name, xml] of [['small', small], ['wide', wide]]) {
  const bgs = [...xml.matchAll(/android:background="([^"]*)"/g)].map((m) => m[1]);
  check(`layout ${name}: one surface only (root background @drawable/widget_bg, no inner card)`,
    bgs.length === 1 && bgs[0] === '@drawable/widget_bg', bgs.join(','));
}

// ---- 5. Colours only from the owner's palettes ----------------------------------------
const TIER = ['9DFF00', 'C4122F', '8F001A', '540012', '2B010B', '0FA3A8', '0B6B6E', '062C30', '2ED4C7', 'FFD700', 'A855F7'];
const ALLOWED = new Set([...TIER, '000000', 'FFFFFF', 'CCFF00']);
const hexes = (src) => [
  ...[...src.matchAll(/#([0-9A-Fa-f]{8}|[0-9A-Fa-f]{6})(?![0-9A-Fa-f])/g)].map((m) => m[1]),
  ...[...src.matchAll(/0x([0-9A-Fa-f]{8})(?![0-9A-Fa-f])/g)].map((m) => m[1]),
].map((h) => h.toUpperCase()).map((h) => (h.length === 8 ? h.slice(2) : h));
const colourSrc = { small, wide, bg, track, fill, info, provider, plugin };
const offPalette = Object.entries(colourSrc).flatMap(([n, src]) => hexes(src).filter((h) => !ALLOWED.has(h)).map((h) => `${n}:#${h}`));
check('colours: every hex in widget files is a tier palette colour, #000000, white or #CCFF00', offPalette.length === 0, offPalette.join(','));
const tierConst = (name) => ((provider.match(new RegExp(`${name} = 0xFF([0-9A-Fa-f]{6})`)) || [])[1] || '').toUpperCase();
const tierTs = (tier) => ((fittyTier.match(new RegExp(`${tier}: \\{[\\s\\S]*?energyDark: '#([0-9A-Fa-f]{6})'`)) || [])[1] || '').toUpperCase();
const tierPairs = [['SPARK', 'spark'], ['BLAZE', 'blaze'], ['FROST', 'frost'], ['LEGEND', 'legend']];
const tierMismatch = tierPairs.filter(([j, t]) => !tierConst(j) || tierConst(j) !== tierTs(t)).map(([j, t]) => `${j}=${tierConst(j)} vs ${t}=${tierTs(t)}`);
check('colours: Java tier colours equal fittyTier.ts energyDark', tierMismatch.length === 0, tierMismatch.join(','));
check('colours: Java tier thresholds match fittyTier.ts (7 / 14 / 30)',
  /streak >= 30\) return "legend"/.test(provider) && /streak >= 14\) return "frost"/.test(provider) && /streak >= 7\) return "blaze"/.test(provider)
  && /blaze: 7,/.test(fittyTier) && /frost: 14,/.test(fittyTier) && /legend: 30,/.test(fittyTier));

// ---- 6. Owner art only -------------------------------------------------------------
const ART = {
  widget_fitty_spark: 'src/assets/fitty/stickers/thumbs.webp',
  widget_fitty_blaze: 'src/assets/fitty/stickers/tier/blaze-thumbs.webp',
  widget_fitty_frost: 'src/assets/fitty/stickers/tier/frost-thumbs.webp',
  widget_fitty_legend: 'src/assets/fitty/stickers/tier/legend-thumbs.webp',
  widget_fitty_peek: 'src/assets/fitty/stickers/peek.webp',
};
const artBad = Object.entries(ART).filter(([res, src]) => {
  const f = P(RES, 'drawable-nodpi', `${res}.webp`);
  return !existsSync(f) || !existsSync(P(src)) || !readFileSync(f).equals(readFileSync(P(src)));
}).map(([res]) => res);
check('art: each widget sticker is a byte-identical copy of an owner sticker', artBad.length === 0, artBad.join(','));
check('art: provider picks the sticker by tier and peek for the empty state',
  ['legend', 'frost', 'blaze', 'spark', 'peek'].every((t) => provider.includes(`R.drawable.widget_fitty_${t}`)));

// ---- 7. Provider behaviour ---------------------------------------------------------
check('provider: extends AppWidgetProvider in com.fitflow.app.widget',
  /^package com\.fitflow\.app\.widget;/m.test(provider) && /extends AppWidgetProvider/.test(provider));
check('provider: tap opens MainActivity with an immutable PendingIntent',
  /new Intent\(context, MainActivity\.class\)/.test(provider) && /PendingIntent\.getActivity\([\s\S]*?FLAG_IMMUTABLE/.test(provider)
  && /setOnClickPendingIntent\(R\.id\.widget_root/.test(provider));
check('provider: empty state shows "Open FitFlow"',
  /KEY_HAS_DATA, false\)\)/.test(provider) && /widget_empty, View\.VISIBLE/.test(provider) && /<string name="widget_open_app">Open FitFlow<\/string>/.test(strings));
check('provider: another day shows 0 and "Keep it going"',
  /if \(!today\) done = 0;/.test(provider) && /!today \? R\.string\.widget_keep_going/.test(provider)
  && /<string name="widget_keep_going">Keep it going<\/string>/.test(strings));
check('provider: resizes between the 2x2 and 4x2 layouts', /onAppWidgetOptionsChanged/.test(provider)
  && /OPTION_APPWIDGET_MIN_WIDTH/.test(provider) && /R\.layout\.widget_fitflow_wide/.test(provider) && /R\.layout\.widget_fitflow_small/.test(provider));
const javaKey = (provider.match(/static String todayKey\(\) \{([\s\S]*?)\n {4}\}/) || [])[1] || '';
check('day key: Java builds Y-M-D like useDayKey.ts (month + 1, no zero padding)',
  /Calendar\.MONTH\) \+ 1\)/.test(javaKey) && /DAY_OF_MONTH/.test(javaKey) && !/format|%02d|LocalDate/.test(javaKey)
  && /getMonth\(\) \+ 1\}-\$\{d\.getDate\(\)\}/.test(dayKeyHook) && !/padStart/.test(dayKeyHook));

// ---- 8. Plugin + registration ---------------------------------------------------------
check('plugin: @CapacitorPlugin(name = "FitflowWidget") with update()',
  /@CapacitorPlugin\(name = "FitflowWidget"\)/.test(plugin) && /@PluginMethod\s+public void update\(PluginCall call\)/.test(plugin));
check('plugin: update stores all five fields and refreshes every widget',
  ['streak', 'tier', 'missionDone', 'missionTotal', 'dayKey'].every((k) => plugin.includes(`"${k}"`))
  && /FitflowWidgetProvider\.refreshAll\(/.test(plugin) && /getAppWidgetIds/.test(provider));
const regAt = mainActivity.indexOf('registerPlugin(FitflowWidgetPlugin.class)');
check('MainActivity: registers FitflowWidgetPlugin before super.onCreate',
  /import com\.fitflow\.app\.widget\.FitflowWidgetPlugin;/.test(mainActivity) && regAt > 0 && regAt < mainActivity.indexOf('super.onCreate'));

// ---- 9. TS bridge -------------------------------------------------------------------
const syncBody = (bridge.match(/export const syncWidget[\s\S]*?\n\};/) || [''])[0];
check('bridge: registerPlugin(\'FitflowWidget\')', /registerPlugin<\w+>\('FitflowWidget'\)/.test(bridge));
check('bridge: Android-native only (isNativePlatform && platform android)',
  /Capacitor\.isNativePlatform\(\) && Capacitor\.getPlatform\(\) === 'android'/.test(bridge));
check('bridge: syncWidget returns before any native call on web / iOS',
  /^\s*if \(!widgetSupported\(\)\) return;/m.test(syncBody) && syncBody.indexOf('widgetSupported()') < syncBody.indexOf('FitflowWidget.update'));
check('bridge: deduplicated (same payload skipped, remembered only after success)',
  /if \(key === lastSent\) return;/.test(syncBody) && syncBody.indexOf('await FitflowWidget.update') < syncBody.indexOf('lastSent = key'));
check('bridge: errors swallowed (try/catch around the native call)', /try \{[\s\S]*FitflowWidget\.update[\s\S]*\} catch/.test(syncBody));
check('bridge: tier from the one tier rule (tierForStreak)', /tier: tierForStreak\(streak\)/.test(syncBody));

// ---- 10. Home ------------------------------------------------------------------------
check('Home: imports syncWidget', /import \{ syncWidget \} from '\.\.\/services\/widgetService';/.test(home));
const homeEffect = (home.match(/useEffect\(\(\) => \{\s*if \(loading \|\| !profile\?\.uid\) return;\s*void syncWidget\([\s\S]*?\}, \[([^\]]*)\]\);/) || []);
check('Home: one effect calls syncWidget, gated on loaded profile', homeEffect.length > 0 && (home.match(/syncWidget\(/g) || []).length === 1);
check('Home: effect re-runs on streak, mission done/total and the day',
  ['streakNow', 'mission.done', 'mission.total', 'dayKey'].every((d) => (homeEffect[1] || '').includes(d)));

// ---- 11. Hygiene ---------------------------------------------------------------------
const javaFiles = [];
const walk = (dir) => readdirSync(dir, { withFileTypes: true }).forEach((e) => (e.isDirectory() ? walk(join(dir, e.name)) : e.name.endsWith('.java') && javaFiles.push(join(dir, e.name))));
walk(P(JAVA));
const debugOn = javaFiles.filter((f) => /setWebContentsDebuggingEnabled/.test(readFileSync(f, 'utf8')));
check('hygiene: no WebView.setWebContentsDebuggingEnabled in app Java', debugOn.length === 0, debugOn.join(','));
check('package.json: proof:widget script', /"proof:widget": "node scripts\/widget-proof\.mjs"/.test(pkg));

console.log(`\n${passed}/${total} passed`);
process.exit(passed === total ? 0 : 1);
