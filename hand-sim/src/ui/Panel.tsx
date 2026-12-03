import { useMemo, useState, useSyncExternalStore } from 'react';
import type { Engine } from '../engine/Engine.ts';
import { CATEGORIES, GESTURES } from '../gestures/library.ts';
import { GRIPS } from '../gestures/grips.ts';
import { PARAMS, POSE_PRESETS, bendOf, setBend, setFingerSpread, fingerSpreadOf, type Finger, type Pose } from '../rig/pose.ts';
import type { Side } from '../rig/HandRig.ts';
import { requestOrbit, requestView, requestZoom, setUI, useUI, type ViewName } from './store.ts';
import { bakeGesture, clipFromPoses, download, exportGLB, loadClipFromGLB } from '../export/exportGlb.ts';

export const useEngine = (engine: Engine) => useSyncExternalStore(engine.subscribe, () => engine.version);

const TABS = [
  ['gestures', 'Gestures'],
  ['hand', 'Hand'],
  ['poses', 'Poses'],
  ['scene', 'Scene'],
  ['export', 'Export'],
] as const;

export function Panel({ engine }: { engine: Engine }) {
  useEngine(engine);
  const ui = useUI();
  return (
    <aside className="panel">
      <header className="brand">
        <span className="dot" /> Hand Simulator
      </header>
      <nav className="tabs">
        {TABS.map(([id, label]) => (
          <button key={id} className={ui.tab === id ? 'on' : ''} onClick={() => setUI({ tab: id })}>
            {label}
          </button>
        ))}
      </nav>
      <div className="panel-body">
        {ui.tab === 'gestures' && <GesturesTab engine={engine} />}
        {ui.tab === 'hand' && <HandTab engine={engine} />}
        {ui.tab === 'poses' && <PosesTab engine={engine} />}
        {ui.tab === 'scene' && <SceneTab engine={engine} />}
        {ui.tab === 'export' && <ExportTab engine={engine} />}
      </div>
    </aside>
  );
}

// ------------------------------------------------------------------------------------ gestures
function GesturesTab({ engine }: { engine: Engine }) {
  const [q, setQ] = useState('');
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return GESTURES.filter((g) => !s || `${g.name} ${g.category} ${g.description}`.toLowerCase().includes(s));
  }, [q]);
  const current = engine.gesture?.id;
  return (
    <>
      <input className="search" placeholder={`Search ${GESTURES.length} gestures…`} value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="grip-row">
        <label>Grip</label>
        <select value={engine.grip.id} onChange={(e) => engine.setGrip(e.target.value)}>
          {Object.values(GRIPS).map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </select>
      </div>
      {CATEGORIES.map((c) => {
        const items = list.filter((g) => g.category === c);
        if (!items.length) return null;
        return (
          <section key={c}>
            <h4>{c}</h4>
            <div className="gesture-list">
              {items.map((g) => (
                <button key={g.id} className={`gesture ${current === g.id ? 'on' : ''}`} onClick={() => engine.playGesture(g.id)} title={g.description}>
                  <span>{g.name}</span>
                  {current === g.id && <small>{g.description}</small>}
                </button>
              ))}
            </div>
          </section>
        );
      })}
      {!list.length && <p className="muted">No gesture matches “{q}”.</p>}
    </>
  );
}

// ------------------------------------------------------------------------------------ hand
function Slider({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void }) {
  return (
    <label className="slider">
      <span>{label}</span>
      <input type="range" min={min} max={max} step={0.01} value={value} onChange={(e) => onChange(+e.target.value)} />
      <em>{Math.round((value * 180) / Math.PI)}°</em>
    </label>
  );
}

function SideSwitch({ engine }: { engine: Engine }) {
  const ui = useUI();
  return (
    <div className="seg">
      {(['R', 'L'] as Side[]).map((s) => (
        <button key={s} className={ui.side === s ? 'on' : ''} disabled={!engine.hands[s].visible} onClick={() => setUI({ side: s })}>
          {s === 'R' ? 'Right hand' : 'Left hand'}
        </button>
      ))}
    </div>
  );
}

