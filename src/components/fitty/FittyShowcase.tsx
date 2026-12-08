import React, { Suspense, lazy, useEffect, useState } from 'react';
import { tierForStreak } from './fittyTier';
import { Moon, Play, RotateCcw, Sun, Volume2, VolumeX } from 'lucide-react';
import cinematicFullUrl from '../../assets/fitty/fitty-cinematic-9x16.mp4';
import { t } from '../../i18n/i18n';
import { FittyCharacter, FittyErrorBoundary } from './FittyCharacter';
import { FittyCharge } from './FittyChargeBadge';
import { FittyCinematic } from './FittyCinematic';
import { CHARGE_VISUALS, type FittyChargeLevel } from './fittyCharge';
import {
  getChargeLine,
  getComebackLine,
  getFirstLaunchLine,
  getGoalDoneLine,
  getStreakLine,
  getTapReactionPool,
  pickNonRepeating,
} from './fittyLines';
import {
  ALL_FITTY_FACES,
  ALL_FITTY_MOVES,
  type FittyFace,
  type FittyMove,
} from './fittyStateMachine';

const Fitty3DStage = lazy(() => import('./Fitty3DStage'));

const CHARGE_SCORES: Record<FittyChargeLevel, number> = {
  full: 92,
  good: 72,
  low: 48,
  exhausted: 24,
};

/** Timestamp (seconds) after Fitty says "Let's get started" (~14.45s) + brief poised hold before CTA appears. */
const LAST_WORD_TIMESTAMP_SEC = 14.9;

/**
 * Standalone 9:16 Phone Studio for Fitty (served on /character-preview.html).
 *
 * Flow:
 *   1. Plays the full 9:16 intro video cleanly inside the 9:16 phone screen (no extra buttons).
 *   2. At the exact last spoken word ("Let's get started" / video end), ONLY the "Get Started"
 *      CTA button appears on the phone screen while Fitty holds his final pose.
 *   3. Clicking "Get Started" pops open the interactive 3D Fitty page & studio controls.
 */
