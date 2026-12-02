/**
 * proof:voice — Coach voice typing, and the removed "Listen" buttons.
 *
 * Android's WebView has no Web Speech API, so the old Listen buttons did
 * nothing and the old mic said "not supported". Voice typing now goes through
 * @capacitor-community/speech-recognition on native and Web Speech in browsers
 * (src/lib/voiceInput.ts). This drives the browser path with a fake recogniser
 * (the native recogniser cannot run here) and checks the source for the rest.
 *
 * Run: npm run proof:voice
 */
import { readFileSync } from 'node:fs';

const C = { g: '\x1b[32m', r: '\x1b[31m', b: '\x1b[1m', d: '\x1b[2m', x: '\x1b[0m' };
let pass = 0, fail = 0;
const check = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`  ${C.g}PASS${C.x} ${name}`); }
  else { fail++; console.log(`  ${C.r}FAIL${C.x} ${name}${detail ? ` ${C.d}— ${detail}${C.x}` : ''}`); }
};
const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

// ── 1. Browser path with a fake recogniser ───────────────────────────────────
console.log(`${C.b}Voice typing (browser path)${C.x}`);
let last = null;
class FakeSR {
  constructor() { last = this; this.started = false; this.stopped = false; }
  start() { this.started = true; }
  stop() { this.stopped = true; this.onend?.(); }
  emit(...parts) { this.onresult?.({ results: parts.map((p) => [{ transcript: p }]) }); }
}
globalThis.window = { webkitSpeechRecognition: FakeSR };
const voice = await import('../src/lib/voiceInput.ts');

check('available when the browser has a recogniser', (await voice.voiceInputAvailable()) === true);
const texts = []; let ends = 0; const errors = [];
const stop = await voice.startVoiceInput({ onText: (t) => texts.push(t), onEnd: () => ends++, onError: (e) => errors.push(e) });
check('recogniser started with live (interim) results', last.started && last.interimResults === true);
check('language follows the app language (en -> en-US)', last.lang === 'en-US', last.lang);
last.emit('how much');
last.emit('how much ', 'protein');
check('text is the full phrase so far, replaced not appended', texts.at(-1) === 'how much protein' && texts.length === 2, JSON.stringify(texts));
stop();
check('stop ends the session exactly once', ends === 1 && last.stopped);
last.onend?.();
check('a second end event does not fire onEnd again', ends === 1, String(ends));

const errs2 = []; let ends2 = 0;
await voice.startVoiceInput({ onText: () => {}, onEnd: () => ends2++, onError: (e) => errs2.push(e) });
last.onerror?.({ error: 'not-allowed' }); last.onend?.();
check('a blocked microphone is reported as "denied"', errs2[0] === 'denied' && ends2 === 1, JSON.stringify(errs2));

globalThis.window = {};
check('unavailable when there is no recogniser (mic hidden)', (await voice.voiceInputAvailable()) === false);
const errs3 = []; let ends3 = 0;
await voice.startVoiceInput({ onText: () => {}, onEnd: () => ends3++, onError: (e) => errs3.push(e) });
check('starting without a recogniser reports "unavailable" and ends', errs3[0] === 'unavailable' && ends3 === 1);
check('language map covers every app language', ['en', 'ms', 'id', 'es', 'pt', 'hi'].every((l) => /^[a-z]{2}-[A-Z]{2}$/.test(voice.SPEECH_LANG[l])));

// ── 2. Source checks ─────────────────────────────────────────────────────────
console.log(`\n${C.b}Listen buttons removed, mic wired${C.x}`);
const code = (p) => src(p).split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*|\{\/\*)/.test(l)).join('\n');
const coach = code('src/pages/Coach.tsx');
// Every voice-OUTPUT control is gone app-wide (Listen buttons, Workout and Form
// Check speaker toggles, the Profile "Voice coaching" setting): none could
// work on Android. The Coach microphone is the only voice control left.
const { readdirSync, statSync } = await import('node:fs');
const walk = (dir) => readdirSync(dir).flatMap((f) => {
  const p = `${dir}/${f}`;
  return statSync(p).isDirectory() ? walk(p) : /\.(tsx?|jsx?)$/.test(f) ? [p] : [];
});
const TTS = /speechSynthesis|SpeechSynthesisUtterance|t\('Listen'\)|\bVolume2\b|\bVolumeX\b|voiceCoachingEnabled|setVoiceOn/;
const files = walk('src');
const noTts = files.filter((p) => !p.endsWith('types.ts') && TTS.test(code(p)));
check(`no text-to-speech or speaker toggle anywhere in the app (${files.length} files)`, noTts.length === 0, noTts.join(', '));
check('CONTROL: that pattern catches a Listen button and a voice toggle', TTS.test("<Volume2 size={11} /> {t('Listen')}") && TTS.test('onClick={() => setVoiceOn(v => !v)}'));
const mics = files.filter((p) => /startVoiceInput\(/.test(code(p)));
check('the Coach microphone is the only voice control', mics.length === 1 && mics[0].endsWith('pages/Coach.tsx'), mics.join(', '));
check('Coach mic uses voiceInput, not the browser API directly', /startVoiceInput\(/.test(coach) && !/webkitSpeechRecognition/.test(coach));
check('Coach mic is only rendered where voice works', /\{voiceSupported && \(\s*<button/.test(coach));
check('voice fills the text box instead of sending', /onText: \(heard\) => \{[\s\S]*?setInput\(text\)/.test(coach) && !/onText[\s\S]{0,200}send\(/.test(coach));
const pkg = JSON.parse(src('package.json'));
check('speech plugin pinned to an exact, inspected version', pkg.dependencies['@capacitor-community/speech-recognition'] === '8.0.0');
check('Android registers the plugin', /capacitor-community-speech-recognition/.test(src('android/capacitor.settings.gradle')));

// Mic hang found on a phone: after the recogniser errors, the plugin never sends 'stopped', so the button stuck on listening.
const vi = src('src/lib/voiceInput.ts');
const guarded = (t) => /setTimeout\(\(\) => \{\s*void SpeechRecognition\.stop/.test(t) && /arm\(\d+\)/.test(t) && /setTimeout\(\(\) => \{ cleanup\(\); end\(\); \}/.test(t);
check('native mic ends itself if the recogniser goes silent (watchdog + stop fallback)', guarded(vi));
const awaitsStop = (t) => /await\s+SpeechRecognition\.stop\(/.test(t);
check('native mic never awaits SpeechRecognition.stop() (the plugin never replies to it)', !awaitsStop(vi));
check('CONTROL: an awaited stop() is detected', awaitsStop('await SpeechRecognition.stop().catch(() => {});'));
check('CONTROL: the old code (no watchdog) would fail that check', !guarded(vi.replace(/arm\(\d+\)/g, '').replace(/setTimeout/g, 'noop')));

const total = pass + fail;
console.log(`\n${C.b}Result: ${pass}/${total} checks passed${C.x}`);
if (fail) { console.log(`${C.r}${C.b}PROOF FAILED${C.x}`); process.exit(1); }
console.log(`${C.g}${C.b}100% success, zero errors${C.x}`);
