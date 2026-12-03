import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { HandDefs, HandSVG } from '../rig/HandSVG.tsx';
import { STAGE, screenToStage } from '../rig/HandRig.ts';
import { Smartphone } from '../phone/Smartphone.tsx';
import { PhoneScreen } from '../phone/PhoneScreen.tsx';
import type { Simulator } from '../sim/Simulator.ts';
import type { Eff } from '../gestures/types.ts';

export const useFrame = (sim: Simulator) => useSyncExternalStore(sim.onFrame, () => sim.frameId);
export const useUI = (sim: Simulator) => useSyncExternalStore(sim.onUI, () => sim.uiId);

const SHADOW_EFFS: Eff[] = ['R', 'L', 'I', 'T'];

export function Stage({ sim }: { sim: Simulator }) {
  useFrame(sim);
  const holder = useRef<HTMLDivElement>(null);
  const [k, setK] = useState(0.7);
  useEffect(() => {
    const el = holder.current!;
    const fit = () => setK(Math.min(el.clientWidth / STAGE.w, el.clientHeight / STAGE.h));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const { R, L, F } = sim.views;
  const vis = (e: Eff) => (e === 'R' ? R.opacity : e === 'L' ? L.opacity : F.opacity);
  return (
    <div className="stage-holder" ref={holder}>
      <HandDefs />
      <div className="stage" style={{ width: STAGE.w, height: STAGE.h, transform: `translate(-50%,-50%) scale(${k})` }}>
        <svg className="layer back" viewBox={`0 0 ${STAGE.w} ${STAGE.h}`}>
          {[R, L].map((h) => h.opacity > 0.01 && <g key={h.id} opacity={h.opacity}><HandSVG id={`hand-${h.id}`} placement={h.placement} pose={h.pose} parts="back" /></g>)}
        </svg>
        <Smartphone onPointer={(p, x, y) => sim.pointer(p, x, y)}>
          <PhoneScreen ctl={sim.ctl} />
        </Smartphone>
        <svg className="layer front" viewBox={`0 0 ${STAGE.w} ${STAGE.h}`}>
          {SHADOW_EFFS.map((e) => {
            const o = vis(e);
            if (o < 0.02) return null;
            const z = e === 'T' ? sim.tz : sim.engine.state[e].z;
            const p = screenToStage(sim.tips[e].p);
            return <ellipse key={e} cx={p.x + z * 16} cy={p.y + z * 24 + 6} rx={22 + z * 16} ry={15 + z * 12} fill="#000" opacity={o * 0.34 * (1 - 0.65 * Math.min(1, z))} filter="url(#soft)" />;
          })}
          {[R, L].map((h) => h.opacity > 0.01 && <g key={h.id} opacity={h.opacity}><HandSVG id={`hand-${h.id}-f`} placement={h.placement} pose={h.pose} parts="front" /></g>)}
          {F.opacity > 0.01 && <g opacity={F.opacity}><HandSVG id="hand-F" placement={F.placement} pose={F.pose} parts="all" /></g>}
        </svg>
      </div>
    </div>
  );
}