function HandTab({ engine }: { engine: Engine }) {
  const ui = useUI();
  const side: Side = engine.hands[ui.side].visible ? ui.side : engine.hands.R.visible ? 'R' : 'L';
  const rig = engine.hands[side].rig;
  const pose = rig.pose;
  const [adv, setAdv] = useState(false);
  const apply = (fn: (p: Pose) => void) => {
    const p = { ...pose };
    fn(p);
    engine.setPose(side, p);
  };
  const bend = (f: Finger, label: string) => (
    <Slider key={f} label={`${label} bend`} value={bendOf(pose, f)} min={-0.2} max={1.4} onChange={(v) => apply((p) => setBend(p, f, v))} />
  );
  return (
    <>
      <SideSwitch engine={engine} />
      <p className="mode-line">
        Mode: <b>{engine.mode === 'pose' ? 'Manual pose' : engine.mode === 'clip' ? 'Clip playback' : 'Grip / gesture (IK)'}</b>
        {engine.mode !== 'gesture' && (
          <button className="link" onClick={() => engine.backToGrip()}>
            Back to grip
          </button>
        )}
      </p>
      <h4>Fingers</h4>
      {bend('thumb', 'Thumb')}
      {bend('index', 'Index')}
      {bend('middle', 'Middle')}
      {bend('ring', 'Ring')}
      {bend('pinky', 'Little')}
      <Slider label="Thumb spread" value={pose['thumb.spread']} min={-0.6} max={0.9} onChange={(v) => apply((p) => (p['thumb.spread'] = v))} />
      <Slider label="Thumb opposition" value={pose['thumb.opp']} min={-0.4} max={1.2} onChange={(v) => apply((p) => (p['thumb.opp'] = v))} />
      <Slider label="Finger spread" value={fingerSpreadOf(pose)} min={-0.3} max={0.3} onChange={(v) => apply((p) => setFingerSpread(p, v))} />
      <h4>Wrist</h4>
      <Slider label="Wrist rotation" value={pose['wrist.roll']} min={-1.4} max={1.4} onChange={(v) => apply((p) => (p['wrist.roll'] = v))} />
      <Slider label="Wrist flex" value={pose['wrist.pitch']} min={-1.1} max={1.1} onChange={(v) => apply((p) => (p['wrist.pitch'] = v))} />
      <Slider label="Wrist deviation" value={pose['wrist.yaw']} min={-0.45} max={0.45} onChange={(v) => apply((p) => (p['wrist.yaw'] = v))} />
      <button className="link" onClick={() => setAdv(!adv)}>
        {adv ? '▾' : '▸'} Individual joints ({PARAMS.length})
      </button>
      {adv &&
        PARAMS.filter((d) => !d.key.startsWith('wrist')).map((d) => (
          <Slider key={d.key} label={d.label} value={pose[d.key]} min={d.min} max={d.max} onChange={(v) => engine.setParam(side, d.key, v)} />
        ))}
      <h4>Presets</h4>
      <div className="chips">
        {Object.keys(POSE_PRESETS).map((n) => (
          <button key={n} onClick={() => engine.setPose(side, POSE_PRESETS[n])}>
            {n}
          </button>
        ))}
      </div>
      <h4>Direct manipulation</h4>
      <div className="chips">
        <button className={ui.handles === 'joints' ? 'on' : ''} onClick={() => setUI({ handles: ui.handles === 'joints' ? 'off' : 'joints' })}>
          {ui.handles === 'joints' ? 'Hide' : 'Show'} joint handles
        </button>
        <button className={ui.gizmo === side ? 'on' : ''} onClick={() => setUI({ gizmo: ui.gizmo === side ? 'none' : side })}>
          Move hand
        </button>
      </div>
      <p className="muted">Blue dots: drag to bend a joint (sideways on a base joint spreads it). Orange tips: drag the fingertip — inverse kinematics bends the finger to follow. Green: wrist.</p>
    </>
  );
}

