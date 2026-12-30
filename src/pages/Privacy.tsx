import React from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronLeft } from 'lucide-react';
import { LogoMark } from '../components/Logo';
import { LEGAL, publisherBlock } from '../lib/legal';
import { openExternal } from '../lib/openExternal';
import { isIosApp } from '../lib/platform';

// Identity comes from src/lib/legal.ts, which is the single source of truth
// and is gated by scripts/check-legal.mjs so a release cannot ship it unset.
const COMPANY = LEGAL.name;
const PRIVACY_EMAIL = LEGAL.privacyEmail;
const DPO_EMAIL = LEGAL.dataProtectionEmail;
const LAST_UPDATED = '2026-12-31'; // the iPhone app and what the AI receives; the Terms keep LEGAL.lastUpdated

export const Privacy: React.FC = () => {
  const navigate = useNavigate();
  const ios = isIosApp(); // the iPhone app describes the iPhone app (App Store rule 2.3.10); the website keeps every platform
  return (
    <div className="pb-24 pt-4 px-5 min-h-screen max-w-2xl mx-auto">
      <header className="flex items-center gap-3 pt-2 mb-6">
        <button onClick={() => navigate(-1)} className="w-10 h-10 glass rounded-xl flex items-center justify-center text-text-dim hover:text-white" aria-label="Back">
          <ChevronLeft size={18} />
        </button>
        <LogoMark size={28} />
        <h1 className="font-display text-2xl font-bold text-white tracking-tight">Privacy Policy</h1>
      </header>

      <article className="space-y-5 text-white/80 text-sm leading-relaxed">
        <p className="text-text-dim text-xs">Last updated: {LAST_UPDATED}</p>

        <p>
          This Privacy Policy explains how {COMPANY} ("we", "us") collects, uses,
          shares, and protects information when you use the FitFlow mobile app,
          web app, and related services (the "Service").
        </p>

        <Section title="1. Information we collect">
          <SubHead>1.1 Information you provide</SubHead>
          <List items={[
            ios ? 'Account: name, email and profile photo. With Sign in with Apple you can hide your email.' : 'Account: name, email, profile photo from Google Sign-In.',
            'Profile: age, height, weight, goal weight, training goal, dietary preferences, health conditions.',
            'Activity: workouts, meals, water, sleep, mood, weight history, GPS routes, posts and comments.',
            'Photos: meal images you upload for AI nutrition analysis; camera frames captured during AI form check.',
            'Voice typing (optional): when you tap the microphone in Coach, your phone or browser\'s own speech service turns what you say into text. FitFlow receives only the text and does not record or store audio. That text is sent to the coach like a typed message when you press send.',
            ios
              ? 'Billing: if you subscribe to Pro, Apple takes the payment. We never see your card. RevenueCat tells us whether your subscription is active.'
              : 'Billing: if you subscribe to Pro, payment is handled by Stripe (web) or Google Play Billing via RevenueCat (Android app) — we never see your card details.',
          ]} />

          <SubHead>1.2 Information collected automatically</SubHead>
          <List items={[
            'Device: model, OS, app version, timezone offset.',
            ...(ios ? [] : ['Push token (FCM/APNs) when you enable notifications.']),
            'Usage telemetry: page views, taps on key actions. We do not use third-party advertising trackers.',
            'Crash logs (Sentry) so we can fix bugs.',
          ]} />

          <SubHead>1.3 Health data from connected services</SubHead>
          {ios ? (
            <p>
              FitFlow reads your step count from your iPhone&apos;s motion sensor if you
              allow it. It does not connect to Apple Health. Your steps are used only to
              show your own numbers and to personalise your plan. They are never used for
              advertising and never sold. Summary values you logged, such as last
              night&apos;s sleep hours, can be part of the text sent to Google Gemini, but
              only if you allowed AI features.
            </p>
          ) : (<>
          <p>
            On Android, when you connect Health Connect, we read only the types you
            allow, one permission each: steps, active calories burned, heart rate,
            resting heart rate, sleep sessions and weight. We only read; we never
            write to Health Connect. This data is used solely to show your own
            numbers in FitFlow and to personalise your plan, coach and calorie
            target. It is never used for advertising and never sold.
          </p>
          <p>
            Summary values, such as last night&apos;s sleep hours or your weekly
            average sleep, can be included in the text we send to Google Gemini to
            write your daily briefing and weekly recap. Raw Health Connect records
            are never sent. The iPhone app reads steps from the phone&apos;s motion
            sensor and does not connect to Apple Health.
          </p>
          </>)}
        </Section>

        <Section title="2. How we use information">
          <List items={[
            'Generate personalized AI workouts, nutrition, form coaching, and weekly recaps via Google Gemini.',
            'Show progress over time and adapt plans to your actual behavior.',
            'Send notifications at times you actually train (you can disable in Settings or your OS).',
            'Display aggregated, anonymized statistics for community leaderboards and challenges.',
            'Squads: members of a squad you join see your display name, photo and that week’s challenge numbers (steps, active days or workouts). Never your email, weight or meals.',
            'Detect, investigate, and prevent abuse and fraud.',
            'Comply with legal obligations.',
          ]} />
        </Section>

        <Section title="3. Legal bases (EU/UK GDPR)">
          <List items={[
            'Performance of contract — to provide the Service you signed up for.',
            'Consent — for push notifications, health data, and optional analytics. You can withdraw at any time.',
            'Legitimate interest — for product analytics and security monitoring.',
            'Legal obligation — to comply with applicable laws.',
          ]} />
        </Section>

        <Section title="4. Sharing">
          <p>We do <strong>not</strong> sell or rent your personal data. We share data only with these processors:</p>
          <List items={[
            'Google Firebase — authentication, Firestore database, FCM push messaging, Cloud Functions.',
            'Google Gemini API — AI content generation. It receives what you type or photograph for an AI feature (meals, coach messages, form-check photos) and the profile details needed for the answer, such as goal, age, weight, food preferences, and the meals, water, sleep and workouts you logged. Per Google\'s terms, prompts are not used to train public models. In the iPhone app nothing is sent until you allow it.',
            ...(ios ? ['Apple and RevenueCat — subscription billing in the iPhone app.'] : [
              'Stripe — subscription billing on the web (we never store your card details).',
              'Google Play Billing / RevenueCat — subscription billing in the Android app.',
            ]),
            'Sentry — error and crash reporting.',
            'PostHog — product analytics (only if enabled).',
            'Open Food Facts — barcode lookup, packaged-food search and serving sizes. Only the barcode number or the food name you typed is sent; no account data. Food names you search are sent through our server, which keeps a copy of the results (not of who searched) for up to 30 days so repeat searches are faster.',
            'USDA FoodData Central — food search. Only the food name you typed is sent, directly from your device; no account data.',
          ]} />
          <SubHead>Street map for walks, runs and rides (OpenFreeMap)</SubHead>
          <p>
            When the street map is on, the map behind a GPS route is drawn from
            OpenFreeMap (map data from OpenStreetMap). This covers the map while you
            record, on the finished summary, and when you open a past activity.
            To draw it, your device downloads map pieces (&quot;tiles&quot;) straight
            from OpenFreeMap&apos;s servers. OpenFreeMap is an independent map
            service, not one of our processors.
          </p>
          <List items={[
            'What OpenFreeMap receives: which tiles are being shown. A tile covers an area of roughly 1 to 2.5 km across, so the requests reveal the general area you are viewing (and, while recording, roughly the areas you move through). It also receives what every web request carries: your device\'s IP address, browser or app type, and the address of the FitFlow site (not the page you are on).',
            'What it does not receive: your name, email, account ID, sign-in cookies, or your GPS track or exact coordinates. Your route is drawn on your device; it is never sent to OpenFreeMap.',
            'OpenFreeMap says it keeps anonymised access logs without IP addresses by default, deletes server logs after 7 days (up to 30 days during a security incident), and uses no cookies or tracking. Its servers are in Germany and Finland, and it may use Cloudflare as a content delivery network.',
          ]} />
          <p>
            Read OpenFreeMap&apos;s{' '}
            <a href="https://openfreemap.org/privacy/" onClick={(e) => { e.preventDefault(); void openExternal('https://openfreemap.org/privacy/'); }} className="text-accent">privacy policy</a>
            {' '}and{' '}
            <a href="https://openfreemap.org/tos/" onClick={(e) => { e.preventDefault(); void openExternal('https://openfreemap.org/tos/'); }} className="text-accent">terms of service</a>.
            If you would rather not contact this service, leave the street map off: routes are then drawn without a map background, on your device only.
          </p>
          <p>
            We may disclose data when required by law, court order, or to protect
            the rights, property, or safety of {COMPANY}, our users, or others.
          </p>
        </Section>

        <Section title="5. International transfers">
          <p>
            Your data is processed in the United States and the European Union.
            For transfers out of the EEA/UK we rely on Standard Contractual Clauses.
            Street-map tiles come from OpenFreeMap&apos;s servers in Germany and
            Finland (see section 4).
          </p>
        </Section>

        <Section title="6. Retention">
          <p>
            We keep your account data for as long as your account is active.
            On deletion we remove your profile and activity within 30 days,
            except where retention is required for legal, accounting, or security
            reasons (e.g. payment records).
          </p>
        </Section>

        <Section title="7. Your rights">
          <p>Depending on where you live (EU/UK GDPR, California CCPA/CPRA, Brazil LGPD, and others) you may have the right to:</p>
          <List items={[
            'Access the personal data we hold about you.',
            'Rectify inaccurate or incomplete data.',
            'Erase your data (Settings → Delete account).',
            'Restrict or object to certain processing.',
            'Receive a portable copy of your data (Settings → Export my data — JSON).',
            'Withdraw consent at any time without affecting prior lawful processing.',
            'Lodge a complaint with your local data protection authority.',
          ]} />
          <p>
            California residents: we have <strong>not</strong> sold or shared
            personal information in the preceding 12 months as those terms are
            defined under the CCPA/CPRA.
          </p>
        </Section>

        <Section title="8. Children">
          <p>
            FitFlow is not intended for users under 13. If you believe a child
            under 13 has provided us with personal data, contact us and we will
            delete it.
          </p>
        </Section>

        <Section title="9. Security">
          <p>
            We use TLS in transit, Firebase server-side encryption at rest,
            scoped Firestore Security Rules, and least-privilege service
            accounts. No system is 100% secure; report any vulnerability to
            <a href={`mailto:${PRIVACY_EMAIL}`} className="text-accent"> {PRIVACY_EMAIL}</a>.
          </p>
        </Section>

        <Section title="10. Changes">
          <p>
            We may update this policy. Material changes will be highlighted in
            the app at least 14 days before they take effect.
          </p>
        </Section>

        <Section title="11. Contact">
          <p>
            {publisherBlock().map((line) => <React.Fragment key={line}>{line}<br/></React.Fragment>)}
            Privacy: <a href={`mailto:${PRIVACY_EMAIL}`} className="text-accent">{PRIVACY_EMAIL}</a><br/>
            EU/UK Data Protection: <a href={`mailto:${DPO_EMAIL}`} className="text-accent">{DPO_EMAIL}</a>
          </p>
        </Section>
      </article>
    </div>
  );
};

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section className="space-y-2">
    <h2 className="font-display text-lg font-bold text-white tracking-tight">{title}</h2>
    {children}
  </section>
);

const SubHead: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <h3 className="text-white/90 font-medium mt-3">{children}</h3>
);

const List: React.FC<{ items: string[] }> = ({ items }) => (
  <ul className="space-y-1.5 pl-4">
    {items.map((item, i) => (
      <li key={i} className="relative">
        <span className="absolute -left-4 top-2 w-1.5 h-1.5 rounded-full bg-accent" />
        {item}
      </li>
    ))}
  </ul>
);
