import React, { useEffect, useState } from 'react';
import { Moon, RotateCcw, Sun } from 'lucide-react';
import { t } from '../i18n/i18n';
import {
  applyStreakSaver,
  type CharacterInput,
  type CharacterTheme,
  type CompanionMode,
  type FlowStateId,
} from './characterEngine';
import { CharacterScreen } from './CharacterScreen';

const INITIAL_STATE: CharacterInput = {
  streakDays: 5,
  previousStreakDays: 5,
  workoutsToday: 0,
  workoutMinutes: 0,
  mealsLogged: 1,
  steps: 4200,
  waterMl: 1200,
  recoveryLogged: false,
  weeklyWorkoutsDone: 2,
  weeklyWorkoutsGoal: 3,
  streakSaversRemaining: 2,
  streakSavedToday: false,
  isRestDay: false,
  daysSinceWorkout: 0,
  hour: 13,
  forceFlowState: null,
  forceMode: null,
};

/**
 * Full 9:16 realistic Phone Frame preview for building & verifying the FitFlow
 * Character standalone (without mounting the rest of FitFlow).
 *
 * On desktop viewports the realistic 9:16 smartphone frame sits full-height with
 * simulator controls cleanly outside the bezel. On small phone viewports
 * (<= 440px, e.g. 360x800), the 9:16 character screen renders edge-to-edge with
 * zero horizontal overflow.
 */
