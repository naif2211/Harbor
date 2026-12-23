export function localDay(date: Date) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}

export type Title = {
  anime?: boolean;
  language?: string;
  country?: string;
  genres?: string[];
  poster?: string;
  title: string;
  ids: {
    trakt: number;
    tmdb?: string | number;
    imdb?: string;
    mal?: number;
    anilist?: number;
    kitsu?: number;
  };
  runtime?: number;
};
export type Play = {
  id: number | string;
  watched_at: string;
  movie?: Title;
  show?: Title;
  episode?: { season?: number; number?: number; runtime?: number };
};
export type Work = {
  groupKey: string;
  genres?: string[];
  tmdb?: string | number;
  anime: boolean;
  key: string;
  name: string;
  poster?: string;
  missing: number;
  imdb?: string;
  type: "movie" | "series";
  count: number;
  minutes: number;
  latest: string;
  first: string;
  episode?: Play["episode"];
  watchedAt?: string;
  timestamp?: number;
};

export function isAnime(row: Play) {
  const title = row.movie ?? row.show;
  if (!title) return false;
  const genres = title.genres?.map((g) => g.toLowerCase()) ?? [];
  return Boolean(
    title.anime ||
    title.ids.mal ||
    title.ids.kitsu ||
    title.ids.anilist ||
    genres.includes("anime") ||
    (genres.includes("animation") && (title.language === "ja" || title.country === "jp")),
  );
}
export function matchesKind(row: Play, kind: string) {
  switch (kind) {
    case "anime":
      return isAnime(row);
    case "other":
      return !isAnime(row);
    case "movie":
      return Boolean(row.movie) && !isAnime(row);
    case "series":
      return Boolean(row.show) && !isAnime(row);
    default:
      return true;
  }
}

export function summarize(rows: Play[], start: string, end: string) {
  const works = new Map<string, Work>();
  const events: Play[] = [];
  const individual: Work[] = [];
  let minutes = 0,
    episodes = 0,
    movies = 0;
  let missing = 0;
  const seen = new Set<number | string>();
  for (const row of rows) {
    const title = row.movie ?? row.show;
    const date = new Date(row.watched_at);
    if (!title || !Number.isFinite(date.getTime()) || seen.has(row.id)) continue;
    const day = localDay(date);
    if (day < start || day > end) continue;
    seen.add(row.id);
    const type = row.movie ? "movie" : "series";
    const key = type + title.ids.trakt;
    const work: Work = works.get(key) ?? {
      key,
      groupKey: key,
      genres: title.genres,
      tmdb: title.ids.tmdb,
      name: title.title,
      anime: isAnime(row),
      poster: title.poster,
      missing: 0,
      imdb: title.ids.imdb,
      type,
      count: 0,
      minutes: 0,
      latest: day,
      first: day,
    };
    const duration = row.episode?.runtime ?? title.runtime ?? 0;
    if (!duration) {
      missing++;
      work.missing++;
    }
    if (!work.genres?.length) work.genres = title.genres;
    work.minutes += duration;
    work.count++;
    if (day > work.latest) work.latest = day;
    if (day < work.first) work.first = day;
    works.set(key, work);
    events.push(row);
    if (row.show)
      individual.push({
        ...work,
        key: "ep" + row.id,
        count: 1,
        missing: duration ? 0 : 1,
        minutes: duration,
        latest: day,
        first: day,
        episode: row.episode ?? {},
        watchedAt: row.watched_at,
        timestamp: date.getTime(),
      });
    minutes += duration;
    if (row.movie) movies++;
    else episodes++;
  }
  return {
    missing,
    works: [...works.values()],
    events,
    individual: individual.sort((a, b) => (b.timestamp ?? 0) - (a.timestamp ?? 0)),
    minutes,
    episodes,
    movies,
  };
}

export function activityFor(
  events: Play[],
  period: number,
  first: string,
  end: string,
  locale: string,
  parts: string[],
  activeYearsOnly = false,
) {
  const span = Math.round((Date.parse(end) - Date.parse(first)) / 86400000) + 1;
  const mode =
    period === 4 && activeYearsOnly
      ? 4
      : period <= 3
        ? period
        : span === 1
          ? 0
          : span <= 10
            ? 1
            : span <= 70
              ? 2
              : span <= 366
                ? 3
                : 4;
  const start = new Date(first + "T12:00:00");
  const month = (d: Date) => d.getFullYear() * 12 + d.getMonth();
  const offset = (d: Date) => Math.round((Date.parse(localDay(d)) - Date.parse(first)) / 86400000);
  const week = (d: Date) => Math.floor(offset(d) / 7);
  const formatter = new Intl.DateTimeFormat(locale, { month: "short", calendar: "gregory" });
  const dayLabel = new Intl.DateTimeFormat(locale, { weekday: "short" });
  const count =
    mode === 0
      ? 4
      : mode === 1
        ? period === 1
          ? 7
          : span
        : mode === 2
          ? Math.ceil(
              (period === 2
                ? new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate()
                : span) / 7,
            )
          : mode === 3
            ? period === 3
              ? 12
              : month(new Date(end + "T12:00:00")) - month(start) + 1
            : Number(end.slice(0, 4)) - start.getFullYear() + 1;
  const activity = Array.from({ length: count }, (_, i) => {
    const d = new Date(start);
    if (mode === 1) d.setDate(start.getDate() + i);
    if (mode === 3) d.setMonth(start.getMonth() + i, 1);
    const label =
      mode === 0
        ? parts[i]
        : mode === 1
          ? dayLabel.format(d)
          : mode === 2
            ? String(i + 1)
            : mode === 3
              ? formatter.format(d)
              : String(start.getFullYear() + i);
    return { label, minutes: 0, series: 0, movie: 0, anime: 0 };
  });
  const buckets = Array.from({ length: 4 }, () => new Map<string, number>());
  for (const event of events) {
    const d = new Date(event.watched_at);
    const index = [
      Math.floor(d.getHours() / 6),
      offset(d),
      week(d),
      month(d) - month(start),
      d.getFullYear() - start.getFullYear(),
    ][mode];
    const minutes = event.episode?.runtime ?? event.movie?.runtime ?? event.show?.runtime ?? 0;
    if (activity[index]) {
      activity[index].minutes += minutes;
      activity[index][isAnime(event) ? "anime" : event.movie ? "movie" : "series"]++;
    }
    const day = localDay(d);
    const w = new Date(start);
    w.setDate(w.getDate() + week(d) * 7);
    const keys = [String(d.getHours()).padStart(2, "0") + ":00", day, localDay(w), day.slice(0, 7)];
    keys.forEach((k, i) => buckets[i].set(k, (buckets[i].get(k) ?? 0) + minutes));
  }
  const peaks = buckets
    .map((bucket) => [...bucket].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0])
    .slice(0, Math.min(mode + 1, 4));
  return {
    activity:
      activeYearsOnly && period === 4
        ? activity.filter((bucket) => bucket.movie + bucket.series + bucket.anime > 0)
        : activity,
    peaks,
    mode,
  };
}
