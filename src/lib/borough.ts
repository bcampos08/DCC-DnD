import type { Borough, BoroughFeature, BoroughRoom, BoroughRoomType } from '../types';

// Dungeon maps drawn from data: a borough handoff (JSON of rooms and corridors, plus an optional
// SVG for the pond, trees, start point and street names). See the Floor 2 handoff README.

export const roomId = (r: Pick<BoroughRoom, 'x' | 'y'>) => `${r.x},${r.y}`;

// Players always see corridors and these; anything else only once you reveal it.
export const SHOWN_BY_DEFAULT: BoroughRoomType[] = ['safe', 'guild', 'wc'];

export const ROOM_LABEL: Record<BoroughRoomType, string> = {
  boss: 'Boss chamber', safe: 'Saferoom', guild: 'Tutorial guild', wc: 'Bathroom', stairs: 'Stairwell', lair: 'Mob lair / hazard', feature: 'Loot / feature', filler: 'Building',
};

// Neighborhood that holds a square (thoroughfares belong to none).
export function hoodAt(b: Pick<Borough, 'hoods' | 'hoodSize'>, x: number, y: number): string | null {
  for (const [id, h] of Object.entries(b.hoods)) if (x >= h.origin[0] && x < h.origin[0] + b.hoodSize && y >= h.origin[1] && y < h.origin[1] + b.hoodSize) return id;
  return null;
}

// How players see a room: not at all, as an ordinary building, or as what it really is.
export type RoomShow = 'hidden' | 'plain' | 'full';
export function roomShow(b: Borough, r: BoroughRoom): RoomShow {
  const id = roomId(r);
  if (r.hood in b.hoods && !b.shownHoods.includes(r.hood)) return 'hidden'; // neighborhood still locked
  if (b.plain?.includes(id)) return 'plain';
  if (b.revealed.includes(id)) return 'full';
  return SHOWN_BY_DEFAULT.includes(r.type) && !b.hiddenRooms.includes(id) ? 'full' : 'hidden';
}
export const roomVisible = (b: Borough, r: BoroughRoom) => roomShow(b, r) !== 'hidden';
// A room as players see it: shown-as-a-building rooms lose their type and label.
export const asSeen = (b: Borough, r: BoroughRoom): BoroughRoom => (roomShow(b, r) === 'plain' ? { ...r, type: 'filler', key: undefined } : r);

// What the table screen gets: only unlocked neighborhoods, visible rooms, and no GM notes.
export function tableBorough(b: Borough): Borough {
  const shown = new Set(b.shownHoods);
  const featureShown = (f: BoroughFeature) => f.t === 'label' || (() => { const h = hoodAt(b, Math.floor(f.x), Math.floor(f.y)); return !h || shown.has(h); })();
  return {
    ...b,
    hoods: Object.fromEntries(Object.entries(b.hoods).map(([k, h]) => [k, { name: h.name, kind: h.kind, origin: h.origin }])),
    rooms: b.rooms.filter(r => roomVisible(b, r)).map(r => asSeen(b, r)).map(r => ({ ...r, key: r.type === 'filler' || r.type === 'wc' ? undefined : r.key })),
    corridors: b.corridors.filter(c => !(c.hood in b.hoods) || shown.has(c.hood)),
    features: b.features.filter(featureShown),
    notes: {}, roomNotes: {},
    revealed: [], hiddenRooms: [], plain: [], links: {},
    // The painting shows every building as what it is, so special places players haven't been shown
    // (or only as an ordinary building) get covered with a plain roof.
    art: b.art && b.artOnTable !== false ? b.art : undefined,
    covers: b.art && b.artOnTable !== false ? coversFor(b) : undefined,
  };
}

// Painted buildings to hide from players: special rooms in unlocked areas not fully revealed.
export function coversFor(b: Borough) {
  const shown = new Set(b.shownHoods);
  return b.rooms.filter(r => r.type !== 'filler' && (!(r.hood in b.hoods) || shown.has(r.hood)) && roomShow(b, r) !== 'full').map(r => ({ x: r.x, y: r.y, w: r.w, h: r.h, hood: r.hood }));
}

