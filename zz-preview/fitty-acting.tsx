import React, { useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '/src/index.css';
import { RiveAsset, type RiveAssetHandle } from '/src/components/fitty/celebrate/rive/RiveAsset.tsx';

const LIME = '#CCFF00';
const MOODS = ['Curious', 'Surprised', 'Happy', 'Proud', 'Determined'];
const REACTIONS = ['Workout', 'Streak', 'Badge', 'Chest', 'Rank'];
const HANDS = ['Open', 'Fist', 'Point', 'Hug', 'Lift'];
const MOOD_NUMBERS = [0, 1, 2, 3, 4];
const REACTION_TRIGGERS = ['react-workout', 'react-streak', 'react-badge', 'react-chest', 'react-rank'];

const Button = ({ children, onClick, title }: { children: React.ReactNode; onClick: () => void; title?: string }) => (
  <button type="button" title={title} onClick={onClick} style={{ minHeight: 48, padding: '8px 10px', border: '1px solid rgba(204,255,0,.55)', borderRadius: 9, background: '#000', color: LIME, font: '700 14px/1.15 system-ui', touchAction: 'manipulation' }}>{children}</button>
);

function App() {
  const left = useRef<RiveAssetHandle | null>(null);
  const right = useRef<RiveAssetHandle | null>(null);
  const [mood, setMood] = useState<number | null>(null);
  const [hand, setHand] = useState<number | null>(null);
  const [missing, setMissing] = useState<Record<string, boolean>>({});
  const [look, setLook] = useState({ x: 0, y: 0 });
  const pad = useRef<HTMLDivElement | null>(null);

  const number = (key: string, input: string, value: number, set?: (n: number) => void) => {
    const ok = right.current?.setNumber(input, value) ?? false;
    setMissing((old) => ({ ...old, [key]: !ok }));
    if (ok) set?.(value);
  };
  const trigger = (key: string, name: string) => {
    const ok = right.current?.fire(name) ?? false;
    setMissing((old) => ({ ...old, [key]: !ok }));
    if (name === 'celebrate') left.current?.fire('celebrate');
  };
  const dragLook = (event: React.PointerEvent<HTMLDivElement>) => {
    const rect = pad.current?.getBoundingClientRect();
    if (!rect) return;
    const x = Math.max(-1, Math.min(1, ((event.clientX - rect.left) / rect.width) * 2 - 1));
    const y = Math.max(-1, Math.min(1, 1 - ((event.clientY - rect.top) / rect.height) * 2));
    const okX = right.current?.setNumber('lookX', x) ?? false;
    const okY = right.current?.setNumber('lookY', y) ?? false;
    setLook({ x, y });
    setMissing((old) => ({ ...old, look: !(okX && okY) }));
  };

  const rig = (src: string, label: string, ref: React.MutableRefObject<RiveAssetHandle | null>) => (
    <section style={{ width: '50%', minWidth: 0, textAlign: 'center' }}>
      <div style={{ height: 'min(69vw, 310px)', position: 'relative', overflow: 'hidden' }}>
        <RiveAsset ref={ref} name="fitty_rig" src={src} numbers={{ mood: mood ?? 0, handPose: hand ?? 0, lookX: look.x, lookY: look.y }}
          fallback={<div style={{ color: '#ff7979', font: '12px system-ui', padding: 8 }}>Rig unavailable</div>} placeholder={<div style={{ color: '#888', font: '12px system-ui', padding: 8 }}>Loading…</div>}
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }} />
      </div>
      <div style={{ color: '#aaa', font: '11px system-ui', overflowWrap: 'anywhere' }}>{label}</div>
    </section>
  );

  return <main style={{ minHeight: '100vh', boxSizing: 'border-box', maxWidth: 520, margin: '0 auto', padding: '8px 12px 24px', background: '#000', color: '#fff', fontFamily: 'system-ui' }}>
    <h1 style={{ color: LIME, fontSize: 18, textAlign: 'center', margin: '4px 0 8px' }}>Fitty acting demo</h1>
    <div style={{ display: 'flex', gap: 4, width: '100%' }}>
      {rig('/animations/fitty_rig.riv', 'CURRENT APP', left)}
      {rig('/animations/demo/fitty_rig.riv', 'DEMO RIG', right)}
    </div>
    <div style={{ display: 'grid', gap: 6, marginTop: 10 }}>
      <Group title="mood">{MOODS.map((label, i) => <Button key={label} onClick={() => number(`mood-${i}`, 'mood', MOOD_NUMBERS[i], setMood)}>{missing[`mood-${i}`] ? 'not in rig yet' : label}</Button>)}</Group>
      <Group title="react">{REACTIONS.map((label, i) => <Button key={label} onClick={() => { const key = `react-${i}`; const ok = right.current?.fire(REACTION_TRIGGERS[i]) ?? false; setMissing((old) => ({ ...old, [key]: !ok })); if (ok) left.current?.fire('celebrate'); }}>{missing[`react-${i}`] ? 'not in rig yet' : label}</Button>)}</Group>
      <Group title="hands">{HANDS.map((label, i) => <Button key={label} onClick={() => number(`hand-${i}`, 'handPose', i, setHand)}>{missing[`hand-${i}`] ? 'not in rig yet' : label}</Button>)}</Group>
    </div>
    <div style={{ marginTop: 8 }}>
      <div style={{ color: LIME, fontSize: 13, fontWeight: 700, marginBottom: 5 }}>look {missing.look ? '· not in rig yet' : `· ${look.x.toFixed(2)}, ${look.y.toFixed(2)}`}</div>
      <div ref={pad} aria-label="Drag to set Fitty's look direction" onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); dragLook(e); }} onPointerMove={(e) => { if (e.buttons) dragLook(e); }} style={{ height: 88, border: '1px solid rgba(204,255,0,.55)', borderRadius: 9, touchAction: 'none', position: 'relative', background: 'radial-gradient(circle, rgba(204,255,0,.14) 1px, transparent 2px) center/20px 20px' }}>
        <span style={{ position: 'absolute', left: `${(look.x + 1) * 50}%`, top: `${(1 - look.y) * 50}%`, width: 12, height: 12, borderRadius: '50%', background: LIME, transform: 'translate(-50%,-50%)', pointerEvents: 'none' }} />
      </div>
    </div>
  </main>;
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return <section><div style={{ color: LIME, fontSize: 13, fontWeight: 700, marginBottom: 5 }}>{title}</div><div style={{ display: 'grid', gridTemplateColumns: 'repeat(5,minmax(0,1fr))', gap: 5 }}>{children}</div></section>;
}


// ?solo : one big demo Fitty on pure black, plays the five reactions in turn (for phone recordings / blind judging); ?rig=app shows the current app rig instead
function Solo() {
  const ref = useRef<RiveAssetHandle | null>(null);
  const app = new URLSearchParams(location.search).get('rig') === 'app';
  React.useEffect(() => {
    let i = 0; let t: number;
    const next = () => { ref.current?.fire(app ? 'celebrate' : REACTION_TRIGGERS[i % 5]); i += 1; t = window.setTimeout(next, 4600); };
    t = window.setTimeout(next, 2500);
    return () => window.clearTimeout(t);
  }, [app]);
  return <main style={{ position: 'fixed', inset: 0, background: '#000' }}>
    <RiveAsset ref={ref} name="fitty_rig" src={app ? '/animations/fitty_rig.riv' : '/animations/demo/fitty_rig.riv'} numbers={{ mood: 0, handPose: 0, lookX: 0, lookY: 0 }}
      fallback={<div style={{ color: '#ff7979' }}>Rig unavailable</div>} placeholder={<div />} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }} />
  </main>;
}

createRoot(document.getElementById('root')!).render(new URLSearchParams(location.search).has('solo') ? <Solo /> : <App />);
