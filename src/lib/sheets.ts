import { getAssetBlob } from './assets';
import type { Doc } from '../types';

// Excel spreadsheets in the Docs tab: read for display, and written back with your edits.
// ExcelJS is large, so it only loads when a spreadsheet is opened.
const excel = () => import('exceljs').then(m => (m.default ?? m) as typeof import('exceljs'));

export interface SheetCell { text: string; v: string | number | null; formula?: string; bold?: boolean; italic?: boolean; color?: string; fill?: string; align?: string; wrap?: boolean; span?: [number, number]; hidden?: boolean }
export interface SheetModel { name: string; rows: number; cols: number; widths: number[]; cells: (SheetCell | null)[][]; truncated: boolean }

const MAX_ROWS = 3000, MAX_COLS = 120;
export const colName = (i: number): string => (i < 26 ? String.fromCharCode(65 + i) : colName(Math.floor(i / 26) - 1) + String.fromCharCode(65 + (i % 26)));
export const addr = (r: number, c: number) => `${colName(c)}${r + 1}`;
const argb = (a?: string) => (a && /^[0-9a-f]{8}$/i.test(a) ? `#${a.slice(2)}` : undefined);

type Cell = import('exceljs').Cell;
function plain(cell: Cell): { text: string; v: string | number | null; formula?: string } {
  const val = cell.value as unknown;
  if (val == null) return { text: '', v: null };
  if (typeof val === 'object' && val !== null) {
    const o = val as { formula?: string; sharedFormula?: string; result?: unknown; richText?: { text: string }[]; text?: string; hyperlink?: string; error?: string };
    if (o.formula || o.sharedFormula) {
      const r = o.result as unknown;
      const shown = r == null ? '' : typeof r === 'object' && r && 'error' in (r as object) ? String((r as { error: string }).error) : r instanceof Date ? r.toLocaleDateString() : String(r);
      return { text: cell.text || shown, v: typeof r === 'number' ? r : shown, formula: '=' + (o.formula ?? o.sharedFormula) };
    }
    if (o.richText) { const t = o.richText.map(x => x.text).join(''); return { text: t, v: t }; }
    if (o.text != null) return { text: String(o.text), v: String(o.text) };
    if (o.error) return { text: o.error, v: o.error };
    if (val instanceof Date) return { text: cell.text || val.toLocaleDateString(), v: cell.text };
  }
  return { text: cell.text ?? String(val), v: typeof val === 'number' ? val : String(val) };
}

export async function loadSheets(doc: Doc): Promise<SheetModel[]> {
  const blob = await getAssetBlob(doc.asset);
  if (!blob) throw new Error('The file is missing from this computer. Load from the cloud, or add it again.');
  const ExcelJS = await excel();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await blob.arrayBuffer());
  const out: SheetModel[] = [];
  wb.eachSheet(ws => {
    if (ws.state === 'veryHidden') return;
    const rows = Math.min(ws.rowCount || ws.actualRowCount || 0, MAX_ROWS);
    const cols = Math.min(ws.columnCount || ws.actualColumnCount || 0, MAX_COLS);
    const cells: (SheetCell | null)[][] = Array.from({ length: rows }, () => Array(cols).fill(null));
    for (let r = 0; r < rows; r++) {
      const row = ws.getRow(r + 1);
      for (let c = 0; c < cols; c++) {
        const cell = row.getCell(c + 1);
        const p = plain(cell);
        const f = cell.font, fill = cell.fill as { type?: string; fgColor?: { argb?: string } } | undefined;
        if (!p.text && !(fill?.type === 'pattern' && fill.fgColor?.argb)) continue;
        cells[r][c] = { ...p, bold: !!f?.bold, italic: !!f?.italic, color: argb(f?.color?.argb), fill: fill?.type === 'pattern' ? argb(fill.fgColor?.argb) : undefined, align: cell.alignment?.horizontal, wrap: !!cell.alignment?.wrapText };
      }
    }
    // Merged cells: the top-left cell spans the block; the rest are hidden.
    const merges: string[] = ((ws as unknown as { model: { merges?: string[] } }).model.merges) ?? [];
    for (const m of merges) {
      const [a, b] = m.split(':');
      const p = (x: string) => { const mm = /^([A-Z]+)(\d+)$/.exec(x)!; let col = 0; for (const ch of mm[1]) col = col * 26 + ch.charCodeAt(0) - 64; return [+mm[2] - 1, col - 1]; };
      const [r1, c1] = p(a), [r2, c2] = p(b ?? a);
      if (r1 >= rows || c1 >= cols) continue;
      cells[r1][c1] = { ...(cells[r1][c1] ?? { text: '', v: null }), span: [Math.min(r2, rows - 1) - r1 + 1, Math.min(c2, cols - 1) - c1 + 1] };
      for (let r = r1; r <= Math.min(r2, rows - 1); r++) for (let c = c1; c <= Math.min(c2, cols - 1); c++) if (r !== r1 || c !== c1) cells[r][c] = { ...(cells[r][c] ?? { text: '', v: null }), hidden: true };
    }
    const widths = Array.from({ length: cols }, (_, c) => { const w = ws.getColumn(c + 1).width; return Math.round(Math.max(48, Math.min(480, (w ?? 10) * 7.5 + 10))); });
    out.push({ name: ws.name, rows, cols, widths, cells, truncated: (ws.rowCount ?? 0) > MAX_ROWS || (ws.columnCount ?? 0) > MAX_COLS });
  });
  return out;
}

// The original workbook with your cell edits written in, so its formatting is kept.
export async function downloadEditedSheet(doc: Doc) {
  const blob = await getAssetBlob(doc.asset);
  if (!blob) return;
  const ExcelJS = await excel();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await blob.arrayBuffer());
  for (const [sheet, edits] of Object.entries(doc.cellEdits ?? {})) {
    const ws = wb.getWorksheet(sheet);
    if (!ws) continue;
    for (const [a, v] of Object.entries(edits)) ws.getCell(a).value = v;
  }
  const buf = await wb.xlsx.writeBuffer();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  a.download = doc.name.replace(/\.(xlsx|xlsm)$/i, '') + ' (edited).xlsx';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

// Typed text becomes a number when it looks like one.
export const parseCell = (s: string): string | number | null => (s === '' ? null : /^-?\d+(\.\d+)?$/.test(s.trim()) ? +s.trim() : s);
