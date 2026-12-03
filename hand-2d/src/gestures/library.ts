import type { Pt } from '../rig/HandRig.ts';
import { SH } from '../phone/layout.ts';
import { NOTE_DEFAULT } from '../phone/layout.ts';
import type { Ctx, Gesture, Step } from './types.ts';
import type { StepBuilder } from './compile.ts';

// Gesture library = data. Each gesture: a scenario for the phone, which hands are present, and a
// list of labelled steps built from a few primitives (tap / drag / pair / wait). Nothing here is
// specific to a component; add a gesture by adding an entry.

const P = (x: number, y: number): Pt => ({ x, y });
const idx = (word: string, off = 0) => NOTE_DEFAULT.indexOf(word) + off;
const step = (label: string, run: (b: StepBuilder, c: Ctx) => void): Step => ({ label, run });

const R = { R: true }, RF = { R: true, F: true }, RL = { R: true, L: true };

const g = (id: string, name: string, group: string, desc: string, hands: Gesture['hands'], scenario: Gesture['scenario'], steps: Step[]): Gesture => ({ id, name, group, desc, hands, scenario, steps });

/** Two-finger pinch/zoom paths along a diagonal axis. */
function pinchPaths(c: Pt, a: number, d0: number, d1: number): Pt[][] {
  const u = P(Math.cos((a * Math.PI) / 180), Math.sin((a * Math.PI) / 180));
  const at = (d: number, s: number) => P(c.x + s * d * u.x, c.y + s * d * u.y);
  return [[at(d0, -1), at(d1, -1)], [at(d0, 1), at(d1, 1)]];
}
function arcPaths(c: Pt, r: number, a0: number, a1: number): Pt[][] {
  const arc = (off: number) => Array.from({ length: 14 }, (_, i) => {
    const a = ((a0 + ((a1 - a0) * i) / 13 + off) * Math.PI) / 180;
    return P(c.x + r * Math.cos(a), c.y + r * Math.sin(a));
  });
  return [arc(0), arc(180)];
}
function typeSteps(text: string, label: string, twoThumb: boolean): Step[] {
  return [step(label, (b, c) => {
    let at = 0.3;
    for (const ch of text) {
      const p = c.key(ch);
      const eff = twoThumb ? (p.x < 170 ? 'L' : 'R') : 'R';
      const pressed = b.tap(eff, p, { at: twoThumb ? at : undefined, hold: 0.04, release: 0.1 });
      at = Math.max(at + 0.2, pressed + 0.16); // keystrokes stay in order even when thumbs travel different distances
    }
  })];
}

