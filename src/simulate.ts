import { shopOf, type Product } from './catalogue';
import { compare, comparePrice, optimize, thick, type Part, type Result, type Settings } from './optimizer';

export type Option = { key: string; shop: string; label: string; result: Result };

/** Per shop: one layout per plank cross-section, plus a mix of sizes if that is cheaper. */
export function simulate(parts: Part[], products: Product[], s: Settings, report: (options: Option[], done: boolean) => void) {
  // Leave out stock far thicker than any part, such as beams for a thin project
  const maxThickness = 2 * Math.max(...parts.map(p => p.thickness)) + s.flatten;
  const shops = [...new Set(products.map(shopOf))].map(shop => {
    const stock = products.filter(p => shopOf(p) === shop);
    return { shop, stock, mix: optimize(parts, stock, s), singles: [] as Option[] };
  });
  const option = (shop: string, label: string, result: Result): Option => ({ key: `${shop} ${label}`, shop, label, result });

  const publish = (done: boolean) => {
    const options = shops.flatMap(({ shop, mix, singles }) =>
      singles.some(o => comparePrice(o.result, mix) <= 0) ? singles : [...singles, option(shop, 'Mixed sizes', mix)]);
    report(options.sort((a, b) => compare(a.result, b.result, s.kerf)), done);
  };
  publish(false);

  for (const { shop, stock, singles } of shops) {
    const sizes = new Map<string, Product[]>();
    for (const p of [...stock].sort((a, b) => a.thickness - b.thickness || a.width - b.width)) {
      if (thick(p, s) > maxThickness) continue;
      const label = `${p.thickness} × ${p.width}${p.rough ? ' rough' : ''}`;
      sizes.set(label, [...(sizes.get(label) ?? []), p]);
    }
    for (const [label, size] of sizes) {
      const fits = parts.map(p => optimize([{ ...p, qty: 1 }], size, s, 1).unplaced.length === 0);
      if (!fits.some(Boolean)) continue;
      const main = optimize(parts.filter((_, i) => fits[i]), size, s);
      // Parts this size cannot make (too thick or long) come from other stock of the same shop
      const others = parts.filter((_, i) => !fits[i]);
      const rest = others.length ? optimize(others, stock, s) : { boards: [], cost: 0, unplaced: [] };
      singles.push(option(shop, label, {
        boards: [...main.boards, ...rest.boards], cost: main.cost + rest.cost, unplaced: [...main.unplaced, ...rest.unplaced],
      }));
      publish(false);
    }
  }
  publish(true);
}
