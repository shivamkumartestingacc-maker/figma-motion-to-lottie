import * as THREE from 'three';

// Skin shading: physical material + procedural micro detail evaluated in bind-pose space
// (pores, knuckle wrinkles, flexion creases, palm lines), so the detail sticks to the skin while it deforms.

export const SKIN = {
  dorsal: new THREE.Color('#5e3a2a'),
  palm: new THREE.Color('#8e604b'),
  crease: new THREE.Color('#4a2a1c'),
};

export const MAX_JOINTS = 16;
export const MAX_LINES = 6;

export interface SkinUniforms {
  jointPos: THREE.Vector3[];
  jointDir: THREE.Vector3[];
  jointPalm: THREE.Vector3[];
  linePts: THREE.Vector3[]; // MAX_LINES * 3 control points (quadratic bezier)
  palmN: THREE.Vector3;
}

const NOISE = /* glsl */ `
float hs_hash(vec3 p){ p = fract(p*0.3183099+.1); p *= 17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float hs_noise(vec3 x){
  vec3 i = floor(x); vec3 f = fract(x); f = f*f*(3.0-2.0*f);
  return mix(mix(mix(hs_hash(i+vec3(0,0,0)),hs_hash(i+vec3(1,0,0)),f.x),
                 mix(hs_hash(i+vec3(0,1,0)),hs_hash(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(hs_hash(i+vec3(0,0,1)),hs_hash(i+vec3(1,0,1)),f.x),
                 mix(hs_hash(i+vec3(0,1,1)),hs_hash(i+vec3(1,1,1)),f.x),f.y),f.z);
}
float hs_cells(vec3 p){ // cellular-ish pores
  vec3 i = floor(p); vec3 f = fract(p); float d = 1.0;
  for(int x=-1;x<=1;x++) for(int y=-1;y<=1;y++) for(int z=-1;z<=1;z++){
    vec3 o = vec3(x,y,z); vec3 r = o + vec3(hs_hash(i+o), hs_hash(i+o+7.1), hs_hash(i+o+3.7)) - f;
    d = min(d, dot(r,r));
  }
  return sqrt(d);
}
float hs_bez(vec3 p, vec3 a, vec3 b, vec3 c){ // distance to quadratic bezier (sampled)
  float d = 1e9; vec3 prev = a;
  for(int k=1;k<=10;k++){ float t = float(k)/10.0; vec3 q = mix(mix(a,b,t),mix(b,c,t),t);
    vec3 pa = p-prev, ba = q-prev; float h = clamp(dot(pa,ba)/dot(ba,ba),0.0,1.0);
    d = min(d, length(pa-ba*h)); prev = q; }
  return d;
}
`;

export function createSkinMaterial(u: SkinUniforms, opts: { forearm?: boolean } = {}) {
  const mat = new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    roughness: 0.52,
    metalness: 0,
    sheen: 0.35,
    sheenRoughness: 0.65,
    sheenColor: new THREE.Color('#b0583a'),
    clearcoat: 0.08,
    clearcoatRoughness: 0.6,
    specularIntensity: 0.55,
  });
  const uniforms = {
    hsJointPos: { value: u.jointPos },
    hsJointDir: { value: u.jointDir },
    hsJointPalm: { value: u.jointPalm },
    hsLinePts: { value: u.linePts },
    hsPalmN: { value: u.palmN },
    hsDetail: { value: 1 },
    hsForearm: { value: opts.forearm ? 1 : 0 },
  };
  mat.userData.uniforms = uniforms;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBind;\nvarying vec3 vBindN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBind = position;\nvBindN = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vBind; varying vec3 vBindN;
