// Fitty spoken line bank proof.
//
//   npm run proof:voicelines
//
// Proves src/components/fitty/voice/voiceLines.ts (the lines the owner records) and
// docs/FITTY_VOICE_SCRIPT.md (the recording script) stay in step and on-character:
//   1. counts   every moment has exactly its line count (COUNTS), no extra moments
//   2. ids      kebab-case, prefixed with the moment, unique across the whole bank
//   3. length   <= 13 spoken words, ASCII only, maxSec at most 4.2 s and equal to the measured
//               length of the recording (spokenMs.ts) plus at most 0.25 s
//   4. banned   no shame/guilt/body/diet/medical words, no slang that ages badly,
//               no Duo/owl references, no borrowed catchphrases (word-boundary match)
//   5. doc      the script lists every "<moment>/<id>.mp3" exactly once and nothing else
//   6. path     voiceClipPath builds /sounds/voice/<moment>/<id>.mp3
// Every check also runs against CONTROLS: mutated copies that must make it FAIL.
// Exit code 0 only if every real check passes AND every control is caught.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const { VOICE_LINES, voiceClipPath } = await import('../src/components/fitty/voice/voiceLines.ts');
const { SPOKEN_MS } = await import('../src/components/fitty/voice/spokenMs.ts');
const DOC = readFileSync(join(ROOT, 'docs', 'FITTY_VOICE_SCRIPT.md'), 'utf8');

const C = { g: '\x1b[32m', r: '\x1b[31m', d: '\x1b[2m', b: '\x1b[1m', x: '\x1b[0m' };

const COUNTS = { streak: 7, workout: 8, meal: 7, steps: 6, comeback: 6, chestwait: 4, chest: 5, finale: 5, tap: 6, levelup: 4 };
const MOMENTS = Object.keys(COUNTS);
const MAX_WORDS = 13; // second script (owner, 2027-01-01): whole spoken sentences, not slogans
const MAX_SEC = 4.2;
const MAX_SLACK = 0.25;

// Spoken words: split on whitespace and hyphens, keep tokens with a letter or digit.
export const words = (text) => text.split(/[\s-]+/).filter((w) => /[A-Za-z0-9]/.test(w));

const BANNED_WORDS = [
  // shame, guilt, anger
  'shame', 'shameful', 'ashamed', 'guilt', 'guilty', 'blame', 'failed', 'fail', 'fails', 'failure', 'failing',
  'disappointed', 'disappointing', 'disappoint', 'lazy', 'weak', 'pathetic', 'quitter', 'loser', 'excuse', 'excuses',
  'sorry', 'angry', 'mad', 'sad', 'cry', 'crying', 'hate', 'stupid', 'dumb', 'idiot', 'useless', 'worthless',
  'dead', 'die', 'death', 'kill', 'killed', 'damn', 'hell',
  // body and diet pressure
  'fat', 'fatty', 'skinny', 'ugly', 'chubby', 'obese', 'overweight', 'thin', 'slim', 'diet', 'dieting', 'weight',
  'pounds', 'kg', 'kilos', 'calorie', 'calories', 'burn', 'burned', 'cheat', 'clean', 'junk', 'bad', 'naughty',
  'treat', 'earn', 'earned', 'bikini', 'belly', 'flab',
  // medical claims
  'cure', 'cures', 'heal', 'heals', 'healing', 'detox', 'medical', 'disease', 'doctor', 'therapy', 'medicine',
  // slang that ages badly, gendered address
  'lit', 'slay', 'bussin', 'sus', 'goat', 'yeet', 'fam', 'rizz', 'sheesh', 'lowkey', 'highkey', 'vibes', 'periodt',
  'bro', 'dude', 'girl', 'man', 'guys', 'sis', 'king', 'queen',
  // Duolingo / Duo
  'duo', 'duolingo', 'owl', 'owls', 'lesson', 'lessons',
];
const BANNED_PHRASES = [
  'just do it', 'beast mode', "i'll be back", 'resistance is futile', 'yeah buddy', 'light weight', 'lightweight baby',
  'ready to rumble', 'no pain no gain', 'you missed', 'where were you', 'should have', 'you forgot', 'last chance',
  "don't give up on me", 'these reminders', 'i\'m lovin', 'impossible is nothing', 'to infinity',
];

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const BANNED_RE = new RegExp(`(?<![A-Za-z])(${BANNED_WORDS.map(esc).join('|')})(?![A-Za-z])`, 'i');

