import * as THREE from 'three';

// Modern slab smartphone (≈ 71.6 × 147.6 × 8 mm). Local frame: x right, y up, z out of the screen.

export const PHONE = { w: 0.0716, h: 0.1476, d: 0.008, r: 0.0098, screenW: 0.067, screenH: 0.143, screenR: 0.0088 };
export const SCREEN_PX = { w: 600, h: 1280 };
export const SCREEN_Z = PHONE.d / 2 + 0.00012;

export type ButtonId = 'power' | 'volUp' | 'volDown';

export interface PhoneButton {
  id: ButtonId;
  mesh: THREE.Mesh;
  /** centre of the outer face, phone-local */
  pos: THREE.Vector3;
  normal: THREE.Vector3;
  half: THREE.Vector2; // half extents along y and z
  pressed: boolean;
}

const roundedRect = (w: number, h: number, r: number) => {
  const s = new THREE.Shape();
  const x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h);
  s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  return s;
};

const planarUV = (g: THREE.BufferGeometry, w: number, h: number) => {
  const p = g.attributes.position;
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    uv[i * 2] = p.getX(i) / w + 0.5;
    uv[i * 2 + 1] = p.getY(i) / h + 0.5;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
};

export class PhoneModel {
  group = new THREE.Group();
  screenMesh: THREE.Mesh;
  screenMaterial: THREE.MeshBasicMaterial;
  texture: THREE.CanvasTexture;
  buttons: Record<ButtonId, PhoneButton>;
  flashLight: THREE.SpotLight;

