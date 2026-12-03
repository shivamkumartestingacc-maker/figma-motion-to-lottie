import * as THREE from 'three';
import type { HandRig } from './HandRig.ts';
import { clampParam, type Finger, type Pose } from './pose.ts';

// Damped-least-squares IK in joint-angle space. Solving the pose parameters (not raw bone rotations)
// keeps joint limits, keeps sliders in sync, and keeps DIP/PIP coupling natural.

export const IK_PARAMS: Record<Finger, string[]> = {
  thumb: ['thumb.0', 'thumb.spread', 'thumb.1', 'thumb.2', 'thumb.opp'],
  index: ['index.0', 'index.1', 'index.spread'],
  middle: ['middle.0', 'middle.1', 'middle.spread'],
  ring: ['ring.0', 'ring.1', 'ring.spread'],
  pinky: ['pinky.0', 'pinky.1', 'pinky.spread'],
};

const DIP_COUPLING = 0.72;
const tmp = new THREE.Vector3();
const cur = new THREE.Vector3();

export interface IKOptions {
  iterations?: number;
  /** Preferred pose; the solver drifts toward it in redundant directions. */
  pref?: Pose;
  prefWeight?: number;
}

export function solveFingerIK(rig: HandRig, f: Finger, target: THREE.Vector3, opts: IKOptions = {}) {
  const keys = IK_PARAMS[f];
  const pose = rig.pose;
  const n = keys.length;
  const eps = 0.004;
  const lambda2 = 0.0035 * 0.0035;
  const iters = opts.iterations ?? 10;
  const couple = () => {
    if (f !== 'thumb') pose[`${f}.2`] = clampParam(`${f}.2`, pose[`${f}.1`] * DIP_COUPLING);
  };
  const evalPad = (out: THREE.Vector3) => {
    couple();
    rig.updateFinger(f);
    return rig.padWorld(f, out);
  };
  const J = new Float64Array(3 * n);
  let err = Infinity;
  for (let it = 0; it < iters; it++) {
    evalPad(cur);
    const e = tmp.copy(target).sub(cur);
    err = e.length();
    if (err < 0.0002) break;
    for (let k = 0; k < n; k++) {
      const key = keys[k];
      const v = pose[key];
      pose[key] = v + eps;
      const p = evalPad(new THREE.Vector3());
      pose[key] = v;
      J[k] = (p.x - cur.x) / eps;
      J[n + k] = (p.y - cur.y) / eps;
      J[2 * n + k] = (p.z - cur.z) / eps;
    }
    // A = J J^T + λ²I (3x3), solve A y = e, Δ = J^T y
    const A = [0, 0, 0, 0, 0, 0, 0, 0, 0];
    for (let r = 0; r < 3; r++)
      for (let c = 0; c < 3; c++) {
        let s = 0;
        for (let k = 0; k < n; k++) s += J[r * n + k] * J[c * n + k];
        A[r * 3 + c] = s + (r === c ? lambda2 : 0);
      }
    const y = solve3(A, [e.x, e.y, e.z]);
    if (!y) break;
    for (let k = 0; k < n; k++) {
      let d = J[k] * y[0] + J[n + k] * y[1] + J[2 * n + k] * y[2];
      d = Math.max(-0.25, Math.min(0.25, d));
      const key = keys[k];
      let v = pose[key] + d;
      if (opts.pref && opts.prefWeight) v += (opts.pref[key] - v) * opts.prefWeight;
      pose[key] = clampParam(key, v);
    }
  }
  evalPad(cur);
  return cur.distanceTo(target);
}

function solve3(A: number[], b: number[]) {
  const [a, b1, c, d, e, f, g, h, i] = A;
  const det = a * (e * i - f * h) - b1 * (d * i - f * g) + c * (d * h - e * g);
  if (Math.abs(det) < 1e-18) return null;
  const inv = [
    e * i - f * h, c * h - b1 * i, b1 * f - c * e,
    f * g - d * i, a * i - c * g, c * d - a * f,
    d * h - e * g, b1 * g - a * h, a * e - b1 * d,
  ];
  return [0, 1, 2].map((r) => (inv[r * 3] * b[0] + inv[r * 3 + 1] * b[1] + inv[r * 3 + 2] * b[2]) / det);
}