// ------------------------------------------------------------------------------------ poses
interface SavedPose {
  name: string;
  R: Pose;
  L: Pose;
}
const KEY = 'hand-sim-poses';
const loadPoses = (): SavedPose[] => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '[]');
  } catch {
    return [];
  }
};

function PosesTab({ engine }: { engine: Engine }) {
  const [poses, setPoses] = useState<SavedPose[]>(loadPoses);
  const [name, setName] = useState('');
  const [sel, setSel] = useState<Set<number>>(new Set());
  const save = (list: SavedPose[]) => {
    setPoses(list);
    localStorage.setItem(KEY, JSON.stringify(list));
  };
  const current = (): SavedPose => ({ name: name || `Pose ${poses.length + 1}`, R: { ...engine.hands.R.rig.pose }, L: { ...engine.hands.L.rig.pose } });
  return (
    <>
      <p className="muted">Save the current hand shape (from sliders, handles, IK or a paused gesture). Poses are stored in this browser.</p>
      <div className="row">
        <input className="search" placeholder="Pose name" value={name} onChange={(e) => setName(e.target.value)} />
        <button
          className="primary"
          onClick={() => {
            save([...poses, current()]);
            setName('');
          }}
        >
          Save
        </button>
      </div>
      {poses.map((p, i) => (
        <div key={i} className="pose-row">
          <input type="checkbox" checked={sel.has(i)} onChange={(e) => setSel((s) => (e.target.checked ? new Set(s).add(i) : new Set([...s].filter((x) => x !== i))))} />
          <span>{p.name}</span>
          <button
            onClick={() => {
              engine.setPose('R', p.R);
              engine.setPose('L', p.L);
            }}
          >
            Apply
          </button>
          <button onClick={() => save(poses.filter((_, k) => k !== i))}>✕</button>
        </div>
      ))}
      <div className="chips">
        <button
          disabled={sel.size < 2}
          onClick={() => {
            const list = [...sel].sort().map((i) => poses[i]);
            engine.playClip(clipFromPoses(engine, list));
          }}
        >
          ▶ Play sequence ({sel.size})
        </button>
        <button disabled={!engine.clipAction} onClick={() => engine.backToGrip()}>
          Stop
        </button>
        <button onClick={() => download(new Blob([JSON.stringify(poses, null, 2)], { type: 'application/json' }), 'hand-poses.json')}>Export JSON</button>
        <label className="file">
          Import JSON
          <input
            type="file"
            accept=".json"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (f) save([...poses, ...JSON.parse(await f.text())]);
            }}
          />
        </label>
      </div>
      <p className="muted">A sequence plays through Three.js AnimationMixer; select two or more poses.</p>
    </>
  );
}

