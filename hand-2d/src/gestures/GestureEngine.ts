import { StepBuilder, sampleTrack } from './compile.ts';
import { EFFS, REST, type Ctx, type EState, type Eff, type Gesture, type Tracks } from './types.ts';

// GestureEngine: runs a Gesture (a list of steps) on virtual time. Steps are compiled lazily
// when they start, so targets can be looked up on the live phone UI (e.g. the Copy button that
// only exists after a long-press). After the last step every finger returns to its rest pose.

const SETTLE = 0.22; // let UI animations / timers finish between steps

export class GestureEngine {
  gesture: Gesture | null = null;
  state: Record<Eff, EState> = { R: { ...REST.R }, L: { ...REST.L }, I: { ...REST.I }, T: { ...REST.T } };
  step = -1; // -1 idle, steps.length = returning to rest
  stepT = 0;
  private tracks: Tracks = {};
  private from: Record<Eff, EState> = { ...this.state };
  private dur = 0;
  done = true;
  elapsed = 0;

  constructor(private ctx: () => Ctx) {}

  get total() { return (this.gesture?.steps.length ?? 0) + 1; }
  get label() {
    const g = this.gesture;
    if (!g || this.step < 0) return '';
    return this.step < g.steps.length ? g.steps[this.step].label : 'Return to rest';
  }
  /** 0..1 over steps, with progress inside the running step. */
  get progress() {
    if (!this.gesture || this.step < 0) return 0;
    if (this.done) return 1;
    const within = this.dur > 0 ? Math.min(1, this.stepT / (this.dur + SETTLE)) : 0;
    return Math.min(1, (this.step + within) / this.total);
  }

  start(g: Gesture) {
    this.gesture = g;
    this.done = false;
    this.elapsed = 0;
    this.state = { R: { ...REST.R }, L: { ...REST.L }, I: { ...REST.I }, T: { ...REST.T } };
    this.begin(0);
  }
  stop() { this.gesture = null; this.done = true; this.step = -1; this.tracks = {}; }
  resetState() { this.state = { R: { ...REST.R }, L: { ...REST.L }, I: { ...REST.I }, T: { ...REST.T } }; }

  private begin(i: number) {
    const g = this.gesture!;
    this.step = i;
    this.stepT = 0;
    this.from = { R: { ...this.state.R }, L: { ...this.state.L }, I: { ...this.state.I }, T: { ...this.state.T } };
    const b = new StepBuilder(this.state);
    if (i < g.steps.length) g.steps[i].run(b, this.ctx());
    else b.rest(REST, EFFS.filter((e) => this.moved(e)));
    this.tracks = b.tracks();
    this.dur = b.end;
  }
  private moved(e: Eff) {
    const r = REST[e], s = this.state[e];
    return Math.hypot(r.x - s.x, r.y - s.y) > 1 || Math.abs(r.z - s.z) > 0.01;
  }

  /** Advance by dt seconds of gesture time. Updates `state` (effector targets). */
  update(dt: number) {
    if (this.done || !this.gesture) return;
    this.elapsed += dt;
    this.stepT += dt;
    for (const e of EFFS) {
      const keys = this.tracks[e];
      if (keys) this.state[e] = sampleTrack(keys, Math.min(this.stepT, this.dur), this.from[e]);
    }
    if (this.stepT >= this.dur + SETTLE) {
      if (this.step >= this.gesture.steps.length) { this.done = true; return; }
      this.begin(this.step + 1);
    }
  }
}
