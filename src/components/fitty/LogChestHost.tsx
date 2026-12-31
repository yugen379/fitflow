// Watches small logs and plays the meal mission's flow on the meal that completes it.
//
// Owner file (2026-12-13, "just as it says"): never show a reward screen on partial
// progress (a meal below the day's calories, water, check-ins). Progress fills quietly on Home's
// Today's Mission. Only the meal that reaches the day's calorie target (owner, 2027-01-01;
// it was the 3rd meal) starts the full meal flow in the victory stage (summary, category streak,
// badge, Silver quest chest), then the Grand Finale when all three missions are done.
// This replaces the earlier full-screen chest on every meal / water / check-in log and the
// first-meal common chest. Small logs keep the inline micro-reaction CLAUDE.md s5 allows
// (Fitty's nod on Home and a thumbs-up sticker), never a full-screen modal.
import React, { useEffect, useRef } from 'react';
import { useAuth } from '../../hooks/useAuth';
import { dayKey } from '../../services/retentionUtils';
import { taskCounts } from '../../services/missionUtils';
import { XP_AWARDED_EVENT, type XpAwardedDetail } from '../../services/xpService';
import { celebrateTask, fittyReact } from './fittyVictory';
import { winStatsFor } from './winStats';
import { loadWinData } from './winData';
import { showSticker } from './stickerBus';

const readKey = (key: string): string | null => { try { return localStorage.getItem(key); } catch { return null; } };
const writeKey = (key: string, v: string): void => { try { localStorage.setItem(key, v); } catch { /* private mode */ } };
/** This device already played today's meal flow. */
const mealMissionKey = (uid: string): string => `ff_meal_mission_${uid}`;

export const LogChestHost: React.FC = () => {
  const { profile } = useAuth();
  const profileRef = useRef(profile);
  profileRef.current = profile;
  useEffect(() => {
    const onAward = (e: Event) => {
      const d = (e as CustomEvent<XpAwardedDetail>).detail;
      if (!d) return;
      if (d.reason === 'wellness') { fittyReact(); showSticker('thumbs'); return; }
      if (d.reason !== 'meal') return; // water: Home's Fitty already gives his thumbs-up
      const prof = profileRef.current;
      const uid = prof?.uid ?? '';
      if (!uid || !prof) return;
      const today = dayKey(new Date());
      if (readKey(mealMissionKey(uid)) === today) return; // the target was already reached today: nothing
      fittyReact('meal'); // the inline nod for every meal; the full flow only when it reaches the target
      // the meal's numbers (dataService) join the XP the server just paid
      const stats = { ...(winStatsFor('meal') ?? {}), xp: Promise.resolve({ awarded: d.awarded, capped: d.awarded <= 0 }) };
      // Did this meal reach the day's calories? Read today once the meal has landed, once more
      // 1.5 s later if today's total had not caught up yet. Below it: quiet, nothing shows.
      const check = (retry: boolean): void => {
        void loadWinData(prof).then((w) => {
          if (readKey(mealMissionKey(uid)) === today) return;
          const food = w.mission?.tasks.find((task) => task.id === 'calories');
          if (food && taskCounts(food.state)) {
            writeKey(mealMissionKey(uid), today);
            celebrateTask('meal', stats);
          } else if (retry) window.setTimeout(() => check(false), 1500);
        }).catch(() => { if (retry) window.setTimeout(() => check(false), 1500); });
      };
      check(true);
    };
    window.addEventListener(XP_AWARDED_EVENT, onAward);
    return () => window.removeEventListener(XP_AWARDED_EVENT, onAward);
  }, []);
  return null;
};
