import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { useNav } from '../lib/useNav';
import { MessageCircle, ChevronRight, Droplets, Utensils, Dumbbell, Moon, Footprints, Target, type LucideIcon } from 'lucide-react';
import { getCoachBriefing, type CoachContext, type CoachBriefing } from '../services/geminiService';
import { buildBriefing } from '../services/coachBriefing';
import { pushTopNudge } from '../services/notificationService';
import { haptic } from '../lib/haptics';
import { t, getLanguage } from '../i18n/i18n';

/** One line icon per nudge, chosen by where it leads (the engine's emoji stay in the data, not on screen). */
const nudgeIcon = (n: CoachBriefing['nudges'][number]): LucideIcon => {
  if (n.action.kind === 'water') return Droplets;
  const r = n.action.route || '';
  if (r.startsWith('/track')) return Utensils;
  if (r.startsWith('/workout')) return Dumbbell;
  if (r.startsWith('/wellness')) return Moon;
  if (r.startsWith('/steps')) return Footprints;
  return Target;
};

interface Props {
  uid?: string;
  ctx: CoachContext;
  online?: boolean;
  onWater?: () => void;
}

// Proactive coach briefing — the home screen's "coach reaches out" surface.
// Renders the deterministic engine's prioritised nudges (AI-polished when online)
// with one-tap actions. Degrades gracefully: a stale briefing stays on screen
// while a new one loads, and it never blocks on the network.
export const CoachBriefingCard: React.FC<Props> = ({ uid, ctx, online = true, onWater }) => {
  const navigate = useNav();
  const [briefing, setBriefing] = useState<CoachBriefing | null>(null);
  const [loading, setLoading] = useState(true);
  const pushedRef = useRef(false);

  // Re-fetch when the meaningful parts of the context change. We stringify a
  // stable subset so we don't refire on every render.
  const ctxKey = JSON.stringify([
    ctx.hour, ctx.goal, ctx.weightKg, ctx.caloriesConsumed, ctx.proteinConsumed,
    ctx.waterMl, ctx.trainedToday, ctx.stepGoalReached, ctx.mealsLogged, ctx.sleepHours, ctx.streak,
    ctx.preferredWorkoutHour, ctx.daysSinceLastWorkout, ctx.unitSystem, online,
  ]);

  useEffect(() => {
    let cancelled = false;
    // Instant: the deterministic engine runs synchronously, so the card never
    // sits on a shimmer waiting for the network. The AI-polished wording
    // replaces it in place when (if) it arrives.
    try {
      setBriefing(buildBriefing(ctx));
    } catch { /* engine is pure; ignore */ }
    setLoading(false);
    getCoachBriefing(ctx)
      .then(b => {
        if (cancelled) return;
        setBriefing(b);
        // Mirror the top nudge into the notification feed once per day.
        if (uid && b.nudges[0] && !pushedRef.current) {
          pushedRef.current = true;
          pushTopNudge(uid, b.nudges[0]);
        }
      })
      .catch(() => { /* getCoachBriefing never throws, but be defensive */ })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctxKey]);

  const runAction = (n: CoachBriefing['nudges'][number]) => {
    haptic('light');
    if (n.action.kind === 'water' && onWater) { onWater(); return; }
    navigate(n.action.route);
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true }}
      className="rounded-xl bg-surface-2 border border-white/[0.08] p-5 flex flex-col gap-4"
    >
      <div className="flex items-center gap-2">
        <MessageCircle size={14} className="text-accent" aria-hidden="true" />
        <span className="text-eyebrow text-accent flex-1">{t('Your coach')}</span>
      </div>

      {loading && !briefing ? (
        <div className="space-y-3">
          <div className="h-6 w-2/3 rounded bg-white/[0.06] shimmer" />
          <div className="h-3 rounded bg-white/[0.06] shimmer" />
          <div className="h-3 w-4/5 rounded bg-white/[0.06] shimmer" />
        </div>
      ) : briefing ? (
        <div className="space-y-4">
          <div>
            <h4 className="font-display text-[28px] font-bold text-white leading-[1.1] tracking-tight">
              {briefing.headline}
            </h4>
            <p className="text-text-dim text-sm mt-1.5">{briefing.subtitle}</p>
          </div>

          {/* No popLayout/layout: Home stays mounted behind every tab, and layout nodes made
              motion re-measure the page (~220 ms at 4x CPU) on each tab switch. */}
          <AnimatePresence initial={false}>
            {briefing.nudges.map((n, i) => {
              const Icon = nudgeIcon(n);
              // The first nudge is THE next step: its text and one 52px button. The rest are plain rows.
              return i === 0 ? (
                <motion.div
                  key={n.id}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  className="border-t border-white/[0.08] pt-4 space-y-3"
                >
                  <div className="flex items-start gap-3">
                    <Icon size={20} className="text-accent shrink-0 mt-0.5" aria-hidden="true" />
                    <div className="flex-1 min-w-0">
                      <p className="text-white font-semibold text-base leading-snug">{n.title}</p>
                      <p className="text-white/65 text-sm leading-relaxed mt-1">{n.message}</p>
                    </div>
                  </div>
                  <button onClick={() => runAction(n)} className="btn-3d w-full h-[52px] text-sm font-semibold">
                    {n.action.label}
                    <ChevronRight size={16} aria-hidden="true" />
                  </button>
                </motion.div>
              ) : (
                <motion.button
                  key={n.id}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ delay: i * 0.06 }}
                  whileTap={{ scale: 0.98 }}
                  onClick={() => runAction(n)}
                  className="w-full text-left flex items-center gap-3 border-t border-white/[0.08] py-3.5 min-h-[56px] active:bg-white/[0.03] transition-colors group"
                >
                  <Icon size={18} className="text-text-dim shrink-0" aria-hidden="true" />
                  <div className="flex-1 min-w-0">
                    <p className="text-white font-semibold text-sm leading-snug">{n.title}</p>
                    <p className="text-white/65 text-xs leading-relaxed mt-0.5">{n.message}</p>
                    <span className="text-accent text-xs font-semibold mt-1.5 block">{n.action.label}</span>
                  </div>
                  <ChevronRight size={16} className="text-text-mute shrink-0 group-hover:translate-x-0.5 transition-transform" aria-hidden="true" />
                </motion.button>
              );
            })}
          </AnimatePresence>
        </div>
      ) : null}
    </motion.div>
  );
};
