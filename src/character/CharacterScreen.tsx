import React, { useEffect, useState } from 'react';
import {
  ChevronRight,
  Droplets,
  Dumbbell,
  Footprints,
  HeartPulse,
  RotateCcw,
  Snowflake,
  Utensils,
  X,
} from 'lucide-react';
import { t } from '../i18n/i18n';
import { useBackHandler } from '../lib/backButton';
import {
  STREAK_TIERS,
  buildCharacterSnapshot,
  buildWeekStreakStrip,
  getTapReaction,
  tierDisplayName,
  type CharacterInput,
  type CharacterTheme,
  type StreakTierId,
} from './characterEngine';
import {
  CharacterErrorBoundary,
  CharacterPortrait,
  EnergyOrbMark,
  StreakFlameCrest,
} from './CharacterSprite';

export interface CharacterScreenActions {
  onLogWorkout: (minutes?: number) => void;
  onLogMeal: () => void;
  onAddSteps: () => void;
  onAddWater: () => void;
  onLogRecovery: () => void;
  onUseStreakSaver: () => void;
  onShiftWeekPlan: () => void;
  onResetDay: () => void;
}

export interface CharacterScreenProps {
  input: CharacterInput;
  theme: CharacterTheme;
  loading?: boolean;
  empty?: boolean;
  forceImageError?: boolean;
  actions: CharacterScreenActions;
}

