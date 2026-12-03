import test from 'node:test';
import assert from 'node:assert/strict';
import { HOLD_L, HOLD_R, THUMB, FINGER, INDEX_IK, padOf, solveChain, screenToStage, toLocal, toWorld, freePlacement, type Placement } from '../src/rig/HandRig.ts';
import { StepBuilder, sampleTrack } from '../src/gestures/compile.ts';
import { REST } from '../src/gestures/types.ts';
import { KEYS, keyCenter } from '../src/phone/layout.ts';

const reachErr = (pl: Placement, x: number, y: number) => {
  const tgt = toLocal(pl, screenToStage({ x, y }));
  let a = THUMB.rest.slice();
  for (let i = 0; i < 4; i++) a = solveChain(THUMB, a, tgt);
  const pad = padOf(THUMB, a);
  return { err: Math.hypot(pad.x - tgt.x, pad.y - tgt.y), a };
};

test('placement round-trips (incl. mirrored hand)', () => {
  for (const pl of [HOLD_R, HOLD_L]) {
    const p = { x: 123, y: -222 };
    const q = toLocal(pl, toWorld(pl, p));
    assert.ok(Math.hypot(p.x - q.x, p.y - q.y) < 1e-6);
  }
});

test('IK reaches reachable targets and respects joint limits when it cannot', () => {
  const near = reachErr(HOLD_R, 200, 400);
  assert.ok(near.err < 1, `err ${near.err}`);
  const far = reachErr(HOLD_R, 20, 20); // far corner, out of thumb reach
  assert.ok(far.err > 20);
  far.a.forEach((v, i) => assert.ok(v >= THUMB.min[i] - 1e-9 && v <= THUMB.max[i] + 1e-9));
});

test('every keyboard key is reachable by the thumb that is assigned to it', () => {
  for (const k of KEYS) {
    const c = keyCenter(k.id);
    const pl = c.x < 170 ? HOLD_L : HOLD_R;
    const { err } = reachErr(pl, c.x, c.y);
    assert.ok(err < 9, `key "${k.id}" off by ${err.toFixed(1)}px`);
  }
});

test('free hand: index and thumb can both reach a pinch at every spread', () => {
  const c = { x: 170, y: 360 }, a = (35 * Math.PI) / 180;
  for (const d of [38, 80, 120, 130]) {
    const I = screenToStage({ x: c.x - d * Math.cos(a), y: c.y - d * Math.sin(a) });
    const T = screenToStage({ x: c.x + d * Math.cos(a), y: c.y + d * Math.sin(a) });
    const pl = freePlacement(I, T, 0);
    let ia = [0, 0, 0], ta = THUMB.rest.slice();
    for (let i = 0; i < 4; i++) { ia = solveChain(FINGER.index, ia, toLocal(pl, I), INDEX_IK); ta = solveChain(THUMB, ta, toLocal(pl, T)); }
    const ip = toWorld(pl, padOf(FINGER.index, ia)), tp = toWorld(pl, padOf(THUMB, ta));
    assert.ok(Math.hypot(ip.x - I.x, ip.y - I.y) < 3 && Math.hypot(tp.x - T.x, tp.y - T.y) < 3, `spread ${d}`);
  }
});

test('StepBuilder: tap presses exactly on the target and lifts afterwards', () => {
  const b = new StepBuilder(REST);
  const press = b.tap('R', { x: 100, y: 200 });
  const keys = b.tracks().R!;
  for (let i = 1; i < keys.length; i++) assert.ok(keys[i].t > keys[i - 1].t, 'keys strictly increasing');
  const at = sampleTrack(keys, press + 0.05, REST.R);
  assert.ok(Math.abs(at.x - 100) < 1e-6 && Math.abs(at.y - 200) < 1e-6 && at.z <= 0.04, 'pad on glass at target');
  const end = keys[keys.length - 1];
  assert.ok(end.z > 0.3, 'finger lifted at the end');
});

test('StepBuilder: pair keeps both fingers in contact for the whole drag', () => {
  const b = new StepBuilder(REST);
  b.pair(['I', 'T'], [[{ x: 100, y: 300 }, { x: 60, y: 260 }], [{ x: 200, y: 400 }, { x: 240, y: 440 }]], { dur: 1 });
  const I = b.tracks().I!, T = b.tracks().T!;
  const t0 = I.find((k) => k.z === 0)!.t, t1 = [...I].reverse().find((k) => k.z === 0)!.t;
  for (let t = t0; t <= t1; t += 0.05) {
    assert.ok(sampleTrack(I, t, REST.I).z <= 0.04 && sampleTrack(T, t, REST.T).z <= 0.04);
  }
});
