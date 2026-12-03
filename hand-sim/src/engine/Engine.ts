import * as THREE from 'three';
import { HandRig, type Side } from '../rig/HandRig.ts';
import { solveFingerIK } from '../rig/ik.ts';
import { FINGERS, lerpPose, type Finger, type Pose } from '../rig/pose.ts';
import { PhoneModel, PHONE, SCREEN_PX, type ButtonId } from '../phone/PhoneModel.ts';
import { createPhoneOS, W, H, type PhoneOS } from '../screen/index.ts';
import { GRIPS } from '../gestures/grips.ts';
import { GESTURES } from '../gestures/library.ts';
import { sampleTrack, trackEnd } from '../gestures/path.ts';
import { effFinger, effSide, type BuiltGesture, type Effector, type Grip, type HandPlacement, type Key } from '../gestures/types.ts';

export const STEP = 1 / 60;
const DOWN_H = 0.0012; // pad within 1.2 mm of the glass → touch down
const UP_H = 0.0026; // hysteresis
const SIDES: Side[] = ['R', 'L'];

export type Mode = 'gesture' | 'pose' | 'clip';

interface HandState {
  rig: HandRig;
  placement?: HandPlacement;
  visible: boolean;
  /** user adjustment of the hand relative to its grip placement (phone-local) */
  offset: THREE.Matrix4;
  freePos: THREE.Vector3;
  padOffset: Partial<Record<Finger, THREE.Vector3>>;
}

interface Snapshot {
  phone: THREE.Matrix4;
  roots: Record<Side, THREE.Matrix4 | null>;
  poses: Record<Side, Pose>;
}

const v = () => new THREE.Vector3();
const ease = (t: number) => t * t * (3 - 2 * t);

export class Engine {
  world = Object.assign(new THREE.Group(), { name: 'hand_sim' });
  phoneRoot = new THREE.Group();
  phone: PhoneModel;
  os: PhoneOS;
  canvas: HTMLCanvasElement;
  hands = {} as Record<Side, HandState>;
  grip: Grip = GRIPS['right-one'];
  gesture: BuiltGesture | null = null;
  t = 0;
  playing = false;
  speed = 1;
  loop = false;
  mode: Mode = 'gesture';
  touchMode: 'finger' | 'direct' = 'finger';
  /** finger currently driven by the mouse on the screen (click/drag on the phone) */
  live: { eff: Effector; x: number; y: number; down: boolean; idle: number } | null = null;
  /** fingertip dragged by a 3D handle (IK posing) */
  handleTarget: { eff: Effector; world: THREE.Vector3 } | null = null;
  contacts: Record<string, boolean> = {};
  ikError: Partial<Record<Effector, number>> = {};
  warning = '';
  version = 0;
  mixer: THREE.AnimationMixer | null = null;
  clipAction: THREE.AnimationAction | null = null;
  private transition: { from: Snapshot; t: number } | null = null;
  private acc = 0;
  private listeners = new Set<() => void>();
  private phoneBase = new THREE.Matrix4();
  private lastNotify = 0;