// ------------------------------------------------------------------------------------ scene
function SceneTab({ engine }: { engine: Engine }) {
  const ui = useUI();
  const views: [ViewName, string][] = [
    ['front', 'Front'],
    ['back', 'Back'],
    ['left', 'Left'],
    ['right', 'Right'],
    ['top', 'Top'],
    ['three', '3/4'],
  ];
  return (
    <>
      <h4>Camera</h4>
      <div className="chips">
        {views.map(([v, l]) => (
          <button key={v} onClick={() => requestView(v)}>
            {l}
          </button>
        ))}
      </div>
      <div className="chips">
        <button onClick={() => requestZoom(0.75)}>Zoom in</button>
        <button onClick={() => requestZoom(1.33)}>Zoom out</button>
        <button onClick={() => requestOrbit(-Math.PI / 8)}>⟲ Rotate</button>
        <button onClick={() => requestOrbit(Math.PI / 8)}>Rotate ⟳</button>
      </div>
      <p className="muted">Drag the background to orbit, scroll to zoom, right-drag to pan.</p>
      <h4>Phone screen input</h4>
      <div className="seg">
        <button className={engine.touchMode === 'finger' ? 'on' : ''} onClick={() => ((engine.touchMode = 'finger'), engine.notify(true))}>
          Finger follows click
        </button>
        <button className={engine.touchMode === 'direct' ? 'on' : ''} onClick={() => ((engine.touchMode = 'direct'), engine.notify(true))}>
          Direct touch
        </button>
      </div>
      <p className="muted">Finger mode: clicking the 3D screen sends the grip’s thumb or index there; the touch registers only when the fingertip reaches the glass.</p>
      <label className="check">
        <input type="checkbox" checked={engine.os.showTouches} onChange={(e) => ((engine.os.showTouches = e.target.checked), engine.notify(true))} /> Show touch points on screen
      </label>
      <h4>Transform</h4>
      <div className="chips">
        <button className={ui.gizmo === 'phone' ? 'on' : ''} onClick={() => setUI({ gizmo: ui.gizmo === 'phone' ? 'none' : 'phone' })}>
          Move phone
        </button>
        <button className={ui.gizmo === 'R' ? 'on' : ''} onClick={() => setUI({ gizmo: ui.gizmo === 'R' ? 'none' : 'R' })} disabled={!engine.hands.R.visible}>
          Move right hand
        </button>
        <button className={ui.gizmo === 'L' ? 'on' : ''} onClick={() => setUI({ gizmo: ui.gizmo === 'L' ? 'none' : 'L' })} disabled={!engine.hands.L.visible}>
          Move left hand
        </button>
        <button onClick={() => setUI({ gizmoMode: ui.gizmoMode === 'translate' ? 'rotate' : 'translate' })}>Gizmo: {ui.gizmoMode}</button>
      </div>
      <h4>Screen events</h4>
      <ol className="events">
        {engine.os.events.slice(-12).reverse().map((e, i) => (
          <li key={i}>
            <time>{e.t.toFixed(2)}s</time> {e.text}
          </li>
        ))}
      </ol>
      <button onClick={() => engine.resetScene()}>Reset scene</button>
    </>
  );
}

// ------------------------------------------------------------------------------------ export
function ExportTab({ engine }: { engine: Engine }) {
  const [busy, setBusy] = useState('');
  const [phone, setPhone] = useState(true);
  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    try {
      await fn();
    } catch (e) {
      alert(`Export failed: ${(e as Error).message}`);
    } finally {
      setBusy('');
    }
  };
  return (
    <>
      <label className="check">
        <input type="checkbox" checked={phone} onChange={(e) => setPhone(e.target.checked)} /> Include phone
      </label>
      <button
        className="primary block"
        disabled={!engine.gesture || !!busy}
        onClick={() => run('gesture', async () => exportGLB(engine, { clip: bakeGesture(engine), includePhone: phone, filename: `${engine.gesture!.id}.glb` }))}
      >
        {busy === 'gesture' ? 'Baking…' : `Export gesture animation (.glb)${engine.gesture ? ` — ${engine.gesture.name}` : ''}`}
      </button>
      <button className="block" disabled={!!busy} onClick={() => run('pose', () => exportGLB(engine, { includePhone: phone, filename: 'hand-pose.glb' }))}>
        Export current pose (.glb, rigged, no animation)
      </button>
      <label className="file block">
        Import animation (.glb) and play with AnimationMixer
        <input
          type="file"
          accept=".glb,.gltf"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            const clip = await loadClipFromGLB(f);
            if (clip) engine.playClip(clip);
            else alert('No animation in that file.');
          }}
        />
      </label>
      <p className="muted">
        Exports are glTF 2.0 binaries: skinned hand mesh(es) with the 25-joint skeleton, nails, forearm, the phone, and one baked clip (bone rotations + hand/phone transforms at 30 fps). The procedural skin micro-detail is a
        runtime shader, so the exported material carries base colour (vertex colours) and roughness only. The phone screen is exported as its current frame.
      </p>
    </>
  );
}
