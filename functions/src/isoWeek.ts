/**
 * 'YYYY-Www', the ISO week of a date (UTC).
 *
 * MUST equal isoWeek() in src/components/WeeklyRecap.tsx: the app looks up the
 * recap under this key. The year is the ISO week's year (the year of its
 * Thursday), not the date's: Sunday 3 January 2027 is in 2026-W53. This used the
 * date's year, so around New Year the push announced a recap the app could not
 * find. `npm run proof:backend` compares the two for every day of 30 years.
 */
export const isoWeek = (d: Date): string => {
  const date = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dayNum = (date.getUTCDay() + 6) % 7;
  date.setUTCDate(date.getUTCDate() - dayNum + 3);
  const thursday = date.getTime();
  const weekYear = date.getUTCFullYear();
  date.setUTCMonth(0, 1);
  if (date.getUTCDay() !== 4) {
    date.setUTCMonth(0, 1 + ((4 - date.getUTCDay()) + 7) % 7);
  }
  const week = 1 + Math.round((thursday - date.getTime()) / 604_800_000);
  return `${weekYear}-W${String(week).padStart(2, "0")}`;
};
