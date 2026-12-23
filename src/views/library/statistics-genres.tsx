import { useStatsState } from "./statistics-view-state";
import { useEffect, useState, useMemo } from "react";
import {
  Drama,
  Fingerprint,
  Search,
  Rocket,
  Zap,
  Sparkles,
  Compass,
  Layers,
  LayoutGrid,
  Film,
  Smile,
  Ghost,
  Clapperboard,
} from "lucide-react";
import { useSettings } from "@/lib/settings";
import { useT } from "@/lib/i18n";
import { enrich } from "./statistics-genre-data";
import type { Work } from "./statistics";
import "./statistics-genres.css";

const icons: Record<string, typeof Film> = {
  Drama,
  Crime: Fingerprint,
  Mystery: Search,
  "Sci-Fi": Rocket,
  Thriller: Zap,
  Action: Sparkles,
  Adventure: Compass,
  Other: Layers,
  Comedy: Smile,
  Horror: Ghost,
  Animation: Clapperboard,
};
const palette = [
  "var(--color-accent)",
  "#f66466",
  "#26bbde",
  "#21c790",
  "#a075f8",
  "#ee79b7",
  "#efb637",
  "#8a99b3",
];
function normalize(raw: string) {
  const name = raw.trim().toLowerCase();
  if (["science-fiction", "science fiction", "sci-fi"].includes(name)) return "Sci-Fi";
  return name
    .replaceAll("-", " ")
    .replace(/\b[a-z]/g, (c) => c.toUpperCase())
    .replace("Sci Fi", "Sci-Fi")
    .replace("Tv Movie", "TV Movie");
}
function aggregate(works: Work[], extra: Map<string, string[]>, count: boolean) {
  const map = new Map<string, { name: string; value: number; ids: Set<string> }>();
  let known = 0;
  for (const w of works) {
    const tags = new Set(
      (w.genres?.length ? w.genres : (extra.get(w.key) ?? [])).map(normalize).filter(Boolean),
    );
    if (tags.size) known++;
    for (const name of tags) {
      const group = map.get(name) ?? { name, value: 0, ids: new Set<string>() };
      group.ids.add(w.key);
      group.value += count ? 1 : w.minutes / tags.size;
      map.set(name, group);
    }
  }
  const groups = [...map.values()].filter((g) => g.value > 0).sort((a, b) => b.value - a.value);
  const size = groups.length;
  if (size > 8) {
    const rest = groups.splice(7);
    const ids = new Set(rest.flatMap((g) => [...g.ids]));
    groups.push({
      name: "Other",
      ids,
      value: count ? ids.size : rest.reduce((n, g) => n + g.value, 0),
    });
  }
  const sum = groups.reduce((n, g) => n + g.value, 0);
  let end = 0;
  return {
    known,
    size,
    items: groups.map((g, i) => {
      const start = end,
        ratio = (g.value / sum) * 100;
      end += ratio;
      return { ...g, ratio, start, color: palette[i], Icon: icons[g.name] ?? Film };
    }),
  };
}
export function useGenres(works: Work[], simkl: boolean, paused = false) {
  const { settings } = useSettings();
  const [trakt, toggle] = useStatsState("trakt", true);
  const [count, mode] = useStatsState("count", false);
  const [selected, select] = useStatsState("selected", "");
  const [extra, setExtra] = useState(() => new Map<string, string[]>());
  useEffect(() => {
    if (paused) return;
    const controller = new AbortController();
    let stopped = false;
    const timer = setTimeout(() => {
      void enrich(
        works,
        simkl && trakt,
        settings.tmdbKey,
        () => stopped,
        setExtra,
        controller.signal,
      ).catch(() => {});
    }, 300);
    return () => {
      stopped = true;
      controller.abort();
      clearTimeout(timer);
    };
  }, [works, simkl, trakt, settings.tmdbKey, paused]);
  const data = useMemo(() => aggregate(works, extra, count), [works, extra, count]);
  const active = data.items.find((g) => g.name === selected);
  return {
    ...data,
    simkl,
    trakt,
    toggle,
    count,
    mode,
    select,
    active,
    total: works.length,
    matches: (w: Work) => !active || active.ids.has(w.groupKey),
  };
}
export function Genres({
  model: m,
  duration,
}: {
  model: ReturnType<typeof useGenres>;
  duration: (n: number) => string;
}) {
  const t = useT();
  const top = m.items[0];
  return (
    <div className="watch-genres rounded-2xl border border-edge-soft bg-elevated/40">
      <header className="flex flex-wrap items-center gap-3 border-b border-edge-soft px-5 py-4">
        <LayoutGrid className="text-accent" />
        <strong className="text-lg">{t("Genres")}</strong>
        <span className="rounded-lg border border-edge-soft px-2">{m.size}</span>
        <span className="text-sm text-ink-muted">
          {t("Titles")}{" "}
          <bdi>
            {m.known}/{m.total} · {m.total ? Math.round((m.known * 100) / m.total) : 0}%
          </bdi>
        </span>
        {m.simkl && (
          <label className="flex gap-2 items-center text-sm">
            <input type="checkbox" checked={m.trakt} onChange={(e) => m.toggle(e.target.checked)} />
            {t("stats.localTrakt")}
          </label>
        )}
        <div className="ms-auto flex rounded-xl border border-edge-soft p-1 text-sm font-semibold">
          {[false, true].map((count) => (
            <button
              type="button"
              key={String(count)}
              aria-pressed={m.count === count}
              className={
                "rounded-lg px-4 py-2 " +
                (m.count === count ? "bg-accent text-canvas" : "text-ink-muted")
              }
              onClick={() => m.mode(count)}
            >
              {t(count ? "stats.titleCount" : "Watch time")}
            </button>
          ))}
        </div>
      </header>
      {top ? (
        <div className="genre-body">
          <div className="genre-ring">
            <svg viewBox="0 0 100 100" className="absolute inset-0 -rotate-90" fill="none">
              <circle
                cx="50"
                cy="50"
                r="48"
                stroke="currentColor"
                opacity=".35"
                pathLength="100"
                strokeDasharray=".17 .83"
                strokeWidth="2"
              />
              {m.items.map((g) => (
                <circle
                  key={g.name}
                  cx="50"
                  cy="50"
                  r="41"
                  stroke={g.color}
                  strokeWidth="8"
                  pathLength="100"
                  strokeDasharray={
                    Math.max(g.ratio * 0.7, g.ratio - (m.items.length === 1 ? 0 : 0.5)) + " 100"
                  }
                  strokeDashoffset={-g.start}
                />
              ))}
            </svg>
            <top.Icon size="15%" color={top.color} />
            <small className="text-ink-muted">{t("stats.top")}</small>
            <strong>{t(top.name)}</strong>
            <b style={{ color: top.color }}>{Math.round(top.ratio)}%</b>
          </div>
          <div
            className="genre-list"
            style={{ gridTemplateRows: "repeat(" + Math.ceil(m.items.length / 2) + ",1fr)" }}
          >
            {m.items.map((g) => (
              <button
                type="button"
                key={g.name}
                aria-pressed={m.active === g}
                onClick={() => m.select(m.active === g ? "" : g.name)}
                className="genre-item"
                style={{ color: g.color }}
                title={t(g.name) + " · " + g.ratio.toFixed(1) + "%"}
              >
                <div className="genre-name">
                  <g.Icon size={22} />
                  <strong className="text-ink truncate">{t(g.name)}</strong>
                  <b>{Math.round(g.ratio)}%</b>
                </div>
                <div className="genre-measure">
                  <span className="rounded-full bg-ink/10">
                    <i
                      className="block h-2.5 rounded-full bg-current transition-all"
                      style={{ width: g.ratio + "%" }}
                    />
                  </span>
                  <bdi className="rounded-lg bg-ink/5 px-2 py-1 text-ink">
                    {m.count ? g.ids.size : duration(Math.round(g.value))}
                  </bdi>
                </div>
              </button>
            ))}
          </div>
        </div>
      ) : (
        <p className="p-6 text-ink-muted">{t("No results found.")}</p>
      )}
    </div>
  );
}
