import { useEffect, useState } from 'react';
import { HandRig } from './rig/HandRig.ts';
import { Engine } from './engine/Engine.ts';
import { Viewport } from './scene/Viewport.tsx';
import { Panel } from './ui/Panel.tsx';
import { Timeline } from './ui/Timeline.tsx';
import { requestView, type ViewName } from './ui/store.ts';

export function App() {
  const [engine, setEngine] = useState<Engine>();
  const [error, setError] = useState('');
  useEffect(() => {
    Promise.all([HandRig.load('./models/right.glb', 'R'), HandRig.load('./models/left.glb', 'L')])
      .then(([r, l]) => {
        const e = new Engine(r, l);
        Object.assign(window, { engine: e, requestView });
        // deep links for demos/tests: ?g=<gesture>&t=<seconds>&view=<name>
        const q = new URLSearchParams(location.search);
        if (q.get('grip')) e.setGrip(q.get('grip')!, true);
        if (q.get('g')) {
          e.playGesture(q.get('g')!);
          if (q.get('t')) {
            e.playing = false;
            e.seek(+q.get('t')!);
          }
        }
        if (q.get('view')) setTimeout(() => requestView(q.get('view') as ViewName), 50);
        setEngine(e);
      })
      .catch((err) => setError(String(err)));
  }, []);
  const hideUI = new URLSearchParams(location.search).get('ui') === '0';
  if (error) return <div className="loading">Failed to load hand model: {error}</div>;
  if (!engine) return <div className="loading">Loading hand rig…</div>;
  return (
    <div className={`app ${hideUI ? 'bare' : ''}`}>
      <main className="stage">
        <Viewport engine={engine} />
        {!hideUI && <Timeline engine={engine} />}
      </main>
      {!hideUI && <Panel engine={engine} />}
    </div>
  );
}
