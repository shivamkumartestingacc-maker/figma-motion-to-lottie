import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { Engine } from '../engine/Engine.ts';
import { FINGERS, clampParam, type Finger } from '../rig/pose.ts';
import type { Side } from '../rig/HandRig.ts';

// Direct manipulation on the 3D hand:
//  • blue joint dots: drag up/down to bend that joint, sideways (base joints) to spread
//  • orange fingertip dots: drag the fingertip anywhere; IK solves the finger's joints
//  • green wrist dot: drag to flex / deviate the wrist

interface Item {
  side: Side;
  kind: 'joint' | 'tip' | 'wrist';
  f?: Finger;
  j?: number;
}

const COLORS = { joint: '#4da3ff', tip: '#ff9f43', wrist: '#3ddc84' };

export function Handles({ engine }: { engine: Engine }) {
  const { camera, gl } = useThree();
  const controls = useThree((s) => s.controls) as unknown as { enabled: boolean } | null;
  const items = useMemo<Item[]>(() => {
    const out: Item[] = [];
    for (const side of ['R', 'L'] as Side[]) {
      out.push({ side, kind: 'wrist' });
      for (const f of FINGERS) {
        for (let j = 0; j < 3; j++) out.push({ side, kind: 'joint', f, j });
        out.push({ side, kind: 'tip', f });
      }
    }
    return out;
  }, []);
  const refs = useRef<(THREE.Mesh | null)[]>([]);
  const geo = useMemo(() => new THREE.SphereGeometry(1, 16, 12), []);

  useFrame(() => {
    items.forEach((it, i) => {
      const m = refs.current[i];
      if (!m) return;
      const hs = engine.hands[it.side];
      m.visible = hs.visible;
      if (!hs.visible) return;
      const rig = hs.rig;
      if (it.kind === 'wrist') rig.wrist.getWorldPosition(m.position);
      else if (it.kind === 'tip') rig.padWorld(it.f!, m.position);
      else rig.fingers[it.f!].joints[it.j!].bone.getWorldPosition(m.position);
    });
  });

  const startDrag = (it: Item, e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    if (controls) controls.enabled = false;
    engine.enterPoseMode();
    const rig = engine.hands[it.side].rig;
    const start = { ...rig.pose };
    const x0 = e.nativeEvent.clientX, y0 = e.nativeEvent.clientY;
    const tip = it.kind === 'tip' ? rig.padWorld(it.f!) : null;
    const plane = tip ? new THREE.Plane().setFromNormalAndCoplanarPoint(camera.getWorldDirection(new THREE.Vector3()).negate(), tip) : null;
    const ray = new THREE.Raycaster();
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - x0, dy = ev.clientY - y0;
      if (it.kind === 'joint') {
        const key = `${it.f}.${it.j}`;
        rig.pose[key] = clampParam(key, start[key] - dy * 0.008);
        if (it.j === 0) rig.pose[`${it.f}.spread`] = clampParam(`${it.f}.spread`, start[`${it.f}.spread`] + dx * 0.004 * (it.side === 'R' ? -1 : 1));
        rig.applyPose();
      } else if (it.kind === 'wrist') {
        rig.pose['wrist.pitch'] = clampParam('wrist.pitch', start['wrist.pitch'] - dy * 0.006);
        rig.pose['wrist.yaw'] = clampParam('wrist.yaw', start['wrist.yaw'] + dx * 0.004);
        rig.applyPose();
      } else if (plane) {
        const r = gl.domElement.getBoundingClientRect();
        ray.setFromCamera(new THREE.Vector2(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1), camera);
        const hit = ray.ray.intersectPlane(plane, new THREE.Vector3());
        if (hit) engine.handleTarget = { eff: `${it.side}.${it.f!}`, world: hit };
      }
      engine.notify(true);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (controls) controls.enabled = true;
      engine.handleTarget = null;
      engine.notify(true);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  return (
    <group>
      {items.map((it, i) => (
        <mesh
          key={i}
          ref={(m) => void (refs.current[i] = m)}
          geometry={geo}
          scale={it.kind === 'wrist' ? 0.0055 : it.kind === 'tip' ? 0.0042 : 0.0032}
          renderOrder={10}
          onPointerDown={(e) => startDrag(it, e)}
          onPointerOver={() => (gl.domElement.style.cursor = 'grab')}
          onPointerOut={() => (gl.domElement.style.cursor = '')}
        >
          <meshBasicMaterial color={COLORS[it.kind]} depthTest={false} transparent opacity={0.85} />
        </mesh>
      ))}
    </group>
  );
}
