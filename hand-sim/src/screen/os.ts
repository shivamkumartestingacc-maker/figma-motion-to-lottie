import { clamp, ease, fillRR, FONT, glyph, inRect, rr, text, type G, type Pt } from './draw.ts';
import { drawScene } from './scenes.ts';

// A small phone OS drawn into a canvas. Everything reacts to raw touch points (down/move/up):
// the 3D fingertips and the mouse feed the same recognizer, so screen and hand stay in sync.

export const W = 600;
export const H = 1280;

export type AppId = 'home' | 'browse' | 'photos' | 'notes' | 'camera' | 'music' | 'settings' | 'phone';
export type Axis = 'h' | 'v';
export interface Xform {
  scale: number;
  rot: number;
  dx: number;
  dy: number;
  c0: Pt;
}

/** Anything that can receive touch events: apps and system layers. */
export interface Layer {
  draw(g: G): void;
  update?(dt: number): void;
  down?(p: Pt): void;
  up?(p: Pt): void;
  tap?(p: Pt, count: number): void;
  longPress?(p: Pt): boolean;
  longDrag?(p: Pt): void;
  longDragEnd?(p: Pt): void;
  dragStart?(p: Pt, axis: Axis): boolean;
  drag?(dx: number, dy: number, p: Pt): void;
  dragEnd?(vx: number, vy: number): void;
  transformStart?(c: Pt): boolean;
  transform?(x: Xform): void;
  transformEnd?(): void;
}

export interface App extends Layer {
  id: AppId;
  title: string;
  icon: string;
  color: [string, string];
  dark?: boolean;
  back?(): boolean;
  reset?(): void;
}

export interface Photo {
  id: number;
  kind: 'scene' | 'capture' | 'shot';
  seed: number;
  canvas?: HTMLCanvasElement;
  fav?: boolean;
}

interface Ptr {
  id: string;
  x: number;
  y: number;
  x0: number;
  y0: number;
  t0: number;
  lt: number;
  vx: number;
  vy: number;
  sx: number;
  sy: number;
  st: number; // last time it moved more than a few px (for "hold" detection)
  moved: boolean;
}

type GestureKind = 'pending' | 'long' | 'drag' | 'back' | 'homebar' | 'pull' | 'transform' | 'ignore';

interface SheetItem {
  label: string;
  color?: string;
  icon?: string;
  action: () => void;
}

export class PhoneOS {
  g: G;
  now = 0;
  apps = {} as Record<AppId, App>;
  current: AppId = 'home';
  recents: AppId[] = [];
  anim: { kind: 'open' | 'close'; app: AppId; t: number; from: { x: number; y: number; w: number; h: number } } | null = null;
  photos: Photo[] = [];
  clipboard = '';
  volume = 0.45;
  brightness = 0.9;
  toggles = { wifi: true, bt: true, airplane: false, dnd: false, flashlight: false, rotation: true };
  screenOn = true;
  call: { phase: 'incoming' | 'active'; name: string; t0: number } | null = null;
  sheet: { title?: string; items: SheetItem[]; t: number } | null = null;
  overlay: 'none' | 'switcher' | 'notif' | 'control' = 'none';
  pull = 0; // 0..1 panel pulled
  switcherScroll = 0;
  switcherDrag: { app: AppId; dy: number } | null = null;
  homeProgress = 0;
  homeHeld = false;
  backProgress = 0;
  backSide = 1;
  toastMsg: { text: string; until: number } | null = null;
  volHudUntil = -1;
  flashUntil = -1;
  shot: { canvas: HTMLCanvasElement; t0: number } | null = null;
  showTouches = true;
  events: { t: number; text: string }[] = [];
  buttons = { power: false, volUp: false, volDown: false };
  private comboDone = false;
  private pointers = new Map<string, Ptr>();
  private gesture: { kind: GestureKind; target: Layer; id?: string; d0?: number; a0?: number; c0?: Pt } | null = null;
  private lastTap = { x: 0, y: 0, t: -1, count: 0 };
  private nextPhotoId = 1;
  onEvent?: (e: string) => void;

  constructor(public canvas: HTMLCanvasElement, registerApps: (os: PhoneOS) => App[]) {
    this.g = canvas.getContext('2d')!;
    for (const a of registerApps(this)) this.apps[a.id] = a;
    this.reset();
  }

