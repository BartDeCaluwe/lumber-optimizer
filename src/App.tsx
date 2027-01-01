import { useEffect, useState, useRef } from 'react';
import { shopOf, catalogue } from './catalogue';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Table, TableCell, TableHead, TableRow } from '@/components/ui/table';
import { cn } from '@/lib/utils';
import type { Option } from './simulate';
import Preview, { type Body } from './Preview';
import { readStep } from './step';
import type { Part, Result, Settings } from './optimizer';

const sample = {
  skipShops: [] as string[],
  species: 'walnut',
  parts: [] as Part[],
  settings: { kerf: 3, trim: 20, joint: 3, flatten: 2, maxLength: 2000, shopMargin: 10, roughPlaning: 5, roughEdge: 5, layerMargin: 5 } as Settings,
};
const load = (): typeof sample => {
  try { const saved = JSON.parse(localStorage.getItem('cut-planner')!);
    return { ...sample, ...saved, parts: [], settings: { ...sample.settings, ...saved?.settings } }; } catch { return sample; }
};
const labels = { kerf: 'Saw kerf', trim: 'Trim per board end', joint: 'Extra width per glued strip', flatten: 'Flattening allowance', maxLength: 'Max length for transport (0 = no limit)', shopMargin: 'Allowance at each shop-cut end', roughPlaning: 'Rough wood: lost to planing', roughEdge: 'Rough wood: lost to jointing edges', layerMargin: 'Laminated layers: extra length and width' };
const VAT_RATE = 0.21;
const euro = (n: number) => n.toLocaleString('nl-BE', { style: 'currency', currency: 'EUR' });
const euroExcludingVat = (n: number) => euro(n / (1 + VAT_RATE));