export const FittyShowcase: React.FC = () => {
  const params = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;

  const [theme, setTheme] = useState<'dark' | 'light'>(() =>
    params?.get('theme') === 'light' ? 'light' : 'dark',
  );
  const [charge, setCharge] = useState<FittyChargeLevel>(() => {
    const q = params?.get('charge') as FittyChargeLevel | null;
    return q && q in CHARGE_VISUALS ? q : 'full';
  });
  const [stageMode, setStageMode] = useState<'cinematic' | '3d' | 'puppet'>(() => {
    const m = params?.get('mode');
    if (m === '3d') return '3d';
    if (m === 'cinematic') return 'cinematic';
    if (m === 'puppet' || params?.has('move') || params?.has('face') || params?.has('charge') || params?.has('theme')) {
      return 'puppet';
    }
    return 'cinematic';
  });
  const [showGetStarted, setShowGetStarted] = useState(false);
  const [move, setMove] = useState<FittyMove>(() => {
    const q = params?.get('move') as FittyMove | null;
    return q && ALL_FITTY_MOVES.includes(q) ? q : 'hover';
  });
  const [face, setFace] = useState<FittyFace>(() => {
    const q = params?.get('face') as FittyFace | null;
    return q && ALL_FITTY_FACES.includes(q) ? q : CHARGE_VISUALS[charge].defaultFace;
  });
  const [muted, setMuted] = useState(true);
  const [videoKey, setVideoKey] = useState(0);
  const [doubleTumble, setDoubleTumble] = useState(false);
  const [streak, setStreak] = useState(() => {
    const n = Number(params?.get('streak'));
    return Number.isFinite(n) && params?.has('streak') ? n : 7;
  });
  const [moveKey, setMoveKey] = useState(0);
  const [tapCount, setTapCount] = useState(0);
  const [look, setLook] = useState({ x: 0, y: 0 });
  const [speech, setSpeech] = useState(() => getChargeLine(charge));
  const [shardBurst, setShardBurst] = useState(false);
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 640 : true,
  );

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  useEffect(() => {
    const onResize = () => setIsDesktop(window.innerWidth >= 640);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const triggerMove = (nextMove: FittyMove, opts?: { double?: boolean; burst?: boolean; nextFace?: FittyFace; line?: string }) => {
    if (stageMode === 'cinematic') setStageMode('3d');
    setDoubleTumble(Boolean(opts?.double));
    setMove(nextMove);
    if (opts?.nextFace) setFace(opts.nextFace);
    if (opts?.line) setSpeech(opts.line);
    setShardBurst(Boolean(opts?.burst));
    setMoveKey((k) => k + 1);
  };

  const selectCharge = (nextCharge: FittyChargeLevel) => {
    setCharge(nextCharge);
    setFace(CHARGE_VISUALS[nextCharge].defaultFace);
    setMove(nextCharge === 'exhausted' ? 'idle' : 'hover');
    setSpeech(getChargeLine(nextCharge));
    setShardBurst(false);
    setMoveKey((k) => k + 1);
  };

  const replayIntro = () => {
    setShardBurst(false);
    setShowGetStarted(false);
    setMuted(false);
    setStageMode('cinematic');
    setVideoKey((k) => k + 1);
  };

  const handleGetStarted = () => {
    setShowGetStarted(false);
    setStageMode('3d');
    setMove('wave');
    setFace('excited');
    setSpeech(t("What's up, my warrior?"));
    setMoveKey((k) => k + 1);
  };

  const handleCinematicTime = (sec: number) => {
    if (sec >= LAST_WORD_TIMESTAMP_SEC && !showGetStarted) {
      setShowGetStarted(true);
    }
  };

  const handleTapFitty = () => {
    const n = tapCount + 1;
    setTapCount(n);
    const nextLine = pickNonRepeating(getTapReactionPool(), speech, n);
    triggerMove('jump', { nextFace: n % 2 === 0 ? 'happy' : 'wink', line: nextLine });
  };

  const inIntro = stageMode === 'cinematic';

  return (
    <FittyErrorBoundary>
      <div
        data-testid="fitty-showcase-shell"
        style={{
          display: 'flex',
          flexDirection: isDesktop ? 'row' : 'column',
          alignItems: isDesktop ? 'center' : 'stretch',
          justifyContent: 'center',
          gap: isDesktop ? '28px' : '16px',
          padding: isDesktop ? '20px' : '0',
          minHeight: '100dvh',
          width: '100%',
          boxSizing: 'border-box',
        }}
        className="bg-bg text-text overflow-x-hidden"
      >
        {/* Realistic 9:16 Phone Screen Frame */}
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', flexShrink: 0, width: isDesktop ? 'auto' : '100%' }}>
          <div
            data-testid="phone-bezel"
            style={
              isDesktop
                ? {
                    width: '384px',
                    padding: '12px',
                    borderRadius: '46px',
                    background: '#14171F',
                    border: '1px solid rgba(255,255,255,0.16)',
                    position: 'relative',
                    boxSizing: 'border-box',
                  }
                : { width: '100%', position: 'relative' }
            }
          >
            <div
              data-testid="phone-screen-9x16"
              data-stage-mode={stageMode}
              style={
                isDesktop
                  ? {
                      width: '360px',
                      height: '640px',
                      aspectRatio: '9 / 16',
                      borderRadius: '36px',
                      overflow: 'hidden',
                      display: 'flex',
                      flexDirection: 'column',
                      position: 'relative',
                      border: '1px solid rgba(255,255,255,0.08)',
                    }
                  : {
                      width: '100%',
                      minHeight: '100dvh',
                      display: 'flex',
                      flexDirection: 'column',
                      position: 'relative',
                    }
              }
              className="bg-bg"
              onPointerMove={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                const nx = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
                const ny = ((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1;
                setLook({ x: Math.max(-1, Math.min(1, nx)), y: Math.max(-1, Math.min(1, ny)) });
              }}
              onPointerLeave={() => setLook({ x: 0, y: 0 })}
            >
              {inIntro ? (
                <div
                  className="relative flex-1 w-full h-full flex flex-col"
                  style={{ backgroundColor: '#04060A' }}
                  onClick={() => {
                    if (muted) setMuted(false);
                  }}
                >
                  <div className="absolute inset-0">
                    <FittyCinematic
                      src={cinematicFullUrl}
                      variant="full"
                      charge={charge}
                      theme={theme}
                      muted={muted}
                      playKey={videoKey}
                      onEnded={() => setShowGetStarted(true)}
                      onError={() => setShowGetStarted(true)}
                      onTimeUpdate={handleCinematicTime}
                    />
                  </div>

                  {isDesktop && (
                    <div
                      style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 24px 6px', position: 'relative', zIndex: 10, flexShrink: 0 }}
                    >
                      <span className="num text-[12px] font-bold text-white">9:41</span>
                      <span aria-hidden="true" style={{ position: 'absolute', left: '50%', transform: 'translateX(-50%)', top: '8px', width: '94px', height: '24px', borderRadius: '9999px', background: '#000000' }} />
                      <span className="num text-[11px] font-semibold text-text-dim">5G</span>
                    </div>
                  )}

                  {/* Minimal top-right sound pill so the user can unmute voice if browser muted autoplay */}
                  <div className="relative z-10 px-5 pt-2 flex items-center justify-end">
                    <button
                      type="button"
                      data-testid="toggle-sound-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        setMuted((m) => !m);
                      }}
                      className="min-h-[40px] px-3 rounded-full bg-surface-2/80 border border-white/[0.12] text-xs font-semibold text-white inline-flex items-center gap-1.5"
                    >
                      {muted ? <VolumeX size={14} aria-hidden="true" /> : <Volume2 size={14} aria-hidden="true" />}
                      {muted ? t('Muted') : t('Sound on')}
                    </button>
                  </div>

                  <div className="flex-1" />

                  {/* ONLY the "Get Started" button appears once Fitty says the last word / video ends */}
                  <div className="relative z-10 px-6 pb-7 min-h-[76px] flex items-end justify-center">
                    {showGetStarted && (
                      <button
                        type="button"
                        data-testid="get-started-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleGetStarted();
                        }}
                        className="fitty-bubble-enter w-full min-h-[52px] rounded-full bg-accent text-bg font-bold text-sm px-6 inline-flex items-center justify-center"
                      >
                        {t('Get Started')}
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <>
                  {isDesktop && (
                    <div
                      style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 24px 6px', position: 'relative', flexShrink: 0 }}
                      className="bg-bg"
                    >
                      <span className="num text-[12px] font-bold text-white">9:41</span>
                      <span aria-hidden="true" style={{ position: 'absolute', left: '50%', transform: 'translateX(-50%)', top: '8px', width: '94px', height: '24px', borderRadius: '9999px', background: '#000000' }} />
                      <span className="num text-[11px] font-semibold text-text-dim">5G</span>
                    </div>
                  )}

                  {/* Interactive 3D Fitty Page (pops open after clicking Get Started!) */}
                  <main className="flex-1 flex flex-col items-center justify-between px-5 py-4 min-h-0">
                    <div className="w-full flex items-center justify-between border-b border-white/[0.08] pb-3 shrink-0">
                      <FittyCharge input={{ recoveryScore: CHARGE_SCORES[charge] }} />
                      <span className="num text-xs font-bold text-text-dim">
                        {t('{n} day streak', { n: streak })}
                      </span>
                    </div>

                    <div className="w-full flex flex-col items-center justify-center flex-1 min-h-0 gap-2 py-2">
                      <p
                        data-testid="fitty-speech-pill"
                        className="fitty-bubble-enter px-4 py-2 rounded-full bg-surface-2 border border-white/[0.10] text-sm font-semibold text-white text-center max-w-[290px] shrink-0"
                      >
                        {speech}
                      </p>

                      {stageMode === '3d' ? (
                        <div className="w-full flex-1 min-h-[260px] flex items-center justify-center">
                          <Suspense fallback={null}>
                            <Fitty3DStage
                              charge={charge}
                              move={move}
                              face={face}
                              theme={theme}
                              doubleTumble={doubleTumble}
                              shardBurst={shardBurst}
                              lookX={look.x}
                              lookY={look.y}
                              moveKey={moveKey}
                              onTap={handleTapFitty}
                              onError={() => setStageMode('puppet')}
                              className="w-full h-full"
                            />
                          </Suspense>
                        </div>
                      ) : (
                        <div
                          style={{ height: isDesktop ? '288px' : '45dvh', maxHeight: 330, aspectRatio: '420 / 460', overflow: 'visible' }}
                          className="flex items-center justify-center"
                        >
                          <FittyCharacter
                            charge={charge}
                            tier={tierForStreak(streak)}
                            move={move}
                            face={face}
                            theme={theme}
                            doubleTumble={doubleTumble}
                            shardBurst={shardBurst}
                            lookX={look.x}
                            lookY={look.y}
                            moveKey={moveKey}
                            interactive={true}
                            onTap={handleTapFitty}
                            className="w-full h-full"
                          />
                        </div>
                      )}
                    </div>

                    <div className="w-full flex items-center justify-between gap-2 pt-3 border-t border-white/[0.08] shrink-0">
                      <button
                        type="button"
                        data-testid="replay-intro-btn"
                        onClick={replayIntro}
                        className="flex-1 min-h-[48px] rounded-full bg-accent text-bg font-bold text-xs px-4 inline-flex items-center justify-center gap-1.5"
                      >
                        <Play size={14} aria-hidden="true" />
                        {t('Replay intro')}
                      </button>
                      <button
                        type="button"
                        onClick={handleTapFitty}
                        className="min-h-[48px] px-4 rounded-full bg-surface-2 border border-white/[0.10] text-xs font-semibold text-white"
                      >
                        {t('Tap Fitty')}
                      </button>
                    </div>
                  </main>
                </>
              )}

              {isDesktop && (
                <div style={{ display: 'flex', justifyContent: 'center', padding: '8px 0', flexShrink: 0, backgroundColor: inIntro ? '#04060A' : undefined }} className={inIntro ? '' : 'bg-bg'} aria-hidden="true">
                  <span style={{ width: '112px', height: '4px', borderRadius: '9999px', background: 'rgba(148,163,184,0.35)' }} />
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Outside-the-Phone Fitty Control Rail — pops ONLY after clicking Get Started! */}
        {!inIntro && (
          <aside
            data-testid="fitty-studio-controls"
            aria-label={t('Fitty studio controls')}
            style={{ width: isDesktop ? '320px' : '100%', flexShrink: 0, boxSizing: 'border-box' }}
            className="px-4 pb-8 sm:p-4 sm:rounded-xl sm:bg-surface sm:border sm:border-white/[0.08] space-y-4"
          >
            <div className="flex items-center justify-between border-b border-white/[0.08] pb-3">
              <div>
                <p className="text-sm font-bold text-white">{t('Fitty studio')}</p>
                <p className="text-xs text-text-dim">{t('Charge, moves & face reactions')}</p>
              </div>
              <button
                type="button"
                data-testid="toggle-theme-btn"
                onClick={() => setTheme((cur) => (cur === 'dark' ? 'light' : 'dark'))}
                aria-label={t('Toggle dark and light theme')}
                style={{ width: 48, height: 48, flexShrink: 0 }}
                className="rounded-xl bg-surface-2 border border-white/[0.08] flex items-center justify-center text-white"
              >
                {theme === 'dark' ? <Sun size={18} aria-hidden="true" /> : <Moon size={18} aria-hidden="true" />}
              </button>
            </div>

            <div className="space-y-2">
              <span className="text-xs font-semibold text-text-dim">{t('Charge level')}</span>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    { id: 'full', label: t('Fully charged') },
                    { id: 'good', label: t('Good charge') },
                    { id: 'low', label: t('Low battery') },
                    { id: 'exhausted', label: t('Recharge day') },
                  ] as const
                ).map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    data-testid={`charge-btn-${c.id}`}
                    onClick={() => selectCharge(c.id)}
                    className={`min-h-[48px] rounded-lg border text-xs font-semibold px-2 ${
                      charge === c.id ? 'bg-accent text-bg border-accent' : 'bg-surface-2 text-white border-white/[0.08]'
                    }`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2 border-t border-white/[0.08] pt-3">
              <span className="text-xs font-semibold text-text-dim">{t('Moves')}</span>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'fly-in', text: t('Fly in') },
                    { id: 'tumble', text: t('Tumble') },
                    { id: 'wave', text: t('Wave') },
                    { id: 'thumbs-up', text: t('Thumbs up') },
                    { id: 'victory', text: t('Victory') },
                    { id: 'jump', text: t('Jump') },
                    { id: 'hover', text: t('Hover') },
                    { id: 'idle', text: t('Idle') },
                    { id: 'fly-off', text: t('Fly off') },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    data-testid={`move-btn-${m.id}`}
                    onClick={() =>
                      triggerMove(m.id, {
                        double: m.id === 'tumble',
                        burst: m.id === 'victory' || m.id === 'thumbs-up',
                        line: m.id === 'victory' ? getGoalDoneLine() : undefined,
                      })
                    }
                    className="min-h-[48px] rounded-lg bg-surface-2 border border-white/[0.08] text-xs font-semibold text-white"
                  >
                    {m.text}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2 border-t border-white/[0.08] pt-3">
              <span className="text-xs font-semibold text-text-dim">{t('Face reactions')}</span>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    { id: 'happy', text: t('Happy') },
                    { id: 'excited', text: t('Excited') },
                    { id: 'tired', text: t('Tired') },
                    { id: 'sleepy', text: t('Sleepy') },
                    { id: 'wink', text: t('Wink') },
                    { id: 'surprised', text: t('Surprised') },
                    { id: 'proud', text: t('Proud') },
                    { id: 'worried-but-kind', text: t('Kind check-in') },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    data-testid={`face-btn-${f.id}`}
                    onClick={() => {
                      setFace(f.id);
                      if (f.id === 'worried-but-kind') setSpeech(getComebackLine());
                      else if (f.id === 'excited') setSpeech(getFirstLaunchLine());
                    }}
                    className={`min-h-[48px] rounded-lg border text-xs font-semibold ${
                      face === f.id ? 'bg-accent text-bg border-accent' : 'bg-surface-2 text-white border-white/[0.08]'
                    }`}
                  >
                    {f.text}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-4 gap-1.5 border-t border-white/[0.08] pt-3" data-testid="tier-picker">
              {[1, 7, 14, 30].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => { setStreak(d); selectCharge('full'); }}
                  aria-pressed={tierForStreak(streak) === tierForStreak(d)}
                  className={`min-h-[44px] rounded-lg border text-xs font-bold ${
                    tierForStreak(streak) === tierForStreak(d) ? 'bg-accent text-bg border-accent' : 'bg-surface-2 text-white border-white/[0.08]'
                  }`}
                >
                  {d}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-1.5 border-t border-white/[0.08] pt-3">
              <button
                type="button"
                onClick={() => {
                  setStreak(30);
                  triggerMove('thumbs-up', { burst: true, nextFace: 'proud', line: getStreakLine(30)! });
                }}
                className="min-h-[48px] rounded-lg bg-surface-2 border border-white/[0.08] text-xs font-semibold text-accent"
              >
                {t('Day 30 milestone')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setStreak(7);
                  selectCharge('full');
                  replayIntro();
                }}
                className="min-h-[48px] rounded-lg bg-surface-2 border border-white/[0.08] text-xs font-semibold text-text-dim inline-flex items-center justify-center gap-1"
              >
                <RotateCcw size={13} aria-hidden="true" />
                {t('Reset')}
              </button>
            </div>
          </aside>
        )}
      </div>
    </FittyErrorBoundary>
  );
};
