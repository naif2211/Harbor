import { reserveStatsRequest } from "./statistics-quota";
import { cachedMediaValue } from "@/lib/media-cache";
import type { MetaLoad } from "@/lib/cinemeta-cache";
import { safeFetch } from "@/lib/safe-fetch";
import { cachedTraktRows } from "./statistics-data";
import type { Work } from "./statistics";

const names: Record<number, string> = {
  28: "Action",
  12: "Adventure",
  16: "Animation",
  35: "Comedy",
  80: "Crime",
  99: "Documentary",
  18: "Drama",
  10751: "Family",
  14: "Fantasy",
  36: "History",
  27: "Horror",
  10402: "Music",
  9648: "Mystery",
  10749: "Romance",
  878: "Sci-Fi",
  10770: "TV Movie",
  53: "Thriller",
  10752: "War",
  37: "Western",
  10759: "Action & Adventure",
  10762: "Kids",
  10763: "News",
  10764: "Reality",
  10765: "Sci-Fi & Fantasy",
  10766: "Soap",
  10767: "Talk",
  10768: "War & Politics",
};
const day = 86400000;
const budget = "harbor.stats.tmdb.calls";
const storage = "harbor.stats.tmdb.genres";
type Cache = Record<string, { until: number; genres: string[] }>;
function cache(): Cache {
  try {
    const entries = JSON.parse(localStorage.getItem(storage) ?? "{}") as Cache;
    return Object.fromEntries(
      Object.entries(entries).filter(
        ([, v]) =>
          v &&
          Number.isFinite(v.until) &&
          Array.isArray(v.genres) &&
          v.genres.every((g) => typeof g === "string"),
      ),
    );
  } catch {
    return {};
  }
}
function keys(w: Pick<Work, "type" | "imdb" | "tmdb">) {
  return [
    w.imdb && /^tt\d+$/.test(w.imdb) ? w.imdb : null,
    w.tmdb && /^\d+$/.test(String(w.tmdb)) ? w.tmdb : null,
  ]
    .filter(Boolean)
    .map((id) => w.type + ":" + id);
}
type Lookup = { status: "ok"; genres: string[] } | { status: "skip" | "stop" };
async function lookup(
  w: Work,
  key: string,
  stopped: () => boolean,
  signal?: AbortSignal,
): Promise<Lookup> {
  const run = async (): Promise<Lookup> => {
    const now = Date.now(),
      saved = cache(),
      ids = keys(w);
    for (const id of ids)
      if (saved[id]?.until > now) return { status: "ok", genres: saved[id].genres };
    if (stopped() || !navigator.onLine) return { status: "stop" };
    await reserveStatsRequest(budget, day, signal);
    if (stopped()) return { status: "stop" };
    const type = w.type === "series" ? "tv" : "movie";
    const direct = !!w.tmdb && /^\d+$/.test(String(w.tmdb));
    const path = direct
      ? type + "/" + w.tmdb + "?"
      : "find/" + w.imdb + "?external_source=imdb_id&";
    const controller = new AbortController();
    const abort = () => controller.abort();
    signal?.addEventListener("abort", abort, { once: true });
    const timeout = setTimeout(abort, 8000);
    try {
      const response = await safeFetch(
        "https://api.themoviedb.org/3/" + path + "api_key=" + encodeURIComponent(key),
        { signal: controller.signal },
      );
      if (response.status === 429) {
        const retry = response.headers.get("Retry-After");
        const until =
          retry && Number.isFinite(Number(retry))
            ? Date.now() + Number(retry) * 1000
            : Date.parse(retry ?? "");
        await reserveStatsRequest(
          budget,
          day,
          signal,
          until > Date.now() ? until : Date.now() + 900000,
        );
        return { status: "stop" };
      }
      if (response.status === 401 || response.status === 403) return { status: "stop" };
      if (!response.ok && response.status !== 404) return { status: "skip" };
      const data = response.ok ? await response.json() : {};
      const genres: string[] = direct
        ? (data.genres?.map((g: { name: string }) => g.name) ?? [])
        : (data[type + "_results"]?.[0]?.genre_ids?.map((n: number) => names[n]).filter(Boolean) ??
          []);
      for (const id of ids) saved[id] = { until: now + (genres.length ? 90 : 1) * day, genres };
      try {
        localStorage.setItem(
          storage,
          JSON.stringify(
            Object.fromEntries(
              Object.entries(saved)
                .filter(([, item]) => item.until > now)
                .slice(-2000),
            ),
          ),
        );
      } catch {
        /* Current view can still use this response. */
      }
      return { status: "ok", genres };
    } catch {
      return { status: stopped() || !navigator.onLine ? "stop" : "skip" };
    } finally {
      clearTimeout(timeout);
      signal?.removeEventListener("abort", abort);
    }
  };
  return navigator.locks ? navigator.locks.request(budget, run) : run();
}
export async function clearStatsGenres() {
  const clear = () => localStorage.removeItem(storage);
  if (navigator.locks) await navigator.locks.request(budget, clear);
  else clear();
}

export async function enrich(
  works: Work[],
  trakt: boolean,
  key: string,
  stopped: () => boolean,
  update: (map: Map<string, string[]>) => void,
  signal?: AbortSignal,
) {
  if (!works.length || stopped()) {
    if (!stopped()) update(new Map());
    return;
  }
  const local = new Map<string, string[]>(),
    result = new Map<string, string[]>();
  if (trakt)
    for (const row of await cachedTraktRows().catch(() => [])) {
      const title = row.movie ?? row.show;
      if (title?.genres?.length)
        for (const id of keys({ ...title.ids, type: row.movie ? "movie" : "series" }))
          local.set(id, title.genres);
    }
  let saved: Cache = {};
  try {
    saved = cache();
    if (navigator.locks && Object.values(saved).some((entry) => entry.until <= Date.now())) {
      await navigator.locks.request(budget, () => {
        const fresh = Object.fromEntries(
          Object.entries(cache()).filter(([, e]) => e.until > Date.now()),
        );
        localStorage.setItem(storage, JSON.stringify(fresh));
        saved = fresh;
      });
    }
  } catch {
    key = "";
  }
  const pending: Work[] = [];
  const missing = works
    .filter((w) => !w.genres?.length && keys(w).length)
    .sort((a, b) => b.minutes - a.minutes);
  for (let i = 0; i < missing.length && !stopped(); i += 32) {
    await Promise.all(
      missing.slice(i, i + 32).map(async (w) => {
        const ids = keys(w);
        const cached = ids.map((id) => saved[id]).find((item) => item?.until > Date.now());
        const meta = w.imdb
          ? ((await cachedMediaValue("cinemeta-meta", [w.type, w.imdb]).catch(
              () => null,
            )) as MetaLoad | null)
          : null;
        const genres = meta?.value?.genres?.length
          ? meta.value.genres
          : (ids.map((id) => local.get(id)).find(Boolean) ?? cached?.genres);
        if (genres?.length) result.set(w.key, genres);
        else if (!cached) pending.push(w);
      }),
    );
  }
  if (stopped()) return;
  update(new Map(result));
  if (!key) return;
  for (const work of pending.sort((a, b) => b.minutes - a.minutes)) {
    if (stopped()) return;
    const answer = await lookup(work, key, stopped, signal).catch(() => null);
    if (!answer || stopped() || answer.status === "stop") return;
    if (answer.status !== "ok") continue;
    const { genres } = answer;
    if (genres.length) {
      result.set(work.key, genres);
      update(new Map(result));
    }
  }
}
