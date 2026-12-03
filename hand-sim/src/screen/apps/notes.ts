import { fillRR, FONT, inRect, layoutText, text, type G, type Pt } from '../draw.ts';
import { H, W, type App, type Axis, type PhoneOS } from '../os.ts';

// Notes: real text editing — caret, word/paragraph selection, handles, copy/paste, select all, highlight, keyboard.

const INITIAL = 'Gesture study\n\nThe quick brown fox jumps over the lazy dog. Hands are our most expressive tool, and phones are where they work hardest.\n\nTap to place the cursor. Long-press a word to select it.';
const TX = 40, TY = 170, TW = W - 80, LH = 46, FS = 30;
const KB_TOP = H - 540;
const ROWS = ['qwertyuiop', 'asdfghjkl', '^zxcvbnm<', '# _>'];

interface Key {
  k: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export class NotesApp implements App {
  id = 'notes' as const;
  title = 'Notes';
  icon = 'notes';
  color: [string, string] = ['#ffd95a', '#f5b400'];
  dark = false;
  text = INITIAL;
  caret = INITIAL.length;
  sel: [number, number] | null = null;
  highlights: [number, number][] = [];
  menu: { label: string; x: number; y: number; w: number }[] = [];
  shift = false;
  pressedKey: Key | null = null;
  private handle: 0 | 1 | null = null;
  private anchor = 0;
  private keys: Key[] = [];
  private lines: ReturnType<typeof layoutText> = [];

  constructor(private os: PhoneOS) {
    let y = KB_TOP + 20;
    for (const row of ROWS) {
      const kw = 53, gap = 6;
      if (row === '# _>') {
        this.keys.push({ k: '#', x: 6, y, w: 120, h: 96 }, { k: ' ', x: 132, y, w: 330, h: 96 }, { k: '\n', x: 468, y, w: 126, h: 96 });
      } else {
        const special = row.startsWith('^');
        const total = special ? 7 * (kw + gap) + 2 * 80 + gap : row.length * (kw + gap) - gap;
        let x = (W - total) / 2;
        for (const ch of row) {
          const w = ch === '^' || ch === '<' ? 80 : kw;
          this.keys.push({ k: ch, x, y, w, h: 96 });
          x += w + gap + (ch === '^' ? 0 : 0);
        }
      }
      y += 108;
    }
  }

  reset() {
    this.text = INITIAL;
    this.caret = INITIAL.length;
    this.sel = null;
    this.highlights = [];
    this.menu = [];
    this.shift = false;
    this.handle = null;
  }

  // ---- layout helpers
  private layout(g: G) {
    this.lines = layoutText(g, this.text, TW, `400 ${FS}px ${FONT}`);
  }

  private posOf(i: number) {
    for (let l = 0; l < this.lines.length; l++) {
      const ln = this.lines[l];
      if (i <= ln.end || l === this.lines.length - 1) {
        const k = Math.max(0, Math.min(ln.xs.length - 1, i - ln.start));
        return { x: TX + ln.xs[k], y: TY + l * LH };
      }
    }
    return { x: TX, y: TY };
  }

  indexAt(p: Pt) {
    const l = Math.max(0, Math.min(this.lines.length - 1, Math.floor((p.y - TY + LH / 2) / LH)));
    const ln = this.lines[l];
    let best = 0, bd = Infinity;
    ln.xs.forEach((x, k) => {
      const d = Math.abs(TX + x - p.x);
      if (d < bd) (bd = d), (best = k);
    });
    return ln.start + best;
  }

  private wordAt(i: number): [number, number] {
    let a = i, b = i;
    while (a > 0 && /\w/.test(this.text[a - 1])) a--;
    while (b < this.text.length && /\w/.test(this.text[b])) b++;
    if (a === b && b < this.text.length) b++;
    return [a, b];
  }

  private paragraphAt(i: number): [number, number] {
    const a = this.text.lastIndexOf('\n', i - 1) + 1;
    let b = this.text.indexOf('\n', i);
    if (b < 0) b = this.text.length;
    return [a, b];
  }

  private inText(p: Pt) {
    return p.y > TY - LH && p.y < KB_TOP - 20;
  }

  private select(r: [number, number], why: string) {
    this.sel = r;
    this.caret = r[1];
    this.showMenu();
    this.os.log(`${why}: “${this.text.slice(r[0], r[1]).slice(0, 24)}”`);
  }

  private showMenu() {
    const items = this.sel ? ['Cut', 'Copy', 'Paste', 'Select All', 'Highlight'] : ['Paste', 'Select All'];
    const labels = items.filter((l) => l !== 'Paste' || this.os.clipboard);
    const anchor = this.posOf(this.sel ? this.sel[0] : this.caret);
    const g = this.os.g;
    g.font = `500 24px ${FONT}`;
    const widths = labels.map((l) => g.measureText(l).width + 34);
    const total = widths.reduce((a, b) => a + b, 0);
    let x = Math.max(12, Math.min(W - total - 12, anchor.x - total / 2));
    const y = Math.max(110, anchor.y - 100);
    this.menu = labels.map((label, i) => {
      const m = { label, x, y, w: widths[i] };
      x += widths[i];
      return m;
    });
  }

  private replaceSel(s: string) {
    const [a, b] = this.sel ?? [this.caret, this.caret];
    this.text = this.text.slice(0, a) + s + this.text.slice(b);
    this.caret = a + s.length;
    this.highlights = this.highlights.map(([x, y]) => [x > a ? x + s.length - (b - a) : x, y > a ? y + s.length - (b - a) : y] as [number, number]).filter(([x, y]) => y > x);
    this.sel = null;
    this.menu = [];
  }

  private menuAction(label: string) {
    const s = this.sel;
    switch (label) {
      case 'Copy':
        if (s) this.os.clipboard = this.text.slice(s[0], s[1]);
        this.menu = [];
        this.os.toast('Copied');
        break;
      case 'Cut':
        if (s) this.os.clipboard = this.text.slice(s[0], s[1]);
        this.replaceSel('');
        break;
      case 'Paste':
        this.replaceSel(this.os.clipboard);
        break;
      case 'Select All':
        this.select([0, this.text.length], 'select all');
        return this.os.log('select all');
      case 'Highlight':
        if (s) this.highlights.push([s[0], s[1]]);
        this.sel = null;
        this.menu = [];
        break;
    }
    this.os.log(label.toLowerCase());
  }

  // ---- drawing
  draw(g: G) {
    this.layout(g);
    g.fillStyle = '#fffdf6';
    g.fillRect(0, 0, W, H);
    text(g, '‹ Notes', 26, 100, 28, '#d29a00', 500);
    text(g, 'Done', W - 30, 100, 28, '#d29a00', 600, 'right');
    const rect = (a: number, b: number, color: string) => {
      for (let i = a; i < b; ) {
        const p = this.posOf(i);
        const line = this.lines.find((l) => i >= l.start && i <= l.end)!;
        const e = Math.min(b, line.end);
        const q = this.posOf(e);
        g.fillStyle = color;
        g.fillRect(p.x, p.y - LH / 2 + 4, Math.max(4, q.x - p.x), LH - 8);
        i = e === i ? i + 1 : e;
      }
    };
    for (const [a, b] of this.highlights) rect(a, b, 'rgba(255,214,10,0.55)');
    if (this.sel) rect(this.sel[0], this.sel[1], 'rgba(10,132,255,0.28)');
    this.lines.forEach((ln, l) => {
      const s = this.text.slice(ln.start, ln.end).replace('\n', '');
      text(g, s, TX, TY + l * LH, l === 0 && ln.start === 0 ? FS + 6 : FS, '#1c1c1e', l === 0 && ln.start === 0 ? 700 : 400);
    });
    if (this.sel) {
      for (const [k, i] of [[0, this.sel[0]], [1, this.sel[1]]] as const) {
        const p = this.posOf(i);
        g.fillStyle = '#0a84ff';
        g.fillRect(p.x - 2, p.y - LH / 2 + 2, 4, LH - 4);
        g.beginPath();
        g.arc(p.x, k === 0 ? p.y - LH / 2 - 4 : p.y + LH / 2 + 4, 9, 0, Math.PI * 2);
        g.fill();
      }
    } else if (Math.floor(this.os.now * 2) % 2 === 0) {
      const p = this.posOf(this.caret);
      g.fillStyle = '#d29a00';
      g.fillRect(p.x - 1.5, p.y - LH / 2 + 4, 3, LH - 8);
    }
    for (const m of this.menu) {
      fillRR(g, m.x, m.y, m.w, 60, 12, '#2c2c2e');
      text(g, m.label, m.x + m.w / 2, m.y + 30, 24, '#fff', 500, 'center');
    }
    // keyboard
    g.fillStyle = '#d1d3d9';
    g.fillRect(0, KB_TOP, W, H - KB_TOP);
    for (const k of this.keys) {
      const special = '^<#\n'.includes(k.k);
      fillRR(g, k.x, k.y, k.w, k.h - 10, 10, special ? '#acb0ba' : '#fff');
      const label = k.k === '^' ? '⇧' : k.k === '<' ? '⌫' : k.k === '#' ? '123' : k.k === ' ' ? 'space' : k.k === '\n' ? 'return' : this.shift ? k.k.toUpperCase() : k.k;
      text(g, label, k.x + k.w / 2, k.y + (k.h - 10) / 2, special || k.k === ' ' ? 24 : 34, '#111', 400, 'center');
    }
    const pk = this.pressedKey;
    if (pk && pk.k.length === 1 && /[a-z]/.test(pk.k)) {
      fillRR(g, pk.x - 14, pk.y - 110, pk.w + 28, 120, 16, '#fff');
      text(g, this.shift ? pk.k.toUpperCase() : pk.k, pk.x + pk.w / 2, pk.y - 52, 48, '#111', 400, 'center');
    }
  }

  // ---- input
  private keyAt(p: Pt) {
    return this.keys.find((k) => inRect(p, k.x - 3, k.y - 4, k.w + 6, k.h)) ?? null;
  }

  down(p: Pt) {
    this.pressedKey = this.keyAt(p);
  }

  up() {
    this.pressedKey = null;
  }

  tap(p: Pt, count: number) {
    const m = this.menu.find((m) => inRect(p, m.x, m.y, m.w, 60));
    if (m) return this.menuAction(m.label);
    const key = this.keyAt(p);
    if (key) return this.type(key.k);
    if (!this.inText(p)) {
      if (p.y < 140 && p.x < 200) this.os.back();
      return;
    }
    const i = this.indexAt(p);
    if (count === 2) return this.select(this.wordAt(i), 'select word');
    if (count >= 3) return this.select(this.paragraphAt(i), 'select paragraph');
    const atCaret = !this.sel && Math.abs(i - this.caret) <= 1;
    this.sel = null;
    this.caret = i;
    this.menu = [];
    if (atCaret && this.os.clipboard) this.showMenu();
    this.os.log(`cursor at ${i}`);
  }

  type(k: string) {
    if (k === '^') return void (this.shift = !this.shift);
    if (k === '#') return;
    if (k === '<') {
      if (this.sel) this.replaceSel('');
      else if (this.caret > 0) {
        this.text = this.text.slice(0, this.caret - 1) + this.text.slice(this.caret);
        this.caret--;
      }
      this.os.log('backspace');
      return;
    }
    const ch = this.shift ? k.toUpperCase() : k;
    this.shift = false;
    this.replaceSel(ch);
    this.os.log(`type “${k === '\n' ? '⏎' : k}”`);
  }

  longPress(p: Pt) {
    if (!this.inText(p)) return false;
    const i = this.indexAt(p);
    if (!this.sel && Math.abs(i - this.caret) <= 1 && this.os.clipboard) {
      this.showMenu();
      this.os.log('caret menu');
      return true;
    }
    const w = this.wordAt(i);
    this.anchor = w[0];
    this.select(w, 'select word');
    return true;
  }

  longDrag(p: Pt) {
    const i = this.indexAt(p);
    this.sel = i >= this.anchor ? [this.anchor, Math.max(i, this.anchor + 1)] : [i, this.anchor];
    this.menu = [];
  }

  longDragEnd() {
    if (this.sel) this.select(this.sel, 'selection');
  }

  dragStart(p: Pt, _axis: Axis) {
    if (!this.sel) {
      // drag from the caret moves it (cursor positioning)
      const c = this.posOf(this.caret);
      if (Math.hypot(p.x - c.x, p.y - c.y) < 50) {
        this.handle = null;
        this.anchor = -1;
        return true;
      }
      return false;
    }
    for (const k of [0, 1] as const) {
      const h = this.posOf(this.sel[k]);
      if (Math.hypot(p.x - h.x, p.y - h.y) < 55) {
        this.handle = k;
        this.anchor = this.sel[1 - k];
        this.menu = [];
        return true;
      }
    }
    return false;
  }

  drag(_dx: number, _dy: number, p: Pt) {
    if (this.anchor === -1) {
      this.caret = this.indexAt(p);
      return;
    }
    if (this.handle === null) return;
    const i = this.indexAt(p);
    this.sel = i >= this.anchor ? [this.anchor, Math.max(i, this.anchor + 1)] : [i, this.anchor];
  }

  dragEnd() {
    if (this.anchor === -1) {
      this.os.log(`cursor moved to ${this.caret}`);
      this.anchor = 0;
      return;
    }
    if (this.sel) this.select(this.sel, 'selection');
    this.handle = null;
  }

  /** Screen point of character i (used by gestures to aim at text). */
  pointOf(i: number) {
    this.layout(this.os.g);
    return this.posOf(i);
  }

  keyCenter(k: string) {
    const key = this.keys.find((x) => x.k === k);
    return key ? { x: key.x + key.w / 2, y: key.y + (key.h - 10) / 2 } : { x: W / 2, y: KB_TOP + 200 };
  }
}