// ---- checks: pure functions returning a list of problems ----

export const checkCounts = (bank) => {
  const errs = [];
  for (const m of MOMENTS) {
    const n = Array.isArray(bank[m]) ? bank[m].length : -1;
    if (n !== COUNTS[m]) errs.push(`${m}: ${n} lines, want ${COUNTS[m]}`);
  }
  for (const m of Object.keys(bank)) if (!(m in COUNTS)) errs.push(`unknown moment "${m}"`);
  return errs;
};

export const checkIds = (bank) => {
  const errs = [];
  const seen = new Map();
  for (const [m, lines] of Object.entries(bank)) {
    for (const l of lines) {
      if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(l.id)) errs.push(`${m}: id "${l.id}" is not kebab-case`);
      if (!l.id.startsWith(`${m}-`)) errs.push(`${m}: id "${l.id}" is not prefixed "${m}-"`);
      if (seen.has(l.id)) errs.push(`id "${l.id}" used twice (${seen.get(l.id)}, ${m})`);
      seen.set(l.id, m);
    }
  }
  return errs;
};

export const checkLength = (bank) => {
  const errs = [];
  for (const [m, lines] of Object.entries(bank)) {
    for (const l of lines) {
      const n = words(l.text).length;
      const need = SPOKEN_MS[l.id] / 1000;
      if (!Number.isFinite(need)) { errs.push(`${l.id}: no measured recording`); continue; }
      if (n < 1 || n > MAX_WORDS) errs.push(`${l.id}: ${n} words (max ${MAX_WORDS})`);
      if (!/^[\x20-\x7E]+$/.test(l.text)) errs.push(`${l.id}: non-ASCII text`);
      if (!(typeof l.maxSec === 'number' && l.maxSec >= 0.9 && l.maxSec <= MAX_SEC)) errs.push(`${l.id}: maxSec ${l.maxSec} outside 0.9-${MAX_SEC} s`);
      if (need > l.maxSec + 1e-9) errs.push(`${l.id}: needs ${need.toFixed(2)} s, maxSec ${l.maxSec}`);
      if (l.maxSec - need > MAX_SLACK + 1e-9) errs.push(`${l.id}: maxSec ${l.maxSec} is loose (needs ${need.toFixed(2)} s)`);
    }
  }
  return errs;
};

export const checkBanned = (bank) => {
  const errs = [];
  for (const lines of Object.values(bank)) {
    for (const l of lines) {
      const hit = l.text.match(BANNED_RE);
      if (hit) errs.push(`${l.id}: banned word "${hit[1]}" in "${l.text}"`);
      const low = l.text.toLowerCase().replace(/[.,!?]/g, '');
      for (const p of BANNED_PHRASES) if (low.includes(p.replace(/[.,!?]/g, ''))) errs.push(`${l.id}: banned phrase "${p}"`);
    }
  }
  return errs;
};

