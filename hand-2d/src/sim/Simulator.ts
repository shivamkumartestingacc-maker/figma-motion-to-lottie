import { flushSync } from 'react-dom';
import { PhoneController } from '../phone/PhoneController.ts';
import { SH, SW, keyCenter } from '../phone/layout.ts';
import { GestureEngine } from '../gestures/GestureEngine.ts';
import { EFFS, REST, type Ctx, type Eff, type EState, type Gesture } from '../gestures/types.ts';
import {
  FINGERS, FREE_NAT_VEC, HOLD_L, HOLD_R, INDEX_IK, FINGER, THUMB, freePlacement, freePose, holdPose, padOf, screenToStage,
  solveChain, stageToScreen, toLocal, toWorld, type Bends, type FingerName, type HandId, type Placement, type Pose, type Pt,
} from '../rig/HandRig.ts';

// Simulator: the glue. Owns the phone, the gesture engine and the three hands. Each frame:
// gesture time → fingertip targets → IK on each hand → contact detection → touch events into
// the phone. The phone only ever sees touches that the drawn fingers physically make.

export interface HandView { id: HandId; opacity: number; placement: Placement; pose: Pose }
export interface Manual { bends: Bends; wrist: number; thumbOn: boolean; thumbPos: number; thumbBend: number; touch: boolean }

const STEP = 1 / 60;
const TOUCH_Z = 0.04;
const REACH_ERR = 9;

export class Simulator {
  ctl = new PhoneController();
  engine = new GestureEngine(() => this.ctx());
  gesture: Gesture | null = null;
  playing = false;
  loop = false;
  speed = 1;
  frameId = 0;
  uiId = 0;

  handsOn = { R: true, L: false, F: false };
  manual: Manual = { bends: { index: 0.5, middle: 0.55, ring: 0.6, pinky: 0.6 }, wrist: 0, thumbOn: false, thumbPos: 0.5, thumbBend: 0.25, touch: false };
  mouseEff: Eff = 'R';
  warning = '';
  lastEvent = '';
  views: Record<HandId, HandView>;
  tips: Record<Eff, { p: Pt; err: number }> = { R: { p: { x: 0, y: 0 }, err: 0 }, L: { p: { x: 0, y: 0 }, err: 0 }, I: { p: { x: 0, y: 0 }, err: 0 }, T: { p: { x: 0, y: 0 }, err: 0 } };
  contact: Record<Eff, { on: boolean; p: Pt }> = { R: { on: false, p: { x: 0, y: 0 } }, L: { on: false, p: { x: 0, y: 0 } }, I: { on: false, p: { x: 0, y: 0 } }, T: { on: false, p: { x: 0, y: 0 } } };

  private live: { eff: Eff; x: number; y: number; down: boolean } | null = null;
  private thumbA: Record<'R' | 'L' | 'F', number[]> = { R: THUMB.rest.slice(), L: THUMB.rest.slice(), F: THUMB.rest.slice() };
  tz = 1; // free-thumb height (follows the index when the thumb is idle)
  private indexA = [0, 0, 0];
  private freeRot = 0;
  private opacity: Record<HandId, number> = { R: 1, L: 0, F: 0 };
  private loopTimer = 0;
  private fl = new Set<() => void>();
  private ul = new Set<() => void>();

  constructor() {
    const rest = holdPose(this.manual.bends);
    this.views = {
      R: { id: 'R', opacity: 1, placement: HOLD_R, pose: rest },
      L: { id: 'L', opacity: 0, placement: HOLD_L, pose: rest },
      F: { id: 'F', opacity: 0, placement: { x: 400, y: 1100, rot: 0, mirror: false }, pose: freePose(this.manual.bends) },
    };
    this.ctl.reset({});
  }