uniform vec3 hsJointPos[${MAX_JOINTS}]; uniform vec3 hsJointDir[${MAX_JOINTS}]; uniform vec3 hsJointPalm[${MAX_JOINTS}];
uniform vec3 hsLinePts[${MAX_LINES * 3}]; uniform vec3 hsPalmN; uniform float hsDetail; uniform float hsForearm;
${NOISE}
vec3 hsPerturb(vec3 surf_pos, vec3 surf_norm, vec2 dHdxy, float faceDirection){
  vec3 vSigmaX = normalize(dFdx(surf_pos)); vec3 vSigmaY = normalize(dFdy(surf_pos));
  vec3 vN = surf_norm; vec3 R1 = cross(vSigmaY, vN); vec3 R2 = cross(vN, vSigmaX);
  float fDet = dot(dFdx(surf_pos), R1) * faceDirection;
  vec3 vGrad = sign(fDet) * (dHdxy.x * R1 + dHdxy.y * R2);
  return normalize(abs(fDet) * surf_norm - vGrad);
}
// returns x = height (m), y = crease darkening 0..1
vec2 hsDetailAt(vec3 p, vec3 n){
  float lod = clamp(1.0 - length(fwidth(p)) * 1400.0, 0.0, 1.0);
  float h = 0.0; float dark = 0.0;
  // pores + fine grain
  float pores = smoothstep(0.0, 0.55, hs_cells(p * 1500.0));
  h += (pores - 1.0) * 0.000022 * lod;
  h += (hs_noise(p * 420.0) - 0.5) * 0.00004;
  if (hsForearm < 0.5) {
    float palmSide = dot(normalize(n), hsPalmN);
    for (int i = 0; i < ${MAX_JOINTS}; i++) {
      vec3 jp = hsJointPos[i]; vec3 jd = hsJointDir[i];
      if (dot(jd, jd) < 0.5) continue;
      vec3 rel = p - jp; float ax = dot(rel, jd);
      float radial = length(rel - jd * ax);
      if (radial > 0.016) continue;
      float side = dot(normalize(rel - jd * ax), hsJointPalm[i]);
      // dorsal knuckle wrinkles: concentric fine folds around the joint
      float band = exp(-ax * ax / (0.0028 * 0.0028)) * smoothstep(-0.2, -0.75, side);
      float wob = hs_noise(p * 900.0) * 1.6;
      float folds = sin(ax / 0.00075 * 6.2831 + wob);
      h += folds * 0.00003 * band * lod;
      dark += band * (0.22 + 0.08 * folds);
      // palmar flexion creases: two sharp grooves
      float pal = smoothstep(0.35, 0.85, side);
      float axw = ax + (hs_noise(p * 700.0) - 0.5) * 0.0005;
      float g1 = exp(-pow((axw - 0.0011) / 0.0004, 2.0)) + 0.7 * exp(-pow((axw + 0.0011) / 0.0004, 2.0));
      h -= g1 * 0.00008 * pal;
      dark += g1 * pal * 0.45;
    }
    // palm lines (heart, head, life)
    float pl = smoothstep(0.1, 0.6, palmSide);
    for (int k = 0; k < ${MAX_LINES}; k++) {
      vec3 a = hsLinePts[k*3]; vec3 b = hsLinePts[k*3+1]; vec3 c = hsLinePts[k*3+2];
      if (dot(a - c, a - c) < 1e-8) continue;
      float d = hs_bez(p, a, b, c) + (hs_noise(p * 600.0) - 0.5) * 0.0004;
      float w = k < 3 ? 0.0005 : 0.0003;
      float g = exp(-pow(d / w, 2.0)) * pl * (k < 3 ? 1.0 : 0.5);
      h -= g * 0.0001;
      dark += g * 0.5;
    }
  }
  return vec2(h * hsDetail, clamp(dark, 0.0, 1.0) * hsDetail);
}
`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
vec2 hsD = hsDetailAt(vBind, vBindN);
diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.62, 0.55, 0.52), hsD.y * 0.75);
diffuseColor.rgb *= 0.93 + 0.14 * hs_noise(vBind * 160.0);`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
roughnessFactor = clamp(roughnessFactor + hsD.y * 0.15 + (hs_noise(vBind * 300.0) - 0.5) * 0.12, 0.2, 1.0);`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
normal = hsPerturb(-vViewPosition, normal, vec2(dFdx(hsD.x), dFdy(hsD.x)), faceDirection);`,
      );
  };
  mat.customProgramCacheKey = () => 'hand-skin-v1' + (opts.forearm ? 'f' : 'h');
  return mat;
}

export function createNailMaterial() {
  return new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#b98673'),
    roughness: 0.28,
    clearcoat: 0.7,
    clearcoatRoughness: 0.25,
    sheen: 0.2,
    sheenColor: new THREE.Color('#e0b3a0'),
    vertexColors: true,
  });
}
