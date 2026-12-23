import { Quota, StatsStorageError, reserveStatsRequest } from "./statistics-quota";
export { Quota, StatsStorageError };
import {
  deleteHistory,
  compact,
  gaps,
  readHistory,
  saveHistory,
  type SavedHistory,
} from "./statistics-store";
import { simklRequest } from "@/lib/simkl/client";
import { traktRequestWithResponse } from "@/lib/trakt/client";
import { getSession as trakt } from "@/lib/trakt/session";
import { getSession as simkl } from "@/lib/simkl/session";
import { activeProfileId } from "@/lib/active-profile-id";
import type { Title, Play } from "./statistics";

export type Source = "Trakt" | "Simkl";
type NodeInfo = {
  anime_type?: string;
  type?: string;
  ids: { simkl: number; imdb?: string };
  title: string;
  runtime?: number;
  genres?: string[];
  poster?: string;
};
type Entry = {
  movie?: NodeInfo;
  show?: NodeInfo;
  anime?: NodeInfo;
  last_watched_at?: string;
  watched_episodes_count?: number;
  seasons?: {
    number?: number;
    episodes?: { number?: number; watched_at?: string; runtime?: number }[];
  }[];
};
type Library = { movies?: Entry[]; shows?: Entry[]; anime?: Entry[] };
type Snapshot = { rows: Play[]; partial: boolean };
export function normalizeSimkl(data: Library): Snapshot {
  const rows: Play[] = [];
  let partial = false;
  const animeEntries = new Set(data.anime ?? []);
  for (const item of [...(data.movies ?? []), ...(data.shows ?? []), ...animeEntries]) {
    const node = item.movie ?? item.show ?? item.anime;
    if (!node?.ids?.simkl) {
      partial = true;
      continue;
    }
    const anime = animeEntries.has(item) || !!item.anime;
    const title = {
      ...node,
      anime,
      ids: { ...node.ids, trakt: node.ids.simkl, imdb: node.ids.imdb },
    };
    if (item.movie || (anime && (node.anime_type ?? node.type)?.toLowerCase() === "movie")) {
      const watchedAt = item.last_watched_at ?? item.seasons?.[0]?.episodes?.[0]?.watched_at;
      if (watchedAt)
        rows.push({
          id: "movie:" + node.ids.simkl,
          movie: title,
          watched_at: watchedAt,
        });
      continue;
    }
    let count = 0;
    for (const season of item.seasons ?? [])
      for (const ep of season.episodes ?? []) {
        if (!ep.watched_at) continue;
        rows.push({
          id: [
            "episode",
            node.ids.simkl,
            season.number ?? 0,
            ep.number ?? ep.watched_at + "-" + count,
          ].join(":"),
          show: title,
          episode: { runtime: ep.runtime, season: season.number, number: ep.number },
          watched_at: ep.watched_at,
        });
        count++;
      }
    if ((item.watched_episodes_count ?? 0) > count || (!count && item.last_watched_at))
      partial = true;
  }
  return { rows, partial };
}

const ttl = 900_000;

