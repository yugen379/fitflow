import React, { useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Dumbbell, Zap, Bike, Waves, Activity, Clock, Flame, ChevronDown, Trash2 } from 'lucide-react';
import { collection, query, where, orderBy, limit, onSnapshot, deleteDoc, doc } from 'firebase/firestore';
import { useToast } from '../hooks/useToast';
import { db, safeUnsubscribe } from '../lib/firestore';
import { useAuth } from '../hooks/useAuth';
import { useUnits } from '../hooks/useUnits';
import { getLanguage, t, tDyn } from '../i18n/i18n';
import { cn } from '../lib/utils';
import { formatDistance, formatDuration, formatPace, formatSpeed, routeToSvgPoints, type UnitSystem } from '../lib/gpsMath';
import { RouteMap as RouteMapView } from './gps/RouteMap';

const joinVU = (v: { value: string; unit: string }) => `${v.value} ${v.unit}`;

/** A saved walk / run / ride: the route as recorded, with distance, time, pace and climb. */
const RouteMap: React.FC<{ w: WorkoutEntry; system: UnitSystem }> = ({ w, system }) => {
  const pts = routeToSvgPoints(w.route || [], 320, 180);
  // Stable identity, so the street map does not re-fit on every parent render.
  const mapPoints = useMemo(() => (w.route || []).map((p) => ({ lat: p.lat, lng: p.lng, t: 0 })), [w.route]);
  if (!pts) return null;
  const xy = pts.split(' ');
  const [fx, fy] = xy[0].split(',');
  const [lx, ly] = xy[xy.length - 1].split(',');
  const km = w.distanceKm || 0, secs = w.movingSeconds || 0;
  const ride = /cycl|ride|bike/i.test(w.type || '');
  const pace = ride ? formatSpeed(secs > 0 ? (km * 1000) / secs : 0, system) : formatPace(km > 0 ? secs / km : 0, system);
  return (
    <div className="pt-2 space-y-2" data-testid="history-route">
      <RouteMapView
        points={mapPoints}
        mode="summary"
        heightPx={220}
        fallback={(
          <svg viewBox="0 0 320 180" className="w-full h-auto rounded-xl bg-white/[0.02]" role="img" aria-label={t('Your route')}>
            <polyline points={pts} fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" className="text-accent" />
            <circle cx={fx} cy={fy} r={5} className="fill-white" />
            <circle cx={lx} cy={ly} r={6} className="fill-accent" />
          </svg>
        )}
      />
      <div className="grid grid-cols-4 gap-2 text-center num">
        <div><p className="text-sm font-semibold text-white">{joinVU(formatDistance(km * 1000, system))}</p><p className="text-[10px] text-text-dim">{t('Distance')}</p></div>
        <div><p className="text-sm font-semibold text-white">{formatDuration(secs)}</p><p className="text-[10px] text-text-dim">{t('Moving time')}</p></div>
        <div><p className="text-sm font-semibold text-white">{joinVU(pace)}</p><p className="text-[10px] text-text-dim">{ride ? t('Speed') : t('Pace')}</p></div>
        <div><p className="text-sm font-semibold text-white">{Math.round(system === 'imperial' ? (w.elevationGainM || 0) * 3.28084 : w.elevationGainM || 0)} {system === 'imperial' ? 'ft' : 'm'}</p><p className="text-[10px] text-text-dim">{t('Climb')}</p></div>
      </div>
    </div>
  );
};

interface WorkoutEntry {
  id: string;
  type: string;
  title?: string;
  duration: number;
  caloriesBurned: number;
  timestamp: any;
  exerciseLogs?: any[];
  notes?: string;
  /** GPS walk / run / ride (TrackActivity). */
  route?: { lat: number; lng: number }[];
  distanceKm?: number;
  movingSeconds?: number;
  elevationGainM?: number;
}

const iconFor = (type: string) => {
  const kind = (type || '').toLowerCase();
  if (kind.includes('strength')) return Dumbbell;
  if (kind.includes('cardio')) return Zap;
  if (kind.includes('cycl') || kind.includes('ride')) return Bike;
  if (kind.includes('swim')) return Waves;
  if (kind.includes('run')) return Activity;
  return Activity;
};

const formatRelative = (date: Date) => {
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffDays = Math.floor(diffMs / 86400000);
  if (diffDays === 0) return t('Today');
  if (diffDays === 1) return t('Yesterday');
  if (diffDays < 7) return t('{n}d ago', { n: diffDays });
  return date.toLocaleDateString(getLanguage(), { month: 'short', day: 'numeric' });
};

