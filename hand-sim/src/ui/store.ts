import { useSyncExternalStore } from 'react';
import type { Side } from '../rig/HandRig.ts';

// Tiny UI store shared by the panel and the 3D viewport.

export type ViewName = 'front' | 'back' | 'left' | 'right' | 'top' | 'three';

export interface UIState {
  viewRequest: [ViewName, number] | null;
  zoomRequest: [number, number] | null;
  orbitRequest: [number, number] | null;
  handles: 'off' | 'joints';
  gizmo: 'none' | 'phone' | Side;
  gizmoMode: 'translate' | 'rotate';
  side: Side;
  tab: 'gestures' | 'hand' | 'poses' | 'scene' | 'export';
}

let state: UIState = {
  viewRequest: null,
  zoomRequest: null,
  orbitRequest: null,
  handles: 'off',
  gizmo: 'none',
  gizmoMode: 'translate',
  side: 'R',
  tab: 'gestures',
};
const subs = new Set<() => void>();
let nonce = 0;

export const setUI = (patch: Partial<UIState>) => {
  state = { ...state, ...patch };
  subs.forEach((f) => f());
};
export const requestView = (v: ViewName) => setUI({ viewRequest: [v, ++nonce] });
export const requestZoom = (k: number) => setUI({ zoomRequest: [k, ++nonce] });
export const requestOrbit = (a: number) => setUI({ orbitRequest: [a, ++nonce] });

export const useUI = () =>
  useSyncExternalStore(
    (f) => (subs.add(f), () => subs.delete(f)),
    () => state,
  );
