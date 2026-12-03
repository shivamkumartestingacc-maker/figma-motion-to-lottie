import type { Simulator } from '../sim/Simulator.ts';
import { useFrame } from './Stage.tsx';

export function AnimationTimeline({ sim }: { sim: Simulator }) {
  useFrame(sim);
  const g = sim.gesture, e = sim.engine;
  const n = g ? g.steps.length + 1 : 0;
  const status = !g ? 'Pick a gesture on the left' : e.step < 0 ? 'Ready' : e.done ? 'Done · hand at rest' : sim.playing ? e.label : `Paused · ${e.label}`;
  return (
    <div className="timeline">
      <div className="tl-top">
        <b>{g?.name ?? 'No gesture'}</b>
        <span>{status}</span>
        <span className="tl-right">{sim.touching.length ? `touching: ${sim.touching.join(', ')}` : 'no contact'}</span>
      </div>
      <div className="tl-bar">
        <div className="tl-fill" style={{ width: `${e.progress * 100}%` }} />
        {g && Array.from({ length: n - 1 }, (_, i) => <i key={i} style={{ left: `${((i + 1) / n) * 100}%` }} />)}
      </div>
      <div className="tl-steps">
        {g?.steps.map((s, i) => <span key={i} className={e.step === i && !e.done ? 'on' : e.step > i || e.done ? 'past' : ''}>{i + 1}. {s.label}</span>)}
        {g && <span className={e.step === g.steps.length && !e.done ? 'on' : e.done ? 'past' : ''}>{n}. Return to rest</span>}
      </div>
      <div className="tl-info">
        {sim.warning ? <span className="warn">⚠ {sim.warning}</span> : <span>{sim.lastEvent || 'Click the phone screen to drive a finger with the mouse.'}</span>}
      </div>
    </div>
  );
}
