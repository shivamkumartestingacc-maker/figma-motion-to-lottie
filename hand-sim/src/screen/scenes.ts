import type { G } from './draw.ts';

// Procedural "photographs" (also used as the camera viewfinder), so the Photos/Camera apps have real content.

const rnd = (seed: number) => {
  let s = seed * 9301 + 49297;
  return () => ((s = (s * 9301 + 49297) % 233280) / 233280);
};

const PALETTES: [string, string, string, string][] = [
  ['#ff9a5a', '#ffcf8a', '#5b3a6e', '#2c1b3a'], // sunset hills
  ['#7cc4f2', '#d9f0ff', '#1f6f8b', '#0f3d52'], // ocean
  ['#9ab7d6', '#eef4fb', '#4a5a6a', '#2b343e'], // mountains
  ['#141a3a', '#3b2a6b', '#20243c', '#0b0e1e'], // city night
  ['#a6d58d', '#e8f5d0', '#3f6b3a', '#203b20'], // meadow
  ['#f6c35b', '#ffe9b3', '#a2552e', '#5a2a16'], // desert
];

export function drawScene(g: G, seed: number, x: number, y: number, w: number, h: number, t = 0) {
  const pal = PALETTES[seed % PALETTES.length];
  const r = rnd(seed);
  g.save();
  g.beginPath();
  g.rect(x, y, w, h);
  g.clip();
  const sky = g.createLinearGradient(0, y, 0, y + h * 0.65);
  sky.addColorStop(0, pal[0]);
  sky.addColorStop(1, pal[1]);
  g.fillStyle = sky;
  g.fillRect(x, y, w, h);
  // sun / moon
  g.beginPath();
  g.arc(x + w * (0.3 + 0.4 * r()) + Math.sin(t * 0.3) * w * 0.02, y + h * (0.22 + 0.15 * r()), w * 0.09, 0, Math.PI * 2);
  g.fillStyle = seed % 6 === 3 ? '#f4f1d0' : 'rgba(255,248,220,0.9)';
  g.fill();
  if (seed % 6 === 3) {
    for (let i = 0; i < 60; i++) {
      g.fillStyle = `rgba(255,255,255,${0.3 + 0.7 * r()})`;
      g.fillRect(x + r() * w, y + r() * h * 0.5, 2, 2);
    }
  }
  // layered ridges
  for (let layer = 0; layer < 4; layer++) {
    const base = y + h * (0.45 + layer * 0.12);
    g.beginPath();
    g.moveTo(x, y + h);
    const amp = h * (seed % 6 === 2 ? 0.16 : 0.06) / (layer + 1);
    const ph = r() * 10 + t * 0.05 * (layer + 1);
    for (let i = 0; i <= 40; i++) {
      const px = x + (w * i) / 40;
      const py = base - Math.abs(Math.sin(i * 0.35 + ph) * amp + Math.sin(i * 0.9 + ph * 2) * amp * 0.4);
      g.lineTo(px, py);
    }
    g.lineTo(x + w, y + h);
    g.closePath();
    const k = layer / 3;
    g.fillStyle = mix(pal[2], pal[3], k);
    g.fill();
  }
  if (seed % 6 === 3) {
    // skyline windows
    for (let i = 0; i < 14; i++) {
      const bw = w * (0.05 + 0.05 * r()), bh = h * (0.15 + 0.3 * r()), bx = x + r() * w;
      g.fillStyle = '#0b0e1e';
      g.fillRect(bx, y + h - bh, bw, bh);
      for (let k = 0; k < 12; k++) {
        g.fillStyle = r() > 0.5 ? '#ffd27a' : '#2a2f4a';
        g.fillRect(bx + 4 + (k % 3) * (bw / 3), y + h - bh + 8 + Math.floor(k / 3) * 14, 4, 6);
      }
    }
  }
  g.restore();
}

function mix(a: string, b: string, t: number) {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  return `rgb(${pa.map((v, i) => Math.round(v + (pb[i] - v) * t)).join(',')})`;
}
