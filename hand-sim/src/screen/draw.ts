// Canvas helpers shared by the phone OS and its apps.

export type G = CanvasRenderingContext2D;
export interface Pt {
  x: number;
  y: number;
}

export const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

export function rr(g: G, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.roundRect(x, y, w, h, r);
}

export function fillRR(g: G, x: number, y: number, w: number, h: number, r: number, fill: string | CanvasGradient) {
  rr(g, x, y, w, h, r);
  g.fillStyle = fill;
  g.fill();
}

export function text(g: G, s: string, x: number, y: number, size: number, color: string, weight = 400, align: CanvasTextAlign = 'left') {
  g.font = `${weight} ${size}px ${FONT}`;
  g.fillStyle = color;
  g.textAlign = align;
  g.textBaseline = 'middle';
  g.fillText(s, x, y);
}

export const inRect = (p: Pt, x: number, y: number, w: number, h: number) => p.x >= x && p.x <= x + w && p.y >= y && p.y <= y + h;

export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
export const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/** Wraps text into lines; returns per-line start index and per-char x offsets for hit-testing. */
export function layoutText(g: G, s: string, width: number, font: string) {
  g.font = font;
  const lines: { start: number; end: number; xs: number[] }[] = [];
  let i = 0;
  while (i <= s.length) {
    let end = i, lastBreak = -1, w = 0;
    while (end < s.length && s[end] !== '\n') {
      w = g.measureText(s.slice(i, end + 1)).width;
      if (w > width) break;
      if (s[end] === ' ') lastBreak = end;
      end++;
    }
    if (end < s.length && s[end] !== '\n' && lastBreak >= i) end = lastBreak + 1;
    const xs: number[] = [];
    for (let k = i; k <= end; k++) xs.push(g.measureText(s.slice(i, k)).width);
    lines.push({ start: i, end, xs });
    i = end < s.length && s[end] === '\n' ? end + 1 : end;
    if (end >= s.length) break;
  }
  if (!lines.length) lines.push({ start: 0, end: 0, xs: [0] });
  return lines;
}

/** 1-D inertial scroller with rubber banding. */
export class Scroller {
  pos = 0;
  vel = 0;
  dragging = false;
  constructor(public min = 0, public max = 0) {}
  drag(d: number) {
    const over = this.pos < this.min || this.pos > this.max;
    this.pos += over ? d * 0.4 : d;
    this.vel = 0;
    this.dragging = true;
  }
  release(v: number) {
    this.dragging = false;
    this.vel = v;
  }
  update(dt: number) {
    if (this.dragging) return;
    this.pos += this.vel * dt;
    this.vel *= Math.exp(-dt * 3.2);
    if (Math.abs(this.vel) < 5) this.vel = 0;
    const target = clamp(this.pos, this.min, this.max);
    if (target !== this.pos) {
      this.vel *= Math.exp(-dt * 20);
      this.pos += (target - this.pos) * (1 - Math.exp(-dt * 14));
      if (Math.abs(target - this.pos) < 0.3) this.pos = target;
    }
  }
  get moving() {
    return this.vel !== 0 || this.pos < this.min || this.pos > this.max;
  }
}