  // ---------------------------------------------------------------- state
  reset() {
    this.now = 0;
    this.current = 'home';
    this.recents = [];
    this.anim = null;
    this.photos = [1, 2, 3, 4, 5, 6].map((s) => ({ id: this.nextPhotoId++, kind: 'scene' as const, seed: s }));
    this.clipboard = '';
    this.volume = 0.45;
    this.toggles = { wifi: true, bt: true, airplane: false, dnd: false, flashlight: false, rotation: true };
    this.screenOn = true;
    this.call = null;
    this.sheet = null;
    this.overlay = 'none';
    this.pull = 0;
    this.homeProgress = this.backProgress = 0;
    this.toastMsg = null;
    this.volHudUntil = this.flashUntil = -1;
    this.shot = null;
    this.events = [];
    this.pointers.clear();
    this.gesture = null;
    this.lastTap = { x: 0, y: 0, t: -1, count: 0 };
    for (const a of Object.values(this.apps)) a.reset?.();
  }

  log(s: string) {
    this.events.push({ t: this.now, text: s });
    if (this.events.length > 40) this.events.shift();
    this.onEvent?.(s);
  }

  toast(s: string) {
    this.toastMsg = { text: s, until: this.now + 1.6 };
  }

  addPhoto(p: Omit<Photo, 'id'>) {
    const ph = { ...p, id: this.nextPhotoId++ };
    this.photos.unshift(ph);
    return ph;
  }

  open(id: AppId, from?: { x: number; y: number; w: number; h: number }, instant = false) {
    if (id === 'home') return this.goHome(instant);
    this.overlay = 'none';
    this.current = id;
    this.recents = [id, ...this.recents.filter((r) => r !== id)];
    this.anim = instant ? null : { kind: 'open', app: id, t: 0, from: from ?? { x: W / 2 - 60, y: H / 2 - 60, w: 120, h: 120 } };
    this.log(`open ${this.apps[id].title}`);
  }

  goHome(instant = false) {
    if (this.current !== 'home' && !instant) this.anim = { kind: 'close', app: this.current, t: 0, from: { x: W / 2 - 60, y: H - 300, w: 120, h: 120 } };
    this.current = 'home';
    this.overlay = 'none';
    this.homeProgress = 0;
    this.log('home');
  }

  openSwitcher() {
    if (this.current !== 'home' && !this.recents.includes(this.current)) this.recents.unshift(this.current);
    this.overlay = 'switcher';
    this.switcherScroll = 0;
    this.homeProgress = 0;
    this.log('app switcher');
  }

  closeApp(id: AppId) {
    this.recents = this.recents.filter((r) => r !== id);
    this.apps[id].reset?.();
    if (this.current === id) this.current = 'home';
    this.log(`close ${this.apps[id].title}`);
    if (!this.recents.length) this.overlay = 'none';
  }

  back() {
    const app = this.apps[this.current];
    if (this.current !== 'home' && !app.back?.()) this.goHome();
    this.log('back');
  }

  incomingCall(name: string) {
    this.call = { phase: 'incoming', name, t0: this.now };
    this.screenOn = true;
    this.log(`incoming call: ${name}`);
  }

  showSheet(items: SheetItem[], title?: string) {
    this.sheet = { items, title, t: this.now };
  }

  // ---------------------------------------------------------------- hardware buttons
  pressButton(id: 'power' | 'volUp' | 'volDown', down: boolean) {
    if (this.buttons[id] === down) return;
    this.buttons[id] = down;
    if (down) {
      if ((id === 'power' && this.buttons.volUp) || (id === 'volUp' && this.buttons.power)) {
        this.comboDone = true;
        this.screenshot();
        return;
      }
      if (id === 'volUp' || id === 'volDown') {
        if (this.buttons.power) return;
        this.volume = clamp(this.volume + (id === 'volUp' ? 1 : -1) / 16, 0, 1);
        this.volHudUntil = this.now + 1.5;
        this.log(`volume ${Math.round(this.volume * 100)}%`);
      }
      if (id === 'power') this.comboDone = false;
    } else if (id === 'power') {
      if (!this.comboDone) {
        this.screenOn = !this.screenOn;
        this.log(this.screenOn ? 'screen on' : 'screen off');
      }
      this.comboDone = false;
    }
  }

  screenshot() {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    c.getContext('2d')!.drawImage(this.canvas, 0, 0);
    this.addPhoto({ kind: 'shot', seed: 0, canvas: c });
    this.shot = { canvas: c, t0: this.now };
    this.flashUntil = this.now + 0.2;
    this.log('screenshot saved');
  }

