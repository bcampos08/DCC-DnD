import { useRef, useState } from 'react';
import { useCampaign, creatureOf } from '../store';
import { useUI } from '../ui';
import HpControl, { HpBar } from './HpControl';
import Conditions from './Conditions';
import MonsterNotes from './MonsterNotes';
import DeathSaves from './DeathSaves';
import FxPicker from './FxPicker';
import TokenAttacks from './TokenAttacks';
import { findMonster } from '../lib/monsters';
import { LIGHTS, lightOf } from '../lib/vision';
import { exploreNow } from '../lib/explore';
import { uploadMonsterImage } from '../lib/monsterImage';
import { saveTokenImage } from '../lib/assets';
import { TOKEN_COLORS } from '../lib/rules';
import type { Token } from '../types';

const SIZES: [number, string][] = [[0.5, 'Tiny'], [1, 'Medium'], [2, 'Large'], [3, 'Huge'], [4, 'Gargantuan']];

export default function TokenCard() {
  const selected = useUI(s => s.selected);
  const sceneId = useCampaign(s => s.activeSceneId);
  const scene = useCampaign(s => s.scenes.find(x => x.id === s.activeSceneId));
  const chars = useCampaign(s => s.characters);
  const st = useCampaign.getState();
  const file = useRef<HTMLInputElement>(null);
  const allFile = useRef<HTMLInputElement>(null);
  const monsterImages = useCampaign(s => s.monsterImages);
  if (!scene) return null;
  const toks = scene.tokens.filter(t => selected.includes(t.id));
  if (!toks.length) return null;

  const upd = (patch: Partial<Token>) => st.updateScene(sceneId, s => { s.tokens.forEach(t => { if (selected.includes(t.id)) Object.assign(t, patch); }); });
  const remove = () => { st.updateScene(sceneId, s => { s.tokens = s.tokens.filter(t => !selected.includes(t.id)); }); useUI.getState().set({ selected: [] }); };
  const toggleCond = (id: string) => {
    const on = !toks.every(t => creatureOf(t, chars).conditions.includes(id));
    toks.forEach(t => {
      if (t.charId) { const c = chars.find(c => c.id === t.charId)!; st.updateChar(c.id, { conditions: on ? [...new Set([...c.conditions, id])] : c.conditions.filter(x => x !== id) }); }
      else st.updateToken(sceneId, t.id, { conditions: on ? [...new Set([...t.conditions, id])] : t.conditions.filter(x => x !== id) });
    });
  };
  const setConc = (v: boolean) => toks.forEach(t => (t.charId ? st.updateChar(t.charId, { concentrating: v }) : st.updateToken(sceneId, t.id, { concentrating: v })));
  const targets = toks.map(t => ({ tokenId: t.id }));
  const close = () => useUI.getState().set({ selected: [] });

  if (toks.length > 1) {
    return (
      <div className="token-card">
        <div className="tc-head"><b>{toks.length} tokens selected</b><button className="icon-btn" onClick={close} aria-label="Close">✕</button></div>
        <HpControl targets={targets} />
        <p className="hint">Applies to every selected token, handy for area spells.</p>
        <details className="tc-more"><summary>Conditions</summary><Conditions value={toks.flatMap(t => creatureOf(t, chars).conditions).filter((c, _, a) => a.filter(x => x === c).length === toks.length)} onToggle={toggleCond} /></details>
        <div className="row gap wrap">
          <button className="btn sm" onClick={() => upd({ hidden: !toks.every(t => t.hidden) })}>{toks.every(t => t.hidden) ? 'Reveal to players' : 'Hide from players'}</button>
          <button className="btn sm danger" onClick={remove}>Remove from map</button>
        </div>
      </div>
    );
  }

  const t = toks[0];
  const c = creatureOf(t, chars, monsterImages);
  const ch = t.charId ? chars.find(x => x.id === t.charId) : undefined;
  const monsterName = (t.monsterId && findMonster(t.monsterId)?.name) || t.name.replace(/\s*\d+$/, '');
  const speed = t.monsterId ? findMonster(t.monsterId)?.speed : ch ? [ch.speed, ...(ch.sheet?.speeds ?? [])].filter(Boolean).join(', ') : undefined;
  return (
    <div className="token-card">
      <div className="tc-head">
        <input className="tc-name" value={t.charId ? c.name : t.name} disabled={!!t.charId} onChange={e => st.updateToken(sceneId, t.id, { name: e.target.value })} aria-label="Name" />
        <button className="icon-btn" onClick={close} aria-label="Close">✕</button>
      </div>
      <div className="row gap">
        <HpBar hp={c.hp} max={c.maxHp} temp={c.tempHp} />
        <span className="ac-badge" title="Armor Class">AC {c.ac}</span>
      </div>
      {speed && <div className="tc-speed" title="Movement speed">🏃 {speed}</div>}
      {t.charId && <DeathSaves charId={t.charId} />}
      <HpControl targets={targets} />
      <TokenAttacks t={t} />
      {!t.charId && (
        <div className="row gap wrap small-fields">
          <label>HP <input type="number" value={t.hp} onChange={e => st.updateToken(sceneId, t.id, { hp: +e.target.value })} /></label>
          <label>Max <input type="number" value={t.maxHp} onChange={e => st.updateToken(sceneId, t.id, { maxHp: +e.target.value })} /></label>
          <label>AC <input type="number" value={t.ac} onChange={e => st.updateToken(sceneId, t.id, { ac: +e.target.value })} /></label>
        </div>
      )}
      <MonsterNotes monsterId={t.monsterId} token={{ sceneId, id: t.id, note: t.note }} />
      <FxPicker tokenId={t.id} />
      <label className="check"><input type="checkbox" checked={c.concentrating} onChange={e => setConc(e.target.checked)} /> Concentrating</label>
      <details className="tc-more" open={c.conditions.length > 0}>
        <summary>Conditions{c.conditions.length ? ` (${c.conditions.length})` : ''}</summary>
        <Conditions value={c.conditions} onToggle={toggleCond} />
      </details>
      <LightPicker key={t.id} t={t} onChange={(bright, dim) => { upd({ light: bright || undefined, lightDim: dim || undefined }); exploreNow(sceneId); }} />
      <div className="row gap wrap">
        <select value={t.size} onChange={e => upd({ size: +e.target.value })} aria-label="Size">{SIZES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        <div className="swatches">{TOKEN_COLORS.map(col => <button key={col} className={'sw' + (t.color === col ? ' on' : '')} style={{ background: col }} onClick={() => upd({ color: col })} aria-label={`Colour ${col}`} />)}</div>
      </div>
      <div className="row gap wrap">
        <button className="btn sm" onClick={() => upd({ hidden: !t.hidden })}>{t.hidden ? '👁 Reveal to players' : '🙈 Hide from players'}</button>
        <button className="btn sm" onClick={() => file.current?.click()} title={t.monsterId ? 'A picture for this one token only' : undefined}>{t.monsterId ? 'This token’s image' : 'Token image'}</button>
        {t.monsterId && <button className="btn sm" onClick={() => allFile.current?.click()} title={`One picture for every ${monsterName} on every map`}>🖼 Image for all {monsterName}</button>}
        {t.image ? <button className="btn sm" onClick={() => upd({ image: undefined })} title={t.monsterId && monsterImages?.[t.monsterId] ? `Go back to the ${monsterName} picture` : undefined}>Clear image</button>
          : ch?.image && <button className="btn sm" onClick={() => st.updateChar(ch.id, { image: undefined })}>Clear image</button>}
        {t.monsterId && <button className="btn sm" onClick={() => useUI.getState().set({ tab: 'monsters', monsterId: t.monsterId })}>Stat block</button>}
        <button className="btn sm danger" onClick={remove}>Remove</button>
      </div>
      <input ref={file} type="file" accept="image/*" hidden onChange={async e => { const f = e.target.files?.[0]; if (f) {
        const image = await saveTokenImage(f);
        // A character's picture follows them to every scene; a monster token's is for this token only
        // (use "Image for all" to change every copy of the monster).
        if (t.charId) { st.updateChar(t.charId, { image }); if (t.image) upd({ image: undefined }); }
        else upd({ image });
      } e.target.value = ''; }} />
      <input ref={allFile} type="file" accept="image/*" hidden onChange={async e => { const f = e.target.files?.[0]; e.target.value = ''; if (f && t.monsterId) await uploadMonsterImage(t.monsterId, monsterName, f); }} />
    </div>
  );
}

// Light a token carries: a preset (candle, torch...) or custom bright and dim distances.
function LightPicker({ t, onChange }: { t: Token; onChange: (bright: number, dim: number) => void }) {
  const l = lightOf(t);
  const preset = LIGHTS.find(p => p.bright === l.bright && p.dim === l.dim);
  const [custom, setCustom] = useState(!preset);
  const value = custom ? 'custom' : preset!.id;
  return (
    <div className="light-pick" title="Light this creature carries. In dark scenes, fog lifts out to the dim distance; enemies in dim light show to players blurred until they step into bright light.">
      <label className="row gap sm-label">Carrying light
        <select value={value} onChange={e => {
          if (e.target.value === 'custom') { setCustom(true); return; }
          setCustom(false);
          const p = LIGHTS.find(p => p.id === e.target.value)!;
          onChange(p.bright, p.dim);
        }}>
          {LIGHTS.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
          <option value="custom">Custom…</option>
        </select>
      </label>
      {custom && (
        <div className="row gap sm-label">
          <label className="row gap">Bright <input type="number" min={0} step={5} value={l.bright} onChange={e => onChange(Math.max(0, +e.target.value || 0), Math.max(l.dim, +e.target.value || 0))} style={{ width: 58 }} /> ft</label>
          <label className="row gap">Dim to <input type="number" min={0} step={5} value={l.dim} onChange={e => onChange(Math.min(l.bright, +e.target.value || 0), Math.max(0, +e.target.value || 0))} style={{ width: 58 }} /> ft</label>
        </div>
      )}
    </div>
  );
}
