import type { JSX } from 'react';
import { FINGER, FINGERS, THUMB, placementAttr, type Chain, type Placement, type Pose, type Pt } from './HandRig.ts';

// HandSVG: pure renderer. One reusable illustration; every movable part is its own <g> with the
// pivot at its local origin. Two passes (silhouette outline under, fills + detail over) make the
// overlapping joints read as one continuous drawn hand without internal seam lines.

export const INK = '#2a1810';
const LW = 2.7; // visible outline width

function rng(seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return (((h ^= h >>> 16) >>> 0) % 10000) / 10000 - 0.5;
  };
}

/** Closed Catmull-Rom spline through points → cubic Bézier path. */
function blob(p: Pt[]): string {
  const n = p.length;
  let d = `M${p[0].x.toFixed(1)} ${p[0].y.toFixed(1)}`;
  for (let i = 0; i < n; i++) {
    const p0 = p[(i - 1 + n) % n], p1 = p[i], p2 = p[(i + 1) % n], p3 = p[(i + 2) % n];
    d += `C${(p1.x + (p2.x - p0.x) / 6).toFixed(1)} ${(p1.y + (p2.y - p0.y) / 6).toFixed(1)} ${(p2.x - (p3.x - p1.x) / 6).toFixed(1)} ${(p2.y - (p3.y - p1.y) / 6).toFixed(1)} ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d + 'Z';
}

const memo = new Map<string, string>();
/** Tapered capsule from the joint (0,0) up to (0,-L); both ends round so joints never open a gap. */
function capsule(id: string, L: number, w0: number, w1: number): string {
  const key = `${id}|${L.toFixed(0)}|${w0}|${w1}`;
  const hit = memo.get(key);
  if (hit) return hit;
  const r = rng(id);
  const j = () => r() * 3.2;
  const a = w0 / 2, b = w1 / 2, m = (a + b) / 2 * 1.04;
  const pts: Pt[] = [
    { x: -a + j(), y: 0 }, { x: -m + j(), y: -L * 0.5 }, { x: -b + j(), y: -L },
    { x: -b * 0.72 + j(), y: -L - b * 0.72 }, { x: j(), y: -L - b * 1.02 }, { x: b * 0.72 + j(), y: -L - b * 0.72 },
    { x: b + j(), y: -L }, { x: m + j(), y: -L * 0.5 }, { x: a + j(), y: 0 },
    { x: a * 0.72 + j(), y: a * 0.72 }, { x: j(), y: a * 1.02 }, { x: -a * 0.72 + j(), y: a * 0.72 },
  ];
  const d = blob(pts);
  memo.set(key, d);
  return d;
}

const closed = (pts: [number, number][], id: string, amp = 3) => {
  const r = rng(id);
  return blob(pts.map(([x, y]) => ({ x: x + r() * amp, y: y + r() * amp })));
};
const PALM = closed([[-150, 20], [-188, -120], [-206, -290], [-214, -420], [-176, -486], [-80, -500], [10, -506], [95, -504], [165, -490], [214, -440], [236, -330], [240, -230], [244, -140], [214, -40], [150, 20]], 'palm');
const WRIST = closed([[-150, -20], [-148, 150], [-162, 400], [-182, 1300], [182, 1300], [162, 400], [148, 150], [150, -20]], 'wrist');

interface Opts { nail: boolean; fold?: number }

function chainEl(key: string, chain: Chain, a: number[], fore: number, pass: 'o' | 'f', opts: Opts): JSX.Element {
  const n = chain.lens.length;
  const sc = 1 - 0.55 * fore;
  const seg = (i: number): JSX.Element => {
    const L = chain.lens[i] * sc, w0 = chain.widths[i], w1 = chain.widths[i + 1];
    const d = capsule(`${key}${i}`, L, w0, w1);
    const tr = i === 0 ? `translate(${chain.base.x} ${chain.base.y}) rotate(${a[0].toFixed(2)})` : `translate(0 ${(-chain.lens[i - 1] * sc).toFixed(1)}) rotate(${a[i].toFixed(2)})`;
    const last = i === n - 1;
    return (
      <g key={i} id={`${key}-${i + 1}`} transform={tr}>
        {pass === 'o' ? (
          <path d={d} className="ol" />
        ) : (
          <>
            <path d={d} fill="url(#skinG)" />
            {/* knuckle creases at this segment's proximal joint */}
            <path d={`M${-w0 * 0.27} ${-w0 * 0.1}Q0 ${-w0 * 0.2} ${w0 * 0.27} ${-w0 * 0.1}M${-w0 * 0.2} ${-w0 * 0.2}Q0 ${-w0 * 0.28} ${w0 * 0.2} ${-w0 * 0.2}`} className="det" opacity={i === 0 ? 0.35 : 0.55} />
            {/* pencil hatching along the shadow side */}
            <path d={`M${-w0 * 0.4} ${-L * 0.25}l${w0 * 0.14} ${-L * 0.1}M${-w0 * 0.38} ${-L * 0.42}l${w0 * 0.14} ${-L * 0.1}M${-w0 * 0.36} ${-L * 0.6}l${w1 * 0.14} ${-L * 0.08}`} className="hatch" />
            {last && opts.nail && (
              <path
                d={blob([{ x: -w1 * 0.3, y: -L * 0.5 }, { x: -w1 * 0.31, y: -L - w1 * 0.1 }, { x: 0, y: -L - w1 * 0.3 }, { x: w1 * 0.31, y: -L - w1 * 0.1 }, { x: w1 * 0.3, y: -L * 0.5 }, { x: 0, y: -L * 0.45 }])}
                className="nail"
              />
            )}
            {i < n - 1 && seg(i + 1)}
          </>
        )}
        {pass === 'o' && i < n - 1 && seg(i + 1)}
      </g>
    );
  };
  return <g id={key}>{seg(0)}</g>;
}

export type Parts = 'all' | 'back' | 'front';

export function HandSVG({ id, placement, pose, parts }: { id: string; placement: Placement; pose: Pose; parts: Parts }) {
  const back = parts !== 'front', front = parts !== 'back';
  const pass = (p: 'o' | 'f') => (
    <g className={p === 'o' ? 'pass-outline' : 'pass-fill'}>
      {back && <g id={`${id}-wrist`}><path d={WRIST} className={p === 'o' ? 'ol' : ''} fill={p === 'f' ? 'url(#skinG)' : 'none'} /></g>}
      {back && (
        <g id={`${id}-palm`}>
          <path d={PALM} className={p === 'o' ? 'ol' : ''} fill={p === 'f' ? 'url(#skinG)' : 'none'} />
        </g>
      )}
      {back && FINGERS.map((f) => <g key={f}>{chainEl(`${id}-${f}`, FINGER[f], pose.fingers[f].a, pose.fingers[f].fore, p, { nail: true })}</g>)}
      {back && p === 'f' && <PalmDetail />}
      {front && chainEl(`${id}-thumb`, THUMB, pose.thumb, 0, p, { nail: true })}
    </g>
  );
  return (
    <g id={id} transform={placementAttr(placement)} className="hand">
      {pass('o')}
      {pass('f')}
    </g>
  );
}

function PalmDetail() {
  return (
    <g className="det-g">
      {/* knuckle bumps */}
      {FINGERS.map((f) => {
        const b = FINGER[f].base;
        return <path key={f} d={`M${b.x - 30} ${b.y + 34}Q${b.x} ${b.y + 16} ${b.x + 30} ${b.y + 34}`} className="det" opacity={0.5} />;
      })}
      {/* extensor tendons running toward the wrist */}
      <path d="M126 -400C122 -300 110 -200 96 -90M44 -410C44 -300 40 -200 36 -90M-46 -400C-44 -300 -42 -200 -40 -90M-120 -380C-112 -300 -100 -200 -84 -100" className="det" opacity={0.22} />
      {/* wrist crease + thenar fold */}
      <path d="M-120 -14Q0 8 120 -14" className="det" opacity={0.4} />
      <path d="M170 -300C200 -250 205 -180 190 -110" className="det" opacity={0.3} />
      <path d="M-150 -220l24 -8M-156 -250l26 -8M-150 -180l24 -6" className="hatch" />
    </g>
  );
}

export function HandDefs() {
  return (
    <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden>
      <defs>
        <linearGradient id="skinG" x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stopColor="#6a3d29" />
          <stop offset="0.32" stopColor="#97623f" />
          <stop offset="0.62" stopColor="#8b5638" />
          <stop offset="1" stopColor="#5d3524" />
        </linearGradient>
        <filter id="soft" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="7" /></filter>
      </defs>
    </svg>
  );
}
