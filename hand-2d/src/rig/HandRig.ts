// HandRig: pure geometry + kinematics for the 2D hand. No React, no DOM.
// Local hand frame (px, ~5 px/mm): origin = wrist centre, fingers point to -y, thumb on +x.
// Joint angles are degrees, clockwise-positive, relative to the parent segment.

export type Pt = { x: number; y: number };
export const FINGERS = ['index', 'middle', 'ring', 'pinky'] as const;
export type FingerName = (typeof FINGERS)[number];
export type Bends = Record<FingerName, number>;

const D = Math.PI / 180;
export const PAD_BACK = 16; // contact pad sits this far behind the tip end

export interface Chain {
  base: Pt;
  lens: number[];
  widths: number[]; // width at each joint + at the tip (length = lens.length + 1)
  rest: number[];
  min: number[];
  max: number[];
  seeds?: number[][]; // alternative starting poses when the warm-started solve gets stuck
}

export const THUMB: Chain = {
  base: { x: 182, y: -100 },
  lens: [215, 150, 125],
  widths: [104, 88, 76, 66],
  rest: [26, -8, -8],
  min: [-80, -100, -110],
  max: [140, 15, 25],
  seeds: [[60, -60, -40], [100, -75, -30], [-40, -10, -10], [30, -80, -90], [120, -40, -20]],
};

const finger = (x: number, y: number, lens: number[], widths: number[]): Chain => ({
  base: { x, y }, lens, widths, rest: [0, 0, 0], min: [-35, -8, -8], max: [100, 110, 85],
});
export const FINGER: Record<FingerName, Chain> = {
  index: finger(132, -462, [205, 118, 92], [88, 80, 72, 62]),
  middle: finger(46, -476, [220, 128, 96], [90, 82, 74, 62]),
  ring: finger(-45, -462, [200, 118, 90], [84, 76, 68, 58]),
  pinky: finger(-126, -430, [158, 88, 76], [72, 64, 58, 50]),
};

/** Tighter limits when the free hand's index finger is solved by IK. */
export const INDEX_IK = { min: [-35, -6, -6], max: [45, 100, 80] };

/** In-plane bend per unit of "bend" slider (deg per joint). Sign flips curl direction. */
export const BEND_DEG = [60, 80, 55];
export const FLEX_DIR = -1;

export interface FingerPose { a: number[]; fore: number } // fore: 0..1 foreshortening (curled toward viewer)
export interface Pose { thumb: number[]; fingers: Record<FingerName, FingerPose> }

export const bendAngles = (b: number) => BEND_DEG.map((d) => d * b * FLEX_DIR);

export function holdPose(bends: Bends, thumb: number[] = THUMB.rest): Pose {
  const fingers = {} as Record<FingerName, FingerPose>;
  for (const f of FINGERS) fingers[f] = { a: bendAngles(bends[f]), fore: 0 };
  return { thumb: thumb.slice(), fingers };
}
/** Free hand: curled fingers are foreshortened (they fold toward the viewer). */
export function freePose(bends: Bends, thumb: number[] = THUMB.rest, index?: number[]): Pose {
  const fingers = {} as Record<FingerName, FingerPose>;
  for (const f of FINGERS) fingers[f] = { a: [bends[f] * 8, bends[f] * 10, bends[f] * 6], fore: bends[f] };
  if (index) fingers.index = { a: index.slice(), fore: 0 };
  return { thumb: thumb.slice(), fingers };
}

// ── forward kinematics ─────────────────────────────────────────────
export function chainPts(c: Chain, a: number[]): Pt[] {
  const out: Pt[] = [{ ...c.base }];
  let ang = 0;
  let p = c.base;
  for (let i = 0; i < c.lens.length; i++) {
    ang += a[i];
    p = { x: p.x + Math.sin(ang * D) * c.lens[i], y: p.y - Math.cos(ang * D) * c.lens[i] };
    out.push(p);
  }
  return out;
}
export function padOf(c: Chain, a: number[]): Pt {
  const pts = chainPts(c, a);
  const tot = a.reduce((s, v) => s + v, 0);
  const t = pts[pts.length - 1];
  return { x: t.x - Math.sin(tot * D) * PAD_BACK, y: t.y + Math.cos(tot * D) * PAD_BACK };
}

const phi = (v: Pt) => Math.atan2(v.x, -v.y);
const wrap = (x: number) => { while (x > Math.PI) x -= 2 * Math.PI; while (x < -Math.PI) x += 2 * Math.PI; return x; };
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Cyclic coordinate descent with joint limits. Warm-started from `a0`; if that gets stuck in a
 *  local minimum, retry from the chain's alternative seed poses and keep the best result. */
export function solveChain(c: Chain, a0: number[], target: Pt, lim = { min: c0(c), max: c1(c) }, iters = 28): number[] {
  const best = ccd(c, a0, target, lim, iters);
  let err = padErr(c, best, target);
  if (err < 2 || !c.seeds) return best;
  let out = best;
  for (const s of c.seeds) {
    const a = ccd(c, s, target, lim, iters);
    const e = padErr(c, a, target);
    if (e < err - 0.5) { err = e; out = a; if (e < 2) break; }
  }
  return out;
}
const padErr = (c: Chain, a: number[], t: Pt) => { const p = padOf(c, a); return Math.hypot(p.x - t.x, p.y - t.y); };

