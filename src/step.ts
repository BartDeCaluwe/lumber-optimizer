import occtimportjs from 'occt-import-js';
import wasmUrl from 'occt-import-js/dist/occt-import-js.wasm?url';
import { measure } from './obb';
import type { RawBody } from './Preview';
import type { Part } from './optimizer';

export async function readStep(file: File): Promise<{ parts: Part[]; bodies: RawBody[] }> {
  const occt = await occtimportjs({ locateFile: () => wasmUrl });
  const result = occt.ReadStepFile(new Uint8Array(await file.arrayBuffer()), { linearUnit: 'millimeter' });
  if (!result.success || !result.meshes.length) throw new Error('No bodies found in this file.');
  const names: string[] = [];
  const walk = (node: any) => {
    for (const i of node.meshes ?? []) names[i] = result.meshes[i].name;
    node.children?.forEach(walk);
  };
  walk(result.root);
  const bodies: RawBody[] = result.meshes.map((m: any) => ({ positions: m.attributes.position.array, indices: m.index.array }));
  const parts: Part[] = result.meshes.map((m: any, i: number) => {
    const { fill, ...size } = measure(m.attributes.position.array, m.index.array);
    return { name: names[i] || `Body ${i + 1}`, ...size, qty: 1, body: i,
      note: fill < 0.98 ? `Not a full rectangle (${Math.round(fill * 100)}% of its blank)` : undefined };
  });
  return { parts, bodies };
}
