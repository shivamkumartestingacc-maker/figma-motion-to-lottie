// Hand pose = flat map of joint angles (radians). Flat keys make lerp, IK, sliders and storage trivial.

export const FINGERS = ['thumb', 'index', 'middle', 'ring', 'pinky'] as const;
export type Finger = (typeof FINGERS)[number];
export type Pose = Record<string, number>;

export interface ParamDef {
  key: string;
  label: string;
  min: number;
  max: number;
}

const finger = (f: Finger, name: string): ParamDef[] => [
  { key: `${f}.0`, label: `${name} base`, min: -0.35, max: 1.6 },
  { key: `${f}.1`, label: `${name} middle`, min: 0, max: 1.9 },
  { key: `${f}.2`, label: `${name} tip`, min: -0.15, max: 1.4 },
  { key: `${f}.spread`, label: `${name} spread`, min: -0.35, max: 0.4 },
];

export const PARAMS: ParamDef[] = [
  { key: 'thumb.0', label: 'Thumb base (CMC)', min: -0.5, max: 1.1 },
  { key: 'thumb.1', label: 'Thumb middle (MCP)', min: -0.4, max: 1.1 },
  { key: 'thumb.2', label: 'Thumb tip (IP)', min: -0.5, max: 1.4 },
  { key: 'thumb.spread', label: 'Thumb spread', min: -0.6, max: 0.9 },
  { key: 'thumb.opp', label: 'Thumb opposition', min: -0.4, max: 1.2 },
  ...finger('index', 'Index'),
  ...finger('middle', 'Middle'),
  ...finger('ring', 'Ring'),
  ...finger('pinky', 'Little'),
  { key: 'wrist.pitch', label: 'Wrist flex', min: -1.1, max: 1.1 },
  { key: 'wrist.yaw', label: 'Wrist deviation', min: -0.45, max: 0.45 },
  { key: 'wrist.roll', label: 'Wrist rotation', min: -1.4, max: 1.4 },
];

export const PARAM_BY_KEY: Record<string, ParamDef> = Object.fromEntries(PARAMS.map((p) => [p.key, p]));

export const clampParam = (key: string, v: number) => {
  const d = PARAM_BY_KEY[key];
  return d ? Math.min(d.max, Math.max(d.min, v)) : v;
};

export const zeroPose = (): Pose => Object.fromEntries(PARAMS.map((p) => [p.key, 0]));

export const lerpPose = (a: Pose, b: Pose, t: number): Pose => {
  const out: Pose = {};
  for (const p of PARAMS) out[p.key] = (a[p.key] ?? 0) + ((b[p.key] ?? 0) - (a[p.key] ?? 0)) * t;
  return out;
};

// Natural coupling: one "bend" value drives base/middle/tip like a real finger curl.
export const BEND_RATIO: Record<Finger, [number, number, number]> = {
  thumb: [0.55, 0.8, 1.0],
  index: [0.9, 1.15, 0.8],
  middle: [0.9, 1.15, 0.8],
  ring: [0.9, 1.15, 0.8],
  pinky: [0.9, 1.15, 0.8],
};

export const bendOf = (pose: Pose, f: Finger) => {
  const r = BEND_RATIO[f];
  return ((pose[`${f}.0`] ?? 0) / r[0] + (pose[`${f}.1`] ?? 0) / r[1] + (pose[`${f}.2`] ?? 0) / r[2]) / 3;
};

export const setBend = (pose: Pose, f: Finger, b: number) => {
  const r = BEND_RATIO[f];
  for (let j = 0; j < 3; j++) pose[`${f}.${j}`] = clampParam(`${f}.${j}`, b * r[j]);
};

// Global finger spread distributes abduction across the four fingers.
export const SPREAD_SHARE: Record<Exclude<Finger, 'thumb'>, number> = { index: 1, middle: 0.15, ring: 0.7, pinky: 1.3 };

export const setFingerSpread = (pose: Pose, s: number) => {
  for (const f of ['index', 'middle', 'ring', 'pinky'] as const) pose[`${f}.spread`] = clampParam(`${f}.spread`, s * SPREAD_SHARE[f]);
};

export const fingerSpreadOf = (pose: Pose) => (pose['index.spread'] ?? 0);

const make = (vals: Pose): Pose => ({ ...zeroPose(), ...vals });
const curlAll = (b: number, extra: Pose = {}): Pose => {
  const p = zeroPose();
  for (const f of FINGERS) setBend(p, f, b);
  return { ...p, ...extra };
};

export const POSE_PRESETS: Record<string, Pose> = {
  Relaxed: curlAll(0.28, { 'thumb.0': 0.1, 'thumb.spread': 0.15, 'index.spread': 0.04, 'pinky.spread': 0.08 }),
  Open: make({ 'index.spread': 0.25, 'middle.spread': 0.03, 'ring.spread': 0.18, 'pinky.spread': 0.33, 'thumb.spread': 0.6, 'thumb.0': -0.2 }),
  Fist: { ...curlAll(1.3), 'thumb.0': 0.85, 'thumb.1': 0.55, 'thumb.2': 0.6, 'thumb.opp': 0.5, 'thumb.spread': -0.35 },
  Point: { ...curlAll(1.25), 'index.0': 0.05, 'index.1': 0.08, 'index.2': 0.05, 'thumb.0': 0.5, 'thumb.1': 0.4, 'thumb.2': 0.4, 'thumb.opp': 0.5 },
  'Pinch ready': { ...curlAll(0.9), 'index.0': 0.45, 'index.1': 0.5, 'index.2': 0.3, 'thumb.0': 0.35, 'thumb.spread': 0.5, 'thumb.opp': 0.7, 'thumb.1': 0.2, 'thumb.2': 0.2 },
  'Thumbs up': { ...curlAll(1.35), 'thumb.0': -0.2, 'thumb.spread': 0.2 },
  Peace: { ...curlAll(1.3), 'index.0': 0, 'index.1': 0.05, 'middle.0': 0, 'middle.1': 0.05, 'index.spread': 0.3, 'middle.spread': -0.2, 'thumb.0': 0.6, 'thumb.1': 0.5, 'thumb.opp': 0.6 },
};
