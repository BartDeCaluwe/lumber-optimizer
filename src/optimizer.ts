import type { Product } from './catalogue';
export type Part = { name: string; length: number; width: number; thickness: number; qty: number; note?: string; body?: number };
export type Settings = { kerf: number; trim: number; joint: number; flatten: number; maxLength: number; shopMargin: number };
export type Piece = { label: string; l: number; w: number; minT: number; t: number };
export type Stock = { product: Product; length: number; price: number };
export type Board = Stock & { placed: (Piece & { x: number; y: number })[]; cuts: number[] };
export type Result = { boards: Board[]; cost: number; unplaced: string[] };
type Rect = { x: number; y: number; l: number; w: number };
// cursor: where the next transport section starts on a plank that must be crosscut
type Open = Board & { free: Rect[]; cursor: number };
const limit = (s: Settings) => s.maxLength || Infinity; // 0 = no limit
// The shop is only asked for multiples of 5 mm
const down5 = (n: number) => Math.floor(n / 5) * 5;
const up5 = (n: number) => Math.ceil(n / 5) * 5;

const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];

function toPieces(parts: Part[], stock: Stock[], s: Settings): Piece[] {
  return parts.flatMap(p => Array.from({ length: p.qty }, (_, i) => {
    const label = p.qty > 1 ? `${p.name} ${i + 1}` : p.name;
    const widths = stock.filter(b => b.product.thickness >= p.thickness).map(b => b.product.width);
    const target = widths.length ? pick(widths) : Infinity;
    if (p.width <= target) return [{ label, l: p.length, w: p.width, minT: p.thickness, t: p.thickness }];
    // Glued panel: split into strips, with spare for jointing and flattening
    const n = Math.ceil(p.width / (target - s.joint));
    const w = Math.ceil(p.width / n) + s.joint;
    return Array.from({ length: n }, (_, j) =>
      ({ label: `${label} (${j + 1}/${n})`, l: p.length, w, minT: p.thickness + s.flatten, t: p.thickness }));
  }).flat());
}

const open = (b: Stock, s: Settings): Open => {
  const whole = b.length <= limit(s);
  return { ...b, placed: [], cuts: [], cursor: whole ? b.length : 0,
    free: whole ? [{ x: s.trim, y: 0, l: b.length - 2 * s.trim, w: b.product.width }] : [] };
};

// Reserve a new transport section on a long plank, big enough for this piece
function section(b: Open, p: Piece, s: Settings, lengths: number[]): boolean {
  const rem = b.length - b.cursor;
  if (rem <= 0 || p.w > b.product.width) return false;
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
  b.free.push({ x, y: 0, l, w: b.product.width });
  b.cursor += len + s.kerf;
  return true;
}

function place(boards: Open[], p: Piece, s: Settings, ripFirst: boolean, lengths: number[]): boolean {
  const k = s.kerf;
  const find = () => {
    let best: { b: Open; r: Rect; score: number } | undefined;
    for (const b of boards) {
      if (b.product.thickness < p.minT) continue;
      for (const r of b.free) {
        if (p.l > r.l || p.w > r.w) continue;
        const score = (r.w - p.w) * 10000 + (r.l - p.l);
        if (!best || score < best.score) best = { b, r, score };
      }
    }
    return best;
  };
  let best = find();
  if (!best && boards.some(b => b.product.thickness >= p.minT && section(b, p, s, lengths))) best = find();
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
  const noise = Math.random() * 0.6;
  const key = pick([(p: Piece) => p.l * p.w, (p: Piece) => p.l, (p: Piece) => p.w]);
  const order = pieces.map(p => ({ p, k: key(p) * (1 + Math.random() * noise) }))
    .sort((a, b) => b.p.minT - a.p.minT || b.k - a.k);
  const ripFirst = Math.random() < 0.5;
  const mode = pick(['price', 'area', 'random']);
  const boards: Open[] = [], unplaced: string[] = [];
  const lengths = pieces.map(p => p.l);
  const value = (b: Stock) => mode === 'area' ? b.price / (b.length * b.product.width) : b.price;
  for (const { p } of order) {
    if (place(boards, p, s, ripFirst, lengths)) continue;
    const fits = stock.filter(b => b.product.thickness >= p.minT &&
      b.product.width >= p.w && b.length - 2 * s.trim >= p.l &&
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

export function optimize(parts: Part[], products: Product[], s: Settings, ms = 1500): Result {
  const stock = products.flatMap(product => product.lengths.map(l => ({ product, ...l })));
  const end = Date.now() + ms;
  let best: Result | undefined;
  const score = (r: Result) => r.cost + 0.001 * r.boards.reduce((n, b) => n + b.cuts.length, 0);
  do {
    const r = attempt(toPieces(parts, stock, s), stock, s);
    if (!best || r.unplaced.length < best.unplaced.length ||
      (r.unplaced.length === best.unplaced.length && score(r) < score(best) - 0.0001)) best = r;
  } while (Date.now() < end);
  return best;
}
