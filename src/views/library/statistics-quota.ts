// Quota rows share the existing database but never use an account key.
export class StatsStorageError extends Error {}
export class Quota extends Error {
  readonly retryAt: number;
  constructor(retryAt: number) {
    super("Statistics request budget exhausted");
    this.retryAt = retryAt;
  }
}

export function windowState(times: number[], now: number, windowMs: number) {
  const live = times.filter((t) => t > now - windowMs).sort((a, b) => a - b);
  return { live, retryAt: live.length >= 10 ? live[live.length - 10] + windowMs : 0 };
}

function legacy(key: string) {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    if (Array.isArray(value) && value.every(Number.isFinite)) return value as number[];
  } catch {
    /* An unavailable legacy counter cannot be trusted. */
  }
  return null;
}

// The check and reservation commit together even without Web Locks.
// Carry V11 counters forward once. Unknown legacy usage expires conservatively.
export function reserveStatsRequest(
  name: string,
  windowMs: number,
  signal?: AbortSignal,
  holdUntil = 0,
) {
  const key = "__quota:" + name;
  return new Promise<void>((resolve, reject) => {
    const request = indexedDB.open("harbor-watch-stats", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("history");
    request.onerror = () => reject(new StatsStorageError());
    request.onsuccess = () => {
      const db = request.result;
      try {
        const tx = db.transaction("history", "readwrite");
        const store = tx.objectStore("history");
        const read = store.get(key);
        let error: unknown;
        read.onsuccess = () => {
          try {
            signal?.throwIfAborted();
            const now = Date.now();
            const old = read.result;
            const times = old?.times ?? legacy(name);
            if (!Array.isArray(times) || !times.every(Number.isFinite)) {
              store.put({ times: [], blocked: now + windowMs }, key);
              error = new StatsStorageError();
              return;
            }
            const { live, retryAt } = windowState(times, now, windowMs);
            const blocked = Math.max(old?.blocked ?? 0, holdUntil);
            if (holdUntil) {
              store.put({ times: live, blocked }, key);
              return;
            }
            if (Math.max(retryAt, blocked) > now) {
              error = new Quota(Math.max(retryAt, blocked));
              return;
            }
            store.put({ times: [...live, now] }, key);
          } catch (e) {
            error = e;
            tx.abort();
          }
        };
        tx.oncomplete = () => (error ? reject(error) : resolve());
        tx.onabort = () => reject(error ?? new StatsStorageError());
      } catch {
        reject(new StatsStorageError());
      } finally {
        db.close();
      }
    };
  });
}