function ccd(c: Chain, a0: number[], target: Pt, lim: { min: number[]; max: number[] }, iters: number): number[] {
  const a = a0.slice();
  const n = a.length;
  const weight = [1, 0.85, 0.75];
  for (let it = 0; it < iters; it++) {
    for (let i = n - 1; i >= 0; i--) {
      const pts = chainPts(c, a);
      const p = pts[i];
      const pad = padOf(c, a);
      const v1 = { x: pad.x - p.x, y: pad.y - p.y };
      const v2 = { x: target.x - p.x, y: target.y - p.y };
      if (Math.hypot(v2.x, v2.y) < 1e-3 || Math.hypot(v1.x, v1.y) < 1e-3) continue;
      const d = wrap(phi(v2) - phi(v1)) / D * weight[i];
      a[i] = clamp(a[i] + d, lim.min[i], lim.max[i]);
    }
    if (padErr(c, a, target) < 0.4) break;
  }
  return a;
}
function c0(c: Chain) { return c.min; }
function c1(c: Chain) { return c.max; }

// ── placement (local ↔ stage) ──────────────────────────────────────
export interface Placement { x: number; y: number; rot: number; mirror: boolean }
export function toWorld(pl: Placement, p: Pt): Pt {
  const mx = pl.mirror ? -p.x : p.x;
  const c = Math.cos(pl.rot * D), s = Math.sin(pl.rot * D);
  return { x: pl.x + mx * c - p.y * s, y: pl.y + mx * s + p.y * c };
}
export function toLocal(pl: Placement, w: Pt): Pt {
  const dx = w.x - pl.x, dy = w.y - pl.y;
  const c = Math.cos(-pl.rot * D), s = Math.sin(-pl.rot * D);
  const x = dx * c - dy * s, y = dx * s + dy * c;
  return { x: pl.mirror ? -x : x, y };
}
export const placementAttr = (pl: Placement) =>
  `translate(${pl.x.toFixed(2)} ${pl.y.toFixed(2)}) rotate(${pl.rot.toFixed(2)})${pl.mirror ? ' scale(-1 1)' : ''}`;

// ── scene constants shared by hands, phone and gestures ───────────
export const SW = 340, SH = 720;
export const STAGE = { w: 1100, h: 900 };
export const PHONE = { x: 370, y: 70, w: 360, h: 740, bezel: 10, r: 48 };
export const SCREEN0 = { x: PHONE.x + PHONE.bezel, y: PHONE.y + PHONE.bezel };
export const screenToStage = (p: Pt): Pt => ({ x: p.x + SCREEN0.x, y: p.y + SCREEN0.y });
export const stageToScreen = (p: Pt): Pt => ({ x: p.x - SCREEN0.x, y: p.y - SCREEN0.y });

export type HandId = 'R' | 'L' | 'F';
export const HOLD_R: Placement = { x: 918, y: 581, rot: -80, mirror: false };
export const HOLD_L: Placement = { x: STAGE.w - 918, y: 581, rot: 80, mirror: true };

// Free hand: natural (rest) tip pads in local space define its anchor and the "natural" pinch vector.
const idxNat = padOf(FINGER.index, [0, 0, 0]);
const thNat = padOf(THUMB, THUMB.rest);
/** Natural pose: index extended, thumb relaxed. Pinch pose: both tips meet near the thumb's reach (found by search). */
export const FREE_ANCHOR_NAT: Pt = { x: (idxNat.x + thNat.x) / 2, y: (idxNat.y + thNat.y) / 2 };
export const FREE_ANCHOR_PINCH: Pt = { x: 285, y: -545 };
export const FREE_NAT_VEC: Pt = { x: thNat.x - idxNat.x, y: thNat.y - idxNat.y };
const NAT_ANGLE = Math.atan2(FREE_NAT_VEC.y, FREE_NAT_VEC.x) / D;

/** Place the free hand so index/thumb pads can reach their stage targets. */
export function freePlacement(i: Pt, t: Pt, prevRot = 0, follow = false): Placement {
  const v = { x: t.x - i.x, y: t.y - i.y };
  let rot = prevRot;
  if (follow) rot = 0;
  else if (Math.hypot(v.x, v.y) > 28) rot = clamp(wrap((Math.atan2(v.y, v.x) / D - NAT_ANGLE) * D) / D, -75, 75);
  const FREE_ANCHOR = follow ? FREE_ANCHOR_NAT : FREE_ANCHOR_PINCH;
  const m = { x: (i.x + t.x) / 2, y: (i.y + t.y) / 2 };
  const c = Math.cos(rot * D), s = Math.sin(rot * D);
  return { x: m.x - (FREE_ANCHOR.x * c - FREE_ANCHOR.y * s), y: m.y - (FREE_ANCHOR.x * s + FREE_ANCHOR.y * c), rot, mirror: false };
}
