import { clamp, fillRR, glyph, inRect, rr, text, type G, type Pt } from '../draw.ts';
import { drawScene } from '../scenes.ts';
import { H, W, type App, type Axis, type PhoneOS, type Xform } from '../os.ts';

// ------------------------------------------------------------------ Camera
export class CameraApp implements App {
  id = 'camera' as const;
  title = 'Camera';
  icon = 'camera';
  color: [string, string] = ['#8e8e93', '#48484a'];
  dark = true;
  zoom = 1;
  lens = 2;
  pressed = false;
  last: HTMLCanvasElement | null = null;
  private z0 = 1;

  constructor(private os: PhoneOS) {}

  reset() {
    this.zoom = 1;
    this.last = null;
  }

  private drawView(g: G, x: number, y: number, w: number, h: number) {
    g.save();
    g.beginPath();
    g.rect(x, y, w, h);
    g.clip();
    g.translate(x + w / 2, y + h / 2);
    g.scale(this.zoom, this.zoom);
    drawScene(g, this.lens, -w / 2, -h / 2, w, h, this.os.now);
    g.restore();
  }

  draw(g: G) {
    g.fillStyle = '#000';
    g.fillRect(0, 0, W, H);
    this.drawView(g, 0, 150, W, 800);
    g.strokeStyle = 'rgba(255,255,255,0.35)';
    g.lineWidth = 1;
    for (const k of [1, 2]) {
      g.beginPath();
      g.moveTo((W * k) / 3, 150);
      g.lineTo((W * k) / 3, 950);
      g.moveTo(0, 150 + (800 * k) / 3);
      g.lineTo(W, 150 + (800 * k) / 3);
      g.stroke();
    }
    fillRR(g, W / 2 - 40, 900, 80, 40, 20, 'rgba(0,0,0,0.5)');
    text(g, `${this.zoom.toFixed(1)}×`, W / 2, 920, 22, '#ffd60a', 600, 'center');
    text(g, 'PHOTO', W / 2, 990, 24, '#ffd60a', 700, 'center');
    g.beginPath();
    g.arc(W / 2, 1110, 72, 0, Math.PI * 2);
    g.fillStyle = '#fff';
    g.fill();
    g.beginPath();
    g.arc(W / 2, 1110, this.pressed ? 52 : 60, 0, Math.PI * 2);
    g.lineWidth = 5;
    g.strokeStyle = '#000';
    g.stroke();
    if (this.last) {
      g.save();
      rr(g, 60, 1070, 80, 80, 12);
      g.clip();
      g.drawImage(this.last, 60, 1070, 80, 80 * (this.last.height / this.last.width));
      g.restore();
    } else fillRR(g, 60, 1070, 80, 80, 12, '#333');
  }

  down(p: Pt) {
    this.pressed = Math.hypot(p.x - W / 2, p.y - 1110) < 80;
  }
  up() {
    this.pressed = false;
  }

  tap(p: Pt) {
    if (Math.hypot(p.x - W / 2, p.y - 1110) < 80) return this.capture();
    if (inRect(p, 60, 1070, 80, 80) && this.last) this.os.open('photos');
  }

  capture() {
    const c = document.createElement('canvas');
    c.width = 600;
    c.height = 800;
    const g = c.getContext('2d')!;
    this.drawView(g, 0, 0, 600, 800);
    this.last = c;
    this.os.addPhoto({ kind: 'capture', seed: this.lens, canvas: c });
    this.os.flashUntil = this.os.now + 0.15;
    this.os.log('photo captured');
  }

  dragStart(_p: Pt, axis: Axis) {
    return axis === 'h';
  }
  dragEnd(vx: number) {
    this.lens = ((this.lens + (vx < 0 ? 1 : 5)) % 6) || 6;
    this.os.log('switch scene');
  }

  transformStart() {
    this.z0 = this.zoom;
    return true;
  }
  transform(x: Xform) {
    this.zoom = clamp(this.z0 * x.scale, 1, 5);
  }
  transformEnd() {
    this.os.log(`camera zoom ${this.zoom.toFixed(1)}×`);
  }
}

