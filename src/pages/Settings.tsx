import React, { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Rise } from '../components/Rise';
import { SPRING } from '../lib/motion';
import { useAfterFirstPaint } from '../hooks/useAfterFirstPaint';
import { motion, AnimatePresence } from 'motion/react';
import {
  ChevronLeft, Globe, Ruler, Languages, Bell, Shield, FileText, Download, Trash2,
  LogOut, ChevronRight, X, Loader2, Mail, Camera, Mic, Check, Sparkles, Crown,
  KeyRound, MailWarning, Flame, Volume1, Volume2, VolumeX,
} from 'lucide-react';
import { SOUND_KEY, soundChanged, soundWanted } from '../components/fitty/winSfx';
import { fittySfxWanted, setFittySfxWanted } from '../components/fitty/liveSfx';
import { uiSound } from '../lib/uiSfx';
import { isIosApp } from '../lib/platform';
import { askAiConsentAgain, readAiConsent, saveAiConsent } from '../lib/aiConsent';
import { reportSwallowed } from '../lib/telemetry';
import { useUnits } from '../hooks/useUnits';
import { LANGUAGES, getLanguage, msg, setLanguage, t, tDyn, type Lang } from '../i18n/i18n';
import {
  presetOf, legacyWeightUnitFor, UNIT_PRESETS,
  type UnitPrefs, type UnitPreset, type EnergyUnit,
} from '../lib/units';
import { PermissionsPrompt } from '../components/PermissionsPrompt';
import { NotificationPrefsRows } from '../components/NotificationPrefsRows';
import { useAuth } from '../hooks/useAuth';
import { useToast } from '../hooks/useToast';
import { allFeaturesFree, getEntitlement, computeEntitlement, isPlayStoreBuild } from '../lib/billing';
import { openBillingPortal, isPortalConfigured } from '../services/stripeService';
import { purchaseUiAllowed } from '../services/playBillingService';
import { app, auth, resendVerificationEmail } from '../lib/firebase';
import { friendlyAuthError, providerLabel } from '../lib/authErrors';
import { db } from '../lib/firestore';
import { landed } from '../lib/landed';
import { requestPushPermission, isNativeApp, micSupported } from '../lib/pushPermission';
import { pushOffered } from '../lib/platform';
import {
  doc, updateDoc, deleteDoc, serverTimestamp,
  collection, query, where, getDocs, writeBatch,
} from 'firebase/firestore';
import { deleteUser } from 'firebase/auth';
import { cn } from '../lib/utils';
import { saveTextFile } from '../lib/saveFile';
import { workoutsToCsv, type CsvWorkout } from '../lib/workoutCsv';

import { useBackHandler } from '../lib/backButton';
import { HoldToConfirm } from '../components/HoldToConfirm';

/** A deleted account leaves no steps on this phone. Never throws: the account itself is already gone. */
const forgetSteps = async (uid: string): Promise<void> => {
  try {
    const [day, counter] = await Promise.all([import('../lib/pedometer'), import('../lib/backgroundSteps')]);
    await Promise.all([day.forgetStoredDays(uid), counter.forgetBackgroundOwner(uid)]);
  } catch { /* storage blocked: nothing was kept */ }
};
const dateMs = (t: CsvWorkout['timestamp']): number =>
  t instanceof Date ? t.getTime() : typeof t === 'number' ? t : t?.toDate?.().getTime() ?? 0;
/** Injected by vite.config.ts from package.json. */
declare const __APP_VERSION__: string;

const TZ_OFFSET_HOURS = -new Date().getTimezoneOffset() / 60;
const SUPPORT_EMAIL = 'fitflow2000@gmail.com';

