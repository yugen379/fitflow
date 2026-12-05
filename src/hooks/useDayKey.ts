import { useEffect, useState } from 'react';

const keyOf = (d: Date) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;

/**
 * The local calendar day, as a string that changes at midnight.
 *
 * Tabs are kept alive (DockTabs), so a screen mounted yesterday is still mounted this
 * morning. Anything that queried "since the start of today" once at mount kept showing
 * yesterday's meals, steps and water as today's. Put this in the dependency list of
 * such an effect and the query is rebuilt when the day turns over, including when the
 * phone was asleep across midnight (the check also runs when the app comes back).
 */
export const useDayKey = (): string => {
  const [key, setKey] = useState(() => keyOf(new Date()));
  useEffect(() => {
    const check = () => setKey((prev) => { const now = keyOf(new Date()); return now === prev ? prev : now; });
    const nextMidnight = () => {
      const t = new Date(); t.setHours(24, 0, 1, 0);
      return t.getTime() - Date.now();
    };
    let timer = window.setTimeout(function tick() { check(); timer = window.setTimeout(tick, nextMidnight()); }, nextMidnight());
    const onVisible = () => { if (document.visibilityState === 'visible') check(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', check);
    return () => { window.clearTimeout(timer); document.removeEventListener('visibilitychange', onVisible); window.removeEventListener('focus', check); };
  }, []);
  return key;
};
