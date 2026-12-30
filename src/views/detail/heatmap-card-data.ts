/** Heatmap-only aggregation of ratings already fetched for Harbor episode cards. */
export type CardScore = {
  season: number; episode: number;
  imdb?: number | null;
  fallback?: number | null;
  source?: "AniZip" | "Card";
  date?: string | null;
  title?: string;
  absolute?: number;
};
export type PublishScores = (scores: CardScore[]) => void;
export type CardState = { scope: string; rows: Map<string, CardScore> };
const valid = (r?: number | null): r is number =>
  r != null && Number.isFinite(r) && r > 0 && r <= 10;

export function collectCards(prev: CardState, scope: string, rows: readonly CardScore[]): CardState {
  const base = prev.scope === scope ? prev : { scope, rows: new Map<string, CardScore>() };
  let next: Map<string, CardScore> | undefined;
  for (const row of rows) {
    if (!Number.isSafeInteger(row.season) || row.season < 0 ||
        !Number.isSafeInteger(row.episode) || row.episode < 1) continue;
    const key = row.season + ":" + row.episode;
    const last = (next ?? base.rows).get(key);
    const merged: CardScore = last
      ? { ...last, ...row,
          imdb: valid(row.imdb) ? row.imdb : last.imdb,
          fallback: valid(row.fallback) ? row.fallback : last.fallback,
          date: row.date ?? last.date,
        }
      : row;
    if (last && last.imdb === merged.imdb && last.fallback === merged.fallback &&
        last.date === merged.date && last.source === merged.source &&
        last.title === merged.title && last.absolute === merged.absolute) continue;
    next ??= new Map(base.rows);
    next.set(key, merged);
  }
  return next ? { scope, rows: next } : base;
}

/** IMDb takes precedence; unrated known coordinates remain visible as zero placeholders. */
export function mergeCards(
  ratings: ReadonlyMap<string, number>,
  cards?: ReadonlyMap<string, CardScore>,
  anime?: { alternate: ReadonlySet<string>; aliases: ReadonlyMap<string, string> } | null,
) {
  const result = new Map(ratings);
  const sources = new Map<string, string>();
  for (const key of anime?.alternate ?? []) sources.set(key, "AniZip");
  const now = new Date();
  const today = now.getFullYear() * 10000 + (now.getMonth() + 1) * 100 + now.getDate();
  for (const [raw, row] of cards ?? []) {
    const key = anime?.aliases.get(raw) ?? raw;
    if (!result.has(key)) result.set(key, 0);
    if (valid(result.get(key)) && !sources.has(key)) continue;
    if (valid(row.imdb)) {
      result.set(key, row.imdb);
      sources.delete(key);
      continue;
    }
    const airDay = Number(row.date?.slice(0, 10).replaceAll("-", ""));
    if (airDay > today) {
      if (sources.has(key)) { result.set(key, 0); sources.delete(key); }
      continue;
    }
    if (valid(row.fallback) && (!result.get(key) || row.source === "AniZip")) {
      result.set(key, row.fallback);
      sources.set(key, row.source ?? "Card");
    }
  }
  return { ratings: result, sources };
}