  // ---------------------------------------------------------------- touch input
  private topLayer(): Layer {
    if (this.call) return this.callLayer;
    if (this.sheet) return this.sheetLayer;
    if (this.overlay === 'switcher') return this.switcherLayer;
    if (this.overlay === 'notif' || this.overlay === 'control') return this.panelLayer;
    return this.apps[this.current];
  }

  activePointers() {
    return [...this.pointers.values()].map((p) => ({ id: p.id, x: p.x, y: p.y }));
  }

  pointerDown(id: string, x: number, y: number) {
    if (this.pointers.has(id)) return;
    const p: Ptr = { id, x, y, x0: x, y0: y, t0: this.now, lt: this.now, vx: 0, vy: 0, sx: x, sy: y, st: this.now, moved: false };
    this.pointers.set(id, p);
    if (!this.screenOn) {
      this.gesture = { kind: 'ignore', target: this.apps.home };
      return;
    }
    if (this.pointers.size === 1) {
      const target = this.topLayer();
      this.gesture = { kind: 'pending', target, id };
      target.down?.({ x, y });
    } else if (this.pointers.size === 2) {
      const g = this.gesture;
      if (g?.kind === 'drag') g.target.dragEnd?.(0, 0);
      if (g?.kind === 'pending') g.target.up?.({ x, y });
      const [a, b] = [...this.pointers.values()];
      const target = this.topLayer();
      const c0 = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const ok = target.transformStart?.(c0) ?? false;
      this.gesture = { kind: ok ? 'transform' : 'ignore', target, d0: Math.hypot(b.x - a.x, b.y - a.y), a0: Math.atan2(b.y - a.y, b.x - a.x), c0 };
      if (ok) this.log('two-finger gesture');
    }
  }

  pointerMove(id: string, x: number, y: number) {
    const p = this.pointers.get(id);
    if (!p) return;
    const dt = Math.max(1 / 240, this.now - p.lt);
    const lx = p.x, ly = p.y;
    if (dt > 0) {
      const k = Math.min(1, dt * 30);
      p.vx += ((x - lx) / dt - p.vx) * k;
      p.vy += ((y - ly) / dt - p.vy) * k;
    }
    p.x = x;
    p.y = y;
    p.lt = this.now;
    if (Math.hypot(x - p.sx, y - p.sy) > 8) (p.sx = x), (p.sy = y), (p.st = this.now);
    const g = this.gesture;
    if (!g) return;
    const dx = x - p.x0, dy = y - p.y0;
    if (!p.moved && Math.hypot(dx, dy) > 14) {
      p.moved = true;
      if (g.kind === 'pending' && g.id === id) this.classify(g, p, dx, dy);
    }
    switch (g.kind) {
      case 'long':
        g.target.longDrag?.({ x, y });
        break;
      case 'drag':
        if (g.id === id) g.target.drag?.(x - lx, y - ly, { x, y });
        break;
      case 'back':
        this.backProgress = clamp((dx * this.backSide) / 260, 0, 1);
        break;
      case 'homebar':
        this.homeProgress = clamp(-dy / 420, 0, 1);
        this.homeHeld = this.homeProgress > 0.18 && this.now - p.st > 0.3;
        break;
      case 'pull':
        this.pull = clamp(dy / 560, 0, 1);
        break;
      case 'transform': {
        const [a, b] = [...this.pointers.values()];
        if (!a || !b) break;
        const c = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        g.target.transform?.({
          scale: Math.hypot(b.x - a.x, b.y - a.y) / g.d0!,
          rot: Math.atan2(b.y - a.y, b.x - a.x) - g.a0!,
          dx: c.x - g.c0!.x,
          dy: c.y - g.c0!.y,
          c0: g.c0!,
        });
        break;
      }
    }
  }

