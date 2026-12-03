import type { Finger, Pose } from '../rig/pose.ts';
import type { Side } from '../rig/HandRig.ts';
import type { ButtonId } from '../phone/PhoneModel.ts';
import type { PhoneOS } from '../screen/os.ts';

export type Effector = `${Side}.${Finger}`;
export const effSide = (e: Effector) => e[0] as Side;
export const effFinger = (e: Effector) => e.slice(2) as Finger;

/** A fingertip target. x/y in screen pixels (600×1280) or a side button; h = height above the glass (m). */
export interface Key {
  t: number;
  x: number;
  y: number;
  h: number;
  btn?: ButtonId;
  ease?: 'inout' | 'in' | 'out' | 'linear';
}

export interface Track {
  eff: Effector;
  keys: Key[];
}

export type V3 = [number, number, number];

export interface HandPlacement {
  /** wrist position, phone-local metres */
  pos: V3;
  /** wrist → middle knuckle direction, phone-local */
  finger: V3;
  /** palm normal (out of the palm), phone-local */
  palm: V3;
  pose: Pose;
  /** fingertip pads pressed against the phone (phone-local) */
  anchors?: Partial<Record<Finger, V3>>;
  /** not holding the phone: the arm follows the active fingertip targets */
  free?: boolean;
}

export interface Grip {
  id: string;
  name: string;
  phone: { pos: V3; rot: V3 };
  R?: HandPlacement;
  L?: HandPlacement;
  /** resting hover point for each interacting finger (screen px + height) */
  rest: Partial<Record<Effector, { x: number; y: number; h: number }>>;
  interactors: Effector[];
}

export interface Gesture {
  id: string;
  name: string;
  category: string;
  description: string;
  grip: string;
  /** puts the phone UI into the state the gesture needs (open an app, incoming call…) */
  scenario?: (os: PhoneOS) => void;
  /** builds the fingertip tracks; runs after the scenario so it can aim at real UI positions */
  build: (os: PhoneOS, grip: Grip) => Track[];
}

export interface BuiltGesture extends Gesture {
  tracks: Track[];
  duration: number;
}
