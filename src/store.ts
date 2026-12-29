/** A bigger shelf than localStorage, for ghosts and music. Kept in this browser. */
type Shelf = 'ghosts' | 'music';
const open = () => new Promise<IDBDatabase>((res, rej) => {
  const r = indexedDB.open('dualsportvibe-extras', 1);
  r.onupgradeneeded = () => { for (const s of ['ghosts', 'music']) r.result.createObjectStore(s); };
  r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
});
async function ask<T>(shelf: Shelf, mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise<T>((res, rej) => { const t = db.transaction(shelf, mode), r = f(t.objectStore(shelf)); t.oncomplete = () => res(r.result); t.onerror = t.onabort = () => rej(t.error ?? r.error); }).finally(() => db.close());
}
export const keep = (shelf: Shelf, key: string, v: unknown) => ask(shelf, 'readwrite', (s) => s.put(v, key));
export const fetchKept = <T>(shelf: Shelf, key: string) => ask(shelf, 'readonly', (s) => s.get(key) as IDBRequest<T | undefined>);
export const allKept = <T>(shelf: Shelf) => ask(shelf, 'readonly', (s) => s.getAll() as IDBRequest<T[]>);
export const throwOut = (shelf: Shelf, key: string) => ask(shelf, 'readwrite', (s) => s.delete(key));
