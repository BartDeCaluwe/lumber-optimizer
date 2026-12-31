import type { Product } from './catalogue';
import { compare, comparePrice, optimize, type Part, type Result, type Settings } from './optimizer';

export type Option = { label: string; result: Result };

/** The cheapest mix, plus one layout per plank cross-section. Reports after each layout. */
export function simulate(parts: Part[], products: Product[], s: Settings, report: (options: Option[], done: boolean) => void) {
  const mix = optimize(parts, products, s);
  const sizes = new Map<string, Product[]>();
  // Leave out stock far thicker than any part, such as beams for a thin project
  const maxThickness = 2 * Math.max(...parts.map(p => p.thickness)) + s.flatten;
  for (const p of [...products].sort((a, b) => a.thickness - b.thickness || a.width - b.width)) {
    if (p.thickness > maxThickness) continue;
    const label = `${p.thickness} × ${p.width}`;
    sizes.set(label, [...(sizes.get(label) ?? []), p]);
  }

  const options: Option[] = [];
  const publish = (done: boolean) => {
    const sorted = [...options].sort((a, b) => compare(a.result, b.result, s.kerf));
    // A single size that costs no more than the free mix is shown as is
    const single = sorted[0]?.result;
    const best = single && comparePrice(single, mix) <= 0 ? single : mix;
    report([{ label: 'Cheapest', result: best }, ...sorted], done);
  };
  publish(false);

  for (const [label, stock] of sizes) {
    const fits = parts.map(p => optimize([{ ...p, qty: 1 }], stock, s, 1).unplaced.length === 0);
    if (!fits.some(Boolean)) continue;
    const main = optimize(parts.filter((_, i) => fits[i]), stock, s);
    // Parts this size cannot make (too thick or long) come from the cheapest other stock
    const others = parts.filter((_, i) => !fits[i]);
    const rest = others.length ? optimize(others, products, s) : { boards: [], cost: 0, unplaced: [] };
    options.push({ label, result: {
      boards: [...main.boards, ...rest.boards], cost: main.cost + rest.cost, unplaced: [...main.unplaced, ...rest.unplaced],
    } });
    publish(false);
  }
  publish(true);
}