  constructor(right: HandRig, left: HandRig) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = SCREEN_PX.w;
    this.canvas.height = SCREEN_PX.h;
    this.os = createPhoneOS(this.canvas);
    this.phone = new PhoneModel(this.canvas);
    this.phoneRoot.name = 'phone_root';
    this.phoneRoot.add(this.phone.group);
    this.world.add(this.phoneRoot);
    for (const [side, rig] of [['R', right], ['L', left]] as const) {
      this.hands[side] = { rig, visible: false, offset: new THREE.Matrix4(), freePos: v(), padOffset: {} };
      rig.root.visible = false;
      this.world.add(rig.root);
    }
    this.setGrip('right-one', true);
    this.os.draw();
  }

  // ------------------------------------------------------------ subscriptions (React)
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  notify(force = false) {
    const now = performance.now();
    if (!force && now - this.lastNotify < 60) return;
    this.lastNotify = now;
    this.version++;
    for (const l of this.listeners) l();
  }

  // ------------------------------------------------------------ placement
  private placementMatrix(rig: HandRig, p: HandPlacement, pos?: THREE.Vector3) {
    const Y = new THREE.Vector3(...p.finger).normalize();
    const Z = new THREE.Vector3(...p.palm);
    Z.sub(Y.clone().multiplyScalar(Z.dot(Y))).normalize();
    const X = Y.clone().cross(Z).multiplyScalar(rig.handed);
    const D = new THREE.Matrix4().makeBasis(X, Y, Z).setPosition(pos ?? new THREE.Vector3(...p.pos));
    return D.multiply(rig.canon.clone().invert());
  }

  private setRoot(hs: HandState, local: THREE.Matrix4) {
    const m = this.phoneRoot.matrixWorld.clone().multiply(hs.offset).multiply(local);
    m.decompose(hs.rig.root.position, hs.rig.root.quaternion, hs.rig.root.scale);
    hs.rig.root.updateMatrixWorld(true);
  }

  private snapshot(): Snapshot {
    const roots = {} as Snapshot['roots'];
    const poses = {} as Snapshot['poses'];
    for (const s of SIDES) {
      const hs = this.hands[s];
      roots[s] = hs.visible ? hs.rig.root.matrix.clone().compose(hs.rig.root.position, hs.rig.root.quaternion, hs.rig.root.scale) : null;
      poses[s] = { ...hs.rig.pose };
    }
    return { phone: this.phoneRoot.matrix.clone(), roots, poses };
  }

  setGrip(id: string, instant = false) {
    const grip = GRIPS[id];
    if (!grip) return;
    if (!instant) this.transition = { from: this.snapshot(), t: 0 };
    this.grip = grip;
    const e = new THREE.Euler(...grip.phone.rot);
    this.phoneBase.compose(new THREE.Vector3(...grip.phone.pos), new THREE.Quaternion().setFromEuler(e), new THREE.Vector3(1, 1, 1));
    this.applyPhoneBase();
    for (const s of SIDES) {
      const hs = this.hands[s];
      hs.placement = grip[s];
      hs.visible = !!hs.placement;
      hs.rig.root.visible = hs.visible || !!this.transition?.from.roots[s];
      hs.offset.identity();
      if (!hs.placement) continue;
      hs.rig.setPose(hs.placement.pose);
      this.setRoot(hs, this.placementMatrix(hs.rig, hs.placement));
      hs.freePos.set(...hs.placement.pos);
      hs.padOffset = {};
      if (hs.placement.free) {
        const inv = this.phoneRoot.matrixWorld.clone().invert();
        for (const f of FINGERS) hs.padOffset[f] = hs.rig.padWorld(f).applyMatrix4(inv).sub(hs.freePos);
      }
    }
    this.releaseAllContacts();
    this.notify(true);
  }

  setPhoneBase(m: THREE.Matrix4) {
    this.phoneBase.copy(m);
    this.applyPhoneBase();
  }

  private applyPhoneBase() {
    this.phoneBase.decompose(this.phoneRoot.position, this.phoneRoot.quaternion, this.phoneRoot.scale);
    this.phoneRoot.updateMatrixWorld(true);
  }

  // ------------------------------------------------------------ gestures
  playGesture(id: string) {
    const g = GESTURES.find((x) => x.id === id);
    if (!g) return;
    const changeGrip = g.grip !== this.grip.id;
    this.mode = 'gesture';
    this.stopClip();
    this.live = null;
    this.handleTarget = null;
    if (changeGrip) this.setGrip(g.grip);
    this.prepare(g);
    this.playing = true;
    this.notify(true);
  }

  private prepare(g: (typeof GESTURES)[number]) {
    this.releaseAllContacts();
    this.os.reset();
    g.scenario?.(this.os);
    const tracks = g.build(this.os, this.grip);
    const duration = Math.max(...tracks.map(trackEnd)) + 0.35;
    this.gesture = { ...g, tracks, duration };
    this.t = 0;
    this.acc = 0;
    for (const s of SIDES) {
      const hs = this.hands[s];
      if (hs.placement) {
        hs.rig.setPose(hs.placement.pose);
        hs.freePos.set(...hs.placement.pos);
      }
    }
    this.os.draw();
  }

  replay() {
    if (!this.gesture) return;
    const g = GESTURES.find((x) => x.id === this.gesture!.id)!;
    this.prepare(g);
    this.playing = true;
    this.notify(true);
  }

  resetScene() {
    this.playing = false;
    this.gesture = null;
    this.mode = 'gesture';
    this.stopClip();
    this.live = null;
    this.handleTarget = null;
    this.os.reset();
    this.setGrip(this.grip.id);
    this.notify(true);
  }

  /** Deterministic scrub: rebuild the scenario and re-simulate up to time t. */
  seek(t: number) {
    if (!this.gesture) return;
    const g = GESTURES.find((x) => x.id === this.gesture!.id)!;
    this.transition = null;
    this.setGrip(g.grip, true);
    this.prepare(g);
    const steps = Math.round(Math.min(t, this.gesture.duration) / STEP);
    for (let i = 0; i < steps; i++) {
      this.step(STEP, true);
      this.t += STEP;
    }
    this.step(0, false);
    this.os.draw();
    this.notify(true);
  }

  /** world-space target of an effector at the current gesture time (or rest/live) */
  private effectorLocal(eff: Effector, out: THREE.Vector3): { h: number } | null {
    const tr = this.gesture?.tracks.find((x) => x.eff === eff);
    if (tr && this.mode === 'gesture') {
      const { a, b, u } = sampleTrack(tr, this.t);
      const pa = this.keyLocal(a, v()), pb = this.keyLocal(b, v());
      out.copy(pa).lerp(pb, u);
      return { h: a.h + (b.h - a.h) * u };
    }
    if (this.live?.eff === eff) {
      const k = { t: 0, x: this.live.x, y: this.live.y, h: this.live.down ? -0.0012 : 0.012 };
      this.keyLocal(k, out);
      return { h: k.h };
    }
    const rest = this.grip.rest[eff];
    if (rest) {
      this.keyLocal({ t: 0, ...rest }, out);
      return { h: rest.h };
    }
    return null;
  }

  private keyLocal(k: Key, out: THREE.Vector3) {
    if (k.btn) {
      const b = this.phone.buttons[k.btn];
      return out.copy(b.pos).addScaledVector(b.normal, k.h);
    }
    return this.phone.screenToLocal(k.x / W, k.y / H, k.h, out);
  }

  private trackWeight(eff: Effector) {
    const tr = this.gesture?.tracks.find((x) => x.eff === eff);
    if (!tr || this.mode !== 'gesture') return 0;
    const t0 = tr.keys[0].t, t1 = trackEnd(tr);
    return ease(Math.min(1, Math.max(0, (this.t - t0) / 0.3))) * (1 - ease(Math.min(1, Math.max(0, (this.t - (t1 - 0.3)) / 0.3))));
  }

  // ------------------------------------------------------------ simulation
  frame(dt: number) {
    dt = Math.min(dt, 0.1);
    if (this.transition) {
      this.transition.t += dt / 0.55;
      if (this.transition.t >= 1) this.transition = null;
      this.step(0, false);
      this.os.update(dt);
    } else if (this.mode === 'clip') {
      this.mixer?.update(dt * this.speed);
      for (const s of SIDES) this.hands[s].rig.root.updateMatrixWorld(true);
      this.detectContacts();
      this.os.update(dt);
    } else if (this.gesture && this.playing) {
      this.acc += dt * this.speed;
      while (this.acc >= STEP) {
        this.acc -= STEP;
        this.step(STEP, true);
        this.t += STEP;
        if (this.t >= this.gesture.duration) {
          if (this.loop) {
            this.replay();
          } else {
            this.playing = false;
            this.t = this.gesture.duration;
          }
          break;
        }
      }
    } else {
      const midGesture = this.gesture && this.t > 0 && this.t < this.gesture.duration;
      this.updateLive();
      this.step(dt, !midGesture);
      if (this.live && !this.live.down) {
        this.live.idle += dt;
        if (this.live.idle > 0.9) this.live = null;
      }
    }
    this.os.draw();
    this.phone.texture.needsUpdate = true;
    this.phone.screenMaterial.color.setScalar(0.35 + 0.65 * this.os.brightness);
    this.phone.flashLight.intensity = this.os.toggles.flashlight ? 4 : 0;
    this.notify();
  }

  /** One simulation step: place hands, solve IK, detect touches, advance the phone OS. */
  step(dt: number, advanceOS: boolean) {
    const k = dt > 0 ? 1 - Math.exp(-dt * 16) : 1;
    let worst = '';
    for (const s of SIDES) {
      const hs = this.hands[s];
      if (!hs.visible || !hs.placement) continue;
      const rig = hs.rig;
      const P = hs.placement;
      if (this.mode !== 'gesture') {
        rig.applyPose();
        if (this.handleTarget && effSide(this.handleTarget.eff) === s) {
          const f = effFinger(this.handleTarget.eff);
          solveFingerIK(rig, f, this.handleTarget.world, { iterations: 14 });
        }
        continue;
      }
      // targets for this hand's fingers
      const targets: Partial<Record<Finger, { p: THREE.Vector3; h: number; w: number }>> = {};
      for (const f of FINGERS) {
        const eff = `${s}.${f}` as Effector;
        const p = v();
        const anchor = P.anchors?.[f];
        const tw = this.trackWeight(eff);
        const isInteractor = this.grip.interactors.includes(eff);
        if (anchor && !(this.live?.eff === eff)) {
          const a = new THREE.Vector3(...anchor);
          if (tw > 0) {
            const r = this.effectorLocal(eff, p)!;
            targets[f] = { p: a.lerp(p, tw), h: r.h, w: 1 };
          } else targets[f] = { p: a, h: 0, w: 1 };
        } else if (isInteractor || tw > 0 || this.live?.eff === eff) {
          const r = this.effectorLocal(eff, p);
          if (r) targets[f] = { p, h: r.h, w: 1 };
        }
      }
      // free hand: the arm carries the hand toward its active fingertips
      if (P.free) {
        const goal = v();
        let n = 0;
        for (const f of FINGERS) {
          const tg = targets[f];
          const off = hs.padOffset[f];
          if (!tg || !off) continue;
          const approach = tg.p.clone();
          approach.z += Math.max(0, 0.007 - tg.h);
          goal.add(approach.sub(off));
          n++;
        }
        if (n) hs.freePos.lerp(goal.multiplyScalar(1 / n), k);
        this.setRoot(hs, this.placementMatrix(rig, P, hs.freePos));
      } else this.setRoot(hs, this.placementMatrix(rig, P));
      // wrist + untargeted fingers relax toward the grip pose
      for (const key of ['wrist.pitch', 'wrist.yaw', 'wrist.roll']) rig.pose[key] += ((P.pose[key] ?? 0) - rig.pose[key]) * k;
      rig.applyPose();
      for (const f of FINGERS) {
        const tg = targets[f];
        if (!tg) {
          for (const j of ['0', '1', '2', 'spread', 'opp']) {
            const key = `${f}.${j}`;
            if (key in rig.pose) rig.pose[key] += ((P.pose[key] ?? 0) - rig.pose[key]) * k;
          }
          rig.updateFinger(f);
          continue;
        }
        const world = tg.p.clone().applyMatrix4(this.phoneRoot.matrixWorld);
        const err = solveFingerIK(rig, f, world, { iterations: 12, pref: P.pose, prefWeight: 0.02 });
        const eff = `${s}.${f}` as Effector;
        this.ikError[eff] = err;
        if (err > 0.006 && (this.grip.interactors.includes(eff) || this.live?.eff === eff) && tg.h < 0.004) worst = `${f === 'thumb' ? 'Thumb' : f} can't reach that point in this grip (${(err * 1000).toFixed(0)} mm short)`;
      }
    }
    this.warning = worst;
    if (this.transition) this.applyTransition();
    else {
      this.detectContacts();
      if (advanceOS && dt > 0) this.os.update(dt);
    }
  }

  private applyTransition() {
    const tr = this.transition!;
    const u = ease(Math.min(1, tr.t));
    const tmpP = v(), tmpQ = new THREE.Quaternion(), tmpS = v();
    for (const s of SIDES) {
      const hs = this.hands[s];
      const from = tr.from.roots[s];
      const root = hs.rig.root;
      if (from && hs.visible) {
        from.decompose(tmpP, tmpQ, tmpS);
        root.position.lerpVectors(tmpP, root.position, u);
        root.quaternion.slerpQuaternions(tmpQ, root.quaternion.clone(), u);
      } else if (from && !hs.visible) {
        from.decompose(root.position, root.quaternion, root.scale);
        root.position.y -= 0.25 * u;
        root.visible = u < 0.98;
      } else if (!from && hs.visible) root.position.y -= 0.25 * (1 - u);
      root.updateMatrixWorld(true);
      if (from && hs.visible) {
        const keep = hs.rig.pose;
        hs.rig.pose = lerpPose(tr.from.poses[s], keep, u);
        hs.rig.applyPose();
        hs.rig.pose = keep;
      }
    }
  }

  // ------------------------------------------------------------ touches
  private detectContacts() {
    const inv = this.phoneRoot.matrixWorld.clone().invert();
    const pressedBtn: Record<ButtonId, boolean> = { power: false, volUp: false, volDown: false };
    for (const s of SIDES) {
      const hs = this.hands[s];
      if (!hs.visible) {
        for (const f of FINGERS) this.contactUp(`${s}.${f}`);
        continue;
      }
      for (const f of FINGERS) {
        const id = `${s}.${f}`;
        const p = hs.rig.padWorld(f).applyMatrix4(inv);
        const { u, v: vv, h } = this.phone.localToScreen(p);
        const onScreen = u > -0.01 && u < 1.01 && vv > -0.01 && vv < 1.01;
        const x = Math.min(W, Math.max(0, u * W)), y = Math.min(H, Math.max(0, vv * H));
        if (this.contacts[id]) {
          if (h > UP_H || !onScreen) this.contactUp(id, x, y);
          else this.os.pointerMove(id, x, y);
        } else if (onScreen && h < DOWN_H && h > -0.006) {
          this.contacts[id] = true;
          this.os.pointerDown(id, x, y);
        }
        for (const b of Object.values(this.phone.buttons)) {
          const d = p.clone().sub(b.pos);
          const depth = d.dot(b.normal);
          const lateralY = Math.abs(d.y), lateralZ = Math.abs(d.z);
          const was = b.pressed;
          if (lateralY < b.half.x && lateralZ < 0.004 && depth < (was ? 0.0012 : 0.0002) && depth > -0.006) pressedBtn[b.id] = true;
        }
      }
    }
    for (const b of Object.values(this.phone.buttons)) {
      if (b.pressed !== pressedBtn[b.id]) {
        this.phone.setButtonPressed(b.id, pressedBtn[b.id]);
        this.os.pressButton(b.id, pressedBtn[b.id]);
      }
    }
  }

  private contactUp(id: string, x?: number, y?: number) {
    if (!this.contacts[id]) return;
    this.contacts[id] = false;
    const last = this.os.activePointers().find((p) => p.id === id);
    this.os.pointerUp(id, x ?? last?.x ?? 0, y ?? last?.y ?? 0);
  }

  private releaseAllContacts() {
    for (const id of Object.keys(this.contacts)) this.contactUp(id);
    for (const b of Object.values(this.phone.buttons)) if (b.pressed) this.phone.setButtonPressed(b.id, false);
  }

  // ------------------------------------------------------------ mouse on the phone screen
  /** u,v in 0..1 (v down). In finger mode the grip's main finger travels there and presses. */
  screenPointer(kind: 'down' | 'move' | 'up', u: number, vv: number) {
    const x = u * W, y = vv * H;
    if (this.touchMode === 'direct') {
      if (kind === 'down') this.os.pointerDown('mouse', x, y);
      else if (kind === 'move') this.os.pointerMove('mouse', x, y);
      else this.os.pointerUp('mouse', x, y);
      return;
    }
    if (kind === 'down') {
      if (this.playing) this.playing = false;
      this.gesture = null;
      this.mode = 'gesture';
      this.handleTarget = null;
      const eff = this.grip.interactors.find((e) => this.grip.rest[e]) ?? this.grip.interactors[0];
      this.live = { eff, x, y, down: false, idle: 0 };
      this.pendingDown = true;
    } else if (this.live) {
      this.live.x = x;
      this.live.y = y;
      if (kind === 'up') {
        this.live.down = false;
        this.live.idle = 0;
        this.pendingDown = false;
      }
    }
  }
  private pendingDown = false;

  /** called every frame: press once the finger has arrived above the clicked point */
  updateLive() {
    if (!this.live || !this.pendingDown) return;
    const hs = this.hands[effSide(this.live.eff)];
    const pad = hs.rig.padWorld(effFinger(this.live.eff)).applyMatrix4(this.phoneRoot.matrixWorld.clone().invert());
    const s = this.phone.localToScreen(pad);
    if (Math.hypot(s.u * W - this.live.x, s.v * H - this.live.y) < 45 || this.live.idle > 0.5) {
      this.live.down = true;
      this.pendingDown = false;
    }
    this.live.idle += STEP;
  }

  // ------------------------------------------------------------ manual posing
  enterPoseMode() {
    if (this.mode === 'pose') return;
    this.mode = 'pose';
    this.playing = false;
    this.live = null;
    this.stopClip();
    this.notify(true);
  }

  setParam(side: Side, key: string, value: number) {
    this.enterPoseMode();
    this.hands[side].rig.pose[key] = value;
    this.hands[side].rig.applyPose();
    this.notify(true);
  }

  setPose(side: Side, pose: Pose) {
    this.enterPoseMode();
    this.hands[side].rig.setPose(pose);
    this.notify(true);
  }

  backToGrip() {
    this.mode = 'gesture';
    this.handleTarget = null;
    this.stopClip();
    this.setGrip(this.grip.id);
  }

  /** user moved a hand with the gizmo: keep it as an offset from the grip placement */
  setHandOffsetFromWorld(side: Side) {
    const hs = this.hands[side];
    if (!hs.placement) return;
    const root = hs.rig.root;
    root.updateMatrix();
    const local = this.placementMatrix(hs.rig, hs.placement, hs.placement.free ? hs.freePos : undefined);
    hs.offset.copy(this.phoneRoot.matrixWorld.clone().invert().multiply(root.matrix).multiply(local.invert()));
  }

  // ------------------------------------------------------------ clips (AnimationMixer)
  playClip(clip: THREE.AnimationClip, loop = true) {
    this.stopClip();
    this.mode = 'clip';
    this.playing = false;
    this.mixer = new THREE.AnimationMixer(this.world);
    this.clipAction = this.mixer.clipAction(clip);
    this.clipAction.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
    this.clipAction.clampWhenFinished = true;
    this.clipAction.play();
    this.notify(true);
  }

  stopClip() {
    this.clipAction?.stop();
    this.mixer?.stopAllAction();
    this.mixer = null;
    this.clipAction = null;
    if (this.mode === 'clip') this.mode = 'gesture';
  }

  get duration() {
    return this.gesture?.duration ?? 0;
  }

  /** screen-space touch points of fingers currently in contact (for the HUD) */
  get touching() {
    return Object.entries(this.contacts).filter(([, d]) => d).map(([id]) => id);
  }

  phoneSize() {
    return PHONE;
  }
}
