import React, { useState, useEffect, useRef } from 'react';
import { Search, Plus, Camera, CameraOff, Sparkles, X, Loader2, ScanBarcode, Image as ImageIcon, Aperture, Pencil, Settings, ChefHat, Trash2 } from 'lucide-react';
import { canOpenAppSettings, openAppSettings } from '../lib/appSettings';
import { OPEN_MEAL_LOG_EVENT } from '../lib/pushRoute';
import { AnimatedNumber } from '../components/AnimatedNumber';
import { MacroVessel } from '../components/MacroVessel';
import { SwipeRow } from '../components/SwipeRow';
import { motion, AnimatePresence } from 'motion/react';
import { useAuth } from '../hooks/useAuth';
import { logMeal, logMeals, updateMeal, deleteMeal } from '../services/dataService';
import { analyzeNutritionLabel } from '../services/geminiService';
import { analyzeMealText, analyzeMealPhoto, analyzeSingleItem, type MealAnalysis } from '../services/mealPipeline';
import {
  lineMacros, mealTotals, servingLine, needsOilChoice, suggestedOil, oilBaseGrams, oilGrams, oilMacros,
  needsHint, cleanHint, diaryName, clampGrams, type ReviewLine, type OilLevel,
} from '../lib/mealMath';
import { searchFood, lookupBarcode, resolveLocalFood } from '../services/foodService';
import { SmartTargetCard } from '../components/SmartTargetCard';
import { lookupCatalog, lookupBarcodeFood, saveBarcodeFood } from '../services/foodCatalogService';
import { labelPlausible } from '../services/foodCatalogUtils';
import { searchBrandedFoods, fetchProductServing } from '../services/remoteFoodSearch';
import { cn } from '../lib/utils';
import { haptic } from '../lib/haptics';
import { MAX_MEAL_KCAL, macrosFor } from '../lib/mealMacros';
import { checkAndAwardBadge } from '../services/badgeService';
import { MealRecord } from '../types';
import { db, safeUnsubscribe } from '../lib/firestore';
import { landed } from '../lib/landed';
import { LoadingBar } from '../components/LoadingBar';
import { collection, query, where, orderBy, onSnapshot, getDocs, getDocsFromCache, limit } from 'firebase/firestore';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import { useToast } from '../hooks/useToast';
import { useNav } from '../lib/useNav';
import { computeDailyTargets } from '../lib/nutritionTargets';
import { useBackHandler } from '../lib/backButton';
import { useTabVisible } from '../components/layout/DockTabs';
import { useUnits } from '../hooks/useUnits';
import { useDayKey } from '../hooks/useDayKey';
import { UnitInput } from '../components/UnitInput';
import { msg, t, tDyn } from '../i18n/i18n';
import { celebrateTask } from '../components/fitty/fittyVictory';

const downscaleToJpegBase64 = async (file: File, maxSide: number): Promise<string> => {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  return canvas.toDataURL('image/jpeg', 0.82).split(',')[1];
};

const SOURCE_LABEL: Record<ReviewLine['source'], string> = {
  table: '', bundled: '', usda: 'USDA', ai_density: msg('estimate'), serving: msg('per serving'), none: msg('not found'),
};

/**
 * A translated sentence whose {placeholders} are JSX (a bold button name, an
 * icon), so translators get the whole sentence and can move the parts.
 */
const withParts = (sentence: string, parts: Record<string, React.ReactNode>): React.ReactNode[] =>
  sentence.split(/(\{\w+\})/).map((piece, i) => {
    const m = /^\{(\w+)\}$/.exec(piece);
    return m && m[1] in parts ? <React.Fragment key={i}>{parts[m[1]]}</React.Fragment> : piece;
  });
/** The bold, white button / setting name inside a camera-permission step. */
const strong = (node: React.ReactNode) => <span className="font-semibold text-white">{node}</span>;