// ------------------------------------------------------------------ Music
export class MusicApp implements App {
  id = 'music' as const;
  title = 'Music';
  icon = 'music';
  color: [string, string] = ['#ff5f6d', '#d81b60'];
  dark = false;
  playing = false;
  pos = 37;
  len = 214;
  track = 0;
  pressed: string | null = null;
  private volDrag = false;
  private tracks = [['Midnight Drive', 'Nova Lights'], ['Paper Planes', 'Koto Sun'], ['Glass Hours', 'Mira Vale']];

  constructor(private os: PhoneOS) {}

  reset() {
    this.playing = false;
    this.pos = 37;
    this.track = 0;
  }

  private btn(p: Pt) {
    for (const [id, x] of [['prev', 150], ['play', 300], ['next', 450]] as const) if (Math.hypot(p.x - x, p.y - 900) < 70) return id;
    return null;
  }

  draw(g: G) {
    g.fillStyle = '#fbfbfd';
    g.fillRect(0, 0, W, H);
    const s = this.playing ? 1 : 0.86;
    const size = 440 * s;
    const grd = g.createLinearGradient(80, 160, 520, 600);
    grd.addColorStop(0, ['#ff9966', '#56ccf2', '#a18cd1'][this.track]);
    grd.addColorStop(1, ['#ff5e62', '#2f80ed', '#fbc2eb'][this.track]);
    g.save();
    g.shadowColor = 'rgba(0,0,0,0.25)';
    g.shadowBlur = 40;
    fillRR(g, W / 2 - size / 2, 380 - size / 2, size, size, 24, grd);
    g.restore();
    g.globalAlpha = 0.3;
    for (let i = 0; i < 5; i++) {
      g.beginPath();
      g.arc(W / 2, 380, 40 + i * 38 * s, 0, Math.PI * 2);
      g.strokeStyle = '#fff';
      g.lineWidth = 3;
      g.stroke();
    }
    g.globalAlpha = 1;
    const [t, a] = this.tracks[this.track];
    text(g, t, 50, 680, 36, '#111', 700);
    text(g, a, 50, 726, 28, '#ff2d55', 500);
    fillRR(g, 50, 780, 500, 8, 4, '#ddd');
    fillRR(g, 50, 780, (500 * this.pos) / this.len, 8, 4, '#555');
    const f = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
    text(g, f(this.pos), 50, 812, 20, '#888');
    text(g, `-${f(this.len - this.pos)}`, 550, 812, 20, '#888', 400, 'right');
    for (const [id, x, gl] of [['prev', 150, 'prev'], ['play', 300, this.playing ? 'pause' : 'play'], ['next', 450, 'next']] as const) {
      g.save();
      g.fillStyle = '#111';
      if (this.pressed === id) {
        g.beginPath();
        g.arc(x, 900, 66, 0, Math.PI * 2);
        g.fillStyle = 'rgba(0,0,0,0.08)';
        g.fill();
      }
      g.restore();
      g.save();
      g.translate(x, 900);
      const k = this.pressed === id ? 0.85 : 1;
      g.scale(k, k);
      g.fillStyle = '#111';
      drawDark(g, gl, id === 'play' ? 90 : 70);
      g.restore();
    }
    fillRR(g, 90, 1030, 420, 8, 4, '#ddd');
    fillRR(g, 90, 1030, 420 * this.os.volume, 8, 4, '#555');
    g.beginPath();
    g.arc(90 + 420 * this.os.volume, 1034, 16, 0, Math.PI * 2);
    g.fillStyle = '#fff';
    g.fill();
    g.strokeStyle = '#ccc';
    g.stroke();
  }

  update(dt: number) {
    if (this.playing) {
      this.pos += dt;
      if (this.pos > this.len) (this.pos = 0), (this.track = (this.track + 1) % 3);
    }
  }

  down(p: Pt) {
    this.pressed = this.btn(p);
  }
  up() {
    this.pressed = null;
  }

