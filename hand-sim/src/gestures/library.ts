import { HOVER, Path } from './path.ts';
import type { Effector, Gesture, Grip, Track } from './types.ts';
import type { PhoneOS } from '../screen/os.ts';
import type { HomeApp } from '../screen/apps/home.ts';
import type { BrowseApp, PhotosApp } from '../screen/apps/content.ts';
import type { NotesApp } from '../screen/apps/notes.ts';
import type { CameraApp } from '../screen/apps/utility.ts';
import type { SettingsApp } from '../screen/apps/utility.ts';

// Gesture library. Each gesture is a set of fingertip paths in screen pixels; the engine turns them into
// IK targets, and the phone reacts only to the resulting physical contacts.

const R1 = 'right-one';
const L1 = 'left-one';
const PINCH = 'left-hold-right-pinch';
const INDEX = 'left-hold-right-index';
const TWO = 'two-thumbs';

const path = (g: Grip, eff: Effector, start = 0.25) => new Path(eff, g.rest[eff] ?? { x: 300, y: 640, h: 0.03 }, start);
const thumb = (g: Grip) => path(g, (g.interactors.find((e) => e.endsWith('thumb')) ?? 'R.thumb') as Effector);

const home = (os: PhoneOS) => os.apps.home as HomeApp;
const notes = (os: PhoneOS) => os.apps.notes as unknown as NotesApp;
const photos = (os: PhoneOS) => os.apps.photos as unknown as PhotosApp;

function icon(os: PhoneOS, app: string): [number, number] {
  const h = home(os);
  const s = h.slots.find((x) => x.app === app && x.page === 0)!;
  const r = h.slotRect(0, s.slot);
  return [r.x + r.w / 2, r.y + r.h / 2];
}

const charPt = (os: PhoneOS, word: string, offset = 2): [number, number] => {
  const n = notes(os);
  const p = n.pointOf(n.text.indexOf(word) + offset);
  return [p.x, p.y];
};
const wordEnd = (os: PhoneOS, word: string): [number, number] => {
  const n = notes(os);
  const p = n.pointOf(n.text.indexOf(word) + word.length);
  return [p.x - 4, p.y];
};

const openApp = (id: Parameters<PhoneOS['open']>[0]) => (os: PhoneOS) => os.open(id, undefined, true);
const openViewer = (i = 0, zoom = 1) => (os: PhoneOS) => {
  os.open('photos', undefined, true);
  const p = photos(os);
  p.openViewer(i);
  p.scale = zoom;
};

/** Two synchronised fingers (pinch family): both hover, press, move, lift together. */
function twoFinger(g: Grip, a0: [number, number], a1: [number, number], b0: [number, number], b1: [number, number], d = 0.7, steps = 1, arc?: { c: [number, number]; ang: number }) {
  const A = path(g, 'R.index'), B = path(g, 'R.thumb');
  for (const [p, s] of [[A, a0], [B, b0]] as const) p.to(s[0], s[1], 0.45, HOVER).press(0.14);
  for (let i = 1; i <= steps; i++) {
    const u = i / steps;
    for (const [p, s, e] of [[A, a0, a1], [B, b0, b1]] as const) {
      if (arc) {
        const ang0 = Math.atan2(s[1] - arc.c[1], s[0] - arc.c[0]);
        const r = Math.hypot(s[0] - arc.c[0], s[1] - arc.c[1]);
        const a = ang0 + arc.ang * u;
        p.drag(arc.c[0] + Math.cos(a) * r, arc.c[1] + Math.sin(a) * r, d / steps, steps > 1 ? 'linear' : 'inout');
      } else p.drag(s[0] + (e[0] - s[0]) * u, s[1] + (e[1] - s[1]) * u, d / steps);
    }
  }
  return [A.wait(0.08).lift(0.16).done(), B.wait(0.08).lift(0.16).done()];
}

/** Two thumbs typing: letters on the left half go to the left thumb. */
function twoThumbType(os: PhoneOS, g: Grip, word: string): Track[] {
  const L = path(g, 'L.thumb'), R = path(g, 'R.thumb');
  let t = 0.3;
  for (const ch of word) {
    const k = notes(os).keyCenter(ch === ' ' ? ' ' : ch);
    const p = k.x < 300 && ch !== ' ' ? L : ch === ' ' ? (L.t < R.t ? L : R) : R;
    if (p.t < t) p.wait(t - p.t);
    p.to(k.x, k.y, 0.16, HOVER).press(0.06).wait(0.03).lift(0.07);
    t = p.t - 0.12;
  }
  const end = Math.max(L.t, R.t);
  for (const p of [L, R]) if (p.t < end) p.wait(end - p.t);
  return [L.done(), R.done()];
}

