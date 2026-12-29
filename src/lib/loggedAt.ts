/**
 * The date of a workout or meal that waited in the offline queue: when it was done, not when it was sent. A phone clock can be wrong,
 * so a time in the future or more than 30 days back is not believed (null: the server's own time is used, as for any other log).
 */
export const BACKDATE_MAX_MS = 30 * 86_400_000;

export const loggedAt = (at: number | undefined, now: number = Date.now()): Date | null =>
  typeof at === 'number' && Number.isFinite(at) && at <= now && now - at <= BACKDATE_MAX_MS ? new Date(at) : null;
