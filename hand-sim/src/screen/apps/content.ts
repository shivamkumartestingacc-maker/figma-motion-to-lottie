import { clamp, fillRR, glyph, rr, Scroller, text, type G, type Pt } from '../draw.ts';
import { drawScene } from '../scenes.ts';
import { H, W, type App, type Axis, type PhoneOS, type Photo, type Xform } from '../os.ts';

// ------------------------------------------------------------------ Browse: a scrolling feed
const ARTICLES = [
  'How hands shape the way we use phones',
  'The quiet science of thumb reach',
  'Ten minutes outside changes your day',
  'Why pinch-to-zoom feels natural',
  'A field guide to everyday gestures',
  'Designing for one-handed use',
  'Inside the lab that studies touch',
  'Small screens, big decisions',
  'The return of physical buttons',
  'Coastline photography for beginners',
  'What your scrolling speed says',
  'Night skies over the desert',
];
const CARD_H = 430;
const TOP = 380;

export class BrowseApp implements App {
  id = 'browse' as const;
  title = 'Browse';
  icon = 'browse';
  color: [string, string] = ['#36a3ff', '#0a5fd8'];
  dark = false;
  list = new Scroller(0, TOP + ARTICLES.length * CARD_H - H + 80);
  stories = new Scroller(0, 10 * 140 - W + 40);
  detail = new Scroller(0, 1400);
  page: number | null = null;
  private mode: 'list' | 'stories' | 'detail' = 'list';
  pressedCard = -1;

  constructor(private os: PhoneOS) {}

  reset() {
    this.list.pos = this.list.vel = 0;
    this.stories.pos = this.stories.vel = 0;
    this.page = null;
  }

  draw(g: G) {
    g.fillStyle = '#f4f5f7';
    g.fillRect(0, 0, W, H);
    if (this.page !== null) return this.drawDetail(g, this.page);
    const y0 = -this.list.pos;
    text(g, 'Discover', 36, y0 + 130, 58, '#111', 700);
    // stories carousel (horizontal)
    for (let i = 0; i < 10; i++) {
      const x = 40 + i * 140 - this.stories.pos;
      const cy = y0 + 250;
      g.beginPath();
      g.arc(x + 55, cy, 58, 0, Math.PI * 2);
      const grd = g.createLinearGradient(x, cy - 60, x + 110, cy + 60);
      grd.addColorStop(0, '#feda75');
      grd.addColorStop(1, '#d62976');
      g.fillStyle = grd;
      g.fill();
      g.save();
      g.beginPath();
      g.arc(x + 55, cy, 50, 0, Math.PI * 2);
      g.clip();
      drawScene(g, i + 1, x + 5, cy - 50, 100, 100);
      g.restore();
      text(g, ['you', 'maya', 'leo', 'ana', 'kai', 'zoe', 'sam', 'ivy', 'raj', 'eli'][i], x + 55, cy + 82, 20, '#333', 500, 'center');
    }
    ARTICLES.forEach((a, i) => {
      const y = y0 + TOP + i * CARD_H;
      if (y > H || y + CARD_H < 0) return;
      g.save();
      if (this.pressedCard === i) g.globalAlpha = 0.8;
      fillRR(g, 24, y, W - 48, CARD_H - 30, 26, '#fff');
      g.save();
      rr(g, 24, y, W - 48, 240, 26);
      g.clip();
      drawScene(g, i + 2, 24, y, W - 48, 240);
      g.restore();
      text(g, a, 48, y + 290, 28, '#111', 700);
      text(g, `${3 + (i % 5)} min read · Gestures`, 48, y + 340, 22, '#777', 400);
      g.restore();
    });
  }

