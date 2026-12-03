import { POSE_PRESETS, type Pose } from '../rig/pose.ts';
import type { Grip, HandPlacement, V3 } from './types.ts';

// Grip = phone placement + where each hand sits relative to the phone (phone-local metres).
// Left-hand grips are mirrors of right-hand ones.

const mirrorV = (v: V3, axis: 0 | 1): V3 => (axis === 0 ? [-v[0], v[1], v[2]] : [v[0], -v[1], v[2]]);

export function mirror(p: HandPlacement, axis: 0 | 1 = 0): HandPlacement {
  return {
    ...p,
    pos: mirrorV(p.pos, axis),
    finger: mirrorV(p.finger, axis),
    palm: mirrorV(p.palm, axis),
    anchors: p.anchors && Object.fromEntries(Object.entries(p.anchors).map(([k, v]) => [k, mirrorV(v as V3, axis)])),
  };
}

const holdPose = (extra: Pose = {}): Pose => ({
  ...POSE_PRESETS.Relaxed,
  'index.0': 0.9, 'index.1': 1.1, 'index.2': 0.7,
  'middle.0': 0.95, 'middle.1': 1.15, 'middle.2': 0.75,
  'ring.0': 1.0, 'ring.1': 1.15, 'ring.2': 0.75,
  'pinky.0': 1.05, 'pinky.1': 1.1, 'pinky.2': 0.7,
  'thumb.0': 0.45, 'thumb.spread': 0.35, 'thumb.1': 0.15, 'thumb.2': 0.1, 'thumb.opp': 0.3,
  ...extra,
});

const ONE_RIGHT: HandPlacement = {
  pos: [0.047, -0.092, -0.024],
  finger: [-0.42, 0.9, 0.08],
  palm: [-0.45, 0, 0.9],
  pose: holdPose(),
  anchors: {
    index: [-0.0372, 0.024, -0.0005],
    middle: [-0.0372, 0.0, -0.0005],
    ring: [-0.036, -0.024, -0.001],
    pinky: [-0.03, -0.05, -0.0046],
  },
};

const ONE_RIGHT_HIGH: HandPlacement = {
  ...ONE_RIGHT,
  pos: [0.047, -0.055, -0.024],
  anchors: {
    index: [-0.0372, 0.056, -0.0005],
    middle: [-0.0372, 0.034, -0.0005],
    ring: [-0.036, 0.012, -0.001],
    pinky: [-0.03, -0.014, -0.0046],
  },
};

const TWO_THUMB_RIGHT: HandPlacement = {
  pos: [0.05, -0.105, -0.026],
  finger: [-0.3, 0.95, 0.06],
  palm: [-0.55, 0, 0.83],
  pose: holdPose(),
  anchors: {
    index: [0.004, -0.01, -0.0046],
    middle: [0.0, -0.032, -0.0046],
    ring: [0.002, -0.052, -0.0046],
    pinky: [0.008, -0.068, -0.0046],
  },
};

const POINT_RIGHT: HandPlacement = {
  pos: [0.07, -0.06, 0.07],
  finger: [-0.25, 0.65, -0.72],
  palm: [-0.15, -0.72, -0.68],
  pose: { ...POSE_PRESETS.Point, 'index.0': 0.25, 'index.1': 0.3, 'index.2': 0.15 },
  free: true,
};

const PINCH_RIGHT: HandPlacement = {
  pos: [0.065, -0.07, 0.075],
  finger: [-0.3, 0.55, -0.78],
  palm: [-0.35, -0.75, -0.55],
  pose: { ...POSE_PRESETS['Pinch ready'] },
  free: true,
};

const LAND_RIGHT: HandPlacement = {
  pos: [-0.028, -0.112, -0.024],
  finger: [0.88, 0.42, 0.08],
  palm: [0.0, -0.45, 0.9],
  pose: holdPose(),
  anchors: {
    index: [0.0372, -0.03, -0.0005],
    middle: [0.03, -0.05, -0.0046],
    ring: [0.012, -0.06, -0.0046],
    pinky: [-0.006, -0.064, -0.0046],
  },
};

const PHONE_UP = { pos: [0, 0, 0] as V3, rot: [-0.22, 0, 0] as V3 };

export const GRIPS: Record<string, Grip> = {
  'right-one': {
    id: 'right-one',
    name: 'One hand (right)',
    phone: PHONE_UP,
    R: ONE_RIGHT,
    rest: { 'R.thumb': { x: 440, y: 840, h: 0.014 } },
    interactors: ['R.thumb', 'R.index'],
  },
  'right-one-high': {
    id: 'right-one-high',
    name: 'One hand (right, high)',
    phone: PHONE_UP,
    R: ONE_RIGHT_HIGH,
    rest: { 'R.thumb': { x: 430, y: 560, h: 0.014 } },
    interactors: ['R.thumb'],
  },
  'left-one': {
    id: 'left-one',
    name: 'One hand (left)',
    phone: PHONE_UP,
    L: mirror(ONE_RIGHT),
    rest: { 'L.thumb': { x: 160, y: 840, h: 0.014 } },
    interactors: ['L.thumb', 'L.index'],
  },
  'two-thumbs': {
    id: 'two-thumbs',
    name: 'Two hands (thumbs)',
    phone: PHONE_UP,
    R: TWO_THUMB_RIGHT,
    L: mirror(TWO_THUMB_RIGHT),
    rest: { 'R.thumb': { x: 430, y: 1000, h: 0.014 }, 'L.thumb': { x: 170, y: 1000, h: 0.014 } },
    interactors: ['R.thumb', 'L.thumb'],
  },
  'left-hold-right-index': {
    id: 'left-hold-right-index',
    name: 'Two hands (index)',
    phone: PHONE_UP,
    L: mirror(ONE_RIGHT),
    R: POINT_RIGHT,
    rest: { 'R.index': { x: 400, y: 760, h: 0.03 } },
    interactors: ['R.index'],
  },
  'left-hold-right-pinch': {
    id: 'left-hold-right-pinch',
    name: 'Two hands (pinch)',
    phone: PHONE_UP,
    L: mirror(ONE_RIGHT),
    R: PINCH_RIGHT,
    rest: { 'R.index': { x: 330, y: 560, h: 0.03 }, 'R.thumb': { x: 290, y: 720, h: 0.03 } },
    interactors: ['R.index', 'R.thumb'],
  },
  landscape: {
    id: 'landscape',
    name: 'Horizontal grip (landscape)',
    phone: { pos: [0, 0, 0], rot: [-0.22, 0, Math.PI / 2] },
    R: LAND_RIGHT,
    L: mirror(LAND_RIGHT, 1),
    rest: { 'R.thumb': { x: 230, y: 1060, h: 0.014 }, 'L.thumb': { x: 230, y: 220, h: 0.014 } },
    interactors: ['R.thumb', 'L.thumb'],
  },
};