const dayMs = 86400000;
const queues = new Map<Source, Promise<void>>();
// Serialize the read, request reservations and commit across windows.
function locked<T>(source: Source, job: () => Promise<T>): Promise<T> {
  if (navigator.locks) return navigator.locks.request("harbor.stats." + source, job);
  const next = (queues.get(source) ?? Promise.resolve()).then(job, job);
  queues.set(
    source,
    next.then(
      () => {},
      () => {},
    ),
  );
  return next;
}
export type HistoryResult = SavedHistory & { fallback?: string; retryAt?: number };
export function syncFailure(error: unknown) {
  if (error instanceof Quota) return { fallback: "stats.limit", retryAt: error.retryAt };
  if (error instanceof StatsStorageError) return { fallback: "stats.storage" };
  const provider = error as { status?: number; retryAt?: number } | null;
  if (provider?.status === 429)
    return { fallback: "HTTP 429", retryAt: provider.retryAt ?? Date.now() + ttl };
  return { fallback: navigator.onLine ? "Failed to load" : "Offline" };
}
// Drop provider payload fields that the statistics view never uses.
function compactRows(rows: Iterable<Play>) {
  const titles = new Map<string, Title>();
  return Array.from(rows, (row) => {
    const t = row.movie ?? row.show;
    if (!t) return row;
    const { title, genres, language, country, anime, poster, runtime, ids } = t;
    const { trakt, imdb, tmdb, mal, anilist, kitsu } = ids;
    const signature = (row.movie ? "movie:" : "series:") + trakt;
    const prev = titles.get(signature);
    const same =
      prev &&
      prev.title === title &&
      prev.language === language &&
      prev.country === country &&
      prev.anime === anime &&
      prev.poster === poster &&
      prev.runtime === runtime &&
      prev.ids.imdb === imdb &&
      prev.ids.tmdb === tmdb &&
      prev.ids.mal === mal &&
      prev.ids.anilist === anilist &&
      prev.ids.kitsu === kitsu &&
      (prev.genres === genres ||
        (genres &&
          prev.genres?.length === genres.length &&
          genres.every((g, i) => g === prev.genres?.[i])));
    const value = same
      ? prev
      : {
          title,
          genres,
          language,
          country,
          anime,
          poster,
          runtime,
          ids: { trakt, imdb, tmdb, mal, anilist, kitsu },
        };

    titles.set(signature, value);
    const ep = row.episode;
    return {
      id: row.id,
      watched_at: row.watched_at,
      ...(row.movie ? { movie: value } : { show: value }),
      episode: ep ? { season: ep.season, number: ep.number, runtime: ep.runtime } : undefined,
    };
  });
}
// Without Web Crypto never persist a token or mix anonymous sessions.
const anonymousKeys = new WeakMap<object, string>();
let sequence = 0;
async function accountKey(
  source: Source,
  profile: string,
  account: { username: string | null; accessToken: string },
) {
  if (!account.username && !globalThis.crypto?.subtle) {
    let id = anonymousKeys.get(account);
    if (!id) {
      id = String(++sequence);
      anonymousKeys.set(account, id);
    }
    return "session:" + JSON.stringify([source, profile, id]);
  }
  const identity =
    account.username ||
    Array.from(
      new Uint8Array(
        await crypto.subtle.digest("SHA-256", new TextEncoder().encode(account.accessToken)),
      ),
    ).join("-");
  return JSON.stringify([source, profile, identity]);
}
export async function historyFor(
  source: Source,
  start: string,
  end: string,
  force = false,
  signal?: AbortSignal,
  preview?: (saved: SavedHistory) => void,
  priorityStart?: string,
): Promise<HistoryResult> {
  const current = source === "Simkl" ? simkl : trakt;
  const account = current();
  if (!account) throw new Error("Disconnected");
  const profile = activeProfileId();
  const key = await accountKey(source, profile, account);
  let owner = account;
  function check() {
    signal?.throwIfAborted();
    const next = current();
    if (
      profile !== activeProfileId() ||
      !next ||
      (next !== owner &&
        !(source === "Trakt" && owner.username && next.username === owner.username))
    )
      throw new Error("Account changed");
  }
  async function guard() {
    check();
    await reserveStatsRequest("harbor.stats.requests." + source, ttl, signal);
    check();
  }
  async function sync(): Promise<HistoryResult> {
    check();
    const saved = await readHistory(key).catch(() => {
      throw new StatsStorageError();
    });
    check();
    if (saved) preview?.(saved);
    if (saved?.volatile) await saveHistory(key, saved);
    const now = Date.now();
    const from = start ? new Date(start + "T00:00:00").getTime() : 0;
    const after = new Date(end + "T00:00:00");
    after.setDate(after.getDate() + 1);
    const until = Math.min(after.getTime(), now);
    const ranges = [...(saved?.ranges ?? [])];
    const all = source === "Simkl";
    const upgrade = all && saved?.rows.some((row) => (row.show ?? row.movie)?.anime === undefined);
    const fresh = !upgrade && saved && !force && now - saved.synced < ttl;
    const missing = gaps(from, until, ranges);
    // Let a resumed backfill use its first available slot before polling for
    // changes since the last page. Otherwise one free slot can starve old rows.
    const tail = missing[0];
    if (
      !all &&
      saved?.partial &&
      missing.length > 1 &&
      tail[1] === until &&
      tail[0] >= saved.synced
    ) {
      missing.push(missing.shift()!);
    }
    if (
      fresh &&
      (all ||
        (!saved.partial &&
          ranges.some(([a, b]) => a <= from && b >= Math.min(until, saved.synced))))
    )
      return saved;
    const rows = new Map((saved?.rows ?? []).map((r) => [r.id, r]));
    let reviewed = saved?.reviewed ?? 0;
    let cursor = saved?.cursor;
    const due = force || upgrade || !saved || now - reviewed >= dayMs;
    let failure: ReturnType<typeof syncFailure> | undefined;
    let partial = false;
    let synced = now;
    try {
      if (navigator.onLine === false) throw new Error("Offline");
      if (all) {
        const path =
          saved && !due
            ? "/sync/all-items?extended=full&episode_watched_at=yes&date_from=" +
              encodeURIComponent(new Date(saved.synced - 1000).toISOString())
            : "/sync/all-items/all/all?extended=full_anime_seasons&episode_watched_at=yes";
        const data = await simklRequest<Library>(path, { beforeRequest: guard, signal });
        if (!data && (!saved || due)) throw new Error("Empty history response");
        const delta = normalizeSimkl(data ?? {});
        const complete =
          due &&
          data &&
          Array.isArray(data.movies) &&
          Array.isArray(data.shows) &&
          Array.isArray(data.anime) &&
          !delta.partial &&
          delta.rows.every((r) => Number.isFinite(Date.parse(r.watched_at)));
        if (complete) rows.clear();
        if (due) reviewed = now;
        for (const play of delta.rows) rows.set(play.id, play);
        partial = delta.partial || (!complete && Boolean(saved?.partial));
      } else {
        // Recheck the newest cached entries in the normal incremental request.
        // Once a day revisit an older slice, newest first, without a per-title request.
        const dates = Array.from(rows.values(), (r) => Date.parse(r.watched_at))
          .filter((d) => d >= from && d < until)
          .sort((a, b) => b - a);
        const latest = missing[0];
        if (latest && latest[1] === until && dates.length && !saved?.partial) {
          const overlap = dates[Math.min(39, dates.length - 1)];
          latest[0] = Math.min(latest[0], overlap);
        }
        let review: [number, number] | undefined;
        if (saved && due && dates.length && (!saved.partial || !missing.length)) {
          const high = cursor && cursor > from && cursor <= until ? cursor : until;
          const older = dates.filter((d) => d < high);
          const low = older.length > 80 ? older[79] : from;
          if (high > low) {
            review = [low, high];
            if (latest && latest[0] <= high && latest[1] >= high && high === until) {
              latest[0] = Math.min(latest[0], low);
              review = latest;
            } else missing.push(review);
          }
        } else if (force && !missing.length) missing.push([from, until]);
        // Trakt returns newest plays first. An unfinished page range can resume
        // at its oldest timestamp without fetching already covered pages.
        if (priorityStart && !saved?.partial) {
          const focus = Date.parse(priorityStart + "T00:00:00");
          missing.sort((a, b) => Number(b[1] > focus) - Number(a[1] > focus));
        }
        for (const range of missing) {
          const [lo, hi] = range;
          const seen = new Set<Play["id"]>();
          let expected: number | undefined;
          const query = new URLSearchParams({
            limit: "100",
            extended: "full",
            end_at: new Date(hi).toISOString(),
          });
          if (lo) query.set("start_at", new Date(lo).toISOString());
          let oldest = hi;
          for (let page = 1; ; page++) {
            query.set("page", String(page));
            const { data, headers } = await traktRequestWithResponse<Play[]>(
              "/sync/history?" + query,
              {
                assertCurrent: check,
                beforeRequest: guard,
                signal,
                onRefresh: (session) => {
                  if (session.username === owner.username) owner = session;
                },
              },
            );
            check();
            if (!Array.isArray(data)) throw new Error("Incomplete history");
            const count = headers.get("x-pagination-item-count");
            if (count !== null) {
              if (expected !== undefined && expected !== Number(count))
                throw new Error("History changed");
              expected = Number(count);
            }
            for (const row of data) {
              if (
                row.id == null ||
                !(row.movie ?? row.show)?.ids ||
                !Number.isFinite(Date.parse(row.watched_at))
              )
                throw new Error("Invalid history");
              seen.add(row.id);
              rows.set(row.id, row);
              const at = Date.parse(row.watched_at);
              if (Number.isFinite(at)) oldest = Math.min(oldest, at);
            }
            const pages = Number(headers.get("x-pagination-page-count"));
            const pageSize =
              Number(headers.get("x-pagination-limit")) || Number(query.get("limit"));
            if (!data.length || (pages ? page >= pages : data.length < pageSize)) {
              if ((expected !== undefined && seen.size !== expected) || (pages && page !== pages))
                throw new Error("Incomplete history");
              for (const [id, row] of rows) {
                const at = Date.parse(row.watched_at);
                if (at >= lo && at < hi && !seen.has(id)) {
                  // A proxy can strip pagination headers. Do not interpret an unverified
                  // empty or truncated response as permission to remove cached plays.
                  if (expected === undefined) {
                    partial = true;
                    continue;
                  }
                  rows.delete(id);
                }
              }
              if (range === review && !partial) {
                reviewed = now;
                cursor = lo > from ? lo : undefined;
              }
              if (!saved) reviewed = now;
              ranges.push([lo, hi]);
              break;
            }
            if (oldest < hi && range !== review) ranges.push([oldest, hi]);
          }
        }
      }
    } catch (error) {
      check();
      failure = syncFailure(error);
      if (saved && (!failure.retryAt || rows.size === saved.rows.length))
        return {
          ...saved,
          partial: saved.partial || (!all && missing.some(([a, b]) => b - a > ttl)),
          ...failure,
        };
      if (!failure.retryAt || !rows.size) throw error;
      partial = true;
      synced = saved?.synced ?? now;
    }
    check();
    const result: SavedHistory = {
      rows: compactRows(rows.values()),
      partial,
      synced,
      reviewed,
      cursor,
      ranges: compact(ranges),
    };
    const target = owner === account ? key : await accountKey(source, profile, owner);
    check();
    await saveHistory(target, result);
    if (target !== key && !result.volatile) await deleteHistory(key);
    check();
    return { ...result, ...failure };
  }
  return locked(source, sync);
}
export async function clearStatsHistory(source: Source) {
  const current = source === "Simkl" ? simkl : trakt;
  const account = current();
  if (!account) throw new Error("Disconnected");
  const profile = activeProfileId();
  const key = await accountKey(source, profile, account);
  await locked(source, async () => {
    if (current() !== account || activeProfileId() !== profile) throw new Error("Account changed");
    await deleteHistory(key);
  });
}
export async function cachedTraktRows() {
  const account = trakt();
  if (!account) return [];
  const profile = activeProfileId();
  const saved = await readHistory(await accountKey("Trakt", profile, account));
  return account === trakt() && profile === activeProfileId() ? (saved?.rows ?? []) : [];
}