  private drawDetail(g: G, i: number) {
    const y0 = -this.detail.pos;
    drawScene(g, i + 2, 0, y0, W, 420);
    text(g, '‹ Discover', 30, 100, 28, '#fff', 600);
    const lines = [ARTICLES[i], '', ...Array.from({ length: 40 }, (_, k) => (k % 6 === 5 ? '' : 'Touch is a conversation between intent and glass. Each'.slice(0, 40 + (k % 3) * 4)))];
    lines.forEach((l, k) => text(g, l, 36, y0 + 480 + k * 44, k === 0 ? 34 : 26, k === 0 ? '#111' : '#333', k === 0 ? 700 : 400));
  }

  update(dt: number) {
    this.list.update(dt);
    this.stories.update(dt);
    this.detail.update(dt);
  }

  private cardAt(p: Pt) {
    const y = p.y + this.list.pos - TOP;
    const i = Math.floor(y / CARD_H);
    return y >= 0 && i < ARTICLES.length && y - i * CARD_H < CARD_H - 30 ? i : -1;
  }

  down(p: Pt) {
    if (this.page === null) this.pressedCard = this.cardAt(p);
  }
  up() {
    this.pressedCard = -1;
  }

  tap(p: Pt) {
    if (this.page !== null) {
      if (p.y < 150 && p.x < 260) this.back();
      return;
    }
    const i = this.cardAt(p);
    if (i >= 0) {
      this.page = i;
      this.detail.pos = 0;
      this.os.log(`open article ${i + 1}`);
    }
  }

  back() {
    if (this.page === null) return false;
    this.page = null;
    return true;
  }

  dragStart(p: Pt, axis: Axis) {
    if (this.page !== null) this.mode = 'detail';
    else if (axis === 'h') {
      const cy = 250 - this.list.pos;
      if (Math.abs(p.y - cy) > 100) return false;
      this.mode = 'stories';
    } else this.mode = 'list';
    return this.mode !== 'detail' || axis === 'v';
  }

  private get active() {
    return this.mode === 'list' ? this.list : this.mode === 'stories' ? this.stories : this.detail;
  }

  drag(dx: number, dy: number) {
    this.active.drag(this.mode === 'stories' ? -dx : -dy);
  }

  dragEnd(vx: number, vy: number) {
    const v = this.mode === 'stories' ? -vx : -vy;
    this.active.release(v);
    if (Math.abs(v) > 1500) this.os.log('flick');
  }
}

// ------------------------------------------------------------------ Photos
export class PhotosApp implements App {
  id = 'photos' as const;
  title = 'Photos';
  icon = 'photos';
  color: [string, string] = ['#ffffff', '#e9e9ee'];
  dark = true;
  viewer: number | null = null;
  scale = 1;
  rot = 0;
  ox = 0;
  oy = 0;
  swipe = 0;
  grid = new Scroller(0, 0);
  private start = { scale: 1, rot: 0, ox: 0, oy: 0 };
  private anim: { scale: number; rot: number; ox: number; oy: number } | null = null;
  private swipeTarget: number | null = null;
  private panMode = false;

  constructor(private os: PhoneOS) {}

  reset() {
    this.viewer = null;
    this.scale = 1;
    this.rot = this.ox = this.oy = this.swipe = 0;
    this.anim = null;
    this.swipeTarget = null;
    this.grid.pos = 0;
  }

  get photos(): Photo[] {
    return this.os.photos;
  }

  private drawPhoto(g: G, ph: Photo, x: number, y: number, w: number, h: number) {
    if (ph.canvas) g.drawImage(ph.canvas, x, y, w, h);
    else drawScene(g, ph.seed, x, y, w, h);
  }

