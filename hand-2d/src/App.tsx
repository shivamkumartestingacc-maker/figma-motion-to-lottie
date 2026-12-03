import { useEffect, useMemo } from 'react';
import { Simulator } from './sim/Simulator.ts';
import { byId } from './gestures/library.ts';
import { Stage } from './ui/Stage.tsx';
import { GestureControls } from './ui/GestureControls.tsx';
import { ManualControls } from './ui/ManualControls.tsx';
import { AnimationTimeline } from './ui/AnimationTimeline.tsx';

export default function App() {
  const sim = useMemo(() => new Simulator(), []);
  useEffect(() => {
    (window as unknown as { sim: Simulator }).sim = sim;
    const q = new URLSearchParams(location.search);
    const g = q.get('g') && byId(q.get('g')!);
    if (g) setTimeout(() => sim.select(g, q.get('play') !== '0'), 0);
    let last = performance.now(), raf = 0;
    const loop = (t: number) => { sim.tick((t - last) / 1000); last = t; raf = requestAnimationFrame(loop); };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [sim]);
  return (
    <div className="app-root">
      <header className="toolbar">
        <b>Hand + Phone Gesture Simulator</b>
        <span>2D sketched hand · SVG rig · IK fingertips · live phone UI</span>
      </header>
      <GestureControls sim={sim} />
      <main className="center">
        <Stage sim={sim} />
        <AnimationTimeline sim={sim} />
      </main>
      <ManualControls sim={sim} />
    </div>
  );
}