export const WorkoutHistory: React.FC<{ limitCount?: number }> = ({ limitCount = 20 }) => {
  const { profile } = useAuth();
  const units = useUnits();
  const system: UnitSystem = units.prefs.system;
  const [workouts, setWorkouts] = useState<WorkoutEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState<string | null>(null);
  const { showToast } = useToast();
  /** Second-tap guard on delete: a logged workout is gone for good. */
  const [confirmDel, setConfirmDel] = useState<string | null>(null);
  const removeWorkout = async (id: string) => {
    if (confirmDel !== id) { setConfirmDel(id); return; }
    try {
      await deleteDoc(doc(db, 'workouts', id));
      setConfirmDel(null);
      setExpanded(null);
      showToast(t('Workout deleted'));
    } catch {
      showToast(t("Couldn't delete that session"), 'error');
    }
  };

  useEffect(() => {
    if (!profile?.uid) return;
    const q = query(
      collection(db, 'workouts'),
      where('userId', '==', profile.uid),
      orderBy('timestamp', 'desc'),
      limit(limitCount),
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setWorkouts(snap.docs.map(d => ({ id: d.id, ...d.data() } as WorkoutEntry)));
        setLoading(false);
      },
      () => setLoading(false),
    );
    return () => safeUnsubscribe(unsub);
  }, [profile?.uid, limitCount]);

  if (loading) {
    return (
      <div className="px-1 space-y-3">
        <div className="h-4 w-32 bg-white/[0.06] rounded shimmer" />
        {[1, 2, 3].map(i => <div key={i} className="h-16 bg-white/[0.04] rounded-xl shimmer" />)}
      </div>
    );
  }

  if (workouts.length === 0) {
    return (
      <div className="border-y border-white/[0.08] py-8 text-center space-y-2">
        <Dumbbell size={32} className="mx-auto text-text-dim/40" />
        <p className="text-sm text-text-dim">{t('No workouts logged yet.')}</p>
      </div>
    );
  }

  return (
    <div className="border-y border-white/[0.08] divide-y divide-white/[0.08]">
      {workouts.map((w) => {
        const Icon = iconFor(w.type);
        const date = w.timestamp?.toDate?.();
        const isOpen = expanded === w.id;
        const hasDetails = (w.exerciseLogs?.length || 0) > 0;
        const hasRoute = Array.isArray(w.route) && w.route.length > 1;
        // Every entry opens, so any logged workout (even a one-line activity) can be deleted.
        const expandable = true;
        // Real sets, not exercises: a 3-exercise, 12-set session used to read "3 sets".
        const setCount = (w.exerciseLogs || []).reduce((n: number, l: any) => n + (Array.isArray(l?.setLog) ? l.setLog.filter((x: any) => !x?.warmup).length : Number(l?.sets) || 0), 0);
        return (
          <motion.div
            key={w.id}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            className="overflow-hidden"
          >
            <button
              onClick={() => expandable && setExpanded(isOpen ? null : w.id)}
              aria-expanded={expandable ? isOpen : undefined}
              className="w-full px-1 py-4 flex items-center gap-3 text-left active:bg-white/[0.04] transition-colors duration-150"
            >
              <div className="w-10 h-10 rounded-xl bg-accent/12 border border-accent/25 flex items-center justify-center text-accent shrink-0">
                <Icon size={16} />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-white font-medium text-sm truncate">{w.title || tDyn(w.type)}</p>
                  <span className="text-xs text-text-dim shrink-0">{date ? formatRelative(date) : ''}</span>
                </div>
                <div className="flex items-center gap-3 mt-1 num text-xs text-text-dim">
                  <span className="flex items-center gap-1"><Clock size={11} />{w.duration || 0}m</span>
                  <span className="flex items-center gap-1"><Flame size={11} />{units.formatEnergy(w.caloriesBurned || 0)}</span>
                  {hasDetails && setCount > 0 && <span>{setCount === 1 ? t('1 set') : t('{n} sets', { n: setCount })}</span>}
                  {w.distanceKm ? <span>{joinVU(formatDistance(w.distanceKm * 1000, system))}</span> : null}
                </div>
              </div>
              {expandable && (
                <ChevronDown
                  size={16}
                  className={cn('text-text-dim transition-transform shrink-0', isOpen && 'rotate-180')}
                />
              )}
            </button>
            <AnimatePresence initial={false}>
              {isOpen && expandable && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  className="overflow-hidden"
                >
                  <div className="px-1 pb-4 pt-1 space-y-2">
                    {hasRoute && <RouteMap w={w} system={system} />}
                    {(w.exerciseLogs || []).map((log: any, i: number) => (
                      <div key={i} className="flex justify-between items-center py-1.5">
                        <span className="text-white/85 text-sm">{log.name || log.exerciseName || t('Exercise')}</span>
                        <span className="num text-xs text-text-dim text-right">
                          {Array.isArray(log.setLog) && log.setLog.length
                            // Per-set log: every set as lifted, warm-ups marked W.
                            ? log.setLog.map((s: any) => `${s.warmup ? 'W ' : ''}${s.weight ? `${units.loadValue(Number(s.weight))}×` : ''}${s.reps}`).join(', ')
                              + (log.setLog.some((s: any) => s.weight) ? ` ${units.loadUnit}` : '')
                            : <>
                              {log.sets || 0} × {log.reps || 0}
                              {log.weight ? ` @ ${units.formatLoad(Number(log.weight))}` : ''}
                            </>}
                        </span>
                      </div>
                    ))}
                    <button
                      type="button"
                      data-testid="delete-workout"
                      onClick={() => void removeWorkout(w.id)}
                      className={cn(
                        'mt-1 w-full h-12 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors',
                        confirmDel === w.id ? 'border-red-500 bg-red-500/15 text-red-400' : 'border-white/10 text-text-dim hover:text-white',
                      )}
                    >
                      <Trash2 size={13} />
                      {confirmDel === w.id ? t('Tap to confirm') : t('Delete')}
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        );
      })}
    </div>
  );
};
