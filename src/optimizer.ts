import type { Product } from './catalogue';
export type Part = { name: string; length: number; width: number; thickness: number; qty: number; note?: string; body?: number; file?: string; layers?: number };
export type Settings = { kerf: number; trim: number; joint: number; flatten: number; maxLength: number; shopMargin: number; roughPlaning: number; roughEdge: number; layerMargin: number };
export type Piece = { label: string; l: number; w: number; minT: number; t: number };
export type Stock = { product: Product; length: number; price: number };
export type Board = Stock & { placed: (Piece & { x: number; y: number })[]; cuts: number[] };
export type Result = { boards: Board[]; cost: number; unplaced: string[] };
type Rect = { x: number; y: number; l: number; w: number };
// cursor: where the next transport section starts on a plank that must be crosscut
type Open = Board & { free: Rect[]; cursor: number };
const limit = (s: Settings) => s.maxLength || Infinity; // 0 = no limit
// What is left of a rough board after planing and jointing
export const thick = (p: Product, s: Settings) => p.thickness - (p.rough ? s.roughPlaning : 0);
const wide = (p: Product, s: Settings) => p.width - (p.rough ? s.roughEdge : 0);
// The shop is only asked for multiples of 5 mm
const down5 = (n: number) => Math.floor(n / 5) * 5;
const up5 = (n: number) => Math.ceil(n / 5) * 5;