export const PhoneFramePreview: React.FC = () => {
  const [theme, setTheme] = useState<CharacterTheme>(() => {
    if (typeof window !== 'undefined') {
      const q = new URLSearchParams(window.location.search).get('theme');
      if (q === 'light' || q === 'dark') return q;
    }
    return 'dark';
  });
  const [state, setState] = useState<CharacterInput>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const days = Number(params.get('days'));
      const mode = params.get('mode') as CompanionMode | null;
      const flow = params.get('flow') as FlowStateId | null;
      return {
        ...INITIAL_STATE,
        ...(Number.isFinite(days) && params.has('days') ? { streakDays: days, previousStreakDays: Math.max(days, 5) } : {}),
        ...(mode ? { forceMode: mode, isRestDay: mode === 'rest-recharge' } : {}),
        ...(flow ? { forceFlowState: flow } : {}),
      };
    }
    return INITIAL_STATE;
  });
  const [loading, setLoading] = useState(() =>
    typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('loading') === '1',
  );
  const [empty, setEmpty] = useState(() =>
    typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('empty') === '1',
  );
  const [forceError, setForceError] = useState(() =>
    typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('imgError') === '1',
  );

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  const actions = {
    onLogWorkout: (minutes = 30) => {
      setEmpty(false);
      setState((prev) => ({
        ...prev,
        streakDays: Math.max(1, prev.streakDays || 0),
        workoutsToday: (prev.workoutsToday || 0) + 1,
        workoutMinutes: (prev.workoutMinutes || 0) + minutes,
        weeklyWorkoutsDone: Math.min(prev.weeklyWorkoutsGoal || 3, (prev.weeklyWorkoutsDone || 0) + 1),
        daysSinceWorkout: 0,
        isRestDay: false,
        forceFlowState: null,
        forceMode: null,
      }));
    },
    onLogMeal: () => {
      setEmpty(false);
      setState((prev) => ({
        ...prev,
        mealsLogged: (prev.mealsLogged || 0) + 1,
        forceFlowState: null,
      }));
    },
    onAddSteps: () => {
      setEmpty(false);
      setState((prev) => ({
        ...prev,
        steps: Math.min(15000, (prev.steps || 0) + 5000),
        forceFlowState: null,
      }));
    },
    onAddWater: () => {
      setEmpty(false);
      setState((prev) => ({
        ...prev,
        waterMl: Math.min(4000, (prev.waterMl || 0) + 1500),
        forceFlowState: null,
      }));
    },
    onLogRecovery: () => {
      setEmpty(false);
      setState((prev) => ({
        ...prev,
        recoveryLogged: true,
        sleepHours: 8,
        forceFlowState: null,
      }));
    },
    onUseStreakSaver: () => {
      setState((prev) => {
        const res = applyStreakSaver(
          prev.streakDays || 0,
          prev.previousStreakDays || 7,
          prev.streakSaversRemaining ?? 0,
        );
        if (!res.ok) return prev;
        return {
          ...prev,
          streakDays: res.nextStreak,
          streakSaversRemaining: res.nextSavers,
          streakSavedToday: true,
          daysSinceWorkout: 0,
          forceFlowState: null,
          forceMode: null,
        };
      });
    },
    onShiftWeekPlan: () => {
      setState((prev) => ({
        ...prev,
        isRestDay: true,
        streakSavedToday: true,
        daysSinceWorkout: 0,
        forceFlowState: 'standby',
        forceMode: 'rest-recharge',
      }));
    },
    onResetDay: () => {
      setEmpty(false);
      setLoading(false);
      setForceError(false);
      setState((prev) => ({
        ...INITIAL_STATE,
        streakDays: prev.streakDays,
        previousStreakDays: prev.previousStreakDays,
        workoutsToday: 0,
        workoutMinutes: 0,
        mealsLogged: 0,
        steps: 0,
        waterMl: 0,
        recoveryLogged: false,
        forceFlowState: null,
        forceMode: null,
      }));
    },
  };

  const setStreakPreset = (days: number) => {
    setEmpty(false);
    setLoading(false);
    setState((prev) => ({
      ...prev,
      streakDays: days,
      previousStreakDays: Math.max(days, prev.previousStreakDays || 0),
      daysSinceWorkout: 0,
      forceFlowState: null,
      forceMode: null,
    }));
  };

  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 640 : true,
  );

  useEffect(() => {
    const onResize = () => setIsDesktop(window.innerWidth >= 640);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  return (
    <div
      data-testid="phone-preview-shell"
      style={{
        display: 'flex',
        flexDirection: isDesktop ? 'row' : 'column',
        alignItems: isDesktop ? 'center' : 'stretch',
        justifyContent: 'center',
        gap: isDesktop ? '28px' : '16px',
        padding: isDesktop ? '24px' : '0',
        minHeight: '100dvh',
        width: '100%',
        boxSizing: 'border-box',
      }}
      className="bg-bg text-text overflow-x-hidden"
    >
      {/* Realistic 9:16 Full Phone Frame */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          flexShrink: 0,
          width: isDesktop ? 'auto' : '100%',
        }}
      >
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
              : {
                  width: '100%',
                  position: 'relative',
                }
          }
        >
          {/* Side hardware buttons on desktop frame */}
          {isDesktop && (
            <>
              <span
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  left: '-4px',
                  top: '126px',
                  width: '3px',
                  height: '56px',
                  borderRadius: '3px 0 0 3px',
                  background: 'rgba(255,255,255,0.22)',
                }}
              />
              <span
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  right: '-4px',
                  top: '164px',
                  width: '3px',
                  height: '86px',
                  borderRadius: '0 3px 3px 0',
                  background: 'rgba(255,255,255,0.22)',
                }}
              />
            </>
          )}

          {/* Exact 9:16 inner smartphone display (360 x 640 on desktop) */}
          <div
            data-testid="phone-screen-9x16"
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
                    transform: 'translateZ(0)',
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
          >
            {/* Status bar + Dynamic Island (desktop phone frame) */}
            {isDesktop && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '12px 24px 6px',
                  position: 'relative',
                  flexShrink: 0,
                }}
                className="bg-bg"
              >
                <span className="num text-[12px] font-bold text-white">9:41</span>
                <span
                  aria-hidden="true"
                  style={{
                    position: 'absolute',
                    left: '50%',
                    transform: 'translateX(-50%)',
                    top: '8px',
                    width: '94px',
                    height: '24px',
                    borderRadius: '9999px',
                    background: '#000000',
                  }}
                />
                <span className="num text-[11px] font-semibold text-text-dim">5G</span>
              </div>
            )}

            {/* Pure blank-screen FitFlow Character & Score viewport */}
            <main className="flex-1 overflow-y-auto no-scrollbar">
              <CharacterScreen
                input={state}
                theme={theme}
                loading={loading}
                empty={empty}
                forceImageError={forceError}
                actions={actions}
              />
            </main>

            {/* Home indicator bar (desktop phone frame) */}
            {isDesktop && (
              <div
                style={{ display: 'flex', justifyContent: 'center', padding: '8px 0', flexShrink: 0 }}
                className="bg-bg"
                aria-hidden="true"
              >
                <span
                  style={{
                    width: '112px',
                    height: '4px',
                    borderRadius: '9999px',
                    background: 'rgba(148,163,184,0.35)',
                  }}
                />
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Outside-the-Phone Simulator Rail (keeps the 9:16 phone display pure) */}
      <aside
        data-testid="preview-controls"
        aria-label={t('Character preview controls')}
        style={{
          width: isDesktop ? '300px' : '100%',
          flexShrink: 0,
          boxSizing: 'border-box',
        }}
        className="px-4 pb-8 sm:p-4 sm:rounded-xl sm:bg-surface sm:border sm:border-white/[0.08] space-y-4"
      >
        <div className="flex items-center justify-between border-b border-white/[0.08] pb-3">
          <div>
            <p className="text-sm font-bold text-white">{t('Character studio')}</p>
            <p className="text-xs text-text-dim">{t('9:16 standalone phone preview')}</p>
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

        {/* Streak Evolution Days */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-text-dim">{t('Streak evolution')}</span>
            <span className="num text-xs font-bold text-accent">
              {t('Day {n}', { n: state.streakDays || 0 })}
            </span>
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {[
              { days: 3, code: '1–6' },
              { days: 7, code: '7+' },
              { days: 14, code: '14+' },
              { days: 30, code: '30+' },
            ].map((p) => (
              <button
                key={p.days}
                type="button"
                data-testid={`preset-day-${p.days}`}
                onClick={() => setStreakPreset(p.days)}
                className="min-h-[48px] rounded-lg bg-surface-2 border border-white/[0.08] text-xs font-bold num text-white active:border-accent"
              >
                {p.code}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => setStreakPreset((state.streakDays || 0) + 1)}
              className="min-h-[48px] rounded-lg bg-surface-2 border border-white/[0.08] text-xs font-semibold text-white"
            >
              {t('+1 Streak day')}
            </button>
            <button
              type="button"
              data-testid="simulate-missed-btn"
              onClick={() => {
                setEmpty(false);
                setLoading(false);
                setState((prev) => ({
                  ...prev,
                  previousStreakDays: Math.max(prev.streakDays || 0, prev.previousStreakDays || 7),
                  streakDays: 0,
                  workoutsToday: 0,
                  workoutMinutes: 0,
                  mealsLogged: 0,
                  steps: 0,
                  waterMl: 0,
                  recoveryLogged: false,
                  streakSavedToday: false,
                  daysSinceWorkout: 3,
                  forceFlowState: null,
                  forceMode: null,
                }));
              }}
              className="min-h-[48px] rounded-lg bg-surface-2 border border-white/[0.08] text-xs font-semibold text-accent-2"
            >
              {t('Miss 2 days')}
            </button>
          </div>
        </div>

        {/* Flow States & Companion Modes */}
        <div className="space-y-2 border-t border-white/[0.08] pt-3">
          <span className="text-xs font-semibold text-text-dim">{t('Flow states')}</span>
          <div className="grid grid-cols-2 gap-1.5">
            {(
              [
                { id: 'full', text: t('Full Flow') },
                { id: 'standby', text: t('Standby') },
                { id: 'low', text: t('Low Flow') },
                { id: 'broken', text: t('Broken Flow') },
              ] as const
            ).map((s) => (
              <button
                key={s.id}
                type="button"
                data-testid={`preset-flow-${s.id}`}
                onClick={() => {
                  setEmpty(false);
                  setLoading(false);
                  setState((prev) => ({
                    ...prev,
                    forceFlowState: s.id,
                    forceMode: s.id === 'broken' ? 'easy-reentry' : 'active',
                    workoutsToday: s.id === 'full' ? 1 : 0,
                    workoutMinutes: s.id === 'full' ? 35 : 0,
                    mealsLogged: s.id === 'full' ? 2 : s.id === 'standby' ? 1 : 0,
                    steps: s.id === 'full' ? 10000 : s.id === 'standby' ? 4000 : 0,
                    waterMl: s.id === 'full' ? 3000 : 0,
                    recoveryLogged: s.id === 'full',
                  }));
                }}
                className="min-h-[48px] rounded-lg bg-surface-2 border border-white/[0.08] text-xs font-semibold text-white"
              >
                {s.text}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              data-testid="preset-rest-day"
              onClick={() => {
                setEmpty(false);
                setLoading(false);
                setState((prev) => ({
                  ...prev,
                  streakDays: Math.max(prev.streakDays || 5, 5),
                  isRestDay: true,
                  streakSavedToday: true,
                  forceFlowState: 'standby',
                  forceMode: 'rest-recharge',
                }));
              }}
              className="min-h-[48px] rounded-lg bg-surface-2 border border-white/[0.08] text-xs font-semibold text-accent"
            >
              {t('Rest day mode')}
            </button>
            <button
              type="button"
              data-testid="preset-reentry"
              onClick={() => {
                setEmpty(false);
                setLoading(false);
                setState((prev) => ({
                  ...prev,
                  previousStreakDays: Math.max(prev.streakDays || 0, 9),
                  streakDays: 0,
                  daysSinceWorkout: 3,
                  streakSavedToday: false,
                  forceFlowState: 'broken',
                  forceMode: 'easy-reentry',
                }));
              }}
              className="min-h-[48px] rounded-lg bg-surface-2 border border-white/[0.08] text-xs font-semibold text-white"
            >
              {t('Re-entry mode')}
            </button>
          </div>
        </div>

        {/* Edge-case Verification States */}
        <div className="space-y-2 border-t border-white/[0.08] pt-3">
          <span className="text-xs font-semibold text-text-dim">{t('Edge states')}</span>
          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={() => { setLoading((v) => !v); setEmpty(false); }}
              className={`min-h-[48px] rounded-lg border text-xs font-semibold ${
                loading ? 'bg-accent text-bg border-accent' : 'bg-surface-2 text-white border-white/[0.08]'
              }`}
            >
              {t('Loading')}
            </button>
            <button
              type="button"
              onClick={() => { setEmpty((v) => !v); setLoading(false); }}
              className={`min-h-[48px] rounded-lg border text-xs font-semibold ${
                empty ? 'bg-accent text-bg border-accent' : 'bg-surface-2 text-white border-white/[0.08]'
              }`}
            >
              {t('Empty')}
            </button>
            <button
              type="button"
              onClick={() => setForceError((v) => !v)}
              className={`min-h-[48px] rounded-lg border text-xs font-semibold ${
                forceError ? 'bg-accent text-bg border-accent' : 'bg-surface-2 text-white border-white/[0.08]'
              }`}
            >
              {t('Fallback')}
            </button>
          </div>
          <button
            type="button"
            onClick={() => {
              setLoading(false);
              setEmpty(false);
              setForceError(false);
              setState(INITIAL_STATE);
            }}
            className="w-full min-h-[48px] rounded-lg bg-surface-2 border border-white/[0.08] text-xs font-semibold text-text-dim inline-flex items-center justify-center gap-1.5"
          >
            <RotateCcw size={13} aria-hidden="true" />
            {t('Reset simulator')}
          </button>
        </div>
      </aside>
    </div>
  );
};
