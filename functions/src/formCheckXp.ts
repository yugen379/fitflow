/**
 * XP for the form checks done during a workout. Pure and import-free so the
 * app's proof (scripts/session-proof.mjs) can check that the number the app
 * previews during the session is the number this pays.
 *
 * MUST match FORM_XP / sessionFormXp in src/lib/formReview.ts.
 *
 * Read from the saved workout record (workouts/{id}.formChecks), like every
 * other XP reason: the app names the workout, never an amount. A forged
 * formChecks list is capped like any self-logged record: at most
 * maxPerWorkout checks count, and the "formcheck" reason has a daily cap.
 */
export const FORM_XP = { base: 10, bonus: 5, bonusAt: 8, maxPerWorkout: 3 } as const;

export const formCheckXpForRecord = (rec: Record<string, unknown>): number => {
  const checks = Array.isArray(rec.formChecks) ? rec.formChecks : [];
  let xp = 0;
  let counted = 0;
  for (const c of checks) {
    if (counted >= FORM_XP.maxPerWorkout) break;
    const score = Number((c as { avgRating?: unknown } | null)?.avgRating);
    if (!Number.isFinite(score) || score <= 0) continue;
    counted++;
    xp += FORM_XP.base + (Math.min(10, score) >= FORM_XP.bonusAt ? FORM_XP.bonus : 0);
  }
  return xp;
};