const MiniShieldGlyph: React.FC<{ safe: boolean }> = ({ safe }) => (
  <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true" className="shrink-0">
    <path
      d="M8 1.5 L13.5 3.8 V8.2 C13.5 11.4 11.1 13.8 8 14.8 C4.9 13.8 2.5 11.4 2.5 8.2 V3.8 L8 1.5 Z"
      stroke="currentColor"
      strokeWidth="1.6"
      fill={safe ? 'currentColor' : 'none'}
      fillOpacity={safe ? 0.18 : 0}
    />
    {safe && (
      <path d="M5.5 8.1 L7.2 9.8 L10.7 6.3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    )}
  </svg>
);

const CharacterScreenInner: React.FC<CharacterScreenProps> = ({
  input,
  theme,
  loading = false,
  empty = false,
  forceImageError = false,
  actions,
}) => {
  const [evolutionOpen, setEvolutionOpen] = useState(false);
  const [inspectTier, setInspectTier] = useState<StreakTierId | null>(null);
  const [tapCount, setTapCount] = useState(0);
  const [customSpeech, setCustomSpeech] = useState<string | null>(null);
  const [energyGain, setEnergyGain] = useState<{ id: number; amount: number } | null>(null);

  useBackHandler(evolutionOpen, () => {
    setEvolutionOpen(false);
    return true;
  });

  const snapshot = buildCharacterSnapshot({ ...input, theme });
  const { tierProgress, energy, visual } = snapshot;
  const weekSlots = buildWeekStreakStrip(snapshot.streakDays, Boolean(input.streakSavedToday));

  // Clear custom tap speech whenever the character's underlying state or mode changes
  useEffect(() => {
    setCustomSpeech(null);
  }, [snapshot.flowState, snapshot.mode, snapshot.streakDays]);

  useEffect(() => {
    if (!energyGain) return;
    const id = setTimeout(() => setEnergyGain(null), 1000);
    return () => clearTimeout(id);
  }, [energyGain]);

  const triggerBounce = (speechOverride?: string, gainedEnergy?: number) => {
    setTapCount((n) => n + 1);
    if (speechOverride) setCustomSpeech(speechOverride);
    if (gainedEnergy && gainedEnergy > 0) {
      setEnergyGain({ id: Date.now() + Math.random(), amount: gainedEnergy });
    }
  };

  const handleCharacterTap = () => {
    const nextTap = tapCount + 1;
    setTapCount(nextTap);
    setCustomSpeech(getTapReaction(snapshot.flowState, tierProgress.tier.id, nextTap));
  };

  if (loading) {
    return (
      <div
        data-testid="character-loading-state"
        className="min-h-full bg-bg text-text px-4 py-5 flex flex-col gap-4"
        aria-busy="true"
        aria-label={t('Loading FitFlow companion')}
      >
        <div className="h-10 rounded-lg bg-surface-2 shimmer" />
        <div className="h-16 rounded-xl bg-surface-2 shimmer" />
        <div className="h-56 rounded-xl bg-surface-2 shimmer" />
        <div className="h-10 rounded-xl bg-surface-2 shimmer" />
        <div className="h-12 rounded-full bg-surface-2 shimmer" />
      </div>
    );
  }

  if (empty) {
    return (
      <div
        data-testid="character-empty-state"
        className="min-h-full bg-bg text-text px-4 py-6 flex flex-col justify-between gap-5"
      >
        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-text-dim">{t('FitFlow Companion')}</p>
          <h1 className="font-display text-2xl font-bold text-white leading-tight">
            {t('Meet your Flow armor')}
          </h1>
          <p className="text-xs text-text-dim leading-relaxed">
            {t('Complete your first workout to ignite Day 1 and start filling your Energy orb.')}
          </p>
        </div>

        <CharacterPortrait
          src={theme === 'light' ? '/character/hero-light.webp' : '/character/state-standby.webp'}
          tierId="spark"
          flowState="standby"
          theme={theme}
          dimmed={false}
          elevated={false}
          usesTransparentHero={theme === 'light'}
          borderless={true}
          forceError={forceImageError}
          alt={t('FitFlow companion starter armor')}
          className="w-full h-56"
        />

        <div className="space-y-3">
          <div className="flex items-center justify-between py-2.5 border-y border-white/[0.08]">
            <div className="flex items-center gap-2">
              <EnergyOrbMark
                src={visual.orbAsset}
                score={0}
                theme={theme}
                size={28}
                forceError={forceImageError}
                alt={t('Energy orb')}
              />
              <span className="text-xs font-semibold text-white">{t('Daily Energy')}</span>
            </div>
            <span className="num text-sm font-bold text-text-dim">0 / 100</span>
          </div>
          <button
            type="button"
            onClick={() => actions.onLogWorkout(15)}
            className="w-full min-h-[48px] rounded-full bg-accent text-bg font-bold text-sm px-5 transition-transform active:scale-[0.98]"
          >
            {t('Start Day 1 workout')}
          </button>
        </div>
      </div>
    );
  }

  const activeTier = inspectTier
    ? STREAK_TIERS.find((x) => x.id === inspectTier) ?? tierProgress.tier
    : tierProgress.tier;

  const speechText = customSpeech ?? snapshot.speech;

  return (
    <div
      data-testid="character-screen"
      className="min-h-full bg-bg text-text px-4 pt-2 pb-6 flex flex-col gap-3 relative"
    >
      {/* Duolingo-style Top HUD Bar: Evolving Fire Streak | Green Energy Orb | Streak Saver */}
      <header
        data-testid="duolingo-top-bar"
        className="flex items-center justify-between gap-2 pb-2 border-b border-white/[0.08]"
      >
        <button
          type="button"
          data-testid="open-evolution-btn"
          onClick={() => {
            setInspectTier(null);
            setEvolutionOpen(true);
          }}
          className="inline-flex items-center gap-1.5 min-h-[48px] pr-1 active:opacity-80"
          aria-label={t('Open streak evolution')}
        >
          <StreakFlameCrest
            src={visual.flameAsset}
            tierId={tierProgress.tier.id}
            theme={theme}
            size={30}
            alive={snapshot.streakDays > 0 && snapshot.flowState !== 'broken'}
            forceError={forceImageError}
            alt={t('Streak flame crest')}
          />
          <div className="text-left leading-none">
            <span className="num font-display text-base font-bold text-white block">
              {snapshot.streakDays}
            </span>
            <span
              className="text-[10px] font-bold block mt-0.5"
              style={{ color: tierProgress.tier.accentVar }}
            >
              {tierProgress.tierName}
            </span>
          </div>
        </button>

        {/* Energy Orb Score pill with floating +N gain animation */}
        <div
          data-testid="energy-score-strip"
          className="relative inline-flex items-center gap-1.5 min-h-[48px] px-2"
        >
          <EnergyOrbMark
            src={visual.orbAsset}
            score={energy.score}
            theme={theme}
            size={30}
            forceError={forceImageError}
            alt={t('Energy orb')}
          />
          <div className="text-left leading-none">
            <span
              className="num font-display text-base font-bold text-white block"
              data-testid="energy-score-value"
            >
              {energy.score}
            </span>
            <span className="text-[10px] font-semibold text-text-dim block mt-0.5">
              {t('Energy')}
            </span>
          </div>
          {energyGain && (
            <span
              key={energyGain.id}
              data-testid="energy-gain-pop"
              className="ff-energy-pop num absolute -top-1 right-0 text-xs font-extrabold text-accent pointer-events-none"
            >
              +{energyGain.amount}
            </span>
          )}
        </div>

        {/* Streak Safe / Saver status pill */}
        <button
          type="button"
          data-testid="streak-safe-badge"
          onClick={() => setEvolutionOpen(true)}
          className={`shrink-0 inline-flex items-center gap-1 px-2.5 min-h-[36px] rounded-full text-[11px] font-bold border ${
            snapshot.streakSafe
              ? 'text-accent bg-accent/10 border-accent/30'
              : 'text-accent-2 bg-accent-2/10 border-accent-2/30'
          }`}
        >
          <MiniShieldGlyph safe={snapshot.streakSafe} />
          <span>{snapshot.streakSafe ? t('Streak safe') : t('At risk')}</span>
        </button>
      </header>

      {/* Duolingo-style Speech Bubble pointing directly down at the living character */}
      <div
        data-testid="companion-speech"
        className="ff-speech-bubble rounded-xl bg-surface-2 border border-white/[0.10] px-3.5 py-2.5 text-center"
      >
        <p className="text-xs font-semibold text-white leading-relaxed">{speechText}</p>
      </div>

      {/* Living, Tappable, Borderless Center-Stage FitFlow Character */}
      <div className="flex flex-col items-center gap-1.5">
        <CharacterPortrait
          src={visual.asset}
          tierId={tierProgress.tier.id}
          flowState={snapshot.flowState}
          theme={theme}
          dimmed={visual.dimmed}
          elevated={visual.elevated}
          usesTransparentHero={visual.usesTransparentHero}
          borderless={true}
          bounceKey={tapCount}
          onTap={handleCharacterTap}
          forceError={forceImageError}
          alt={t('FitFlow armored character in {state} state', { state: snapshot.flowStateName })}
          className="w-full h-56"
        />

        {/* Compact Status & Tier Pill right beneath the character's feet */}
        <div className="flex items-center justify-center gap-2">
          <span
            data-testid="flow-state-pill"
            className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
              snapshot.flowState === 'full'
                ? 'text-accent bg-accent/12 border-accent/35'
                : snapshot.flowState === 'broken'
                  ? 'text-accent-2 bg-accent-2/12 border-accent-2/35'
                  : 'text-text-dim bg-surface-2 border-white/[0.08]'
            }`}
          >
            {snapshot.flowStateName}
          </span>
          <span className="num text-[11px] font-semibold text-text-dim">
            {t('Day {range}', { range: tierProgress.tier.dayRangeCode })} · {t('Tap to interact')}
          </span>
        </div>
      </div>

      {/* 7-Day Duolingo-Style Streak Cycle Strip + Daily Energy Meter */}
      <div className="space-y-2.5 py-2.5 border-y border-white/[0.08]">
        <div className="flex items-center justify-between gap-1" data-testid="week-streak-strip">
          {weekSlots.map((slot) => (
            <div key={slot.index} className="flex-1 flex flex-col items-center gap-1">
              <span
                className={`w-7 h-7 rounded-full flex items-center justify-center text-[11px] font-bold num border transition-colors ${
                  slot.status === 'done'
                    ? 'bg-accent text-bg border-accent'
                    : slot.status === 'saved'
                      ? 'bg-accent-3/20 text-accent-3 border-accent-3/50'
                      : slot.status === 'today'
                        ? 'bg-surface-2 text-white border-accent/60'
                        : 'bg-surface-2 text-text-dim border-white/[0.08]'
                }`}
              >
                {slot.status === 'saved' ? <Snowflake size={12} aria-hidden="true" /> : slot.shortCode}
              </span>
            </div>
          ))}
        </div>

        {/* Daily Energy Bar */}
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-semibold text-text-dim">{t('Daily Energy')}</span>
            <span className="num font-bold text-white">{energy.score}/100</span>
          </div>
          <div
            className="h-2 w-full rounded-full bg-white/[0.08] overflow-hidden"
            role="progressbar"
            aria-valuenow={energy.score}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={t('Daily energy score')}
          >
            <div
              className="h-full rounded-full bg-accent transition-all duration-300 ease-out"
              style={{ width: `${energy.score}%` }}
            />
          </div>
        </div>
      </div>

      {/* Mode-Specific Primary Action & Controls */}
      {snapshot.mode === 'rest-recharge' ? (
        <div className="space-y-2.5" data-testid="mode-rest-recharge">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-text-dim">{t('Weekly flow')}</span>
            <span className="num font-bold text-white">
              {snapshot.weeklyDone}/{snapshot.weeklyGoal}
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              actions.onLogRecovery();
              triggerBounce(t('Recovery logged! Armor recharged +10 Energy.'), 10);
            }}
            className="w-full min-h-[48px] rounded-full bg-accent text-bg font-bold text-sm px-4 transition-transform active:scale-[0.98]"
          >
            {t('Log recovery (+10 energy)')}
          </button>
          <button
            type="button"
            onClick={() => setEvolutionOpen(true)}
            className="w-full min-h-[48px] flex items-center justify-between py-2 border-y border-white/[0.08] text-left"
          >
            <span className="text-xs font-semibold text-white">
              {tierProgress.nextTierName
                ? t('{n} days to {tier} armor', { n: tierProgress.daysToNext, tier: tierProgress.nextTierName })
                : t('Apex armor unlocked')}
            </span>
            <ChevronRight size={16} className="text-text-dim shrink-0" aria-hidden="true" />
          </button>
        </div>
      ) : snapshot.mode === 'easy-reentry' ? (
        <div
          data-testid="mode-easy-reentry"
          className="rounded-xl bg-surface-2 border border-white/[0.08] p-3.5 space-y-2.5"
        >
          <div className="space-y-0.5">
            <h2 className="font-display text-base font-bold text-white">
              {t('Busy couple of days? No stress.')}
            </h2>
            <p className="text-xs text-text-dim">
              {t('Pick a quick option below to restore your Flow.')}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              actions.onLogWorkout(15);
              triggerBounce(t('Express workout logged — Flow restored'), 40);
            }}
            className="w-full min-h-[48px] rounded-full bg-accent text-bg font-bold text-xs px-4 transition-transform active:scale-[0.98]"
          >
            {t('15-min express workout')}
          </button>
          <button
            type="button"
            onClick={() => {
              actions.onShiftWeekPlan();
              triggerBounce(t('Week plan shifted smoothly'));
            }}
            className="w-full min-h-[48px] rounded-full border border-accent/40 text-white font-semibold text-xs px-4 transition-colors active:bg-white/[0.05]"
          >
            {t('Shift week plan')}
          </button>
          {snapshot.canUseStreakSaver && (
            <button
              type="button"
              data-testid="use-streak-saver-btn"
              onClick={() => {
                actions.onUseStreakSaver();
                triggerBounce(t('Streak saved — armor color preserved'));
              }}
              className="w-full min-h-[48px] rounded-full border border-white/[0.12] text-accent-3 font-semibold text-xs px-4 inline-flex items-center justify-center gap-1.5"
            >
              <Snowflake size={14} aria-hidden="true" />
              {t('Use streak saver ({n} left)', { n: snapshot.streakSaversRemaining })}
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-1" data-testid="mode-active">
          <div className="flex items-center justify-between pt-0.5 pb-1">
            <h2 className="text-xs font-semibold text-text-dim">{t('Charge today’s energy')}</h2>
            <button
              type="button"
              onClick={() => {
                actions.onResetDay();
                setCustomSpeech(null);
              }}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-text-dim min-h-[32px] px-1"
            >
              <RotateCcw size={12} aria-hidden="true" />
              {t('Reset')}
            </button>
          </div>

          <div className="border-y border-white/[0.08] divide-y divide-white/[0.08]">
            {energy.items.map((item) => {
              const Icon =
                item.id === 'workout'
                  ? Dumbbell
                  : item.id === 'nutrition'
                    ? Utensils
                    : item.id === 'steps'
                      ? Footprints
                      : item.id === 'hydration'
                        ? Droplets
                        : HeartPulse;
              const onTap =
                item.id === 'workout'
                  ? () => {
                      actions.onLogWorkout(30);
                      triggerBounce(t('Workout charged (+50 energy)'), 50);
                    }
                  : item.id === 'nutrition'
                    ? () => {
                        actions.onLogMeal();
                        triggerBounce(t('Meal logged (+10 energy)'), 10);
                      }
                    : item.id === 'steps'
                      ? () => {
                          actions.onAddSteps();
                          triggerBounce(t('Steps added (+10 energy)'), 10);
                        }
                      : item.id === 'hydration'
                        ? () => {
                            actions.onAddWater();
                            triggerBounce(t('Water logged (+5 energy)'), 5);
                          }
                        : () => {
                            actions.onLogRecovery();
                            triggerBounce(t('Recovery logged (+10 energy)'), 10);
                          };

              return (
                <button
                  key={item.id}
                  type="button"
                  data-testid={`energy-action-${item.id}`}
                  onClick={onTap}
                  className="w-full min-h-[48px] py-2 flex items-center gap-3 text-left active:bg-white/[0.03] transition-colors"
                >
                  <Icon
                    size={16}
                    className={item.done ? 'text-accent shrink-0' : 'text-text-dim shrink-0'}
                    aria-hidden="true"
                  />
                  <span className="flex-1 text-xs font-semibold text-white">{item.name}</span>
                  <span className={`num text-xs font-bold ${item.done ? 'text-accent' : 'text-text-dim'}`}>
                    +{item.earned}/{item.max}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Streak Evolution & Saver Sheet (scoped inside the phone viewport, registered with useBackHandler) */}
      {evolutionOpen && (
        <div
          data-testid="evolution-sheet"
          role="dialog"
          aria-modal="true"
          aria-label={t('Streak evolution')}
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-3"
        >
          <div className="w-full max-w-sm rounded-xl bg-surface border border-white/[0.10] p-4 space-y-4 max-h-[88dvh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-display text-base font-bold text-white">{t('Armor & streak evolution')}</h2>
                <p className="text-xs text-text-dim">
                  {t('Every 7+ days evolves your armor color and fire streak.')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEvolutionOpen(false)}
                aria-label={t('Close evolution sheet')}
                className="w-10 h-10 min-h-[48px] min-w-[48px] flex items-center justify-center rounded-full text-text-dim active:bg-white/[0.06]"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            <div className="flex items-center gap-3 pb-3 border-b border-white/[0.08]">
              <CharacterPortrait
                src={activeTier.armorAsset}
                tierId={activeTier.id}
                flowState="full"
                theme={theme}
                dimmed={false}
                elevated={true}
                forceError={forceImageError}
                alt={t('{tier} armor tier', { tier: tierDisplayName(activeTier.id) })}
                className="w-24 h-36 shrink-0"
              />
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex items-center gap-2">
                  <StreakFlameCrest
                    src={activeTier.flameAsset}
                    tierId={activeTier.id}
                    theme={theme}
                    size={32}
                    alive={true}
                    forceError={forceImageError}
                    alt={t('Tier flame')}
                  />
                  <div>
                    <p className="text-sm font-bold text-white">{tierDisplayName(activeTier.id)}</p>
                    <p className="num text-xs text-text-dim">
                      {t('Day {range}', { range: activeTier.dayRangeCode })}
                    </p>
                  </div>
                </div>
                <p className="text-xs text-text-dim leading-relaxed">
                  {snapshot.streakDays >= activeTier.minDays
                    ? t('Unlocked on your current run.')
                    : t('{n} more days to evolve into this armor.', {
                        n: Math.max(1, activeTier.minDays - snapshot.streakDays),
                      })}
                </p>
              </div>
            </div>

            <div className="divide-y divide-white/[0.08] border-b border-white/[0.08]">
              {STREAK_TIERS.map((tier) => {
                const unlocked = snapshot.streakDays >= tier.minDays;
                const selected = activeTier.id === tier.id;
                return (
                  <button
                    key={tier.id}
                    type="button"
                    onClick={() => setInspectTier(tier.id)}
                    className={`w-full min-h-[48px] py-2 flex items-center gap-3 text-left ${
                      selected ? 'opacity-100' : 'opacity-75'
                    }`}
                  >
                    <StreakFlameCrest
                      src={tier.flameAsset}
                      tierId={tier.id}
                      theme={theme}
                      size={28}
                      forceError={forceImageError}
                      alt={tierDisplayName(tier.id)}
                    />
                    <span className="flex-1 text-xs font-semibold text-white">
                      {tierDisplayName(tier.id)}
                    </span>
                    <span className="num text-xs text-text-dim">{tier.dayRangeCode}</span>
                    <span
                      className={`text-[11px] font-bold ${unlocked ? 'text-accent' : 'text-text-dim'}`}
                    >
                      {unlocked ? t('Active') : t('Locked')}
                    </span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => {
                actions.onUseStreakSaver();
                triggerBounce(t('Streak saver active'));
                setEvolutionOpen(false);
              }}
              disabled={snapshot.streakSaversRemaining <= 0}
              className="w-full min-h-[48px] rounded-full bg-surface-2 border border-white/[0.12] text-xs font-semibold text-white inline-flex items-center justify-center gap-2 disabled:opacity-45"
            >
              <Snowflake size={14} className="text-accent-3" aria-hidden="true" />
              {t('Streak saver ({n} left)', { n: snapshot.streakSaversRemaining })}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export const CharacterScreen: React.FC<CharacterScreenProps> = (props) => (
  <CharacterErrorBoundary onReset={props.actions.onResetDay}>
    <CharacterScreenInner {...props} />
  </CharacterErrorBoundary>
);
