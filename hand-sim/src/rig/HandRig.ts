import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { FINGERS, type Finger, type Pose, zeroPose, PARAMS } from './pose.ts';
import { loopSubdivide } from './subdivide.ts';
import { createSkinMaterial, createNailMaterial, SKIN, MAX_JOINTS, MAX_LINES, type SkinUniforms } from './skinMaterial.ts';

export type Side = 'R' | 'L';

interface Joint {
  bone: THREE.Bone;
  restQ: THREE.Quaternion;
  flex: THREE.Vector3; // local axis, +angle curls toward palm
  spread?: THREE.Vector3; // local axis, +angle moves away from middle finger
  twist?: THREE.Vector3; // thumb opposition
}

export interface FingerRig {
  joints: Joint[]; // 3 driven joints
  tip: THREE.Bone;
  padLocal: THREE.Vector3; // contact point in distal bone space
  segLen: number;
}

const V = () => new THREE.Vector3();
const wpos = (o: THREE.Object3D) => o.getWorldPosition(V());
const perp = (v: THREE.Vector3, axis: THREE.Vector3) => v.clone().sub(axis.clone().multiplyScalar(v.dot(axis))).normalize();
const toLocal = (bone: THREE.Object3D, axisWorld: THREE.Vector3) =>
  axisWorld.clone().applyQuaternion(bone.getWorldQuaternion(new THREE.Quaternion()).invert()).normalize();
const qa = new THREE.Quaternion();
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// ---- bone name resolution: WebXR hand joints, Mixamo-style, Blender-style ----
const norm = (s: string) => s.toLowerCase().replace(/mixamorig|[^a-z0-9]/g, '');
const MIXAMO: Record<Finger, string> = { thumb: 'thumb', index: 'index', middle: 'middle', ring: 'ring', pinky: 'pinky' };

function resolveChain(byName: Map<string, THREE.Bone>, f: Finger, side: Side) {
  const get = (...names: string[]) => {
    for (const n of names) {
      const b = byName.get(norm(n));
      if (b) return b;
    }
    return undefined;
  };
  const sideWord = side === 'R' ? 'Right' : 'Left';
  if (f === 'thumb') {
    const xr = ['thumb-metacarpal', 'thumb-phalanx-proximal', 'thumb-phalanx-distal', 'thumb-tip'].map((n) => get(n));
    if (xr.every(Boolean)) return { driven: xr.slice(0, 3) as THREE.Bone[], tip: xr[3]!, meta: undefined };
  } else {
    const xr = ['metacarpal', 'phalanx-proximal', 'phalanx-intermediate', 'phalanx-distal', 'tip'].map((n) => get(`${f}-finger-${n}`));
    if (xr.every(Boolean)) return { driven: xr.slice(1, 4) as THREE.Bone[], tip: xr[4]!, meta: xr[0] };
  }
  const m = [1, 2, 3, 4].map((i) => get(`${sideWord}Hand${MIXAMO[f]}${i}`, `${f}.0${i}.${side}`, `${f}${i}${side}`));
  if (m.every(Boolean)) return { driven: m.slice(0, 3) as THREE.Bone[], tip: m[3]!, meta: undefined };
  throw new Error(`Could not find ${f} bones. Supported: WebXR hand joint names or Mixamo (RightHandIndex1..4).`);
}

export class HandRig {
  root = new THREE.Group();
  mesh!: THREE.SkinnedMesh;
  wrist!: THREE.Bone;
  wristRestQ = new THREE.Quaternion();
  wristAxes!: { pitch: THREE.Vector3; yaw: THREE.Vector3; roll: THREE.Vector3 };
  fingers = {} as Record<Finger, FingerRig>;
  /** Canonical hand frame in rig space: X toward thumb, Y toward fingers, Z out of palm, origin at wrist. */
  canon = new THREE.Matrix4();
  handed = 1;
  pose: Pose = zeroPose();
  allBones: THREE.Bone[] = [];
  forearm?: THREE.SkinnedMesh;
  skinMaterial!: THREE.MeshPhysicalMaterial;

  constructor(public side: Side) {
    this.root.name = `${side}_hand`;
  }