  private classify(g: NonNullable<PhoneOS['gesture']>, p: Ptr, dx: number, dy: number) {
    const horiz = Math.abs(dx) > Math.abs(dy);
    const appLevel = !this.call && !this.sheet && this.overlay === 'none';
    g.target.up?.({ x: p.x, y: p.y });
    if (appLevel && this.current !== 'home' && horiz && ((p.x0 < 34 && dx > 0) || (p.x0 > W - 34 && dx < 0))) {
      g.kind = 'back';
      this.backSide = dx > 0 ? 1 : -1;
      this.log('edge swipe');
    } else if (!this.call && !this.sheet && p.y0 > H - 80 && dy < 0 && !horiz) {
      g.kind = 'homebar';
      if (this.overlay !== 'none' && this.overlay !== 'switcher') this.overlay = 'none';
      this.log('swipe up from bottom edge');
    } else if (appLevel && p.y0 < 80 && dy > 0 && !horiz) {
      g.kind = 'pull';
      this.overlay = p.x0 < W * 0.6 ? 'notif' : 'control';
      this.pull = 0;
      this.log(this.overlay === 'notif' ? 'pull down notifications' : 'pull down quick settings');
    } else {
      const ok = g.target.dragStart?.({ x: p.x0, y: p.y0 }, horiz ? 'h' : 'v') ?? false;
      g.kind = ok ? 'drag' : 'ignore';
      if (ok) {
        g.target.drag?.(p.x - p.x0, p.y - p.y0, { x: p.x, y: p.y });
        this.log(`${horiz ? 'horizontal' : 'vertical'} drag`);
      }
    }
  }

  pointerUp(id: string, x: number, y: number) {
    const p = this.pointers.get(id);
    if (!p) return;
    this.pointerMove(id, x, y);
    this.pointers.delete(id);
    const g = this.gesture;
    if (!g) return;
    if (!this.screenOn) {
      if (!p.moved) {
        this.screenOn = true;
        this.log('tap to wake');
      }
    } else
      switch (g.kind) {
        case 'pending': {
          g.target.up?.({ x, y });
          if (g.id === id && this.now - p.t0 < 0.5) {
            const lt = this.lastTap;
            const count = this.now - lt.t < 0.32 && Math.hypot(x - lt.x, y - lt.y) < 50 ? lt.count + 1 : 1;
            this.lastTap = { x, y, t: this.now, count };
            this.log(count === 1 ? `tap (${x | 0}, ${y | 0})` : count === 2 ? 'double tap' : `${count}× tap`);
            g.target.tap?.({ x, y }, count);
          }
          break;
        }
        case 'long':
          g.target.longDragEnd?.({ x, y });
          break;
        case 'drag':
          if (g.id === id) g.target.dragEnd?.(p.vx, p.vy);
          break;
        case 'back':
          if (this.backProgress > 0.35) this.back();
          break;
        case 'homebar':
          if (this.homeHeld) this.openSwitcher();
          else if (this.homeProgress > 0.12 || p.vy < -700) {
            if (this.overlay === 'switcher') this.overlay = 'none';
            this.goHome();
          }
          this.homeHeld = false;
          break;
        case 'pull':
          if (this.pull > 0.3) {
            this.pull = 1;
            this.log(`${this.overlay === 'notif' ? 'notifications' : 'quick settings'} open`);
          } else this.overlay = 'none';
          break;
        case 'transform':
          if (this.pointers.size < 2) {
            g.target.transformEnd?.();
            this.gesture = { kind: 'ignore', target: g.target };
          }
          break;
      }
    if (!this.pointers.size) this.gesture = null;
  }

  // ---------------------------------------------------------------- frame
  update(dt: number) {
    this.now += dt;
    const g = this.gesture;
    if (g?.kind === 'pending' && g.id) {
      const p = this.pointers.get(g.id);
      if (p && !p.moved && this.now - p.t0 > 0.5) {
        g.target.up?.({ x: p.x, y: p.y });
        const ok = g.target.longPress?.({ x: p.x, y: p.y }) ?? false;
        g.kind = ok ? 'long' : 'ignore';
        this.log('long press');
      }
    }
    if (this.anim) {
      this.anim.t += dt / 0.32;
      if (this.anim.t >= 1) this.anim = null;
    }
    if (!this.gesture || this.gesture.kind !== 'homebar') this.homeProgress *= Math.exp(-dt * 14);
    if (!this.gesture || this.gesture.kind !== 'back') this.backProgress *= Math.exp(-dt * 14);
    for (const a of Object.values(this.apps)) a.update?.(dt);
    if (this.switcherDrag && !this.pointers.size) this.switcherDrag = null;
  }

