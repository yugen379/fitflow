import { CLEAR_POSTER } from '../lib/clearPoster';
import React, { useEffect, useRef, useState, useCallback } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'motion/react';
import { X, AlertTriangle, CheckCircle2, Camera as CameraIcon, RefreshCcw, Timer, Aperture } from 'lucide-react';
import { analyzeFormFrame, reviewFormPhoto, FormFeedback } from '../services/geminiService';
import { PoseOverlay } from './PoseOverlay';
import type { FormVerdict } from '../lib/formRules';
import {
  CAPTURE_FALLBACK_MS, NO_POSE_CAPTURE_MS, REVIEW_PHOTO_PX, REVIEW_PHOTO_QUALITY,
  averageReviewScore, createRepCapture, deviceReview, formCheckXp, mergeReviews, poseSummary, type FormReview,
} from '../lib/formReview';
import { FormReviewSheet } from './session/FormReviewSheet';
import { FittySlot } from './session/FittySlot';
import { haptic } from '../lib/haptics';
import { t, tDyn } from '../i18n/i18n';

import { useBackHandler } from '../lib/backButton';
export interface FormCheckSummary {
  exerciseName: string;
  samples: number;
  avgRating: number;
  worstStatus: 'good' | 'fix' | 'danger';
  topCues: string[];
  durationSec: number;
  /** Photo review lines (text only; the photo is never kept). */
  good?: string[];
  improve?: string[];
  source?: 'ai' | 'device';
}

interface Props {
  exerciseName: string;
  onClose: (summary?: FormCheckSummary) => void;
  /** Fitty's colour follows the streak. */
  streak?: number;
  /** How many more checks in this workout earn XP (the server pays the first few). */
  xpChecksLeft?: number;
}

const INTERVAL_MS = 3000; // live mode: analyze every 3 seconds
const COUNTDOWN_S = 5;

/**
 * Photo review (default): after the countdown the camera waits for the bottom
 * of a rep, measured on-device, takes ONE still, and Fitty presents what is
 * good and what to improve. Live mode (the original form check): a Gemini cue
 * every 3 s over the live skeleton.
 */
type Mode = 'photo' | 'live';
type Phase = 'armed' | 'reviewing' | 'review';