export const Track: React.FC = () => {
  const { profile } = useAuth();
  // Display only: every meal, total and target below stays kcal and grams;
  // kJ / oz are shown and typed, and converted once on the way in.
  const units = useUnits();
  const { showToast } = useToast();
  const navigate = useNav();
  const [search, setSearch] = useState('');
  const [aiOpen, setAiOpen] = useState(false);
  const [scanOpen, setScanOpen] = useState(false);
  // This tab stays alive while you use the others (DockTabs). A scanner left
  // open must not keep the camera streaming in the background — close it the
  // moment the tab is hidden, which stops the stream via the effect below.
  const tabVisible = useTabVisible();
  // Home's "Log meal" leaves a one-shot flag; the moment this tab is on screen the AI log sheet opens,
  // so logging is one tap from Home to typing. Cleared on use, so nothing reopens it later.
  // A tapped meals push leaves the same flag; its event covers this tab already being on show.
  useEffect(() => {
    if (!tabVisible) return;
    const take = () => {
      try {
        if (sessionStorage.getItem('ff_open_ai') === '1') {
          sessionStorage.removeItem('ff_open_ai');
          setAiOpen(true);
        }
      } catch { /* storage blocked: the user just taps the buttons */ }
    };
    take();
    window.addEventListener(OPEN_MEAL_LOG_EVENT, take);
    return () => window.removeEventListener(OPEN_MEAL_LOG_EVENT, take);
  }, [tabVisible]);
  useEffect(() => {
    if (!tabVisible) setScanOpen(false);
  }, [tabVisible]);
  const [aiInput, setAiInput] = useState('');
  // Review list: every row carries its grams and per-100 g values; totals are
  // computed in mealMath, never taken from the AI.
  const [aiReview, setAiReview] = useState<ReviewLine[] | null>(null);
  const [oilLevel, setOilLevel] = useState<OilLevel>('none');
  // Low-confidence fallback: one 2-4 word hint per meal, then decomposition re-runs.
  const [askHint, setAskHint] = useState(false);
  const [hintUsed, setHintUsed] = useState(false);
  const [hintText, setHintText] = useState('');
  const [lastMeal, setLastMeal] = useState<{ text?: string; b64?: string } | null>(null);
  const [addText, setAddText] = useState('');
  const [addBusy, setAddBusy] = useState(false);
  // Edit / delete a logged meal (there was no way to fix a typo or an AI misread).
  const [editMeal, setEditMeal] = useState<MealRecord | null>(null);
  const [editForm, setEditForm] = useState({ name: '', calories: 0, protein: 0, carbs: 0, fats: 0 });
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [editBusy, setEditBusy] = useState(false);
  const openEdit = (m: MealRecord) => {
    setEditMeal(m); setConfirmDelete(false);
    setEditForm({ name: m.name, calories: m.calories || 0, protein: m.protein || 0, carbs: m.carbs || 0, fats: m.fats || 0 });
  };
  // No single meal is over 5,000 kcal: a typo must not wreck the day's numbers.
  const tooBig = (kcal: number): boolean => {
    if (!(kcal > MAX_MEAL_KCAL)) return false;
    void haptic('error');
    showToast(t('One meal can be at most {energy}. Check the number.', { energy: units.formatEnergy(MAX_MEAL_KCAL) }), 'error');
    return true;
  };
  const saveEdit = async () => {
    if (!editMeal?.id || !editForm.name.trim()) return;
    if (tooBig(editForm.calories)) return;
    setEditBusy(true);
    try { await landed(updateMeal(editMeal.id, editForm)); showToast(t('Meal updated'), 'success'); setEditMeal(null); }
    catch { showToast(t('Could not save. Try again.'), 'error'); }
    finally { setEditBusy(false); }
  };
  // Deleting a meal always offers Undo, whether it came from the edit sheet or a swipe. Everything but
  // the ids goes back on Undo, so a slip of the thumb costs one tap.
  const deleteWithUndo = async (gone: MealRecord) => {
    if (!gone.id) return;
    try {
      await landed(deleteMeal(gone.id));
      const { id: _id, timestamp: _ts, userId: _uid, ...restore } = gone as any;
      showToast(t('Removed {name}', { name: gone.name }), 'info', {
        durationMs: 6000,
        action: {
          label: t('Undo'),
          onClick: () => {
            if (!profile?.uid || tooBig(restore.calories)) return;
            logMeal(profile.uid, restore)
              .then(() => showToast(t('Meal restored'), 'success'))
              .catch(() => showToast(t('Could not restore.'), 'error'));
          },
        },
      });
    } catch { showToast(t('Could not delete. Try again.'), 'error'); }
  };
  const removeMeal = async () => {
    if (!editMeal?.id) return;
    if (!confirmDelete) { setConfirmDelete(true); return; }
    setEditBusy(true);
    await deleteWithUndo(editMeal);
    setEditMeal(null);
    setEditBusy(false);
  };
  // Closing the sheet must leave it fresh: the "Not sure what's in this one"
  // stage used to survive a close and greet the next open (found on a phone).
  useEffect(() => { if (!aiOpen) { setAiReview(null); setAskHint(false); setHintText(''); } }, [aiOpen]);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [meals, setMeals] = useState<MealRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [scannedProduct, setScannedProduct] = useState<any>(null);
  // A barcode nothing knows yet: the user is asked for a photo of its label.
  const [labelFor, setLabelFor] = useState<string | null>(null);
  const labelFileRef = useRef<HTMLInputElement>(null);
  const [portionSize, setPortionSize] = useState(100);
  const fileRef = useRef<HTMLInputElement>(null);
  const barcodeFileRef = useRef<HTMLInputElement>(null);
  const qrInstanceRef = useRef<Html5Qrcode | null>(null);
  const scannedRef = useRef(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scanAttempt, setScanAttempt] = useState(0);
  const [scanBlocked, setScanBlocked] = useState(false);
  const gestureStreamRef = useRef<MediaStream | null>(null);
  const [manualOpen, setManualOpen] = useState(false);
  const [shakeManual, setShakeManual] = useState(0);
  // Android Back closes the open sheet instead of the app.
  useBackHandler(aiOpen || scanOpen || manualOpen || !!editMeal, () => {
    if (editMeal) setEditMeal(null);
    else if (aiReview || askHint) { setAiReview(null); setAskHint(false); }
    else if (manualOpen) setManualOpen(false);
    else if (scanOpen) setScanOpen(false);
    else setAiOpen(false);
  });
  const [manualName, setManualName] = useState('');
  const [manualCals, setManualCals] = useState(0);
  const [manualP, setManualP] = useState(0);
  const [manualC, setManualC] = useState(0);
  const [manualF, setManualF] = useState(0);
  // Name + calories is enough: protein, carbs and fat are worked out from the
  // matching food (or a balanced plate) until the user types their own.
  const [macrosAuto, setMacrosAuto] = useState(true);
  useEffect(() => { if (!manualOpen) setMacrosAuto(true); }, [manualOpen]);
  // Set when the sheet was opened from a packaged product: Open Food Facts
  // gives values per 100 g, so the sheet shows an amount field that rescales
  // them. Cleared whenever the sheet closes, so a plain manual entry never
  // inherits it.
  const [manualBase, setManualBase] = useState<null | { name: string; calories: number; protein: number; carbs: number; fats: number }>(null);
  const [manualGrams, setManualGrams] = useState(100);
  // One serving of that product, when its pack states one (looked up by barcode
  // after the sheet opens; the search results only carry per-100 g values).
  const [manualServing, setManualServing] = useState<null | { grams: number; label: string }>(null);
  const servingFor = useRef('');
  useEffect(() => { if (!manualOpen) { setManualBase(null); setManualServing(null); servingFor.current = ''; } }, [manualOpen]);
  const setAmount = (grams: number) => {
    setManualGrams(grams);
    if (!manualBase) return;
    const k = grams / 100;
    setManualName(`${manualBase.name} (${grams}g)`);
    setManualCals(Math.round(manualBase.calories * k));
    setManualP(Math.round(manualBase.protein * k));
    setManualC(Math.round(manualBase.carbs * k));
    setManualF(Math.round(manualBase.fats * k));
  };
  const [aiSuggestions, setAiSuggestions] = useState<any[]>([]);
  const [aiSearching, setAiSearching] = useState(false);
  const [recentLogs, setRecentLogs] = useState<any[]>([]);

  const dayKey = useDayKey();
  useEffect(() => {
    if (!profile?.uid) return;
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const q = query(collection(db, 'meals'),
      where('userId', '==', profile.uid),
      where('timestamp', '>=', today),
      orderBy('timestamp', 'desc'));
    const unsub = onSnapshot(q,
      snap => { setMeals(snap.docs.map(d => ({ id: d.id, ...d.data() } as MealRecord))); setLoading(false); },
      () => setLoading(false),
    );
    return () => safeUnsubscribe(unsub);
  }, [profile?.uid, dayKey]);

  useEffect(() => {
    if (!scanOpen || scannedProduct || scanBlocked || labelFor) return;
    scannedRef.current = false;
    setScanError(null);
    let cancelled = false;
    let startPromise: Promise<void> | null = null;

    // Secure-context guard — getUserMedia silently fails over plain http on LAN IPs.
    if (typeof window !== 'undefined' && !window.isSecureContext && location.hostname !== 'localhost') {
      setScanError(t('Camera requires HTTPS. Use the upload button to scan a photo of the barcode instead.'));
      return;
    }

    // Wait past the modal's scale animation (Framer Motion spring settles ~250ms)
    // before we ask Html5Qrcode to measure the host element. Initializing during
    // the scale transform produces a 0×0 video on some mobile browsers.
    const timer = setTimeout(() => {
      if (cancelled) return;
      const host = document.getElementById('ff-reader');
      if (!host) return;
      // Release the gesture-acquired probe stream right before html5-qrcode
      // re-acquires the camera. Permission is already granted at this point, so
      // its internal getUserMedia succeeds instantly with no second prompt.
      if (gestureStreamRef.current) {
        gestureStreamRef.current.getTracks().forEach(t => t.stop());
        gestureStreamRef.current = null;
      }
      const qr = new Html5Qrcode('ff-reader', {
        formatsToSupport: [
          Html5QrcodeSupportedFormats.EAN_13,
          Html5QrcodeSupportedFormats.EAN_8,
          Html5QrcodeSupportedFormats.UPC_A,
          Html5QrcodeSupportedFormats.UPC_E,
          Html5QrcodeSupportedFormats.CODE_128,
          Html5QrcodeSupportedFormats.CODE_39,
          Html5QrcodeSupportedFormats.QR_CODE,
          Html5QrcodeSupportedFormats.ITF,
        ],
        // Use the browser-native BarcodeDetector when available — way faster
        // and works on Android Chrome even when the JS decoder struggles.
        useBarCodeDetectorIfSupported: true,
        verbose: false,
      } as any);
      qrInstanceRef.current = qr;
      const onScan = (text: string) => {
        if (scannedRef.current) return;
        scannedRef.current = true;
        // Grab the current frame BEFORE stopping — if the DB lookup misses we
        // hand this image to the AI label reader instead of failing.
        const frame = grabFrameBase64();
        qr.stop().catch(() => {});
        resolveAndShow(text, frame);
      };
      const baseConfig = { fps: 10, qrbox: { width: 260, height: 140 }, aspectRatio: 1 };

      // Route everything through `videoConstraints` — Html5Qrcode's strict
      // first-arg validator rejects `{facingMode:{ideal:…}}` and has shipped
      // false-positive failures on some Android builds even for plain string
      // facingMode. The `videoConstraints` field bypasses that validator and
      // forwards directly to getUserMedia.
      const startWith = (vc: MediaTrackConstraints) =>
        qr.start(
          { facingMode: 'environment' }, // truthy dummy; ignored when videoConstraints is valid
          { ...baseConfig, videoConstraints: vc } as any,
          onScan,
          () => {},
        );

      const startOnce = async () => {
        let cams: { id: string; label: string }[] = [];
        try { cams = await Html5Qrcode.getCameras(); } catch { /* no perm yet */ }
        // 1. Best: explicit rear-facing deviceId from enumeration.
        if (cams.length) {
          const back = cams.find(c => /back|rear|environment/i.test(c.label)) || cams[cams.length - 1];
          if (back?.id) {
            try { return await startWith({ deviceId: { exact: back.id } } as MediaTrackConstraints); } catch { /* fall through */ }
          }
        }
        // 2. Hint for rear camera; `ideal` lets the browser pick front if there is no rear.
        try { return await startWith({ facingMode: { ideal: 'environment' } }); } catch { /* fall through */ }
        // 3. Last resort: any camera the browser will give us.
        return await startWith({} as MediaTrackConstraints);
      };

      // The catch returns early on some branches, which widened this to
      // Promise<void | null>; the handler is fire-and-forget either way.
      startPromise = startOnce().then(() => undefined).catch((err: any) => {
        const name = (err && (err.name || err.message || err.toString())) || 'Unknown';
        console.warn('[barcode] camera start failed:', name, err);
        if (/NotAllowed|Permission|SecurityError/i.test(name)) {
          setScanError(t("Camera permission is blocked. Open Settings → Device permissions → Camera to grant access."));
        } else if (/NotReadable|TrackStart|in use/i.test(name)) {
          setScanError(t("Another app is using the camera. Close other camera apps/tabs, then reopen the scanner."));
        } else if (/NoCameras|NotFound|Overconstrained|DevicesNotFound/i.test(name)) {
          setScanError(t("No camera available. Upload a photo of the barcode instead."));
        } else if (/transition/i.test(name)) {
          setScanError(t("Camera is busy starting — tap Retry in a moment."));
        } else if (/secure context|HTTPS/i.test(name)) {
          setScanError(t("Camera needs HTTPS. Use the upload button to scan a photo."));
        } else {
          setScanError(t("Couldn't start the camera ({error}). Upload a photo of the barcode instead.", { error: name }));
        }
      });
    }, 300);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      if (gestureStreamRef.current) {
        gestureStreamRef.current.getTracks().forEach(t => t.stop());
        gestureStreamRef.current = null;
      }
      // Wait for start() to settle before stopping — otherwise stop() throws and
      // the camera stays held by the browser, blocking the next open.
      const inst = qrInstanceRef.current;
      qrInstanceRef.current = null;
      Promise.resolve(startPromise).finally(() => {
        inst?.stop().catch(() => {});
        try { inst?.clear(); } catch {}
      });
    };
  }, [scanOpen, scannedProduct, scanAttempt, scanBlocked, labelFor]);

  // Auto-recover: while the scanner is open, watch the browser's camera-permission
  // state. The moment it flips to "granted" — e.g. the user enabled it in settings
  // and came back — re-open the scanner automatically, so they never have to tap
  // anything again. This is the closest a web app can get to "one click": the user
  // flips ONE toggle and the camera just turns on.
  useEffect(() => {
    if (!scanOpen) return;
    let perm: any = null;
    let active = true;
    const onChange = () => { if (active && perm?.state === 'granted') openScanner(); };
    try {
      (navigator as any).permissions?.query?.({ name: 'camera' as any })
        .then((p: any) => { if (!active) return; perm = p; p.onchange = onChange; })
        .catch(() => {});
    } catch { /* Permissions API unavailable — Retry button still works */ }
    return () => { active = false; if (perm) perm.onchange = null; };
  }, [scanOpen]);

  // Heuristic: are we inside a social-app in-app browser (Instagram, Facebook,
  // TikTok, etc.) or an Android WebView? Those silently block camera access with
  // no prompt — the user has to reopen the link in a real browser.
  const inAppBrowser = (): boolean => {
    if (typeof navigator === 'undefined') return false;
    return /FBAN|FBAV|Instagram|Line\/|Twitter|TikTok|musical_ly|Snapchat|Pinterest|GSA\/|; wv\)/i.test(navigator.userAgent || '');
  };

  // Open the scanner. CRUCIAL: getUserMedia must run *inside this tap handler*.
  // Mobile browsers (especially iOS Safari) only show the camera prompt when the
  // request is tied to a live user gesture. The old code requested the camera
  // later — inside a setTimeout after the modal's open animation — so the gesture
  // was already gone and the browser rejected with NotAllowedError WITHOUT ever
  // prompting. That is exactly the "it never asks, just says blocked" bug.
  const openScanner = async () => {
    setScannedProduct(null);
    setLabelFor(null);
    setScanError(null);
    setScanBlocked(false);

    // Secure-context / no-mediaDevices (insecure origin or locked-down WebView).
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setScanBlocked(true);
      setScanError(inAppBrowser()
        ? t('This in-app browser blocks the camera. Tap the ••• menu → "Open in browser", then scan. Or upload a photo of the barcode below.')
        : t('Camera needs a secure (https) page. Upload a photo of the barcode below instead.'));
      setScanOpen(true);
      return;
    }

    try {
      // Request the camera NOW, within the tap, so the prompt actually appears.
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } } });
      gestureStreamRef.current = stream; // released by the live-scan effect right before html5-qrcode re-acquires
      setScanBlocked(false);
      setScanOpen(true);
    } catch (err: any) {
      const name = err?.name || err?.message || String(err);
      console.warn('[barcode] gesture getUserMedia failed:', name);
      setScanBlocked(true);
      if (/NotAllowed|Permission|SecurityError/i.test(name)) {
        setScanError(inAppBrowser()
          ? t('Camera blocked by this in-app browser. Tap ••• → "Open in Safari/Chrome", then try again — or upload a photo of the barcode below.')
          : t('Camera permission was blocked. Tap the lock / "AA" icon by the address bar → Camera → Allow → reload. Meanwhile, upload a photo of the barcode below.'));
      } else if (/NotReadable|TrackStart|in use/i.test(name)) {
        setScanError(t('Another app is using the camera. Close it, then tap Retry — or upload a photo of the barcode below.'));
      } else if (/NotFound|Devices|Overconstrained/i.test(name)) {
        setScanError(t('No usable camera found. Upload a photo of the barcode below instead.'));
      } else {
        setScanError(t("Couldn't open the camera ({error}). Upload a photo of the barcode below instead.", { error: name }));
      }
      setScanOpen(true); // open in fallback mode — the photo-upload path still works
    }
  };

  // Grab the current live-camera frame as bare base64 JPEG (no data: prefix),
  // for the AI nutrition-label fallback. Returns null if the video isn't ready.
  const grabFrameBase64 = (): string | null => {
    try {
      const video = document.getElementById('ff-reader')?.querySelector('video') as HTMLVideoElement | null;
      if (!video || video.readyState < 2 || !video.videoWidth) return null;
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.drawImage(video, 0, 0);
      return canvas.toDataURL('image/jpeg', 0.85).split(',')[1] || null;
    } catch { return null; }
  };

  const fileToBase64 = (file: Blob): Promise<string | null> =>
    new Promise(res => {
      const r = new FileReader();
      r.onload = () => res((typeof r.result === 'string' ? r.result.split(',')[1] : null) || null);
      r.onerror = () => res(null);
      r.readAsDataURL(file);
    });

  // Map either a FoodProduct (DB) or ScannedNutrition (AI) into the modal shape.
  const showProduct = (p: { name: string; brand?: string; calories: number; protein: number; carbs: number; fats: number; source?: string; unit?: 'g' | 'ml'; serving?: { amount: number; label: string } }, barcode?: string | null) => {
    setLabelFor(null);
    // Start on the pack's own serving when it states one (a 250 ml drink opens at 250 ml, not at
    // 100), otherwise on 100. The old value of the previous scan must not carry over.
    setPortionSize(p.serving?.amount || 100);
    setScannedProduct({
      barcode: barcode || null,
      name: p.name || t('Scanned product'),
      brand: p.brand || '',
      calories100g: Math.round(p.calories) || 0,
      protein100g: Math.round(p.protein) || 0,
      carbs100g: Math.round(p.carbs) || 0,
      fats100g: Math.round(p.fats) || 0,
      unit: p.unit === 'ml' ? 'ml' : 'g',
      serving: p.serving || null,
      source: p.source || 'OFF',
    });
  };

  const fallToManual = (barcode: string | null, message: string) => {
    showToast(message, 'info');
    setScanOpen(false);
    setManualName(barcode ? t('Barcode {code}', { code: barcode }) : '');
    setManualCals(0); setManualP(0); setManualC(0); setManualF(0);
    setManualOpen(true);
  };

  // Unified resolver: (1) barcode → DB lookup, (2) AI reads the captured frame's
  // nutrition label, (3) manual entry. Either input may be null — a decoded
  // barcode with no image still works, and an unreadable barcode with a clear
  // label photo still works via the AI tier.
  const resolveAndShow = async (barcode: string | null, imageBase64: string | null) => {
    setIsAnalyzing(true);
    setScanError(null);
    try {
      if (barcode) {
        // 1) A label another FitFlow user already photographed for this barcode.
        const shared = await lookupBarcodeFood(barcode);
        if (shared) { showProduct({ ...shared, source: 'SHARED' }, barcode); return; }
        // 2) Open Food Facts / USDA (hardened, multi-variant resolver).
        try {
          const product = await lookupBarcode(barcode);
          if (product && product.calories > 0) { showProduct(product, barcode); return; }
        } catch (e) { console.warn('[scan] DB lookup failed', e); }
      }
      // 3) No barcode in the photo: it may be a nutrition label, so read it.
      //    When a barcode WAS read, its photo shows a barcode, not a label, and
      //    asking the AI about it invites made-up numbers: ask for the label.
      if (imageBase64 && !barcode) {
        try {
          const ai = await analyzeNutritionLabel(imageBase64);
          if (ai && labelPlausible(ai)) { showProduct(ai, barcode); return; }
        } catch (e) { console.warn('[scan] AI label read failed', e); }
      }
      // 4) A barcode nobody knows: ask for its nutrition label. Reading it also
      //    teaches the shared catalog, so the next person's scan is instant.
      if (barcode) { setLabelFor(barcode); return; }
      fallToManual(null, t('Could not read that — log it manually'));
    } finally {
      setIsAnalyzing(false);
    }
  };

  const decodeFile = async (file: File): Promise<string | null> => {
    let tempQr: Html5Qrcode;
    try {
      tempQr = new Html5Qrcode('ff-reader-file', {
      formatsToSupport: [
        Html5QrcodeSupportedFormats.EAN_13,
        Html5QrcodeSupportedFormats.EAN_8,
        Html5QrcodeSupportedFormats.UPC_A,
        Html5QrcodeSupportedFormats.UPC_E,
        Html5QrcodeSupportedFormats.CODE_128,
        Html5QrcodeSupportedFormats.CODE_39,
        Html5QrcodeSupportedFormats.QR_CODE,
        Html5QrcodeSupportedFormats.ITF,
      ],
      verbose: false,
      });
    } catch {
      return null; // no mount point: let the AI label read take the photo instead
    }
    try {
      const result = await tempQr.scanFile(file, true);
      return result;
    } catch {
      return null;
    } finally {
      try { tempQr.clear(); } catch {}
    }
  };

  const handleBarcodeFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // reset
    if (!file) return;
    setIsAnalyzing(true);
    setScanError(null);
    try {
      await qrInstanceRef.current?.stop().catch(() => {});
      scannedRef.current = true;
      const [barcode, base64] = await Promise.all([decodeFile(file), fileToBase64(file)]);
      // Even when no barcode decodes, the AI tier reads the label off the photo.
      await resolveAndShow(barcode, base64);
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleLabelFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !labelFor) return;
    setIsAnalyzing(true);
    try {
      const base64 = await fileToBase64(file);
      if (!base64) { showToast(t("Couldn't open that photo. Try again."), "info"); return; }
      const ai = await analyzeNutritionLabel(base64).catch(() => null);
      if (ai && labelPlausible(ai)) { showProduct({ ...ai, source: 'LABEL' }, labelFor); return; }
      showToast(ai
        ? t("Those numbers don't add up. Take the photo straight on, with the whole table in view.")
        : t("Couldn't read the label. Try again in better light, or enter it by hand."), 'info');
    } finally {
      setIsAnalyzing(false);
    }
  };

  const captureFromVideo = async () => {
    setIsAnalyzing(true);
    setScanError(null);
    try {
      const reader = document.getElementById('ff-reader');
      const video = reader?.querySelector('video') as HTMLVideoElement | null;
      if (!video || video.readyState < 2) {
        setScanError(t('Camera not ready yet — wait a moment and try again.'));
        return;
      }
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(video, 0, 0);
      const blob: Blob | null = await new Promise(res => { canvas.toBlob(b => res(b), 'image/jpeg', 0.92); window.setTimeout(() => res(null), 5000); });
      if (!blob) { setScanError(t('Could not grab the frame.')); return; }
      const file = new File([blob], 'capture.jpg', { type: 'image/jpeg' });
      await qrInstanceRef.current?.stop().catch(() => {});
      scannedRef.current = true;
      const [barcode, base64] = await Promise.all([decodeFile(file), fileToBase64(file)]);
      await resolveAndShow(barcode, base64);
    } catch (err) {
      console.warn('Camera capture failed:', err);
      setScanError(t('Something went wrong. Try again.'));
    } finally {
      setIsAnalyzing(false);
    }
  };

  // One food at a time: until the save answers (up to 6 s on a bad line) a second tap logged it twice.
  const logBusy = useRef(false);
  const [logging, setLogging] = useState(false);
  const once = async (work: () => Promise<void>) => {
    if (logBusy.current) return;
    logBusy.current = true; setLogging(true);
    try { await work(); } finally { logBusy.current = false; setLogging(false); }
  };

  const logScanned = () => once(async () => {
    if (!profile?.uid || !scannedProduct || !(portionSize > 0)) return;
    const r = portionSize / 100;
    if (tooBig(scannedProduct.calories100g * r)) return;
    // logMeal queues offline on any failure — safe to always show success.
    await logMeal(profile.uid, {
      name: scannedProduct.unit === 'ml' ? `${scannedProduct.name} (${portionSize} ml)` : scannedProduct.name,
      calories: Math.round(scannedProduct.calories100g * r),
      protein: Math.round(scannedProduct.protein100g * r),
      carbs: Math.round(scannedProduct.carbs100g * r),
      fats: Math.round(scannedProduct.fats100g * r),
      mealType: 'snack',
    });
    void checkAndAwardBadge(profile.uid, 'nutrition_master').catch(() => {}); // never holds the win screen
    void checkAndAwardBadge(profile.uid, 'scanner_pro').catch(() => {});
    celebrateTask('meal');
    setScanOpen(false); setScannedProduct(null); setLabelFor(null);
    // A label read for a barcode nobody had: share it (per 100 g) with everyone.
    let shared = false;
    if (scannedProduct.barcode && (scannedProduct.source === 'LABEL' || scannedProduct.source === 'AI')) {
      // Never for long: until this answers, no other food can be logged from here.
      const late = new Promise<boolean>((r) => { window.setTimeout(() => r(false), 3000); });
      shared = await Promise.race([late, saveBarcodeFood(scannedProduct.barcode, {
        name: scannedProduct.name, brand: scannedProduct.brand || undefined,
        calories: scannedProduct.calories100g, protein: scannedProduct.protein100g,
        carbs: scannedProduct.carbs100g, fats: scannedProduct.fats100g,
      }).catch(() => false)]);
    }
    showToast(shared ? t('Logged, and saved so the next scan of this product is instant') : t('Logged'), 'success');
  });

  // Natural-language quick-add: "2 eggs, toast and a banana" → multiple logged
  // items in one tap. Fast-paths a shared-catalog hit for the exact phrase (#3),
  // then parses the whole description (multi-item) via parseQuickAdd, which never
  // throws and always returns a valid result.
  // Meal type from the clock instead of tagging everything "snack".
  const mealTypeNow = (d = new Date()) => {
    const h = d.getHours();
    return h >= 5 && h < 11 ? 'breakfast' : h >= 11 && h < 16 ? 'lunch' : h >= 17 && h < 22 ? 'dinner' : 'snack';
  };

  // AI results are shown for review before anything is saved: the AI can
  // misread a phrase (autocorrect turned "teh tarik" into "the tarikn"), and
  // silently writing six items to the diary left no way to catch that.
  // Show an analysis for review. Low confidence asks for a short hint first
  // (once per meal); otherwise the itemised list appears with the cooking-oil
  // choice pre-set from how things were cooked.
  const showAnalysis = (a: MealAnalysis, usedHint: boolean, fallbackName: string) => {
    if (a.offline) showToast(t('AI is busy, so these are typical portions. Check the grams before logging.'), 'info');
    if (a.decomposed && needsHint(a.lines, a.obscured, usedHint)) {
      setAskHint(true);
      setAiReview(a.lines.length ? a.lines : null);
      setOilLevel(suggestedOil(a.lines));
      return;
    }
    setAskHint(false);
    if (a.lines.length > 0) {
      setAiReview(a.lines);
      setOilLevel(suggestedOil(a.lines));
    } else {
      // Nothing resolved — slide into manual entry, pre-filled with their text.
      setAiReview(null);
      setManualName(fallbackName);
      setManualCals(0); setManualP(0); setManualC(0); setManualF(0);
      setAiOpen(false); setAiInput('');
      setManualOpen(true);
      showToast(t('Enter the calories yourself'), 'info');
    }
  };

  const handleAiAnalyze = async () => {
    if (!aiInput.trim() || !profile?.uid) return;
    setIsAnalyzing(true);
    const phrase = aiInput.trim();
    setHintUsed(false); setHintText(''); setLastMeal({ text: phrase });

    // Fast path: a food someone already resolved exactly — instant, no AI call.
    try {
      // The bundled list first (offline, instant), then the shared catalog.
      const cat = (await resolveLocalFood(phrase)) || (await lookupCatalog(phrase));
      if (cat && cat.calories > 0) {
        setIsAnalyzing(false);
        showAnalysis({ lines: [servingLine(cat, 0.9)], obscured: false, decomposed: false }, false, phrase);
        return;
      }
    } catch { /* fall through to the pipeline */ }

    let a: MealAnalysis = { lines: [], obscured: false, decomposed: false };
    try { a = await analyzeMealText(phrase); } catch { /* manual entry below */ }
    setIsAnalyzing(false);
    showAnalysis(a, false, phrase);
  };

  // Stage 3: re-run decomposition + lookup with the user's 2-4 word hint.
  const submitHint = async () => {
    const hint = cleanHint(hintText);
    if (!hint || !lastMeal) return;
    setIsAnalyzing(true);
    setHintUsed(true);
    let a: MealAnalysis = { lines: [], obscured: false, decomposed: false };
    try {
      a = lastMeal.b64
        ? await analyzeMealPhoto(lastMeal.b64, 'image/jpeg', hint)
        : await analyzeMealText(lastMeal.text || '', hint);
    } catch { /* keep what we had */ }
    setIsAnalyzing(false);
    if (a.lines.length === 0 && aiReview?.length) { setAskHint(false); return; }
    showAnalysis(a, true, lastMeal.text || hint);
  };

  const updateLine = (i: number, patch: Partial<ReviewLine>) =>
    setAiReview((r) => (r ? r.map((l, j) => (j === i ? { ...l, ...patch } : l)) : r));

  const stepLine = (i: number, dir: 1 | -1) => {
    const l = aiReview?.[i];
    if (!l) return;
    if (l.grams != null) {
      // 10/25 g steps in grams, a clean 0.5/1 oz grid for ounce users.
      updateLine(i, { grams: clampGrams(units.stepFoodMass(l.grams, dir)) });
    } else {
      updateLine(i, { servings: Math.max(0.5, Math.min(10, l.servings + dir * 0.5)) });
    }
  };

  const addReviewItem = async () => {
    const item = addText.trim();
    if (item.length < 2) return;
    setAddBusy(true);
    const line = await analyzeSingleItem(item).catch(() => null);
    setAddBusy(false);
    if (line) {
      setAiReview((r) => [...(r || []), line]);
      setAddText('');
    } else {
      showToast(t('Couldn\'t find "{item}"', { item }), 'info');
    }
  };

  const confirmAiReview = async () => {
    if (!profile?.uid || !aiReview?.length) return;
    setIsAnalyzing(true);
    const mealType = mealTypeNow();
    // Every number below comes from mealMath (grams x per-100 g), not the AI.
    const rows = aiReview
      .map((l) => ({ name: diaryName(l), ...lineMacros(l) }))
      .filter((r) => r.calories > 0);
    if (rows.some((r) => tooBig(r.calories))) { setIsAnalyzing(false); return; }
    if (!rows.length) { setIsAnalyzing(false); showToast(t('Enter the calories yourself'), 'info'); return; }
    const oilG = oilGrams(oilLevel, oilBaseGrams(aiReview));
    // The diary name stays English: it is stored data, like the food names.
    if (oilG > 0) {
      rows.push({ name: `Cooking oil (${oilLevel}, ${oilG} g)`, ...oilMacros(oilLevel, oilBaseGrams(aiReview)) });
    }
    await logMeals(profile.uid, rows.map((r) => ({
      name: r.name, calories: r.calories,
      protein: Math.round(r.protein), carbs: Math.round(r.carbs), fats: Math.round(r.fats),
      mealType,
    })));
    void checkAndAwardBadge(profile.uid, 'nutrition_master').catch(() => {}); // never holds the win screen
    showToast(rows.length === 1 ? t('Logged') : t('Logged {n} items', { n: rows.length }), 'success');
    celebrateTask('meal');
    setAiReview(null); setAiOpen(false); setAiInput(''); setAskHint(false); setOilLevel('none');
    setIsAnalyzing(false);
  };

  useEffect(() => {
    if (!manualOpen || !macrosAuto || manualBase) return;
    let live = true;
    const timer = window.setTimeout(async () => {
      const name = manualName.trim();
      let like = null as null | { protein: number; carbs: number; fats: number };
      like = await lookupMacrosLike(name);
      if (!live) return;
      const m = macrosFor(manualCals, like);
      setManualP(m.protein); setManualC(m.carbs); setManualF(m.fats);
    }, 250);
    return () => { live = false; window.clearTimeout(timer); };
  }, [manualOpen, macrosAuto, manualBase, manualName, manualCals]);
  const typedMacro = (set: (n: number) => void) => (n: number) => { setMacrosAuto(false); set(n); };
  // Only a food the name names outright: a loose search turned "Dinner" into a KFC plate.
  const lookupMacrosLike = async (name: string) => {
    if (name.length < 2) return null;
    try { return await resolveLocalFood(name); } catch { return null; }
  };

  const submitManual = async () => {
    if (!profile?.uid) return;
    if (!manualName.trim() || manualCals <= 0) {
      // A disabled button says nothing. Shake, buzz and say what is missing.
      setShakeManual((n) => n + 1);
      void haptic('error');
      showToast(t('Add a name and a calorie amount to log this meal.'), 'error');
      return;
    }
    if (tooBig(manualCals)) { setShakeManual((n) => n + 1); return; }
    setIsAnalyzing(true);
    // A fast tap can beat the auto-fill: work the macros out again from what is typed now.
    const macros = macrosAuto && !manualBase
      ? macrosFor(manualCals, await lookupMacrosLike(manualName.trim()))
      : { protein: manualP, carbs: manualC, fats: manualF };
    await logMeal(profile.uid, {
      name: manualName.trim(),
      calories: Math.round(manualCals),
      protein: Math.round(macros.protein),
      carbs: Math.round(macros.carbs),
      fats: Math.round(macros.fats),
      mealType: 'snack',
    });
    void checkAndAwardBadge(profile.uid, 'nutrition_master').catch(() => {}); // never holds the win screen
    showToast(t('Logged'), 'success');
    celebrateTask('meal');
    setManualOpen(false);
    setManualName(''); setManualCals(0); setManualP(0); setManualC(0); setManualF(0);
    setIsAnalyzing(false);
  };

  // When search results appear, bring the search field to the top of the screen
  // so the list under it is visible. Only on the change from none to some: once
  // the list is open the user is free to scroll without being pulled back.
  const searchBox = useRef<HTMLDivElement>(null);
  const hadSuggestions = useRef(false);
  useEffect(() => {
    const has = aiSuggestions.length > 0;
    if (has && !hadSuggestions.current) {
      searchBox.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }
    hadSuggestions.current = has;
  }, [aiSuggestions.length]);

  // Search as the user types: the bundled food list first (offline), then USDA.
  useEffect(() => {
    const term = search.trim();
    if (term.length < 2) { setAiSuggestions([]); return; }
    let cancelled = false;
    setAiSearching(true);
    const timer = setTimeout(async () => {
      try {
        const results = (await searchFood(term)).filter(r => r.calories > 0).slice(0, 8);
        if (!cancelled) setAiSuggestions(results);
        // Then branded products (Open Food Facts, via the server). They arrive
        // a moment later and slot in under the best few of our own, so a
        // packaged product is never buried below the fold.
        const branded = await searchBrandedFoods(term);
        if (!cancelled && branded.length) {
          const have = new Set(results.map(r => r.name.toLowerCase()));
          const extra = branded.filter(b => !have.has(b.name.toLowerCase())).slice(0, 5);
          setAiSuggestions([...results.slice(0, 5), ...extra, ...results.slice(5)].slice(0, 10));
        }
      } finally {
        if (!cancelled) setAiSearching(false);
      }
    }, 350);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [search]);

  // Recent distinct meals for one-tap re-log — the fastest possible logging path.
  // Pulls the last ~40 logged meals, dedupes by name, keeps the 8 most recent.
  // Waits for today's meals: it used to read once at 0 meals and again when they landed.
  // The phone's own copy first: the row used to come with the server's answer, half a second into the page, and pushed the rest down.
  useEffect(() => {
    if (!profile?.uid || loading) return;
    let cancelled = false;
    let answered = false;
    const q = query(
      collection(db, 'meals'),
      where('userId', '==', profile.uid),
      orderBy('timestamp', 'desc'),
      limit(40),
    );
    const put = (snap: Awaited<ReturnType<typeof getDocs>>) => {
      const seen = new Set<string>();
      const distinct: any[] = [];
      for (const d of snap.docs) {
        const m = d.data() as any;
        const key = (m.name || '').toLowerCase().trim();
        if (!key || seen.has(key) || !(m.calories > 0) || m.calories > MAX_MEAL_KCAL) continue;
        seen.add(key);
        distinct.push({ name: m.name, calories: m.calories, protein: m.protein || 0, carbs: m.carbs || 0, fats: m.fats || 0 });
        if (distinct.length >= 8) break;
      }
      // the same list again draws nothing
      if (!cancelled) setRecentLogs((old) => (JSON.stringify(old) === JSON.stringify(distinct) ? old : distinct));
    };
    getDocsFromCache(q).then((snap) => { if (!answered && !snap.empty) put(snap); }).catch(() => { /* nothing kept yet */ });
    // no answer from the server: what the phone has stays
    getDocs(q).then((snap) => { answered = true; put(snap); }).catch(() => {});
    return () => { cancelled = true; };
  }, [profile?.uid, meals.length, loading]);

  const reLogBusy = useRef(false);
  const reLog = async (m: any) => {
    if (!profile?.uid || reLogBusy.current || tooBig(m.calories)) return;
    reLogBusy.current = true;
    // Held until the save answers, and a moment longer.
    await logMeal(profile.uid, {
      name: m.name,
      calories: Math.round(m.calories),
      protein: Math.round(m.protein || 0),
      carbs: Math.round(m.carbs || 0),
      fats: Math.round(m.fats || 0),
      mealType: 'snack',
    }).finally(() => { window.setTimeout(() => { reLogBusy.current = false; }, 1200); });
    void checkAndAwardBadge(profile.uid, 'nutrition_master').catch(() => {}); // never holds the win screen
    showToast(t('Re-logged {name}', { name: m.name }), 'success');
    celebrateTask('meal');
  };

  const logSuggestion = (s: any) => once(async () => {
    if (!profile?.uid) return;
    // A packaged product comes per 100 g, and almost nobody eats exactly that.
    // Open the entry sheet with its numbers and an amount to adjust, instead of
    // logging 100 g of chocolate spread on one tap.
    if (s.source === 'OFF') {
      const name = String(s.name).replace(/\s*\(100g\)$/, '');
      setManualBase({ name, calories: s.calories, protein: s.protein, carbs: s.carbs, fats: s.fats });
      setManualGrams(100);
      setManualName(`${name} (100g)`);
      setManualCals(Math.round(s.calories)); setManualP(Math.round(s.protein));
      setManualC(Math.round(s.carbs)); setManualF(Math.round(s.fats));
      setSearch(''); setAiSuggestions([]);
      setManualServing(null);
      setManualOpen(true);
      // Ask for its serving size in the background. The answer is dropped if
      // the sheet has moved on to another product (or closed) by then.
      const code = typeof s.code === 'string' ? s.code : '';
      servingFor.current = code;
      if (code) {
        void fetchProductServing(code).then((serving) => {
          if (serving && servingFor.current === code) setManualServing(serving);
        });
      }
      return;
    }
    if (tooBig(s.calories)) return;
    await logMeal(profile.uid, {
      name: s.name,
      calories: Math.round(s.calories),
      protein: Math.round(s.protein),
      carbs: Math.round(s.carbs),
      fats: Math.round(s.fats),
      mealType: 'snack',
    });
    void checkAndAwardBadge(profile.uid, 'nutrition_master').catch(() => {}); // never holds the win screen
    showToast(t('Logged'), 'success');
    celebrateTask('meal');
    setSearch('');
    setAiSuggestions([]);
  });

  const handleImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !profile?.uid) return;
    // Photos used to be logged straight away from one AI total. Now they go
    // through the same itemised review as typed meals.
    setAiOpen(true); setAiReview(null); setAskHint(false);
    setHintUsed(false); setHintText('');
    setIsAnalyzing(true);
    let a: MealAnalysis = { lines: [], obscured: false, decomposed: false };
    try {
      // Phone photos are 5-10 MB; sent raw they blew the request limit and
      // came back empty (the ramen bug). 1024px JPEG keeps every detail the
      // model needs at ~150 KB.
      const b64 = await downscaleToJpegBase64(file, 1024);
      setLastMeal({ b64 });
      a = await analyzeMealPhoto(b64, 'image/jpeg');
    } catch { /* manual entry below */ }
    setIsAnalyzing(false);
    showAnalysis(a, false, '');
  };

  const filtered = meals.filter(m => m.name.toLowerCase().includes(search.toLowerCase()));
  const totalCals = meals.reduce((a, m) => a + m.calories, 0);
  const totalProtein = meals.reduce((a, m) => a + (m.protein || 0), 0);
  const totalCarbs = meals.reduce((a, m) => a + (m.carbs || 0), 0);
  const totalFats = meals.reduce((a, m) => a + (m.fats || 0), 0);
  const targets = computeDailyTargets(profile);
  const targetCals = targets.calories;

  return (
    <div className="pb-28 pt-4 px-4 space-y-5">
      <div className="pt-2 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-eyebrow text-accent">{t('Nutrition')}</p>
          <h1 className="font-display text-3xl font-bold text-white tracking-tight leading-tight mt-1">{t("Today's intake")}</h1>
        </div>
        {/* The second door to the meal plan. Someone hunting for "meals" comes
            to the Fuel tab first, so the link belongs here as well as on Home. */}
        <button
          onClick={() => navigate('/meal-plan')}
          className="shrink-0 h-11 px-3.5 rounded-full bg-accent-4/12 border border-accent-4/30 text-accent-4 text-[11px] font-semibold inline-flex items-center gap-1.5 active:scale-95 transition-transform"
        >
          <ChefHat size={14} aria-hidden="true" />
          {t('Meal plan')}
        </button>
      </div>

      {/* Macro card */}
      <div className="space-y-4 px-1 pt-2">
        <div className="flex justify-between items-baseline">
          <div>
            <div className="flex items-center gap-2">
              <p className="text-[13px] uppercase tracking-wider font-semibold text-text-dim">{units.energyUnit === 'kJ' ? t('Energy (kJ)') : t('Calories')}</p>
              {targets.dayType !== 'base' && (
                <span className="text-[9px] uppercase tracking-wider font-bold px-1.5 py-0.5 rounded bg-accent/15 text-accent">
                  {targets.dayType === 'workout' ? t('Gym day') : t('Rest day')}
                </span>
              )}
            </div>
            <p className="font-display text-[40px] leading-none font-bold text-white num mt-2">
              <AnimatedNumber value={totalCals} format={(n) => units.formatEnergyNumber(n)} /><span className="text-base text-text-dim font-medium"> / {units.formatEnergyNumber(targetCals)}</span>
            </p>
          </div>
          <button onClick={() => navigate('/nutrition-goals')} className="num text-sm text-accent font-semibold flex items-center gap-1">
            {t('{energy} left', { energy: units.formatEnergyNumber(Math.max(targetCals - totalCals, 0)) })}
          </button>
        </div>
        <div className="w-full h-2 bg-white/[0.08] rounded-full overflow-hidden">
          {/* Fills as you log: a spring, so a new meal visibly pushes the bar forward. */}
          <motion.div
            className="h-full w-full bg-gradient-to-r from-accent-soft via-accent to-accent-bright rounded-full"
            // Slid into view, not widened: a growing width laid the page out again on every frame.
            initial={{ x: '-100%' }}
            animate={{ x: `${Math.min((totalCals / targetCals) * 100, 100) - 100}%` }}
            transition={{ type: 'spring', stiffness: 90, damping: 20 }}
          />
        </div>
        <div className="grid grid-cols-3 gap-3 pt-5">
          <MacroVessel label={t('Protein')} value={totalProtein} target={targets.proteinG} color="text-accent" />
          <MacroVessel label={t('Carbs')} value={totalCarbs} target={targets.carbsG} color="text-accent-3" />
          <MacroVessel label={t('Fats')} value={totalFats} target={targets.fatsG} color="text-accent-2" />
        </div>
        <button
          onClick={() => navigate('/nutrition-goals')}
          className="w-full text-center text-xs text-text-dim hover:text-white transition-colors pt-1"
        >
          {t('Adjust macro targets →')}
        </button>
      </div>

      {/* One elevated surface holds every way to log: search on top, four 72px actions below, hairlines between. */}
      <div className="rounded-xl border border-white/[0.08] bg-surface-2 focus-within:border-accent/30 transition-colors">
      {/* Search. The field sits low on the page and its results open beneath
          it — which, left alone, is behind the dock, and on a phone behind the
          keyboard. `searchBox` lets the results effect bring the field to the
          top of the screen so the list is in view (scroll-mt keeps it off the
          very edge). */}
      <div className="relative scroll-mt-4 border-b border-white/[0.08]" ref={searchBox}>
        <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-text-dim" size={16} />
        <input
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder={t("Search foods or today's meals…")}
          className="w-full h-14 bg-transparent pl-11 pr-10 text-white text-sm placeholder:text-text-dim/50 focus:outline-none"
        />
        {aiSearching && (
          <Loader2 size={14} className="absolute right-4 top-1/2 -translate-y-1/2 text-text-dim animate-spin" />
        )}
        {aiSuggestions.length > 0 && (
          // Up to eight rows now: the list scrolls inside a capped height, so the
          // last results stay reachable above the on-screen keyboard.
          <div className="absolute z-30 left-0 right-0 top-full mt-2 bg-surface border border-white/[0.08] rounded-xl overflow-y-auto overscroll-contain max-h-[42vh] shadow-2xl">
            <p className="sticky top-0 z-10 bg-surface px-4 py-2 text-eyebrow text-accent border-b border-white/[0.04]">{t('Tap to log instantly')}</p>
            {aiSuggestions.map((s, i) => (
              <button
                key={i}
                onClick={() => logSuggestion(s)}
                className="w-full px-4 py-3 flex justify-between items-center hover:bg-white/[0.04] transition-colors text-left"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-white truncate">{s.name}</p>
                  <p className="num text-[10px] text-text-dim mt-0.5 truncate">{s.brand ? `${s.brand} · ` : ''}P{Math.round(s.protein)} · C{Math.round(s.carbs)} · F{Math.round(s.fats)}</p>
                </div>
                <span className="num text-sm text-accent font-semibold shrink-0 ml-2">{units.formatEnergyNumber(Math.round(s.calories))}</span>
              </button>
            ))}
            {/* Required by the Open Database Licence whenever their data is shown. */}
            {aiSuggestions.some(s => s.source === 'OFF') && (
              <p className="px-4 py-2 text-[10px] text-text-dim border-t border-white/[0.04]">
                {t('Packaged products from Open Food Facts (ODbL). Check the label.')}
              </p>
            )}
          </div>
        )}
      </div>

      {/* The four ways to log: one row, 72px tall, hairline-divided. Each is its own clear tap target. */}
      <div className="grid grid-cols-4 divide-x divide-white/[0.08]">
        <motion.button whileTap={{ scale: 0.97 }} onClick={() => setAiOpen(true)} className="h-[72px] flex flex-col items-center justify-center gap-1.5">
          <Sparkles size={20} className="text-accent" />
          <span className="text-xs font-semibold text-white">{t('AI log')}</span>
        </motion.button>
        <motion.button whileTap={{ scale: 0.97 }} onClick={() => fileRef.current?.click()} className="h-[72px] flex flex-col items-center justify-center gap-1.5">
          <Camera size={20} className="text-accent-3" />
          <span className="text-xs font-semibold text-white">{t('Photo')}</span>
        </motion.button>
        <motion.button whileTap={{ scale: 0.97 }} onClick={openScanner} className="h-[72px] flex flex-col items-center justify-center gap-1.5">
          <ScanBarcode size={20} className="text-accent-2" />
          <span className="text-xs font-semibold text-white">{t('Scan')}</span>
        </motion.button>
        <motion.button
          whileTap={{ scale: 0.97 }}
          onClick={() => { setManualName(''); setManualCals(0); setManualP(0); setManualC(0); setManualF(0); setManualOpen(true); }}
          className="h-[72px] flex flex-col items-center justify-center gap-1.5"
        >
          <Pencil size={20} className="text-white/85" />
          <span className="text-xs font-semibold text-white">{t('Manual')}</span>
        </motion.button>
      </div>
      </div>

      {/* Hidden file input for top photo button — no `capture` so the browser lets the user
          pick camera OR gallery. Phones with denied camera permission can still log via gallery. */}
      <input type="file" ref={fileRef} onChange={handleImage} accept="image/*" className="hidden" />

      {/* Speaks up only when the user's own data says the target is off. */}
      <SmartTargetCard compact />

      {/* One-tap re-log — your recent foods, logged again instantly */}
      {recentLogs.length > 0 && (
        <div className="space-y-2">
          <p className="text-eyebrow text-text-dim px-1">{t('Re-log in one tap')}</p>
          {/* ends before the + button, which lies over the right end of this row when the page is at its top */}
          <div className="flex gap-2 overflow-x-auto pb-1 -ml-4 pl-4 mr-[4.25rem] scrollbar-hide">
            {recentLogs.map((m, i) => (
              <motion.button
                key={i}
                whileTap={{ scale: 0.95 }}
                onClick={() => reLog(m)}
                className="glass shrink-0 px-3.5 py-2.5 flex items-center gap-2 rounded-2xl border border-white/[0.06] hover:border-accent/30 transition-colors"
              >
                <Plus size={14} className="text-accent shrink-0" />
                <span className="text-sm font-medium text-white whitespace-nowrap max-w-[150px] truncate">{m.name}</span>
                <span className="num text-[11px] text-text-dim shrink-0">{units.formatEnergyNumber(Math.round(m.calories))}</span>
              </motion.button>
            ))}
          </div>
        </div>
      )}

      {/* Meal list */}
      <div className="space-y-3">
        <div className="flex justify-between items-end px-1">
          <h2 className="font-display text-lg font-bold text-white tracking-tight">{t('Logged')}</h2>
          <span className="num text-xs text-text-dim">{meals.length === 1 ? t('1 item') : t('{n} items', { n: meals.length })}</span>
        </div>
        {loading ? (
          <div className="py-10">
            <LoadingBar label={t('Loading meals')} />
          </div>
        ) : filtered.length ? (<div className="border-t border-white/[0.08]">{filtered.map((m, i) => (
          <SwipeRow
            key={m.id || i}
            delay={Math.min(i, 8) * 0.03}
            ariaLabel={t('Edit {name}', { name: m.name })}
            onOpen={() => openEdit(m)}
            onSwipeDelete={() => { void haptic('warning'); void deleteWithUndo(m); }}
            className="px-1 py-4 flex justify-between items-center cursor-pointer"
          >
            <div className="min-w-0">
              <p className="text-white font-medium">{m.name}</p>
              <div className="flex gap-3 mt-1 num text-xs text-text-dim">
                <span>P {m.protein || 0}g</span>
                <span>C {m.carbs || 0}g</span>
                <span>F {m.fats || 0}g</span>
              </div>
            </div>
            <span className="flex items-center gap-2 shrink-0">
              <span className="num text-xl font-semibold text-accent">{units.formatEnergyNumber(m.calories)}</span>
              <Pencil size={13} className="text-text-mute" aria-hidden />
            </span>
          </SwipeRow>
        ))}</div>) : (
          <div className="py-10 flex flex-col items-center justify-center text-center gap-2 border-t border-white/[0.08]">
            <svg width="64" height="64" viewBox="0 0 64 64" fill="none" className="text-text-mute" aria-hidden="true">
              <circle cx="32" cy="34" r="17" stroke="currentColor" strokeWidth="2" />
              <circle cx="32" cy="34" r="10" stroke="currentColor" strokeWidth="1.5" strokeOpacity="0.5" />
              <path d="M9 14v10a4 4 0 0 0 4 4v22M13 14v9M17 14v10a4 4 0 0 1-4 4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              <path d="M55 14c-4 2-6 8-6 14h6v22" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <p className="text-sm text-text-dim">{t('Nothing logged yet today.')}</p>
          </div>
        )}
      </div>

      {/* FAB */}
      <div className="fixed bottom-24 right-5 z-50">
        <motion.button
          whileTap={{ scale: 0.92 }}
          onClick={() => setAiOpen(true)}
          className="relative w-14 h-14 bg-accent rounded-full flex items-center justify-center text-bg shadow-[0_16px_40px_-8px_rgba(198,255,61,0.5)]"
          aria-label={t('Add meal')}
        >
          <Plus size={26} strokeWidth={2.5} />
        </motion.button>
      </div>

      {/* Barcode scanner */}
      <AnimatePresence>
        {scanOpen && (
          <div className="fixed inset-0 z-[80] flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              className="absolute inset-0 bg-black/90 backdrop-blur-xl" onClick={() => setScanOpen(false)}
            />
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.95, opacity: 0 }}
              className="relative bg-surface w-full max-w-sm rounded-3xl overflow-hidden border border-white/[0.06]"
            >
              {/* The photo decoder's mount point. It lives at the sheet's root:
                  inside the camera view it vanished whenever the camera was
                  blocked, so "Upload a photo of the barcode" could never decode. */}
              <div id="ff-reader-file" className="hidden" />
              <div className="p-5 border-b border-white/[0.06] flex justify-between items-center">
                <div>
                  <p className="text-eyebrow text-accent">{t('Barcode')}</p>
                  <p className="text-white font-medium">{scannedProduct ? t('Product found') : t('Aim at barcode')}</p>
                </div>
                <button onClick={() => setScanOpen(false)} className="w-9 h-9 glass rounded-xl flex items-center justify-center text-white" aria-label={t('Close')}>
                  <X size={16} />
                </button>
              </div>

              {/* Camera blocked → friendly one-screen recovery (web can't open
                  settings itself, so we guide + auto-detect the re-grant). */}
              {!scannedProduct && scanBlocked && (
                <div className="p-6 space-y-5 text-center">
                  <div className="w-16 h-16 mx-auto rounded-2xl bg-accent-2/12 border border-accent-2/25 flex items-center justify-center">
                    <CameraOff size={28} className="text-accent-2" />
                  </div>
                  <div className="space-y-1.5">
                    <h3 className="font-display text-xl font-bold text-white tracking-tight">{t('Turn the camera on')}</h3>
                    <p className="text-sm text-text-dim leading-relaxed">
                      {scanError || t('FitFlow needs camera access to scan barcodes.')}
                    </p>
                  </div>
                  {canOpenAppSettings() ? (
                    /* Native app: real one-tap deep-link to the app's settings. */
                    <ol className="text-left text-sm text-white/80 space-y-2 bg-white/[0.03] border border-white/[0.06] rounded-2xl p-4">
                      <li className="flex gap-2.5"><span className="text-accent font-bold num">1</span><span>{withParts(t('Tap {button} below.'), { button: strong(t('Open app settings')) })}</span></li>
                      <li className="flex gap-2.5"><span className="text-accent font-bold num">2</span><span>{withParts(t('Open {permissions} → {camera} → {allow}.'), { permissions: strong(t('Permissions')), camera: strong(t('Camera')), allow: strong(t('Allow')) })}</span></li>
                      <li className="flex gap-2.5"><span className="text-accent font-bold num">3</span><span>{t('Come back — the scanner turns on automatically.')}</span></li>
                    </ol>
                  ) : (
                    /* Web: browsers forbid opening settings, so guide precisely. */
                    <ol className="text-left text-sm text-white/80 space-y-2 bg-white/[0.03] border border-white/[0.06] rounded-2xl p-4">
                      <li className="flex gap-2.5"><span className="text-accent font-bold num">1</span><span>{withParts(t('Tap the {icon} icon just left of the web address.'), { icon: strong('🔒 / ⓘ') })}</span></li>
                      <li className="flex gap-2.5"><span className="text-accent font-bold num">2</span><span>{withParts(t('Open {permissions} → {camera}.'), { permissions: strong(t('Permissions')), camera: strong(t('Camera')) })}</span></li>
                      <li className="flex gap-2.5"><span className="text-accent font-bold num">3</span><span>{withParts(t('Choose {allow} — the scanner turns on automatically.'), { allow: strong(t('Allow')) })}</span></li>
                    </ol>
                  )}
                  <div className="space-y-2">
                    {canOpenAppSettings() && (
                      <button onClick={() => openAppSettings()} className="btn-3d w-full h-12">
                        <Settings size={16} /> {t('Open app settings')}
                      </button>
                    )}
                    <button onClick={openScanner} className={canOpenAppSettings() ? 'btn-ghost w-full h-12' : 'btn-3d w-full h-12'}>
                      <Camera size={16} /> {t('Try the camera again')}
                    </button>
                    <button onClick={() => barcodeFileRef.current?.click()} className="btn-ghost w-full h-12">
                      <ImageIcon size={16} /> {t('Upload a photo of the barcode instead')}
                    </button>
                  </div>
                  <input ref={barcodeFileRef} type="file" accept="image/*" onChange={handleBarcodeFile} className="hidden" data-testid="barcode-file-blocked" />
                </div>
              )}

              {!scannedProduct && labelFor && (
                <div className="p-6 space-y-4" data-testid="label-step">
                  <div>
                    <p className="font-display text-xl font-bold text-white leading-tight tracking-tight">{t('New product')}</p>
                    <p className="text-sm text-text-dim mt-1 leading-relaxed">
                      {t("Barcode {code} isn't in any database yet. Photograph its nutrition table and FitFlow reads it, then saves it so the next person who scans it gets it instantly.", { code: labelFor })}
                    </p>
                  </div>
                  <button
                    onClick={() => labelFileRef.current?.click()}
                    disabled={isAnalyzing}
                    className="btn-3d w-full h-12 disabled:opacity-50"
                  >
                    {isAnalyzing ? <Loader2 size={16} className="animate-spin" /> : <Camera size={16} />}
                    {isAnalyzing ? t('Reading the label…') : t('Photograph the label')}
                  </button>
                  <button
                    onClick={() => { const code = labelFor; setLabelFor(null); fallToManual(code, t('Enter it from the pack')); }}
                    disabled={isAnalyzing}
                    className="btn-ghost w-full h-11 disabled:opacity-50"
                  >
                    {t('Enter it by hand')}
                  </button>
                  <input ref={labelFileRef} type="file" accept="image/*" capture="environment" onChange={handleLabelFile} className="hidden" data-testid="label-file" />
                </div>
              )}

              {!scannedProduct && !scanBlocked && !labelFor && (
                <>
                  <div className="relative bg-black" style={{ aspectRatio: '1/1' }}>
                    <div id="ff-reader" className="w-full h-full" />
                    <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                      <div className="relative">
                        <div className="border-2 border-accent rounded-xl" style={{ width: 260, height: 140 }} />
                        <div className="absolute top-0 left-0 w-5 h-5 border-t-4 border-l-4 border-accent rounded-tl-lg -translate-x-0.5 -translate-y-0.5" />
                        <div className="absolute top-0 right-0 w-5 h-5 border-t-4 border-r-4 border-accent rounded-tr-lg translate-x-0.5 -translate-y-0.5" />
                        <div className="absolute bottom-0 left-0 w-5 h-5 border-b-4 border-l-4 border-accent rounded-bl-lg -translate-x-0.5 translate-y-0.5" />
                        <div className="absolute bottom-0 right-0 w-5 h-5 border-b-4 border-r-4 border-accent rounded-br-lg translate-x-0.5 translate-y-0.5" />
                      </div>
                    </div>
                    {isAnalyzing && (
                      <div className="absolute inset-0 bg-bg/85 flex flex-col items-center justify-center gap-2 z-10">
                        <Loader2 className="text-accent animate-spin" size={26} />
                        <span className="text-sm text-white">{t('Identifying…')}</span>
                      </div>
                    )}
                  </div>

                  <div className="p-4 border-t border-white/[0.06] space-y-3">
                    {scanError && (
                      <div className="text-xs text-accent-2 bg-accent-2/8 border border-accent-2/20 rounded-xl px-3 py-2 leading-snug flex items-start justify-between gap-3">
                        <span className="flex-1">{scanError}</span>
                        <button
                          onClick={openScanner}
                          className="shrink-0 text-accent underline-offset-2 hover:underline font-medium"
                        >
                          {t('Retry')}
                        </button>
                      </div>
                    )}
                    <div className="flex gap-2">
                      <button
                        onClick={captureFromVideo}
                        disabled={isAnalyzing}
                        className="btn-3d flex-1 h-12 disabled:opacity-50"
                      >
                        <Aperture size={16} />
                        {t('Capture')}
                      </button>
                      <button
                        onClick={() => barcodeFileRef.current?.click()}
                        disabled={isAnalyzing}
                        className="btn-ghost h-12 px-4 disabled:opacity-50"
                        aria-label={t('Upload barcode image')}
                      >
                        <ImageIcon size={16} />
                      </button>
                    </div>
                    <p className="text-xs text-text-mute text-center">
                      {t('Live scanning runs automatically. Tap Capture to force a read on the current frame, or pick a photo.')}
                    </p>
                    <input
                      ref={barcodeFileRef}
                      type="file"
                      accept="image/*"
                      onChange={handleBarcodeFile}
                      data-testid="barcode-file"
                      className="hidden"
                    />
                  </div>
                </>
              )}

              {scannedProduct && (
                <div className="p-6 space-y-5">
                  <div>
                    {scannedProduct.brand && <p className="text-eyebrow text-accent">{scannedProduct.brand}</p>}
                    <p className="font-display text-xl font-bold text-white leading-tight tracking-tight mt-1">{scannedProduct.name}</p>
                    <div className="flex items-center gap-1.5 mt-1">
                      <p className="text-xs text-text-dim">{scannedProduct.unit === 'ml' ? t('Nutrition per 100 ml') : t('Nutrition per 100g')}</p>
                      {scannedProduct.source === 'SHARED' && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-accent bg-accent/10 rounded-full px-2 py-0.5">
                          {t("From a FitFlow user's label")}
                        </span>
                      )}
                      {(scannedProduct.source === 'AI' || scannedProduct.source === 'LABEL') && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-accent-2 bg-accent-2/10 rounded-full px-2 py-0.5">
                          <Sparkles size={10} /> {t('Read by AI')}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="grid grid-cols-4 gap-2">
                    <NutritionCell label={units.energyUnit} v={units.formatEnergyNumber(scannedProduct.calories100g)} />
                    <NutritionCell label="P" v={`${scannedProduct.protein100g}g`} />
                    <NutritionCell label="C" v={`${scannedProduct.carbs100g}g`} />
                    <NutritionCell label="F" v={`${scannedProduct.fats100g}g`} />
                  </div>
                  <div className="space-y-2">
                    {scannedProduct.unit === 'ml' ? (
                      <>
                        {/* A drink: typed in ml or fl oz; kept in whole ml. */}
                        <label className="text-xs text-text-dim font-medium" htmlFor="ff-portion">{t('Portion ({unit})', { unit: units.volumeUnit })}</label>
                        <div className="flex gap-2">
                          <UnitInput
                            id="ff-portion"
                            value={portionSize}
                            unit={units.volumeUnit}
                            toDisplay={units.volumeValue}
                            fromDisplay={units.volumeToMl}
                            onValue={ml => setPortionSize(Math.max(0, Math.min(5000, Math.round(ml))))}
                            className="flex-1 glass rounded-xl h-12 px-3 text-white num focus:outline-none focus:border-accent/40"
                          />
                          <button onClick={logScanned} disabled={logging || !(portionSize > 0)} className="btn-3d px-5 h-12 disabled:opacity-50">{t('Log')}</button>
                        </div>
                        <div className="flex gap-2">
                          {scannedProduct.serving && (
                            <button onClick={() => setPortionSize(scannedProduct.serving.amount)} className="h-9 px-3 rounded-full border border-white/[0.08] text-xs text-white">
                              {t('1 serving · {label}', { label: units.formatVolume(scannedProduct.serving.amount) })}
                            </button>
                          )}
                          <button onClick={() => setPortionSize(100)} className="h-9 px-3 rounded-full border border-white/[0.08] text-xs text-white">{units.formatVolume(100)}</button>
                        </div>
                        <p className="num text-xs text-text-dim">
                          {t('= {energy} for {amount}', { energy: units.formatEnergy(Math.round(scannedProduct.calories100g * portionSize / 100)), amount: units.formatVolume(portionSize) })}
                        </p>
                      </>
                    ) : (
                      <>
                        <label className="text-xs text-text-dim font-medium" htmlFor="ff-portion">{t('Portion ({unit})', { unit: units.foodMassUnit })}</label>
                        <div className="flex gap-2">
                          {/* Typed in g or oz; kept in whole grams (converted once). */}
                          <UnitInput
                            id="ff-portion"
                            value={portionSize}
                            unit={units.foodMassUnit}
                            toDisplay={units.foodMassValue}
                            fromDisplay={units.foodMassToG}
                            onValue={g => setPortionSize(Math.round(g))}
                            className="flex-1 glass rounded-xl h-12 px-3 text-white num focus:outline-none focus:border-accent/40"
                          />
                          <button onClick={logScanned} disabled={logging || !(portionSize > 0)} className="btn-3d px-5 h-12 disabled:opacity-50">{t('Log')}</button>
                        </div>
                        {scannedProduct.serving && (
                          <button onClick={() => setPortionSize(scannedProduct.serving.amount)} className="h-9 px-3 rounded-full border border-white/[0.08] text-xs text-white">
                            {t('One serving ({amount} g)', { amount: scannedProduct.serving.amount })}
                          </button>
                        )}
                        <p className="num text-xs text-text-dim">
                          {t('= {energy} for {amount}', { energy: units.formatEnergy(Math.round(scannedProduct.calories100g * portionSize / 100)), amount: units.formatFoodMass(portionSize) })}
                        </p>
                      </>
                    )}
                  </div>
                  <button onClick={() => setScannedProduct(null)} className="w-full text-center text-sm text-text-dim hover:text-white transition-colors">
                    {t('← Scan another')}
                  </button>
                </div>
              )}
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Edit / delete a logged meal */}
      <AnimatePresence>
        {editMeal && (
          <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center sm:p-4">
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              className="absolute inset-0 bg-black/80 backdrop-blur-md" onClick={() => setEditMeal(null)} />
            <motion.div
              initial={{ y: 30, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 30, opacity: 0 }}
              transition={{ type: 'spring', damping: 28 }}
              className="relative bg-surface w-full max-w-sm rounded-t-3xl sm:rounded-3xl p-6 space-y-4 border border-white/[0.06] max-h-[92dvh] overflow-y-auto overscroll-contain"
            >
              <div className="flex justify-between items-center">
                <div>
                  <p className="text-eyebrow text-accent">{t('Logged meal')}</p>
                  <p className="text-white font-medium text-sm">{t('Edit or remove')}</p>
                </div>
                <button onClick={() => setEditMeal(null)} className="w-9 h-9 rounded-xl bg-white/[0.04] flex items-center justify-center text-text-dim" aria-label={t('Close')}>
                  <X size={16} />
                </button>
              </div>
              <input
                value={editForm.name}
                onChange={e => setEditForm(f => ({ ...f, name: e.target.value }))}
                maxLength={100}
                aria-label={t('Meal name')}
                className="w-full glass rounded-2xl px-4 py-3 text-white text-sm focus:outline-none"
              />
              <div className="grid grid-cols-4 gap-2">
                {([[units.energyUnit, 'calories'], ['P g', 'protein'], ['C g', 'carbs'], ['F g', 'fats']] as const).map(([label, key]) => (
                  <label key={key} className="flex flex-col gap-1">
                    <span className="text-[10px] uppercase tracking-wider text-text-dim text-center">{label}</span>
                    {key === 'calories' ? (
                      // Typed in kcal or kJ, saved as whole kcal. Left alone, the
                      // stored kcal is saved back untouched.
                      <UnitInput
                        inputMode="numeric"
                        value={editForm.calories}
                        unit={units.energyUnit}
                        toDisplay={units.energyInputValue}
                        fromDisplay={units.energyToKcal}
                        onValue={k => setEditForm(f => ({ ...f, calories: Math.max(0, Math.round(k)) }))}
                        className="w-full glass rounded-xl px-2 py-2 text-white num text-center"
                      />
                    ) : (
                    <input
                      type="number" inputMode="numeric" min={0}
                      value={editForm[key]}
                      onChange={e => setEditForm(f => ({ ...f, [key]: Math.max(0, Number(e.target.value) || 0) }))}
                      className="w-full glass rounded-xl px-2 py-2 text-white num text-center"
                    />
                    )}
                  </label>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <button
                  onClick={removeMeal}
                  disabled={editBusy}
                  className={cn('btn-ghost h-12 disabled:opacity-50', confirmDelete && 'border-accent-2/50 text-accent-2')}
                >
                  <Trash2 size={15} /> {confirmDelete ? t('Tap to confirm') : t('Delete')}
                </button>
                <button onClick={saveEdit} disabled={editBusy || !editForm.name.trim()} className="btn-3d h-12 disabled:opacity-50">
                  {editBusy ? <Loader2 className="animate-spin" size={16} /> : t('Save')}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* AI modal */}
      <AnimatePresence>
        {aiOpen && (
          <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center sm:p-4">
            <motion.div
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              className="absolute inset-0 bg-black/80 backdrop-blur-md" onClick={() => setAiOpen(false)}
            />
            <motion.div
              initial={{ y: 30, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 30, opacity: 0 }}
              transition={{ type: 'spring', damping: 28 }}
              className="relative bg-surface w-full max-w-sm rounded-t-3xl sm:rounded-3xl p-6 space-y-4 border border-white/[0.06] max-h-[92dvh] overflow-y-auto overscroll-contain"
            >
              <div className="flex justify-between items-center">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 ai-gradient-box rounded-xl flex items-center justify-center">
                    <Sparkles size={16} className="text-accent" />
                  </div>
                  <div>
                    <p className="text-eyebrow text-accent">{t('AI nutrition')}</p>
                    <p className="text-white font-medium text-sm">{t('Describe what you ate')}</p>
                  </div>
                </div>
                <button onClick={() => setAiOpen(false)} className="w-9 h-9 rounded-xl bg-white/[0.04] flex items-center justify-center text-text-dim" aria-label={t('Close')}>
                  <X size={16} />
                </button>
              </div>
              {askHint ? (
                <div className="space-y-3">
                  <p className="text-sm text-white font-medium">{t("Not sure what's in this one")}</p>
                  <p className="text-xs text-text-dim">{t("Some of it is hidden or unclear. Name it in a few words and I'll check again.")}</p>
                  <input
                    value={hintText}
                    onChange={e => setHintText(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter') submitHint(); }}
                    maxLength={60}
                    placeholder={t('e.g. chicken curry with rice')}
                    aria-label={t('What is in the meal')}
                    className="w-full glass rounded-2xl px-4 h-12 text-white text-sm placeholder:text-text-dim/50 focus:outline-none"
                    autoFocus
                  />
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      onClick={() => { setAskHint(false); if (!aiReview) { setLastMeal(null); } }}
                      disabled={isAnalyzing}
                      className="btn-ghost h-12 disabled:opacity-50"
                    >
                      {aiReview ? t('Skip') : t('Back')}
                    </button>
                    <button onClick={submitHint} disabled={isAnalyzing || !cleanHint(hintText)} className="btn-3d h-12 disabled:opacity-50">
                      {isAnalyzing ? <Loader2 className="animate-spin" size={16} /> : t('Check again')}
                    </button>
                  </div>
                </div>
              ) : aiReview ? (() => {
                const totals = mealTotals(aiReview, oilLevel);
                const oilBase = oilBaseGrams(aiReview);
                const oilG = oilGrams(oilLevel, oilBase);
                const logLabel = t('Log {energy}', { energy: units.formatEnergy(totals.calories) });
                return (
                <div className="space-y-3">
                  <p className="text-xs text-text-dim">{t("Check before saving. Adjust grams, remove or add items. Calories are worked out from each food's per-100 g value.")}</p>
                  <ul className="space-y-2" aria-label={t('Meal items')}>
                    {aiReview.map((it, i) => {
                      const m = lineMacros(it);
                      const tag = SOURCE_LABEL[it.source];
                      return (
                      <li key={i} className="glass rounded-2xl px-3 py-3 space-y-2">
                        <div className="flex items-center gap-2">
                          <div className="flex-1 min-w-0">
                            <p className="text-white text-sm font-medium truncate">
                              {it.name}
                              {tag && <span className={cn('ml-2 text-[10px] font-normal', it.source === 'none' ? 'text-red-400' : 'text-text-mute')}>{tDyn(tag)}</span>}
                            </p>
                            <p className="num text-[11px] text-text-dim">
                              {it.per100 ? `${units.formatEnergy(Math.round(it.per100.kcal))}/100 g · ` : ''}P {Math.round(m.protein)}g · C {Math.round(m.carbs)}g · F {Math.round(m.fats)}g
                            </p>
                          </div>
                          <span className="num text-accent font-semibold text-sm" data-testid="line-kcal">{units.formatEnergyNumber(m.calories)}</span>
                          <button
                            onClick={() => setAiReview(r => (r && r.length > 1 ? r.filter((_, j) => j !== i) : null))}
                            className="w-8 h-8 rounded-lg bg-white/[0.04] flex items-center justify-center text-text-dim"
                            aria-label={t('Remove {name}', { name: it.name })}
                          >
                            <X size={14} />
                          </button>
                        </div>
                        {it.source === 'none' ? (
                          <label className="flex items-center gap-2 text-[11px] text-text-dim">
                            {t('Not in the database — {unit} for this portion:', { unit: units.energyUnit })}
                            <input
                              type="number" inputMode="numeric" min={0}
                              aria-label={t('Calories for {name}', { name: it.name })}
                              className="w-20 h-8 rounded-lg bg-white/[0.04] px-2 text-white num"
                              onBlur={e => {
                                // Typed in kcal or kJ; stored as whole kcal.
                                const kcal = Math.round(units.energyToKcal(e.target.value) ?? 0);
                                if (kcal > 0) { updateLine(i, { ...servingLine({ name: it.name, calories: kcal, protein: 0, carbs: 0, fats: 0 }, it.confidence), grams: null, name: it.grams ? `${it.name} (${it.grams} g)` : it.name }); }
                              }}
                            />
                          </label>
                        ) : (
                          <div className="flex items-center gap-2">
                            <button onClick={() => stepLine(i, -1)} className="w-8 h-8 rounded-lg bg-white/[0.04] text-white" aria-label={t('Less {name}', { name: it.name })}>−</button>
                            {it.grams != null ? (
                              <label className="flex items-center gap-1 text-[11px] text-text-dim">
                                {/* g, or oz on imperial; the line keeps whole grams (converted once). */}
                                <UnitInput
                                  value={it.grams}
                                  unit={units.foodMassUnit}
                                  toDisplay={units.foodMassValue}
                                  fromDisplay={units.foodMassToG}
                                  onValue={g => updateLine(i, { grams: clampGrams(g) })}
                                  onCommit={g => { const grams = clampGrams(g) || 1; updateLine(i, { grams }); return grams; }}
                                  aria-label={units.foodMassUnit === 'oz' ? t('Ounces of {name}', { name: it.name }) : t('Grams of {name}', { name: it.name })}
                                  className="w-16 h-8 rounded-lg bg-white/[0.04] px-2 text-white num text-center"
                                />
                                {units.foodMassUnit}
                              </label>
                            ) : (
                              <span className="num text-[11px] text-text-dim min-w-16 px-1 text-center whitespace-nowrap">{it.servings === 1 ? t('×{n} serving', { n: it.servings }) : t('×{n} servings', { n: it.servings })}</span>
                            )}
                            <button onClick={() => stepLine(i, 1)} className="w-8 h-8 rounded-lg bg-white/[0.04] text-white" aria-label={t('More {name}', { name: it.name })}>+</button>
                          </div>
                        )}
                      </li>
                      );
                    })}
                  </ul>

                  <div className="flex gap-2">
                    <input
                      value={addText}
                      onChange={e => setAddText(e.target.value)}
                      onKeyDown={e => { if (e.key === 'Enter') addReviewItem(); }}
                      placeholder={t('Add item, e.g. egg 50g')}
                      aria-label={t('Add an item')}
                      className="flex-1 glass rounded-xl px-3 h-10 text-white text-sm placeholder:text-text-dim/50 focus:outline-none"
                    />
                    <button onClick={addReviewItem} disabled={addBusy || addText.trim().length < 2} className="btn-ghost h-10 px-3 disabled:opacity-50" aria-label={t('Add item')}>
                      {addBusy ? <Loader2 className="animate-spin" size={14} /> : <Plus size={14} />}
                    </button>
                  </div>

                  {needsOilChoice(aiReview) && (
                    <div className="space-y-1.5">
                      <p className="text-[11px] text-text-dim">{t('Cooking oil')} {oilG > 0 ? <span className="num">· +{units.formatFoodMass(oilG)}, {units.formatEnergy(oilMacros(oilLevel, oilBase).calories)}</span> : null}</p>
                      <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label={t('Cooking oil')}>
                        {(['none', 'light', 'heavy'] as OilLevel[]).map(o => (
                          <button
                            key={o}
                            role="radio"
                            aria-checked={oilLevel === o}
                            onClick={() => setOilLevel(o)}
                            className={cn('h-9 rounded-xl text-xs font-semibold capitalize border',
                              oilLevel === o ? 'bg-accent/15 border-accent/50 text-accent' : 'bg-white/[0.03] border-white/[0.06] text-text-dim')}
                          >
                            {o === 'none' ? t('none') : o === 'light' ? t('light') : t('heavy')}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <p className="num text-[11px] text-text-dim text-right" data-testid="meal-totals">
                    P {Math.round(totals.protein)}g · C {Math.round(totals.carbs)}g · F {Math.round(totals.fats)}g
                  </p>
                  <div className="grid grid-cols-2 gap-3">
                    <button onClick={() => { setAiReview(null); setOilLevel('none'); }} disabled={isAnalyzing} className="btn-ghost h-12 disabled:opacity-50">
                      {t('Edit text')}
                    </button>
                    <button onClick={confirmAiReview} disabled={isAnalyzing || totals.calories <= 0} className="btn-3d h-12 disabled:opacity-50">
                      {isAnalyzing ? <Loader2 className="animate-spin" size={16} /> : logLabel}
                    </button>
                  </div>
                </div>
                );
              })() : (
              <>
              <textarea
                value={aiInput}
                onChange={e => setAiInput(e.target.value)}
                disabled={isAnalyzing}
                placeholder={t('e.g. a bowl of oatmeal with blueberries and honey')}
                className="w-full glass rounded-2xl p-4 text-white min-h-[110px] text-sm placeholder:text-text-dim/50 focus:outline-none focus:border-accent/30 resize-none"
              />
              {isAnalyzing && (
                <p className="text-xs text-accent flex items-center gap-2" role="status">
                  <Loader2 className="animate-spin" size={12} /> {t('Reading your meal and estimating portions…')}
                </p>
              )}
              <div className="grid grid-cols-2 gap-3">
                <button
                  onClick={() => fileRef.current?.click()}
                  disabled={isAnalyzing}
                  className="btn-ghost h-12 disabled:opacity-50"
                >
                  <Camera size={16} className="text-accent" />
                  {t('Photo')}
                </button>
                <button
                  onClick={handleAiAnalyze}
                  disabled={isAnalyzing || !aiInput.trim()}
                  className="btn-3d h-12 disabled:opacity-50"
                >
                  {isAnalyzing ? <Loader2 className="animate-spin" size={16} /> : <><Sparkles size={14} /> {t('Analyse')}</>}
                </button>
              </div>
              </>
              )}
              <p className="text-center text-xs text-text-mute">
                {t('Gemini names the foods and portions; calories come from nutrition data')}
              </p>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Manual entry modal */}
      <AnimatePresence>
        {manualOpen && (
          <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center sm:p-4">
            <motion.div
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              className="absolute inset-0 bg-black/80 backdrop-blur-md" onClick={() => setManualOpen(false)}
            />
            <motion.div
              initial={{ y: 30, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 30, opacity: 0 }}
              transition={{ type: 'spring', damping: 28 }}
              className="relative bg-surface w-full max-w-sm rounded-t-3xl sm:rounded-3xl p-6 space-y-4 border border-white/[0.06] max-h-[92dvh] overflow-y-auto overscroll-contain"
            >
              <div className="flex justify-between items-center">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-white/[0.06] border border-white/15 flex items-center justify-center">
                    <Pencil size={16} className="text-white/85" />
                  </div>
                  <div>
                    <p className="text-eyebrow text-accent">{manualBase ? t('Packaged food') : t('Manual log')}</p>
                    <p className="text-white font-medium text-sm">{manualBase ? t('Set how much you had') : t('Type the numbers yourself')}</p>
                  </div>
                </div>
                <button onClick={() => setManualOpen(false)} className="w-9 h-9 rounded-xl bg-white/[0.04] flex items-center justify-center text-text-dim" aria-label={t('Close')}>
                  <X size={16} />
                </button>
              </div>
              <input
                value={manualName}
                onChange={e => setManualName(e.target.value)}
                maxLength={100}
                placeholder={t('Food name')}
                className="w-full glass rounded-2xl h-12 px-4 text-white text-sm placeholder:text-text-dim/50 focus:outline-none focus:border-accent/30"
              />
              {manualBase && (
                <div className="space-y-2">
                  <label className="text-xs text-text-dim font-medium ml-1">{units.foodMassUnit === 'oz' ? t('Amount (oz)') : t('Amount (g or ml)')}</label>
                  {/* g, or oz on imperial; the amount is kept in whole grams (converted once). */}
                  <UnitInput
                    inputMode={units.foodMassUnit === 'oz' ? 'decimal' : 'numeric'}
                    aria-label={units.foodMassUnit === 'oz' ? t('Amount in ounces') : t('Amount in grams')}
                    value={manualGrams}
                    unit={units.foodMassUnit}
                    showZero={false}
                    toDisplay={units.foodMassValue}
                    fromDisplay={units.foodMassToG}
                    onValue={g => setAmount(Math.min(5000, Math.max(0, Math.round(g))))}
                    placeholder={units.foodMassUnit === 'oz' ? '3.5' : '100'}
                    className="w-full glass rounded-2xl h-12 px-4 num text-lg font-semibold text-white text-center focus:outline-none focus:border-accent/40"
                  />
                  {manualServing && (
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setAmount(manualServing.grams)}
                        className={cn('flex-1 h-10 rounded-xl text-xs font-medium border transition-colors truncate px-2',
                          manualGrams === manualServing.grams ? 'border-accent/50 text-accent bg-accent/10' : 'border-white/[0.08] text-text-dim')}
                      >
                        {t('1 serving · {label}', { label: manualServing.label })}
                      </button>
                      <button
                        type="button"
                        onClick={() => setAmount(100)}
                        className={cn('h-10 px-4 rounded-xl text-xs font-medium border transition-colors',
                          manualGrams === 100 ? 'border-accent/50 text-accent bg-accent/10' : 'border-white/[0.08] text-text-dim')}
                      >
                        {units.formatFoodMass(100)}
                      </button>
                    </div>
                  )}
                  <p className="text-[10px] text-text-dim ml-1">
                    {t('{energy} per 100 g, from Open Food Facts. Check it against the label.', { energy: units.formatEnergy(Math.round(manualBase.calories)) })}
                  </p>
                </div>
              )}
              <div className="space-y-2">
                <label className="text-xs text-text-dim font-medium ml-1">{t('Calories ({unit})', { unit: units.energyUnit })}</label>
                {/* Typed in kcal or kJ; logged as whole kcal (converted once). */}
                <UnitInput
                  inputMode="numeric"
                  value={manualCals}
                  unit={units.energyUnit}
                  showZero={false}
                  toDisplay={units.energyInputValue}
                  fromDisplay={units.energyToKcal}
                  onValue={k => setManualCals(Math.round(k))}
                  placeholder="0"
                  className="w-full glass rounded-2xl h-14 px-4 num text-2xl font-semibold text-white text-center focus:outline-none focus:border-accent/40"
                />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <MacroInput label={t('Protein (g)')} value={manualP} onChange={typedMacro(setManualP)} />
                <MacroInput label={t('Carbs (g)')} value={manualC} onChange={typedMacro(setManualC)} />
                <MacroInput label={t('Fats (g)')} value={manualF} onChange={typedMacro(setManualF)} />
              </div>
              {macrosAuto && !manualBase && manualCals > 0 && (
                <p className="text-xs text-text-dim ml-1" data-testid="manual-macros-auto">
                  {t('Worked out from the name and calories. Change them if you know better.')}
                </p>
              )}
              <button
                key={shakeManual}
                onClick={submitManual}
                disabled={isAnalyzing}
                className={cn('btn-3d w-full h-12 disabled:opacity-50', shakeManual > 0 && 'shake-x')}
              >
                {isAnalyzing ? <Loader2 className="animate-spin" size={16} /> : <><Plus size={14} /> {t('Log meal')}</>}
              </button>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};

const MacroInput: React.FC<{ label: string; value: number; onChange: (n: number) => void }> = ({ label, value, onChange }) => (
  <div>
    <label className="text-[10px] text-text-dim font-medium ml-1 mb-1 block">{label}</label>
    <input
      type="number"
      inputMode="numeric"
      value={value || ''}
      onChange={e => onChange(parseInt(e.target.value) || 0)}
      placeholder="0"
      className="w-full glass rounded-xl h-12 px-2 num text-base font-semibold text-white text-center focus:outline-none focus:border-accent/40"
    />
  </div>
);

const NutritionCell: React.FC<{ label: string; v: any }> = ({ label, v }) => (
  <div className="glass p-2.5 text-center">
    <p className="text-[10px] text-text-dim font-medium">{label}</p>
    <p className="num text-sm font-semibold text-white mt-0.5">{v}</p>
  </div>
);