  // ── subscriptions ────────────────────────────────────────────────
  onFrame = (f: () => void) => { this.fl.add(f); return () => { this.fl.delete(f); }; };
  onUI = (f: () => void) => { this.ul.add(f); return () => { this.ul.delete(f); }; };
  private emitUI() { this.uiId++; this.ul.forEach((f) => f()); }

  // ── gesture context (live lookups into the phone UI) ────────────
  private ctx(): Ctx {
    flushSync(() => {}); // make sure the DOM reflects the latest phone state before measuring it
    const mid = { x: SW / 2, y: SH / 2 };
    return {
      at: (sel) => this.ctl.center(sel) ?? (console.warn('missing target', sel), mid),
      rect: (sel) => this.ctl.rectOf(sel) ?? { x: 0, y: 0, w: SW, h: SH },
      char: (i) => this.ctl.charPoint(i) ?? mid,
      key: (ch) => keyCenter(ch),
    };
  }

  // ── transport ────────────────────────────────────────────────────
  select(g: Gesture, autoplay = true) {
    this.live = null;
    this.gesture = g;
    this.handsOn = { R: !!g.hands.R, L: !!g.hands.L, F: !!g.hands.F };
    this.manual.thumbOn = false;
    this.rewind();
    if (autoplay) this.play();
    else this.emitUI();
  }
  /** Reset phone + hands to the gesture's starting state (not playing). */
  private rewind() {
    this.playing = false;
    this.engine.stop();
    this.engine.resetState();
    this.releaseAll();
    this.warning = '';
    flushSync(() => this.ctl.reset(this.gesture?.scenario ?? {}));
    const sc = this.gesture?.scenario.scroll;
    if (sc) { const el = this.ctl.root?.querySelector('[data-scroll]') as HTMLElement | null; if (el) el.scrollTop = sc; }
    this.thumbA = { R: THUMB.rest.slice(), L: THUMB.rest.slice(), F: THUMB.rest.slice() };
    this.indexA = [0, 0, 0];
    this.freeRot = 0;
    this.solveAll();
    this.tickFrame();
  }
  play() {
    if (!this.gesture) return;
    this.live = null;
    this.manual.thumbOn = false;
    if (this.engine.done || this.engine.step < 0) {
      this.rewind();
      this.engine.start(this.gesture);
    }
    this.playing = true;
    this.emitUI();
  }
  pause() { this.playing = false; this.emitUI(); }
  toggle() { if (this.playing) this.pause(); else this.play(); }
  replay() { if (!this.gesture) return; this.rewind(); this.engine.start(this.gesture); this.playing = true; this.emitUI(); }
  reset() { window.clearTimeout(this.loopTimer); this.live = null; this.manual.thumbOn = false; this.rewind(); this.emitUI(); }
  setSpeed(v: number) { this.speed = v; this.emitUI(); }
  setLoop(v: boolean) { this.loop = v; this.emitUI(); }
  setHands(h: Partial<typeof this.handsOn>) { this.handsOn = { ...this.handsOn, ...h }; this.emitUI(); }

  // ── manual controls ─────────────────────────────────────────────
  setBend(f: FingerName, v: number) { this.manual.bends[f] = v; this.emitUI(); }
  setWrist(v: number) { this.manual.wrist = v; this.emitUI(); }
  setThumb(patch: Partial<Pick<Manual, 'thumbPos' | 'thumbBend' | 'touch'>>) {
    if (this.playing) this.pause();
    Object.assign(this.manual, patch, { thumbOn: true });
    this.handsOn.R = true;
    this.emitUI();
  }
  releaseThumb() { this.manual.thumbOn = false; this.manual.touch = false; this.emitUI(); }

  /** Mouse/touch on the glass drives a finger physically (it must reach the point). */
  pointer(phase: 'down' | 'move' | 'up', x: number, y: number) {
    if (phase === 'down') {
      if (this.playing) this.pause();
      this.engine.stop();
      this.manual.thumbOn = false;
      const eff = this.mouseEff;
      if (eff === 'I' || eff === 'T') this.handsOn.F = true; else this.handsOn[eff] = true;
      this.live = { eff, x, y, down: true };
      this.emitUI();
    } else if (this.live) {
      this.live.x = x; this.live.y = y;
      if (phase === 'up') this.live.down = false;
    }
  }
  setMouseEff(e: Eff) { this.mouseEff = e; this.emitUI(); }

