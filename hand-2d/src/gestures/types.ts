import type { Pt } from '../rig/HandRig.ts';
import type { Scenario } from '../phone/PhoneController.ts';

/** Effectors: R/L = holding-hand thumbs, I/T = free hand index/thumb. */
export type Eff = 'R' | 'L' | 'I' | 'T';
export const EFFS: Eff[] = ['R', 'L', 'I', 'T'];
export type Ease = 'inOut' | 'in' | 'out' | 'linear';

/** z: 1 = hovering far from glass, 0 = pad on glass (contact when z <= 0.04). */
export interface Key { t: number; x: number; y: number; z: number; ease: Ease }
export type Tracks = Partial<Record<Eff, Key[]>>;
export interface EState { x: number; y: number; z: number }

export interface Ctx {
  at(sel: string): Pt;
  rect(sel: string): { x: number; y: number; w: number; h: number };
  char(i: number): Pt;
  key(ch: string): Pt;
}

export interface Step { label: string; run(b: import('./compile.ts').StepBuilder, c: Ctx): void }

export interface Gesture {
  id: string;
  name: string;
  group: string;
  desc: string;
  hands: { R?: boolean; L?: boolean; F?: boolean };
  scenario: Scenario;
  steps: Step[];
}

export const REST: Record<Eff, EState> = {
  R: { x: 262, y: 585, z: 1 },
  L: { x: 78, y: 585, z: 1 },
  I: { x: 120, y: 1250, z: 1 },
  T: { x: 240, y: 1280, z: 1 },
};
