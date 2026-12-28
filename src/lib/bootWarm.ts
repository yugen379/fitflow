/**
 * What freezes the page once per launch, done behind the loading screen (2026-12-28). A phone profile of a start found both warm-ups
 * for the celebrations stopping the page 4-5 s in, just as people begin to scroll: making the sound engine took 184 ms and starting
 * the confetti's worker 166 ms. The later warm-ups (FittyVictoryWatcher, GrandFinaleHost) stay: each part is made only once.
 * 2026-12-29: started with the first render (main.tsx), while the page waits for the sign-in, and a drawn frame between the parts:
 * back to back they were one long freeze. Each is a single browser call, so it cannot be made shorter from here.
 */
import { warmConfetti } from '../components/fitty/celebrate/confettiWorker';
import { warmLiveFitty } from '../components/fitty/celebrate/rive/RiveAsset';
import { warmSfx } from '../components/fitty/winSfx';
import { afterPaint } from './idleQueue';

const step = async (run: () => void): Promise<void> => {
  // a drawn frame before each, so the progress bar moves between them
  await afterPaint();
  try { run(); } catch { /* a warm-up must never hold the start */ }
};

/** Fitty's own thread first: it reads his file while the app is still being built. */
export const warmMotion = async (): Promise<void> => {
  await step(warmLiveFitty);
  await step(warmSfx);
  await step(warmConfetti);
  performance.mark('ff-boot-warm');
};