  // ── frame loop ──────────────────────────────────────────────────
  tick(dtWall: number) {
    const dt = Math.min(dtWall, 0.05);
    const k = this.playing ? this.speed : 1;
    const total = dt * k;
    const n = Math.max(1, Math.ceil(total / STEP / 1.0001));
    const h = total / n;
    const frozen = !!this.gesture && !this.playing && !this.engine.done && this.engine.step >= 0;
    for (let i = 0; i < n; i++) {
      flushSync(() => {});
      if (this.playing && this.gesture) {
        this.engine.update(h);
        if (this.engine.done) { this.playing = false; this.onFinished(); }
      }
      if (!frozen) this.ctl.advance(h * 1000);
      this.driveEffectors(h);
      this.solveAll();
      this.updateContacts();
    }
    this.fade(dt);
    this.tickFrame();
  }

  private onFinished() {
    this.emitUI();
    if (this.loop && this.gesture) {
      window.clearTimeout(this.loopTimer);
      this.loopTimer = window.setTimeout(() => { if (this.loop && this.gesture && !this.playing) this.replay(); }, 700);
    }
  }

  private driveEffectors(h: number) {
    const st = this.engine.state;
    if (this.live) {
      const l = this.live, s = st[l.eff];
      const a = 1 - Math.exp(-h * 18);
      s.x += (l.x - s.x) * a; s.y += (l.y - s.y) * a;
      s.z += ((l.down ? 0 : 1) - s.z) * (1 - Math.exp(-h * 14));
      if (!l.down && s.z > 0.97) this.live = null;
      return;
    }
    const idle = !this.gesture || this.engine.done || this.engine.step < 0;
    if (idle && !this.manual.thumbOn) {
      for (const e of EFFS) {
        const r = REST[e], s = st[e];
        const a = 1 - Math.exp(-h * 5);
        s.x += (r.x - s.x) * a; s.y += (r.y - s.y) * a; s.z += (r.z - s.z) * a;
      }
    }
  }

  private fade(dt: number) {
    (['R', 'L', 'F'] as HandId[]).forEach((id) => {
      const target = this.handsOn[id] ? 1 : 0;
      this.opacity[id] += (target - this.opacity[id]) * (1 - Math.exp(-dt * 9));
      if (Math.abs(target - this.opacity[id]) < 0.01) this.opacity[id] = target;
    });
  }