export const FormCheck: React.FC<Props> = ({ exerciseName, onClose, streak = 0, xpChecksLeft = 3 }) => {
  const reduce = useReducedMotion();
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const inflightRef = useRef(false);
  const startedAtRef = useRef<number>(Date.now());
  const allSamplesRef = useRef<FormFeedback[]>([]);
  // Rolling window of measured verdicts. Capped because this fills at ~20 Hz.
  const measuredRef = useRef<{ status: FormVerdict['status']; score: number; cue?: string }[]>([]);
  const lastVerdictRef = useRef<FormVerdict | null>(null);
  /** Photo reviews done while this camera was open. */
  const reviewsRef = useRef<FormReview[]>([]);

  const [mode, setMode] = useState<Mode>('photo');
  const [phase, setPhase] = useState<Phase>('armed');
  const [review, setReview] = useState<FormReview | null>(null);
  /** The frozen still, shown while it is reviewed. Lives only in memory; dropped on close. */
  const [still, setStill] = useState<string | null>(null);
  const [flash, setFlash] = useState(0);

  /**
   * Summary from MEASURED geometry when the on-device model ran. Joint angles
   * beat a language model's read of a JPEG, so those win when both exist; the
   * Gemini path stays as the fallback for devices that could not load the model.
   */
  const buildMeasuredSummary = (): FormCheckSummary | undefined => {
    const m = measuredRef.current;
    if (m.length === 0) return undefined;
    const avgRating = Math.round((m.reduce((a, s) => a + s.score, 0) / m.length / 10) * 10) / 10;
    const worstStatus: FormCheckSummary['worstStatus'] =
      m.some(s => s.status === 'danger') ? 'danger'
      : m.some(s => s.status === 'fix') ? 'fix'
      : 'good';
    // Rank cues by how often they actually fired, not by recency — a fault seen
    // on 40% of frames matters more than one glimpsed in the last rep.
    const counts = new Map<string, number>();
    for (const s of m) if (s.cue) counts.set(s.cue, (counts.get(s.cue) ?? 0) + 1);
    const topCues = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([c]) => c);
    return {
      exerciseName,
      samples: m.length,
      avgRating,
      worstStatus,
      topCues,
      durationSec: Math.round((Date.now() - startedAtRef.current) / 1000),
    };
  };

  /** A photo review is the user's verdict of record: its score, its lines. */
  const buildReviewSummary = (): FormCheckSummary | undefined => {
    const scored = reviewsRef.current.filter((r) => r.score > 0);
    if (!scored.length) return undefined;
    const last = scored[scored.length - 1];
    const avgRating = averageReviewScore(scored);
    return {
      exerciseName,
      samples: scored.length,
      avgRating,
      worstStatus: avgRating >= 8 ? 'good' : avgRating >= 5 ? 'fix' : 'danger',
      topCues: last.improve.slice(0, 3),
      durationSec: Math.round((Date.now() - startedAtRef.current) / 1000),
      good: last.good.slice(0, 3),
      improve: last.improve.slice(0, 3),
      source: last.source,
    };
  };

  const buildSummary = (): FormCheckSummary | undefined => {
    const reviewed = buildReviewSummary();
    if (reviewed) return reviewed;
    const measured = buildMeasuredSummary();
    if (measured) return measured;
    const valid = allSamplesRef.current.filter(s => s.rating > 0);
    if (valid.length === 0) return undefined;
    const avgRating = Math.round((valid.reduce((a, s) => a + s.rating, 0) / valid.length) * 10) / 10;
    const worstStatus =
      valid.some(s => s.status === 'danger') ? 'danger'
      : valid.some(s => s.status === 'fix') ? 'fix'
      : 'good';
    // Top cues = most recent distinct non-empty cues, capped at 3.
    const seen = new Set<string>();
    const topCues: string[] = [];
    for (const s of valid) {
      if (s.cue && !seen.has(s.cue)) {
        seen.add(s.cue);
        topCues.push(s.cue);
        if (topCues.length === 3) break;
      }
    }
    return {
      exerciseName,
      samples: valid.length,
      avgRating,
      worstStatus,
      topCues,
      durationSec: Math.round((Date.now() - startedAtRef.current) / 1000),
    };
  };

  // Closes once. During the exit animation the sheet's Done and Android Back
  // are still live; a second close appended the summary twice (and paid twice).
  const closedRef = useRef(false);
  const handleClose = () => {
    if (closedRef.current) return;
    closedRef.current = true;
    setStill(null); onClose(buildSummary());
  };
  // Android Back closes this overlay instead of leaving the page behind it.
  useBackHandler(true, () => { handleClose(); return true; });

  const [feedback, setFeedback] = useState<FormFeedback | null>(null);
  const [history, setHistory] = useState<FormFeedback[]>([]);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [paused, setPaused] = useState(false);
  // 5-second "get into position" countdown before anything is captured, so the
  // user knows exactly when the AI starts looking. Re-runnable from the header.
  const [countdown, setCountdown] = useState(COUNTDOWN_S);
  useEffect(() => {
    if (countdown <= 0) return;
    const timer = setTimeout(() => {
      setCountdown((c) => c - 1);
    }, 1000);
    return () => clearTimeout(timer);
  }, [countdown]);
  const counting = countdown > 0;
  // Measured, on-device verdict — updates ~20x/sec, independent of Gemini.
  const [verdict, setVerdict] = useState<FormVerdict | null>(null);
  // null = still loading the model; false = unavailable, run Gemini-only.
  const [poseReady, setPoseReady] = useState<boolean | null>(null);

  // ── Photo review: the capture moment ─────────────────────────────────────
  const repCapture = useRef(createRepCapture(exerciseName));
  /** True while the camera is waiting for the bottom of a rep. Read by the ~20 Hz verdict loop. */
  const armedRef = useRef(false);
  armedRef.current = mode === 'photo' && phase === 'armed' && !counting && !paused && !error;
  const captureRef = useRef<() => void>(() => {});

  /**
   * Every analysed frame. Records the sample, and speaks only when a DANGER
   * fault appears — at ~20 Hz anything chattier would talk over itself, and a
   * joint under load in a bad position is the one thing worth interrupting for.
   */
  const handleVerdict = useCallback((v: FormVerdict | null) => {
    setVerdict(v);
    if (v) lastVerdictRef.current = v;
    // The bottom of a rep: take the photo now.
    if (armedRef.current && repCapture.current.feed(v ? v.metrics : null, performance.now())) captureRef.current();
    if (!v) return;
    const cue = v.issues[0]?.cue;
    measuredRef.current.push({ status: v.status, score: v.score, cue });
    if (measuredRef.current.length > 400) measuredRef.current.shift();

  }, []);

  /**
   * Bumped by every start and by the effect cleanup (close or camera flip). A
   * getUserMedia that resolves after its generation ended stops its own tracks:
   * closing the overlay before the permission prompt was answered used to leave
   * the camera on.
   */
  const camGenRef = useRef(0);
  const start = useCallback(async (mode: 'user' | 'environment') => {
    setError(null);
    const gen = ++camGenRef.current;
    try {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach(track => track.stop());
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: mode, width: { ideal: 720 }, height: { ideal: 1280 } },
        audio: false,
      });
      if (gen !== camGenRef.current) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
    } catch (e: any) {
      setError(e?.message?.includes('Permission') ? t('Camera access denied.') : t('Could not start camera.'));
    }
  }, []);

  useEffect(() => {
    start(facingMode);
    return () => {
      camGenRef.current++; // a stream still on its way is stopped when it lands
      streamRef.current?.getTracks().forEach(track => track.stop());
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [facingMode]);

  /** One downscaled JPEG of the current frame, base64 without the prefix. */
  const grabFrame = (width: number, quality: number): { b64: string; url: string } | null => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || video.readyState < 2 || !video.videoWidth) return null;
    const w = width;
    const h = Math.round((video.videoHeight / video.videoWidth) * w) || 768;
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, w, h);
    const url = canvas.toDataURL('image/jpeg', quality);
    return { b64: url.split(',')[1], url };
  };

  const captureAndAnalyze = useCallback(async () => {
    if (mode !== 'live' || paused || counting || inflightRef.current) return;
    inflightRef.current = true;
    setIsAnalyzing(true);
    try {
      const frame = grabFrame(512, 0.7);
      if (!frame) return;
      const fb = await analyzeFormFrame(frame.b64, exerciseName);
      setFeedback(fb);
      setHistory(prev => [fb, ...prev].slice(0, 5));
      allSamplesRef.current = [fb, ...allSamplesRef.current].slice(0, 60);

    } catch {
      // swallow — next tick will retry
    } finally {
      setIsAnalyzing(false);
      inflightRef.current = false;
    }
  }, [exerciseName, paused, counting, mode]);
  // First Gemini read the moment the countdown hits zero, not 3 s later.
  useEffect(() => { if (!counting) void captureAndAnalyze(); }, [counting, mode]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (mode !== 'live') return;
    intervalRef.current = setInterval(captureAndAnalyze, INTERVAL_MS);
    return () => { if (intervalRef.current) clearInterval(intervalRef.current); };
  }, [captureAndAnalyze, mode]);

  /** Take the review photo: freeze, flash, send once, present. */
  const captureForReview = useCallback(async () => {
    if (!armedRef.current) return;
    armedRef.current = false;
    const frame = grabFrame(REVIEW_PHOTO_PX, REVIEW_PHOTO_QUALITY);
    const samples = measuredRef.current.slice();
    const pose = poseSummary(exerciseName, lastVerdictRef.current);
    setPhase('reviewing');
    if (frame) setStill(frame.url);
    setFlash((n) => n + 1);
    void haptic('medium');
    let ai: FormReview | null = null;
    try {
      ai = frame ? await reviewFormPhoto(frame.b64, exerciseName, pose) : null;
    } catch {
      ai = null; // offline or the AI is busy: the measured review below still answers
    }
    const result = mergeReviews(ai, deviceReview(samples, exerciseName))
      ?? { score: 0, good: [], improve: [t('Step back so your whole body is in the photo.')], source: 'device' as const };
    reviewsRef.current = [...reviewsRef.current, result];
    setReview(result);
    setPhase('review');
    void haptic(result.score >= 8 ? 'success' : 'light');
  }, [exerciseName]);
  captureRef.current = () => { void captureForReview(); };

  // Fallbacks for the capture moment: no rep detected in time, or no pose model at all.
  const armed = mode === 'photo' && phase === 'armed' && !counting && !paused && !error;
  useEffect(() => {
    if (!armed) return;
    repCapture.current.reset();
    const wait = poseReady === false ? NO_POSE_CAPTURE_MS : CAPTURE_FALLBACK_MS;
    const id = window.setTimeout(() => captureRef.current(), wait);
    return () => window.clearTimeout(id);
  }, [armed, poseReady]);

  const checkAgain = () => {
    setReview(null);
    setStill(null);
    measuredRef.current = [];
    // Pause is a Live-mode control: carried into Photo mode it left Snap
    // disabled with no Resume button. (Switching to Photo also lands here.)
    setPaused(false);
    setPhase('armed');
    setCountdown(3);
  };

  // One opening of the camera is one form check on the workout, however many
  // photos it took; the server pays the first few checks of each workout.
  // Shown from the same average buildReviewSummary saves, so the sheet never
  // promises more (or less) than the server pays.
  const reviewXp = review && xpChecksLeft > 0 ? formCheckXp(averageReviewScore(reviewsRef.current)) : 0;

  // Measured geometry wins whenever it is available: it is objective and it is
  // current, where a Gemini sample can be up to INTERVAL_MS stale. Gemini's
  // sentence is kept as the secondary line — it is the better coach, just the
  // slower one.
  const shownStatus = verdict?.status ?? feedback?.status;
  const shownCue =
    verdict
      ? (verdict.issues[0]?.cue ? tDyn(verdict.issues[0].cue) : t('Good form — hold that.'))
      : feedback?.cue;
  const shownDetail = verdict ? feedback?.cue : feedback?.details;
  const shownScore = verdict ? Math.round(verdict.score / 10) : feedback?.rating;

  const statusColor =
    shownStatus === 'good' ? 'text-accent'
    : shownStatus === 'danger' ? 'text-accent-2'
    : 'text-accent-3';

  const StatusIcon =
    shownStatus === 'good' ? CheckCircle2
    : shownStatus === 'danger' ? AlertTriangle
    : Aperture;

  return (
    <motion.div
      initial={{ y: '100%' }}
      animate={{ y: 0 }}
      exit={{ y: '100%' }}
      transition={{ type: 'spring', damping: 28, stiffness: 280 }}
      data-testid="form-check"
      data-phase={mode === 'photo' ? phase : 'live'}
      className="fixed inset-0 z-[90] bg-bg flex flex-col"
    >
      <div className="px-5 pt-[calc(env(safe-area-inset-top)+16px)] pb-3 flex justify-between items-center">
        <div className="min-w-0">
          <p className="text-eyebrow text-accent">{t('AI form check')}</p>
          <h2 className="font-display text-xl font-bold text-white tracking-tight truncate">{exerciseName}</h2>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setCountdown(COUNTDOWN_S)}
            className="h-9 px-3 rounded-full bg-white/[0.06] flex items-center gap-1.5 text-xs font-bold text-accent tabular-nums"
            aria-label={t('Restart 5 second timer')}
          >
            <Timer size={14} /> {counting ? `${countdown}s` : '5s'}
          </button>
          <button
            onClick={() => setFacingMode(m => m === 'user' ? 'environment' : 'user')}
            className="w-10 h-10 rounded-lg bg-white/[0.06] flex items-center justify-center text-text-dim hover:text-white"
            aria-label={t('Flip camera')}
          >
            <RefreshCcw size={16} />
          </button>
          <button
            onClick={handleClose}
            className="w-10 h-10 rounded-lg bg-white/[0.06] flex items-center justify-center text-text-dim hover:text-white"
            aria-label={t('Close')}
          >
            <X size={18} />
          </button>
        </div>
      </div>

      {/* Photo review (one still, reviewed) or Live (a cue every 3 s). */}
      <div className="px-5 pb-3" role="radiogroup" aria-label={t('Form check mode')}>
        <div className="flex rounded-lg border border-white/[0.08] p-0.5">
          {(['photo', 'live'] as const).map((m) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={mode === m}
              data-testid={`form-mode-${m}`}
              onClick={() => { setMode(m); if (m === 'photo') checkAgain(); }}
              className={`h-9 flex-1 rounded-md text-xs font-bold transition-colors ${mode === m ? 'bg-accent text-[#06070A]' : 'text-text-dim'}`}
            >
              {m === 'photo' ? t('Photo review') : t('Live')}
            </button>
          ))}
        </div>
      </div>

      <div className="relative flex-1 bg-black overflow-hidden">
        <video
          ref={videoRef}
          poster={CLEAR_POSTER}
          autoPlay
          playsInline
          muted
          className="absolute inset-0 w-full h-full object-cover"
          style={{ transform: facingMode === 'user' ? 'scaleX(-1)' : 'none' }}
        />
        {/* Frame-grab scratch canvas for the Gemini call — never displayed. */}
        <canvas ref={canvasRef} className="hidden" />

        {/* The still being reviewed, frozen over the live feed. Memory only. */}
        {still && mode === 'photo' && (
          <img
            src={still}
            alt=""
            className="absolute inset-0 z-10 w-full h-full object-cover"
            style={{ transform: facingMode === 'user' ? 'scaleX(-1)' : 'none' }}
          />
        )}
        {/* Shutter flash. */}
        {!reduce && flash > 0 && (
          <motion.div
            key={flash}
            className="pointer-events-none absolute inset-0 z-20 bg-white"
            initial={{ opacity: 0.85 }}
            animate={{ opacity: 0 }}
            transition={{ duration: 0.35, ease: 'easeOut' }}
          />
        )}

        {counting && !error && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-black/40 pointer-events-none px-8 text-center">
            <p className="text-eyebrow text-white/80 mb-2">{t('Get into position')}</p>
            <motion.span
              key={countdown}
              initial={{ scale: 1.6, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              className="font-display text-8xl font-bold text-accent tabular-nums"
            >
              {countdown}
            </motion.span>
            <p className="text-xs text-white/70 mt-3">
              {mode === 'photo'
                ? t('Then do a rep. Fitty takes one photo at the bottom and reviews it.')
                : t('AI starts checking your form at 0')}
            </p>
          </div>
        )}

        {/* The live skeleton. Mirrored in lockstep with the video so the lines
            sit on the body rather than its reflection. */}
        {!error && (
          <PoseOverlay
            videoRef={videoRef}
            exerciseName={exerciseName}
            mirrored={facingMode === 'user'}
            paused={paused || counting}
            onVerdict={handleVerdict}
            onReady={setPoseReady}
          />
        )}

        {poseReady === null && !error && (
          <div className="absolute inset-x-0 bottom-24 flex justify-center pointer-events-none">
            <div className="rounded-full bg-black/70 px-4 py-2 text-xs text-white/80">
              {t('Loading body tracking…')}
            </div>
          </div>
        )}

        {poseReady === true && !verdict && !error && !still && (
          <div className="absolute inset-x-0 bottom-24 flex justify-center pointer-events-none">
            <div className="rounded-full bg-black/70 px-4 py-2 text-xs text-white/80">
              {t('Step back so your whole body is in frame')}
            </div>
          </div>
        )}

        {error && (
          <div className="absolute inset-0 z-30 flex flex-col items-center justify-center px-8 text-center bg-bg/90">
            <CameraIcon size={36} className="text-text-dim mb-3" />
            <p className="text-white font-medium">{error}</p>
            <button onClick={() => start(facingMode)} className="btn-3d mt-5 h-11 px-6">{t('Try again')}</button>
          </div>
        )}

        {/* Live feedback overlay (measured on the phone, instant). */}
        {!still && (
          <div className="absolute inset-x-0 top-4 flex justify-center px-4 pointer-events-none">
            <AnimatePresence mode="wait">
              {shownStatus && shownCue && (
                <motion.div
                  key={shownCue}
                  initial={{ opacity: 0, y: -8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  className="bg-black/80 border border-white/[0.08] rounded-xl px-4 py-3 flex items-center gap-3 max-w-md pointer-events-auto"
                >
                  <StatusIcon size={18} className={statusColor} />
                  <div className="flex-1">
                    <p className="text-white text-sm font-medium leading-tight">{shownCue}</p>
                    {mode === 'live' && shownDetail && shownDetail !== shownCue && (
                      <p className="text-text-dim text-xs mt-1 leading-snug">{shownDetail}</p>
                    )}
                  </div>
                  <span className={`num text-xl font-bold ${statusColor}`}>{shownScore || '–'}</span>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        )}

        {/* Fitty, looking at the photo. */}
        {mode === 'photo' && phase === 'reviewing' && (
          <div className="absolute inset-x-0 bottom-6 z-20 flex flex-col items-center gap-2 pointer-events-none" aria-live="polite">
            <FittySlot cue="think" cueKey={flash} size={88} streak={streak} />
            <p className="rounded-full bg-black/75 px-4 py-2 text-sm font-semibold text-white">{t('Fitty is reviewing your form…')}</p>
          </div>
        )}

        {/* Live-mode analyzing indicator */}
        {mode === 'live' && (
          <div className="absolute bottom-4 left-4 flex items-center gap-2">
            <span className={`w-2 h-2 rounded-full ${isAnalyzing ? 'bg-accent' : 'bg-accent/40'}`} />
            <span className="text-xs text-white/70 font-medium">
              {paused ? t('Paused') : isAnalyzing ? t('Analyzing…') : t('Live · every {n}s', { n: INTERVAL_MS / 1000 })}
            </span>
          </div>
        )}

        <AnimatePresence>
          {mode === 'photo' && phase === 'review' && review && (
            <FormReviewSheet
              review={review}
              xp={reviewXp}
              streak={streak}
              onDone={handleClose}
              onAgain={checkAgain}
            />
          )}
        </AnimatePresence>
      </div>

      {!(mode === 'photo' && phase === 'review') && (
        <div className="px-5 pt-4 pb-[calc(env(safe-area-inset-bottom)+16px)] bg-surface border-t border-white/[0.06]">
          {mode === 'photo' ? (
            <>
              <p className="mb-3 text-xs leading-snug text-text-dim" data-testid="form-consent">
                {t('Fitty takes one photo mid-rep and sends it once for an AI review. The photo is never stored.')}
              </p>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => captureRef.current()}
                  disabled={!armed}
                  className="flex-1 btn-ghost h-12 disabled:opacity-50"
                  data-testid="form-snap-now"
                >
                  <Aperture size={16} aria-hidden="true" /> {t('Snap now')}
                </button>
                <button onClick={handleClose} className="flex-1 btn-3d h-12">
                  {t('Done')}
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="flex items-center gap-3">
                <button
                  onClick={() => setPaused(p => !p)}
                  className="flex-1 btn-ghost h-12"
                >
                  {paused ? t('Resume') : t('Pause')}
                </button>
                <button
                  onClick={handleClose}
                  className="flex-1 btn-3d h-12"
                >
                  {t('Done')}
                </button>
              </div>
              {history.length > 1 && (
                <div className="mt-3 flex items-center gap-1.5">
                  {history.slice().reverse().map((h, i) => (
                    <div
                      key={i}
                      className={`flex-1 h-1.5 rounded-full ${
                        h.status === 'good' ? 'bg-accent' : h.status === 'danger' ? 'bg-accent-2' : 'bg-accent-3'
                      }`}
                      title={`${h.rating}/10 — ${h.cue}`}
                    />
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </motion.div>
  );
};
