import { DEFAULT_SLOTS, NOTE_DEFAULT, PHOTO_COUNT, SH, SW, slotAt, type AppId } from './layout.ts';
import type { Pt } from '../rig/HandRig.ts';

// PhoneController: the phone's "OS". It receives raw touch down/move/up (from the simulated
// fingers or the mouse), recognises taps / long-press / scroll / swipe / pinch / edge gestures,
// and mutates UI state that PhoneScreen renders. Time is virtual (advance(dtMs)) so playback
// speed and pause affect UI timing (long-press, double-tap, inertia) exactly like the hand.

export interface Scenario {
  app?: AppId | null;
  recent?: AppId[];
  page?: number;
  viewer?: { i: number; scale?: number } | null;
  notes?: { text?: string; caret?: number; focus?: boolean; clip?: string };
  call?: 'incoming' | 'active';
  music?: { playing: boolean };
  scroll?: number;
  panel?: boolean;
}

export interface Viewer { i: number; scale: number; rot: number; tx: number; ty: number; dx: number }
export interface NotesState { text: string; caret: number; sel: [number, number] | null; menu: boolean; clip: string; focus: boolean }
export interface PhoneState {
  app: AppId | null;
  recent: AppId[];
  page: number;
  pageDx: number;
  slots: (AppId | null)[];
  drag: { slot: number; app: AppId; x: number; y: number } | null;
  popover: { slot: number; app: AppId } | null;
  viewer: Viewer | null;
  notes: NotesState;
  likes: number[];
  panel: number;
  switcher: boolean;
  call: 'none' | 'incoming' | 'active';
  callName: string;
  callT: number;
  music: { playing: boolean; pos: number; track: number };
  camera: { shots: number[]; flash: number };
  backP: number;
  homeP: number;
  dragging: boolean;
  touches: { id: string; x: number; y: number }[];
  toast: string;
  log: string[];
  showTouches: boolean;
}

