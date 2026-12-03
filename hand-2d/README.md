# Hand + Phone Gesture Simulator (2D)

Browser app: a sketched 2D hand (SVG) holds a phone (HTML/CSS) and performs gestures on a live phone UI.

```bash
npm install
npm run dev     # http://localhost:5173
npm test        # IK reach, placement and keyframe-compiler checks (node:test)
npm run build
```

Add `?g=pinch-out` to the URL to auto-start a gesture (ids are in `src/gestures/library.ts`).

## How it works
| Piece | File | Job |
|---|---|---|
| **HandRig** | `src/rig/HandRig.ts` | Geometry, joint limits, forward kinematics, CCD IK (multi-seed), placement. No DOM. |
| **HandSVG** | `src/rig/HandSVG.tsx` | Renders one reusable hand. Every part is its own `<g>` (wrist, palm, thumb base/middle/tip, index/middle/ring/little 1–3) with its pivot at the group origin. Two passes (silhouette under, fills over) hide joint seams. |
| **GestureEngine** | `src/gestures/GestureEngine.ts`, `compile.ts` | Runs a gesture as labelled steps on virtual time. Steps compile lazily so targets can be looked up on the live UI. Ends by returning every finger to rest. |
| **Gesture library** | `src/gestures/library.ts` | 36 gestures as data: scenario + hands + steps built from `tap / drag / pair / wait`. |
| **Smartphone / PhoneScreen** | `src/phone/` | HTML/CSS phone. `PhoneController` is its "OS": raw touch down/move/up → tap counts, long-press, scroll + inertia, edge swipes, pinch/rotate, text caret/selection, drag-and-drop. |
| **Simulator** | `src/sim/Simulator.ts` | Glue: gesture time → fingertip targets → IK → contact detection → touch events. |
| **GestureControls / ManualControls / AnimationTimeline** | `src/ui/` | Library + search, transport and manual sliders, step timeline. |

**Synchronisation is physical, not scripted.** The phone never receives "tap at X". It receives a touch only
while a drawn fingertip pad is on the glass (hover height `z ≤ 0.04`) *and* IK actually reached the point.
If a finger cannot reach, no touch fires and the timeline says so.

## Controls
- Click a gesture: it plays. Play/Pause, Replay, Reset, Loop, Speed (0.25–2×; UI timers scale too).
- Click/drag on the phone glass: a finger physically travels there (choose right thumb / left thumb / free index).
- Manual thumb: position + bend sliders; "Press on glass" makes a real touch if the pad is over the screen.
- Finger bends (holding fingers), wrist rotation, hand toggles (right / left / free).

## Limits (honest list)
- 2D: finger flexion toward the screen is drawn as in-plane curl (holding fingers) or foreshortening (curled free-hand
  fingers). Reads as a drawing, not a physical model. A real third axis needs a 3D rig.
- Holding-hand fingers are decorative (slider-driven). Only thumbs and the free index finger are IK effectors.
- One-hand reach is real: the right thumb cannot reach the bottom-left corner, so those targets use the free hand.
- Scrubbing the timeline is not offered: the phone UI is stateful, so a scrub would desync hand and UI.
  The timeline shows step progress; use Replay to restart.
- Free hand is always a left hand; it enters from the bottom. Free hand + two holding hands is not supported.
- Landscape, multi-finger (3+) gestures and the hardware buttons are not implemented.