  tap(p: Pt) {
    const b = this.btn(p);
    if (b === 'play') {
      this.playing = !this.playing;
      this.os.log(this.playing ? 'play' : 'pause');
    } else if (b) {
      this.track = (this.track + (b === 'next' ? 1 : 2)) % 3;
      this.pos = 0;
      this.os.log(b === 'next' ? 'next track' : 'previous track');
    } else if (Math.abs(p.y - 1034) < 40) {
      this.os.volume = clamp((p.x - 90) / 420, 0, 1);
    }
  }

  dragStart(p: Pt, axis: Axis) {
    this.volDrag = axis === 'h' && Math.abs(p.y - 1034) < 50;
    return this.volDrag;
  }
  drag(dx: number) {
    if (this.volDrag) this.os.volume = clamp(this.os.volume + dx / 420, 0, 1);
  }
  dragEnd() {
    this.os.log(`volume ${Math.round(this.os.volume * 100)}%`);
  }
}

/** glyph() draws white; darken it for light backgrounds. */
function drawDark(g: G, kind: string, s: number) {
  g.save();
  g.filter = 'brightness(0.07)';
  glyph(g, kind, 0, 0, s);
  g.restore();
}

// ------------------------------------------------------------------ Settings
type Row = { label: string; key?: 'wifi' | 'bt' | 'airplane' | 'dnd'; page?: string; color: string; icon: string };

export class SettingsApp implements App {
  id = 'settings' as const;
  title = 'Settings';
  icon = 'settings';
  color: [string, string] = ['#a1a5ad', '#6d727b'];
  dark = false;
  page: string | null = null;
  pressedRow = -1;
  private sliderDrag = false;
  rows: Row[] = [
    { label: 'Airplane Mode', key: 'airplane', color: '#ff9f0a', icon: 'plane' },
    { label: 'Wi-Fi', key: 'wifi', color: '#0a84ff', icon: 'wifi' },
    { label: 'Bluetooth', key: 'bt', color: '#0a84ff', icon: 'bt' },
    { label: 'Focus', key: 'dnd', color: '#5e5ce6', icon: 'moon' },
    { label: 'Display & Brightness', page: 'Display & Brightness', color: '#0a84ff', icon: 'flash' },
    { label: 'Sounds & Haptics', page: 'Sounds & Haptics', color: '#ff375f', icon: 'music' },
    { label: 'General', page: 'General', color: '#8e8e93', icon: 'settings' },
  ];

  constructor(private os: PhoneOS) {}

  reset() {
    this.page = null;
  }

  private rowY(i: number) {
    return 230 + i * 100 + (i >= 4 ? 40 : 0);
  }

  draw(g: G) {
    g.fillStyle = '#f2f2f7';
    g.fillRect(0, 0, W, H);
    if (this.page) return this.drawPage(g);
    text(g, 'Settings', 36, 150, 56, '#111', 700);
    this.rows.forEach((r, i) => {
      const y = this.rowY(i);
      fillRR(g, 24, y, W - 48, 92, 14, this.pressedRow === i ? '#e2e2e7' : '#fff');
      fillRR(g, 44, y + 20, 52, 52, 12, r.color);
      glyph(g, r.icon, 70, y + 46, 34);
      text(g, r.label, 120, y + 46, 28, '#111', 400);
      if (r.key) {
        const on = this.os.toggles[r.key];
        fillRR(g, W - 140, y + 26, 90, 50, 25, on ? '#34c759' : '#e5e5ea');
        g.beginPath();
        g.arc(on ? W - 75 : W - 115, y + 51, 22, 0, Math.PI * 2);
        g.fillStyle = '#fff';
        g.fill();
      } else text(g, '›', W - 56, y + 46, 40, '#c4c4c7', 400);
    });
  }

