import type { ReactNode, PointerEvent } from 'react';
import { PHONE, SH, SW } from '../rig/HandRig.ts';

// Smartphone: HTML/CSS shell. Mouse/touch on the glass is forwarded to the simulator, which
// drives a finger there (it only registers a touch if the finger physically reaches it).
export function Smartphone({ children, onPointer }: { children: ReactNode; onPointer: (phase: 'down' | 'move' | 'up', x: number, y: number) => void }) {
  const xy = (e: PointerEvent<HTMLDivElement>) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    return { x: ((e.clientX - r.left) * SW) / r.width, y: ((e.clientY - r.top) * SH) / r.height };
  };
  return (
    <div className="phone" style={{ left: PHONE.x, top: PHONE.y, width: PHONE.w, height: PHONE.h, borderRadius: PHONE.r }}>
      <i className="btn b1" /><i className="btn b2" /><i className="btn b3" /><i className="btn b4" />
      <div
        className="glass"
        style={{ left: PHONE.bezel, top: PHONE.bezel, width: SW, height: SH }}
        onPointerDown={(e) => { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); const p = xy(e); onPointer('down', p.x, p.y); }}
        onPointerMove={(e) => { if (e.buttons) { const p = xy(e); onPointer('move', p.x, p.y); } }}
        onPointerUp={(e) => { const p = xy(e); onPointer('up', p.x, p.y); }}
        onPointerCancel={(e) => { const p = xy(e); onPointer('up', p.x, p.y); }}
      >
        {children}
      </div>
    </div>
  );
}
