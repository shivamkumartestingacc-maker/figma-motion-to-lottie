import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { STEP, type Engine } from '../engine/Engine.ts';
import type { Side } from '../rig/HandRig.ts';
import type { Pose } from '../rig/pose.ts';

// GLB export: the live scene (rigged hands + phone) plus a baked AnimationClip.

const FPS = 30;

function animatedNodes(engine: Engine) {
  const nodes: THREE.Object3D[] = [engine.phoneRoot];
  for (const s of ['R', 'L'] as Side[]) {
    const hs = engine.hands[s];
    if (!hs.visible) continue;
    nodes.push(hs.rig.root, ...hs.rig.allBones);
  }
  return nodes;
}

/** Samples the current gesture (deterministic re-simulation) into quaternion/position tracks. */
export function bakeGesture(engine: Engine): THREE.AnimationClip | null {
  const g = engine.gesture;
  if (!g) return null;
  const keepT = engine.t;
  engine.seek(0);
  const nodes = animatedNodes(engine);
  const times: number[] = [];
  const quats = nodes.map(() => [] as number[]);
  const poss = nodes.map(() => [] as number[]);
  const frames = Math.ceil(g.duration * FPS);
  for (let f = 0; f <= frames; f++) {
    const target = f / FPS;
    while (engine.t + STEP / 2 < target) {
      engine.step(STEP, true);
      engine.t += STEP;
    }
    engine.step(0, false);
    times.push(target);
    nodes.forEach((n, i) => {
      quats[i].push(n.quaternion.x, n.quaternion.y, n.quaternion.z, n.quaternion.w);
      poss[i].push(n.position.x, n.position.y, n.position.z);
    });
  }
  const tracks: THREE.KeyframeTrack[] = [];
  nodes.forEach((n, i) => {
    tracks.push(new THREE.QuaternionKeyframeTrack(`${n.name}.quaternion`, times, quats[i]));
    if (!(n as THREE.Bone).isBone) tracks.push(new THREE.VectorKeyframeTrack(`${n.name}.position`, times, poss[i]));
  });
  engine.seek(keepT);
  return new THREE.AnimationClip(g.id, -1, tracks);
}

/** Builds a clip that steps through saved poses (bone rotations only). */
export function clipFromPoses(engine: Engine, poses: { name: string; R: Pose; L: Pose }[], hold = 0.6, blend = 0.6): THREE.AnimationClip {
  const sides = (['R', 'L'] as Side[]).filter((s) => engine.hands[s].visible);
  const keep = Object.fromEntries(sides.map((s) => [s, { ...engine.hands[s].rig.pose }]));
  const bones = sides.flatMap((s) => engine.hands[s].rig.allBones.map((b) => [s, b] as const));
  const times: number[] = [];
  const vals = bones.map(() => [] as number[]);
  let t = 0;
  for (const p of poses) {
    for (const s of sides) engine.hands[s].rig.setPose(p[s]);
    for (const dt of [0, hold]) {
      times.push(t + dt);
      bones.forEach(([, b], i) => vals[i].push(b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w));
    }
    t += hold + blend;
  }
  for (const s of sides) engine.hands[s].rig.setPose(keep[s]);
  return new THREE.AnimationClip('pose-sequence', -1, bones.map(([, b], i) => new THREE.QuaternionKeyframeTrack(`${b.name}.quaternion`, times, vals[i])));
}

export async function exportGLB(engine: Engine, opts: { clip?: THREE.AnimationClip | null; includePhone: boolean; filename: string }) {
  // export the whole world group (animation tracks resolve node names under one root); hidden things are skipped
  const clips = opts.clip ? [opts.clip.clone()] : [];
  const phoneWasVisible = engine.phoneRoot.visible;
  if (!opts.includePhone) {
    engine.phoneRoot.visible = false;
    if (clips[0]) clips[0].tracks = clips[0].tracks.filter((t) => !t.name.startsWith(engine.phoneRoot.name));
  }
  try {
    const result = await new GLTFExporter().parseAsync(engine.world, { binary: true, animations: clips, onlyVisible: true });
    download(new Blob([result as ArrayBuffer], { type: 'model/gltf-binary' }), opts.filename);
  } finally {
    engine.phoneRoot.visible = phoneWasVisible;
  }
}

export async function loadClipFromGLB(file: File): Promise<THREE.AnimationClip | null> {
  const url = URL.createObjectURL(file);
  try {
    const gltf = await new GLTFLoader().loadAsync(url);
    return gltf.animations[0] ?? null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function download(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
