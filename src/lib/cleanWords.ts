/**
 * Word filter for text other people can see: posts, comments, names, squad names.
 *
 * App Store rule 1.2 asks for "a method for filtering objectionable material from
 * being posted". New text with a listed word is refused; text that is already
 * there is shown with the word starred out. Reports and blocking stay as they are.
 *
 * Whole words only, so "Scunthorpe", "class" or "cocktail" pass. Look-alike
 * spellings (sh1t, f*ck, fuuuck) are folded first. Pure, no imports.
 */
const WORDS = [
  // English
  'fuck', 'fucks', 'fucked', 'fucker', 'fuckers', 'fucking', 'motherfucker', 'motherfuckers', 'motherfucking', 'shit', 'shits', 'shitty', 'bullshit',
  'bitch', 'bitches', 'cunt', 'cunts', 'asshole', 'assholes', 'arsehole', 'bastard', 'bastards', 'dickhead', 'wanker', 'whore', 'whores', 'slut', 'sluts',
  'nigger', 'niggers', 'nigga', 'niggas', 'faggot', 'faggots', 'fag', 'fags', 'retard', 'retards', 'retarded', 'tranny', 'kike', 'chink', 'paki', 'spic',
  'porn', 'porno', 'blowjob', 'handjob', 'dildo', 'pussy', 'penis', 'vagina', 'rape', 'rapist', 'pedo', 'pedophile', 'paedophile', 'nudes', 'kys',
  // Malay / Indonesian
  'pukimak', 'puki', 'kimak', 'lancau', 'lanjiao', 'pantat', 'konek', 'sundal', 'pelacur', 'keling', 'kontol', 'memek', 'ngentot', 'entot', 'jembut',
  'bangsat', 'bajingan', 'perek', 'lonte', 'jancok', 'bokep',
  // Spanish / Portuguese
  'puta', 'putas', 'puto', 'putos', 'mierda', 'cabron', 'pendejo', 'pendeja', 'maricon', 'gilipollas', 'verga', 'chingar', 'chinga',
  'caralho', 'porra', 'buceta', 'viado', 'foder', 'arrombado', 'merda',
  // Hindi (romanised and Devanagari)
  'chutiya', 'chutiye', 'madarchod', 'behenchod', 'bhenchod', 'bhosdike', 'gandu', 'randi', 'harami', 'lund',
  'चूतिया', 'मादरचोद', 'बहनचोद', 'भोसडीके', 'गांडू', 'रंडी', 'हरामी',
];
const PHRASES = ['kill yourself', 'kill your self', 'anak haram', 'hijo de puta', 'filho da puta'];

const LEET: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', '$': 's', '!': 'i' };
const squeeze = (s: string): string => s.replace(/(.)\1+/gu, '$1');
/** Lower case, accents off (Latin only), look-alike characters folded. */
const fold = (s: string): string =>
  Array.from(s.normalize('NFD').replace(/[̀-ͯ]/g, '').normalize('NFC').toLowerCase()).map((c) => LEET[c] ?? c).join('');

const EXACT = new Set(WORDS.map(fold));
/** Doubled letters off ("fuuuck"); only for longer words, where it cannot hit a normal one. */
const SQUEEZED = new Set(WORDS.map((w) => squeeze(fold(w))).filter((w) => Array.from(w).length >= 4));
/** Words that become a listed word only after folding or squeezing, and are fine. */
const FINE = new Set(['shiitake', 'putter', 'potter']);

const badWord = (raw: string): boolean => {
  // A plain number is never a word ("455" must not fold into one).
  if (!/\p{L}/u.test(raw)) return false;
  const w = fold(raw).replace(/^[^\p{L}\p{M}*]+|[^\p{L}\p{M}*]+$/gu, '');
  if (!w || FINE.has(w)) return false;
  if (EXACT.has(w)) return true;
  if (/(.)\1\1/u.test(w) && SQUEEZED.has(squeeze(w))) return true;
  // f*ck, sh*t: a star stands for exactly one letter.
  if (w.includes('*') && /^[a-z]/.test(w) && w.replace(/\*/g, '').length >= 2) {
    const re = new RegExp(`^${w.replace(/\*/g, '[a-z]')}$`);
    return [...EXACT].some((b) => re.test(b));
  }
  return false;
};

const TOKEN = /[\p{L}\p{M}\p{N}@$!*]+/gu;
const phraseIn = (text: string): string | undefined => {
  const flat = ` ${fold(text).replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')} `;
  return PHRASES.find((p) => flat.includes(` ${p} `));
};

export const hasBadWords = (text: string | null | undefined): boolean => {
  if (!text) return false;
  for (const m of text.matchAll(TOKEN)) if (badWord(m[0])) return true;
  return phraseIn(text) !== undefined;
};

/** For showing text that was posted before the filter: listed words become stars. */
export const maskBadWords = (text: string | null | undefined): string => {
  if (!text) return '';
  let out = text.replace(TOKEN, (w) => (badWord(w) ? '*'.repeat(Array.from(w).length) : w));
  if (phraseIn(out)) for (const p of PHRASES) out = out.replace(new RegExp(p.replace(/ /g, '\\W+'), 'gi'), (w) => '*'.repeat(w.length));
  return out;
};
