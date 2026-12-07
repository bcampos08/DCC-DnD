import { useRef, useState } from 'react';
import { deleteAsset, prepareImage, saveAsset } from '../../lib/assets';
import { useCampaign } from '../../store';
import { useUI } from '../../ui';
import { ROOM_LABEL, SHOW_ICON, SHOW_TIP, nextShow, roomId, roomShow, roomVisible, setRoomShow, setRoomShown } from '../../lib/borough';
import type { BoroughRoom, Scene } from '../../types';

// Controls for a dungeon map scene: which neighborhoods players can see, stairwells,
// and every keyed location with its reveal switch.
export default function BoroughPanel({ scene }: { scene: Scene }) {
  const b = scene.borough!;
  const preview = useUI(s => s.boroughPreview);
  const [openHood, setOpenHood] = useState<string | null>(null);
  const st = useCampaign.getState();
  const upd = (fn: (s: Scene) => void) => st.updateScene(scene.id, fn);
  const setHood = (id: string, on: boolean) => upd(s => { const x = s.borough!; x.shownHoods = on ? [...new Set([...x.shownHoods, id])] : x.shownHoods.filter(h => h !== id); });
  const setRoom = (r: BoroughRoom, on: boolean) => upd(s => { setRoomShown(s.borough!, r, on); });

  // Centre your view on a room and open its card.
  const goTo = (r: BoroughRoom) => {
    const ui = useUI.getState();
    const cam = ui.camera[scene.id] ?? { x: 0, y: 0, scale: 1 };
    const scale = Math.max(cam.scale, 0.6);
    const S = scene.grid.size, cx = (r.x + r.w / 2) * S, cy = (r.y + r.h / 2) * S;
    ui.set({ selectedRoom: roomId(r), camera: { ...ui.camera, [scene.id]: { scale, x: ui.viewport.w / 2 - cx * scale, y: ui.viewport.h / 2 - cy * scale } } });
  };

  const keyed = b.rooms.filter(r => r.key);
  const stairs = keyed.filter(r => r.type === 'stairs');
  const revealedCount = b.revealed.length;

  return (
    <div className="borough-panel">
      <div className="row gap"><h3 className="h grow">Dungeon map</h3>
        <label className="check" title="See the map exactly as players see it"><input type="checkbox" checked={preview} onChange={e => useUI.getState().set({ boroughPreview: e.target.checked })} /> Player view</label>
      </div>
      <p className="hint">Players see corridors, saferooms, tutorial guilds and bathrooms in unlocked neighborhoods. Click any room on the map to read its notes, reveal it (🏠 as an ordinary building, or 👁 for what it is), or open its battle scene.</p>

      <PaintedMap scene={scene} />

      <h4 className="sb-h">Neighborhoods players can see</h4>
      <ul className="bp-list">
        {Object.entries(b.hoods).map(([id, h]) => {
          const on = b.shownHoods.includes(id);
          return (
            <li key={id} className={on ? 'on' : ''}>
              <label className="check grow"><input type="checkbox" checked={on} onChange={e => setHood(id, e.target.checked)} /> <b>{id}</b> {h.name} <small className="muted">{h.kind}</small></label>
              <button className="icon-btn" title="Neighborhood notes" onClick={() => setOpenHood(openHood === id ? null : id)} aria-expanded={openHood === id}>{openHood === id ? '▾' : 'ℹ'}</button>
              {openHood === id && (
                <div className="bp-hood">
                  {h.mob && <p><b>Mob:</b> {h.mob}</p>}
                  {h.feel && <p><b>Feel:</b> {h.feel}</p>}
                  {h.travel && <p><b>Crossing:</b> {h.travel}</p>}
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {!!stairs.length && (
        <>
          <h4 className="sb-h">Stairwells</h4>
          <div className="row gap wrap">
            {stairs.map(r => {
              const on = roomVisible(b, r);
              return <button key={roomId(r)} className={'btn sm' + (on ? ' on' : '')} onClick={() => setRoom(r, !on)} title={b.notes[r.key!]?.name}>{on ? '👁' : '🙈'} {r.key}</button>;
            })}
            <button className="btn sm" onClick={() => upd(s => { for (const r of s.borough!.rooms) if (r.type === 'stairs') setRoomShown(s.borough!, r, true); })}>Reveal both</button>
          </div>
          <p className="hint">Hidden until you reveal them (B9's tower reveals both).</p>
        </>
      )}

      <h4 className="sb-h">Keyed locations <small className="muted">({revealedCount} revealed)</small></h4>
      {Object.entries(b.hoods).concat([['X', { name: 'Thoroughfares', kind: '', origin: [0, 0] }]]).map(([id, h]) => {
        const list = keyed.filter(r => r.hood === id);
        if (!list.length) return null;
        return (
          <details key={id} className="bp-group" open={id !== 'X'}>
            <summary>{h.name}</summary>
            <ul className="bp-keys">
              {list.map(r => {
                const show = roomShow(b, r);
                const locked = r.hood in b.hoods && !b.shownHoods.includes(r.hood);
                // Click to step through: hidden, shown as an ordinary building, fully revealed.
                const next = r.type === 'stairs' || r.type === 'filler' ? (show === 'hidden' ? 'full' : 'hidden') : nextShow(show);
                return (
                  <li key={roomId(r)}>
                    <button className="bp-go" onClick={() => goTo(r)} title="Show on the map and open its notes">
                      <span className={`bp-type t-${r.type}`}>{r.key}</span>
                      <span className="grow">{b.notes[r.key!]?.name ?? ROOM_LABEL[r.type]}</span>
                    </button>
                    {b.links?.[roomId(r)] && <span title="Has a battle scene">⚔</span>}
                    <button className={'icon-btn' + (show === 'full' ? ' on' : '')} disabled={locked && show === 'hidden'} onClick={() => upd(s => { setRoomShow(s.borough!, r, next); })}
                      title={`${SHOW_TIP[show]}.${locked ? ' (Its neighborhood is locked.)' : ` Click: ${SHOW_TIP[next].toLowerCase()}.`}`}>{SHOW_ICON[show]}</button>
                  </li>
                );
              })}
            </ul>
          </details>
        );
      })}
      {revealedCount > 0 && <button className="btn sm ghost" onClick={() => { if (confirm('Hide every room you revealed on this map?')) upd(s => { s.borough!.revealed = []; }); }}>Hide all revealed rooms</button>}
    </div>
  );
}

// A painted picture of the whole map, drawn under your markers. It must cover exactly the map's
// squares, top-left corner = the first square.
function PaintedMap({ scene }: { scene: Scene }) {
  const b = scene.borough!;
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const st = useCampaign.getState();
  const upload = async (f: File) => {
    setBusy(true);
    try {
      const { blob, width, height } = await prepareImage(f, 8000);
      const want = b.cols / b.rows, got = width / height;
      if (Math.abs(got - want) / want > 0.02 && !confirm(`This picture is ${width}×${height}, but the map is ${b.cols}×${b.rows} squares, so it won't line up exactly. Use it anyway?`)) return;
      const asset = await saveAsset(blob);
      const old = b.art;
      st.updateScene(scene.id, s => { s.borough!.art = asset; });
      if (old) deleteAsset(old);
      useUI.getState().toast(`Painted map added (${Math.round(width / b.cols)} px per square). Your reveals, notes and links are unchanged.`);
    } catch { alert('Could not read that picture.'); } finally { setBusy(false); }
  };
  return (
    <>
      <h4 className="sb-h">Painted map</h4>
      {b.art ? (
        <div className="row gap wrap">
          <button className="btn sm" disabled={busy} onClick={() => file.current?.click()}>🖼 Replace picture</button>
          <button className="btn sm ghost" onClick={() => { if (!confirm('Remove the painted map? The drawn map comes back; nothing else changes.')) return; const old = b.art!; st.updateScene(scene.id, s => { delete s.borough!.art; }); deleteAsset(old); }}>Remove</button>
          <label className="check" title="Off: players keep the drawn map"><input type="checkbox" checked={b.artOnTable !== false} onChange={e => st.updateScene(scene.id, s => { s.borough!.artOnTable = e.target.checked; }, false)} /> Players see it</label>
        </div>
      ) : (
        <button className="btn sm" disabled={busy} onClick={() => file.current?.click()}>{busy ? 'Loading…' : `🖼 Add a painted map (${b.cols}×${b.rows} squares)`}</button>
      )}
      <p className="hint">{b.art ? 'Players see the painting in unlocked neighborhoods. Special places they haven’t had fully revealed are covered with a plain roof until you reveal them.' : 'A picture lined up with the grid: its top-left corner is the first square and it covers the whole map.'}</p>
      <input ref={file} type="file" accept="image/*" hidden onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) upload(f); }} />
    </>
  );
}
