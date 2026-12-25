import type { World } from './types';

/** World <-> compact text: JSON with maps flattened, gzipped, base64. */
export async function packWorld(w: World): Promise<string> {
  const json = JSON.stringify({ ...w, citizens: [...w.citizens.values()], buildings: [...w.buildings.values()], roads: String.fromCharCode(...[...w.roads].map((r) => r + 48)) });
  const buf = await new Response(new Blob([json]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(s);
}
export async function unpackWorld(text: string): Promise<World> {
  const raw = atob(text.trim()), bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  const o = JSON.parse(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text());
  const roads = parseRoads(o.roads);
  return { ...o, roads, citizens: new Map(o.citizens.map((c: { id: number }) => [c.id, c])), buildings: new Map(o.buildings.map((b: { id: number }) => [b.id, b])) };
}
function parseRoads(s: string): Uint8Array {
  // One character per tile, offset from '0'.
  const out: number[] = [];
  for (let i = 0; i < s.length; i++) out.push(s.charCodeAt(i) - 48);
  return Uint8Array.from(out);
}