  draw(g: G) {
    this.dark = this.viewer !== null;
    if (this.viewer === null) {
      g.fillStyle = '#fff';
      g.fillRect(0, 0, W, H);
      const y0 = -this.grid.pos;
      text(g, 'Library', 30, y0 + 130, 54, '#111', 700);
      const s = (W - 8) / 3;
      this.photos.forEach((ph, i) => {
        const x = (i % 3) * (s + 4), y = y0 + 190 + Math.floor(i / 3) * (s + 4);
        const aspect = ph.canvas ? ph.canvas.height / ph.canvas.width : 1.4;
        g.save();
        g.beginPath();
        g.rect(x, y, s, s);
        g.clip();
        this.drawPhoto(g, ph, x, y + s / 2 - (s * aspect) / 2, s, s * aspect);
        g.restore();
      });
      return;
    }
    g.fillStyle = '#000';
    g.fillRect(0, 0, W, H);
    const i = this.viewer;
    for (const k of [-1, 0, 1]) {
      const ph = this.photos[i + k];
      if (!ph) continue;
      g.save();
      g.translate(W / 2 + k * (W + 40) + this.swipe + (k === 0 ? this.ox : 0), H / 2 + (k === 0 ? this.oy : 0));
      if (k === 0) {
        g.rotate(this.rot);
        g.scale(this.scale, this.scale);
      }
      const aspect = ph.canvas ? ph.canvas.height / ph.canvas.width : 1.3;
      const w = ph.canvas ? W * 0.62 : W, h = w * aspect;
      this.drawPhoto(g, ph, -w / 2, -h / 2, w, h);
      g.restore();
    }
    // chrome
    g.fillStyle = 'rgba(0,0,0,0.55)';
    g.fillRect(0, 0, W, 150);
    g.fillRect(0, H - 170, W, 170);
    text(g, '‹ Library', 26, 108, 28, '#fff', 500);
    text(g, `${i + 1} of ${this.photos.length}`, W / 2, 108, 26, '#fff', 600, 'center');
    if (this.scale !== 1) text(g, `${this.scale.toFixed(1)}×`, W - 40, 108, 26, '#ffd60a', 600, 'right');
    glyph(g, 'share', 80, H - 95, 54);
    g.save();
    if (this.photos[i]?.fav) {
      g.fillStyle = '#ff375f';
      g.strokeStyle = '#ff375f';
    }
    glyph(g, 'heart', W / 2, H - 95, 54);
    g.restore();
    glyph(g, 'trash', W - 80, H - 95, 54);
  }

  update(dt: number) {
    this.grid.max = Math.max(0, 190 + Math.ceil(this.photos.length / 3) * 200 - H + 60);
    this.grid.update(dt);
    const k = 1 - Math.exp(-dt * 12);
    if (this.anim) {
      this.scale += (this.anim.scale - this.scale) * k;
      this.rot += (this.anim.rot - this.rot) * k;
      this.ox += (this.anim.ox - this.ox) * k;
      this.oy += (this.anim.oy - this.oy) * k;
      if (Math.abs(this.anim.scale - this.scale) < 0.002 && Math.abs(this.anim.ox - this.ox) < 0.5) {
        Object.assign(this, this.anim);
        this.anim = null;
      }
    }
    if (this.swipeTarget !== null) {
      this.swipe += (this.swipeTarget - this.swipe) * k;
      if (Math.abs(this.swipeTarget - this.swipe) < 1) {
        if (this.swipeTarget !== 0 && this.viewer !== null) {
          this.viewer = clamp(this.viewer - Math.sign(this.swipeTarget), 0, this.photos.length - 1);
        }
        this.swipe = 0;
        this.swipeTarget = null;
      }
    }
    if (this.viewer !== null && this.viewer >= this.photos.length) this.viewer = this.photos.length ? this.photos.length - 1 : null;
  }

