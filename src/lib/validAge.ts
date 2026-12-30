/** A typed age as a whole number of years, or null. The terms ask for 13 or older; 0 counted as "no age" and trapped people in the first-time questions. */
export const validAge = (text: string): number | null => {
  const s = String(text ?? '').trim();
  const n = /^\d{1,3}$/.test(s) ? Number(s) : NaN;
  return n >= 13 && n <= 120 ? n : null;
};
