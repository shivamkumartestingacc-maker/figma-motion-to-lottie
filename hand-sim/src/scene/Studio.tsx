import { useEffect } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

/** Neutral studio: procedural room reflections, soft key/fill/rim lights, a seamless backdrop. */
export function Studio() {
  const { gl, scene } = useThree();
  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = env;
    scene.environmentIntensity = 0.55;
    scene.background = new THREE.Color('#1b1d21');
    return () => {
      env.dispose();
      pmrem.dispose();
    };
  }, [gl, scene]);
  return (
    <>
      <directionalLight
        position={[0.35, 0.6, 0.55]}
        intensity={2.4}
        color="#fff4ea"
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.00015}
        shadow-normalBias={0.002}
        shadow-radius={6}
        shadow-camera-left={-0.25}
        shadow-camera-right={0.25}
        shadow-camera-top={0.25}
        shadow-camera-bottom={-0.25}
        shadow-camera-near={0.1}
        shadow-camera-far={2}
      />
      <directionalLight position={[-0.6, 0.2, 0.4]} intensity={0.6} color="#dfe8ff" />
      <directionalLight position={[0, 0.4, -0.7]} intensity={1.1} color="#ffffff" />
      <hemisphereLight args={['#f3f1ee', '#2a2622', 0.35]} />
      <mesh position={[0, -0.3, 0]} rotation-x={-Math.PI / 2} receiveShadow>
        <circleGeometry args={[3, 64]} />
        <meshStandardMaterial color="#2a2d33" roughness={0.95} />
      </mesh>
    </>
  );
}
