import { useEffect, useMemo, useRef, useState } from 'react';
import { useCampaign } from '../store';
import { addr, colName, loadSheets, parseCell, type SheetModel } from '../lib/sheets';
import type { Doc } from '../types';

// An Excel workbook: sheet tabs, a formula bar, editable cells (saved as you go) and find.
export default function SheetView({ doc, zoom }: { doc: Doc; zoom: number }) {
  const [sheets, setSheets] = useState<SheetModel[] | null>(null);
  const [err, setErr] = useState('');
  const [tab, setTab] = useState(0);
  const [sel, setSel] = useState<[number, number]>([0, 0]);
  const [editing, setEditing] = useState<string | null>(null); // text being typed into the selected cell
  const [find, setFind] = useState('');
  const [hit, setHit] = useState(0);
  const grid = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let live = true;
    setSheets(null); setErr(''); setTab(0); setSel([0, 0]);
    loadSheets(doc).then(s => live && setSheets(s)).catch(e => live && setErr((e as Error).message || 'Could not read this spreadsheet.'));
    return () => { live = false; };
  }, [doc.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const sh = sheets?.[tab];
  const edits = doc.cellEdits?.[sh?.name ?? ''] ?? {};
  const shown = (r: number, c: number) => {
    const a = addr(r, c);
    if (a in edits) return edits[a] == null ? '' : String(edits[a]);
    return sh?.cells[r]?.[c]?.text ?? '';
  };
  const setCell = (r: number, c: number, text: string) => {
    if (!sh) return;
    const a = addr(r, c), orig = sh.cells[r]?.[c];
    useCampaign.getState().set(d => {
      const x = d.docs.find(y => y.id === doc.id);
      if (!x) return;
      const sheet = ((x.cellEdits ??= {})[sh.name] ??= {});
      if ((orig?.text ?? '') === text && !orig?.formula) delete sheet[a]; // back to the original
      else sheet[a] = parseCell(text);
      x.editedAt = Date.now();
    });
  };

  // Find: every cell containing the text.
  const matches = useMemo(() => {
    const q = find.trim().toLowerCase();
    if (!q || !sh) return [] as [number, number][];
    const out: [number, number][] = [];
    for (let r = 0; r < sh.rows; r++) for (let c = 0; c < sh.cols; c++) if (shown(r, c).toLowerCase().includes(q)) out.push([r, c]);
    return out;
  }, [find, sh, doc.cellEdits]); // eslint-disable-line react-hooks/exhaustive-deps
  const matchSet = useMemo(() => new Set(matches.map(([r, c]) => `${r},${c}`)), [matches]);
  const goTo = (r: number, c: number) => { setSel([r, c]); setEditing(null); requestAnimationFrame(() => grid.current?.querySelector(`[data-rc="${r},${c}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' })); };
  const nextHit = () => { if (!matches.length) return; const i = (hit + 1) % matches.length; setHit(i); goTo(...matches[i]); };

  if (err) return <div className="dv-empty"><p>{err}</p></div>;
  if (!sheets) return <div className="dv-empty"><p>Opening spreadsheet…</p></div>;
  if (!sh) return <div className="dv-empty"><p>This workbook has no sheets.</p></div>;

  const [sr, sc] = sel;
  const selCell = sh.cells[sr]?.[sc];
  const selAddr = addr(sr, sc);
  const commit = (text: string, move: [number, number] = [1, 0]) => {
    setCell(sr, sc, text); setEditing(null);
    goTo(Math.max(0, Math.min(sh.rows - 1, sr + move[0])), Math.max(0, Math.min(sh.cols - 1, sc + move[1])));
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (editing != null) return;
    const mv: Record<string, [number, number]> = { ArrowDown: [1, 0], ArrowUp: [-1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1], Tab: [0, e.shiftKey ? -1 : 1], Enter: [1, 0] };
    if (e.key === 'F2') { e.preventDefault(); setEditing(shown(sr, sc)); return; }
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); setCell(sr, sc, ''); return; }
    if (mv[e.key]) { e.preventDefault(); goTo(Math.max(0, Math.min(sh.rows - 1, sr + mv[e.key][0])), Math.max(0, Math.min(sh.cols - 1, sc + mv[e.key][1]))); return; }
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); setEditing(e.key); } // start typing to replace
  };
  const editedHere = Object.keys(edits).length;
  const fs = 0.86 * zoom;

  return (
    <div className="sheet-view">
      <div className="sheet-bar">
        <span className="sheet-addr">{selAddr}</span>
        <input className="sheet-fx" value={editing ?? (selAddr in edits ? shown(sr, sc) : selCell?.formula ?? shown(sr, sc))}
          onChange={e => setEditing(e.target.value)} onFocus={() => editing == null && setEditing(shown(sr, sc))}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); commit((e.target as HTMLInputElement).value); grid.current?.focus(); } if (e.key === 'Escape') { setEditing(null); grid.current?.focus(); } }}
          title={selCell?.formula && !(selAddr in edits) ? 'This cell has a formula. Typing a new value replaces it.' : 'Edit the selected cell'} aria-label="Cell contents" />
        <input className="sheet-find" type="search" value={find} placeholder="Find…" aria-label="Find in sheet"
          onChange={e => { setFind(e.target.value); setHit(-1); }} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); nextHit(); } }} />
        {find.trim() && <small className="muted">{matches.length ? `${hit >= 0 ? hit + 1 : 0}/${matches.length}` : 'none'}</small>}
        {editedHere > 0 && <button className="btn sm ghost" title="Put this sheet back the way the file had it" onClick={() => { if (confirm(`Undo your ${editedHere} edit${editedHere > 1 ? 's' : ''} on “${sh.name}”?`)) useCampaign.getState().set(d => { const x = d.docs.find(y => y.id === doc.id); if (x?.cellEdits) delete x.cellEdits[sh.name]; }); }}>Undo my edits ({editedHere})</button>}
      </div>
      <div className="sheet-grid" ref={grid} tabIndex={0} onKeyDown={onKey} style={{ fontSize: `${fs}rem` }}>
        <table>
          <thead><tr><th className="corner" />{sh.widths.map((w, c) => <th key={c} style={{ width: w * zoom, minWidth: w * zoom }} className={c === sc ? 'on' : ''}>{colName(c)}</th>)}</tr></thead>
          <tbody>
            {sh.cells.map((row, r) => (
              <tr key={r}>
                <th className={r === sr ? 'on' : ''}>{r + 1}</th>
                {row.map((cell, c) => {
                  if (cell?.hidden) return null;
                  const a = addr(r, c), isSel = r === sr && c === sc, edited = a in edits;
                  const num = typeof (edited ? edits[a] : cell?.v) === 'number';
                  return (
                    <td key={c} data-rc={`${r},${c}`} rowSpan={cell?.span?.[0]} colSpan={cell?.span?.[1]}
                      className={(isSel ? 'sel ' : '') + (edited ? 'edited ' : '') + (matchSet.has(`${r},${c}`) ? 'hit ' : '') + (cell?.wrap ? 'wrap ' : '')}
                      style={{ background: cell?.fill, color: cell?.color, fontWeight: cell?.bold ? 700 : undefined, fontStyle: cell?.italic ? 'italic' : undefined, textAlign: (cell?.align as React.CSSProperties['textAlign']) ?? (num ? 'right' : undefined) }}
                      onMouseDown={() => { if (!isSel) { setSel([r, c]); setEditing(null); } }} onDoubleClick={() => setEditing(shown(r, c))}
                      title={cell?.formula && !edited ? cell.formula : undefined}>
                      {isSel && editing != null
                        ? <input autoFocus className="sheet-cell-input" value={editing} onChange={e => setEditing(e.target.value)}
                            onKeyDown={e => {
                              if (e.key === 'Enter') { e.preventDefault(); commit(editing, [e.shiftKey ? -1 : 1, 0]); grid.current?.focus(); }
                              else if (e.key === 'Tab') { e.preventDefault(); commit(editing, [0, e.shiftKey ? -1 : 1]); grid.current?.focus(); }
                              else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setEditing(null); grid.current?.focus(); }
                            }}
                            onBlur={e => { if (editing != null) { setCell(r, c, e.target.value); setEditing(null); } }} />
                        : shown(r, c)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        {!sh.rows && <p className="hint pad">This sheet is empty.</p>}
      </div>
      <div className="sheet-tabs">
        {sheets.map((s, i) => <button key={s.name} className={i === tab ? 'on' : ''} onClick={() => { setTab(i); setSel([0, 0]); setEditing(null); setHit(-1); }}>{s.name}{doc.cellEdits?.[s.name] && Object.keys(doc.cellEdits[s.name]).length ? ' •' : ''}</button>)}
        {sh.truncated && <small className="muted">Showing the first 3,000 rows and 120 columns.</small>}
      </div>
    </div>
  );
}