interface Sample { t: number; x: number; y: number }
interface TouchRec {
  id: string; x0: number; y0: number; x: number; y: number; t0: number;
  el: Element | null; moved: boolean; mode: string; scroller?: HTMLElement; samples: Sample[];
  longFired: boolean; pressed?: Element | null; lastMoveT: number; handle?: 'start' | 'end';
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const WORD = /[\p{L}\p{N}'’-]/u;

function baseState(): PhoneState {
  return {
    app: null, recent: [], page: 0, pageDx: 0, slots: DEFAULT_SLOTS.slice(), drag: null, popover: null, viewer: null,
    notes: { text: NOTE_DEFAULT, caret: NOTE_DEFAULT.length, sel: null, menu: false, clip: '', focus: false },
    likes: [], panel: 0, switcher: false, call: 'none', callName: 'Alex Rivera', callT: 0,
    music: { playing: false, pos: 0, track: 0 }, camera: { shots: [], flash: 0 },
    backP: 0, homeP: 0, dragging: false, touches: [], toast: '', log: [], showTouches: true,
  };
}

export class PhoneController {
  state: PhoneState = baseState();
  root: HTMLElement | null = null;
  now = 0;
  private listeners = new Set<() => void>();
  private touches = new Map<string, TouchRec>();
  private timers: { at: number; fn: () => void }[] = [];
  private fling: { el: HTMLElement; v: number } | null = null;
  private lastTap = { t: -1e9, x: 0, y: 0, n: 0 };
  private pinch: { d0: number; a0: number; c0: Pt; v0: Viewer } | null = null;
  private toastAt = 0;

  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  set(patch: Partial<PhoneState>) { this.state = { ...this.state, ...patch }; this.listeners.forEach((l) => l()); }
  private log(msg: string) { this.set({ log: [`${(this.now / 1000).toFixed(1)}s  ${msg}`, ...this.state.log].slice(0, 40) }); }
  toast(msg: string) { this.toastAt = this.now; this.set({ toast: msg }); }

  reset(scn: Scenario = {}) {
    const keepTouches = this.state.showTouches;
    this.touches.clear(); this.timers = []; this.fling = null; this.pinch = null;
    this.lastTap = { t: -1e9, x: 0, y: 0, n: 0 };
    const s = baseState();
    s.showTouches = keepTouches;
    if (scn.app !== undefined) { s.app = scn.app; if (scn.app) s.recent = [scn.app]; }
    if (scn.recent) s.recent = scn.recent;
    if (scn.page) s.page = scn.page;
    if (scn.viewer) { s.app = 'gallery'; s.recent = ['gallery']; s.viewer = { i: scn.viewer.i, scale: scn.viewer.scale ?? 1, rot: 0, tx: 0, ty: 0, dx: 0 }; }
    if (scn.notes) {
      const text = scn.notes.text ?? NOTE_DEFAULT;
      s.app = 'notes'; s.recent = ['notes'];
      s.notes = { text, caret: scn.notes.caret ?? text.length, sel: null, menu: false, clip: scn.notes.clip ?? '', focus: scn.notes.focus ?? true };
    }
    if (scn.call) { s.call = scn.call; s.callT = 0; }
    if (scn.music) { s.app = 'music'; s.recent = ['music']; s.music.playing = scn.music.playing; }
    if (scn.panel) s.panel = 1;
    this.now = 0;
    this.state = s;
    this.listeners.forEach((l) => l());
  }

  // ── time ─────────────────────────────────────────────────────────
  advance(dtMs: number) {
    this.now += dtMs;
    const due = this.timers.filter((t) => t.at <= this.now);
    if (due.length) { this.timers = this.timers.filter((t) => t.at > this.now); due.forEach((t) => t.fn()); }
    let dirty = false;
    const patch: Partial<PhoneState> = {};
    if (this.fling) {
      const f = this.fling;
      const before = f.el.scrollTop;
      f.el.scrollTop -= f.v * dtMs;
      f.v *= Math.exp(-dtMs / 330);
      if (Math.abs(f.v) < 0.02 || f.el.scrollTop === before) this.fling = null;
    }
    if (this.state.music.playing) { patch.music = { ...this.state.music, pos: (this.state.music.pos + dtMs / 1000 / 214) % 1 }; dirty = true; }
    if (this.state.call === 'active') { patch.callT = this.state.callT + dtMs / 1000; dirty = true; }
    if (this.state.camera.flash > 0) { patch.camera = { ...this.state.camera, flash: Math.max(0, this.state.camera.flash - dtMs / 260) }; dirty = true; }
    if (this.state.toast && this.now - this.toastAt > 1600) { patch.toast = ''; dirty = true; }
    if (dirty) this.set(patch);
  }
  private after(ms: number, fn: () => void) { this.timers.push({ at: this.now + ms, fn }); }

  // ── geometry helpers (screen px ↔ client px) ────────────────────
  private rect() { return this.root!.getBoundingClientRect(); }
  private toClient(p: Pt): Pt { const r = this.rect(); return { x: r.left + (p.x * r.width) / SW, y: r.top + (p.y * r.height) / SH }; }
  toScreen(cx: number, cy: number): Pt { const r = this.rect(); return { x: ((cx - r.left) * SW) / r.width, y: ((cy - r.top) * SH) / r.height }; }
  elementAt(p: Pt): Element | null {
    if (!this.root) return null;
    const c = this.toClient(p);
    return document.elementFromPoint(c.x, c.y);
  }
  center(sel: string): Pt | null {
    const el = this.root?.querySelector(sel);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return this.toScreen(r.left + r.width / 2, r.top + r.height / 2);
  }
  rectOf(sel: string) {
    const el = this.root?.querySelector(sel);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const a = this.toScreen(r.left, r.top), b = this.toScreen(r.right, r.bottom);
    return { x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y };
  }
  /** Centre of character i in the note text (screen px). */
  charPoint(i: number): Pt | null {
    const spans = Array.from(this.root?.querySelectorAll('[data-text] [data-off]') ?? []) as HTMLElement[];
    for (const s of spans) {
      const off = Number(s.dataset.off);
      const len = s.textContent?.length ?? 0;
      if (i >= off && i < off + len && s.firstChild) {
        const r = document.createRange();
        r.setStart(s.firstChild, i - off); r.setEnd(s.firstChild, i - off + 1);
        const b = r.getBoundingClientRect();
        return this.toScreen(b.left + b.width / 2, b.top + b.height / 2);
      }
    }
    return null;
  }
  /** Text index under a screen point, or -1 when the point is not over note text (e.g. over a handle). */
  private caretAt(p: Pt): number {
    const c = this.toClient(p);
    const doc = document as unknown as {
      caretRangeFromPoint?: (x: number, y: number) => Range | null;
      caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
    };
    let node: Node | null = null, off = 0;
    if (doc.caretRangeFromPoint) { const r = doc.caretRangeFromPoint(c.x, c.y); if (r) { node = r.startContainer; off = r.startOffset; } }
    else if (doc.caretPositionFromPoint) { const r = doc.caretPositionFromPoint(c.x, c.y); if (r) { node = r.offsetNode; off = r.offset; } }
    const len = this.state.notes.text.length;
    if (node && node.nodeType === 3) {
      const base = Number((node.parentElement as HTMLElement | null)?.dataset.off ?? NaN);
      if (!Number.isNaN(base)) return clamp(base + off, 0, len);
    }
    return -1;
  }
  private caretIndex(p: Pt): number {
    const i = this.caretAt(p);
    return i < 0 ? this.state.notes.text.length : i;
  }

  // ── touch input ──────────────────────────────────────────────────
  touch(id: string, phase: 'down' | 'move' | 'up', x: number, y: number) {
    if (phase === 'down') this.down(id, x, y);
    else if (phase === 'move') this.move(id, x, y);
    else this.up(id, x, y);
    this.set({ touches: [...this.touches.values()].map((t) => ({ id: t.id, x: t.x, y: t.y })) });
  }

  private down(id: string, x: number, y: number) {
    this.fling = null;
    const el = this.elementAt({ x, y });
    const rec: TouchRec = { id, x0: x, y0: y, x, y, t0: this.now, el, moved: false, mode: '', samples: [{ t: this.now, x, y }], longFired: false, lastMoveT: this.now };
    this.touches.set(id, rec);
    const tap = el?.closest('[data-tap]') ?? null;
    if (tap) { tap.classList.add('pressed'); rec.pressed = tap; }
    const longEl = el?.closest('[data-long]') as HTMLElement | null;
    if (longEl && this.touches.size === 1) this.after(500, () => this.longPress(rec, longEl));
    if (el?.closest('[data-handle]')) rec.handle = (el.closest('[data-handle]') as HTMLElement).dataset.handle as 'start' | 'end';
    if (this.touches.size === 2 && this.state.viewer) {
      const [a, b] = [...this.touches.values()];
      this.pinch = { d0: Math.hypot(b.x - a.x, b.y - a.y) || 1, a0: Math.atan2(b.y - a.y, b.x - a.x), c0: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, v0: { ...this.state.viewer } };
      this.touches.forEach((t) => { t.mode = 'pinch'; t.moved = true; this.unpress(t); });
      this.log('pinch start');
    }
  }

  private unpress(t: TouchRec) { t.pressed?.classList.remove('pressed'); t.pressed = null; }

  private longPress(rec: TouchRec, el: HTMLElement) {
    if (this.touches.get(rec.id) !== rec || rec.moved || rec.longFired) return;
    rec.longFired = true;
    this.unpress(rec);
    const kind = el.dataset.long!;
    if (kind.startsWith('icon:')) {
      const slot = Number(kind.slice(5));
      const app = this.state.slots[slot]!;
      rec.mode = 'drag';
      this.set({ drag: { slot, app, x: rec.x, y: rec.y }, popover: { slot, app } });
      this.log(`long press on ${app} icon`);
    } else if (kind === 'text') {
      const idx = this.caretIndex({ x: rec.x, y: rec.y });
      this.selectWord(idx);
      this.log('long press: select word');
    } else if (kind.startsWith('card:')) {
      this.toast('Saved to favourites');
      this.log('long press on card');
    }
  }

  private move(id: string, x: number, y: number) {
    const t = this.touches.get(id);
    if (!t) return;
    const dx = x - t.x, dy = y - t.y;
    t.x = x; t.y = y;
    t.samples.push({ t: this.now, x, y });
    if (t.samples.length > 8) t.samples.shift();
    if (dx || dy) t.lastMoveT = this.now;
    if (t.mode === 'pinch') return this.updatePinch();
    if (!t.moved && Math.hypot(x - t.x0, y - t.y0) > 8) {
      t.moved = true;
      this.unpress(t);
      this.classify(t);
    }
    if (!t.moved) return;
    this.apply(t, dx, dy);
  }

  private classify(t: TouchRec) {
    if (t.mode === 'drag') { this.set({ popover: null }); return; }
    const dx = t.x - t.x0, dy = t.y - t.y0;
    const s = this.state;
    if (t.handle) { t.mode = 'handle'; return; }
    if (s.call !== 'none') { t.mode = 'none'; return; }
    if (s.panel > 0.5 && dy < 0) { t.mode = 'panelClose'; this.set({ dragging: true }); return; }
    if (t.x0 < 22 && dx > 0 && Math.abs(dx) > Math.abs(dy)) { t.mode = 'edgeL'; this.set({ dragging: true }); return; }
    if (t.y0 > SH - 34 && dy < 0) { t.mode = 'edgeB'; this.set({ dragging: true }); return; }
    if (t.y0 < 28 && dy > 0 && s.panel < 0.5) { t.mode = 'edgeT'; this.set({ dragging: true }); return; }
    if (s.switcher) { t.mode = 'none'; return; }
    if (s.viewer) { t.mode = 'viewer'; this.set({ dragging: true }); return; }
    const horizontal = Math.abs(dx) > Math.abs(dy);
    if (horizontal) {
      if (t.el?.closest('[data-pager=home]')) { t.mode = 'pager'; this.set({ dragging: true }); return; }
      t.mode = 'none';
      return;
    }
    const sc = t.el?.closest('[data-scroll]') as HTMLElement | null;
    if (sc) { t.mode = 'scroll'; t.scroller = sc; return; }
    t.mode = 'none';
  }

  private apply(t: TouchRec, dx: number, dy: number) {
    const s = this.state;
    switch (t.mode) {
      case 'scroll': t.scroller!.scrollTop -= dy; break;
      case 'pager': this.set({ pageDx: clamp(s.pageDx + dx, -SW, SW) }); break;
      case 'viewer': {
        const v = s.viewer!;
        if (v.scale > 1.02) this.set({ viewer: { ...v, tx: v.tx + dx, ty: v.ty + dy } });
        else this.set({ viewer: { ...v, dx: v.dx + dx } });
        break;
      }
      case 'edgeL': this.set({ backP: clamp((t.x - t.x0) / 200, 0, 1) }); break;
      case 'edgeB': this.set({ homeP: clamp((t.y0 - t.y) / 320, 0, 1) }); break;
      case 'edgeT': this.set({ panel: clamp((t.y - t.y0) / 420, 0, 1) }); break;
      case 'panelClose': this.set({ panel: clamp(1 + (t.y - t.y0) / 420, 0, 1) }); break;
      case 'drag': this.set({ drag: s.drag ? { ...s.drag, x: t.x, y: t.y } : null }); break;
      case 'handle': {
        const n = s.notes;
        if (!n.sel) break;
        const idx = this.caretAt({ x: t.x, y: t.y - 18 });
        if (idx < 0) break;
        const [a, b] = n.sel;
        const next: [number, number] = t.handle === 'end' ? [a, Math.max(a + 1, idx)] : [Math.min(idx, b - 1), b];
        this.set({ notes: { ...n, sel: next, caret: next[1], menu: false } });
        break;
      }
    }
  }

  private updatePinch() {
    const p = this.pinch;
    if (!p || this.touches.size < 2 || !this.state.viewer) return;
    const [a, b] = [...this.touches.values()];
    const d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const ang = Math.atan2(b.y - a.y, b.x - a.x);
    const c = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const v: Viewer = { ...this.state.viewer, scale: clamp(p.v0.scale * (d / p.d0), 0.5, 6), rot: p.v0.rot + ((ang - p.a0) * 180) / Math.PI, tx: p.v0.tx + c.x - p.c0.x, ty: p.v0.ty + c.y - p.c0.y };
    this.set({ viewer: v, dragging: true });
  }

  private up(id: string, x: number, y: number) {
    const t = this.touches.get(id);
    if (!t) return;
    t.x = x; t.y = y;
    this.unpress(t);
    this.touches.delete(id);
    const s = this.state;
    if (t.mode === 'pinch') {
      if (this.pinch) {
        const v = s.viewer!;
        this.pinch = null;
        this.log(`pinch end: scale ${v.scale.toFixed(2)}, rotation ${Math.round(v.rot)}°`);
        this.set({ dragging: false, viewer: v.scale < 1 ? { ...v, scale: 1, tx: 0, ty: 0 } : v });
        this.touches.forEach((o) => { o.mode = 'none'; o.moved = true; });
      }
      return;
    }
    if (!t.moved) {
      if (!t.longFired) this.tap(t);
      if (t.longFired && s.drag) this.set({ drag: null });
      return;
    }
    const v = this.velocity(t);
    switch (t.mode) {
      case 'scroll':
        if (Math.abs(v.y) > 0.12) this.fling = { el: t.scroller!, v: clamp(v.y, -4, 4) };
        this.log(`scroll ${v.y > 0.12 || v.y < -0.12 ? 'fling' : 'drag'} → ${Math.round(t.scroller!.scrollTop)}px`);
        break;
      case 'pager': {
        const dx = t.x - t.x0;
        let page = s.page;
        if (dx < -70 || v.x < -0.5) page = 1; else if (dx > 70 || v.x > 0.5) page = 0;
        this.set({ page, pageDx: 0, dragging: false });
        this.log(`home page ${page + 1}`);
        break;
      }
      case 'viewer': {
        const vw = s.viewer!;
        let i = vw.i;
        if (vw.scale <= 1.02) {
          if (vw.dx < -70 || v.x < -0.5) i = Math.min(PHOTO_COUNT - 1, i + 1);
          else if (vw.dx > 70 || v.x > 0.5) i = Math.max(0, i - 1);
        }
        this.set({ viewer: { ...vw, i, dx: 0 }, dragging: false });
        if (i !== vw.i) this.log(`photo ${i + 1}`);
        break;
      }
      case 'edgeL':
        this.set({ backP: 0, dragging: false });
        if (t.x - t.x0 > 70) this.back();
        break;
      case 'edgeB': {
        this.set({ homeP: 0, dragging: false });
        if (t.y0 - t.y > 70) {
          const still = this.now - t.lastMoveT > 220;
          if (still) { this.set({ switcher: true, panel: 0 }); this.log('app switcher'); } else this.goHome();
        }
        break;
      }
      case 'edgeT': {
        const open = s.panel > 0.35 || v.y > 0.6;
        this.set({ panel: open ? 1 : 0, dragging: false });
        if (open) this.log('notifications');
        break;
      }
      case 'panelClose': this.set({ panel: s.panel < 0.7 ? 0 : 1, dragging: false }); break;
      case 'drag': this.drop(); break;
      case 'handle': this.set({ notes: { ...s.notes, menu: true } }); break;
    }
  }

  private velocity(t: TouchRec) {
    const last = t.samples[t.samples.length - 1];
    const old = t.samples.find((p) => last.t - p.t <= 100) ?? last;
    const dt = Math.max(1, last.t - old.t);
    if (this.now - last.t > 90) return { x: 0, y: 0 };
    return { x: (last.x - old.x) / dt, y: (last.y - old.y) / dt };
  }

  private drop() {
    const d = this.state.drag;
    if (!d) return;
    const slots = this.state.slots.slice();
    const to = slotAt({ x: d.x, y: d.y });
    const other = slots[to];
    slots[to] = d.app;
    slots[d.slot] = to === d.slot ? d.app : other;
    this.set({ slots, drag: null, popover: null, dragging: false });
    this.log(`moved ${d.app} to slot ${to + 1}`);
  }

  // ── navigation ───────────────────────────────────────────────────
  open(app: AppId) {
    const recent = [app, ...this.state.recent.filter((a) => a !== app)].slice(0, 4);
    const notes = app === 'notes' ? { ...this.state.notes, focus: true } : this.state.notes;
    this.set({ app, recent, switcher: false, panel: 0, popover: null, viewer: null, notes });
    this.log(`open ${app}`);
  }
  goHome() { this.set({ app: null, viewer: null, switcher: false, panel: 0, popover: null, homeP: 0 }); this.log('home'); }
  back() {
    const s = this.state;
    if (s.viewer) { this.set({ viewer: null }); this.log('back: close photo'); }
    else if (s.app) { this.set({ app: null }); this.log('back: home'); }
  }

  // ── taps ─────────────────────────────────────────────────────────
  private tap(t: TouchRec) {
    const n = this.now - this.lastTap.t < 330 && Math.hypot(t.x - this.lastTap.x, t.y - this.lastTap.y) < 36 ? this.lastTap.n + 1 : 1;
    this.lastTap = { t: this.now, x: t.x, y: t.y, n };
    const el = this.elementAt({ x: t.x, y: t.y }) ?? t.el;
    const s = this.state;
    if (s.popover && !el?.closest('[data-pop]')) this.set({ popover: null });
    if (s.notes.menu && !el?.closest('[data-tap^="menu:"]') && !el?.closest('[data-text]')) this.set({ notes: { ...this.state.notes, menu: false } });
    const dt = el?.closest('[data-dtap]') as HTMLElement | null;
    if (dt && n >= 2) return this.act(dt.dataset.dtap!, t, n);
    const text = el?.closest('[data-text]');
    if (text) return this.tapText({ x: t.x, y: t.y }, n);
    const tp = el?.closest('[data-tap]') as HTMLElement | null;
    if (tp) return this.act(tp.dataset.tap!, t, n);
    if (s.switcher) { this.set({ switcher: false }); return; }
    if (s.notes.focus && s.app === 'notes' && el?.closest('[data-notes-bg]')) this.log('tap');
  }

  private act(a: string, t: TouchRec, n: number) {
    const s = this.state;
    const [k, v] = [a.split(':')[0], a.slice(a.indexOf(':') + 1)];
    switch (k) {
      case 'open': this.open(v as AppId); break;
      case 'switch': this.open(v as AppId); break;
      case 'home': this.goHome(); break;
      case 'back': this.back(); break;
      case 'viewer': this.set({ viewer: { i: Number(v), scale: 1, rot: 0, tx: 0, ty: 0, dx: 0 } }); this.log(`open photo ${Number(v) + 1}`); break;
      case 'viewer-close': this.set({ viewer: null }); break;
      case 'zoom': {
        const vw = s.viewer;
        if (vw) { this.set({ viewer: vw.scale > 1.1 ? { ...vw, scale: 1, tx: 0, ty: 0 } : { ...vw, scale: 2.4 } }); this.log('double-tap zoom'); }
        break;
      }
      case 'like': {
        const i = Number(v);
        const likes = s.likes.includes(i) ? s.likes.filter((x) => x !== i) : [...s.likes, i];
        this.set({ likes });
        this.log(`${n >= 2 ? 'double-tap ' : ''}like card ${i + 1}`);
        break;
      }
      case 'key': this.key(v); break;
      case 'kb-hide': this.set({ notes: { ...s.notes, focus: false, menu: false } }); break;
      case 'shutter': {
        const shots = [...s.camera.shots, s.camera.shots.length * 3 + 1];
        this.set({ camera: { shots, flash: 1 } });
        this.log(`photo captured (${shots.length})`);
        break;
      }
      case 'call': {
        if (v === 'answer') { this.set({ call: 'active', callT: 0 }); this.log('call answered'); }
        else { this.set({ call: 'none' }); this.toast('Call ended'); this.log('call ended'); }
        break;
      }
      case 'dial': this.set({ call: 'active', callName: v, callT: 0 }); this.log(`calling ${v}`); break;
      case 'music': {
        if (v === 'toggle') { this.set({ music: { ...s.music, playing: !s.music.playing } }); this.log(s.music.playing ? 'paused' : 'playing'); }
        else this.set({ music: { ...s.music, track: (s.music.track + 1) % 3, pos: 0 } });
        break;
      }
      case 'menu': this.menu(v); break;
      case 'pop': {
        const p = s.popover;
        this.set({ popover: null });
        if (p && v === 'open') this.open(p.app);
        else if (p) this.toast(`${p.app} icon: hold and drag to rearrange`);
        break;
      }
      case 'panel-close': this.set({ panel: 0 }); break;
      case 'noop': break;
    }
  }

  // ── text editing ────────────────────────────────────────────────
  private tapText(p: Pt, n: number) {
    const s = this.state.notes;
    const idx = this.caretIndex(p);
    if (n >= 3) { this.set({ notes: { ...s, sel: [0, s.text.length], caret: s.text.length, menu: true, focus: true } }); this.log('triple tap: select paragraph'); return; }
    if (n === 2) { this.selectWord(idx); this.log('double tap: select word'); return; }
    const cc = this.center('.caret');
    if (s.focus && !s.sel && (Math.abs(idx - s.caret) <= 1 || (cc && Math.hypot(cc.x - p.x, cc.y - p.y) < 22))) { this.set({ notes: { ...s, menu: !s.menu } }); return; }
    this.set({ notes: { ...s, caret: idx, sel: null, menu: false, focus: true } });
    this.log(`cursor at ${idx}`);
  }
  private selectWord(idx: number) {
    const s = this.state.notes;
    const t = s.text;
    let a = Math.min(idx, t.length), b = a;
    if (a >= t.length || !WORD.test(t[a])) a = Math.max(0, a - 1);
    while (a > 0 && WORD.test(t[a - 1])) a--;
    b = Math.max(a, idx >= t.length ? t.length : idx);
    while (b < t.length && WORD.test(t[b])) b++;
    if (b <= a) { this.set({ notes: { ...s, caret: idx, sel: null, focus: true } }); return; }
    this.set({ notes: { ...s, sel: [a, b], caret: b, menu: true, focus: true } });
  }
  private key(k: string) {
    const s = this.state.notes;
    const [a, b] = s.sel ?? [s.caret, s.caret];
    let text = s.text, caret = s.caret;
    if (k === 'back') {
      if (a !== b) { text = text.slice(0, a) + text.slice(b); caret = a; }
      else if (a > 0) { text = text.slice(0, a - 1) + text.slice(a); caret = a - 1; }
    } else {
      const ch = k === 'enter' ? '\n' : k;
      if (text.length < 500) { text = text.slice(0, a) + ch + text.slice(b); caret = a + ch.length; }
    }
    this.set({ notes: { ...s, text, caret, sel: null, menu: false } });
  }
  private menu(v: string) {
    const s = this.state.notes;
    const [a, b] = s.sel ?? [s.caret, s.caret];
    if (v === 'copy') { this.set({ notes: { ...s, clip: s.text.slice(a, b), menu: false } }); this.toast('Copied'); this.log(`copy "${s.text.slice(a, b)}"`); }
    else if (v === 'cut') { this.set({ notes: { ...s, clip: s.text.slice(a, b), text: s.text.slice(0, a) + s.text.slice(b), caret: a, sel: null, menu: false } }); this.log('cut'); }
    else if (v === 'paste') {
      const text = s.text.slice(0, a) + s.clip + s.text.slice(b);
      this.set({ notes: { ...s, text, caret: a + s.clip.length, sel: null, menu: false } });
      this.log(`paste "${s.clip}"`);
    } else if (v === 'selall') this.set({ notes: { ...s, sel: [0, s.text.length], caret: s.text.length, menu: true } });
  }

  // ── hardware-ish ───────────────────────────────────────────────
  setShowTouches(v: boolean) { this.set({ showTouches: v }); }
}