// Famous slogans and catchphrases Fitty must never echo (brands, films, songs, memes, Duolingo).
// Matched on the line with punctuation removed and apostrophes kept, case-insensitive.
export const FAMOUS_SLOGANS = [
  // fitness and sport
  'just do it', 'no pain no gain', 'you got this', "you've got this", 'impossible is nothing', 'beast mode',
  'yeah buddy', 'light weight baby', 'go hard or go home', 'never give up', 'stay hungry', 'eye of the tiger',
  'pain is weakness leaving', 'sweat is fat crying', 'train insane', 'nothing tastes as good', 'strong is the new',
  'eat sleep', 'one more rep', 'be all you can be', 'because you\'re worth it', 'gives you wings',
  // films, tv, games, memes
  "i'll be back", 'hasta la vista', 'resistance is futile', 'may the force', 'to infinity and beyond',
  'live long and prosper', 'flame on', 'finish him', 'over 9000', 'do or do not', 'show me the money',
  'this is sparta', 'winner winner', 'game over', 'level up your life', 'ready to rumble', 'glow up', 'it\'s go time',
  'keep calm and', 'you shall not pass', 'i am groot', 'cowabunga', 'yabba dabba', 'to the moon',
  // other brands
  "i'm lovin it", 'think different', 'taste the rainbow', 'have a break', 'the best a man can get', 'open happiness',
  'finger lickin', 'melts in your mouth', 'because i\'m worth it',
  // Duolingo / Duo lines and guilt-style reminders
  'duo', 'owl', 'spanish or vanilla', "these reminders don't seem to be working", 'keep your streak', 'practice time',
  "it's time for your", 'made duo sad', 'you made me sad', 'streak is in danger', 'streak will be lost',
];

const normalise = (s) => s.toLowerCase().replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim();

export const checkSlogans = (bank) => {
  const errs = [];
  for (const lines of Object.values(bank)) {
    for (const l of lines) {
      // Whole-word phrase match: "duo" must not hit "duology", "flame on" must not hit "flame only".
      const t = ` ${normalise(l.text)} `;
      for (const s of FAMOUS_SLOGANS) {
        if (t.includes(` ${normalise(s)} `)) errs.push(`${l.id}: echoes famous slogan "${s}" in "${l.text}"`);
      }
    }
  }
  return errs;
};

