import { SW, SH, type Pt } from '../rig/HandRig.ts';

// Layout constants shared by the phone UI (rendering) and gestures (targets), in screen px.
export { SW, SH };

export const KB_TOP = 462;
const KEY_W = 30, KEY_GAP = 4, KEY_H = 46;
const ROW_Y = [KB_TOP + 38, KB_TOP + 94, KB_TOP + 150, KB_TOP + 206];

export interface KeyDef { id: string; label: string; x: number; y: number; w: number; h: number }

const row = (letters: string, x0: number, y: number): KeyDef[] =>
  letters.split('').map((c, i) => ({ id: c, label: c, x: x0 + i * (KEY_W + KEY_GAP), y: y - KEY_H / 2, w: KEY_W, h: KEY_H }));

export const KEYS: KeyDef[] = [
  ...row('qwertyuiop', 2, ROW_Y[0]),
  ...row('asdfghjkl', 19, ROW_Y[1]),
  { id: '.', label: '.', x: 7, y: ROW_Y[2] - KEY_H / 2, w: 42, h: KEY_H },
  ...row('zxcvbnm', 53, ROW_Y[2]),
  { id: 'back', label: '⌫', x: 291, y: ROW_Y[2] - KEY_H / 2, w: 42, h: KEY_H },
  { id: ' ', label: 'space', x: 6, y: ROW_Y[3] - KEY_H / 2, w: 244, h: KEY_H },
  { id: 'enter', label: 'return', x: 254, y: ROW_Y[3] - KEY_H / 2, w: 80, h: KEY_H },
];

export function keyCenter(id: string): Pt {
  const k = KEYS.find((x) => x.id === id) ?? KEYS.find((x) => x.id === ' ')!;
  // the space bar is wide: aim at its right part (reachable for a thumb holding on the right)
  if (k.id === ' ') return { x: 188, y: k.y + k.h / 2 };
  return { x: k.x + k.w / 2, y: k.y + k.h / 2 };
}

// Home screen grid
export const HOME = { cols: 4, rows: 3, cellW: 85, cellH: 112, top: 236, icon: 62 };
export const slotCenter = (slot: number): Pt => ({
  x: (slot % HOME.cols) * HOME.cellW + HOME.cellW / 2,
  y: HOME.top + Math.floor(slot / HOME.cols) * HOME.cellH + HOME.icon / 2 + 6,
});
export const slotAt = (p: Pt): number => {
  const c = Math.max(0, Math.min(HOME.cols - 1, Math.floor(p.x / HOME.cellW)));
  const r = Math.max(0, Math.min(HOME.rows - 1, Math.floor((p.y - HOME.top + 6) / HOME.cellH)));
  return r * HOME.cols + c;
};

export type AppId = 'feed' | 'gallery' | 'notes' | 'camera' | 'music' | 'phone';
export const APPS: Record<AppId, { name: string; color: string; glyph: string }> = {
  feed: { name: 'Feed', color: 'linear-gradient(145deg,#ff7a59,#e0364e)', glyph: '≣' },
  gallery: { name: 'Photos', color: 'linear-gradient(145deg,#ffd45a,#ff8a3d)', glyph: '▣' },
  notes: { name: 'Notes', color: 'linear-gradient(145deg,#ffe27a,#f1b81c)', glyph: '✎' },
  camera: { name: 'Camera', color: 'linear-gradient(145deg,#8e97a6,#4b5362)', glyph: '◉' },
  music: { name: 'Music', color: 'linear-gradient(145deg,#ff5f87,#c0225f)', glyph: '♪' },
  phone: { name: 'Phone', color: 'linear-gradient(145deg,#5fd97a,#1fa44a)', glyph: '✆' },
};
export const DEFAULT_SLOTS: (AppId | null)[] = ['feed', 'gallery', 'notes', 'camera', 'music', 'phone', null, null, null, null, null, null];

export const PHOTO_COUNT = 12;
export const photoStyle = (i: number): string => {
  const h = (i * 47 + 20) % 360;
  const h2 = (h + 70) % 360;
  const sun = 18 + ((i * 29) % 50);
  return `radial-gradient(circle at ${sun}% ${22 + (i % 3) * 8}%, hsl(${(h + 40) % 360} 95% 82%) 0 9%, transparent 10%),` +
    `linear-gradient(180deg, hsl(${h} 70% 62%) 0%, hsl(${h2} 65% 48%) 62%, hsl(${(h2 + 30) % 360} 45% 24%) 63%, hsl(${(h2 + 30) % 360} 50% 18%) 100%)`;
};

export const NOTE_DEFAULT = 'Studio notes: call the animator about the new hand rig. Ship the simulator by Friday and test every gesture twice.';
export const TRACKS = ['Golden Hour', 'Night Drive', 'Paper Planes'];
