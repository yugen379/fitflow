/**
 * Wait for a Firestore write, but not for ever.
 *
 * Without a connection a write neither finishes nor fails: Firestore keeps it on the phone and sends it later, and the promise stays
 * open until then. A screen that awaits it sits on its spinner. This answers true when the server took the write, false when it is
 * still on its way, and throws only when it was refused.
 */
export const landed = async (write: Promise<unknown>, ms?: number): Promise<boolean> => {
  const wait = ms ?? (typeof navigator !== 'undefined' && navigator.onLine === false ? 300 : 6000);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<boolean>((resolve) => { timer = setTimeout(() => resolve(false), wait); });
  try { return await Promise.race([write.then(() => true), late]); } finally { clearTimeout(timer); }
};
