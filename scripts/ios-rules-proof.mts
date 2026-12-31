/**
 * proof:ios — the parts of Apple's rules that plain logic can check.
 *   1. wording: no sentence shown in the iPhone app names Android or its stores (2.3.10)
 *   2. AI permission: nothing is sent before a yes, a no is respected (5.1.2(i))
 *   3. word filter: catches listed words, leaves normal ones alone (1.2)
 *   4. the build recipe and project carry the settings version 1 relies on
 * The rendered screens are checked by proof:iosscreens. Every group has a control that must fail.
 */
import { readFileSync } from 'node:fs';
let pass = 0, fail = 0;
const ok = (n: string, c: boolean, d = '') => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${!c && d ? `\n      ${d}` : ''}`); };
const store = new Map<string, string>();
(globalThis as any).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) };

const { IOS_TEXT } = await import('../src/lib/iosText');
const { t, setWording } = await import('../src/i18n/i18n');
const keys: string[] = JSON.parse(readFileSync('src/i18n/keys.json', 'utf8'));
const FORBIDDEN = /Android|Google Play|Play Store|Health Connect|\bAPK\b/i;
const named = keys.filter((k) => FORBIDDEN.test(k));
ok('CONTROL: the normal wording does name Android', named.length > 5 && named.every((k) => FORBIDDEN.test(t(k))));
setWording(IOS_TEXT);
const left = named.filter((k) => FORBIDDEN.test(t(k)));
ok(`iPhone wording covers all ${named.length} sentences that name Android`, left.length === 0, left.join('\n      '));
const stale = Object.keys(IOS_TEXT).filter((k) => !keys.includes(k));
ok('no line for a sentence the app no longer has', stale.length === 0, stale.join('\n      '));
const holes = (s: string) => (s.match(/\{\w+\}/g) || []).sort().join();
ok('placeholders survive', Object.entries(IOS_TEXT).every(([a, b]) => holes(a) === holes(b)));

const c = await import('../src/lib/aiConsent');
ok('CONTROL: Android and web are not asked', c.aiAllowed() === true && await c.ensureAiConsent());
c.requireAiConsent(true);
ok('iPhone, no answer, no sheet: nothing is sent', c.aiAllowed() === false && !(await c.ensureAiConsent()) && c.readAiConsent() === 'unset');
let asked = 0, answer = false;
const off = c.setAiConsentAsker(async () => { asked++; await new Promise((r) => setTimeout(r, 5)); return answer; });
await Promise.all([c.ensureAiConsent(), c.ensureAiConsent()]);
ok('two requests at once ask one time', asked === 1);
ok('a no is kept and not asked again', !(await c.ensureAiConsent()) && asked === 1 && c.readAiConsent() === 'no');
c.forgetAiConsent(); answer = true;
ok('after signing out the next person is asked, and a yes allows it', (await c.ensureAiConsent()) && asked === 2 && c.aiAllowed());
c.saveAiConsent(false);
ok('switching it off stops it at once', c.aiAllowed() === false);
off();

// The real request function, with the network watched.
const g = readFileSync('src/services/geminiService.ts', 'utf8');
const body = g.slice(g.indexOf('const callProxy ='), g.indexOf('const res = await fetch('));
ok('callProxy asks before it sends', body.includes('ensureAiConsent()') && body.includes("throw new Error('ai_not_permitted')"));
ok('there is only one place that sends to the AI', (g.match(/fetch\(PROXY_URL/g) || []).length === 1);
const bg = [...(g.match(/BACKGROUND_ACTIONS = new Set\(\[(.*?)\]\)/)?.[1] || '').matchAll(/'(\w+)'/g)].map((m) => m[1]);
ok('background action names are real', bg.length === 4 && bg.every((a) => g.includes(`callProxy('${a}'`)), bg.join());

const { hasBadWords, maskBadWords } = await import('../src/lib/cleanWords');
const bad = ['fuck you', 'Sh1t workout', 'f*ck this', 'FUUUUCK', 'b1tch', 'kill yourself', 'pukimak', 'dasar kontol', 'hijo de puta', 'caralho', 'chutiya', 'मादरचोद', 'fück'];
const good = ['Scunthorpe', 'Great class today', 'cocktail', '455 kcal', '100% done!', 'Dickson', 'Hancock', 'assassin', 'shiitake soup', 'nasi lemak', 'pumped!!!', 'Leg day 5x5', 'Cooool', 'peacock', 'therapist', 'grape juice', 'Essex', 'जय हिंद', 'mishit the ball', '***', 'Lunges', 'Randy', 'Putri', 'Pakistan', 'sayur', 'kick ass', 'mass gain', '5 stars *****', ''];
ok('listed words are caught', bad.every(hasBadWords), bad.filter((w) => !hasBadWords(w)).join(' | '));
ok('CONTROL: normal words pass', !good.some(hasBadWords), good.filter(hasBadWords).join(' | '));
ok('old text is starred, the rest kept', maskBadWords('nice shit run') === 'nice **** run' && maskBadWords('nice run, 5 km!') === 'nice run, 5 km!');

const yml = readFileSync('.github/workflows/ios.yml', 'utf8'), plist = readFileSync('ios/App/App/Info.plist', 'utf8'), pbx = readFileSync('ios/App/App.xcodeproj/project.pbxproj', 'utf8');
ok('sign-in: email, Google and Apple together (4.8)', yml.includes("VITE_AUTH_PROVIDERS: 'password,google.com,apple.com'"));
ok('Pro is sold by Apple only: no Stripe setting, and no upload without the store key', yml.includes("VITE_ALL_FEATURES_FREE: 'false'") && !/^\s+VITE_STRIPE/m.test(yml) && yml.includes('if [ -z "$RC_IOS_KEY" ]'));
ok('the store key reaches the app build itself, not only the check', /- name: Build web assets\n\s+env:\n(?:(?!- name:)[\s\S])*VITE_REVENUECAT_IOS_KEY: \$\{\{ secrets\.VITE_REVENUECAT_IOS_KEY \}\}/.test(yml.replace(/\r/g, '')));
const fb = readFileSync('src/lib/firebase.ts', 'utf8').slice(readFileSync('src/lib/firebase.ts', 'utf8').indexOf('signInWithAppleNative ='));
ok('the name Apple gives is kept before the account is made', fb.indexOf('rememberPendingDisplayName(name)') > 0 && fb.indexOf('rememberPendingDisplayName(name)') < fb.indexOf('signInWithCredential('));
ok('Sign in with Apple is switched on in the project, both configurations', (pbx.match(/CODE_SIGN_ENTITLEMENTS = App\/App\.entitlements;/g) || []).length === 2 && readFileSync('ios/App/App/App.entitlements', 'utf8').includes('com.apple.developer.applesignin'));
ok('deleting an account cancels the Apple link first', /revokeAppleLink\(\)[\s\S]*'deleteAccount'\)\(\)/.test(readFileSync('src/pages/Settings.tsx', 'utf8')));
const { freeTrialDays } = await import('../src/lib/storeTrial');
const two = { price: 0, periodUnit: 'WEEK', periodNumberOfUnits: 2, cycles: 1 };
ok('Apple\'s 2-week offer reads as 14 days', freeTrialDays(two, true) === 14);
ok('CONTROL: no free days when already used, when the offer costs money, or when there is none', freeTrialDays(two, false) === 0 && freeTrialDays({ ...two, price: 0.99 }, true) === 0 && freeTrialDays(null, true) === 0);
ok('voice typing has its permission text', plist.includes('NSSpeechRecognitionUsageDescription') && plist.includes('NSMicrophoneUsageDescription'));
ok('saving a shared picture has its permission text', plist.includes('NSPhotoLibraryAddUsageDescription'));
ok('the build recipe sets each setting once (GitHub refuses doubles)', yml.split(/^  build-ios:/m).length === 2 && yml.split(/^  build-ios:/m).every((job) => ['VITE_AUTH_PROVIDERS', 'VITE_ALL_FEATURES_FREE'].every((k) => job.split(`${k}:`).length === 2)));
ok('the test remote cannot reach the real build', /npm run build[\s\S]*ff-test-remote -e __e2eSignIn dist[\s\S]*exit 1/.test(yml.split(/^  build-ios:/m)[1]));
// The area behind the iPhone clock takes the page's announced colour, so that colour must be the real background.
const css = readFileSync('src/index.css', 'utf8');
const [darkBg, lightBg] = [...css.matchAll(/^\s*--bg:\s*(#[0-9A-Fa-f]{6})/gm)].map((m) => m[1].toUpperCase());
const announced = (s: string) => { const m = s.match(/theme === 'dark' \? '(#\w{6})' : '(#\w{6})'/); return !!m && m[1].toUpperCase() === darkBg && m[2].toUpperCase() === lightBg; };
ok('the page announces its real background colour, light and dark', announced(readFileSync('index.html', 'utf8')) && announced(readFileSync('src/hooks/useTheme.tsx', 'utf8')));
ok('CONTROL: the old, slightly different light colour is caught', !announced("theme === 'dark' ? '#04060A' : '#F4F6FB'"));
ok('the iPhone screen follows that colour behind the clock', readFileSync('ios/App/App/Base.lproj/Main.storyboard', 'utf8').includes('customClass="FitFlowViewController"') && /observe\(\\\.themeColor/.test(readFileSync('ios/App/App/AppDelegate.swift', 'utf8')));
ok('iPhone only, iOS 16.4 or later', !pbx.includes('"1,2"') && !pbx.includes('TARGET = 15.0'));
// After "Not now" the coach answers without the AI: from the question, with the person's own targets.
const { askCoach } = await import('../src/services/geminiService'); const { formatCoachContext } = await import('../src/lib/coachContext');
const eater: any = { goal: 'fat_loss', weight: 70, height: 175, age: 30, macroTargets: { mode: 'percent', calorieTarget: 2200 } };
const day = formatCoachContext(eater, [{ name: 'Protein shake', calories: 160, protein: 30, carbs: 5, fats: 2 }]);
const said = await Promise.all(['What should I eat after my workout?', 'How do I do a proper squat?', 'How can I sleep better?'].map((s) => askCoach(`${s}\n\n${day}`, [], eater)));
ok('the coach without the AI answers the question asked, not the food logged', /2200 kcal/.test(said[0]) && /brace your core/.test(said[1]) && /7–9 hours/.test(said[2]), said.join('\n      '));
ok('CONTROL: other words do change its answer', new Set(said).size === 3);
const { soonOrCached } = await import('../src/lib/coachContext');
const after = (ms: number, v: string) => new Promise<string>((res) => setTimeout(() => res(v), ms));
const t0 = Date.now(), slow = await soonOrCached(after(1500, 'server'), async () => 'phone', 100);
ok('a slow database does not hold the coach back: the meals on the phone are used', slow === 'phone' && Date.now() - t0 < 700, `${slow} ${Date.now() - t0} ms`);
ok('CONTROL: a quick database answer is still the one used', await soonOrCached(after(10, 'server'), async () => 'phone', 500) === 'server');
const { isProviderAvailable } = await import('../src/lib/authProviders');
ok('CONTROL: without that line Google sign-in would show', isProviderAvailable('google.com', true));
console.log(`\n${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