  static async load(url: string, side: Side, opts: { subdivide?: number } = {}) {
    const gltf = await new GLTFLoader().loadAsync(url);
    const rig = new HandRig(side);
    rig.build(gltf.scene, opts.subdivide ?? 2);
    return rig;
  }

  private build(scene: THREE.Object3D, levels: number) {
    const { side, root } = this;
    root.add(scene);
    root.updateMatrixWorld(true);

    let mesh: THREE.SkinnedMesh | undefined;
    scene.traverse((o) => {
      if ((o as THREE.SkinnedMesh).isSkinnedMesh && !mesh) mesh = o as THREE.SkinnedMesh;
    });
    if (!mesh) throw new Error('No skinned mesh in GLB');
    this.mesh = mesh;
    scene.traverse((o) => {
      if (!(o as THREE.Bone).isBone && o !== mesh && !o.children.length && !(o as THREE.Mesh).isMesh) o.visible = false;
    });

    const byName = new Map<string, THREE.Bone>();
    for (const b of mesh.skeleton.bones) byName.set(norm(b.name), b);
    const wrist = byName.get('wrist') ?? byName.get(norm(`${side === 'R' ? 'Right' : 'Left'}Hand`));
    if (!wrist) throw new Error('No wrist bone');
    this.wrist = wrist;

    const chains = Object.fromEntries(FINGERS.map((f) => [f, resolveChain(byName, f, side)])) as Record<
      Finger,
      ReturnType<typeof resolveChain>
    >;

    // WebXR hand GLBs have a flat joint list; build a real hierarchy (world transforms preserved, so skinning is unchanged).
    for (const f of FINGERS) {
      const c = chains[f];
      const seq = [c.meta, ...c.driven, c.tip].filter(Boolean) as THREE.Bone[];
      let parent: THREE.Object3D = wrist;
      for (const b of seq) {
        if (b.parent !== parent && !isAncestor(b, parent)) parent.attach(b);
        parent = b;
      }
    }
    for (const b of mesh.skeleton.bones) b.name = `${side}_${b.name}`;
    this.allBones = mesh.skeleton.bones;
    root.updateMatrixWorld(true);

    // ---- canonical frame from rest geometry ----
    const wp = wpos(wrist);
    const prox = (f: Finger) => wpos(chains[f].driven[0]);
    const Y = prox('middle').sub(wp).normalize();
    const curl = V();
    for (const f of ['index', 'middle', 'ring', 'pinky'] as Finger[]) {
      const [a, b, c] = chains[f].driven.map(wpos);
      const d = wpos(chains[f].tip);
      const v1 = b.clone().sub(a).normalize();
      curl.add(perp(d.sub(c), v1).multiplyScalar(1));
    }
    let Z = prox('index').sub(wp).cross(prox('pinky').sub(wp)).normalize();
    if (Z.dot(curl) < 0) Z.negate();
    Z = perp(Z, Y);
    const X = perp(prox('index').sub(prox('pinky')), Y);
    X.sub(Z.clone().multiplyScalar(X.dot(Z))).normalize();
    this.handed = Math.sign(X.dot(Y.clone().cross(Z))) || 1;
    this.canon.makeBasis(X, Y, Z).setPosition(wp);

    // ---- wrist axes ----
    this.wristRestQ.copy(wrist.quaternion);
    const yawAxis = Z.clone().multiplyScalar(Math.sign(Z.clone().cross(Y).dot(X)) || 1);
    this.wristAxes = {
      pitch: toLocal(wrist, Y.clone().cross(Z)),
      yaw: toLocal(wrist, yawAxis),
      roll: toLocal(wrist, Y.clone().multiplyScalar(this.handed)),
    };

    // ---- finger joint axes ----
    const palmCenter = ['index', 'middle', 'ring', 'pinky']
      .map((f) => prox(f as Finger))
      .reduce((a, b) => a.add(b), V())
      .multiplyScalar(0.25 * 0.55)
      .add(wp.clone().multiplyScalar(0.45));
    const thumbPadTarget = palmCenter.clone().add(Z.clone().multiplyScalar(0.04));
    const padDirs = {} as Record<Finger, THREE.Vector3>;

    for (const f of FINGERS) {
      const c = chains[f];
      const pts = [...c.driven, c.tip].map(wpos);
      const joints: Joint[] = [];
      for (let j = 0; j < 3; j++) {
        const bone = c.driven[j];
        const d = pts[j + 1].clone().sub(pts[j]).normalize();
        const joint: Joint = { bone, restQ: bone.quaternion.clone(), flex: V() };
        if (f === 'thumb') {
          const P = perp(thumbPadTarget.clone().sub(pts[j]), d);
          if (j === 0) {
            joint.flex = toLocal(bone, d.clone().cross(P));
            joint.spread = toLocal(bone, d.clone().cross(perp(X, d)));
            joint.twist = toLocal(bone, d.clone().multiplyScalar(this.handed));
          } else joint.flex = toLocal(bone, d.clone().cross(P));
          if (j === 2) padDirs[f] = P;
        } else {
          joint.flex = toLocal(bone, d.clone().cross(Z));
          if (j === 0) {
            const side = f === 'index' || f === 'middle' ? X : X.clone().negate();
            const s = Math.sign(Z.clone().cross(d).dot(side)) || 1;
            joint.spread = toLocal(bone, Z.clone().multiplyScalar(s));
          }
          if (j === 2) padDirs[f] = Z.clone();
        }
        joints.push(joint);
      }
      this.fingers[f] = { joints, tip: c.tip, padLocal: V(), segLen: pts[3].distanceTo(pts[2]) };
    }

    // ---- geometry: smooth subdivision, vertex colours ----
    const origCount = mesh.geometry.attributes.position.count;
    if (levels > 0 && origCount < 8000) mesh.geometry = loopSubdivide(mesh.geometry, levels);
    const geo = mesh.geometry;
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const nrm = geo.attributes.normal as THREE.BufferAttribute;
    const si = geo.attributes.skinIndex as THREE.BufferAttribute;
    const sw = geo.attributes.skinWeight as THREE.BufferAttribute;
    const meshToRig = mesh.matrixWorld.clone();
    const normalToRig = new THREE.Matrix3().getNormalMatrix(meshToRig);
    const boneIdx = new Map(mesh.skeleton.bones.map((b, i) => [b, i]));
    const thumbBones = new Set([...chains.thumb.driven, chains.thumb.tip].map((b) => boneIdx.get(b)));
    const rigPos: THREE.Vector3[] = [];
    const rigNrm: THREE.Vector3[] = [];
    const colors = new Float32Array(pos.count * 3);
    const col = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const p = V().fromBufferAttribute(pos, i).applyMatrix4(meshToRig);
      const n = V().fromBufferAttribute(nrm, i).applyMatrix3(normalToRig).normalize();
      rigPos.push(p);
      rigNrm.push(n);
      let wt = 0;
      for (let k = 0; k < 4; k++) if (thumbBones.has(si.getComponent(i, k))) wt += sw.getComponent(i, k);
      const palmness = smooth(-0.1, 0.6, THREE.MathUtils.lerp(n.dot(Z), n.dot(padDirs.thumb), wt));
      // the very back of the wrist/forearm stays darker; fingertips slightly warmer
      col.copy(SKIN.dorsal).lerp(SKIN.palm, palmness * 0.92);
      col.toArray(colors, i * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const dominant = (i: number) => {
      let best = 0, bw = 0;
      for (let k = 0; k < 4; k++) if (sw.getComponent(i, k) > bw) (bw = sw.getComponent(i, k)), (best = si.getComponent(i, k));
      return mesh!.skeleton.bones[best];
    };

    // ---- pads + nails measured from the mesh ----
    const nailMat = createNailMaterial();
    nailMat.side = THREE.DoubleSide;
    for (const f of FINGERS) {
      const fr = this.fingers[f];
      const distal = fr.joints[2].bone;
      const p0 = wpos(distal);
      const d = wpos(fr.tip).sub(p0).normalize();
      const pad = padDirs[f];
      const lat = pad.clone().cross(d).normalize();
      // cross-section of the distal segment, measured around its own centroid (joints are not always centred in the mesh)
      const sel: THREE.Vector3[] = [];
      for (let i = 0; i < rigPos.length; i++) {
        if (dominant(i) !== distal && dominant(i) !== fr.tip) continue;
        const rel = rigPos[i].clone().sub(p0);
        const ax = rel.dot(d) / fr.segLen;
        if (ax < 0.35 || ax > 0.95) continue;
        sel.push(rel.sub(d.clone().multiplyScalar(rel.dot(d))));
      }
      const cen = sel.reduce((a, b) => a.add(b), V()).multiplyScalar(1 / Math.max(1, sel.length));
      let padR = 0, dorsR = 0, halfW = 0;
      for (const r0 of sel) {
        const r = r0.clone().sub(cen);
        padR = Math.max(padR, r.dot(pad));
        dorsR = Math.max(dorsR, -r.dot(pad));
        halfW = Math.max(halfW, Math.abs(r.dot(lat)));
      }
      p0.add(cen);
      padR ||= 0.006;
      dorsR ||= 0.005;
      halfW ||= 0.007;
      const padWorld = p0.clone().add(d.clone().multiplyScalar(fr.segLen * 0.72)).add(pad.clone().multiplyScalar(padR * 0.95));
      fr.padLocal.copy(distal.worldToLocal(padWorld));

      const nail = buildNail(halfW * (f === 'thumb' ? 1.25 : 1.3), fr.segLen * (f === 'thumb' ? 0.72 : 0.7), dorsR);
      const basis = new THREE.Matrix4().makeBasis(lat, pad.clone().negate(), d);
      basis.setPosition(p0.clone().add(d.clone().multiplyScalar(fr.segLen * 0.36)));
      const m = new THREE.Mesh(nail, nailMat);
      m.name = `${side}_${f}_nail`;
      m.castShadow = true;
      distal.add(m);
      m.matrixAutoUpdate = true;
      const local = new THREE.Matrix4().copy(distal.matrixWorld).invert().multiply(basis);
      local.decompose(m.position, m.quaternion, m.scale);
    }

    // ---- skin shader landmarks (mesh-local bind space) ----
    const rigToMesh = meshToRig.clone().invert();
    const toMesh = (v: THREE.Vector3) => v.clone().applyMatrix4(rigToMesh);
    const dirToMesh = (v: THREE.Vector3) => v.clone().transformDirection(rigToMesh);
    const jointPos: THREE.Vector3[] = [], jointDir: THREE.Vector3[] = [], jointPalm: THREE.Vector3[] = [];
    for (const f of FINGERS) {
      const c = chains[f];
      const pts = [...c.driven, c.tip].map(wpos);
      for (let j = f === 'thumb' ? 1 : 0; j < 3; j++) {
        const dir = pts[j + 1].clone().sub(pts[j]).normalize();
        if (j > 0) dir.add(pts[j].clone().sub(pts[j - 1]).normalize()).normalize();
        jointPos.push(toMesh(pts[j]));
        jointDir.push(dirToMesh(dir));
        jointPalm.push(dirToMesh(f === 'thumb' ? padDirs.thumb : Z));
      }
    }
    while (jointPos.length < MAX_JOINTS) jointPos.push(V()), jointDir.push(V()), jointPalm.push(V());

    // palm lines: control points dropped onto the palm surface
    const palmVerts = rigPos.map((p, i) => ({ p, n: rigNrm[i] })).filter((v) => v.n.dot(Z) > 0.55);
    const drop = (q: THREE.Vector3) => {
      let best = palmVerts[0]?.p ?? q, bd = Infinity;
      for (const v of palmVerts) {
        const r = v.p.clone().sub(q);
        const dd = r.sub(Z.clone().multiplyScalar(r.dot(Z))).lengthSq();
        if (dd < bd) (bd = dd), (best = v.p);
      }
      return toMesh(best);
    };
    const L = (a: THREE.Vector3, b: THREE.Vector3, t: number) => a.clone().lerp(b, t);
    const [Ip, Mp, Rp, Pp] = (['index', 'middle', 'ring', 'pinky'] as Finger[]).map(prox);
    const T1 = wpos(chains.thumb.driven[1]);
    const T0 = wpos(chains.thumb.driven[0]);
    const x = (s: number) => X.clone().multiplyScalar(s);
    const y = (s: number) => Y.clone().multiplyScalar(s);
    const lines = [
      [L(Pp, wp, 0.24).add(x(-0.006)), L(Rp, wp, 0.3), L(L(Ip, Mp, 0.5), wp, 0.2)], // heart
      [L(Ip, T1, 0.45).add(y(-0.004)), L(Mp, wp, 0.46), L(Pp, wp, 0.58).add(x(0.002))], // head
      [L(Ip, T1, 0.5).add(y(-0.006)), L(T0, Mp, 0.25).add(y(-0.012)).add(x(-0.01)), wp.clone().add(x(0.004)).add(y(0.016))], // life
      [wp.clone().add(x(0.018)).add(y(0.004)), wp.clone().add(y(0.002)), wp.clone().add(x(-0.018)).add(y(0.004))], // wrist
      [L(Rp, wp, 0.35), L(Mp, wp, 0.62), L(Mp, wp, 0.85)], // fate (faint)
    ];
    const linePts: THREE.Vector3[] = [];
    for (const l of lines) linePts.push(...l.map(drop));
    while (linePts.length < MAX_LINES * 3) linePts.push(V());

    const uniforms: SkinUniforms = { jointPos, jointDir, jointPalm, linePts, palmN: dirToMesh(Z) };
    this.skinMaterial = createSkinMaterial(uniforms);
    const old = mesh.material as THREE.MeshStandardMaterial;
    if (old?.map) {
      // a textured custom hand keeps its own look
    } else mesh.material = this.skinMaterial;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;

    this.buildForearm(rigPos, wp, X, Y, Z);
    this.applyPose();
  }

  private buildForearm(rigPos: THREE.Vector3[], wp: THREE.Vector3, X: THREE.Vector3, Y: THREE.Vector3, Z: THREE.Vector3) {
    // measure the wrist opening of the hand mesh
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const p of rigPos) {
      const r = p.clone().sub(wp);
      const ax = r.dot(Y);
      if (ax < -0.004 || ax > 0.008) continue;
      minX = Math.min(minX, r.dot(X)), maxX = Math.max(maxX, r.dot(X));
      minZ = Math.min(minZ, r.dot(Z)), maxZ = Math.max(maxZ, r.dot(Z));
    }
    if (!isFinite(minX)) return;
    const cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2;
    const a0 = (maxX - minX) / 2, b0 = (maxZ - minZ) / 2;
    const rings = 44, segs = 56, t0 = -0.016, t1 = 0.2;
    const verts: number[] = [], skinI: number[] = [], skinW: number[] = [], cols: number[] = [], idx: number[] = [];
    const col = new THREE.Color();
    for (let r = 0; r <= rings; r++) {
      const t = t0 + ((t1 - t0) * r) / rings;
      const g = Math.max(0, t) / 0.1;
      const inside = t < 0 ? 0.9 : 0.97;
      const a = a0 * (inside + 0.22 * g - 0.05 * g * g), b = b0 * (inside - 0.02 + 0.38 * g - 0.08 * g * g);
      const w = smooth(0.04, -0.006, t);
      for (let s = 0; s < segs; s++) {
        const th = (s / segs) * Math.PI * 2;
        const c = Math.cos(th), sn = Math.sin(th);
        const e = 2.4; // superellipse: flatter sides like a real forearm
        const px = a * Math.sign(c) * Math.pow(Math.abs(c), 2 / e);
        const pz = b * Math.sign(sn) * Math.pow(Math.abs(sn), 2 / e);
        const p = wp.clone().add(X.clone().multiplyScalar(cx + px)).add(Z.clone().multiplyScalar(cz + pz)).add(Y.clone().multiplyScalar(-t));
        verts.push(p.x, p.y, p.z);
        skinI.push(0, 1, 0, 0);
        skinW.push(1 - w, w, 0, 0);
        col.copy(SKIN.dorsal).lerp(SKIN.palm, smooth(-0.2, 1.0, sn) * (0.75 - 0.3 * Math.min(1, Math.max(0, t) / 0.15)));
        cols.push(col.r, col.g, col.b);
      }
    }
    for (let r = 0; r < rings; r++)
      for (let s = 0; s < segs; s++) {
        const a = r * segs + s, b = r * segs + ((s + 1) % segs), c = a + segs, d = b + segs;
        idx.push(a, c, b, b, c, d);
      }
    // cap
    const capC = verts.length / 3;
    const endC = wp.clone().add(X.clone().multiplyScalar(cx)).add(Z.clone().multiplyScalar(cz)).add(Y.clone().multiplyScalar(-t1));
    verts.push(endC.x, endC.y, endC.z);
    skinI.push(0, 1, 0, 0), skinW.push(1, 0, 0, 0), cols.push(SKIN.dorsal.r, SKIN.dorsal.g, SKIN.dorsal.b);
    for (let s = 0; s < segs; s++) idx.push(capC, rings * segs + s, rings * segs + ((s + 1) % segs));

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinI, 4));
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinW, 4));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    {
      // make sure faces point outward
      const n = new THREE.Vector3().fromBufferAttribute(geo.attributes.normal as THREE.BufferAttribute, segs * 4);
      const p = new THREE.Vector3().fromBufferAttribute(geo.attributes.position as THREE.BufferAttribute, segs * 4);
      const out = p.clone().sub(wp).sub(Y.clone().multiplyScalar(p.clone().sub(wp).dot(Y)));
      if (n.dot(out) < 0) {
        const ix = geo.index!.array as Uint16Array | Uint32Array;
        for (let i = 0; i < ix.length; i += 3) [ix[i + 1], ix[i + 2]] = [ix[i + 2], ix[i + 1]];
        geo.computeVertexNormals();
      }
    }

    const forearmBone = new THREE.Bone();
    forearmBone.name = `${this.side}_forearm`;
    forearmBone.position.copy(wp);
    this.root.add(forearmBone);
    this.root.updateMatrixWorld(true);
    const mat = createSkinMaterial(
      { jointPos: [], jointDir: [], jointPalm: [], linePts: [], palmN: Z.clone() },
      { forearm: true },
    );
    // forearm shader skips joint loops; feed empty-but-sized arrays
    (mat.userData.uniforms.hsJointPos.value as THREE.Vector3[]).push(...Array.from({ length: MAX_JOINTS }, V));
    (mat.userData.uniforms.hsJointDir.value as THREE.Vector3[]).push(...Array.from({ length: MAX_JOINTS }, V));
    (mat.userData.uniforms.hsJointPalm.value as THREE.Vector3[]).push(...Array.from({ length: MAX_JOINTS }, V));
    (mat.userData.uniforms.hsLinePts.value as THREE.Vector3[]).push(...Array.from({ length: MAX_LINES * 3 }, V));
    const fm = new THREE.SkinnedMesh(geo, mat);
    fm.name = `${this.side}_forearm_mesh`;
    this.root.add(fm);
    fm.bind(new THREE.Skeleton([forearmBone, this.wrist]), new THREE.Matrix4());
    fm.castShadow = fm.receiveShadow = true;
    fm.frustumCulled = false;
    this.forearm = fm;
  }

  /** Writes the current pose into the bones. */
  applyPose() {
    const p = this.pose;
    const w = this.wrist;
    w.quaternion.copy(this.wristRestQ);
    w.quaternion.multiply(qa.setFromAxisAngle(this.wristAxes.pitch, p['wrist.pitch'] ?? 0));
    w.quaternion.multiply(qa.setFromAxisAngle(this.wristAxes.yaw, p['wrist.yaw'] ?? 0));
    w.quaternion.multiply(qa.setFromAxisAngle(this.wristAxes.roll, p['wrist.roll'] ?? 0));
    for (const f of FINGERS) this.setFinger(f);
    this.root.updateMatrixWorld(true);
  }

  /** Sets one finger's bone rotations from the pose (no matrix update). */
  setFinger(f: Finger) {
    const p = this.pose;
    const fr = this.fingers[f];
    for (let j = 0; j < 3; j++) {
      const jt = fr.joints[j];
      const q = jt.bone.quaternion.copy(jt.restQ);
      if (j === 0) {
        if (jt.twist) q.multiply(qa.setFromAxisAngle(jt.twist, p[`${f}.opp`] ?? 0));
        if (jt.spread) q.multiply(qa.setFromAxisAngle(jt.spread, p[`${f}.spread`] ?? 0));
      }
      q.multiply(qa.setFromAxisAngle(jt.flex, p[`${f}.${j}`] ?? 0));
    }
  }

  /** Re-pose one finger and refresh its world matrices (fast path for IK). */
  updateFinger(f: Finger) {
    this.setFinger(f);
    this.fingers[f].joints[0].bone.updateMatrixWorld(true);
  }

  padWorld(f: Finger, out = V()) {
    const fr = this.fingers[f];
    return out.copy(fr.padLocal).applyMatrix4(fr.joints[2].bone.matrixWorld);
  }

  setPose(p: Pose) {
    for (const k of PARAMS) this.pose[k.key] = p[k.key] ?? 0;
    this.applyPose();
  }
}

