// Streak screen evidence harness (Antigravity, 2026-12-15): the REAL FittyVictoryStage, kind 'streak',
// with demo data. Warms Rive & fonts as FittyVictoryWatcher does in the app, and lets streak-shots.mjs
// mount clean runs without cold page reloads. Never shipped: zz-preview is the owner's demo/evidence folder.
import React from 'react';
import { createRoot } from 'react-dom/client';
import '/src/index.css';
import { FittyVictoryStage } from '/src/components/fitty/FittyVictoryStage.tsx';
import { warmRive } from '/src/components/fitty/celebrate/rive/RiveAsset.tsx';
import { warmSfx } from '/src/components/fitty/winSfx.ts';

const q = new URLSearchParams(location.search);
type RunSpec = { id: number; streak: number };
const w = window as unknown as {
  __streakWeek?: 'perfect' | 'routine';
  __streakReady?: boolean;
  __playStreak?: (opts: { streak: number; week: 'perfect' | 'routine' }) => void;
  __closeStreak?: () => void;
};

const clearFf = () => Object.keys(localStorage).filter((k) => k.startsWith('ff_')).forEach((k) => localStorage.removeItem(k));
clearFf();

const App: React.FC = () => {
  const [run, setRun] = React.useState<RunSpec | null>(() => (
    q.get('auto') === '0' ? null : { id: 1, streak: Number(q.get('streak')) || 33 }
  ));
  React.useEffect(() => {
    w.__playStreak = ({ streak, week }) => {
      clearFf();
      w.__streakWeek = week;
      setRun((prev) => ({ id: (prev?.id ?? 0) + 1, streak }));
    };
    w.__closeStreak = () => setRun(null);
    void Promise.all([warmRive(), document.fonts?.ready]).finally(() => {
      warmSfx();
      w.__streakReady = true;
    });
  }, []);
  return (
    <>
      {!run && <button className="btn-slab m-6 h-[52px] w-[300px]" onClick={() => setRun({ id: Date.now(), streak: Number(q.get('streak')) || 33 })}>Play streak</button>}
      {run && <FittyVictoryStage key={run.id} kind="streak" streak={run.streak} onClose={() => setRun(null)} />}
    </>
  );
};
createRoot(document.getElementById('root')!).render(<App />);
