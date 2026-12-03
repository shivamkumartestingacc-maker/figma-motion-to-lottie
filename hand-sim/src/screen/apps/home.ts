import { clamp, fillRR, glyph, inRect, Scroller, text, type G, type Pt } from '../draw.ts';
import { H, W, type App, type AppId, type Axis, type PhoneOS } from '../os.ts';

const ICON = 108;
const STEP_X = 132;
const X0 = (W - (STEP_X * 3 + ICON)) / 2;

interface Slot {
  app: AppId;
  page: number;
  slot: number;
}

export class HomeApp implements App {
  id = 'home' as const;
  title = 'Home';
  icon = '';
  color: [string, string] = ['#000', '#000'];
  pages = new Scroller(0, W);
  slots: Slot[] = [];
  dock: AppId[] = ['phone', 'browse', 'music', 'settings'];
  edit = false;
  dragging: { slot: Slot; x: number; y: number } | null = null;
  pressed: AppId | null = null;
  private pageDrag = false;
  snapTo: number | null = null;

  constructor(private os: PhoneOS) {
    this.reset();
  }

  reset() {
    this.pages.pos = 0;
    this.snapTo = null;
    this.pages.vel = 0;
    this.edit = false;
    this.dragging = null;
    this.slots = [
      { app: 'camera', page: 0, slot: 8 },
      { app: 'photos', page: 0, slot: 9 },
      { app: 'browse', page: 0, slot: 10 },
      { app: 'notes', page: 0, slot: 11 },
      { app: 'music', page: 0, slot: 12 },
      { app: 'settings', page: 0, slot: 13 },
      { app: 'phone', page: 1, slot: 0 },
      { app: 'photos', page: 1, slot: 1 },
    ];
  }

  slotRect(page: number, slot: number) {
    const c = slot % 4, r = Math.floor(slot / 4);
    return { x: X0 + c * STEP_X + page * W - this.pages.pos, y: 130 + r * 170, w: ICON, h: ICON };
  }

  dockRect(i: number) {
    return { x: X0 + i * STEP_X, y: H - 200, w: ICON, h: ICON };
  }

  private hit(p: Pt): { app: AppId; rect: { x: number; y: number; w: number; h: number }; slot?: Slot } | null {
    for (const s of this.slots) {
      const r = this.slotRect(s.page, s.slot);
      if (inRect(p, r.x - 10, r.y - 10, r.w + 20, r.h + 20)) return { app: s.app, rect: r, slot: s };
    }
    for (let i = 0; i < this.dock.length; i++) {
      const r = this.dockRect(i);
      if (inRect(p, r.x - 10, r.y - 10, r.w + 20, r.h + 20)) return { app: this.dock[i], rect: r };
    }
    return null;
  }

  private drawIcon(g: G, id: AppId, x: number, y: number, label: boolean, wiggle = 0) {
    const a = this.os.apps[id];
    g.save();
    g.translate(x + ICON / 2, y + ICON / 2);
    g.rotate(wiggle);
    if (this.pressed === id && !this.edit) g.scale(0.92, 0.92);
    const grd = g.createLinearGradient(0, -ICON / 2, 0, ICON / 2);
    grd.addColorStop(0, a.color[0]);
    grd.addColorStop(1, a.color[1]);
    fillRR(g, -ICON / 2, -ICON / 2, ICON, ICON, 26, grd);
    glyph(g, a.icon, 0, 0, ICON * 0.62);
    if (this.pressed === id && !this.edit) fillRR(g, -ICON / 2, -ICON / 2, ICON, ICON, 26, 'rgba(0,0,0,0.25)');
    g.restore();
    if (label) text(g, a.title, x + ICON / 2, y + ICON + 24, 21, '#fff', 500, 'center');
  }