export const GESTURES: Gesture[] = [
  // ── Basic interactions ───────────────────────────────────────────
  g('tap', 'Single tap', 'Basic interactions', 'Thumb approaches, presses the Photos icon, lifts. The app opens on contact.', R, {}, [
    step('Tap the Photos icon', (b, c) => b.tap('R', c.at('#icon-gallery'))),
  ]),
  g('double-tap', 'Double tap', 'Basic interactions', 'Two quick presses on a photo: the post is liked.', R, { app: 'feed' }, [
    step('Double-tap the photo', (b, c) => b.tap('R', c.at('.card:first-child .img'), { n: 2, gap: 0.09 })),
  ]),
  g('triple-tap', 'Triple tap', 'Basic interactions', 'Three quick presses in a note select the whole paragraph.', R, { notes: { focus: false } }, [
    step('Triple-tap a word', (b, c) => b.tap('R', c.char(idx('animator', 3)), { n: 3, gap: 0.08 })),
  ]),
  g('long-press', 'Long press', 'Basic interactions', 'Hold on an app icon until the quick-actions menu appears, then open it.', R, {}, [
    step('Press and hold the Notes icon', (b, c) => b.tap('R', c.at('#icon-notes'), { hold: 0.85 })),
    step('Tap “Open Notes”', (b, c) => b.tap('R', c.at('[data-tap="pop:open"]'))),
  ]),
  g('press-release', 'Press and release', 'Basic interactions', 'A slow press: the button shows its pressed state, then triggers on release.', R, { music: { playing: false } }, [
    step('Press and hold Play', (b, c) => b.tap('R', c.at('#play'), { hold: 0.55 })),
  ]),
  g('drag-drop', 'Drag and drop', 'Basic interactions', 'Long-press an icon to pick it up, drag it to an empty slot, drop.', R, {}, [
    step('Pick up the Phone icon and drag', (b, c) => b.drag('R', [c.at('#icon-phone'), P(212, 497)], { dur: 0.9, holdBefore: 0.7 })),
  ]),

  // ── Scrolling & swipes ───────────────────────────────────────────
  g('scroll-down', 'Scroll down', 'Scrolling & swipes', 'Thumb drags upward; the feed scrolls by the same distance.', R, { app: 'feed' }, [
    step('Drag up', (b) => b.drag('R', [P(210, 590), P(210, 250)], { dur: 0.9 })),
  ]),
  g('scroll-up', 'Scroll up', 'Scrolling & swipes', 'Thumb drags downward; the feed moves back toward the top.', R, { app: 'feed', scroll: 1000 }, [
    step('Drag down', (b) => b.drag('R', [P(210, 250), P(210, 590)], { dur: 0.9 })),
  ]),
  g('slow-scroll', 'Slow scrolling', 'Scrolling & swipes', 'A slow, controlled drag. No inertia on release.', R, { app: 'feed' }, [
    step('Drag slowly', (b) => b.drag('R', [P(210, 560), P(210, 330)], { dur: 2.6, ease: 'linear', holdAfter: 0.3 })),
  ]),
  g('fast-flick', 'Fast flick', 'Scrolling & swipes', 'A quick flick: the release velocity drives inertial scrolling.', R, { app: 'feed' }, [
    step('Flick up', (b) => b.drag('R', [P(210, 610), P(210, 240)], { dur: 0.17, ease: 'linear' })),
    step('Content glides', (b) => b.wait(1.2)),
  ]),
  g('swipe-left', 'Swipe left', 'Scrolling & swipes', 'Horizontal swipe in the photo viewer: next photo.', R, { viewer: { i: 2 } }, [
    step('Swipe left', (b) => b.drag('R', [P(300, 380), P(100, 380)], { dur: 0.35, ease: 'out' })),
  ]),
  g('swipe-right', 'Swipe right', 'Scrolling & swipes', 'Horizontal swipe in the photo viewer: previous photo.', R, { viewer: { i: 3 } }, [
    step('Swipe right', (b) => b.drag('R', [P(100, 380), P(300, 380)], { dur: 0.35, ease: 'out' })),
  ]),

  // ── Zoom ─────────────────────────────────────────────────────────
  g('pinch-out', 'Pinch out', 'Zoom', 'Free-hand thumb and index spread apart: the photo zooms in.', RF, { viewer: { i: 1 } }, [
    step('Spread fingers', (b) => { const [a, t] = pinchPaths(P(170, 360), 35, 38, 120); b.pair(['I', 'T'], [a, t], { dur: 1.1 }); }),
  ]),
  g('pinch-in', 'Pinch in', 'Zoom', 'Fingers move together: the zoomed photo shrinks back.', RF, { viewer: { i: 1, scale: 2.4 } }, [
    step('Pinch fingers together', (b) => { const [a, t] = pinchPaths(P(170, 360), 35, 130, 52); b.pair(['I', 'T'], [a, t], { dur: 1.1 }); }),
  ]),
  g('rotate', 'Two-finger rotation', 'Zoom', 'Both fingertips orbit a centre point: the photo rotates with them.', RF, { viewer: { i: 4, scale: 1.5 } }, [
    step('Rotate two fingers', (b) => { const [a, t] = arcPaths(P(170, 360), 100, 200, 275); b.pair(['I', 'T'], [a, t], { dur: 1.2 }); }),
  ]),

  // ── Text ─────────────────────────────────────────────────────────
  g('typing', 'Typing', 'Text', 'One thumb types on the on-screen keyboard.', R, { notes: { text: '', caret: 0 } }, typeSteps('hello world', 'Type “hello world”', false)),
  g('two-thumb', 'Two-thumb typing', 'Text', 'Both thumbs alternate across the keyboard.', RL, { notes: { text: '', caret: 0 } }, typeSteps('two thumbs type fast', 'Type with both thumbs', true)),
  g('cursor', 'Cursor placement', 'Text', 'Tap inside the text to move the caret there.', R, { notes: {} }, [
    step('Tap between words', (b, c) => b.tap('R', c.char(idx('hand rig', 5)))),
    step('Type to prove the caret moved', (b, c) => { b.tap('R', c.key('x')); }),
  ]),
  g('select-text', 'Text selection', 'Text', 'Long-press selects a word; drag the handle to extend the selection.', R, { notes: { focus: false } }, [
    step('Long-press a word', (b, c) => b.tap('R', c.char(idx('simulator', 3)), { hold: 0.85 })),
    step('Drag the end handle', (b, c) => { const to = c.char(idx('Friday', 5)); b.drag('R', [c.at('[data-handle="end"]'), P(to.x + 4, to.y + 18)], { dur: 0.9 }); }),
  ]),
  g('copy-paste', 'Copy and paste', 'Text', 'Select a word, Copy, move the caret, then Paste.', R, { notes: { focus: false } }, [
    step('Long-press a word', (b, c) => b.tap('R', c.char(idx('simulator', 3)), { hold: 0.85 })),
    step('Tap Copy', (b, c) => b.tap('R', c.at('[data-tap="menu:copy"]'))),
    step('Tap where the text should go', (b, c) => b.tap('R', c.char(NOTE_DEFAULT.length - 3))),
    step('Tap the caret for the menu', (b, c) => b.tap('R', c.at('.caret'))),
    step('Tap Paste', (b, c) => b.tap('R', c.at('[data-tap="menu:paste"]'))),
  ]),

  // ── Navigation ───────────────────────────────────────────────────
  g('swipe-back', 'Swipe back', 'Navigation', 'Free index finger swipes in from the left edge: go back.', RF, { app: 'feed' }, [
    step('Edge swipe from the left', (b) => b.drag('I', [P(4, 380), P(240, 380)], { dur: 0.45, ease: 'out' })),
  ]),
  g('swipe-home', 'Swipe home', 'Navigation', 'A fast swipe up from the bottom edge.', RF, { app: 'feed' }, [
    step('Swipe up from the bottom', (b) => b.drag('I', [P(170, 708), P(170, 380)], { dur: 0.25, ease: 'linear' })),
  ]),
  g('switcher', 'Open app switcher', 'Navigation', 'Swipe up from the bottom and pause: the app switcher opens. Pick an app.', RF, { app: 'feed', recent: ['feed', 'gallery', 'music'] }, [
    step('Swipe up and hold', (b) => b.drag('I', [P(170, 708), P(170, 420)], { dur: 0.5, ease: 'out', holdAfter: 0.6 })),
    step('Tap the Photos card', (b, c) => b.tap('I', c.at('#sw-gallery'))),
  ]),
  g('notifications', 'Open notifications', 'Navigation', 'Pull down from the top edge, then tap a notification.', RF, {}, [
    step('Pull down from the top', (b) => b.drag('I', [P(170, 6), P(170, 340)], { dur: 0.6, ease: 'out' })),
    step('Tap the Notes notification', (b, c) => b.tap('I', c.at('#notif-notes'))),
  ]),
  g('switch-screens', 'Switch between screens', 'Navigation', 'Open an app, go home, then page between home screens.', RF, {}, [
    step('Open Photos', (b, c) => b.tap('R', c.at('#icon-gallery'))),
    step('Swipe home', (b) => b.drag('I', [P(170, 708), P(170, 380)], { dur: 0.25, ease: 'linear' })),
    step('Swipe to page 2', (b) => b.drag('R', [P(290, 335), P(90, 335)], { dur: 0.4, ease: 'out' })),
    step('Swipe back to page 1', (b) => b.drag('R', [P(90, 335), P(290, 335)], { dur: 0.4, ease: 'out' })),
  ]),

  // ── Phone ────────────────────────────────────────────────────────
  g('answer-call', 'Answer a call', 'Phone', 'Incoming call: tap the green button.', R, { call: 'incoming' }, [
    step('Tap Answer', (b, c) => b.tap('R', c.at('#answer'))),
    step('Talk', (b) => b.wait(1.2)),
  ]),
  g('end-call', 'End a call', 'Phone', 'Active call: tap the red button.', R, { call: 'active' }, [
    step('Tap End', (b, c) => b.tap('R', c.at('#endcall'))),
  ]),
  g('open-camera', 'Open camera', 'Phone', 'Tap the Camera icon.', R, {}, [
    step('Tap the Camera icon', (b, c) => b.tap('R', c.at('#icon-camera'))),
  ]),
  g('capture', 'Capture a photo', 'Phone', 'Tap the shutter twice: flash, and the thumbnail updates.', R, { app: 'camera' }, [
    step('Tap shutter', (b, c) => b.tap('R', c.at('#shutter'))),
    step('Tap shutter again', (b, c) => b.tap('R', c.at('#shutter'))),
  ]),
  g('play-pause', 'Play and pause media', 'Phone', 'Tap Play, let it run, tap again to pause.', R, { music: { playing: false } }, [
    step('Tap Play', (b, c) => b.tap('R', c.at('#play'))),
    step('Listen', (b) => b.wait(1.4)),
    step('Tap Pause', (b, c) => b.tap('R', c.at('#play'))),
  ]),

  // ── Holding styles ───────────────────────────────────────────────
  g('hold-right', 'Hold: right hand', 'Holding styles', 'Right hand grips the phone; the thumb sweeps its reach.', R, {}, [
    step('Thumb sweeps the screen', (b) => { [P(250, 600), P(120, 480), P(90, 300), P(250, 360)].forEach((p) => b.hover('R', p, 0.8, 0.6)); }),
  ]),
  g('hold-both', 'Hold: both hands', 'Holding styles', 'Both hands grip the phone; each thumb covers its half.', RL, {}, [
    step('Both thumbs sweep', (b) => { b.hover('R', P(250, 600), 0.8, 0.6); b.hover('L', P(90, 600), 0.8, 0.6); b.hover('R', P(180, 380), 0.8, 0.6); b.hover('L', P(150, 380), 0.8, 0.6); }),
  ]),
  g('hold-point', 'Hold + point', 'Holding styles', 'One hand holds; the other hand points with index and thumb.', RF, {}, [
    step('Free hand enters', (b) => { b.hover('I', P(170, 300), 0.8, 0.9); b.hover('T', P(250, 400), 0.8, 0.9); }),
    step('Free index taps Photos', (b, c) => b.tap('I', c.at('#icon-gallery'))),
  ]),
];

export const GROUPS = Array.from(new Set(GESTURES.map((x) => x.group)));
export const byId = (id: string) => GESTURES.find((x) => x.id === id);
void SH;