export default function App() {
  const [state, setState] = useState(load);
  // Options belong to the input they were computed for, so edits hide stale ones
  const [simulation, setSimulation] = useState<{ input: typeof state; options: Option[] }>();
  const [tab, setTab] = useState('');
  const [expanded, setExpanded] = useState<string[]>([]);
  const worker = useRef<Worker | null>(null);
  const [busy, setBusy] = useState(false);
  const { parts, settings } = state;
  useEffect(() => {
    try { localStorage.setItem('cut-planner', JSON.stringify({ ...state, parts: [] })); } catch { /* storage unavailable */ }
  }, [state]);

  const edit = (i: number, patch: Partial<Part>) =>
    setState({ ...state, parts: parts.map((p, j) => j === i ? { ...p, ...patch } : p) });
  // Lengths of the sections the shop hands over, in order along the plank
  const sections = (b: Result['boards'][number]) => [...b.cuts, b.length].map((end, i) => end - (i ? b.cuts[i - 1] + settings.kerf : 0));
  const valid = parts.length > 0 && parts.every(p => p.length > 0 && p.width > 0 && p.thickness > 0 && p.qty > 0 && (p.layers ?? 1) > 0);

  const [error, setError] = useState('');
  const [bodies, setBodies] = useState<Body[]>([]);
  const [selected, setSelected] = useState<number>();
  // Ids stay unique across imports
  const nextBody = useRef(0);
  const importStep = async (files: File[]) => {
    setError('');
    for (const file of files) {
      try {
        const imported = await readStep(file);
        const first = nextBody.current;
        nextBody.current += imported.bodies.length;
        const stem = file.name.replace(/\.(step|stp)$/i, '');
        const added = imported.parts.map((p, i) => ({ ...p, name: `${stem} ${i + 1}`, file: file.name, body: first + i }));
        const meshes = imported.bodies.map((b, i) => ({ ...b, id: first + i, file: file.name }));
        // A file with the same name replaces its earlier import
        setBodies(old => [...old.filter(b => b.file !== file.name), ...meshes]);
        setState(s => ({ ...s, parts: [
          ...s.parts.filter(p => p.file !== file.name),
          ...added,
        ] }));
      } catch (e) {
        setError(old => `${old} Could not read ${file.name}: ${e instanceof Error ? e.message : e}`);
      }
    }
  };
  const files = [...new Set(parts.flatMap(p => p.file ? [p.file] : []))];
  const removeFile = (file: string) => {
    setState({ ...state, parts: parts.filter(p => p.file !== file) });
    setBodies(bodies.filter(b => b.file !== file));
    setSelected(undefined);
  };

  const run = (nextState = state) => {
    worker.current?.terminate();
    const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    worker.current = w;
    setBusy(true);
    setTab('');
    setSimulation({ input: nextState, options: [] });
    w.onmessage = e => {
      setSimulation({ input: nextState, options: e.data.options });
      if (e.data.done) { setBusy(false); w.terminate(); }
    };
    w.onerror = () => { setBusy(false); setError('The calculation failed. See the browser console.'); };
    w.postMessage(nextState);
  };

  const current = simulation?.input === state;
  const options = current ? simulation.options : [];
  const active = options.find(o => o.key === tab) ?? options[0];
  const result = active?.result;
  const running = busy && current;

  const longest = Math.max(1, ...(result?.boards.map(b => b.length) ?? []));
  const list = new Map<string, { n: number; price: number; url: string; assumed?: boolean }>();
  result?.boards.forEach(b => {
    const k = `${b.product.thickness} × ${b.product.width} × ${b.length} mm`;
    const row = list.get(k) ?? { n: 0, price: b.price, url: b.product.url, assumed: b.product.assumedLengths };
    row.n++; list.set(k, row);
  });

  const addPart = () => setState({ ...state, parts: [...parts, { name: 'Part', length: 500, width: 100, thickness: 22, qty: 1 }] });
  const species = [...new Set(catalogue.map(p => p.species))];
  const allShops = (wood: string) => [...new Set(catalogue.filter(p => p.species === wood).map(shopOf))];
  const shopsFor = (st: typeof state) => allShops(st.species).filter(s => !st.skipShops.includes(s));
  // Results grouped per shop, the shop with the cheapest layout first
  const groups = [...new Set(options.map(o => o.shop))].map(shop => ({ shop, rows: options.filter(o => o.shop === shop) }));
  const switchSpecies = (nextSpecies: string) => {
    if (nextSpecies === state.species) return;
    const nextState = { ...state, species: nextSpecies };
    setState(nextState);
    if (valid && shopsFor(nextState).length) run(nextState);
  };
  const toggleShop = (shop: string) => {
    const skip = state.skipShops;
    const nextState = { ...state, skipShops: skip.includes(shop) ? skip.filter(s => s !== shop) : [...skip, shop] };
    setState(nextState);
    if (valid && shopsFor(nextState).length) run(nextState);
  };

  return <main className={cn('mx-auto max-w-7xl p-4 md:p-6', state.species)}>
    <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-2xl font-semibold tracking-tight">Cut planner</h1>
      <div className="flex rounded-lg bg-muted p-1 print:hidden" role="group" aria-label="Wood">
        {species.map(s => <Button key={s} size="sm" variant={s === state.species ? 'default' : 'ghost'} aria-pressed={s === state.species}
          className="capitalize" onClick={() => switchSpecies(s)}>{s}</Button>)}
      </div>
    </header>

    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_18rem] print:hidden">
      <div className="grid min-w-0 grid-cols-1 gap-4">
        <Card onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); importStep(Array.from(e.dataTransfer.files)); }}>
          <CardHeader>
            <CardTitle>Model</CardTitle>
            <label className="cursor-pointer rounded-md border border-input px-3 py-1.5 font-medium hover:bg-muted focus-within:ring-2 focus-within:ring-ring">
              Add STEP files
              <input type="file" multiple accept=".step,.stp" className="sr-only" onChange={e => { importStep(Array.from(e.target.files ?? [])); e.target.value = ''; }} />
            </label>
          </CardHeader>
          <CardContent>
            {error && <p role="alert" className="mb-2 text-destructive">{error}</p>}
            {files.length > 0 && <ul className="mb-2 flex flex-wrap gap-2">{files.map(file => <li key={file} className="flex items-center gap-1 rounded-md bg-muted pl-3">
              <span className="break-all">{file}</span>
              <Button variant="ghost" size="sm" aria-label={`Remove ${file}`} onClick={() => removeFile(file)}>✕</Button>
            </li>)}</ul>}
            {bodies.length > 0
              ? <div className="rounded-lg bg-muted"><Preview bodies={bodies} selected={selected} onSelect={setSelected} /></div>
              : <p className="rounded-lg border-2 border-dashed border-border py-12 text-center text-muted-foreground">Drop one or more STEP files here to fill the parts list</p>}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Parts</CardTitle><div className="flex gap-2">
            <Button variant="ghost" size="sm" onClick={() => { setState({ ...state, parts: [] }); setBodies([]); setSelected(undefined); }}>Clear all</Button>
            <Button variant="outline" size="sm" onClick={addPart}>Add part</Button>
          </div></CardHeader>
          <CardContent>
            <Table className="max-md:block">
              <thead className="max-md:hidden"><TableRow><TableHead>Name</TableHead><TableHead>Length</TableHead><TableHead>Width</TableHead><TableHead>Thickness</TableHead><TableHead>Qty</TableHead><TableHead>Layers</TableHead><TableHead /></TableRow></thead>
              <tbody className="max-md:block">{parts.map((p, i) => <TableRow key={i} className={cn('max-md:grid max-md:grid-cols-4 max-md:py-2', selected !== undefined && bodies.length > 0 && p.body === selected && 'bg-primary/15')}
                onClick={() => setSelected(p.body)} onFocus={() => setSelected(p.body)}>
                <TableCell className="max-md:col-span-4"><Input className="md:min-w-36" aria-label="Name" value={p.name} onChange={e => edit(i, { name: e.target.value })} />
                  {p.note && <small className="text-muted-foreground">{p.note}</small>}</TableCell>
                {(['length', 'width', 'thickness', 'qty'] as const).map(f => <TableCell key={f}>
                  <span className="block text-xs capitalize text-muted-foreground md:hidden" aria-hidden="true">{f === 'thickness' ? 'Thick' : f}</span>
                  <Input className="tabular-nums max-md:px-2 md:w-20" aria-label={f} type="number" min="1" value={p[f] || ''} onChange={e => edit(i, { [f]: Math.floor(+e.target.value) })} /></TableCell>)}
                <TableCell>
                  <span className="block text-xs text-muted-foreground md:hidden" aria-hidden="true">Layers</span>
                  <Input className="tabular-nums max-md:px-2 md:w-20" aria-label="Layers" type="number" min="1" value={p.layers === 0 ? '' : p.layers ?? 1}
                    onChange={e => edit(i, { layers: Math.floor(+e.target.value) })} />
                </TableCell>
                <TableCell className="whitespace-nowrap max-md:col-span-3 max-md:text-right">
                  <Button variant="ghost" size="sm" title="Swap length and width (rotates the grain)" aria-label={`Swap length and width of ${p.name}`}
                    onClick={() => edit(i, { length: p.width, width: p.length })}>⇄ Swap</Button>
                  <Button variant="ghost" size="sm" onClick={() => setState({ ...state, parts: parts.filter((_, j) => j !== i) })}>Remove</Button>
                </TableCell>
              </TableRow>)}</tbody>
            </Table>
            <p className="mt-2 text-muted-foreground">Sizes in mm. Length runs along the grain.</p>
          </CardContent>
        </Card>
      </div>

      <Card className="lg:sticky lg:top-4">
        <CardHeader><CardTitle>Cutting settings</CardTitle></CardHeader>
        <CardContent className="grid gap-3">
          {(Object.keys(labels) as (keyof Settings)[]).map(k => <label key={k} className="grid gap-1">{labels[k]} (mm)
            <Input type="number" min="0" value={settings[k]} onChange={e => setState({ ...state, settings: { ...settings, [k]: Math.max(0, +e.target.value) } })} /></label>)}
          <fieldset className="grid gap-1">
            <legend className="mb-1 font-medium">Shops</legend>
            {allShops(state.species).map(shop => <label key={shop} className="flex items-center gap-2">
              <input type="checkbox" className="accent-primary" checked={!state.skipShops.includes(shop)} onChange={() => toggleShop(shop)} />{shop}</label>)}
          </fieldset>
          <Button size="lg" disabled={!valid || running || shopsFor(state).length === 0} onClick={() => run()}>{running ? 'Comparing sizes…' : 'Find cheapest boards'}</Button>
        </CardContent>
      </Card>
    </div>

    {result && <div className="mt-4 grid grid-cols-1 gap-4">
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2 print:hidden">
        {groups.map(({ shop, rows }) => {
          const open = expanded.includes(shop);
          const shown = open ? rows : rows.filter((o, i) => i < 3 || o === active);
          return <Card key={shop}>
            <CardHeader><CardTitle>{shop}</CardTitle></CardHeader>
            <CardContent className="grid gap-1">
              {shown.map(o => {
                const extra = o.result.cost - options[0].result.cost;
                return <button key={o.key} type="button" aria-pressed={o === active} onClick={() => setTab(o.key)}
                  className={cn('flex cursor-pointer items-center gap-3 rounded-md border border-transparent px-3 py-2 text-left tabular-nums hover:bg-muted', o === active && 'border-primary bg-primary/10')}>
                  <span className="mr-auto">{o.label}{o.result.unplaced.length > 0 && <span className="text-destructive"> (incomplete)</span>}</span>
                  <span className="font-medium">{euro(o.result.cost)}</span>
                  <span className="w-20 text-right text-muted-foreground">{o === options[0] ? 'cheapest' : `${extra >= 0 ? '+' : '−'}${euro(Math.abs(extra))}`}</span>
                </button>;
              })}
              {rows.length > 3 && <Button variant="ghost" size="sm" onClick={() => setExpanded(open ? expanded.filter(s => s !== shop) : [...expanded, shop])}>
                {open ? 'Show fewer' : `Show ${rows.length - shown.length} more`}
              </Button>}
            </CardContent>
          </Card>;
        })}
      </div>
      {running && <p className="text-muted-foreground print:hidden">Comparing sizes…</p>}
      {result.unplaced.length > 0 && <p role="alert" className="print-fragment rounded-lg border border-destructive p-3 text-destructive">No stock or transport length fits: {result.unplaced.join(', ')}</p>}
      <Card key={active.key} className="print-fragment">
        <CardHeader>
          <CardTitle>Buy {result.boards.length} boards for {euro(result.cost)} ({euroExcludingVat(result.cost)} excl. VAT)</CardTitle>
          <Button variant="outline" size="sm" className="print:hidden" onClick={() => window.print()}>Print cut list</Button>
        </CardHeader>
        <CardContent>
          <p className="mb-2 hidden print:block">{state.species}, {active.shop}, {active.label}, {new Date().toLocaleDateString('nl-BE')}. All sizes in mm. Saw kerf {settings.kerf}, trim {settings.trim} per board end.</p>
          <ul className="grid gap-1">{[...list].map(([k, r]) => <li key={k} className="print-fragment flex flex-wrap items-center gap-2">
            <input type="checkbox" aria-label="Bought" className="accent-primary" />
            {r.n} × <a className="underline underline-offset-2" href={r.url} target="_blank" rel="noreferrer">{k}</a>
            <span className="ml-auto tabular-nums">{euro(r.n * r.price)} ({euroExcludingVat(r.n * r.price)} excl. VAT)</span>
            {r.assumed && <span className="text-destructive">length not checked</span>}
          </li>)}</ul>
        </CardContent>
      </Card>

      {result.boards.some(b => b.cuts.length > 0) && <Card className="print-fragment">
        <CardHeader><CardTitle>Ask the shop to cut</CardTitle></CardHeader>
        <CardContent>
          <ul className="grid gap-1 tabular-nums">{result.boards.map((b, i) => b.cuts.length > 0 &&
            <li key={i} className="print-fragment">Board {i + 1} ({b.product.thickness} × {b.product.width} × {b.length}): {sections(b).slice(0, -1).join(' + ')} mm, rest about {sections(b).at(-1)} mm</li>)}</ul>
          <p className="mt-2 text-muted-foreground">Cut in this order from the same end of the plank. The rest is whatever remains.</p>
        </CardContent>
      </Card>}

      {result.boards.map((b, i) => <Card key={`${active.key}-${result.cost}-${i}`} className="print-fragment">
        <CardHeader><CardTitle>Board {i + 1}</CardTitle><span className="text-muted-foreground">{b.product.thickness} × {b.product.width} × {b.length} mm</span></CardHeader>
        <CardContent className="grid grid-cols-1 gap-3">
          <div className="overflow-x-auto"><div className="max-md:min-w-180 print:min-w-0">
          <svg className="block" style={{ width: `${b.length / longest * 100}%` }} viewBox={`0 0 ${b.length} ${b.product.width}`}>
            <rect className="fill-(--wood)" width={b.length} height={b.product.width} />
            {b.placed.map((p, j) => <g key={j}>
              <rect className="fill-(--piece) print:stroke-black" x={p.x} y={p.y} width={p.l} height={p.w}><title>{`${p.label}: ${p.l} × ${p.w}`}</title></rect>
              <text className="pointer-events-none fill-black" x={p.x + 10} y={p.y + p.w / 2} fontSize={Math.min(40, p.w * 0.6)} dominantBaseline="middle">{j + 1}. {p.label}</text>
            </g>)}
            {b.cuts.map(x => <line key={x} x1={x} x2={x} y1={0} y2={b.product.width} className="stroke-red-600" strokeWidth={3} strokeDasharray="6 4" vectorEffect="non-scaling-stroke" />)}
          </svg>
          </div></div>
          <Table>
            <thead><TableRow className="print-fragment"><TableHead>No.</TableHead><TableHead>Piece</TableHead><TableHead>Cut size</TableHead><TableHead>Thickness</TableHead><TableHead>Done</TableHead></TableRow></thead>
            <tbody>{b.placed.map((p, j) => <TableRow key={j} className="print-fragment">
              <TableCell>{j + 1}</TableCell><TableCell>{p.label}</TableCell><TableCell>{p.l} × {p.w}</TableCell><TableCell>{p.t}</TableCell>
              <TableCell><input type="checkbox" aria-label="Cut" className="accent-primary" /></TableCell>
            </TableRow>)}</tbody>
          </Table>
        </CardContent>
      </Card>)}
    </div>}
  </main>;
}