/** Simple vector glyphs for app icons. */
export function glyph(g: G, kind: string, cx: number, cy: number, s: number) {
  g.save();
  g.translate(cx, cy);
  g.scale(s / 100, s / 100);
  g.strokeStyle = '#fff';
  g.fillStyle = '#fff';
  g.lineWidth = 7;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  switch (kind) {
    case 'phone':
      g.beginPath();
      g.moveTo(-22, -30);
      g.quadraticCurveTo(-34, -24, -30, -8);
      g.quadraticCurveTo(-18, 22, 10, 32);
      g.quadraticCurveTo(26, 36, 32, 22);
      g.lineTo(18, 10);
      g.lineTo(8, 16);
      g.quadraticCurveTo(-8, 8, -14, -8);
      g.lineTo(-8, -18);
      g.closePath();
      g.fill();
      break;
    case 'camera':
      rr(g, -34, -20, 68, 46, 10);
      g.fill();
      rr(g, -14, -30, 28, 14, 4);
      g.fill();
      g.fillStyle = '#555';
      g.beginPath();
      g.arc(0, 3, 15, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#9aa';
      g.beginPath();
      g.arc(0, 3, 8, 0, Math.PI * 2);
      g.fill();
      break;
    case 'photos': {
      const cols = ['#f5b31b', '#f57d1f', '#e4374c', '#b03ea8', '#5a5ce0', '#2f9be8', '#35c25a', '#a2d23a'];
      for (let i = 0; i < 8; i++) {
        g.save();
        g.rotate((i * Math.PI) / 4);
        g.fillStyle = cols[i];
        g.globalAlpha = 0.85;
        rr(g, -9, -36, 18, 32, 9);
        g.fill();
        g.restore();
      }
      break;
    }
    case 'browse':
      g.beginPath();
      g.arc(0, 0, 32, 0, Math.PI * 2);
      g.stroke();
      g.beginPath();
      g.moveTo(14, -14);
      g.lineTo(4, 4);
      g.lineTo(-14, 14);
      g.lineTo(-4, -4);
      g.closePath();
      g.fill();
      break;
    case 'notes':
      for (let i = 0; i < 4; i++) {
        g.beginPath();
        g.moveTo(-26, -20 + i * 14);
        g.lineTo(i === 3 ? 6 : 26, -20 + i * 14);
        g.stroke();
      }
      break;
    case 'music':
      g.beginPath();
      g.moveTo(-8, 22);
      g.lineTo(-8, -26);
      g.lineTo(24, -32);
      g.lineTo(24, 14);
      g.stroke();
      g.beginPath();
      g.ellipse(-16, 24, 11, 9, -0.3, 0, Math.PI * 2);
      g.ellipse(16, 16, 11, 9, -0.3, 0, Math.PI * 2);
      g.fill();
      break;
    case 'settings':
      for (let i = 0; i < 8; i++) {
        g.save();
        g.rotate((i * Math.PI) / 4);
        rr(g, -7, -36, 14, 16, 3);
        g.fill();
        g.restore();
      }
      g.beginPath();
      g.arc(0, 0, 24, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#7d828a';
      g.beginPath();
      g.arc(0, 0, 11, 0, Math.PI * 2);
      g.fill();
      break;
    case 'share':
      g.beginPath();
      g.moveTo(0, 14);
      g.lineTo(0, -30);
      g.moveTo(-14, -16);
      g.lineTo(0, -30);
      g.lineTo(14, -16);
      g.stroke();
      g.beginPath();
      g.moveTo(-12, -6);
      g.lineTo(-24, -6);
      g.lineTo(-24, 32);
      g.lineTo(24, 32);
      g.lineTo(24, -6);
      g.lineTo(12, -6);
      g.stroke();
      break;
    case 'trash':
      g.beginPath();
      g.moveTo(-28, -20);
      g.lineTo(28, -20);
      g.moveTo(-10, -20);
      g.lineTo(-8, -30);
      g.lineTo(8, -30);
      g.lineTo(10, -20);
      g.moveTo(-22, -20);
      g.lineTo(-18, 32);
      g.lineTo(18, 32);
      g.lineTo(22, -20);
      g.moveTo(-6, -8);
      g.lineTo(-5, 20);
      g.moveTo(6, -8);
      g.lineTo(5, 20);
      g.stroke();
      break;
    case 'heart':
      g.beginPath();
      g.moveTo(0, 28);
      g.bezierCurveTo(-40, 0, -28, -34, 0, -14);
      g.bezierCurveTo(28, -34, 40, 0, 0, 28);
      g.stroke();
      break;
    case 'play':
      g.beginPath();
      g.moveTo(-14, -24);
      g.lineTo(26, 0);
      g.lineTo(-14, 24);
      g.closePath();
      g.fill();
      break;
    case 'pause':
      rr(g, -20, -24, 13, 48, 3);
      g.fill();
      rr(g, 7, -24, 13, 48, 3);
      g.fill();
      break;
    case 'next':
    case 'prev':
      if (kind === 'prev') g.scale(-1, 1);
      g.beginPath();
      g.moveTo(-26, -18);
      g.lineTo(0, 0);
      g.lineTo(-26, 18);
      g.closePath();
      g.moveTo(0, -18);
      g.lineTo(26, 0);
      g.lineTo(0, 18);
      g.closePath();
      g.fill();
      break;
    case 'flash':
      g.beginPath();
      g.moveTo(6, -34);
      g.lineTo(-18, 4);
      g.lineTo(0, 4);
      g.lineTo(-6, 34);
      g.lineTo(18, -6);
      g.lineTo(0, -6);
      g.closePath();
      g.fill();
      break;
    case 'wifi':
      for (let i = 0; i < 3; i++) {
        g.beginPath();
        g.arc(0, 20, 12 + i * 14, -Math.PI * 0.75, -Math.PI * 0.25);
        g.stroke();
      }
      g.beginPath();
      g.arc(0, 20, 4, 0, Math.PI * 2);
      g.fill();
      break;
    case 'bt':
      g.beginPath();
      g.moveTo(-14, -14);
      g.lineTo(14, 12);
      g.lineTo(0, 26);
      g.lineTo(0, -26);
      g.lineTo(14, -12);
      g.lineTo(-14, 14);
      g.stroke();
      break;
    case 'plane':
      g.beginPath();
      g.moveTo(0, -32);
      g.lineTo(5, -6);
      g.lineTo(30, 8);
      g.lineTo(5, 4);
      g.lineTo(4, 22);
      g.lineTo(12, 30);
      g.lineTo(-12, 30);
      g.lineTo(-4, 22);
      g.lineTo(-5, 4);
      g.lineTo(-30, 8);
      g.lineTo(-5, -6);
      g.closePath();
      g.fill();
      break;
    case 'moon':
      g.beginPath();
      g.arc(0, 0, 26, 0.6, Math.PI * 2 - 0.6 + Math.PI * 0.0);
      g.arc(12, -8, 20, Math.PI * 2 - 0.2, 0.9, true);
      g.fill();
      break;
    case 'lock':
      rr(g, -20, -4, 40, 32, 6);
      g.fill();
      g.beginPath();
      g.arc(0, -8, 13, Math.PI, 0);
      g.stroke();
      break;
    case 'end':
      g.rotate(Math.PI * 0.75);
      glyph(g, 'phone', 0, 0, 100);
      break;
  }
  g.restore();
}