  draw() {
    const g = this.g;
    g.save();
    g.clearRect(0, 0, W, H);
    if (!this.screenOn) {
      g.fillStyle = '#000';
      g.fillRect(0, 0, W, H);
      g.restore();
      return;
    }
    const cur = this.apps[this.current];
    // base: home, then app (with open/close or home-swipe transforms)
    this.apps.home.draw(g);
    const a = this.anim;
    if (a) {
      const t = ease(a.t);
      const k = a.kind === 'open' ? t : 1 - t;
      const app = this.apps[a.app];
      this.drawCard(g, app, a.from.x * (1 - k), a.from.y * (1 - k), a.from.w + (W - a.from.w) * k, a.from.h + (H - a.from.h) * k, 60 * (1 - k) + 8, k);
    } else if (this.current !== 'home' && this.overlay !== 'switcher') {
      const hp = this.homeProgress;
      if (hp > 0.001) {
        const s = 1 - hp * 0.55;
        this.drawCard(g, cur, (W - W * s) / 2, (H - H * s) / 2 - hp * 260, W * s, H * s, 50 * hp, 1);
      } else cur.draw(g);
    }
    if (this.backProgress > 0.01) this.drawBackArrow(g);
    if (this.overlay === 'switcher') this.switcherLayer.draw(g);
    if (this.overlay === 'notif' || this.overlay === 'control') this.panelLayer.draw(g);
    if (this.sheet) this.sheetLayer.draw(g);
    if (this.call) this.callLayer.draw(g);
    this.drawStatusBar(g, (this.current !== 'home' && cur.dark === false && this.overlay === 'none' && !this.call) ? '#111' : '#fff');
    this.drawHUD(g);
    if (this.showTouches) {
      for (const p of this.pointers.values()) {
        g.beginPath();
        g.arc(p.x, p.y, 34, 0, Math.PI * 2);
        g.fillStyle = 'rgba(255,255,255,0.28)';
        g.fill();
        g.lineWidth = 3;
        g.strokeStyle = 'rgba(40,120,255,0.8)';
        g.stroke();
      }
    }
    g.restore();
  }

  private drawCard(g: G, app: App, x: number, y: number, w: number, h: number, r: number, alpha: number) {
    g.save();
    g.globalAlpha = clamp(alpha * 1.5, 0, 1);
    rr(g, x, y, w, h, r);
    g.clip();
    g.translate(x, y);
    g.scale(w / W, h / H);
    app.draw(g);
    g.restore();
  }

  private drawStatusBar(g: G, color: string) {
    text(g, '9:41', 70, 38, 26, color, 600, 'center');
    // dynamic island
    fillRR(g, W / 2 - 64, 18, 128, 38, 19, '#000');
    g.fillStyle = color;
    for (let i = 0; i < 4; i++) fillRR(g, 438 + i * 9, 44 - 6 - i * 4, 6, 8 + i * 4, 2, color);
    g.save();
    g.globalAlpha = this.toggles.wifi && !this.toggles.airplane ? 1 : 0.3;
    glyph(g, 'wifi', 492, 36, 26);
    g.restore();
    g.strokeStyle = color;
    g.lineWidth = 2;
    rr(g, 512, 28, 42, 20, 6);
    g.stroke();
    fillRR(g, 515, 31, 30, 14, 4, color);
    if (this.current !== 'home' || this.overlay === 'switcher') fillRR(g, W / 2 - 70, H - 22, 140, 8, 4, this.apps[this.current].dark === false && this.overlay === 'none' ? '#111' : '#fff');
  }

  private drawBackArrow(g: G) {
    const k = this.backProgress;
    const x = this.backSide > 0 ? -30 + k * 80 : W + 30 - k * 80;
    g.save();
    g.globalAlpha = Math.min(1, k * 2);
    g.beginPath();
    g.arc(x, H / 2, 34, 0, Math.PI * 2);
    g.fillStyle = k > 0.35 ? '#fff' : 'rgba(255,255,255,0.7)';
    g.fill();
    g.strokeStyle = '#111';
    g.lineWidth = 6;
    g.beginPath();
    const s = this.backSide;
    g.moveTo(x + 8 * s, H / 2 - 14);
    g.lineTo(x - 6 * s, H / 2);
    g.lineTo(x + 8 * s, H / 2 + 14);
    g.stroke();
    g.restore();
  }