function isAncestor(node: THREE.Object3D, maybeAncestor: THREE.Object3D) {
  let n = node.parent;
  while (n) {
    if (n === maybeAncestor) return true;
    n = n.parent;
  }
  return false;
}

/** Curved nail plate with lunula / free-edge colouring, in a frame where z = along finger, y = dorsal. */
function buildNail(width: number, length: number, fingerR: number) {
  const nu = 14, nv = 18;
  const R = fingerR + 0.00035;
  const pos: number[] = [], col: number[] = [], idx: number[] = [];
  const bed = new THREE.Color('#a87462'), lunula = new THREE.Color('#d2ab9a'), edge = new THREE.Color('#e6d3c4'), cuticle = new THREE.Color('#6d4030');
  const c = new THREE.Color();
  const halfWAt = (t: number) => {
    const r0 = 0.32, r1 = 0.4; // rounded cuticle + rounded free edge
    let f = 1;
    if (t < r0) f = Math.sqrt(1 - Math.pow((r0 - t) / r0, 2) * 0.55);
    if (t > 1 - r1) f = Math.sqrt(Math.max(0, 1 - Math.pow((t - (1 - r1)) / r1, 2.2)));
    return (width / 2) * Math.max(0.12, f);
  };
  const surf = (s: number, t: number, inset: number) => {
    const x = s * halfWAt(t);
    const ang = Math.asin(Math.min(0.95, x / R));
    const rr = R - inset - (t < 0.12 ? (0.12 - t) * 0.006 : 0) + (t > 0.85 ? (t - 0.85) * 0.002 : 0);
    return [Math.sin(ang) * rr, Math.cos(ang) * rr, t * length];
  };
  for (let layer = 0; layer < 2; layer++)
    for (let j = 0; j <= nv; j++)
      for (let i = 0; i <= nu; i++) {
        const s = (i / nu) * 2 - 1, t = j / nv;
        pos.push(...surf(s, t, layer ? 0.0005 : 0));
        c.copy(bed);
        const lun = 1 - smooth(0.12, 0.26, t + Math.abs(s) * 0.08);
        c.lerp(lunula, lun * 0.8).lerp(edge, smooth(0.84, 0.9, t)).lerp(cuticle, 1 - smooth(0.0, 0.05, t));
        c.lerp(new THREE.Color('#8a5a49'), Math.pow(Math.abs(s), 4) * 0.5);
        col.push(c.r, c.g, c.b);
      }
  const row = nu + 1, layerSize = row * (nv + 1);
  for (let layer = 0; layer < 2; layer++)
    for (let j = 0; j < nv; j++)
      for (let i = 0; i < nu; i++) {
        const a = layer * layerSize + j * row + i, b = a + 1, cc = a + row, d = cc + 1;
        if (layer === 0) idx.push(a, cc, b, b, cc, d);
        else idx.push(a, b, cc, b, d, cc);
      }
  // free-edge rim
  for (let i = 0; i < nu; i++) {
    const a = nv * row + i, b = a + 1, a2 = a + layerSize, b2 = b + layerSize;
    idx.push(a, b, a2, b, b2, a2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
