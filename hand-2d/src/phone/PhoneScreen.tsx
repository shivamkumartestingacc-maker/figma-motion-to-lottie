import { useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react';
import { APPS, HOME, KEYS, PHOTO_COUNT, TRACKS, photoStyle, slotCenter, SH, SW, type AppId } from './layout.ts';
import type { PhoneController, PhoneState } from './PhoneController.ts';

// PhoneScreen: renders the phone UI from PhoneController state. Everything interactive carries
// data-* attributes that the controller's touch recognizer reads (data-tap, data-dtap, data-long,
// data-scroll, data-pager, data-text, data-handle).

const FEED = ['Sunrise over the ridge', 'Studio desk, 6 a.m.', 'New brushes just dropped', 'Walking the old canal', 'Coffee, then pixels', 'Sketchbook #14', 'Rain on the skylight', 'Weekend market haul', 'Night shift', 'Last light'];
const NOTIFS: { app: AppId; title: string; text: string }[] = [
  { app: 'notes', title: 'Notes', text: 'Reminder: ship the simulator by Friday' },
  { app: 'feed', title: 'Feed', text: '12 new posts from people you follow' },
  { app: 'music', title: 'Music', text: 'Your daily mix is ready' },
];
const CONTACTS = ['Alex Rivera', 'Mina Okafor', 'Studio', 'Dad'];

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

function Status({ dark }: { dark?: boolean }) {
  return (
    <div className={`status ${dark ? 'dark' : ''}`}>
      <span>9:41</span>
      <span className="island" />
      <span className="batt"><i /></span>
    </div>
  );
}
const Back = ({ to = 'home' }: { to?: string }) => <div className="navbtn" data-tap={to}>‹ Home</div>;

function Home({ s }: { s: PhoneState }) {
  const x = -s.page * SW + s.pageDx;
  return (
    <div className="home">
      <Status dark />
      <div className="pager" data-pager="home" style={{ transform: `translateX(${x}px)` }}>
        <div className="page">
          <div className="clock-w"><div className="date">Thursday, 3 December</div><div className="time">9:41</div></div>
          {s.slots.map((app, slot) => {
            if (!app) return null;
            const c = slotCenter(slot);
            const dragging = s.drag?.slot === slot;
            const pos = dragging ? { x: s.drag!.x, y: s.drag!.y } : c;
            const style: CSSProperties = { left: pos.x - HOME.cellW / 2, top: pos.y - HOME.icon / 2 - 6, zIndex: dragging ? 20 : 1 };
            return (
              <div key={app} id={`icon-${app}`} className={`icon ${dragging ? 'lifted' : ''}`} style={style} data-tap={`open:${app}`} data-long={`icon:${slot}`}>
                <div className="glyph" style={{ background: APPS[app].color }}>{APPS[app].glyph}</div>
                <div className="lbl">{APPS[app].name}</div>
              </div>
            );
          })}
          {s.drag && (() => {
            // drop-slot outline
            const c = slotCenter(Math.max(0, Math.min(11, Math.floor(s.drag.x / HOME.cellW) + HOME.cols * Math.floor((s.drag.y - HOME.top + 6) / HOME.cellH))));
            return <div className="slot-outline" style={{ left: c.x - 34, top: c.y - 34 }} />;
          })()}
          {s.popover && (
            <div className="popover" data-pop style={{ left: Math.min(SW - 150, Math.max(8, slotCenter(s.popover.slot).x - 70)), top: slotCenter(s.popover.slot).y + 44 }}>
              <div className="pop-item" data-tap="pop:open">Open {APPS[s.popover.app].name}</div>
              <div className="pop-item" data-tap="pop:rearrange">Rearrange icons</div>
            </div>
          )}
        </div>
        <div className="page">
          <div className="widget" data-tap="open:music" style={{ top: 70 }}>
            <div className="w-art" style={{ background: APPS.music.color }}>♪</div>
            <div><div className="w-t">{TRACKS[s.music.track]}</div><div className="w-s">{s.music.playing ? 'Playing' : 'Paused'} · tap to open</div></div>
          </div>
          <div className="widget big" data-tap="open:gallery" style={{ top: 160, background: photoStyle(3) }}><span className="w-cap">Recent photo</span></div>
          <div className="widget" data-tap="open:notes" style={{ top: 360, height: 130, display: 'block' }}>
            <div className="w-t">Notes</div>
            <div className="w-n">{s.notes.text.slice(0, 90)}{s.notes.text.length > 90 ? '…' : ''}</div>
          </div>
        </div>
      </div>
      <div className="dots"><i className={s.page === 0 ? 'on' : ''} /><i className={s.page === 1 ? 'on' : ''} /></div>
    </div>
  );
}

function Feed({ s }: { s: PhoneState }) {
  return (
    <div className="app light">
      <Status />
      <div className="bar"><Back /><b>Feed</b><span /></div>
      <div className="scroll" data-scroll style={{ top: 88 }}>
        {FEED.map((t, i) => (
          <div className="card" key={i} data-long={`card:${i}`}>
            <div className="img" data-dtap={`like:${i}`} style={{ background: photoStyle(i + 4) }}>
              {s.likes.includes(i) && <div className="heart-pop" key={`h${s.likes.length}`}>♥</div>}
            </div>
            <div className="meta"><b>{t}</b><span>@studio.{i + 11} · {i + 2}h</span></div>
            <div className="acts">
              <span className={`like ${s.likes.includes(i) ? 'on' : ''}`} data-tap={`like:${i}`}>♥ {s.likes.includes(i) ? 'Liked' : 'Like'}</span>
              <span>Double-tap photo to like</span>
            </div>
          </div>
        ))}
      </div>
      <div className="home-bar dark" />
    </div>
  );
}

function Gallery({ s }: { s: PhoneState }) {
  const v = s.viewer;
  return (
    <div className="app light">
      <Status />
      <div className="bar"><Back /><b>Photos</b><span /></div>
      <div className="scroll grid" data-scroll style={{ top: 88 }}>
        {Array.from({ length: PHOTO_COUNT }, (_, i) => (
          <div key={i} id={`thumb-${i}`} className="thumb" data-tap={`viewer:${i}`} style={{ background: photoStyle(i) }} />
        ))}
      </div>
      {v && (
        <div className="viewer">
          <Status dark />
          <div className="navbtn light" data-tap="viewer-close" style={{ top: 48 }}>✕ Close</div>
          <div className="count">{v.i + 1} / {PHOTO_COUNT}</div>
          <div className={`vimg ${s.dragging ? 'nt' : ''}`} id="viewer-img" data-dtap="zoom" style={{ background: photoStyle(v.i), transform: `translate(${v.tx + v.dx}px,${v.ty}px) scale(${v.scale}) rotate(${v.rot}deg)` }} />
          <div className="hint">pinch · rotate · double-tap · swipe</div>
        </div>
      )}
      <div className={`home-bar ${v ? '' : 'dark'}`} />
    </div>
  );
}

function Notes({ ctl, s }: { ctl: PhoneController; s: PhoneState }) {
  const n = s.notes;
  const [geo, setGeo] = useState<{ menu: { x: number; y: number } | null; hs: { x: number; y: number } | null; he: { x: number; y: number } | null }>({ menu: null, hs: null, he: null });
  useLayoutEffect(() => {
    const root = ctl.root;
    if (!root) return;
    const toS = (cx: number, cy: number) => ctl.toScreen(cx, cy);
    const sel = root.querySelector('.sel-span');
    const caret = root.querySelector('.caret');
    if (n.sel && sel) {
      const rs = Array.from(sel.getClientRects());
      const f = rs[0], l = rs[rs.length - 1];
      const a = toS(f.left, f.bottom), b = toS(l.right, l.bottom), t = toS(f.left, f.top);
      setGeo({ menu: { x: Math.min(SW - 100, Math.max(100, (a.x + b.x) / 2)), y: t.y - 8 }, hs: a, he: b });
    } else if (caret && n.menu) {
      const r = caret.getBoundingClientRect();
      const p = toS(r.left, r.top);
      setGeo({ menu: { x: Math.min(SW - 100, Math.max(100, p.x)), y: p.y - 6 }, hs: null, he: null });
    } else setGeo({ menu: null, hs: null, he: null });
  }, [ctl, n.sel, n.menu, n.caret, n.text, n.focus]);

  const text = n.text;
  const caretEl = <span key="c" className="caret" />;
  const piece = (a: number, b: number, k: string) => <span key={k} data-off={a}>{text.slice(a, b)}</span>;
  const parts = n.sel
    ? [piece(0, n.sel[0], 'a'), <span key="s" className="sel-span" data-off={n.sel[0]}>{text.slice(n.sel[0], n.sel[1])}</span>, piece(n.sel[1], text.length, 'b')]
    : [piece(0, n.caret, 'a'), n.focus ? caretEl : null, piece(n.caret, text.length, 'b')];
  return (
    <div className="app light notes">
      <Status />
      <div className="bar"><Back /><b>Notes</b>{n.focus ? <span className="navbtn r" data-tap="kb-hide">Done</span> : <span />}</div>
      <div className="note-area" data-notes-bg style={{ bottom: n.focus ? SH - 462 : 30 }}>
        <div className="note-text" data-text data-long="text">{parts}<span data-off={text.length} className="eol">{'​'}</span></div>
      </div>
      {n.focus && (
        <div className="kb">
          {KEYS.map((k) => (
            <div key={k.id} className={`key ${['back', '.', 'enter'].includes(k.id) ? 'fn' : ''}`} data-tap={`key:${k.id}`} style={{ left: k.x, top: k.y - 462, width: k.w, height: k.h }}>{k.label}</div>
          ))}
        </div>
      )}
      {geo.menu && n.menu && (
        <div className="textmenu" style={{ left: geo.menu.x, top: geo.menu.y }}>
          {n.sel ? (
            <>
              <span data-tap="menu:cut">Cut</span><span data-tap="menu:copy">Copy</span>
              {n.clip && <span data-tap="menu:paste">Paste</span>}
            </>
          ) : (
            <>
              <span data-tap="menu:selall">Select All</span>
              {n.clip && <span data-tap="menu:paste">Paste</span>}
            </>
          )}
        </div>
      )}
      {n.sel && geo.hs && <div className="handle" data-handle="start" style={{ left: geo.hs.x - 8, top: geo.hs.y - 2 }} />}
      {n.sel && geo.he && <div className="handle" data-handle="end" style={{ left: geo.he.x - 8, top: geo.he.y - 2 }} />}
      {!n.focus && <div className="home-bar dark" />}
    </div>
  );
}

function Camera({ s }: { s: PhoneState }) {
  const shots = s.camera.shots;
  return (
    <div className="app dark camera">
      <Status dark />
      <div className="navbtn light" data-tap="home" style={{ top: 48 }}>‹ Home</div>
      <div className="viewfinder"><div className="sun" /><div className="hill" /><div className="grid3" /></div>
      <div className="cam-bar">
        <div className="last" style={{ background: shots.length ? photoStyle(shots[shots.length - 1]) : '#222' }} />
        <div className="shutter" id="shutter" data-tap="shutter"><i /></div>
        <div className="shots">{shots.length} photo{shots.length === 1 ? '' : 's'}</div>
      </div>
      <div className="flash" style={{ opacity: s.camera.flash }} />
      <div className="home-bar" />
    </div>
  );
}

function Music({ s }: { s: PhoneState }) {
  return (
    <div className="app dark music">
      <Status dark />
      <div className="navbtn light" data-tap="home" style={{ top: 48 }}>‹ Home</div>
      <div className="art" style={{ background: photoStyle(s.music.track * 5 + 2) }} />
      <div className="trk"><b>{TRACKS[s.music.track]}</b><span>The Sketch Orchestra</span></div>
      <div className="prog"><div style={{ width: `${s.music.pos * 100}%` }} /></div>
      <div className="tm"><span>{fmt(s.music.pos * 214)}</span><span>3:34</span></div>
      <div className="ctl">
        <div className={`play ${s.music.playing ? 'on' : ''}`} id="play" data-tap="music:toggle">{s.music.playing ? '❚❚' : '▶'}</div>
        <div className="next" data-tap="music:next">⏭</div>
      </div>
      <div className="home-bar" />
    </div>
  );
}

function PhoneApp() {
  return (
    <div className="app light">
      <Status />
      <div className="bar"><Back /><b>Recents</b><span /></div>
      <div className="list">
        {CONTACTS.map((c) => (
          <div key={c} className="row" data-tap={`dial:${c}`}><div className="avatar">{c[0]}</div><div><b>{c}</b><span>mobile</span></div><div className="callbtn">✆</div></div>
        ))}
      </div>
      <div className="home-bar dark" />
    </div>
  );
}

function CallLayer({ s }: { s: PhoneState }) {
  if (s.call === 'none') return null;
  return (
    <div className="call">
      <Status dark />
      <div className="avatar big">{s.callName[0]}</div>
      <div className="cname">{s.callName}</div>
      <div className="cstat">{s.call === 'incoming' ? 'incoming call…' : fmt(s.callT)}</div>
      {s.call === 'incoming' ? (
        <div className="cbtns">
          <div className="cbtn red" id="decline" data-tap="call:decline">✕<small>Decline</small></div>
          <div className="cbtn green" id="answer" data-tap="call:answer">✆<small>Answer</small></div>
        </div>
      ) : (
        <div className="cbtns one"><div className="cbtn red" id="endcall" data-tap="call:end">✆<small>End</small></div></div>
      )}
    </div>
  );
}

export function PhoneScreen({ ctl }: { ctl: PhoneController }) {
  const s = useSyncExternalStore(ctl.subscribe, () => ctl.state);
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { ctl.root = ref.current; }, [ctl]);
  const appStyle: CSSProperties = s.homeP > 0
    ? { transform: `scale(${1 - 0.28 * s.homeP}) translateY(${-60 * s.homeP}px)`, borderRadius: 30 * s.homeP, transition: 'none' }
    : s.backP > 0 ? { transform: `translateX(${s.backP * 90}px)`, transition: 'none' } : {};
  return (
    <div ref={ref} className={`screen ${s.dragging ? 'dragging' : ''}`} id="phone-screen">
      <Home s={s} />
      {s.app && (
        <div className="app-wrap" style={appStyle} key={s.app}>
          {s.app === 'feed' && <Feed s={s} />}
          {s.app === 'gallery' && <Gallery s={s} />}
          {s.app === 'notes' && <Notes ctl={ctl} s={s} />}
          {s.app === 'camera' && <Camera s={s} />}
          {s.app === 'music' && <Music s={s} />}
          {s.app === 'phone' && <PhoneApp />}
        </div>
      )}
      {s.switcher && (
        <div className="switcher">
          <div className="sw-title">Recent apps</div>
          <div className="sw-row">
            {s.recent.length === 0 && <div className="sw-empty">No recent apps</div>}
            {s.recent.map((a) => (
              <div key={a} className="sw-card" id={`sw-${a}`} data-tap={`switch:${a}`}>
                <div className="sw-ico" style={{ background: APPS[a].color }}>{APPS[a].glyph}</div>
                <div className="sw-name">{APPS[a].name}</div>
              </div>
            ))}
          </div>
        </div>
      )}
      <div className={`shade ${s.dragging ? 'nt' : ''}`} id="shade" style={{ transform: `translateY(${(s.panel - 1) * 100}%)`, pointerEvents: s.panel > 0.5 ? 'auto' : 'none' }}>
        <div className="sh-title">Notifications</div>
        {NOTIFS.map((n) => (
          <div key={n.app} className="notif" id={`notif-${n.app}`} data-tap={`open:${n.app}`}>
            <div className="n-ico" style={{ background: APPS[n.app].color }}>{APPS[n.app].glyph}</div>
            <div><b>{n.title}</b><span>{n.text}</span></div>
          </div>
        ))}
        <div className="grab" data-tap="panel-close" />
      </div>
      <CallLayer s={s} />
      {s.toast && <div className="toast">{s.toast}</div>}
      {s.showTouches && s.touches.map((t) => <div key={t.id} className="touch-dot" style={{ left: t.x, top: t.y }} />)}
    </div>
  );
}