  // ── IK ───────────────────────────────────────────────────────────
  private solveAll() {
    const st = this.engine.state;
    const m = this.manual;
    // holders
    for (const side of ['R', 'L'] as const) {
      const base = side === 'R' ? HOLD_R : HOLD_L;
      const pl: Placement = { ...base, rot: base.rot + m.wrist * (base.mirror ? -1 : 1) };
      let a: number[];
      if (side === 'R' && m.thumbOn) {
        a = [THUMB.min[0] + (THUMB.max[0] - THUMB.min[0]) * m.thumbPos, -85 * m.thumbBend, -80 * m.thumbBend];
        const pad = toWorld(pl, padOf(THUMB, a));
        const s = stageToScreen(pad);
        st.R.x = s.x; st.R.y = s.y; st.R.z = m.touch ? 0 : 1;
        this.tips.R = { p: s, err: 0 };
      } else {
        const tgt = toLocal(pl, screenToStage(st[side]));
        a = solveChain(THUMB, this.thumbA[side], tgt);
        const pad = toWorld(pl, padOf(THUMB, a));
        this.tips[side] = { p: stageToScreen(pad), err: Math.hypot(pad.x - screenToStage(st[side]).x, pad.y - screenToStage(st[side]).y) };
      }
      this.thumbA[side] = a;
      this.views[side] = { id: side, opacity: this.opacity[side], placement: pl, pose: holdPose(m.bends, a) };
    }
    // free hand: index + thumb pads
    const iS = screenToStage(st.I);
    let tS = screenToStage(st.T);
    const tFollow = Math.hypot(st.T.x - REST.T.x, st.T.y - REST.T.y) < 1 && Math.abs(st.T.z - 1) < 1e-3;
    this.tz = tFollow ? st.I.z : st.T.z;
    if (tFollow) tS = { x: iS.x + FREE_NAT_VEC.x, y: iS.y + FREE_NAT_VEC.y };
    const fp = freePlacement(iS, tS, this.freeRot, tFollow);
    this.freeRot = fp.rot;
    const pl: Placement = { ...fp, rot: fp.rot + m.wrist };
    const ia = solveChain(FINGER.index, this.indexA, toLocal(pl, iS), INDEX_IK);
    const ta = solveChain(THUMB, this.thumbA.F, toLocal(pl, tS));
    this.indexA = ia; this.thumbA.F = ta;
    const ip = toWorld(pl, padOf(FINGER.index, ia)), tp = toWorld(pl, padOf(THUMB, ta));
    this.tips.I = { p: stageToScreen(ip), err: Math.hypot(ip.x - iS.x, ip.y - iS.y) };
    this.tips.T = { p: stageToScreen(tp), err: tFollow ? 0 : Math.hypot(tp.x - tS.x, tp.y - tS.y) };
    const bends = { ...m.bends } as Bends;
    for (const f of FINGERS) bends[f] = Math.max(0.85, bends[f]);
    this.views.F = { id: 'F', opacity: this.opacity.F, placement: pl, pose: freePose(bends, ta, ia) };
  }

  // ── contacts → touch events ─────────────────────────────────────
  private visible(e: Eff) { return e === 'R' ? this.handsOn.R : e === 'L' ? this.handsOn.L : this.handsOn.F; }
  private updateContacts() {
    const st = this.engine.state;
    let warn = '';
    for (const e of EFFS) {
      const c = this.contact[e];
      const tip = this.tips[e];
      const inside = tip.p.x > -14 && tip.p.x < SW + 14 && tip.p.y > -14 && tip.p.y < SH + 14;
      const reached = tip.err < REACH_ERR;
      const want = this.visible(e) && st[e].z <= TOUCH_Z && inside && reached;
      if (this.visible(e) && st[e].z < 0.1 && inside && !reached) warn = `${NAMES[e]} cannot reach that point (${Math.round(tip.err)} px short) — no touch registered`;
      if (want && !c.on) { c.on = true; c.p = { ...tip.p }; this.ctl.touch(e, 'down', c.p.x, c.p.y); this.lastEvent = `${NAMES[e]} down (${Math.round(c.p.x)}, ${Math.round(c.p.y)})`; }
      else if (want && c.on) {
        if (Math.hypot(tip.p.x - c.p.x, tip.p.y - c.p.y) > 0.05) { c.p = { ...tip.p }; this.ctl.touch(e, 'move', c.p.x, c.p.y); }
      } else if (!want && c.on) { c.on = false; this.ctl.touch(e, 'up', c.p.x, c.p.y); this.lastEvent = `${NAMES[e]} up`; }
    }
    this.warning = warn;
  }
  private releaseAll() {
    for (const e of EFFS) { if (this.contact[e].on) { this.contact[e].on = false; } }
  }

  private tickFrame() { this.frameId++; this.fl.forEach((f) => f()); }

  get touching() { return EFFS.filter((e) => this.contact[e].on).map((e) => NAMES[e]); }
}

const NAMES: Record<Eff, string> = { R: 'right thumb', L: 'left thumb', I: 'index finger', T: 'free thumb' };
export type { EState };
