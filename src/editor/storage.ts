import type { PlaceRequest } from '../roads/place';
import type { Edit } from '../world/pages';
import type { Terrain } from '../world/terrain';

const open = () => new Promise<IDBDatabase>((res, rej) => {
  const r = indexedDB.open('dualsportvibe', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('terrain');
  r.onsuccess = () => res(r.result);
  r.onerror = () => rej(r.error);
});
const tx = async <T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>) => {
  const db = await open();
  return new Promise<T>((res, rej) => {
    const r = f(db.transaction('terrain', mode).objectStore('terrain'));
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  }).finally(() => db.close());
};

/** 'current' = edits to the demo track, 'region' = the last real place and the player's changes to it ('place' is how older versions kept it). */
type Key = 'current' | 'region' | typeof MOUNTAIN | typeof WILD_MOUNTAIN;
/** Edits to the mountain loop. Change the number whenever the map's own shape changes, so old edits aren't laid over a new road. */
export const MOUNTAIN = 'mountain-2', WILD_MOUNTAIN = 'mountain-wild-1';
interface Saved { n: number; heights: Float32Array; surfaces: Uint8Array }
export const saveTerrain = (t: Terrain, key: Key = 'current') => tx('readwrite', (s) => s.put({ n: t.n, heights: t.heights, surfaces: t.surfaces } satisfies Saved, key));
export interface SavedPlace { req: PlaceRequest; edits: Edit[] }
export const savePlace = (p: SavedPlace) => tx('readwrite', (s) => s.put(p, 'region'));
export const clearSaved = (key: Key) => tx('readwrite', (s) => s.delete(key));
export async function loadTerrain(t: Terrain, key: Key = 'current'): Promise<boolean> {
  try {
    const d = (await tx('readonly', (s) => s.get(key))) as Saved | undefined;
    if (!d || d.n !== t.n) return false;
    t.heights.set(d.heights); t.surfaces.set(d.surfaces);
    t.changed();
    return true;
  } catch { return false; }
}
export async function loadSavedPlace(): Promise<SavedPlace | undefined> {
  try {
    const now = (await tx('readonly', (s) => s.get('region'))) as SavedPlace | undefined;
    if (now) return now;
    const old = (await tx('readonly', (s) => s.get('place'))) as { lat: number; lon: number; name: string } | undefined;
    return old && { req: { lat: old.lat, lon: old.lon, name: old.name, size: 8192 }, edits: [] };
  } catch { return undefined; }
}