  private drawPage(g: G) {
    text(g, '‹ Settings', 26, 100, 28, '#0a84ff', 500);
    text(g, this.page!, W / 2, 100, 30, '#111', 600, 'center');
    if (this.page === 'General') {
      ['Name: Studio Phone', 'Software: 1.0', 'Model: Hand Sim', 'Storage: 128 GB'].forEach((s, i) => {
        fillRR(g, 24, 200 + i * 100, W - 48, 92, 14, '#fff');
        text(g, s, 50, 246 + i * 100, 28, '#111');
      });
      return;
    }
    const isDisplay = this.page === 'Display & Brightness';
    const v = isDisplay ? this.os.brightness : this.os.volume;
    fillRR(g, 24, 200, W - 48, 160, 14, '#fff');
    text(g, isDisplay ? 'Brightness' : 'Ringer volume', 50, 250, 26, '#666');
    fillRR(g, 60, 310, 480, 8, 4, '#ddd');
    fillRR(g, 60, 310, 480 * v, 8, 4, '#0a84ff');
    g.beginPath();
    g.arc(60 + 480 * v, 314, 20, 0, Math.PI * 2);
    g.fillStyle = '#fff';
    g.fill();
    g.strokeStyle = '#bbb';
    g.stroke();
  }

  private rowAt(p: Pt) {
    return this.rows.findIndex((_, i) => inRect(p, 24, this.rowY(i), W - 48, 92));
  }

  down(p: Pt) {
    this.pressedRow = this.page ? -1 : this.rowAt(p);
  }
  up() {
    this.pressedRow = -1;
  }

  tap(p: Pt) {
    if (this.page) {
      if (p.y < 150 && p.x < 250) this.back();
      return;
    }
    const i = this.rowAt(p);
    const r = this.rows[i];
    if (!r) return;
    if (r.key) {
      this.os.toggles[r.key] = !this.os.toggles[r.key];
      this.os.log(`${r.label} ${this.os.toggles[r.key] ? 'on' : 'off'}`);
    } else if (r.page) {
      this.page = r.page;
      this.os.log(`open ${r.page}`);
    }
  }

  back() {
    if (!this.page) return false;
    this.page = null;
    return true;
  }

  dragStart(p: Pt, axis: Axis) {
    this.sliderDrag = !!this.page && this.page !== 'General' && axis === 'h' && Math.abs(p.y - 314) < 60;
    return this.sliderDrag;
  }
  drag(dx: number) {
    if (this.page === 'Display & Brightness') this.os.brightness = clamp(this.os.brightness + dx / 480, 0.05, 1);
    else this.os.volume = clamp(this.os.volume + dx / 480, 0, 1);
  }
}

// ------------------------------------------------------------------ Phone
export class PhoneApp implements App {
  id = 'phone' as const;
  title = 'Phone';
  icon = 'phone';
  color: [string, string] = ['#5ef47a', '#1db94a'];
  dark = false;
  pressedRow = -1;
  contacts = ['Alex Morgan', 'Priya Shah', 'Jordan Lee', 'Sam Okafor', 'Mia Chen', 'Leo Rossi'];

  constructor(private os: PhoneOS) {}

  draw(g: G) {
    g.fillStyle = '#fff';
    g.fillRect(0, 0, W, H);
    text(g, 'Recents', 36, 150, 56, '#111', 700);
    this.contacts.forEach((c, i) => {
      const y = 220 + i * 110;
      if (this.pressedRow === i) {
        g.fillStyle = '#ececf0';
        g.fillRect(0, y, W, 110);
      }
      g.beginPath();
      g.arc(80, y + 55, 36, 0, Math.PI * 2);
      g.fillStyle = '#c7c7cc';
      g.fill();
      text(g, c.split(' ').map((s) => s[0]).join(''), 80, y + 56, 26, '#fff', 600, 'center');
      text(g, c, 140, y + 40, 30, '#111', 500);
      text(g, i % 2 ? 'mobile' : 'FaceTime audio', 140, y + 78, 22, '#8e8e93');
      text(g, ['9:12', '8:40', 'Yesterday', 'Yesterday', 'Mon', 'Sun'][i], W - 40, y + 40, 22, '#8e8e93', 400, 'right');
    });
  }

  private row(p: Pt) {
    const i = Math.floor((p.y - 220) / 110);
    return p.y >= 220 && i < this.contacts.length ? i : -1;
  }

  down(p: Pt) {
    this.pressedRow = this.row(p);
  }
  up() {
    this.pressedRow = -1;
  }

  tap(p: Pt) {
    const i = this.row(p);
    if (i < 0) return;
    this.os.call = { phase: 'active', name: this.contacts[i], t0: this.os.now };
    this.os.log(`calling ${this.contacts[i]}`);
  }
}
