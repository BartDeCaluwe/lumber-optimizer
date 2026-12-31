import { useEffect, useState, useRef } from 'react';
import { catalogue } from './catalogue';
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
  species: 'walnut',
  parts: [
    { name: 'Top', length: 600, width: 400, thickness: 20, qty: 1 },
    { name: 'Leg', length: 500, width: 45, thickness: 45, qty: 4 },
    { name: 'Apron', length: 450, width: 70, thickness: 22, qty: 4 },
  ] as Part[],
  settings: { kerf: 3, trim: 20, joint: 3, flatten: 2, maxLength: 2000, shopMargin: 10 } as Settings,
};
const load = (): typeof sample => {
  try { const saved = JSON.parse(localStorage.getItem('cut-planner')!);
    return { ...sample, ...saved, settings: { ...sample.settings, ...saved?.settings } }; } catch { return sample; }
};
const labels = { kerf: 'Saw kerf', trim: 'Trim per board end', joint: 'Extra width per glued strip', flatten: 'Flattening allowance', maxLength: 'Max length for transport (0 = no limit)', shopMargin: 'Allowance at each shop-cut end' };
const VAT_RATE = 0.21;
const euro = (n: number) => n.toLocaleString('nl-BE', { style: 'currency', currency: 'EUR' });
const euroExcludingVat = (n: number) => euro(n / (1 + VAT_RATE));