// Seeded generator (mulberry32): same input, same layouts
let seed = 1;
function random() {
  let t = (seed = (seed + 0x6d2b79f5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const pick = <T,>(a: T[]) => a[Math.floor(random() * a.length)];

function toPieces(parts: Part[], stock: Stock[], s: Settings): Piece[] {
  return parts.flatMap(p => Array.from({ length: p.qty }, (_, i) => {
    const name = p.qty > 1 ? `${p.name} ${i + 1}` : p.name;
    // A laminated part is cut as thinner layers, oversized so they can be trimmed after gluing
    const layers = p.layers ?? 1;
    const extra = layers > 1 ? s.layerMargin : 0;
    const length = p.length + extra, width = p.width + extra, t = p.thickness / layers;
    const glued = (p.thickness + s.flatten) / layers; // stock needed when faces get flattened after glue-up
    return Array.from({ length: layers }, (_, layer) => {
      const label = layers > 1 ? `${name} layer ${layer + 1}/${layers}` : name;
      const widths = stock.filter(b => thick(b.product, s) >= t).map(b => wide(b.product, s));
      const target = widths.length ? pick(widths) : Infinity;
      if (width <= target) return [{ label, l: length, w: width, minT: layers > 1 ? glued : t, t }];
      // Glued panel: split into strips, with spare for jointing
      const n = Math.ceil(width / (target - s.joint));
      const w = Math.ceil(width / n) + s.joint;
      return Array.from({ length: n }, (_, j) => ({ label: `${label} (${j + 1}/${n})`, l: length, w, minT: glued, t }));
    }).flat();
  }).flat());
}

const open = (b: Stock, s: Settings): Open => {
  const whole = b.length <= limit(s);
  return { ...b, placed: [], cuts: [], cursor: whole ? b.length : 0,
    free: whole ? [{ x: s.trim, y: 0, l: b.length - 2 * s.trim, w: wide(b.product, s) }] : [] };
};

// Reserve a new transport section on a long plank, big enough for this piece
function section(b: Open, p: Piece, s: Settings, lengths: number[]): boolean {
  const rem = b.length - b.cursor;
  if (rem <= 0 || p.w > wide(b.product, s)) return false;
  const lead = b.cursor === 0 ? s.trim : Math.max(s.shopMargin, s.trim - b.cursor);
  const last = rem <= limit(s); // the rest of the plank needs no further cut
  let len = rem;
  if (!last) {
    const min = up5(lead + p.l + s.shopMargin), max = down5(limit(s));
    if (min > max) return false;
    // Vary where the shop cuts, so different combinations get tried
    len = Math.min(max, pick([max, min, up5(min + s.kerf + pick(lengths))]));
  }
  const x = b.cursor + lead;
  const l = Math.min(b.cursor + len - (last ? 0 : s.shopMargin), b.length - s.trim) - x;
  if (p.l > l) return false;
  if (!last) b.cuts.push(b.cursor + len);
  b.free.push({ x, y: 0, l, w: wide(b.product, s) });
  b.cursor += len + s.kerf;
  return true;
}

function place(boards: Open[], p: Piece, s: Settings, ripFirst: boolean, lengths: number[]): boolean {
  const k = s.kerf;
  const find = () => {
    let best: { b: Open; r: Rect; score: number } | undefined;
    for (const b of boards) {
      if (thick(b.product, s) < p.minT) continue;
      for (const r of b.free) {
        if (p.l > r.l || p.w > r.w) continue;
        const score = (r.w - p.w) * 10000 + (r.l - p.l);
        if (!best || score < best.score) best = { b, r, score };
      }
    }
    return best;
  };
  let best = find();
  if (!best && boards.some(b => thick(b.product, s) >= p.minT && section(b, p, s, lengths))) best = find();
  if (!best) return false;
  const { b, r } = best;
  b.placed.push({ ...p, x: r.x, y: r.y });
  b.free.splice(b.free.indexOf(r), 1);
  const right = { x: r.x + p.l + k, y: r.y, l: r.l - p.l - k, w: ripFirst ? p.w : r.w };
  const below = { x: r.x, y: r.y + p.w + k, l: ripFirst ? r.l : p.l, w: r.w - p.w - k };
  b.free.push(...[right, below].filter(f => f.l > 0 && f.w > 0));
  return true;
}

function attempt(pieces: Piece[], stock: Stock[], s: Settings): Result {
  const noise = random() * 0.6;
  const key = pick([(p: Piece) => p.l * p.w, (p: Piece) => p.l, (p: Piece) => p.w]);
  const order = pieces.map(p => ({ p, k: key(p) * (1 + random() * noise) }))
    .sort((a, b) => b.p.minT - a.p.minT || b.k - a.k);
  const ripFirst = random() < 0.5;
  const mode = pick(['price', 'area', 'random']);
  const boards: Open[] = [], unplaced: string[] = [];
  const lengths = pieces.map(p => p.l);
  const value = (b: Stock) => mode === 'area' ? b.price / (b.length * wide(b.product, s)) : b.price;
  for (const { p } of order) {
    if (place(boards, p, s, ripFirst, lengths)) continue;
    const fits = stock.filter(b => thick(b.product, s) >= p.minT &&
      wide(b.product, s) >= p.w && b.length - 2 * s.trim >= p.l &&
      (b.length <= limit(s) || down5(limit(s)) - s.trim - s.shopMargin >= p.l));
    if (!fits.length) { unplaced.push(p.label); continue; }
    const choice = mode === 'random' ? pick(fits) : fits.reduce((a, b) => value(b) < value(a) ? b : a);
    boards.push(open(choice, s));
    place(boards.slice(-1), p, s, ripFirst, lengths);
  }
  // Swap each board for the cheapest one that still holds its pieces
  const done = boards.map(board => {
    const cheaper = stock.filter(b => b.price < board.price).sort((a, b) => a.price - b.price);
    for (const c of cheaper) {
      const trial = [open(c, s)];
      if (board.placed.every(p => place(trial, p, s, ripFirst, lengths))) return trial[0];
    }
    return board;
  });
  // The leftover end has to fit in the car too
  for (const b of done) {
    for (let c = b.cursor; b.length - c > limit(s) && down5(limit(s)) > 0; c += down5(limit(s)) + s.kerf) b.cuts.push(c + down5(limit(s)));
  }
  return { boards: done, unplaced, cost: done.reduce((t, b) => t + b.price, 0) };
}

// Longest full-width piece left over, between shop cuts
const offcut = (r: Result, kerf: number) => Math.max(0, ...r.boards.flatMap(b =>
  [...b.cuts, b.length].map((end, i) => {
    const start = i ? b.cuts[i - 1] + kerf : 0;
    const used = b.placed.filter(p => p.x >= start && p.x < end).map(p => p.x + p.l + kerf);
    return end - Math.max(start, ...used);
  })));

export const comparePrice = (a: Result, b: Result) =>
  a.unplaced.length - b.unplaced.length || (Math.abs(a.cost - b.cost) > 0.001 ? a.cost - b.cost : 0);
const cutCount = (r: Result) => r.boards.reduce((n, b) => n + b.cuts.length, 0);
/** Negative if a is better: price, then fewer shop cuts, then the longer offcut. */
export const compare = (a: Result, b: Result, kerf: number) =>
  comparePrice(a, b) || cutCount(a) - cutCount(b) || offcut(b, kerf) - offcut(a, kerf);

export function optimize(parts: Part[], products: Product[], s: Settings, attempts?: number): Result {
  const stock = products.flatMap(product => product.lengths.map(l => ({ product, ...l })));
  // A fixed count, not a time limit; bigger projects get fewer so they stay quick
  const count = parts.reduce((n, p) => n + p.qty, 0);
  const total = attempts ?? Math.max(500, Math.min(20000, Math.round(200000 / count)));
  seed = 1;
  let best = attempt(toPieces(parts, stock, s), stock, s);
  for (let i = 1; i < total; i++) {
    const r = attempt(toPieces(parts, stock, s), stock, s);
    if (compare(r, best, s.kerf) < 0) best = r;
  }
  return best;
}
