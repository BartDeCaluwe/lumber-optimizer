type V = [number, number, number];
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V): V => { const l = Math.hypot(...a); return [a[0] / l, a[1] / l, a[2] / l]; };
const span = (pts: V[], d: V) => {
  let lo = Infinity, hi = -Infinity;
  for (const p of pts) { const t = dot(p, d); if (t < lo) lo = t; if (t > hi) hi = t; }
  return hi - lo;
};

/** Smallest box around a mesh, trying axes that lie on its larger flat faces. */
export function measure(pos: ArrayLike<number>, idx: ArrayLike<number>) {
  const pts: V[] = [];
  for (let i = 0; i < pos.length; i += 3) pts.push([pos[i], pos[i + 1], pos[i + 2]]);
  const faces = new Map<string, { n: V; area: number; edges: V[] }>();
  let volume = 0;
  for (let i = 0; i < idx.length; i += 3) {
    const [a, b, c] = [pts[idx[i]], pts[idx[i + 1]], pts[idx[i + 2]]];
    volume += dot(a, cross(b, c)) / 6;
    const x = cross(sub(b, a), sub(c, a)), area = Math.hypot(...x) / 2;
    if (area < 1e-6) continue;
    const n = unit(x), key = n.map(v => Math.abs(v).toFixed(3)).join();
    const f = faces.get(key) ?? { n, area: 0, edges: [] };
    f.area += area;
    f.edges.push(sub(b, a), sub(c, b), sub(a, c));
    faces.set(key, f);
  }
  let best = { dims: [0, 0, 0], box: Infinity };
  for (const f of [...faces.values()].sort((a, b) => b.area - a.area).slice(0, 12)) {
    const h = span(pts, f.n);
    for (const e of f.edges) {
      const c = cross(f.n, e);
      if (Math.hypot(...c) < 1e-6) continue;
      const v = unit(c), u = cross(v, f.n);
      const a = span(pts, u), b = span(pts, v), box = a * b * h;
      if (box < best.box - 1e-3) best = { dims: [a, b, h], box };
    }
  }
  const [length, width, thickness] = best.dims.map(d => Math.round(d * 10) / 10).sort((a, b) => b - a);
  return { length, width, thickness, fill: Math.abs(volume) / best.box };
}
