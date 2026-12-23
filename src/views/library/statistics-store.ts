import type { Play } from "./statistics";

export type SavedHistory = {
  rows: Play[];
  synced: number;
  ranges: [number, number][];
  partial: boolean;
  volatile?: boolean;
  reviewed?: number;
  cursor?: number;
};

// Store only viewing history. Account credentials never enter the history database.
const recent = new Map<string, SavedHistory>();
const maxBytes = 16 * 1024 * 1024;
type Stored = SavedHistory | Blob;
function transaction(key: string, value?: Stored | null) {
  return new Promise<Stored | undefined>((resolve, reject) => {
    const request = indexedDB.open("harbor-watch-stats", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("history");
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      try {
        const tx = db.transaction("history", value === undefined ? "readonly" : "readwrite");
        const store = tx.objectStore("history");
        const op =
          value === undefined
            ? store.get(key)
            : value === null
              ? store.delete(key)
              : store.put(value, key);
        tx.oncomplete = () => resolve(value === undefined ? op.result : undefined);
        tx.onabort = () => reject(tx.error);
      } catch (error) {
        reject(error);
      } finally {
        db.close();
      }
    };
  });
}

// Keep legacy snapshots readable. A failed replacement must never discard the last commit.
export async function readHistory(key: string) {
  const pending = recent.get(key);
  if (key.startsWith("session:")) return pending;
  let stored: SavedHistory | undefined;
  try {
    const record = await transaction(key);
    stored =
      record instanceof Blob
        ? JSON.parse(
            await new Response(record.stream().pipeThrough(new DecompressionStream("gzip"))).text(),
          )
        : record;
  } catch (error) {
    if (!pending) throw error;
  }
  if (pending && (!stored || pending.synced >= stored.synced)) return pending;
  recent.delete(key);
  return stored;
}
export async function saveHistory(key: string, data: SavedHistory) {
  if (key.startsWith("session:")) {
    data.volatile = true;
    recent.set(key, data);
    return;
  }
  const {
    volatile: _volatile,
    fallback: _fallback,
    ...snapshot
  } = data as SavedHistory & { fallback?: string };
  try {
    const raw = new Blob([JSON.stringify(snapshot)]);
    const compressed =
      raw.size > 512 * 1024 &&
      typeof CompressionStream !== "undefined" &&
      typeof DecompressionStream !== "undefined"
        ? await new Response(raw.stream().pipeThrough(new CompressionStream("gzip"))).blob()
        : null;
    if ((compressed ?? raw).size <= maxBytes) {
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          await transaction(key, compressed ?? snapshot);
          recent.delete(key);
          delete data.volatile;
          return;
        } catch (error) {
          if (attempt) throw error;
        }
      }
    }
  } catch {
    /* The next sync retries the in-memory snapshot. */
  }
  data.volatile = true;
  recent.set(key, data);
}
export async function deleteHistory(key: string) {
  if (!key.startsWith("session:")) await transaction(key, null);
  recent.delete(key);
}
// Compute gaps in already downloaded Trakt time ranges, newest first.
export function gaps(from: number, to: number, ranges: [number, number][]) {
  const missing: [number, number][] = [];
  for (const [a, b] of [...ranges].sort((x, y) => x[0] - y[0])) {
    if (a > to) break;
    if (a > from) missing.push([from, a]);
    from = Math.max(from, b);
  }
  if (from < to) missing.push([from, to]);
  return missing.reverse();
}
export function compact(ranges: [number, number][]) {
  const merged: [number, number][] = [];
  for (const [a, b] of [...ranges].sort((x, y) => x[0] - y[0])) {
    const prev = merged.at(-1);
    if (prev && prev[1] >= a) prev[1] = Math.max(prev[1], b);
    else merged.push([a, b]);
  }
  return merged;
}
