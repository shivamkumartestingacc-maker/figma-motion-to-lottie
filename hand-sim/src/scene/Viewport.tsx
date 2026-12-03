import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { OrbitControls, TransformControls } from '@react-three/drei';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { OrbitControls as OrbitImpl } from 'three-stdlib';
import type { Engine } from '../engine/Engine.ts';
import { Studio } from './Studio.tsx';
import { Handles } from './Handles.tsx';
import { useUI, type ViewName } from '../ui/store.ts';

const VIEWS: Record<ViewName, [number, number, number]> = {
  front: [0.02, 0.05, 0.4],
  back: [-0.02, 0.05, -0.4],
  left: [-0.4, 0.04, 0.05],
  right: [0.4, 0.04, 0.05],
  top: [0.0, 0.42, 0.06],
  three: [0.22, 0.14, 0.33],
};

function Driver({ engine }: { engine: Engine }) {
  useFrame((_, dt) => engine.frame(dt));
  return null;
}

function CameraRig() {
  const { camera } = useThree();
  const controls = useRef<OrbitImpl>(null);
  const ui = useUI();
  const anim = useRef<{ to: THREE.Vector3; t: number } | null>(null);
  useEffect(() => {
    if (!ui.viewRequest) return;
    const [name] = ui.viewRequest;
    anim.current = { to: new THREE.Vector3(...VIEWS[name]), t: 0 };
  }, [ui.viewRequest]);
  useEffect(() => {
    if (!ui.zoomRequest) return;
    const c = controls.current;
    if (!c) return;
    const [k] = ui.zoomRequest;
    const dir = camera.position.clone().sub(c.target);
    dir.multiplyScalar(k);
    anim.current = { to: c.target.clone().add(dir), t: 0 };
  }, [ui.zoomRequest, camera]);
  useEffect(() => {
    if (!ui.orbitRequest) return;
    const c = controls.current;
    if (!c) return;
    const [a] = ui.orbitRequest;
    const off = camera.position.clone().sub(c.target).applyAxisAngle(new THREE.Vector3(0, 1, 0), a);
    anim.current = { to: c.target.clone().add(off), t: 0 };
  }, [ui.orbitRequest, camera]);
  useFrame((_, dt) => {
    const a = anim.current;
    if (!a) return;
    a.t = Math.min(1, a.t + dt / 0.6);
    camera.position.lerp(a.to, 1 - Math.pow(1 - a.t, 3) * 0.9 - 0.1 * (1 - a.t));
    controls.current?.update();
    if (a.t >= 1) anim.current = null;
  });
  return <OrbitControls ref={controls as never} makeDefault target={[0, -0.005, 0]} minDistance={0.12} maxDistance={1.4} enableDamping dampingFactor={0.12} />;
}

/** Mouse on the phone display → engine (finger travels there and presses, or direct touch). */
function useScreenInput(engine: Engine) {
  const controls = useThree((s) => s.controls) as unknown as { enabled: boolean } | null;
  const down = useRef(false);
  useMemo(() => {
    // overlays lying on the display must not steal the ray
    engine.phone.group.traverse((o) => {
      if (o !== engine.phone.screenMesh && (o as THREE.Mesh).isMesh && Math.abs(o.position.z - engine.phone.screenMesh.position.z) < 0.0002) o.raycast = () => {};
    });
  }, [engine]);
  const uvOf = (e: ThreeEvent<PointerEvent>) => (e.object === engine.phone.screenMesh && e.uv ? [e.uv.x, 1 - e.uv.y] : null);
  const end = (uv: number[] | null) => {
    if (!down.current) return;
    down.current = false;
    if (controls) controls.enabled = true;
    const l = engine.live;
    engine.screenPointer('up', uv?.[0] ?? (l ? l.x / 600 : 0.5), uv?.[1] ?? (l ? l.y / 1280 : 0.5));
  };
  return {
    onPointerDown: (e: ThreeEvent<PointerEvent>) => {
      const uv = uvOf(e);
      if (!uv) return;
      e.stopPropagation();
      down.current = true;
      if (controls) controls.enabled = false;
      engine.screenPointer('down', uv[0], uv[1]);
    },
    onPointerMove: (e: ThreeEvent<PointerEvent>) => {
      if (!down.current) return;
      const uv = uvOf(e);
      if (uv) engine.screenPointer('move', uv[0], uv[1]);
    },
    onPointerUp: (e: ThreeEvent<PointerEvent>) => end(uvOf(e)),
    onPointerLeave: () => end(null),
  };
}

function World({ engine }: { engine: Engine }) {
  const handlers = useScreenInput(engine);
  return <primitive object={engine.world} {...handlers} />;
}

function Gizmos({ engine }: { engine: Engine }) {
  const ui = useUI();
  const target = ui.gizmo === 'phone' ? engine.phoneRoot : ui.gizmo === 'R' || ui.gizmo === 'L' ? engine.hands[ui.gizmo].rig.root : null;
  if (!target) return null;
  return (
    <TransformControls
      object={target}
      mode={ui.gizmoMode}
      size={0.6}
      onObjectChange={() => {
        if (ui.gizmo === 'phone') {
          engine.phoneRoot.updateMatrix();
          engine.setPhoneBase(engine.phoneRoot.matrix.clone());
        } else if (ui.gizmo === 'R' || ui.gizmo === 'L') engine.setHandOffsetFromWorld(ui.gizmo);
      }}
    />
  );
}

export function Viewport({ engine }: { engine: Engine }) {
  const ui = useUI();
  return (
    <Canvas
      shadows
      dpr={[1, 2]}
      camera={{ position: VIEWS.three, fov: 32, near: 0.01, far: 20 }}
      gl={{ preserveDrawingBuffer: true, toneMapping: THREE.NeutralToneMapping, antialias: true }}
      onPointerMissed={() => undefined}
    >
      <Studio />
      <World engine={engine} />
      <Driver engine={engine} />
      <CameraRig />
      {ui.handles !== 'off' && <Handles engine={engine} />}
      <Gizmos engine={engine} />
    </Canvas>
  );
}