export default function App() {
  const [state, setState] = useState(load);
  // Options belong to the input they were computed for, so edits hide stale ones
  const [simulation, setSimulation] = useState<{ input: typeof state; options: Option[] }>();
  const [tab, setTab] = useState('Cheapest');
  const worker = useRef<Worker>(null);
  const [busy, setBusy] = useState(false);
  const { parts, settings } = state;
  useEffect(() => {
    try { localStorage.setItem('cut-planner', JSON.stringify(state)); } catch { /* storage unavailable */ }
  }, [state]);

  const edit = (i: number, patch: Partial<Part>) =>
    setState({ ...state, parts: parts.map((p, j) => j === i ? { ...p, ...patch } : p) });
  // Lengths of the sections the shop hands over, in order along the plank
  const sections = (b: Result['boards'][number]) => [...b.cuts, b.length].map((end, i) => end - (i ? b.cuts[i - 1] + settings.kerf : 0));
  const valid = parts.length > 0 && parts.every(p => p.length > 0 && p.width > 0 && p.thickness > 0 && p.qty > 0);

  const [error, setError] = useState('');
  const [bodies, setBodies] = useState<Body[]>([]);
  const [selected, setSelected] = useState<number>();
  const importStep = async (file?: File) => {
    if (!file) return;
    setError('');
    try { const imported = await readStep(file); setState(s => ({ ...s, parts: imported.parts })); setBodies(imported.bodies); setSelected(undefined); }
    catch (e) { setError(`Could not read ${file.name}: ${e instanceof Error ? e.message : e}`); }
  };

  const run = (nextState = state) => {
    worker.current?.terminate();
    const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    worker.current = w;
    setBusy(true);
    setTab('Cheapest');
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
  const active = options.find(o => o.label === tab) ?? options[0];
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
  const switchSpecies = (nextSpecies: string) => {
    if (nextSpecies === state.species) return;
    const nextState = { ...state, species: nextSpecies };
    setState(nextState);
    if (valid) run(nextState);
  };

  return <main className={cn('mx-auto max-w-7xl p-4 md:p-6', state.species)}>
    <header className="mb-6 flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-2xl font-semibold tracking-tight">Cut planner</h1>
      <div className="flex rounded-lg bg-muted p-1 print:hidden" role="group" aria-label="Wood">
        {species.map(s => <Button key={s} size="sm" variant={s === state.species ? 'default' : 'ghost'} aria-pressed={s === state.species}
          className="capitalize" onClick={() => switchSpecies(s)}>{s}</Button>)}
      </div>
    </header>

    <div className="grid items-start gap-4 lg:grid-cols-[1fr_18rem] print:hidden">
      <div className="grid min-w-0 gap-4">
        <Card onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); importStep(e.dataTransfer.files[0]); }}>
          <CardHeader>
            <CardTitle>Model</CardTitle>
            <label className="cursor-pointer rounded-md border border-input px-3 py-1.5 font-medium hover:bg-muted focus-within:ring-2 focus-within:ring-ring">
              Import STEP
              <input type="file" accept=".step,.stp" className="sr-only" onChange={e => { importStep(e.target.files?.[0]); e.target.value = ''; }} />
            </label>
          </CardHeader>
          <CardContent>
            {error && <p role="alert" className="mb-2 text-destructive">{error}</p>}
            {bodies.length > 0
              ? <div className="rounded-lg bg-muted"><Preview bodies={bodies} selected={selected} onSelect={setSelected} /></div>
              : <p className="rounded-lg border-2 border-dashed border-border py-12 text-center text-muted-foreground">Drop a STEP file here to fill the parts list</p>}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Parts</CardTitle><Button variant="outline" size="sm" onClick={addPart}>Add part</Button></CardHeader>
          <CardContent>
            <Table>
              <thead><TableRow><TableHead>Name</TableHead><TableHead>Length</TableHead><TableHead>Width</TableHead><TableHead>Thickness</TableHead><TableHead>Qty</TableHead><TableHead /></TableRow></thead>
              <tbody>{parts.map((p, i) => <TableRow key={i} className={cn(selected !== undefined && bodies.length > 0 && p.body === selected && 'bg-primary/15')}
                onClick={() => setSelected(p.body)} onFocus={() => setSelected(p.body)}>
                <TableCell><Input className="min-w-36" aria-label="Name" value={p.name} onChange={e => edit(i, { name: e.target.value })} />
                  {p.note && <small className="text-muted-foreground">{p.note}</small>}</TableCell>
                {(['length', 'width', 'thickness', 'qty'] as const).map(f => <TableCell key={f}>
                  <Input className="w-20 tabular-nums" aria-label={f} type="number" min="1" value={p[f] || ''} onChange={e => edit(i, { [f]: Math.floor(+e.target.value) })} /></TableCell>)}
                <TableCell className="whitespace-nowrap">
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
          <Button size="lg" disabled={!valid || running} onClick={() => run()}>{running ? 'Comparing sizes…' : 'Find cheapest boards'}</Button>
        </CardContent>
      </Card>
    </div>

    {result && <div className="mt-4 grid gap-4">
      <div className="flex flex-wrap gap-1 rounded-lg bg-muted p-1 print:hidden" role="tablist" aria-label="Layout options">
        {options.map(o => <Button key={o.label} role="tab" size="sm" aria-selected={o === active}
          variant={o === active ? 'default' : 'ghost'} onClick={() => setTab(o.label)}>
          {o.label} · {euro(o.result.cost)}{o.result.unplaced.length > 0 && ' (incomplete)'}
        </Button>)}
        {running && <span className="self-center px-3 text-muted-foreground">Comparing sizes…</span>}
      </div>
      {result.unplaced.length > 0 && <p role="alert" className="print-fragment rounded-lg border border-destructive p-3 text-destructive">No stock or transport length fits: {result.unplaced.join(', ')}</p>}
      <Card key={active.label} className="print-fragment">
        <CardHeader>
          <CardTitle>Buy {result.boards.length} boards for {euro(result.cost)} ({euroExcludingVat(result.cost)} excl. VAT)</CardTitle>
          <Button variant="outline" size="sm" className="print:hidden" onClick={() => window.print()}>Print cut list</Button>
        </CardHeader>
        <CardContent>
          <p className="mb-2 hidden print:block">{state.species}, {active.label}, {new Date().toLocaleDateString('nl-BE')}. All sizes in mm. Saw kerf {settings.kerf}, trim {settings.trim} per board end.</p>
          <ul className="grid gap-1">{[...list].map(([k, r]) => <li key={k} className="print-fragment flex items-center gap-2">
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

      {result.boards.map((b, i) => <Card key={`${active.label}-${result.cost}-${i}`} className="print-fragment">
        <CardHeader><CardTitle>Board {i + 1}</CardTitle><span className="text-muted-foreground">{b.product.thickness} × {b.product.width} × {b.length} mm</span></CardHeader>
        <CardContent className="grid gap-3">
          <svg className="block" style={{ width: `${b.length / longest * 100}%` }} viewBox={`0 0 ${b.length} ${b.product.width}`}>
            <rect className="fill-(--wood)" width={b.length} height={b.product.width} />
            {b.placed.map((p, j) => <g key={j}>
              <rect className="fill-(--piece) print:stroke-black" x={p.x} y={p.y} width={p.l} height={p.w}><title>{`${p.label}: ${p.l} × ${p.w}`}</title></rect>
              <text className="pointer-events-none fill-black" x={p.x + 10} y={p.y + p.w / 2} fontSize={Math.min(40, p.w * 0.6)} dominantBaseline="middle">{j + 1}. {p.label}</text>
            </g>)}
            {b.cuts.map(x => <line key={x} x1={x} x2={x} y1={0} y2={b.product.width} className="stroke-red-600" strokeWidth={3} strokeDasharray="6 4" vectorEffect="non-scaling-stroke" />)}
          </svg>
          <Table>
            <thead><TableRow className="print-fragment"><TableHead>No.</TableHead><TableHead>Piece</TableHead><TableHead>Cut length × width</TableHead><TableHead>Finished thickness</TableHead><TableHead>Done</TableHead></TableRow></thead>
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
