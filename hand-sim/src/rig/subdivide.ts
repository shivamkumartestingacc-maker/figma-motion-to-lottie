import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Loop subdivision that carries skin weights, so a coarse rigged mesh becomes smooth and still deforms.

type Skin = Map<number, number>;

const readSkin = (si: THREE.BufferAttribute, sw: THREE.BufferAttribute, i: number): Skin => {
  const m: Skin = new Map();
  for (let k = 0; k < 4; k++) {
    const w = sw.getComponent(i, k);
    if (w > 0) {
      const b = si.getComponent(i, k);
      m.set(b, (m.get(b) ?? 0) + w);
    }
  }
  return m;
};

const mixSkin = (parts: [Skin, number][]): Skin => {
  const m: Skin = new Map();
  for (const [s, f] of parts) for (const [b, w] of s) m.set(b, (m.get(b) ?? 0) + w * f);
  return m;
};

const writeSkin = (s: Skin, idx: Uint16Array, wts: Float32Array, i: number) => {
  const top = [...s.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
  const sum = top.reduce((a, [, w]) => a + w, 0) || 1;
  for (let k = 0; k < 4; k++) {
    idx[i * 4 + k] = top[k]?.[0] ?? 0;
    wts[i * 4 + k] = (top[k]?.[1] ?? 0) / sum;
  }
};

function loopOnce(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const P = g.attributes.position as THREE.BufferAttribute;
  const SI = g.attributes.skinIndex as THREE.BufferAttribute;
  const SW = g.attributes.skinWeight as THREE.BufferAttribute;
  const I = g.index!.array;
  const nV = P.count;
  const nF = I.length / 3;

  const edges = new Map<number, { a: number; b: number; opp: number[]; id: number }>();
  const key = (a: number, b: number) => (a < b ? a * nV + b : b * nV + a);
  const nbr: Set<number>[] = Array.from({ length: nV }, () => new Set());
  const faceEdges = new Int32Array(nF * 3);

  for (let f = 0; f < nF; f++) {
    const v = [I[f * 3], I[f * 3 + 1], I[f * 3 + 2]];
    for (let e = 0; e < 3; e++) {
      const a = v[e], b = v[(e + 1) % 3], c = v[(e + 2) % 3];
      nbr[a].add(b);
      nbr[b].add(a);
      const k = key(a, b);
      let ed = edges.get(k);
      if (!ed) edges.set(k, (ed = { a, b, opp: [], id: nV + edges.size }));
      ed.opp.push(c);
      faceEdges[f * 3 + e] = ed.id;
    }
  }

  const total = nV + edges.size;
  const pos = new Float32Array(total * 3);
  const sIdx = new Uint16Array(total * 4);
  const sW = new Float32Array(total * 4);
  const skins: Skin[] = Array.from({ length: nV }, (_, i) => readSkin(SI, SW, i));
  const p = (i: number) => new THREE.Vector3().fromBufferAttribute(P, i);

  const boundaryNbr: number[][] = Array.from({ length: nV }, () => []);
  for (const e of edges.values()) {
    const pa = p(e.a), pb = p(e.b);
    let np: THREE.Vector3;
    if (e.opp.length === 2) {
      np = pa.add(pb).multiplyScalar(3 / 8).add(p(e.opp[0]).add(p(e.opp[1])).multiplyScalar(1 / 8));
    } else {
      np = pa.add(pb).multiplyScalar(0.5);
      boundaryNbr[e.a].push(e.b);
      boundaryNbr[e.b].push(e.a);
    }
    np.toArray(pos, e.id * 3);
    writeSkin(mixSkin([[skins[e.a], 0.5], [skins[e.b], 0.5]]), sIdx, sW, e.id);
  }

  for (let i = 0; i < nV; i++) {
    const v = p(i);
    let out: THREE.Vector3;
    if (boundaryNbr[i].length === 2) {
      out = v.multiplyScalar(3 / 4).add(p(boundaryNbr[i][0]).add(p(boundaryNbr[i][1])).multiplyScalar(1 / 8));
    } else {
      const n = nbr[i].size;
      const beta = n === 3 ? 3 / 16 : 3 / (8 * n);
      const sum = new THREE.Vector3();
      for (const j of nbr[i]) sum.add(p(j));
      out = v.multiplyScalar(1 - n * beta).add(sum.multiplyScalar(beta));
    }
    out.toArray(pos, i * 3);
    writeSkin(skins[i], sIdx, sW, i);
  }

  const idx = new Uint32Array(nF * 12);
  for (let f = 0; f < nF; f++) {
    const [a, b, c] = [I[f * 3], I[f * 3 + 1], I[f * 3 + 2]];
    const [ab, bc, ca] = [faceEdges[f * 3], faceEdges[f * 3 + 1], faceEdges[f * 3 + 2]];
    idx.set([a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca], f * 12);
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('skinIndex', new THREE.BufferAttribute(sIdx, 4));
  out.setAttribute('skinWeight', new THREE.BufferAttribute(sW, 4));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}

export function loopSubdivide(geo: THREE.BufferGeometry, levels: number): THREE.BufferGeometry {
  let g = new THREE.BufferGeometry();
  g.setAttribute('position', geo.attributes.position.clone());
  g.setAttribute('skinIndex', geo.attributes.skinIndex.clone());
  g.setAttribute('skinWeight', geo.attributes.skinWeight.clone());
  g.setIndex(geo.index!.clone());
  g = mergeVertices(g, 1e-5);
  for (let l = 0; l < levels; l++) g = loopOnce(g);
  g.computeVertexNormals();
  return g;
}
