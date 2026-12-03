import type { Pt } from '../rig/HandRig.ts';
import { EFFS, type EState, type Eff, type Ease, type Key, type Tracks } from './types.ts';

// StepBuilder turns high-level actions (tap, hold, drag, pair-drag…) into per-effector keyframe
// tracks. Each effector has its own clock so several fingers can overlap (two-thumb typing).

const HOVER = 0.55; // hover height while travelling between targets

export const EASE: Record<Ease, (u: number) => number> = {
  linear: (u) => u,
  in: (u) => u * u * u,
  out: (u) => 1 - Math.pow(1 - u, 3),
  inOut: (u) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2),
};

export class StepBuilder {
  keys: Record<Eff, Key[]>;
  clock: Record<Eff, number>;
  last: Record<Eff, EState>;
  used = new Set<Eff>();

  constructor(start: Record<Eff, EState>) {
    this.keys = { R: [], L: [], I: [], T: [] };
    this.clock = { R: 0, L: 0, I: 0, T: 0 };
    this.last = { R: { ...start.R }, L: { ...start.L }, I: { ...start.I }, T: { ...start.T } };
  }

  get end() { return Math.max(...EFFS.map((e) => this.clock[e])); }

  private push(e: Eff, t: number, p: Pt, z: number, ease: Ease = 'inOut') {
    const prev = this.keys[e][this.keys[e].length - 1];
    const tt = Math.max(t, (prev?.t ?? 0) + 1e-3, this.clock[e]);
    this.keys[e].push({ t: tt, x: p.x, y: p.y, z, ease });
    this.clock[e] = tt;
    this.last[e] = { x: p.x, y: p.y, z };
    this.used.add(e);
  }
  private travel(e: Eff, p: Pt) {
    const l = this.last[e];
    return 0.2 + Math.min(Math.hypot(l.x - p.x, l.y - p.y), 600) * 0.0006;
  }

  /** Wait (all effectors, or the given ones). */
  wait(dur: number, effs: Eff[] = EFFS) {
    this.holdAll(effs, Math.max(...effs.map((e) => this.clock[e])) + dur);
  }
  /** Align clocks (so several effectors start together). */
  sync(effs: Eff[]) {
    this.holdAll(effs, Math.max(...effs.map((e) => this.clock[e])));
  }
  /** Hold every effector still until time t. */
  private holdAll(effs: Eff[], t: number) {
    for (const e of effs) {
      if (t > this.clock[e] + 1e-6 && (t > 0)) {
        const l = this.last[e];
        this.keys[e].push({ t, x: l.x, y: l.y, z: l.z, ease: 'linear' });
        this.used.add(e);
      }
      this.clock[e] = Math.max(this.clock[e], t);
    }
  }

  /** Move an effector (hovering) to p. */
  hover(e: Eff, p: Pt, z = HOVER, dur?: number) {
    this.push(e, this.clock[e] + (dur ?? this.travel(e, p)), p, z, 'inOut');
  }

  /** Approach → press → (hold) → release. `at` pins the press time (absolute). */
  tap(e: Eff, p: Pt, o: { hold?: number; n?: number; gap?: number; at?: number; release?: number } = {}): number {
    const n = o.n ?? 1, gap = o.gap ?? 0.1, hold = o.hold ?? 0.06;
    let arrive = this.clock[e] + this.travel(e, p);
    if (o.at !== undefined) arrive = Math.max(arrive, o.at - 0.1);
    this.push(e, arrive, p, HOVER * 0.7, 'inOut');
    const contactAt = this.clock[e] + 0.09;
    for (let i = 0; i < n; i++) {
      this.push(e, this.clock[e] + 0.09, p, 0, 'in');
      this.push(e, this.clock[e] + hold, p, 0, 'linear');
      this.push(e, this.clock[e] + (i === n - 1 ? (o.release ?? 0.13) : gap), p, i === n - 1 ? 0.5 : 0.3, 'out');
    }
    return contactAt; // time the pad first touches the glass
  }

  /** Press at path[0], follow the path over `dur` seconds, release. */
  drag(e: Eff, path: Pt[], o: { dur?: number; ease?: Ease; holdBefore?: number; holdAfter?: number } = {}) {
    this.pressAlong([e], [path], o);
  }