export const Settings: React.FC = () => {
  const showRest = useAfterFirstPaint();
  const navigate = useNavigate();
  const { user, profile, signOut } = useAuth();
  const { showToast } = useToast();
  // "Delete account" on the You page opens Settings with the question already up.
  const askDelete = (useLocation().state as { askDelete?: boolean } | null)?.askDelete === true;
  const [confirmDelete, setConfirmDelete] = useState(askDelete);
  // Android Back closes this overlay instead of leaving the page behind it.
  useBackHandler(confirmDelete, () => { setConfirmDelete(false); return true; });
  const [deleting, setDeleting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [camStatus, setCamStatus] = useState<'idle' | 'granted' | 'denied' | 'checking'>('idle');
  const [micStatus, setMicStatus] = useState<'idle' | 'granted' | 'denied' | 'checking'>('idle');
  const [permsPromptOpen, setPermsPromptOpen] = useState(false);
  const [managingBilling, setManagingBilling] = useState(false);

  const baseEnt = getEntitlement(profile);
  // The creator account is free for everything, but it can ALSO hold a real subscription; evaluate
  // that on its own so a paying creator reads "Subscribed" instead of "free during launch".
  const subEnt = profile ? computeEntitlement({ ...profile, authEmail: undefined, email: undefined } as any, Date.now(), false) : baseEnt;
  const ent = !allFeaturesFree() && baseEnt.source === 'launch' && subEnt.isPro && subEnt.source === 'paid' ? subEnt : baseEnt;
  // source 'launch' = every feature free: launch mode OR the creator account.
  // It used to fall through to "Free plan" + "Upgrade to Pro" for the creator.
  const pastDue = (profile as any)?.subscriptionStatus === 'past_due';
  const billingLabel = pastDue && !allFeaturesFree() ? t('Payment problem') : allFeaturesFree() || ent.source === 'launch'
    ? t('FitFlow Pro · free during launch')
    : ent.source === 'paid'
      ? (ent.plan === 'yearly' ? t('Subscribed · Yearly plan') : t('Subscribed · Monthly plan'))
        + (ent.cancelAtPeriodEnd ? ` · ${t('cancels at period end')}` : '')
      : ent.source === 'trial'
        ? (ent.trialDaysLeft === 1 ? t('Free trial · 1 day left') : t('Free trial · {n} days left', { n: ent.trialDaysLeft }))
        : ent.status === 'expired'
          ? t('Trial ended · subscribe to unlock Pro')
          : t('Free plan');

  // Always land on the Pro screen: it shows the plan and renewal date, and carries the
  // button that opens Stripe's billing portal. Jumping straight to Stripe hid all of that.
  const manageBilling = () => { navigate('/pro'); };

  const testCamera = async () => {
    setCamStatus('checking');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } } });
      stream.getTracks().forEach(track => track.stop());
      setCamStatus('granted');
      showToast(t('Camera works'));
    } catch (e: any) {
      setCamStatus('denied');
      showToast(
        e?.name === 'NotAllowedError'
          ? t('Camera blocked — tap the site lock icon in the address bar to allow it')
          : t('Camera unavailable on this device'),
        'error',
      );
    }
  };
  const testMic = async () => {
    setMicStatus('checking');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach(track => track.stop());
      setMicStatus('granted');
      showToast(t('Mic works'));
    } catch {
      setMicStatus('denied');
      showToast(t('Mic blocked or unavailable'), 'error');
    }
  };

  const toggleNotifications = async () => {
    if (!profile?.uid) return;
    // Already enabled → can't un-grant the OS/browser permission, so disable in-app only.
    if (profile.notificationsEnabled) {
      try {
        await updateDoc(doc(db, 'users', profile.uid), { notificationsEnabled: false, updatedAt: serverTimestamp() });
        showToast(t('Push notifications disabled'));
      } catch { showToast(t('Failed to save'), 'error'); }
      return;
    }
    // Not enabled → OS prompt on Android, browser prompt on web; saves the FCM token.
    const r = await requestPushPermission(profile.uid);
    if (r === 'granted') showToast(t('Push notifications enabled'));
    else showToast(
      isNativeApp()
        ? t('Blocked — allow notifications in Settings → Apps → FitFlow, then try again.')
        : t('Allow notifications in your browser settings, then try again.'),
      'info',
    );
  };

  const { prefs: unitPrefs } = useUnits();
  const unitPreset = presetOf(unitPrefs);
  const saveUnits = async (next: UnitPrefs, label: string) => {
    if (!profile?.uid) return;
    try {
      await updateDoc(doc(db, 'users', profile.uid), {
        units: next,
        // Builds from before the units map still read this one.
        weightUnit: legacyWeightUnitFor(next),
        updatedAt: serverTimestamp(),
      });
      showToast(label);
    } catch { showToast(t('Failed to save'), 'error'); }
  };
  const setPreset = (k: UnitPreset) =>
    saveUnits({ ...unitPrefs, ...UNIT_PRESETS[k] }, t('Units set to {preset}', { preset: tDyn(PRESET_LABEL[k]) }));
  const setEnergy = (e: EnergyUnit) => saveUnits({ ...unitPrefs, energy: e }, t('Energy shown in {unit}', { unit: e }));

  // Language is a device setting (the app restarts in it). The profile copy is
  // for server-written text; a failed save must not block the switch.
  const changeLanguage = async (lang: Lang) => {
    if (lang === getLanguage()) return;
    if (profile?.uid) {
      await landed(updateDoc(doc(db, 'users', profile.uid), { language: lang, updatedAt: serverTimestamp() }), 1500).catch(() => {});
    }
    setLanguage(lang);
  };

  const setTzOffset = async () => {
    if (!profile?.uid) return;
    try {
      await updateDoc(doc(db, 'users', profile.uid), {
        tzOffsetHours: TZ_OFFSET_HOURS,
        tzId: Intl.DateTimeFormat().resolvedOptions().timeZone,
      });
      showToast(t('Timezone synced'));
    } catch { showToast(t('Failed to save'), 'error'); }
  };

  const exportData = async () => {
    if (!profile?.uid) return;
    setExporting(true);
    try {
      const collectionsToExport = [
        'meals', 'workouts', 'water_logs', 'sleep_logs', 'wellness_logs',
        'weight_history', 'body_metrics', 'activity_routes', 'notifications',
      ];
      const data: Record<string, any[]> = { user: [profile] };
      // A collection that FAILED to read and a collection that is genuinely
      // empty both used to serialize as []. On a data-export — the artefact a
      // GDPR access request is answered with — silently omitting records while
      // reporting success is the worst of the two failure modes.
      const missing: string[] = [];
      for (const c of collectionsToExport) {
        try {
          const snap = await getDocs(query(collection(db, c), where('userId', '==', profile.uid)));
          data[c] = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        } catch { data[c] = []; missing.push(c); }
      }
      await saveTextFile(
        // Local date, not UTC: just after midnight UTC+8 the UTC date is still "yesterday".
        `fitflow-${profile.uid}-${new Date().toLocaleDateString('en-CA')}.json`,
        'application/json',
        JSON.stringify(data, null, 2),
      );
      showToast(
        missing.length
          ? t('Exported, but {n} section(s) could not be read — try again', { n: missing.length })
          : t('Data exported'),
        missing.length ? 'error' : undefined,
      );
    } catch {
      showToast(t('Export failed'), 'error');
    } finally {
      setExporting(false);
    }
  };

  /** Every set of every workout as a spreadsheet (see lib/workoutCsv). */
  const exportWorkoutsCsv = async () => {
    if (!profile?.uid) return;
    setExporting(true);
    try {
      const snap = await getDocs(query(collection(db, 'workouts'), where('userId', '==', profile.uid)));
      const list = snap.docs.map((d) => d.data() as CsvWorkout);
      // Oldest first, so a chart or pivot reads in time order.
      list.sort((a, b) => (dateMs(a.timestamp) - dateMs(b.timestamp)));
      await saveTextFile(
        `fitflow-workouts-${new Date().toLocaleDateString('en-CA')}.csv`,
        'text/csv',
        workoutsToCsv(list),
      );
      showToast(t('Data exported'));
    } catch {
      showToast(t('Export failed'), 'error');
    } finally {
      setExporting(false);
    }
  };

  const deleteAccount = async () => {
    if (!profile?.uid || !auth.currentUser) return;
    setDeleting(true);
    try {
      // Signed in with Apple: Apple wants the link cancelled too. Closing its window keeps the account.
      const { revokeAppleLink } = await import('../lib/appleRevoke');
      const revoked = await revokeAppleLink();
      if (revoked === 'cancelled') { showToast(t('Nothing was deleted.'), 'info'); return; }
      if (revoked === 'failed') reportSwallowed('settings.appleRevoke', new Error('Apple link not cancelled'));
      const collectionsToWipe = [
        'meals', 'workouts', 'water_logs', 'sleep_logs', 'wellness_logs',
        'weight_history', 'body_metrics', 'activity_routes', 'notifications',
        'posts', 'comments', 'activity_days', 'streak_freezes', 'workout_plans',
      ];
      // Prefer the server. functions/deleteAccount runs with admin privileges and
      // is the only path that erases EVERYTHING the delete-account page promises:
      // it also covers activity_days, streak_freezes, workout_plans, meal_plans
      // and weekly_recaps, and recursiveDelete's the user doc's subcollections
      // (progression, blocks). It was written months ago and never called —
      // nothing in src/ referenced it — so deletion has always run the partial
      // client path below.
      try {
        const { getFunctions, httpsCallable } = await import('firebase/functions');
        await httpsCallable(getFunctions(app), 'deleteAccount')();
        await forgetSteps(profile.uid);
        showToast(t('Account deleted'));
        await signOut();
        navigate('/');
        return;
      } catch (e: any) {
        // Re-auth is the user's to resolve; do not fall through and half-delete.
        if (e?.code === 'functions/unauthenticated' || e?.code === 'auth/requires-recent-login') {
          showToast(t('Please sign in again, then re-try delete'), 'error');
          await signOut();
          return;
        }
        // The server refused or could not be reached. Wiping from here instead
        // would leave a card subscription running with no account to cancel it
        // from, so nothing is deleted and the user can try again.
        if (e?.code !== 'functions/not-found' && e?.code !== 'functions/unimplemented') {
          showToast(t('Could not delete your account. Check your connection and try again.'), 'error');
          return;
        }
        // Function not deployed: the client-side wipe. It is weaker, so it
        // reports honestly.
      }

      let incomplete = false;
      for (const c of collectionsToWipe) {
        try {
          const snap = await getDocs(query(collection(db, c), where('userId', '==', profile.uid)));
          if (snap.empty) continue;
          // Firestore caps a batch at 500 writes. This used to commit one batch
          // per collection, so any user with 500+ meals threw, hit the silent
          // `catch`, and kept that collection forever while being told the
          // account was deleted. Chunk, and remember if anything failed.
          for (let i = 0; i < snap.docs.length; i += 450) {
            const batch = writeBatch(db);
            snap.docs.slice(i, i + 450).forEach(d => batch.delete(d.ref));
            await batch.commit();
          }
        } catch { incomplete = true; }
      }
      try { await deleteDoc(doc(db, 'users', profile.uid)); } catch { incomplete = true; }
      try { await deleteUser(auth.currentUser); } catch (e: any) {
        if (e?.code === 'auth/requires-recent-login') {
          showToast(t('Please sign in again, then re-try delete'), 'error');
          await signOut();
          return;
        }
        throw e;
      }
      // Never claim a complete erasure we did not perform.
      showToast(
        incomplete
          ? t('Account deleted, but some data could not be removed — email fitflow2000@gmail.com')
          : t('Account deleted'),
        incomplete ? 'error' : undefined,
      );
      await forgetSteps(profile.uid);
      navigate('/');
    } catch {
      showToast(t('Delete failed. Try signing out and back in first.'), 'error');
    } finally {
      setDeleting(false);
      setConfirmDelete(false);
    }
  };

  /* ── Account / sign-in method ──────────────────────────────────────────
   * With four ways into FitFlow, "which one did I use?" became a real
   * question — and the wrong answer sends someone round the password-reset
   * loop for an account that has no password.
   */
  const providerIds = (user?.providerData ?? []).map((p) => p.providerId);
  const signInMethods = providerIds.length
    ? providerIds.map((id) => providerLabel(id)).join(', ')
    : t('email and password');
  const [verifiedNow, setVerifiedNow] = useState(user?.emailVerified ?? true);
  const [resending, setResending] = useState(false);

  React.useEffect(() => {
    // `emailVerified` on the cached user is a snapshot from sign-in time, so a
    // user who has just clicked the link would still be nagged. Refresh once on
    // open — that is the moment they come here to check.
    if (!user || user.emailVerified) return;
    user.reload().then(() => setVerifiedNow(auth.currentUser?.emailVerified ?? false)).catch(() => {});
  }, [user]);

  const showVerifyRow = !!user && providerIds.includes('password') && !verifiedNow;

  const resendVerification = async () => {
    if (resending) return;
    setResending(true);
    try {
      await resendVerificationEmail();
      showToast(t('Verification email sent — check your inbox'));
    } catch (e: any) {
      showToast(friendlyAuthError(e?.code), 'error');
    } finally {
      setResending(false);
    }
  };

  return (
    <div className="pb-28 pt-4 px-4 min-h-screen space-y-5">
      <header className="flex items-center gap-3 pt-2">
        <button onClick={() => navigate('/profile')} className="w-10 h-10 glass rounded-xl flex items-center justify-center text-text-dim hover:text-white" aria-label={t('Back')}>
          <ChevronLeft size={18} />
        </button>
        <div>
          <p className="text-eyebrow text-accent">{t('Settings')}</p>
          <h1 className="font-display text-2xl font-bold text-white tracking-tight leading-tight">{t('Preferences')}</h1>
        </div>
      </header>

      <Section title={t('Account')}>
        <Row icon={KeyRound} label={t('Signed in with')} sub={signInMethods} />
        {showVerifyRow && (
          <Row icon={MailWarning} label={t('Email not verified')} sub={user?.email || undefined}>
            <button
              onClick={resendVerification}
              disabled={resending}
              className="shrink-0 h-9 px-3 rounded-xl bg-accent/12 border border-accent/30 text-accent text-xs font-semibold active:scale-[0.98] transition-transform disabled:opacity-60"
            >
              {resending ? t('Sending…') : t('Resend')}
            </button>
          </Row>
        )}
      </Section>

      <Section title={t('Subscription')}>
        <Row icon={Crown} label="FitFlow Pro" sub={billingLabel} />
        {!allFeaturesFree() && (
          <div className="p-3">
            <button
              onClick={manageBilling}
              disabled={managingBilling}
              className="btn-slab w-full h-[52px] flex items-center justify-center gap-2 disabled:opacity-60"
            >
              {managingBilling ? (
                <><Loader2 size={16} className="animate-spin" /> {t('Opening…')}</>
              ) : ent.source === 'paid' || pastDue ? (
                <><Crown size={16} /> {t('Manage subscription')}</>
              ) : purchaseUiAllowed() && ent.source !== 'launch' ? (
                <><Sparkles size={16} /> {t('Upgrade to Pro')}</>
              ) : (
                <><Sparkles size={16} /> {t('About FitFlow Pro')}</>
              )}
            </button>
          </div>
        )}
      </Section>

      <Section title={t('Nutrition')}>
        <button onClick={() => navigate('/nutrition-goals')} className="w-full text-left">
          <Row icon={Ruler} label={t('Macro targets')} sub={t('Calories, macro split, goal-by-day scheduling')}>
            <ChevronRight size={16} className="text-text-dim" />
          </Row>
        </button>
      </Section>

      <Section title={t('Display')}>
        <Row icon={Languages} label={t('Language')} sub={t('The app restarts in the new language. Terms and Privacy Policy stay in English.')}>
          <select
            aria-label={t('Language')}
            value={getLanguage()}
            onChange={(e) => void changeLanguage(e.target.value as Lang)}
            className="bg-white/[0.06] border border-white/10 rounded-lg text-sm text-white px-2 py-1.5 max-w-[9.5rem]"
          >
            {LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}
          </select>
        </Row>
        <Row icon={Ruler} label={t('Units')} sub={tDyn(PRESET_SUB[unitPreset ?? 'custom'])}>
          <Segmented
            ariaLabel={t('Units')}
            options={(Object.keys(PRESET_LABEL) as UnitPreset[]).map(k => ({ id: k, label: tDyn(PRESET_LABEL[k]) }))}
            value={unitPreset}
            onChange={setPreset}
          />
        </Row>
        <Row icon={Flame} label={t('Energy')} sub={unitPrefs.energy === 'kJ' ? t('Kilojoules (1 kcal = 4.184 kJ)') : t('Kilocalories')}>
          <Segmented
            ariaLabel={t('Energy unit')}
            options={[{ id: 'kcal' as const, label: 'kcal' }, { id: 'kJ' as const, label: 'kJ' }]}
            value={unitPrefs.energy}
            onChange={setEnergy}
          />
        </Row>
        <Row icon={Globe} label={t('Timezone')} sub={Intl.DateTimeFormat().resolvedOptions().timeZone}>
          <button onClick={setTzOffset} className="text-xs font-semibold text-accent">{t('Sync now')}</button>
        </Row>
        <SoundSwitch />
        {isIosApp() && <AiSwitch />}
        <FittySfxSwitch />
      </Section>

      {/* Everything from here down is below the first screen. It is built just
          after the first paint, so opening Settings shows its top at once
          instead of waiting for eight sections to be laid out and painted. */}
      {showRest && (<>
      {pushOffered() && <Section title={t('Notifications')}>
        <button onClick={toggleNotifications} className="w-full text-left">
          <Row
            icon={Bell}
            label={t('Push notifications')}
            sub={profile?.notificationsEnabled ? t('Enabled — tap to disable') : t('Disabled — tap to enable')}
          >
            <div className={cn(
              'w-11 h-6 rounded-full p-0.5 transition-colors',
              profile?.notificationsEnabled ? 'bg-accent' : 'bg-white/[0.1]',
            )}>
              <div className={cn(
                'w-5 h-5 rounded-full bg-white shadow-sm transition-transform',
                profile?.notificationsEnabled ? 'translate-x-5' : 'translate-x-0',
              )} />
            </div>
          </Row>
        </button>
        {/* Per-type switches (users/{uid}.notifPrefs), owner 2026-12-17 */}
        <NotificationPrefsRows uid={profile?.uid} prefs={profile?.notifPrefs} masterOn={!!profile?.notificationsEnabled} />
      </Section>}

      <Section title={t('Device permissions')}>
        <button onClick={() => setPermsPromptOpen(true)} className="w-full text-left">
          <Row icon={Sparkles} label={t('Allow everything')} sub={micSupported()
            ? t('One tap to grant camera, mic, and notifications in sequence')
            : pushOffered() ? t('One tap to grant camera and notifications in sequence') : t('Used by barcode scanner, meal photos, AI form check')}>
            <span className="text-xs font-semibold text-accent">{t('Open')}</span>
          </Row>
        </button>
        <button onClick={testCamera} className="w-full text-left">
          <Row
            icon={Camera}
            label={t('Camera')}
            sub={
              camStatus === 'granted' ? t('Allowed — tap to re-test')
              : camStatus === 'denied' ? t('Blocked — see browser site settings')
              : camStatus === 'checking' ? t('Requesting…')
              : t('Used by barcode scanner, meal photos, AI form check')
            }
          >
            {camStatus === 'granted' ? <Check size={16} className="text-accent" />
              : camStatus === 'checking' ? <Loader2 className="animate-spin text-text-dim" size={16} />
              : <span className="text-xs font-semibold text-accent">{camStatus === 'denied' ? t('Retry') : t('Allow')}</span>}
          </Row>
        </button>
        {micSupported() && (
        <button onClick={testMic} className="w-full text-left">
          <Row
            icon={Mic}
            label={t('Microphone')}
            sub={
              micStatus === 'granted' ? t('Allowed — tap to re-test')
              : micStatus === 'denied' ? t('Blocked — see browser site settings')
              : micStatus === 'checking' ? t('Requesting…')
              : t('Used by voice questions to AI Coach')
            }
          >
            {micStatus === 'granted' ? <Check size={16} className="text-accent" />
              : micStatus === 'checking' ? <Loader2 className="animate-spin text-text-dim" size={16} />
              : <span className="text-xs font-semibold text-accent">{micStatus === 'denied' ? t('Retry') : t('Allow')}</span>}
          </Row>
        </button>
        )}
      </Section>

      <Section title={t('Your data')}>
        <button
          onClick={exportData}
          disabled={exporting}
          className="w-full text-left disabled:opacity-50"
        >
          <Row icon={Download} label={t('Export my data')} sub={t('Download everything as JSON')}>
            {exporting ? <Loader2 className="animate-spin text-text-dim" size={16} /> : <ChevronRight size={16} className="text-text-dim" />}
          </Row>
        </button>
        <button
          onClick={exportWorkoutsCsv}
          disabled={exporting}
          className="w-full text-left disabled:opacity-50"
          data-testid="export-csv"
        >
          <Row icon={Download} label={t('Export workouts (CSV)')} sub={t('Every set, ready for Excel or Sheets')}>
            {exporting ? <Loader2 className="animate-spin text-text-dim" size={16} /> : <ChevronRight size={16} className="text-text-dim" />}
          </Row>
        </button>
      </Section>

      <Section title={t('Legal')}>
        <button onClick={() => navigate('/privacy')} className="w-full text-left">
          <Row icon={Shield} label={t('Privacy policy')}>
            <ChevronRight size={16} className="text-text-dim" />
          </Row>
        </button>
        <button onClick={() => navigate('/terms')} className="w-full text-left">
          <Row icon={FileText} label={t('Terms of service')}>
            <ChevronRight size={16} className="text-text-dim" />
          </Row>
        </button>
        <a href={`mailto:${SUPPORT_EMAIL}`} className="block">
          <Row icon={Mail} label={t('Contact support')} sub={SUPPORT_EMAIL}>
            <ChevronRight size={16} className="text-text-dim" />
          </Row>
        </a>
      </Section>

      <button
        onClick={signOut}
        className="mt-4 w-full h-[52px] rounded-xl bg-white/[0.05] flex items-center justify-center gap-2 text-white font-semibold active:scale-[0.98] transition-transform duration-150"
      >
        <LogOut size={16} />
        {t('Sign out')}
      </button>

      {/* Under Sign out (owner, 2027-01-01), as the last thing in Settings */}
      <button onClick={() => setConfirmDelete(true)} className="w-full text-left border-y border-white/[0.08]">
        <Row icon={Trash2} label={t('Delete account')} sub={t('Permanently remove everything')} danger>
          <ChevronRight size={16} className="text-accent-2" />
        </Row>
      </button>

      <p className="text-center text-xs text-text-mute pt-2">
        FitFlow · v{__APP_VERSION__}
      </p>
      </>)}

      <PermissionsPrompt
        open={permsPromptOpen}
        uid={profile?.uid}
        onClose={() => setPermsPromptOpen(false)}
        onComplete={(r) => {
          if (r.camera === 'granted') setCamStatus('granted');
          if (r.camera === 'denied') setCamStatus('denied');
          if (r.mic === 'granted') setMicStatus('granted');
          if (r.mic === 'denied') setMicStatus('denied');
        }}
      />

      <AnimatePresence>
        {confirmDelete && (
          <div className="fixed inset-0 z-[120] flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              className="absolute inset-0 bg-black/80 backdrop-blur-md" onClick={() => setConfirmDelete(false)}
            />
            <motion.div
              initial={{ scale: 0.96, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.96, opacity: 0 }}
              className="relative bg-surface border border-white/[0.06] rounded-3xl p-6 max-w-sm w-full space-y-4"
            >
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-accent-2/12 border border-accent-2/25 flex items-center justify-center shrink-0">
                  <Trash2 className="text-accent-2" size={18} />
                </div>
                <div>
                  <h3 className="font-display text-xl font-bold text-white">{t('Delete your account?')}</h3>
                  <p className="text-sm text-text-dim mt-1 leading-relaxed">
                    {t('This permanently removes your profile, workouts, meals, posts, and all data. Cannot be undone.')}
                  </p>
                  {(profile as any)?.billingSource === 'play' && subEnt.isPro && subEnt.source !== 'trial' && (
                    <p className="text-sm text-white mt-2 leading-relaxed">
                      {t('Your Google Play subscription keeps charging until you cancel it in Google Play. Cancel it there first.')}
                    </p>
                  )}
                </div>
              </div>
              <div className="flex gap-3 pt-2">
                <button onClick={() => setConfirmDelete(false)} className="btn-ghost h-12 flex-1">{t('Cancel')}</button>
                <HoldToConfirm
                  label={t('Hold to delete')}
                  onConfirm={deleteAccount}
                  disabled={deleting}
                  className="h-12 flex-1 bg-accent-2 text-white font-semibold rounded-2xl disabled:opacity-50"
                >
                  {deleting ? <Loader2 className="animate-spin" size={16} /> : t('Hold to delete')}
                </HoldToConfirm>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};

const PRESET_LABEL: Record<UnitPreset, string> = { metric: msg('Metric'), us: msg('US'), uk: msg('UK') };
const PRESET_SUB: Record<UnitPreset | 'custom', string> = {
  metric: 'kg · cm · km · ml',
  us: 'lb · ft in · mi · fl oz',
  uk: 'st lb · cm · km · ml',
  custom: msg('Custom — pick one to reset'),
};

/** The switch: the knob has a little weight, so a flip is felt as well as seen. */
const SwitchKnob: React.FC<{ on: boolean }> = ({ on }) => (
  <div className={cn('flex h-7 w-12 shrink-0 items-center rounded-full p-0.5 transition-colors duration-200', on ? 'bg-accent' : 'bg-white/[0.14]')}>
    <motion.div className="h-6 w-6 rounded-full bg-white" initial={false} animate={{ x: on ? 20 : 0 }} transition={SPRING.snap} />
  </div>
);

function Segmented<T extends string>({ options, value, onChange, ariaLabel }: {
  options: { id: T; label: string }[]; value: T | null; onChange: (v: T) => void; ariaLabel: string;
}) {
  const pill = React.useId();
  return (
    <div role="radiogroup" aria-label={ariaLabel} className="flex shrink-0 bg-surface rounded-xl p-1 border border-white/[0.06]">
      {options.map(o => (
        <button
          key={o.id}
          role="radio"
          aria-checked={value === o.id}
          onClick={() => { if (value !== o.id) onChange(o.id); }}
          className={cn('relative min-h-9 px-3 rounded-lg text-xs font-semibold transition-colors duration-200', value === o.id ? 'text-bg' : 'text-text-dim')}
        >
          {value === o.id && <motion.span layoutId={pill} className="absolute inset-0 rounded-lg bg-accent" transition={SPRING.snap} />}
          <span className="relative">{o.label}</span>
        </button>
      ))}
    </div>
  );
}

/** iPhone: the AI permission (rule 5.1.2(i)). Off works at once; on asks the full question again. */
const AiSwitch: React.FC = () => {
  const [on, setOn] = useState(() => readAiConsent() === 'yes');
  const flip = async () => {
    if (on) { saveAiConsent(false); setOn(false); return; }
    setOn(await askAiConsentAgain());
  };
  return (
    <button type="button" role="switch" aria-checked={on} data-testid="ai-switch" onClick={() => void flip()} className="w-full text-left">
      <Row icon={Sparkles} label={t('AI features')} sub={on ? t('On. Google Gemini answers') : t('Off. Tap to turn on')}>
        <SwitchKnob on={on} />
      </Row>
    </button>
  );
};

/** SoundSwitch tells the Fitty sound row below when it flips. */
const SOUND_SWITCH_EVENT = 'ff-sound-switch';

/** The one-tap sound switch (CLAUDE.md s5): button taps, logs and the reward screens share it
 *  (winSfx SOUND_KEY). Turning it on plays the toggle sound; turning it off is silent. */
const SoundSwitch: React.FC = () => {
  const [on, setOn] = useState(soundWanted);
  const flip = () => {
    const next = !on;
    try { localStorage.setItem(SOUND_KEY, next ? 'on' : 'off'); } catch { /* private mode */ }
    soundChanged();
    setOn(next);
    window.dispatchEvent(new Event(SOUND_SWITCH_EVENT));
    if (next) uiSound('toggle', 'settings');
  };
  return (
    <button type="button" role="switch" aria-checked={on} data-sfx="none" data-testid="sound-switch" onClick={flip} className="w-full text-left">
      <Row icon={on ? Volume2 : VolumeX} label={t('Sounds')} sub={on ? t('Taps, logs and celebrations — tap to mute') : t('Disabled — tap to enable')}>
        <SwitchKnob on={on} />
      </Row>
    </button>
  );
};

/** Fitty's own sounds on Home (owner-approved demo, 2026-12-18 item 4: the pop when you poke him, his servo moves, the
 *  doze and the wake chirp), one tap. It obeys the all-sound switch above: with Sounds off it shows off and stays silent. */
const FittySfxSwitch: React.FC = () => {
  const [mine, setMine] = useState(fittySfxWanted);
  const [all, setAll] = useState(soundWanted);
  // follows the all-sound switch above as it flips
  React.useEffect(() => {
    const on = () => setAll(soundWanted());
    window.addEventListener(SOUND_SWITCH_EVENT, on);
    return () => window.removeEventListener(SOUND_SWITCH_EVENT, on);
  }, []);
  const on = mine && all;
  const flip = () => {
    if (!all) return;
    const next = !mine;
    setFittySfxWanted(next);
    setMine(next);
    if (next) uiSound('toggle', 'settings');
  };
  return (
    <button type="button" role="switch" aria-checked={on} aria-disabled={!all} data-sfx="none" data-testid="fitty-sfx-switch" onClick={flip} className={cn('w-full text-left', !all && 'opacity-50')}>
      <Row icon={on ? Volume1 : VolumeX} label={t('Fitty sound effects')} sub={!all ? t('Off while Sounds is off') : on ? t('His pops, moves and wake-up chirp') : t('Disabled — tap to enable')}>
        <SwitchKnob on={on} />
      </Row>
    </button>
  );
};

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <Rise className="pt-3">
    <h3 className="font-display text-lg font-bold text-white tracking-tight">{title}</h3>
    <div className="mt-2 border-y border-white/[0.08] divide-y divide-white/[0.08] [&>button]:block [&>button]:transition-[background-color,transform] [&>button]:duration-150 [&>button:active]:scale-[0.985] [&>button:active]:bg-white/[0.04] [&>a:active]:bg-white/[0.04]">{children}</div>
  </Rise>
);

const Row: React.FC<{ icon: any; label: string; sub?: string; danger?: boolean; children?: React.ReactNode }> = ({ icon: Icon, label, sub, danger, children }) => (
  <div className="flex min-h-[60px] items-center justify-between gap-3 px-1 py-3">
    <div className="flex items-center gap-3 min-w-0">
      <div className={cn(
        'w-9 h-9 rounded-lg flex items-center justify-center shrink-0',
        danger ? 'bg-accent-2/10 text-accent-2' : 'bg-white/[0.04] text-white/80',
      )}>
        <Icon size={16} />
      </div>
      <div className="min-w-0">
        <p className={cn('font-medium text-sm', danger ? 'text-accent-2' : 'text-white')}>{label}</p>
        {sub && <p className="text-xs text-text-dim truncate">{sub}</p>}
      </div>
    </div>
    {children}
  </div>
);
