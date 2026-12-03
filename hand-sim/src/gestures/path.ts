import type { ButtonId } from '../phone/PhoneModel.ts';
import type { Effector, Key, Track } from './types.ts';

// Tiny DSL for fingertip paths: hover → press → move in contact → lift → return to rest.

export const HOVER = 0.012; // m above the glass while travelling
export const PRESS = -0.0012; // slightly into the glass: pad flesh compresses, contact registers

export class Path {
  keys: Key[] = [];
  t: number;
  x: number;
  y: number;
  h: number;
  btn?: ButtonId;

  constructor(public eff: Effector, rest: { x: number; y: number; h: number }, start = 0.25, btn?: ButtonId) {
    this.x = rest.x;
    this.y = rest.y;
    this.h = btn ? 0.01 : rest.h;
    this.btn = btn;
    this.t = 0;
    this.push();
    this.t = start;
    this.push();
    this.rest = rest;
  }
  private rest: { x: number; y: number; h: number };

  private push(ease: Key['ease'] = 'inout') {
    this.keys.push({ t: this.t, x: this.x, y: this.y, h: this.h, btn: this.btn, ease });
    return this;
  }

  wait(d: number) {
    this.t += d;
    return this.push();
  }

  /** move to x,y (keeps contact state unless h given) */
  to(x: number, y: number, d?: number, h?: number, ease: Key['ease'] = 'inout') {
    const dist = Math.hypot(x - this.x, y - this.y);
    this.t += d ?? Math.max(0.18, Math.min(0.45, dist / 1500));
    this.x = x;
    this.y = y;
    if (h !== undefined) this.h = h;
    this.btn = undefined;
    return this.push(ease);
  }

  press(d = 0.1) {
    this.t += d;
    this.h = PRESS;
    return this.push('in');
  }

  lift(d = 0.12) {
    this.t += d;
    this.h = HOVER;
    return this.push('out');
  }

  tap(x: number, y: number, hold = 0.06) {
    return this.to(x, y, undefined, HOVER).press().wait(hold).lift();
  }

  multiTap(x: number, y: number, n: number) {
    this.to(x, y, undefined, HOVER);
    for (let i = 0; i < n; i++) {
      this.press(0.07).wait(0.03).lift(0.07);
      if (i < n - 1) this.wait(0.03);
    }
    return this;
  }

  longPress(x: number, y: number, hold = 0.8) {
    return this.to(x, y, undefined, HOVER).press().wait(hold);
  }

  /** contact drag from current point */
  drag(x: number, y: number, d: number, ease: Key['ease'] = 'inout') {
    return this.to(x, y, d, PRESS, ease);
  }

  /** fast drag that keeps moving while it lifts off, so the screen sees release velocity */
  flick(x: number, y: number, d = 0.12) {
    const dx = x - this.x, dy = y - this.y;
    this.to(x, y, d, PRESS, 'in');
    this.t += 0.06;
    this.x += dx * 0.35;
    this.y += dy * 0.35;
    this.h = HOVER;
    return this.push('linear');
  }

  /** press a side button (target = button face, h along its normal) */
  button(id: ButtonId, hold = 0.25) {
    if (this.btn !== id) {
      this.t += 0.3;
      this.btn = id;
      this.h = 0.01;
      this.push();
    }
    this.t += 0.12;
    this.h = -0.0012;
    this.push('in');
    this.t += hold;
    this.push();
    this.t += 0.12;
    this.h = 0.01;
    return this.push('out');
  }

  home(d = 0.35) {
    this.btn = undefined;
    this.h = HOVER;
    this.to(this.rest.x, this.rest.y, d, this.rest.h);
    return this;
  }

  done(): Track {
    if (this.btn) this.wait(0.3);
    else if (this.h < HOVER * 0.9 || this.x !== this.rest.x) this.home();
    return { eff: this.eff, keys: this.keys };
  }
}

const easeFn = {
  inout: (t: number) => t * t * (3 - 2 * t),
  in: (t: number) => t * t,
  out: (t: number) => 1 - (1 - t) * (1 - t),
  linear: (t: number) => t,
};

/** Segment of a track at time t: keys a→b and eased blend u (callers interpolate in 3D). */
export function sampleTrack(tr: Track, t: number): { a: Key; b: Key; u: number } {
  const k = tr.keys;
  if (t <= k[0].t) return { a: k[0], b: k[0], u: 0 };
  if (t >= k[k.length - 1].t) return { a: k[k.length - 1], b: k[k.length - 1], u: 0 };
  let i = 0;
  while (i < k.length - 2 && k[i + 1].t < t) i++;
  const a = k[i], b = k[i + 1];
  return { a, b, u: b.t > a.t ? easeFn[b.ease ?? 'inout']((t - a.t) / (b.t - a.t)) : 1 };
}

export const trackEnd = (tr: Track) => tr.keys[tr.keys.length - 1].t;
