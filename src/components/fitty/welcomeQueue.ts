// Dependency-free, so Onboarding can queue the welcome clip without loading it.
export const welcomeKey = (uid: string): string => `ff_welcome_${uid}`;

/** Onboarding calls this just before it saves, so the clip follows the questions. */
export const queueWelcomeVideo = (uid: string): void => {
  try { localStorage.setItem(welcomeKey(uid), 'pending'); } catch { /* private mode: no clip */ }
};

export const welcomePending = (uid: string): boolean => {
  try { return localStorage.getItem(welcomeKey(uid)) === 'pending'; } catch { return false; }
};
