import type { Engine } from '../engine/Engine.ts';
import { useEngine } from './Panel.tsx';

export function Timeline({ engine }: { engine: Engine }) {
  useEngine(engine);
  const g = engine.gesture;
  const d = engine.duration;
  const touching = engine.touching;
  const last = engine.os.events[engine.os.events.length - 1];
  return (
    <div className="timeline">
      <div className="tl-info">
        <b>{g ? g.name : engine.mode === 'pose' ? 'Manual pose' : engine.mode === 'clip' ? 'Clip playback' : 'Idle — pick a gesture or click the screen'}</b>
        <span className="muted"> · {engine.grip.name}</span>
        {touching.length > 0 && <span className="touch">● touching: {touching.join(', ')}</span>}
        {last && <span className="muted"> · screen: {last.text}</span>}
        {engine.warning && <span className="warn">⚠ {engine.warning}</span>}
      </div>
      <div className="tl-controls">
        <button title="Play / pause" disabled={!g} onClick={() => {
          if (!g) return;
          if (engine.t >= d) engine.replay();
          else engine.playing = !engine.playing;
          engine.notify(true);
        }}>
          {engine.playing ? '❚❚' : '▶'}
        </button>
        <button title="Replay" disabled={!g} onClick={() => engine.replay()}>↻</button>
        <button title="Reset" onClick={() => engine.resetScene()}>⟲</button>
        <input
          type="range"
          min={0}
          max={d || 1}
          step={1 / 60}
          value={Math.min(engine.t, d)}
          disabled={!g}
          onChange={(e) => {
            engine.playing = false;
            engine.seek(+e.target.value);
          }}
        />
        <span className="time">{engine.t.toFixed(2)} / {d.toFixed(2)}s</span>
        <select value={engine.speed} onChange={(e) => ((engine.speed = +e.target.value), engine.notify(true))}>
          {[0.1, 0.25, 0.5, 1, 1.5, 2].map((s) => (
            <option key={s} value={s}>{s}×</option>
          ))}
        </select>
        <label className="check">
          <input type="checkbox" checked={engine.loop} onChange={(e) => ((engine.loop = e.target.checked), engine.notify(true))} /> Loop
        </label>
      </div>
    </div>
  );
}
