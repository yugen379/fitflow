/**
 * "Your progress" for one exercise: the estimated one-rep max of each
 * session's top working set over time, as a small hand-drawn SVG line (no
 * chart library: it opens inside the exercise sheet and must not slow it).
 * Points come from lib/setLog.ts exerciseProgress (proof:setlog).
 */
import React, { useEffect, useState } from 'react';
import { TrendingUp } from 'lucide-react';
import { collection, query, where, orderBy, limit, getDocs } from 'firebase/firestore';
import { db } from '../lib/firestore';
import { useAuth } from '../hooks/useAuth';
import { useUnits } from '../hooks/useUnits';
import { getLanguage, t } from '../i18n/i18n';
import { exerciseProgress, type ProgressPoint } from '../lib/setLog';

const W = 300, H = 96, PAD = 6;

export const ExerciseProgress: React.FC<{ exerciseId: string; name: string }> = ({ exerciseId, name }) => {
  const { profile } = useAuth();
  const units = useUnits();
  const [points, setPoints] = useState<ProgressPoint[] | null>(null);

  useEffect(() => {
    if (!profile?.uid) return;
    let live = true;
    setPoints(null);
    // The last 200 sessions: same query shape (and index) as the history list.
    getDocs(query(collection(db, 'workouts'), where('userId', '==', profile.uid), orderBy('timestamp', 'desc'), limit(200)))
      .then((snap) => { if (live) setPoints(exerciseProgress(snap.docs.map((d) => d.data()), exerciseId, name)); })
      .catch(() => { if (live) setPoints([]); });
    return () => { live = false; };
  }, [profile?.uid, exerciseId, name]);

  if (!profile?.uid) return null;

  const box = 'glass p-4 space-y-3';
  if (points === null) {
    return <div className={box} data-testid="exercise-progress" aria-busy="true"><div className="h-24 rounded-xl bg-white/[0.03] animate-pulse" /></div>;
  }
  if (points.length === 0) {
    return (
      <div className={box} data-testid="exercise-progress">
        <p className="text-eyebrow text-text-dim">{t('Your progress')}</p>
        <p className="text-sm text-text-dim">{t('Log this exercise in a workout to see your progress here.')}</p>
      </div>
    );
  }

  const best = points.reduce((a, b) => (b.e1rm > a.e1rm ? b : a));
  const last = points[points.length - 1];
  const vals = points.map((p) => units.loadValue(p.e1rm));
  const lo = Math.min(...vals), hi = Math.max(...vals);
  const span = hi - lo || 1;
  const x = (i: number) => (points.length === 1 ? W / 2 : PAD + (i * (W - 2 * PAD)) / (points.length - 1));
  const y = (v: number) => (hi === lo ? H / 2 : H - PAD - ((v - lo) * (H - 2 * PAD)) / span);
  const path = vals.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const bestIdx = points.indexOf(best);
  const date = (ms: number) => new Date(ms).toLocaleDateString(getLanguage(), { day: 'numeric', month: 'short' });
  const set = (p: ProgressPoint) => (p.weight > 0 ? `${units.formatLoad(p.weight)} × ${p.reps}` : t('{n} reps', { n: p.reps }));

  return (
    <div className={box} data-testid="exercise-progress">
      <div className="flex items-center justify-between">
        <p className="text-eyebrow text-text-dim">{t('Your progress')}</p>
        <span className="text-[11px] text-text-dim">{points.length === 1 ? t('1 session') : t('{n} sessions', { n: points.length })}</span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-24" role="img"
        aria-label={t('Estimated one-rep max from {first} to {last}', { first: units.formatLoad(points[0].e1rm), last: units.formatLoad(last.e1rm) })}>
        <path d={path} fill="none" stroke="#C6FF3D" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
        {vals.map((v, i) => (
          <circle key={i} cx={x(i)} cy={y(v)} r={i === bestIdx ? 4.5 : 2.5} fill={i === bestIdx ? '#FFB800' : '#C6FF3D'} />
        ))}
      </svg>
      <div className="grid grid-cols-2 gap-3 text-sm">
        <div>
          <p className="text-[10px] text-text-dim font-medium flex items-center gap-1"><TrendingUp size={11} className="text-accent-4" />{t('Best')} · {date(best.at)}</p>
          <p className="num font-semibold text-white" data-testid="progress-best">{set(best)}</p>
          {best.weight > 0 && <p className="text-[11px] text-text-dim">{t('Est. 1-rep max {load}', { load: units.formatLoad(best.e1rm) })}</p>}
        </div>
        <div>
          <p className="text-[10px] text-text-dim font-medium">{t('Last time')} · {date(last.at)}</p>
          <p className="num font-semibold text-white">{set(last)}</p>
          {last.weight > 0 && <p className="text-[11px] text-text-dim">{t('Est. 1-rep max {load}', { load: units.formatLoad(last.e1rm) })}</p>}
        </div>
      </div>
    </div>
  );
};
