import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { Target, Check, Sparkles, RefreshCw } from 'lucide-react';
import { generateDailyChallenge, DailyChallenge as DailyChallengeData } from '../services/geminiService';
import { useAuth } from '../hooks/useAuth';
import { useUnits } from '../hooks/useUnits';
import { haptic } from '../lib/haptics';
import { celebrateSession } from '../lib/celebrate';
import { dayKey } from '../services/retentionUtils';
import { checkAndUpdateStreak } from '../services/dataService';
import { t } from '../i18n/i18n';

const STORAGE_KEY = (uid: string, date: string) => `ff_challenge_${uid}_${date}`;
// LOCAL day, not UTC. With toISOString() the challenge rolled over at UTC
// midnight, so everyone east of Greenwich spent the first hours of each
// morning looking at yesterday's challenge, already ticked off.
const today = () => dayKey(new Date());

interface Stored {
  challenge: DailyChallengeData;
  completed: boolean;
}

const CATEGORY_TONE: Record<DailyChallengeData['category'], string> = {
  movement: 'bg-accent/12 border-accent/25 text-accent',
  nutrition: 'bg-accent-2/12 border-accent-2/25 text-accent-2',
  recovery: 'bg-accent-3/12 border-accent-3/25 text-accent-3',
  mindfulness: 'bg-purple-400/12 border-purple-400/25 text-purple-300',
};

/** Text cached earlier in the day may quote an old streak ("protect your 4th day
 *  streak"); show the live number so it always matches the header flame. */
export const syncStreakText = (text: string, streak: number): string =>
  text.replace(/\b\d+(?:st|nd|rd|th)?[- ]day streak/gi, (m) =>
    /\d(?:st|nd|rd|th)[- ]day/i.test(m) ? `${streak}${ordinal(streak)} day streak` : `${streak}-day streak`);
const ordinal = (n: number) => (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] || 'th');

export const DailyChallenge: React.FC = () => {
  const { profile } = useAuth();
  const units = useUnits();
  const [data, setData] = useState<DailyChallengeData | null>(null);
  const [completed, setCompleted] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = async (forceFresh = false) => {
    if (!profile?.uid) return;
    const key = STORAGE_KEY(profile.uid, today());
    if (!forceFresh) {
      try {
        const raw = localStorage.getItem(key);
        if (raw) {
          const stored: Stored = JSON.parse(raw);
          setData(stored.challenge);
          setCompleted(stored.completed);
          setLoading(false);
          return;
        }
      } catch {}
    }
    setRefreshing(forceFresh);
    try {
      const challenge = await generateDailyChallenge({
        goal: profile.goal,
        streak: profile.streak || 0,
        units: units.prefs,
      });
      setData(challenge);
      setCompleted(false);
      try { localStorage.setItem(key, JSON.stringify({ challenge, completed: false })); } catch {}
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => { load(false); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [profile?.uid]);

  const toggleComplete = () => {
    if (!profile?.uid || !data) return;
    haptic(completed ? 'light' : 'success');
    const next = !completed;
    setCompleted(next);
    if (next) celebrateSession();
    if (next) void checkAndUpdateStreak(profile.uid).catch(() => {}); // a mission done keeps the streak
    try { localStorage.setItem(STORAGE_KEY(profile.uid, today()), JSON.stringify({ challenge: data, completed: next })); } catch {}
  };

  if (loading || !data) {
    return (
      <div className="border-t border-white/[0.08] pt-5 h-28">
        <div className="h-3 w-20 bg-white/[0.06] rounded shimmer" />
        <div className="h-5 w-3/4 bg-white/[0.06] rounded shimmer mt-3" />
        <div className="h-3 w-1/2 bg-white/[0.06] rounded shimmer mt-2" />
      </div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className="border-t border-white/[0.08] pt-5"
    >

      <div className="flex items-start justify-between gap-3 relative">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-2 flex-wrap">
            <span className={`text-xs font-semibold px-2.5 py-1 rounded-full border ${CATEGORY_TONE[data.category]}`}>
              <Target size={10} className="inline mr-1 -mt-0.5" />
              {data.category === 'movement' ? t('movement')
                : data.category === 'nutrition' ? t('nutrition')
                : data.category === 'recovery' ? t('recovery')
                : data.category === 'mindfulness' ? t('mindfulness')
                : data.category}
            </span>
            <span className="text-eyebrow text-text-dim">{t('Daily challenge')}</span>
          </div>
          <h3 className={`font-display text-lg font-bold tracking-tight leading-tight transition-colors ${completed ? 'text-text-dim line-through' : 'text-white'}`}>
            {data.title}
          </h3>
          <p className="text-sm text-text-dim mt-1 leading-snug">{syncStreakText(data.description, profile?.streak || 0)}</p>
          <p className="num text-xs text-accent font-semibold mt-2">
            {data.target} {data.unit}
          </p>
        </div>

        <div className="flex flex-col items-center gap-1 shrink-0">
        <button
          onClick={toggleComplete}
          aria-label={completed ? t('Mark incomplete') : t('Mark complete')}
          className={`w-12 h-12 rounded-xl flex items-center justify-center shrink-0 transition-all ${
            completed
              ? 'bg-accent text-bg'
              : 'border border-white/[0.08] text-text-dim hover:text-accent'
          }`}
        >
          {completed ? <Check size={20} strokeWidth={3} /> : <Sparkles size={18} />}
        </button>
        <button
          onClick={() => load(true)}
          disabled={refreshing}
          className="w-12 h-11 rounded-lg text-text-mute hover:text-white transition-colors flex items-center justify-center disabled:opacity-50"
          aria-label={t('New challenge')}
        >
          <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} />
        </button>
        </div>
      </div>
    </motion.div>
  );
};
