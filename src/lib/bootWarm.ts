/**
 * What freezes the page once per launch, done behind the loading screen (2026-12-28). A phone profile of a start found both warm-ups
 * for the celebrations stopping the page 4-5 s in, just as people begin to scroll: making the sound engine took 184 ms and starting
 * the confetti's worker 166 ms. The later warm-ups (FittyVictoryWatcher, GrandFinaleHost) stay: each part is made only once.
 */
import { warmConfetti } from '../components/fitty/celebrate/confettiWorker';
import { warmLiveFitty } from '../components/fitty/celebrate/rive/RiveAsset';
import { warmSfx } from '../components/fitty/winSfx';

const step = (run: () => void): Promise<void> => new Promise((done) => {
  // a task each, so the progress bar moves between them
  setTimeout(() => { try { run(); } catch { /* a warm-up must never hold the start */ } done(); }, 0);
});

/** Fitty's own thread first: it reads his file while the app is still being built. */
export const warmMotion = async (): Promise<void> => {
  await step(warmLiveFitty);
  await step(warmSfx);
  await step(warmConfetti);
  performance.mark('ff-boot-warm');
};
