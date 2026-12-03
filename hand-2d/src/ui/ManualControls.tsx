import { FINGERS } from '../rig/HandRig.ts';
import type { Simulator } from '../sim/Simulator.ts';
import { useFrame, useUI } from './Stage.tsx';

const Slider = ({ label, value, min, max, step = 0.01, onChange, disabled, fmt }: { label: string; value: number; min: number; max: number; step?: number; onChange: (v: number) => void; disabled?: boolean; fmt?: (v: number) => string }) => (
  <label className="slider">
    <span>{label}<em>{fmt ? fmt(value) : value.toFixed(2)}</em></span>
    <input type="range" min={min} max={max} step={step} value={value} disabled={disabled} onChange={(e) => onChange(Number(e.target.value))} />
  </label>
);

export function ManualControls({ sim }: { sim: Simulator }) {
  useUI(sim);
  useFrame(sim);
  const m = sim.manual;
  const busy = sim.playing;
  return (
    <aside className="panel right">
      <section>
        <h4>Playback</h4>
        <div className="row">
          <button className="pri" disabled={!sim.gesture} onClick={() => sim.toggle()}>{sim.playing ? '❚❚ Pause' : '▶ Play'}</button>
          <button disabled={!sim.gesture} onClick={() => sim.replay()}>↻ Replay</button>
          <button onClick={() => sim.reset()}>⟲ Reset</button>
        </div>
        <label className="check"><input type="checkbox" checked={sim.loop} onChange={(e) => sim.setLoop(e.target.checked)} /> Loop</label>
        <Slider label="Speed" value={sim.speed} min={0.25} max={2} step={0.05} onChange={(v) => sim.setSpeed(v)} fmt={(v) => `${v.toFixed(2)}×`} />
      </section>
      <section>
        <h4>Hands</h4>
        <div className="row">
          <label className="check"><input type="checkbox" checked={sim.handsOn.R} onChange={(e) => sim.setHands({ R: e.target.checked })} /> Right</label>
          <label className="check"><input type="checkbox" checked={sim.handsOn.L} onChange={(e) => sim.setHands({ L: e.target.checked })} /> Left</label>
          <label className="check"><input type="checkbox" checked={sim.handsOn.F} onChange={(e) => sim.setHands({ F: e.target.checked })} /> Free</label>
        </div>
        <label className="sel">Mouse on screen drives
          <select value={sim.mouseEff} onChange={(e) => sim.setMouseEff(e.target.value as 'R')}>
            <option value="R">right thumb</option><option value="L">left thumb</option><option value="I">free index</option>
          </select>
        </label>
        <label className="check"><input type="checkbox" checked={sim.ctl.state.showTouches} onChange={(e) => sim.ctl.setShowTouches(e.target.checked)} /> Show touch points</label>
      </section>
      <section>
        <h4>Manual thumb {m.thumbOn && <button className="tiny" onClick={() => sim.releaseThumb()}>release</button>}</h4>
        <Slider label="Thumb position" value={m.thumbPos} min={0} max={1} onChange={(v) => sim.setThumb({ thumbPos: v })} />
        <Slider label="Thumb bend" value={m.thumbBend} min={0} max={1} onChange={(v) => sim.setThumb({ thumbBend: v })} />
        <label className="check"><input type="checkbox" checked={m.touch} onChange={(e) => sim.setThumb({ touch: e.target.checked })} /> Press on glass (if the pad is over the screen)</label>
      </section>
      <section>
        <h4>Fingers {busy && <small>(thumb/index follow the gesture)</small>}</h4>
        {FINGERS.map((f) => <Slider key={f} label={`${f[0].toUpperCase()}${f.slice(1)} bend`} value={m.bends[f]} min={0} max={1} onChange={(v) => sim.setBend(f, v)} />)}
        <Slider label="Wrist rotation" value={m.wrist} min={-25} max={25} step={1} onChange={(v) => sim.setWrist(v)} fmt={(v) => `${v}°`} />
      </section>
      <section className="log">
        <h4>Phone events</h4>
        <ul>{sim.ctl.state.log.slice(0, 8).map((l, i) => <li key={i}>{l}</li>)}</ul>
      </section>
    </aside>
  );
}