// Text is what he says: no stage directions, no markup.
export const checkMarkup = (bank) => {
  const errs = [];
  for (const [m, lines] of Object.entries(bank)) {
    for (const l of lines) {
      if (/[[\]()*<>{}_~#]/.test(l.text)) errs.push(`${l.id}: stage direction or markup in text "${l.text}"`);
    }
  }
  return errs;
};

export const checkDoc = (bank, doc) => {
  const errs = [];
  const re = new RegExp(`(?<![A-Za-z0-9-])(${MOMENTS.join('|')})/([a-z0-9-]+)\\.mp3`, 'g');
  const counts = new Map();
  for (const mm of doc.matchAll(re)) {
    const key = `${mm[1]}/${mm[2]}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const want = new Set();
  for (const [m, lines] of Object.entries(bank)) for (const l of lines) want.add(`${m}/${l.id}`);
  for (const k of want) {
    const n = counts.get(k) ?? 0;
    if (n !== 1) errs.push(`doc lists ${k}.mp3 ${n} times, want exactly 1`);
  }
  for (const k of counts.keys()) if (!want.has(k)) errs.push(`doc lists ${k}.mp3, which is not in the bank`);
  return errs;
};

export const checkPath = (fn) => {
  const got = fn('streak', 'streak-locked-in');
  return got === '/sounds/voice/streak/streak-locked-in.mp3' ? [] : [`voiceClipPath gave "${got}"`];
};

// ---- run ----

let failures = 0;
const real = (name, errs) => {
  if (errs.length === 0) console.log(`${C.g}PASS${C.x} ${name}`);
  else { failures++; console.log(`${C.r}FAIL${C.x} ${name}`); for (const e of errs) console.log(`     ${C.r}${e}${C.x}`); }
};
const clone = () => JSON.parse(JSON.stringify(VOICE_LINES));
// A control passes only if the check reports the EXACT problem it injected (the needle):
// a real failure elsewhere in the bank can never make a control look caught.
const control = (name, errs, needle) => {
  const hit = errs.find((e) => e.includes(needle));
  if (hit) console.log(`${C.g}PASS${C.x} control caught: ${name} ${C.d}(${hit})${C.x}`);
  else { failures++; console.log(`${C.r}FAIL${C.x} control NOT caught: ${name} (wanted an error containing "${needle}", got ${errs.length ? errs[0] : 'none'})`); }
};
const mutate = (fn) => { const b = clone(); fn(b); return b; };

console.log(`${C.b}Fitty voice line bank${C.x}`);
const total = Object.values(VOICE_LINES).reduce((s, l) => s + l.length, 0);
console.log(`${C.d}${total} lines across ${Object.keys(VOICE_LINES).length} moments${C.x}`);

console.log(`\n${C.b}Real checks${C.x}`);
real('counts: every moment has its lines', checkCounts(VOICE_LINES));
real('ids: kebab-case, moment-prefixed, unique', checkIds(VOICE_LINES));
real('length: <= 13 words, maxSec = the recording, ASCII', checkLength(VOICE_LINES));
real('banned words and phrases: none', checkBanned(VOICE_LINES));
real('no stage directions or markup in text', checkMarkup(VOICE_LINES));
real('no famous slogans or catchphrases', checkSlogans(VOICE_LINES));
real('script doc lists every id exactly once', checkDoc(VOICE_LINES, DOC));
real('voiceClipPath shape', checkPath(voiceClipPath));

console.log(`\n${C.b}Controls (each must be caught)${C.x}`);
const W = (m, i) => VOICE_LINES[m][i].id;
control('workout missing a line', checkCounts(mutate((b) => b.workout.pop())), 'workout: 7 lines');
control('tap with an extra line', checkCounts(mutate((b) => b.tap.push({ id: 'tap-extra', text: 'Hi.', maxSec: 1 }))), 'tap: 7 lines');
control('moment removed', checkCounts(mutate((b) => delete b.levelup)), 'levelup: -1 lines');
control('duplicate id', checkIds(mutate((b) => { b.meal[1].id = b.meal[0].id; })), `id "${W('meal', 0)}" used twice`);
control('id not kebab-case', checkIds(mutate((b) => { b.chest[0].id = 'chest_Open'; })), '"chest_Open" is not kebab-case');
control('id without moment prefix', checkIds(mutate((b) => { b.steps[0].id = 'on-the-move'; })), '"on-the-move" is not prefixed');
control('14-word line', checkLength(mutate((b) => { b.streak[0].text = 'One two three four five six seven eight nine ten eleven twelve thirteen fourteen.'; b.streak[0].maxSec = 3; })), `${W('streak', 0)}: 14 words`);
control('line longer than its maxSec', checkLength(mutate((b) => { b.finale[0].text = 'You set the bar high today, legend.'; b.finale[0].maxSec = 1.5; })), `${W('finale', 0)}: needs`);
control('maxSec above 4.2 s', checkLength(mutate((b) => { b.tap[0].maxSec = 5; })), `${W('tap', 0)}: maxSec 5 outside`);
control('a line without a recording', checkLength(mutate((b) => { b.meal[0].id = 'meal-ghost'; })), 'meal-ghost: no measured recording');
control('loose maxSec', checkLength(mutate((b) => { b.chest[1].maxSec = 3; })), `${W('chest', 1)}: maxSec 3 is loose`);
control('non-ASCII text', checkLength(mutate((b) => { b.meal[0].text = `Meal logged ${String.fromCharCode(0x2014)} nice.`; })), `${W('meal', 0)}: non-ASCII`);
control('hyphen words counted', checkLength(mutate((b) => { b.tap[0].text = 'one-two-three-four-five-six-seven-eight-nine-ten-eleven-twelve-thirteen-fourteen'; b.tap[0].maxSec = 3; })), `${W('tap', 0)}: 14 words`);
control('"failed"', checkBanned(mutate((b) => { b.comeback[0].text = 'You failed yesterday.'; })), 'banned word "failed"');
control('"lazy"', checkBanned(mutate((b) => { b.comeback[1].text = "Don't be lazy."; })), 'banned word "lazy"');
control('"fat"', checkBanned(mutate((b) => { b.workout[0].text = 'Fat chance, friend.'; })), 'banned word "Fat"');
control('"disappointed"', checkBanned(mutate((b) => { b.streak[0].text = "I'm disappointed."; })), 'banned word "disappointed"');
control('"guilty" (case-insensitive)', checkBanned(mutate((b) => { b.meal[0].text = 'GUILTY pleasure?'; })), 'banned word "GUILTY"');
control('"Duo"', checkBanned(mutate((b) => { b.tap[0].text = 'Duo who?'; })), 'banned word "Duo"');
control('"owl"', checkBanned(mutate((b) => { b.tap[1].text = 'Night owl mode.'; })), 'banned word "owl"');
control('guilt phrase "you missed"', checkBanned(mutate((b) => { b.comeback[2].text = 'You missed a day.'; })), 'banned phrase "you missed"');
// False-positive guard: word boundaries mean "fatigue", "manage", "skillful" are not "fat", "man", "kill".
real('banned check ignores "fatigue", "manage", "skillful"', checkBanned(mutate((b) => { b.tap[0].text = 'Fatigue? Manage it, skillful.'; })));
control('stage direction in text', checkMarkup(mutate((b) => { b.tap[2].text = '(laughs) Hey there!'; })), `${W('tap', 2)}: stage direction`);
control('slogan "You got this."', checkSlogans(mutate((b) => { b.workout[3].text = 'You got this.'; })), 'famous slogan "you got this"');
control('slogan "No pain, no gain!"', checkSlogans(mutate((b) => { b.workout[3].text = 'No pain, no gain!'; })), 'famous slogan "no pain no gain"');
control('slogan "Just do it"', checkSlogans(mutate((b) => { b.workout[3].text = 'Now just do it.'; })), 'famous slogan "just do it"');
control('Duo-style "keep your streak"', checkSlogans(mutate((b) => { b.streak[3].text = 'Keep your streak going!'; })), 'famous slogan "keep your streak"');
control('film line "I\'ll be back"', checkSlogans(mutate((b) => { b.tap[2].text = "I'll be back."; })), 'famous slogan "i\'ll be back"');
real('slogan check ignores "duology", "flame only"', checkSlogans(mutate((b) => { b.tap[2].text = 'Duology? Flame only.'; })));
const firstKey = `${MOMENTS[0]}/${VOICE_LINES[MOMENTS[0]][0].id}.mp3`;
control('doc missing an id', checkDoc(VOICE_LINES, DOC.split(firstKey).join('')), `${firstKey} 0 times`);
control('doc lists an id twice', checkDoc(VOICE_LINES, `${DOC}\n${firstKey}\n`), `${firstKey} 2 times`);
control('doc lists an id not in the bank', checkDoc(VOICE_LINES, `${DOC}\nmeal/meal-ghost-line.mp3\n`), 'meal/meal-ghost-line.mp3, which is not in the bank');
control('bank id missing from doc', checkDoc(mutate((b) => b.chest.push({ id: 'chest-new', text: 'New.', maxSec: 1 })), DOC), 'chest/chest-new.mp3 0 times');
control('voiceClipPath wrong shape', checkPath((m, id) => `/sounds/${m}/${id}.mp3`), 'voiceClipPath gave');

console.log('');
if (failures) { console.log(`${C.r}${C.b}proof:voicelines FAILED (${failures} problem${failures === 1 ? '' : 's'})${C.x}`); process.exit(1); }
console.log(`${C.g}${C.b}proof:voicelines PASSED: ${total} lines, all checks green, all controls caught${C.x}`);