// ---------- import ----------
type RawRoom = { hood: string; key?: string; type: BoroughRoomType; x: number; y: number; w: number; h: number; door_corridor_square?: [number, number]; door_side?: 'N' | 'S' | 'E' | 'W' };
type RawData = {
  about?: string;
  neighborhoods: Record<string, { name: string; kind: string; origin: [number, number]; mob?: string; feel?: string; travel?: string }>;
  rooms: RawRoom[];
  corridors: { hood: string; kind: Borough['corridors'][number]['kind']; squares: [number, number][] }[];
  points_of_interest?: Record<string, { name: string; type: string; notes: string }>;
};

export function parseBorough(json: string | unknown, svg?: string, fileName = ''): Borough {
  const d = normalize(typeof json === 'string' ? JSON.parse(json) : json, fileName);
  if (!d) throw new Error(`Couldn't find rooms in ${fileName || 'this file'}. ${describe(typeof json === 'string' ? JSON.parse(json) : json)}`);
  const about = d.about ?? '';
  const size = +(about.match(/Grid (\d+)\s*x\s*(\d+)/i)?.[1] ?? 0);
  const maxX = Math.max(...d.rooms.map(r => r.x + r.w), ...d.corridors.flatMap(c => c.squares.map(p => p[0] + 1)));
  const maxY = Math.max(...d.rooms.map(r => r.y + r.h), ...d.corridors.flatMap(c => c.squares.map(p => p[1] + 1)));
  // The stated grid size wins (rooms and corridors stay inside it); otherwise fit the data with a margin.
  const statedRows = +(about.match(/Grid \d+\s*x\s*(\d+)/i)?.[1] ?? 0);
  const cols = size >= maxX ? size : maxX + 2, rows = statedRows >= maxY ? statedRows : maxY + 2;
  // Neighborhood size: from the description, or how far each one's rooms and corridors reach.
  const extent = Math.max(0, ...Object.entries(d.neighborhoods).flatMap(([id, h]) => [
    ...d.rooms.filter(r => r.hood === id).map(r => Math.max(r.x + r.w - h.origin[0], r.y + r.h - h.origin[1])),
    ...d.corridors.filter(c => c.hood === id).flatMap(c => c.squares.map(p => Math.max(p[0] + 1 - h.origin[0], p[1] + 1 - h.origin[1]))),
  ]));
  const hoodSize = +(about.match(/each (\d+)\s*x\s*\d+/i)?.[1] ?? 0) || extent || 40;
  const bandTxt = about.match(/Thoroughfares occupy columns\/rows ([\d\-, ]+)/i)?.[1];
  const bands: number[] = [];
  if (bandTxt) for (const part of bandTxt.split(',')) { const [a, b2] = part.trim().split('-').map(Number); for (let i = a; i <= (b2 ?? a); i++) bands.push(i); }
  else for (let i = 0; i < cols; i++) if (!Object.values(d.neighborhoods).some(h => (i >= h.origin[0] && i < h.origin[0] + hoodSize) || (i >= h.origin[1] && i < h.origin[1] + hoodSize))) bands.push(i);
  const title = (about.split(/\.\s/)[0] || 'Dungeon map').replace(/\.$/, '').replace(/,\s*/, ' — ');
  const b: Borough = {
    title, cols, rows, hoodSize, bands, feet: +(about.match(/1 square\s*=\s*([\d,]+)\s*ft/i)?.[1]?.replace(/,/g, '') ?? 5),
    hoods: Object.fromEntries(Object.entries(d.neighborhoods).map(([k, h]) => [k, { name: h.name, kind: h.kind, origin: h.origin, mob: h.mob, feel: h.feel, travel: h.travel }])),
    rooms: d.rooms.map(r => ({ hood: r.hood, key: r.key || undefined, type: r.type, x: r.x, y: r.y, w: r.w, h: r.h, door: r.door_corridor_square, side: r.door_side })),
    corridors: d.corridors.map(c => ({ hood: c.hood, kind: c.kind, squares: c.squares })),
    features: svg ? svgFeatures(svg, cols, rows) : [],
    notes: d.points_of_interest ?? {},
    shownHoods: [], revealed: [], hiddenRooms: [], plain: [], links: {},
  };
  return b;
}

