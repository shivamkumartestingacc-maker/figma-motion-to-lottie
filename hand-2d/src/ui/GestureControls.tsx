import { useState } from 'react';
import { GESTURES, GROUPS } from '../gestures/library.ts';
import type { Simulator } from '../sim/Simulator.ts';
import { useUI } from './Stage.tsx';

export function GestureControls({ sim }: { sim: Simulator }) {
  useUI(sim);
  const [q, setQ] = useState('');
  const match = (s: string) => s.toLowerCase().includes(q.toLowerCase());
  return (
    <aside className="panel left">
      <input className="search" placeholder="Search gestures…" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="glist">
        {GROUPS.map((grp) => {
          const items = GESTURES.filter((g) => g.group === grp && (match(g.name) || match(g.desc) || match(grp)));
          if (!items.length) return null;
          return (
            <section key={grp}>
              <h4>{grp}</h4>
              {items.map((g) => (
                <button key={g.id} className={`gbtn ${sim.gesture?.id === g.id ? 'on' : ''}`} onClick={() => sim.select(g)} title={g.desc}>
                  {g.name}
                  <small>{[g.hands.F && 'free hand', g.hands.L && 'both hands'].filter(Boolean).join(' · ')}</small>
                </button>
              ))}
            </section>
          );
        })}
      </div>
      {sim.gesture && <div className="gdesc"><b>{sim.gesture.name}</b><p>{sim.gesture.desc}</p></div>}
    </aside>
  );
}