  /** Several fingers press together and move along their own paths (pinch / rotate). */
  pair(effs: Eff[], paths: Pt[][], o: { dur?: number; ease?: Ease } = {}) {
    this.pressAlong(effs, paths, o);
  }

  private pressAlong(effs: Eff[], paths: Pt[][], o: { dur?: number; ease?: Ease; holdBefore?: number; holdAfter?: number }) {
    const dur = o.dur ?? 0.8, ease = EASE[o.ease ?? 'inOut'];
    const lead = Math.max(...effs.map((e, i) => this.travel(e, paths[i][0])));
    this.sync(effs);
    const t0 = this.clock[effs[0]];
    effs.forEach((e, i) => this.push(e, t0 + lead, paths[i][0], HOVER * 0.7, 'inOut'));
    effs.forEach((e, i) => this.push(e, this.clock[e] + 0.1, paths[i][0], 0, 'in'));
    if (o.holdBefore) effs.forEach((e, i) => this.push(e, this.clock[e] + o.holdBefore!, paths[i][0], 0, 'linear'));
    const start = this.clock[effs[0]];
    const N = Math.max(4, Math.ceil(dur * 30));
    const samplers = paths.map((p) => polyline(p));
    for (let k = 1; k <= N; k++) {
      const u = ease(k / N);
      effs.forEach((e, i) => this.push(e, start + (dur * k) / N, samplers[i](u), 0, 'linear'));
    }
    if (o.holdAfter) effs.forEach((e, i) => this.push(e, this.clock[e] + o.holdAfter!, paths[i][paths[i].length - 1], 0, 'linear'));
    effs.forEach((e, i) => this.push(e, this.clock[e] + 0.14, paths[i][paths[i].length - 1], 0.55, 'out'));
  }

  /** Everything back to its rest pose (hover high). */
  rest(rest: Record<Eff, EState>, effs: Eff[]) {
    for (const e of effs) {
      const r = rest[e];
      const d = 0.35 + Math.min(Math.hypot(this.last[e].x - r.x, this.last[e].y - r.y), 600) * 0.0007;
      this.push(e, this.clock[e] + d, r, r.z, 'inOut');
    }
  }

  tracks(): Tracks {
    const out: Tracks = {};
    for (const e of EFFS) if (this.keys[e].length) out[e] = this.keys[e];
    return out;
  }
}

export function polyline(pts: Pt[]) {
  if (pts.length === 1) return () => pts[0];
  const seg: number[] = [];
  let tot = 0;
  for (let i = 1; i < pts.length; i++) { const d = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y); seg.push(d); tot += d; }
  return (u: number): Pt => {
    let d = u * tot;
    for (let i = 0; i < seg.length; i++) {
      if (d <= seg[i] || i === seg.length - 1) {
        const f = seg[i] === 0 ? 0 : Math.min(1, d / seg[i]);
        return { x: pts[i].x + (pts[i + 1].x - pts[i].x) * f, y: pts[i].y + (pts[i + 1].y - pts[i].y) * f };
      }
      d -= seg[i];
    }
    return pts[pts.length - 1];
  };
}

export function sampleTrack(keys: Key[], t: number, from: EState): EState {
  if (!keys.length) return from;
  if (t <= keys[0].t) {
    const k = keys[0];
    // before the first key the effector travels from its previous state (keys[0].t is the arrival)
    const u = EASE[k.ease](Math.max(0, Math.min(1, t / Math.max(1e-3, k.t))));
    return { x: from.x + (k.x - from.x) * u, y: from.y + (k.y - from.y) * u, z: from.z + (k.z - from.z) * u };
  }
  for (let i = 1; i < keys.length; i++) {
    if (t <= keys[i].t) {
      const a = keys[i - 1], b = keys[i];
      const u = EASE[b.ease]((t - a.t) / (b.t - a.t));
      return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u, z: a.z + (b.z - a.z) * u };
    }
  }
  const k = keys[keys.length - 1];
  return { x: k.x, y: k.y, z: k.z };
}