  private drawHUD(g: G) {
    if (this.now < this.volHudUntil) {
      fillRR(g, 20, 300, 44, 260, 22, 'rgba(30,30,30,0.8)');
      fillRR(g, 20, 300 + 260 * (1 - this.volume), 44, 260 * this.volume, 22, '#fff');
    }
    if (this.toastMsg && this.now < this.toastMsg.until) {
      g.font = `500 26px ${FONT}`;
      const w = g.measureText(this.toastMsg.text).width + 60;
      fillRR(g, (W - w) / 2, H - 190, w, 64, 32, 'rgba(40,40,44,0.92)');
      text(g, this.toastMsg.text, W / 2, H - 158, 26, '#fff', 500, 'center');
    }
    if (this.shot && this.now - this.shot.t0 < 2.5) {
      const t = clamp((this.now - this.shot.t0) / 0.4, 0, 1);
      const s = 1 - 0.7 * ease(t);
      const x = 24 * ease(t), y = (H - H * s - 60) * ease(t);
      g.save();
      fillRR(g, x - 4, y - 4, W * s + 8, H * s + 8, 18, '#fff');
      g.drawImage(this.shot.canvas, x, y, W * s, H * s);
      g.restore();
    }
    if (this.now < this.flashUntil) {
      g.fillStyle = `rgba(255,255,255,${(this.flashUntil - this.now) / 0.2})`;
      g.fillRect(0, 0, W, H);
    }
  }

  // ---------------------------------------------------------------- system layers
  private callLayer: Layer = {
    draw: (g) => {
      const c = this.call!;
      const grd = g.createLinearGradient(0, 0, 0, H);
      grd.addColorStop(0, '#2b3a4a');
      grd.addColorStop(1, '#0d1117');
      g.fillStyle = grd;
      g.fillRect(0, 0, W, H);
      text(g, c.phase === 'incoming' ? 'Incoming call…' : this.fmtTime(this.now - c.t0), W / 2, 230, 28, '#cfd6de', 400, 'center');
      text(g, c.name, W / 2, 300, 56, '#fff', 500, 'center');
      g.beginPath();
      g.arc(W / 2, 470, 90, 0, Math.PI * 2);
      g.fillStyle = '#5b6b7c';
      g.fill();
      text(g, c.name.split(' ').map((s) => s[0]).join(''), W / 2, 472, 64, '#fff', 500, 'center');
      if (c.phase === 'incoming') {
        for (const [x, col, lbl, gl] of [[150, '#ff3b30', 'Decline', 'end'], [450, '#34c759', 'Accept', 'phone']] as const) {
          g.beginPath();
          g.arc(x, 1030, 62, 0, Math.PI * 2);
          g.fillStyle = col;
          g.fill();
          glyph(g, gl, x, 1030, 70);
          text(g, lbl, x, 1125, 26, '#fff', 400, 'center');
        }
      } else {
        const labels = ['mute', 'keypad', 'speaker'];
        labels.forEach((l, i) => {
          g.beginPath();
          g.arc(150 + i * 150, 760, 56, 0, Math.PI * 2);
          g.fillStyle = 'rgba(255,255,255,0.15)';
          g.fill();
          text(g, l, 150 + i * 150, 850, 24, '#fff', 400, 'center');
        });
        g.beginPath();
        g.arc(W / 2, 1030, 62, 0, Math.PI * 2);
        g.fillStyle = '#ff3b30';
        g.fill();
        glyph(g, 'end', W / 2, 1030, 70);
      }
    },
    tap: (p) => {
      const c = this.call!;
      if (c.phase === 'incoming') {
        if (Math.hypot(p.x - 450, p.y - 1030) < 80) {
          this.call = { ...c, phase: 'active', t0: this.now };
          this.log('call answered');
        } else if (Math.hypot(p.x - 150, p.y - 1030) < 80) {
          this.call = null;
          this.log('call declined');
        }
      } else if (Math.hypot(p.x - W / 2, p.y - 1030) < 80) {
        this.call = null;
        this.toast('Call ended');
        this.log('call ended');
      }
    },
  };