  constructor(canvas: HTMLCanvasElement) {
    const { w, h, d, r } = PHONE;
    this.group.name = 'phone';
    const bevel = 0.0019;
    const body = new THREE.ExtrudeGeometry(roundedRect(w - bevel * 2, h - bevel * 2, r - bevel), {
      depth: d - bevel * 2,
      bevelEnabled: true,
      bevelThickness: bevel,
      bevelSize: bevel,
      bevelSegments: 8,
      curveSegments: 28,
    });
    body.translate(0, 0, -(d - bevel * 2) / 2);
    const frame = new THREE.MeshPhysicalMaterial({ color: '#7d8187', metalness: 1, roughness: 0.32, clearcoat: 0.3 });
    const bodyMesh = new THREE.Mesh(body, frame);
    bodyMesh.castShadow = bodyMesh.receiveShadow = true;
    bodyMesh.name = 'phone_body';
    this.group.add(bodyMesh);

    // front black glass (bezel)
    const front = planarUV(new THREE.ShapeGeometry(roundedRect(w - 0.0016, h - 0.0016, r - 0.0008), 24), w, h);
    const glass = new THREE.MeshPhysicalMaterial({ color: '#050506', roughness: 0.08, clearcoat: 1, clearcoatRoughness: 0.05 });
    const frontMesh = new THREE.Mesh(front, glass);
    frontMesh.position.z = d / 2 + 0.00005;
    frontMesh.receiveShadow = true;
    this.group.add(frontMesh);

    // display
    this.texture = new THREE.CanvasTexture(canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 8;
    this.screenMaterial = new THREE.MeshBasicMaterial({ map: this.texture, toneMapped: false });
    const scr = planarUV(new THREE.ShapeGeometry(roundedRect(PHONE.screenW, PHONE.screenH, PHONE.screenR), 24), PHONE.screenW, PHONE.screenH);
    this.screenMesh = new THREE.Mesh(scr, this.screenMaterial);
    this.screenMesh.position.z = SCREEN_Z;
    this.screenMesh.name = 'phone_screen';
    this.group.add(this.screenMesh);
    // cover-glass reflections over the display (receives the hand's shadow too)
    const cover = new THREE.Mesh(
      scr.clone(),
      new THREE.MeshPhysicalMaterial({ color: '#000', transparent: true, opacity: 0.12, roughness: 0.04, metalness: 0, clearcoat: 1 }),
    );
    cover.position.z = SCREEN_Z + 0.00006;
    cover.receiveShadow = true;
    this.group.add(cover);
    const shadowCatcher = new THREE.Mesh(scr.clone(), new THREE.ShadowMaterial({ opacity: 0.35 }));
    shadowCatcher.position.z = SCREEN_Z + 0.00009;
    shadowCatcher.receiveShadow = true;
    this.group.add(shadowCatcher);

    // back glass + camera island
    const backG = new THREE.ShapeGeometry(roundedRect(w - 0.0016, h - 0.0016, r - 0.0008), 24);
    const back = new THREE.Mesh(backG, new THREE.MeshPhysicalMaterial({ color: '#2f3237', roughness: 0.55, clearcoat: 0.4 }));
    back.position.z = -d / 2 - 0.00005;
    back.rotation.y = Math.PI;
    this.group.add(back);
    const island = new THREE.Mesh(
      new THREE.ExtrudeGeometry(roundedRect(0.034, 0.036, 0.008), { depth: 0.0012, bevelEnabled: true, bevelSize: 0.0006, bevelThickness: 0.0005, bevelSegments: 4, curveSegments: 16 }),
      new THREE.MeshPhysicalMaterial({ color: '#34373c', roughness: 0.25, clearcoat: 1 }),
    );
    island.rotation.y = Math.PI;
    island.position.set(w / 2 - 0.0215, h / 2 - 0.0215, -d / 2 - 0.0001);
    island.castShadow = true;
    this.group.add(island);
    const lensMat = new THREE.MeshPhysicalMaterial({ color: '#0a0c10', roughness: 0.05, metalness: 0.2, clearcoat: 1 });
    const ringMat = new THREE.MeshPhysicalMaterial({ color: '#8b8f95', metalness: 1, roughness: 0.25 });
    for (const [lx, ly] of [[0.0072, 0.0075], [0.0072, -0.0075], [-0.0075, 0]]) {
      const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.0062, 0.0064, 0.0016, 40), ringMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(island.position.x - lx, island.position.y + ly, -d / 2 - 0.0022);
      const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.0049, 0.0049, 0.0004, 40), lensMat);
      lens.rotation.x = Math.PI / 2;
      lens.position.set(ring.position.x, ring.position.y, -d / 2 - 0.003);
      this.group.add(ring, lens);
    }
    const flash = new THREE.Mesh(new THREE.CircleGeometry(0.0018, 20), new THREE.MeshBasicMaterial({ color: '#fff7df' }));
    flash.rotation.y = Math.PI;
    flash.position.set(island.position.x + 0.0075, island.position.y - 0.0115, -d / 2 - 0.0019);
    flash.name = 'phone_flash';
    this.group.add(flash);
    this.flashLight = new THREE.SpotLight('#fff3d6', 0, 1.2, 0.9, 0.6, 1.5);
    this.flashLight.position.copy(flash.position);
    this.flashLight.target.position.set(flash.position.x, flash.position.y, -1);
    this.group.add(this.flashLight, this.flashLight.target);

    // side buttons
    const btnMat = new THREE.MeshPhysicalMaterial({ color: '#7b7f85', metalness: 1, roughness: 0.3 });
    const mk = (id: ButtonId, side: 1 | -1, y: number, len: number): PhoneButton => {
      const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.0011, len, 6, 12), btnMat);
      mesh.scale.set(0.75, 1, 1);
      const x = side * (w / 2 + 0.0003);
      mesh.position.set(x, y, 0);
      mesh.castShadow = true;
      mesh.name = `phone_btn_${id}`;
      this.group.add(mesh);
      return {
        id,
        mesh,
        pos: new THREE.Vector3(side * (w / 2 + 0.0009), y, 0),
        normal: new THREE.Vector3(side, 0, 0),
        half: new THREE.Vector2(len / 2 + 0.0012, 0.0025),
        pressed: false,
      };
    };
    this.buttons = {
      power: mk('power', 1, 0.034, 0.016),
      volUp: mk('volUp', -1, 0.032, 0.011),
      volDown: mk('volDown', -1, 0.015, 0.011),
    };
    const action = new THREE.Mesh(new THREE.CapsuleGeometry(0.0011, 0.005, 6, 12), btnMat);
    action.scale.set(0.75, 1, 1);
    action.position.set(-(w / 2 + 0.0003), 0.051, 0);
    this.group.add(action);
  }

  /** Screen coords (u right, v down, 0..1) + height above glass → phone-local point. */
  screenToLocal(u: number, v: number, h = 0, out = new THREE.Vector3()) {
    return out.set((u - 0.5) * PHONE.screenW, (0.5 - v) * PHONE.screenH, SCREEN_Z + h);
  }

  localToScreen(p: THREE.Vector3) {
    return { u: p.x / PHONE.screenW + 0.5, v: 0.5 - p.y / PHONE.screenH, h: p.z - SCREEN_Z };
  }

  setButtonPressed(id: ButtonId, pressed: boolean) {
    const b = this.buttons[id];
    b.pressed = pressed;
    b.mesh.position.x = Math.sign(b.normal.x) * (PHONE.w / 2 + (pressed ? -0.0002 : 0.0003));
  }
}
