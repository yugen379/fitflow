import { Capacitor, registerPlugin } from '@capacitor/core';
import { tierForStreak, type FittyTier } from '../components/fitty/fittyTier';

// Bridge to the Android home-screen widget (android/app/.../widget/FitflowWidgetPlugin.java).
// Home calls syncWidget whenever the streak or today's mission changes; the native side
// stores the values and redraws every widget. Web and iOS have no widget: a no-op there.

export interface WidgetData {
  streak: number;
  missionDone: number;
  missionTotal: number;
  /** useDayKey() format (`2027-1-5`, no zero padding): the widget shows 0 on a new day. */
  dayKey: string;
}

interface WidgetPayload extends WidgetData {
  tier: FittyTier;
}

interface FitflowWidgetPlugin {
  update(options: WidgetPayload): Promise<{ ok: boolean }>;
}

const FitflowWidget = registerPlugin<FitflowWidgetPlugin>('FitflowWidget');

/** The widget exists only in the Android app. */
export const widgetSupported = (): boolean =>
  Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';

const whole = (v: unknown): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.floor(v)) : 0;

let lastSent: string | null = null;

/** Push the streak and mission to the home-screen widget. Never throws. */
export const syncWidget = async (data: WidgetData): Promise<void> => {
  if (!widgetSupported()) return;
  try {
    const streak = whole(data.streak);
    const missionTotal = Math.max(1, whole(data.missionTotal));
    const payload: WidgetPayload = {
      streak,
      tier: tierForStreak(streak),
      missionDone: Math.min(missionTotal, whole(data.missionDone)),
      missionTotal,
      dayKey: String(data.dayKey || ''),
    };
    const key = JSON.stringify(payload);
    if (key === lastSent) return;
    await FitflowWidget.update(payload);
    lastSent = key; // only after success, so a failed call is retried next time
  } catch {
    // The widget is a nice-to-have: an older native build without the plugin, or a
    // launcher hiccup, must never surface to the user.
  }
};