function menuPt(os: PhoneOS, label: string, sel: [number, number] | null, caret: number, clipboard = ''): [number, number] {
  const n = notes(os);
  const keep = { sel: n.sel, caret: n.caret, menu: n.menu, clip: os.clipboard };
  n.sel = sel;
  n.caret = caret;
  os.clipboard = clipboard;
  n.pointOf(0);
  (n as unknown as { showMenu(): void }).showMenu();
  const m = n.menu.find((x) => x.label === label)!;
  Object.assign(n, { sel: keep.sel, caret: keep.caret, menu: keep.menu });
  os.clipboard = keep.clip;
  return [m.x + m.w / 2, m.y + 30];
}

const word = (os: PhoneOS, w: string): [number, number] => {
  const i = notes(os).text.indexOf(w);
  return [i, i + w.length];
};

// ---------------------------------------------------------------------------------------------
export const GESTURES: Gesture[] = [
  // ---------------- A. Basic interactions
  {
    id: 'tap', name: 'Single tap', category: 'Basic interactions', grip: R1,
    description: 'Thumb taps the Photos icon; the app opens when the pad lifts off the glass.',
    build: (os, g) => [thumb(g).tap(...icon(os, 'photos')).wait(0.3).done()],
  },
  {
    id: 'double-tap', name: 'Double tap', category: 'Basic interactions', grip: R1, scenario: openViewer(0),
    description: 'Two quick taps on a photo zoom it to 2.5×.',
    build: (_os, g) => [thumb(g).multiTap(330, 640, 2).wait(0.4).done()],
  },
  {
    id: 'triple-tap', name: 'Triple tap', category: 'Basic interactions', grip: R1, scenario: openApp('notes'),
    description: 'Three taps select the whole paragraph in Notes.',
    build: (os, g) => [thumb(g).multiTap(...charPt(os, 'quick'), 3).wait(0.5).done()],
  },
  {
    id: 'long-press', name: 'Long press', category: 'Basic interactions', grip: R1,
    description: 'Press and hold an icon until the home screen enters edit mode.',
    build: (os, g) => [thumb(g).longPress(...icon(os, 'settings'), 0.85).lift().wait(0.4).done()],
  },
  {
    id: 'press-release', name: 'Press and release', category: 'Basic interactions', grip: R1, scenario: openApp('music'),
    description: 'The play button shows its pressed state while the pad is down and fires on release.',
    build: (_os, g) => [thumb(g).to(300, 900).press(0.12).wait(0.32).lift(0.14).wait(0.4).done()],
  },
  {
    id: 'drag-drop', name: 'Drag and drop', category: 'Basic interactions', grip: R1,
    description: 'Long-press the Camera icon, drag it to another slot and drop it.',
    build: (os, g) => [thumb(g).longPress(...icon(os, 'camera'), 0.7).drag(498, 694, 0.9).wait(0.15).lift().wait(0.3).done()],
  },
  {
    id: 'multi-tap', name: 'Multiple taps', category: 'Basic interactions', grip: R1, scenario: openApp('settings'),
    description: 'Taps three switches in a row: Wi-Fi, Bluetooth, Focus.',
    build: (_os, g) => [thumb(g).tap(470, 376).tap(470, 476).tap(470, 576).wait(0.3).done()],
  },

  // ---------------- B. Scrolling & navigation
  {
    id: 'scroll-up', name: 'Scroll up (content moves up)', category: 'Scrolling & navigation', grip: R1, scenario: openApp('browse'),
    description: 'Thumb drags up the feed twice; the list follows the pad 1:1.',
    build: (_os, g) => [thumb(g).to(400, 1000).press().drag(400, 560, 0.55).lift().to(400, 1000, 0.3).press().drag(400, 560, 0.55).lift().done()],
  },
  {
    id: 'scroll-down', name: 'Scroll down (content moves down)', category: 'Scrolling & navigation', grip: R1,
    scenario: (os) => {
      os.open('browse', undefined, true);
      (os.apps.browse as unknown as BrowseApp).list.pos = 1600;
    },
    description: 'Thumb drags down to bring earlier articles back.',
    build: (_os, g) => [thumb(g).to(400, 560).press().drag(400, 1000, 0.55).lift().to(400, 560, 0.3).press().drag(400, 1000, 0.55).lift().done()],
  },
  {
    id: 'scroll-left', name: 'Horizontal scroll left', category: 'Scrolling & navigation', grip: R1,
    description: 'Drag right-to-left across the home screen to page 2.',
    build: (_os, g) => [thumb(g).to(500, 860).press().drag(150, 860, 0.45).lift().wait(0.4).done()],
  },
  {
    id: 'scroll-right', name: 'Horizontal scroll right', category: 'Scrolling & navigation', grip: R1,
    scenario: (os) => void (home(os).pages.pos = 600),
    description: 'Drag left-to-right to return to the first home page.',
    build: (_os, g) => [thumb(g).to(180, 860).press().drag(520, 860, 0.45).lift().wait(0.4).done()],
  },
  {
    id: 'flick', name: 'Quick flick', category: 'Scrolling & navigation', grip: R1, scenario: openApp('browse'),
    description: 'A fast flick: the pad lifts while still moving, so the feed keeps gliding with inertia.',
    build: (_os, g) => [thumb(g).to(400, 1020).press(0.08).flick(400, 640, 0.11).wait(1.2).done()],
  },
  {
    id: 'slow-scroll', name: 'Slow controlled scroll', category: 'Scrolling & navigation', grip: R1, scenario: openApp('browse'),
    description: 'A slow, steady drag that stops before lifting: no inertia.',
    build: (_os, g) => [thumb(g).to(400, 1020).press().drag(400, 560, 1.7, 'linear').wait(0.35).lift().done()],
  },
  {
    id: 'edge-swipe', name: 'Edge swipe (right edge)', category: 'Scrolling & navigation', grip: R1,
    scenario: (os) => {
      os.open('browse', undefined, true);
      (os.apps.browse as unknown as BrowseApp).page = 2;
    },
    description: 'Swipe in from the right screen edge to go back from an article.',
    build: (_os, g) => [thumb(g).to(592, 700, 0.4, 0.006).press(0.08).drag(330, 700, 0.35).lift().wait(0.3).done()],
  },
  {
    id: 'swipe-back', name: 'Swipe to navigate back', category: 'Scrolling & navigation', grip: L1,
    scenario: (os) => {
      os.open('settings', undefined, true);
      (os.apps.settings as unknown as SettingsApp).page = 'General';
    },
    description: 'Left thumb swipes in from the left edge: Settings › General goes back to Settings.',
    build: (_os, g) => [thumb(g).to(8, 720, 0.4, 0.006).press(0.08).drag(290, 720, 0.35).lift().wait(0.3).done()],
  },
  {
    id: 'swipe-left', name: 'Swipe left (next photo)', category: 'Scrolling & navigation', grip: R1, scenario: openViewer(0),
    description: 'Swipe left to page to the next photo.',
    build: (_os, g) => [thumb(g).to(480, 700).press(0.08).flick(170, 700, 0.18).wait(0.5).done()],
  },
  {
    id: 'swipe-right', name: 'Swipe right (previous photo)', category: 'Scrolling & navigation', grip: R1, scenario: openViewer(2),
    description: 'Swipe right to go back one photo.',
    build: (_os, g) => [thumb(g).to(200, 700).press(0.08).flick(500, 700, 0.18).wait(0.5).done()],
  },

  // ---------------- C. Zoom & manipulation (left hand holds, right thumb + index work)
  {
    id: 'pinch-in', name: 'Pinch to zoom in', category: 'Zoom & manipulation', grip: PINCH, scenario: openViewer(0),
    description: 'Thumb and index start close and spread apart; the photo scales with the finger distance.',
    build: (_os, g) => twoFinger(g, [335, 575], [425, 430], [275, 705], [205, 840], 0.8),
  },
  {
    id: 'pinch-out', name: 'Pinch to zoom out', category: 'Zoom & manipulation', grip: PINCH, scenario: openViewer(0, 2.5),
    description: 'Fingers start apart and pinch together; the zoomed photo shrinks back.',
    build: (_os, g) => twoFinger(g, [425, 430], [335, 575], [205, 840], [275, 705], 0.8),
  },
  {
    id: 'rotate', name: 'Two-finger rotation', category: 'Zoom & manipulation', grip: PINCH, scenario: openViewer(1),
    description: 'Both fingers orbit their midpoint; the photo rotates by the same angle.',
    build: (_os, g) => twoFinger(g, [370, 540], [0, 0], [240, 760], [0, 0], 1.0, 8, { c: [305, 650], ang: 0.9 }),
  },
  {
    id: 'two-finger-drag', name: 'Two-finger drag', category: 'Zoom & manipulation', grip: PINCH, scenario: openViewer(0, 2.5),
    description: 'Both fingers move together to pan the zoomed photo.',
    build: (_os, g) => twoFinger(g, [370, 560], [270, 420], [270, 720], [170, 580], 0.8),
  },
  {
    id: 'spread', name: 'Spread fingers', category: 'Zoom & manipulation', grip: PINCH, scenario: openApp('camera'),
    description: 'A wide spread zooms the camera viewfinder in.',
    build: (_os, g) => twoFinger(g, [330, 560], [450, 330], [275, 690], [165, 880], 0.9),
  },
  {
    id: 'together', name: 'Bring fingers together', category: 'Zoom & manipulation', grip: PINCH,
    scenario: (os) => {
      os.open('camera', undefined, true);
      (os.apps.camera as unknown as CameraApp).zoom = 4;
    },
    description: 'Fingers close together to zoom the camera back out.',
    build: (_os, g) => twoFinger(g, [450, 330], [330, 560], [165, 880], [275, 690], 0.9),
  },

  // ---------------- D. Text & content
  {
    id: 'type-index', name: 'Single-finger typing', category: 'Text & content', grip: INDEX, scenario: openApp('notes'),
    description: 'Right index finger types “hello” key by key.',
    build: (os, g) => {
      const p = path(g, 'R.index');
      for (const ch of 'hello') {
        const k = notes(os).keyCenter(ch);
        p.to(k.x, k.y, 0.22, 0.008).press(0.07).wait(0.04).lift(0.08);
      }
      return [p.wait(0.3).done()];
    },
  },
  {
    id: 'type-thumbs', name: 'Two-thumb typing', category: 'Text & content', grip: TWO, scenario: openApp('notes'),
    description: 'Both thumbs alternate: left half of the keyboard on the left thumb, right half on the right.',
    build: (os, g) => twoThumbType(os, g, 'hi there'),
  },
  {
    id: 'text-select', name: 'Text selection', category: 'Text & content', grip: R1, scenario: openApp('notes'),
    description: 'Long-press “quick” to select it, then keep holding and drag to extend the selection.',
    build: (os, g) => [thumb(g).longPress(...charPt(os, 'quick'), 0.7).drag(...wordEnd(os, 'fox'), 0.7).wait(0.2).lift().wait(0.4).done()],
  },
  {
    id: 'cursor', name: 'Cursor positioning', category: 'Text & content', grip: R1, scenario: openApp('notes'),
    description: 'Tap to drop the cursor, then drag the cursor to a new spot.',
    build: (os, g) => [thumb(g).tap(...charPt(os, 'lazy', 0)).wait(0.3).press(0.08).drag(...wordEnd(os, 'dog.'), 0.6).lift().wait(0.4).done()],
  },
  {
    id: 'copy-paste', name: 'Copy and paste', category: 'Text & content', grip: R1, scenario: openApp('notes'),
    description: 'Select “brown”, tap Copy, put the cursor at the end, long-press, tap Paste.',
    build: (os, g) => {
      const w = word(os, 'brown');
      const end = notes(os).text.length;
      const endPt = notes(os).pointOf(end);
      return [
        thumb(g)
          .longPress(...charPt(os, 'brown'), 0.7).lift().wait(0.2)
          .tap(...menuPt(os, 'Copy', w, w[1])).wait(0.2)
          .tap(endPt.x - 6, endPt.y).wait(0.2)
          .longPress(endPt.x - 6, endPt.y, 0.7).lift().wait(0.2)
          .tap(...menuPt(os, 'Paste', null, end, 'brown')).wait(0.4)
          .done(),
      ];
    },
  },
  {
    id: 'select-all', name: 'Select all', category: 'Text & content', grip: R1, scenario: openApp('notes'),
    description: 'Long-press a word, then tap Select All in the edit menu.',
    build: (os, g) => {
      const w = word(os, 'Hands');
      return [thumb(g).longPress(...charPt(os, 'Hands'), 0.7).lift().wait(0.2).tap(...menuPt(os, 'Select All', w, w[1])).wait(0.5).done()];
    },
  },
  {
    id: 'highlight', name: 'Highlight text', category: 'Text & content', grip: R1, scenario: openApp('notes'),
    description: 'Select “expressive tool” and tap Highlight.',
    build: (os, g) => {
      const n = notes(os);
      const a = n.text.indexOf('expressive'), b = n.text.indexOf('tool') + 4;
      return [thumb(g).longPress(...charPt(os, 'expressive'), 0.7).drag(...wordEnd(os, 'tool'), 0.5).lift().wait(0.2).tap(...menuPt(os, 'Highlight', [a, b], b)).wait(0.5).done()];
    },
  },

  // ---------------- E. System
  {
    id: 'go-home', name: 'Swipe up for home', category: 'System interactions', grip: R1, scenario: openViewer(0),
    description: 'Quick swipe up from the bottom edge closes the app to the home screen.',
    build: (_os, g) => [thumb(g).to(330, 1262, 0.45, 0.006).press(0.08).flick(330, 900, 0.16).wait(0.5).done()],
  },
  {
    id: 'app-switcher', name: 'Swipe up and hold (app switcher)', category: 'System interactions', grip: R1,
    scenario: (os) => {
      os.open('music', undefined, true);
      os.open('photos', undefined, true);
      os.open('browse', undefined, true);
    },
    description: 'Swipe up from the bottom edge and pause before lifting: the app switcher opens.',
    build: (_os, g) => [thumb(g).to(330, 1262, 0.45, 0.006).press(0.08).drag(330, 860, 0.35).wait(0.55).lift().wait(0.5).done()],
  },
  {
    id: 'back-edge', name: 'Swipe from edge for back', category: 'System interactions', grip: R1,
    scenario: (os) => {
      os.open('settings', undefined, true);
      (os.apps.settings as unknown as SettingsApp).page = 'Display & Brightness';
    },
    description: 'Right thumb swipes in from the right edge to leave a settings page.',
    build: (_os, g) => [thumb(g).to(592, 760, 0.4, 0.006).press(0.08).drag(320, 760, 0.35).lift().wait(0.3).done()],
  },
  {
    id: 'notifications', name: 'Open notifications', category: 'System interactions', grip: INDEX,
    description: 'Index finger pulls down from the top-left edge to open notifications.',
    build: (_os, g) => [path(g, 'R.index').to(170, 22, 0.5, 0.008).press(0.08).drag(170, 760, 0.5).lift().wait(0.5).done()],
  },
  {
    id: 'quick-settings', name: 'Open quick settings', category: 'System interactions', grip: INDEX,
    description: 'Pull down from the top-right edge, then tap the torch: the phone’s flash turns on.',
    build: (_os, g) => [path(g, 'R.index').to(470, 22, 0.5, 0.008).press(0.08).drag(470, 760, 0.5).lift().wait(0.3).tap(105, 485).wait(0.6).done()],
  },
  {
    id: 'close-app', name: 'Close an application', category: 'System interactions', grip: R1,
    scenario: (os) => {
      os.open('music', undefined, true);
      os.open('photos', undefined, true);
      os.open('browse', undefined, true);
      os.openSwitcher();
    },
    description: 'In the app switcher, flick the app card up to close it.',
    build: (_os, g) => [thumb(g).to(330, 760).press(0.08).flick(330, 330, 0.16).wait(0.5).done()],
  },

  // ---------------- F. Everyday
  {
    id: 'answer-call', name: 'Answer a call', category: 'Everyday interactions', grip: R1, scenario: (os) => os.incomingCall('Alex Morgan'),
    description: 'Incoming call: thumb taps the green Accept button.',
    build: (_os, g) => [thumb(g).wait(0.4).tap(450, 1030).wait(0.6).done()],
  },
  {
    id: 'end-call', name: 'End a call', category: 'Everyday interactions', grip: R1,
    scenario: (os) => {
      os.incomingCall('Alex Morgan');
      os.call!.phase = 'active';
    },
    description: 'During a call, thumb taps the red End button.',
    build: (_os, g) => [thumb(g).wait(0.4).tap(300, 1030).wait(0.6).done()],
  },
  {
    id: 'open-camera', name: 'Open camera', category: 'Everyday interactions', grip: R1,
    description: 'Tap the Camera icon on the home screen.',
    build: (os, g) => [thumb(g).tap(...icon(os, 'camera')).wait(0.6).done()],
  },
  {
    id: 'take-picture', name: 'Take a picture', category: 'Everyday interactions', grip: R1, scenario: openApp('camera'),
    description: 'Tap the shutter: flash, and the shot lands in Photos.',
    build: (_os, g) => [thumb(g).tap(300, 1110, 0.08).wait(0.6).done()],
  },
  {
    id: 'screenshot', name: 'Capture a screenshot', category: 'Everyday interactions', grip: R1, scenario: openViewer(3),
    description: 'Thumb presses the side button while the index finger presses volume-up on the other side.',
    build: (_os, g) => {
      const t = new Path('R.thumb', g.rest['R.thumb']!, 0.25, 'power').button('power', 0.3);
      const i = new Path('R.index', { x: 0, y: 0, h: 0.01 }, 0.25, 'volUp').button('volUp', 0.3);
      return [t.wait(0.8).done(), i.wait(0.8).done()];
    },
  },
  {
    id: 'share', name: 'Share', category: 'Everyday interactions', grip: R1, scenario: openViewer(0),
    description: 'Tap Share, then send the photo to Messages.',
    build: (_os, g) => [thumb(g).tap(80, 1185).wait(0.45).tap(300, 796).wait(0.6).done()],
  },
  {
    id: 'delete', name: 'Delete', category: 'Everyday interactions', grip: R1, scenario: openViewer(1),
    description: 'Tap the bin, then confirm Delete Photo.',
    build: (_os, g) => [thumb(g).tap(520, 1185).wait(0.45).tap(300, 1084).wait(0.6).done()],
  },
  {
    id: 'play-pause', name: 'Play / pause media', category: 'Everyday interactions', grip: R1, scenario: openApp('music'),
    description: 'Tap play, listen, tap pause.',
    build: (_os, g) => [thumb(g).tap(300, 900).wait(1.3).tap(300, 900).wait(0.4).done()],
  },
  {
    id: 'volume', name: 'Adjust volume', category: 'Everyday interactions', grip: R1, scenario: openApp('music'),
    description: 'Index finger clicks volume-up three times on the side, then volume-down once.',
    build: (_os, g) => [new Path('R.index', { x: 0, y: 0, h: 0.01 }, 0.25, 'volUp').button('volUp', 0.1).button('volUp', 0.1).button('volUp', 0.1).button('volDown', 0.12).done()],
  },

  // ---------------- Holding styles
  {
    id: 'hold-right', name: 'Hold: one hand (right)', category: 'Holding styles', grip: R1,
    description: 'Right hand cradles the phone; the thumb hovers ready over the screen.',
    build: (_os, g) => [thumb(g).to(400, 760, 0.6).to(470, 900, 0.6).done()],
  },
  {
    id: 'hold-left', name: 'Hold: one hand (left)', category: 'Holding styles', grip: L1,
    description: 'Mirror grip for the left hand.',
    build: (_os, g) => [thumb(g).to(200, 760, 0.6).to(130, 900, 0.6).done()],
  },
  {
    id: 'hold-two', name: 'Hold: two hands (thumbs)', category: 'Holding styles', grip: TWO,
    description: 'Both hands support the lower half; both thumbs free.',
    build: (_os, g) => [path(g, 'L.thumb').to(200, 940, 0.6).done(), path(g, 'R.thumb').to(400, 940, 0.6).done()],
  },
  {
    id: 'hold-index', name: 'Hold: two hands (index)', category: 'Holding styles', grip: INDEX,
    description: 'Left hand holds; right index points at the screen.',
    build: (_os, g) => [path(g, 'R.index').to(300, 600, 0.6).to(400, 760, 0.6).done()],
  },
  {
    id: 'landscape', name: 'Horizontal grip (gaming)', category: 'Holding styles', grip: 'landscape', scenario: openApp('camera'),
    description: 'Landscape, both hands: thumbs alternate taps like game controls.',
    build: (_os, g) => {
      const L = path(g, 'L.thumb'), R = path(g, 'R.thumb');
      for (let i = 0; i < 3; i++) {
        L.tap(220, 260 + i * 30, 0.04).wait(0.12);
        R.wait(0.2).tap(220, 1020 - i * 30, 0.04);
      }
      return [L.done(), R.done()];
    },
  },
  {
    id: 'reach-top', name: 'Thumb reach (top)', category: 'Holding styles', grip: 'right-one-high', scenario: openApp('settings'),
    description: 'Hand shifted up the phone so the thumb reaches the top rows: toggles Airplane Mode.',
    build: (_os, g) => [thumb(g).tap(200, 276).wait(0.5).done()],
  },
  {
    id: 'reach-bottom', name: 'Thumb reach (bottom)', category: 'Holding styles', grip: R1,
    description: 'Thumb curls down to the dock and opens Phone.',
    build: (_os, g) => [thumb(g).tap(102, 1134).wait(0.6).done()],
  },
];

export const CATEGORIES = [...new Set(GESTURES.map((g) => g.category))];