  draw(g: G) {
    const wall = g.createLinearGradient(0, 0, W, H);
    wall.addColorStop(0, '#1d3557');
    wall.addColorStop(0.5, '#4b3f72');
    wall.addColorStop(1, '#c0587e');
    g.fillStyle = wall;
    g.fillRect(0, 0, W, H);
    g.globalAlpha = 0.25;
    g.beginPath();
    g.arc(470, 300, 260, 0, Math.PI * 2);
    g.fillStyle = '#ffb38a';
    g.fill();
    g.globalAlpha = 1;
    // widget on page 0
    const wx = X0 - this.pages.pos;
    fillRR(g, wx, 130, STEP_X * 3 + ICON, 300, 34, 'rgba(255,255,255,0.18)');
    text(g, '9:41', wx + 40, 230, 110, '#fff', 200);
    text(g, 'Thursday, Dec 3', wx + 44, 330, 28, '#fff', 500);
    text(g, '☀︎ 22°  Clear', wx + 44, 380, 26, 'rgba(255,255,255,0.85)', 400);
    // page-1 widget
    const w1 = X0 + W - this.pages.pos;
    fillRR(g, w1, 480, STEP_X * 3 + ICON, 280, 34, 'rgba(255,255,255,0.18)');
    text(g, 'Up next', w1 + 36, 530, 26, '#fff', 600);
    text(g, 'Design review — 10:30', w1 + 36, 590, 26, 'rgba(255,255,255,0.9)', 400);
    text(g, 'Gesture capture — 14:00', w1 + 36, 640, 26, 'rgba(255,255,255,0.9)', 400);
    const t = this.os.now;
    for (const s of this.slots) {
      if (this.dragging?.slot === s) continue;
      const r = this.slotRect(s.page, s.slot);
      if (r.x < -ICON || r.x > W) continue;
      this.drawIcon(g, s.app, r.x, r.y, true, this.edit ? Math.sin(t * 22 + s.slot) * 0.04 : 0);
    }
    // page dots
    for (let i = 0; i < 2; i++) {
      g.beginPath();
      g.arc(W / 2 - 12 + i * 24, H - 250, 6, 0, Math.PI * 2);
      g.fillStyle = Math.round(this.pages.pos / W) === i ? '#fff' : 'rgba(255,255,255,0.4)';
      g.fill();
    }
    fillRR(g, 18, H - 222, W - 36, 160, 44, 'rgba(255,255,255,0.22)');
    this.dock.forEach((id, i) => {
      const r = this.dockRect(i);
      this.drawIcon(g, id, r.x, r.y, false);
    });
    if (this.dragging) {
      g.save();
      g.globalAlpha = 0.92;
      this.drawIcon(g, this.dragging.slot.app, this.dragging.x - ICON / 2, this.dragging.y - ICON / 2, false, 0.06);
      g.restore();
    }
    if (this.edit) {
      fillRR(g, W - 130, 76, 100, 50, 25, 'rgba(255,255,255,0.85)');
      text(g, 'Done', W - 80, 101, 24, '#111', 600, 'center');
    }
  }

  update(dt: number) {
    if (this.snapTo !== null && !this.pages.dragging) {
      this.pages.pos += (this.snapTo - this.pages.pos) * (1 - Math.exp(-dt * 12));
      if (Math.abs(this.snapTo - this.pages.pos) < 0.5) (this.pages.pos = this.snapTo), (this.snapTo = null);
    } else this.pages.update(dt);
  }

  down(p: Pt) {
    this.pressed = this.hit(p)?.app ?? null;
  }

  up() {
    this.pressed = null;
  }

  tap(p: Pt) {
    if (this.edit) {
      if (inRect(p, W - 140, 66, 120, 70) || !this.hit(p)) {
        this.edit = false;
        this.os.log('exit edit mode');
      }
      return;
    }
    const h = this.hit(p);
    if (h) this.os.open(h.app, h.rect);
  }

  longPress(p: Pt) {
    const h = this.hit(p);
    if (!h?.slot) return false;
    this.edit = true;
    this.dragging = { slot: h.slot, x: p.x, y: p.y };
    this.os.log(`pick up ${this.os.apps[h.app].title} icon`);
    return true;
  }

  longDrag(p: Pt) {
    if (this.dragging) (this.dragging.x = p.x), (this.dragging.y = p.y);
  }

  longDragEnd() {
    const d = this.dragging;
    if (!d) return;
    const page = Math.round(this.pages.pos / W);
    let best = d.slot.slot, bd = Infinity;
    for (let s = 0; s < 24; s++) {
      if (page === 0 && s < 8) continue; // widget area
      const r = this.slotRect(page, s);
      const dd = Math.hypot(r.x + ICON / 2 - d.x, r.y + ICON / 2 - d.y);
      if (dd < bd) (bd = dd), (best = s);
    }
    const other = this.slots.find((s) => s.page === page && s.slot === best && s !== d.slot);
    if (other) (other.slot = d.slot.slot), (other.page = d.slot.page);
    d.slot.slot = best;
    d.slot.page = page;
    this.dragging = null;
    this.os.log(`drop icon in slot ${best + 1}`);
  }

  dragStart(p: Pt, axis: Axis) {
    if (this.edit) {
      const h = this.hit(p);
      if (h?.slot) {
        this.dragging = { slot: h.slot, x: p.x, y: p.y };
        this.pageDrag = false;
        return true;
      }
    }
    this.pageDrag = axis === 'h';
    return this.pageDrag;
  }

  drag(dx: number, _dy: number, p: Pt) {
    if (this.dragging) this.longDrag(p);
    else if (this.pageDrag) {
      this.snapTo = null;
      this.pages.drag(-dx);
    }
  }

  dragEnd(vx: number) {
    if (this.dragging) return this.longDragEnd();
    const page = clamp(Math.round((this.pages.pos - vx * 0.15) / W), 0, 1);
    this.pages.dragging = false;
    this.pages.vel = 0;
    this.snapTo = page * W;
    this.os.log(`home page ${page + 1}`);
  }

}