// Pond, island, trees, the party-start star and street names from the handoff SVG. The map sits in a
// group shifted for the title band; inside it every square is a fixed number of pixels (14).
function svgFeatures(svg: string, cols: number, rows: number): BoroughFeature[] {
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
  const g = [...doc.querySelectorAll('g[transform]')].find(x => /translate\(/.test(x.getAttribute('transform') ?? '') && x.querySelector('rect, path'));
  if (!g) return [];
  const viewW = +(doc.documentElement.getAttribute('viewBox')?.split(/\s+/)[2] ?? 0);
  const [tx] = (g.getAttribute('transform')!.match(/translate\(([-\d.]+)[ ,]+([-\d.]+)/) ?? []).slice(1).map(Number);
  // Pixels per square: the map spans the width minus a margin on each side.
  const px = viewW && tx ? (viewW - 2 * tx) / cols : 14;
  const out: BoroughFeature[] = [];
  const num = (el: Element, a: string) => parseFloat(el.getAttribute(a) ?? '0');
  for (const e of g.querySelectorAll('ellipse')) {
    const fill = e.getAttribute('fill') ?? '';
    if (!fill.startsWith('#')) continue;
    const rgb = [1, 3, 5].map(i => parseInt(fill.slice(i, i + 2), 16));
    out.push({ t: rgb[2] > rgb[0] + 20 ? 'water' : 'island', x: num(e, 'cx') / px, y: num(e, 'cy') / px, rx: num(e, 'rx') / px, ry: num(e, 'ry') / px });
  }
  for (const c of g.querySelectorAll('circle')) {
    const fill = (c.getAttribute('fill') ?? '').toLowerCase();
    if (!fill.startsWith('#')) continue;
    const [r, gg, bl] = [1, 3, 5].map(i => parseInt(fill.slice(i, i + 2), 16));
    if (gg > r && gg > bl) out.push({ t: 'tree', x: num(c, 'cx') / px, y: num(c, 'cy') / px, r: num(c, 'r') / px });
  }
  for (const p of g.querySelectorAll('polygon')) {
    const pts = (p.getAttribute('points') ?? '').trim().split(/[\s,]+/).map(Number);
    if (pts.length < 10) continue;
    let sx = 0, sy = 0; for (let i = 0; i < pts.length; i += 2) { sx += pts[i]; sy += pts[i + 1]; }
    out.push({ t: 'start', x: sx / (pts.length / 2) / px, y: sy / (pts.length / 2) / px });
  }
  // Street names: upper-case labels that sit on a thoroughfare (not room titles).
  for (const t of g.querySelectorAll('text')) {
    const text = (t.textContent ?? '').trim();
    if (!/^[A-Z][A-Z &·'.\-]{4,}$/.test(text)) continue;
    const x = num(t, 'x') / px, y = num(t, 'y') / px;
    const edge = x < 2 || y < 2 || x > cols - 2 || y > rows - 2 || Math.abs(x - cols / 2) < 1.2 || Math.abs(y - rows / 2) < 1.2;
    if (!edge) continue;
    const rot = +(t.getAttribute('transform')?.match(/rotate\(([-\d.]+)/)?.[1] ?? 0);
    out.push({ t: 'label', x, y, rot, text });
  }
  return out.filter(f => f.x >= -1 && f.y >= -1 && f.x <= cols + 1 && f.y <= rows + 1);
}

// Reads the handoff: a .zip (with the data JSON and map SVG inside), or the JSON (and SVG) picked together.
export async function readBoroughFiles(files: File[]): Promise<Borough> {
  const jsons: { name: string; text: string }[] = [];
  const svgs: { name: string; text: string }[] = [];
  // Mac zips carry "__MACOSX/._name" copies that aren't real files; skip those and other hidden files.
  const junk = (n: string) => /(^|\/)(__MACOSX|\.)/.test(n);
  for (const f of files) {
    if (/\.zip$/i.test(f.name)) {
      const { unzipSync, strFromU8 } = await import('fflate');
      const all = unzipSync(new Uint8Array(await f.arrayBuffer()));
      for (const [name, data] of Object.entries(all)) {
        if (junk(name)) continue;
        if (/\.json$/i.test(name)) jsons.push({ name, text: strFromU8(data) });
        if (/\.svg$/i.test(name)) svgs.push({ name, text: strFromU8(data) });
      }
    } else if (/\.json$/i.test(f.name)) jsons.push({ name: f.name, text: await f.text() });
    else if (/\.svg$/i.test(f.name)) svgs.push({ name: f.name, text: await f.text() });
  }
  if (!jsons.length) throw new Error(`No map data (.json) found${files.length ? ` in ${files.map(f => f.name).join(', ')}` : ''}. Pick the handoff .zip, or its data .json file.`);
  // Use the JSON that actually holds rooms (prefer one named *data.json).
  jsons.sort((a, b) => +/data\.json$/i.test(b.name) - +/data\.json$/i.test(a.name));
  const problems: string[] = [];
  for (const j of jsons) {
    let obj: unknown;
    try { obj = JSON.parse(j.text); } catch (e) { problems.push(`${j.name}: not valid JSON (${(e as Error).message})`); continue; }
    if (!normalize(obj, j.name)) { problems.push(`${j.name}: ${describe(obj)}`); continue; }
    const svg = svgs.find(x => /map\.svg$/i.test(x.name)) ?? svgs[0];
    return parseBorough(obj, svg?.text, j.name);
  }
  throw new Error(`Couldn't find map rooms in the handoff.\n\n${problems.join('\n')}`);
}

// What a JSON file holds, for error messages: its top-level keys.
function describe(obj: unknown) {
  if (Array.isArray(obj)) return `It's a list of ${obj.length} items, not a map.`;
  if (!obj || typeof obj !== 'object') return 'It has no data.';
  return `It has: ${Object.keys(obj).slice(0, 15).join(', ') || 'nothing'}.`;
}

// ---- reading handoffs that are laid out a little differently ----
type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const pick = (o: Obj, ...keys: string[]) => { for (const k of keys) if (o[k] != null) return o[k]; return undefined; };
const num = (v: unknown) => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' && !isNaN(+v) ? +v : undefined);
const pair = (v: unknown): [number, number] | undefined => {
  if (Array.isArray(v) && v.length >= 2 && num(v[0]) != null && num(v[1]) != null) return [num(v[0])!, num(v[1])!];
  if (isObj(v) && num(v.x) != null && num(v.y) != null) return [num(v.x)!, num(v.y)!];
  return undefined;
};

// Finds the part of the file with the rooms (top level, or nested one or two levels down).
function findRoot(o: unknown, depth = 0): Obj | undefined {
  if (!isObj(o)) return undefined;
  const hoodsVal = pick(o, 'neighborhoods', 'neighbourhoods', 'hoods', 'districts', 'areas', 'zones');
  const hoodHasRooms = (Array.isArray(hoodsVal) ? hoodsVal : isObj(hoodsVal) ? Object.values(hoodsVal) : []).some(h => isObj(h) && Array.isArray(h.rooms));
  if (Array.isArray(o.rooms) || hoodHasRooms) return o;
  if (depth >= 2) return undefined;
  for (const v of Object.values(o)) { const r = findRoot(v, depth + 1); if (r) return r; }
  return undefined;
}

function normalize(raw: unknown, fileName: string): RawData | undefined {
  const root = findRoot(raw);
  if (!root) return undefined;
  // neighborhoods: an object keyed by id, or a list with ids
  const hv = pick(root, 'neighborhoods', 'neighbourhoods', 'hoods', 'districts', 'areas', 'zones');
  const hoodList: [string, Obj][] = Array.isArray(hv)
    ? hv.filter(isObj).map((h, i) => [String(pick(h, 'id', 'key', 'letter', 'code') ?? String.fromCharCode(65 + i)), h])
    : isObj(hv) ? Object.entries(hv).filter((e): e is [string, Obj] => isObj(e[1])) : [];
  const rooms: RawRoom[] = [];
  const corridors: RawData['corridors'] = [];
  const toRoom = (r: Obj, hood?: string): RawRoom | undefined => {
    const rect = Array.isArray(r.rect) ? r.rect.map(num) : [];
    const x = num(r.x) ?? rect[0], y = num(r.y) ?? rect[1], w = num(pick(r, 'w', 'width')) ?? rect[2] ?? 1, h = num(pick(r, 'h', 'height')) ?? rect[3] ?? 1;
    if (x == null || y == null) return undefined;
    const type = String(pick(r, 'type', 'kind', 'category') ?? 'filler').toLowerCase();
    const known = ['boss', 'safe', 'guild', 'wc', 'stairs', 'lair', 'feature', 'filler'];
    const alias: Record<string, string> = { saferoom: 'safe', bathroom: 'wc', restroom: 'wc', toilet: 'wc', stairwell: 'stairs', stair: 'stairs', hazard: 'lair', loot: 'feature', building: 'filler', house: 'filler' };
    return {
      hood: String(pick(r, 'hood', 'neighborhood', 'neighbourhood', 'district') ?? hood ?? 'X'),
      key: (pick(r, 'key', 'id', 'code') as string | undefined) || undefined,
      type: (known.includes(type) ? type : alias[type] ?? 'feature') as BoroughRoomType,
      x, y, w, h,
      door_corridor_square: pair(pick(r, 'door_corridor_square', 'door_square', 'door', 'entrance')),
      door_side: (pick(r, 'door_side', 'side') as RawRoom['door_side']) ?? undefined,
    };
  };
  const toCorr = (c: Obj, hood?: string): RawData['corridors'][number] | undefined => {
    const pts = pick(c, 'squares', 'points', 'cells', 'path', 'line');
    if (!Array.isArray(pts)) return undefined;
    const squares = pts.map(pair).filter((p): p is [number, number] => !!p);
    if (squares.length < 2) return undefined;
    const k = String(pick(c, 'kind', 'type') ?? 'hall').toLowerCase();
    return { hood: String(pick(c, 'hood', 'neighborhood', 'neighbourhood') ?? hood ?? 'X'), kind: (['hall', 'path', 'rail', 'culvert', 'bridge'].includes(k) ? k : k.includes('foot') || k.includes('trail') ? 'path' : k.includes('water') || k.includes('sewer') ? 'culvert' : 'hall') as RawData['corridors'][number]['kind'], squares };
  };
  for (const r of (Array.isArray(root.rooms) ? root.rooms : []) as unknown[]) if (isObj(r)) { const x = toRoom(r); if (x) rooms.push(x); }
  const corrVal = pick(root, 'corridors', 'paths', 'halls', 'streets', 'roads');
  for (const c of (Array.isArray(corrVal) ? corrVal : []) as unknown[]) if (isObj(c)) { const x = toCorr(c); if (x) corridors.push(x); }
  for (const [id, h] of hoodList) { // rooms and corridors listed inside each neighborhood
    if (Array.isArray(h.rooms)) for (const r of h.rooms) if (isObj(r)) { const x = toRoom(r, id); if (x) rooms.push(x); }
    const hc = pick(h, 'corridors', 'paths', 'halls', 'streets');
    if (Array.isArray(hc)) for (const c of hc) if (isObj(c)) { const x = toCorr(c, id); if (x) corridors.push(x); }
  }
  if (!rooms.length) return undefined;
  const hoods: RawData['neighborhoods'] = {};
  for (const [id, h] of hoodList) {
    const origin = pair(pick(h, 'origin', 'topLeft', 'top_left', 'position')) ?? (num(h.x) != null && num(h.y) != null ? [num(h.x)!, num(h.y)!] as [number, number] : undefined);
    if (!origin) continue;
    hoods[id] = { name: String(pick(h, 'name', 'title') ?? `Area ${id}`), kind: String(pick(h, 'kind', 'type', 'theme') ?? ''), origin, mob: pick(h, 'mob', 'mobs') as string | undefined, feel: pick(h, 'feel', 'description') as string | undefined, travel: pick(h, 'travel', 'crossing') as string | undefined };
  }
  const poiRaw = pick(root, 'points_of_interest', 'poi', 'locations', 'notes');
  const points: RawData['points_of_interest'] = {};
  if (isObj(poiRaw)) for (const [k, v] of Object.entries(poiRaw)) if (isObj(v)) points[k] = { name: String(v.name ?? k), type: String(v.type ?? ''), notes: String(pick(v, 'notes', 'text', 'description') ?? '') };
  if (Array.isArray(poiRaw)) for (const v of poiRaw) if (isObj(v) && pick(v, 'key', 'id')) points[String(pick(v, 'key', 'id'))] = { name: String(v.name ?? ''), type: String(v.type ?? ''), notes: String(pick(v, 'notes', 'text', 'description') ?? '') };
  const about = String(pick(root, 'about', 'description') ?? pick(isObj(raw) ? raw : {}, 'about') ?? '') || String(pick(root, 'title', 'name') ?? fileName.replace(/^.*\//, '').replace(/_?data\.json$|\.json$/i, '').replace(/_/g, ' '));
  return { about, neighborhoods: hoods, rooms, corridors, points_of_interest: points };
}

// True map size. Early imports added a spare row and column; the outer thoroughfares mark the real edge.
export function trueSize(b: Pick<Borough, 'cols' | 'rows' | 'bands'>) {
  const edge = b.bands.length ? Math.max(...b.bands) + 1 : 0;
  return edge && edge < b.cols && edge < b.rows ? { cols: edge, rows: edge } : { cols: b.cols, rows: b.rows };
}

// Show or hide one room on the players' map.
export function setRoomShow(b: Borough, r: BoroughRoom, show: RoomShow) {
  const id = roomId(r);
  b.revealed = b.revealed.filter(x => x !== id);
  b.hiddenRooms = b.hiddenRooms.filter(x => x !== id);
  b.plain = (b.plain ?? []).filter(x => x !== id);
  const byDefault = SHOWN_BY_DEFAULT.includes(r.type);
  if (show === 'plain') b.plain.push(id);
  else if (show === 'full' && !byDefault) b.revealed.push(id);
  else if (show === 'hidden' && byDefault) b.hiddenRooms.push(id);
}
export const setRoomShown = (b: Borough, r: BoroughRoom, show: boolean) => setRoomShow(b, r, show ? 'full' : 'hidden');
// Next state when clicking a room's reveal button: hidden -> as a building -> revealed -> hidden.
export const nextShow = (s: RoomShow): RoomShow => (s === 'hidden' ? 'plain' : s === 'plain' ? 'full' : 'hidden');
export const SHOW_ICON: Record<RoomShow, string> = { hidden: '🙈', plain: '🏠', full: '👁' };
export const SHOW_TIP: Record<RoomShow, string> = { hidden: 'Hidden from players', plain: 'Players see an ordinary building', full: 'Players see what it really is' };