  tap(p: Pt, count: number) {
    if (this.viewer === null) {
      const s = (W - 8) / 3;
      const y = p.y + this.grid.pos - 190;
      const i = Math.floor(y / (s + 4)) * 3 + Math.floor(p.x / (s + 4));
      if (y >= 0 && this.photos[i]) {
        this.openViewer(i);
        this.os.log(`open photo ${i + 1}`);
      }
      return;
    }
    if (p.y < 150 && p.x < 220) return void this.back();
    if (p.y > H - 170) {
      if (p.x < 160) return this.share();
      if (p.x > W - 160) return this.remove();
      if (Math.abs(p.x - W / 2) < 80) {
        const ph = this.photos[this.viewer];
        ph.fav = !ph.fav;
        this.os.log(ph.fav ? 'favourite' : 'unfavourite');
      }
      return;
    }
    if (count === 2) {
      const zoomed = this.scale > 1.05;
      this.anim = zoomed
        ? { scale: 1, rot: 0, ox: 0, oy: 0 }
        : { scale: 2.5, rot: this.rot, ox: (W / 2 - p.x) * 1.5, oy: (H / 2 - p.y) * 1.5 };
      this.os.log(zoomed ? 'zoom out' : 'zoom in 2.5×');
    }
  }

  openViewer(i: number) {
    this.viewer = i;
    this.scale = 1;
    this.rot = this.ox = this.oy = 0;
  }

  share() {
    this.os.log('share sheet');
    const send = (to: string) => () => {
      this.os.toast(`Sent to ${to}`);
      this.os.log(`shared to ${to}`);
    };
    this.os.showSheet(
      [
        { label: 'Messages', icon: 'phone', color: '#34c759', action: send('Messages') },
        { label: 'Mail', icon: 'share', color: '#0a84ff', action: send('Mail') },
        { label: 'Notes', icon: 'notes', color: '#f7c948', action: send('Notes') },
        { label: 'Copy Photo', icon: 'photos', color: '#8e8e93', action: send('clipboard') },
      ],
      'Share photo',
    );
  }

  remove() {
    this.os.log('delete prompt');
    this.os.showSheet([
      {
        label: 'Delete Photo',
        color: '#ff3b30',
        action: () => {
          if (this.viewer === null) return;
          this.photos.splice(this.viewer, 1);
          this.os.toast('Photo deleted');
          this.os.log('photo deleted');
          if (!this.photos.length) this.viewer = null;
        },
      },
    ]);
  }

  back() {
    if (this.viewer === null) return false;
    this.viewer = null;
    return true;
  }

  dragStart(_p: Pt, axis: Axis) {
    if (this.viewer === null) return axis === 'v';
    this.panMode = this.scale > 1.05;
    return true;
  }

  drag(dx: number, dy: number) {
    if (this.viewer === null) return this.grid.drag(-dy);
    if (this.panMode) {
      this.ox += dx;
      this.oy += dy;
    } else this.swipe += dx;
  }

  dragEnd(vx: number, vy: number) {
    if (this.viewer === null) return this.grid.release(-vy);
    if (this.panMode) return;
    const i = this.viewer;
    const dir = this.swipe < -W * 0.25 || vx < -800 ? -1 : this.swipe > W * 0.25 || vx > 800 ? 1 : 0;
    const ok = dir !== 0 && this.photos[i - dir];
    this.swipeTarget = ok ? dir * (W + 40) : 0;
    if (ok) this.os.log(dir < 0 ? 'next photo' : 'previous photo');
  }

  transformStart() {
    if (this.viewer === null) return false;
    this.anim = null;
    this.start = { scale: this.scale, rot: this.rot, ox: this.ox, oy: this.oy };
    return true;
  }

  transform(x: Xform) {
    this.scale = clamp(this.start.scale * x.scale, 0.5, 6);
    this.rot = this.start.rot + x.rot;
    this.ox = this.start.ox + x.dx;
    this.oy = this.start.oy + x.dy;
  }

  transformEnd() {
    const target = { scale: Math.max(1, this.scale), rot: Math.abs(this.rot) < 0.15 ? 0 : this.rot, ox: this.ox, oy: this.oy };
    if (target.scale === 1) (target.ox = 0), (target.oy = 0);
    this.anim = target;
    this.os.log(`zoom ${target.scale.toFixed(1)}×, rotate ${Math.round((target.rot * 180) / Math.PI)}°`);
  }
}