  private fmtTime(s: number) {
    const m = Math.floor(s / 60);
    return `${m}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  }

  private sheetLayer: Layer = {
    draw: (g) => {
      const s = this.sheet!;
      const t = ease(clamp((this.now - s.t) / 0.25, 0, 1));
      g.fillStyle = `rgba(0,0,0,${0.4 * t})`;
      g.fillRect(0, 0, W, H);
      const h = 150 + s.items.length * 96 + (s.title ? 70 : 0);
      const y = H - h * t;
      fillRR(g, 12, y, W - 24, h, 36, '#f2f2f7');
      let yy = y + 50;
      if (s.title) {
        text(g, s.title, W / 2, yy, 26, '#6b6b70', 500, 'center');
        yy += 70;
      }
      s.items.forEach((it, i) => {
        fillRR(g, 36, yy - 40, W - 72, 82, 18, '#fff');
        if (it.icon) {
          fillRR(g, 56, yy - 26, 52, 52, 12, it.color ?? '#0a84ff');
          glyph(g, it.icon, 82, yy, 34);
        }
        text(g, it.label, it.icon ? 130 : W / 2, yy, 30, it.icon ? '#111' : it.color ?? '#0a84ff', 500, it.icon ? 'left' : 'center');
        (it as SheetItem & { y: number }).y = yy;
        yy += 96;
        void i;
      });
      text(g, 'Cancel', W / 2, yy + 10, 30, '#0a84ff', 600, 'center');
    },
    tap: (p) => {
      const s = this.sheet!;
      for (const it of s.items as (SheetItem & { y: number })[]) {
        if (Math.abs(p.y - it.y) < 44 && p.x > 30 && p.x < W - 30) {
          this.sheet = null;
          it.action();
          return;
        }
      }
      this.sheet = null;
      this.log('sheet dismissed');
    },
  };

  private switcherLayer: Layer = {
    draw: (g) => {
      g.fillStyle = 'rgba(10,10,14,0.88)';
      g.fillRect(0, 0, W, H);
      if (!this.recents.length) {
        text(g, 'No recent apps', W / 2, H / 2, 30, '#aaa', 500, 'center');
        return;
      }
      this.recents.forEach((id, i) => {
        const cw = 380, ch = 820;
        const x = W / 2 - cw / 2 + i * (cw + 40) - this.switcherScroll;
        const dy = this.switcherDrag?.app === id ? Math.min(0, this.switcherDrag.dy) : 0;
        const y = 220 + dy;
        g.save();
        g.globalAlpha = clamp(1 + dy / 700, 0, 1);
        g.save();
        rr(g, x, y, cw, ch, 40);
        g.clip();
        g.translate(x, y);
        g.scale(cw / W, ch / H);
        this.apps[id].draw(g);
        g.restore();
        text(g, this.apps[id].title, x + 20, y - 34, 28, '#fff', 600);
        g.restore();
      });
    },
    tap: (p) => {
      const i = Math.floor((p.x - (W / 2 - 190) + this.switcherScroll) / 420);
      const id = this.recents[i];
      if (id && p.y > 220 && p.y < 1040) this.open(id);
      else this.goHome();
    },
    dragStart: (p, axis) => {
      if (axis === 'v') {
        const i = Math.floor((p.x - (W / 2 - 190) + this.switcherScroll) / 420);
        if (!this.recents[i]) return false;
        this.switcherDrag = { app: this.recents[i], dy: 0 };
      }
      return true;
    },
    drag: (dx, dy) => {
      if (this.switcherDrag) this.switcherDrag.dy += dy;
      else this.switcherScroll = clamp(this.switcherScroll - dx, -100, Math.max(0, (this.recents.length - 1) * 420) + 100);
    },
    dragEnd: (_vx, vy) => {
      if (this.switcherDrag) {
        if (this.switcherDrag.dy < -250 || vy < -900) this.closeApp(this.switcherDrag.app);
        this.switcherDrag = null;
      } else this.switcherScroll = clamp(Math.round(this.switcherScroll / 420) * 420, 0, Math.max(0, (this.recents.length - 1) * 420));
    },
  };

  private panelLayer: Layer = {
    draw: (g) => {
      const k = ease(this.pull);
      g.save();
      g.fillStyle = `rgba(8,10,14,${0.55 * k})`;
      g.fillRect(0, 0, W, H);
      g.translate(0, (k - 1) * H * 0.9);
      g.globalAlpha = Math.min(1, k * 1.6);
      if (this.overlay === 'notif') {
        g.fillStyle = 'rgba(28,30,36,0.96)';
        g.fillRect(0, 0, W, H);
        text(g, '9:41', W / 2, 190, 110, '#fff', 300, 'center');
        text(g, 'Thursday, December 3', W / 2, 280, 28, '#cfd3da', 500, 'center');
        this.notifs.forEach((n, i) => {
          const y = 360 + i * 150;
          fillRR(g, 24, y, W - 48, 130, 28, 'rgba(255,255,255,0.12)');
          fillRR(g, 46, y + 30, 70, 70, 16, n.color);
          glyph(g, n.icon, 81, y + 65, 46);
          text(g, n.title, 140, y + 46, 26, '#fff', 600);
          text(g, n.body, 140, y + 88, 24, '#d8dbe0', 400);
        });
        text(g, 'Swipe up or tap to close', W / 2, H - 120, 22, '#9aa0a8', 400, 'center');
      } else {
        g.fillStyle = 'rgba(28,30,36,0.92)';
        g.fillRect(0, 0, W, H);
        this.controls().forEach((c) => {
          const on = c.on();
          fillRR(g, c.x, c.y, c.w, c.h, 36, on ? c.color : 'rgba(255,255,255,0.16)');
          glyph(g, c.icon, c.x + c.w / 2, c.y + c.h / 2 - (c.w > 200 ? 0 : 6), 50);
          if (c.w < 200) text(g, c.label, c.x + c.w / 2, c.y + c.h - 22, 18, '#fff', 500, 'center');
        });
        for (const [x, val, lbl] of [[330, this.brightness, 'brightness'], [460, this.volume, 'volume']] as const) {
          fillRR(g, x, 420, 110, 300, 40, 'rgba(255,255,255,0.16)');
          g.save();
          rr(g, x, 420, 110, 300, 40);
          g.clip();
          g.fillStyle = '#fff';
          g.fillRect(x, 420 + 300 * (1 - val), 110, 300 * val);
          g.restore();
          text(g, lbl, x + 55, 750, 20, '#ddd', 500, 'center');
        }
      }
      g.restore();
    },
    tap: (p) => {
      if (this.overlay === 'control') {
        for (const c of this.controls()) {
          if (inRect(p, c.x, c.y, c.w, c.h)) {
            c.toggle();
            this.log(`${c.label} ${c.on() ? 'on' : 'off'}`);
            return;
          }
        }
      } else {
        this.notifs.forEach((n, i) => {
          if (inRect(p, 24, 360 + i * 150, W - 48, 130)) {
            this.overlay = 'none';
            this.open(n.app);
          }
        });
        if (this.overlay === 'none') return;
      }
      if (p.y > 800) this.overlay = 'none';
    },
    dragStart: (p, axis) => {
      if (axis !== 'v') return false;
      (this.panelLayer as Layer & { slider?: string }).slider = this.overlay === 'control' && p.y > 420 && p.y < 720 ? (p.x > 330 && p.x < 440 ? 'b' : p.x > 460 && p.x < 570 ? 'v' : undefined) : undefined;
      return true;
    },
    drag: (_dx, dy) => {
      const s = (this.panelLayer as Layer & { slider?: string }).slider;
      if (s === 'b') this.brightness = clamp(this.brightness - dy / 300, 0.05, 1);
      else if (s === 'v') {
        this.volume = clamp(this.volume - dy / 300, 0, 1);
        this.volHudUntil = this.now + 1;
      } else this.pull = clamp(this.pull + dy / 560, 0, 1);
    },
    dragEnd: () => {
      if (this.pull < 0.6) {
        this.overlay = 'none';
        this.log('panel closed');
      } else this.pull = 1;
    },
  };

  private notifs = [
    { title: 'Photos', body: 'You have a new memory: “Coastline”', icon: 'photos', color: '#fff', app: 'photos' as AppId },
    { title: 'Music', body: 'New album from Nova Lights', icon: 'music', color: '#fa2d48', app: 'music' as AppId },
    { title: 'Notes', body: 'Reminder: draft the gesture spec', icon: 'notes', color: '#f7c948', app: 'notes' as AppId },
  ];

  controls() {
    const t = this.toggles;
    const mk = (label: string, icon: string, key: keyof typeof t, x: number, y: number, color = '#0a84ff') => ({
      label, icon, x, y, w: 130, h: 130, color,
      on: () => t[key],
      toggle: () => (t[key] = !t[key]),
    });
    return [
      mk('Airplane', 'plane', 'airplane', 40, 120, '#ff9f0a'),
      mk('Wi-Fi', 'wifi', 'wifi', 180, 120),
      mk('Bluetooth', 'bt', 'bt', 40, 260),
      mk('Focus', 'moon', 'dnd', 180, 260, '#5e5ce6'),
      mk('Torch', 'flash', 'flashlight', 40, 420, '#ffd60a'),
      mk('Rotation', 'lock', 'rotation', 180, 420, '#ff453a'),
    ];
  }
}

export { drawScene };
