import { StatsScope, useStatsState } from "./statistics-view-state";
import { activeProfileId } from "@/lib/active-profile-id";
import { useGenres, Genres } from "./statistics-genres";
import { StatisticsCards } from "./statistics-cards";
import { ShareSummary } from "./statistics-share";
import { Film, ChartNoAxesCombined, MonitorPlay } from "lucide-react";
import { SimklDeviceModal } from "@/components/simkl/simkl-device-modal";
import { TraktDeviceModal } from "@/components/trakt/trakt-device-modal";
import { useEffect, useMemo, useRef, useState } from "react";
import { isRtl, useT, useUiLanguage } from "@/lib/i18n";
import { useTrakt } from "@/lib/trakt/provider";
import { useSimkl } from "@/lib/simkl/provider";
import { useViewActions } from "@/lib/view";
import { RefreshButton } from "./shared";
import { comparisons, previousRange } from "./statistics-comparison";
import { matchesKind, activityFor, localDay, summarize } from "./statistics";
import { clearStatsGenres } from "./statistics-genre-data";
import { clearStatsHistory, historyFor, syncFailure, type Source } from "./statistics-data";

const panel = "rounded-2xl border border-edge-soft bg-elevated/40 p-5";
const field = "rounded-xl bg-raised px-3 py-2 text-ink ring-1 ring-edge-soft";
const pill = (active: boolean) =>
  "rounded-full px-4 py-2 text-sm font-semibold transition-colors " +
  (active ? "bg-accent text-canvas shadow-lg" : "text-ink-muted hover:text-ink hover:bg-raised");
type Stats = ReturnType<typeof summarize>;
type Result = Awaited<ReturnType<typeof historyFor>>;

export function StatisticsTab({ active }: { active: boolean }) {
  const trakt = useTrakt(),
    simkl = useSimkl();
  const scope = JSON.stringify([
    activeProfileId(),
    trakt.username,
    simkl.username,
    trakt.isConnected,
    simkl.isConnected,
  ]);
  return (
    <StatsScope.Provider value={scope}>
      <StatsControls key={scope} active={active} scope={scope} />
    </StatsScope.Provider>
  );
}
function StatsControls({ active, scope }: { active: boolean; scope: string }) {
  const t = useT();
  const trakt = useTrakt(),
    simkl = useSimkl();
  const [source, choose] = useStatsState<Source>(
    "source",
    !trakt.isConnected && simkl.isConnected ? "Simkl" : "Trakt",
  );
  const [split, setSplit] = useStatsState("split", false);
  const [kind, setKind] = useStatsState("kind", "all");
  const [open, setOpen] = useState(false);
  const account = source === "Simkl" ? simkl : trakt;
  const Modal = source === "Simkl" ? SimklDeviceModal : TraktDeviceModal;
  const today = localDay(new Date());
  const month = today.slice(0, 8) + "01";
  const [period, setPeriod] = useStatsState("period", 2);
  const [from, setFrom] = useStatsState("from", month);
  const [to, setTo] = useStatsState("to", today);
  const week = new Date();
  week.setDate(week.getDate() - week.getDay());
  const start = [today, localDay(week), month, today.slice(0, 4) + "-01-01", "", from][period];
  const end = period === 5 ? to : today;
  const [sharing, setSharing] = useState(false);
  const labels = [
    t("Today"),
    t("This week"),
    t("This month"),
    t("Year"),
    t("All times"),
    t("Custom"),
  ];
  const valid = period !== 5 || Boolean(start && end && start <= end && end <= today);
  return (
    <section className="watch-dashboard flex flex-col gap-5 pb-12 text-sm text-ink">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-xl font-bold">
          <ChartNoAxesCombined className="text-accent" />
          {t("Stats")}
        </h2>
        <div className="flex flex-wrap rounded-3xl bg-elevated/60 p-1">
          {labels.map((label, i) => (
            <button
              type="button"
              key={label}
              aria-pressed={period === i}
              className={pill(period === i)}
              onClick={() => {
                setSharing(false);
                setPeriod(i);
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div
            className="flex items-center gap-1 rounded-full bg-elevated/60 p-1"
            role="group"
            aria-label={t("Source")}
          >
            {(["Trakt", "Simkl"] as const).map((s) => (
              <button
                type="button"
                key={s}
                aria-pressed={s === source}
                className={pill(s === source)}
                onClick={() => choose(s)}
              >
                {s}
              </button>
            ))}
          </div>
          <select
            className={field}
            value={kind}
            aria-label={t("Filter")}
            onChange={(e) => {
              setKind(e.target.value);
              setSharing(false);
            }}
          >
            <option value="all">{t("All")}</option>
            <option value="movie">{t("Movies")}</option>
            <option value="series">{t("Series")}</option>
            <option value="anime">{t("Anime")}</option>
            <option value="other">{t("stats.noAnime")}</option>
          </select>
        </div>
      </div>
      {period === 5 && (
        <div className="flex flex-wrap justify-center gap-3">
          <label>
            {t("Start")}{" "}
            <input
              className={field}
              type="date"
              max={to || today}
              value={from}
              onChange={(e) => setFrom(e.target.value)}
            />
          </label>
          <label>
            {t("End")}{" "}
            <input
              className={field}
              type="date"
              min={from}
              max={today}
              value={to}
              onChange={(e) => setTo(e.target.value)}
            />
          </label>
        </div>
      )}
      {open && <Modal onClose={() => setOpen(false)} />}
      {!account.isConnected ? (
        <div className={panel + " flex flex-col items-center gap-5 py-14"}>
          <MonitorPlay size={44} className="text-accent" />
          <button type="button" className={pill(true)} onClick={() => setOpen(true)}>
            {source === "Trakt" ? t("Connect Trakt") : t("Connect Simkl")}
          </button>
        </div>
      ) : !valid ? (
        <p role="alert">
          {t("Start")} ≤ {t("End")} ≤ {today}
        </p>
      ) : (
        <StatsScope.Provider value={scope + "/" + JSON.stringify([source, period, start, end])}>
          <Dashboard
            active={active}
            split={split}
            setSplit={setSplit}
            kind={kind}
            labels={labels}
            autoShare={sharing}
            changePeriod={(i) => {
              setSharing(i !== 5);
              setPeriod(i);
            }}
            period={period}
            key={[source, account.username, period, start, end].join("/")}
            source={source}
            start={start}
            end={end}
          />
        </StatsScope.Provider>
      )}
    </section>
  );
}

type ChartMode = { split: boolean; setSplit: (value: boolean) => void };
function Dashboard({
  active,
  split,
  setSplit,
  kind,
  source,
  start,
  end,
  period,
  labels,
  changePeriod,
  autoShare,
}: ChartMode & {
  active: boolean;
  kind: string;
  period: number;
  labels: string[];
  changePeriod: (i: number) => void;
  autoShare: boolean;
  source: Source;
  start: string;
  end: string;
}) {
  const t = useT();
  const language = useUiLanguage();
  const [confirmClear, askClear] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [cleared, setCleared] = useState(false);
  const [revision, refresh] = useState(0);
  const [result, setResult] = useState<Result>();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const manual = useRef(0);
  const [visible, setVisible] = useState(() => !document.hidden);
  useEffect(() => {
    const update = () => setVisible(!document.hidden);
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);
  const enabled = active && visible && !cleared && !clearing;
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const { signal } = controller;
    let timer: number;
    let running = false;
    const interval = 900000;
    async function run() {
      if (signal.aborted || running) return;
      running = true;
      window.clearTimeout(timer);
      setLoading(true);
      setError("");
      let next = Date.now() + interval;
      const force = manual.current !== revision;
      manual.current = revision;
      try {
        const data = await historyFor(
          source,
          previousRange(period, start, end)?.from ?? start,
          end,
          force,
          signal,
          (saved) => {
            if (!signal.aborted)
              setResult((old) => (old && old.synced >= saved.synced ? old : saved));
          },
          start,
        );
        if (signal.aborted) return;
        setResult(data);
        next =
          data.retryAt ??
          (data.fallback || data.partial ? Date.now() + interval : data.synced + interval);
      } catch (err) {
        if (signal.aborted) return;
        const failure = syncFailure(err);
        setError(failure.fallback);
        next = failure.retryAt ?? next;
      } finally {
        running = false;
        if (!signal.aborted) {
          setLoading(false);
          timer = window.setTimeout(
            run,
            Math.max(1000, Math.min(2147483647, next - Date.now() + 100)),
          );
        }
      }
    }
    timer = window.setTimeout(run, 100);
    window.addEventListener("online", run);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
      window.removeEventListener("online", run);
    };
  }, [enabled, source, start, end, revision, period]);
  const rows = useMemo(
    () => result?.rows.filter((row) => matchesKind(row, kind)) ?? [],
    [result, kind],
  );
  const stats = useMemo(() => summarize(rows, start, end), [rows, start, end]);
  const genres = useGenres(stats.works, source === "Simkl", !enabled);
  const [query, setQuery] = useStatsState("query", "");
  const [sort, setSort] = useStatsState("sort", "duration");
  const works = useMemo(
    () =>
      [...stats.works].sort((a, b) =>
        sort === "duration"
          ? b.minutes - a.minutes
          : sort === "count"
            ? b.count - a.count
            : sort === "first"
              ? a.first.localeCompare(b.first)
              : b.latest.localeCompare(a.latest),
      ),
    [stats.works, sort],
  );
  const series = works.filter((w) => w.type === "series");
  const movies = works.filter((w) => w.type === "movie");
  const sum = (list: Stats["works"]) => list.reduce((n, w) => n + w.minutes, 0);
  const hour = useMemo(
    () =>
      new Intl.NumberFormat(language, {
        style: "unit",
        unit: "hour",
        unitDisplay: "short",
      }),
    [language],
  );
  const minute = useMemo(
    () =>
      new Intl.NumberFormat(language, {
        style: "unit",
        unit: "minute",
        unitDisplay: "short",
      }),
    [language],
  );
  function duration(n: number) {
    if (!n) return "—";
    return [n >= 60 ? hour.format(Math.floor(n / 60)) : "", n % 60 ? minute.format(n % 60) : ""]
      .filter(Boolean)
      .join(" ");
  }
  const first = start || works.reduce((day, w) => (day < w.first ? day : w.first), end);
  const days = 1 + Math.round((Date.parse(end) - Date.parse(first)) / 86400000);
  const report = useMemo(
    () =>
      activityFor(
        stats.events,
        period,
        first,
        end,
        language,
        [t("stats.night"), t("stats.morning"), t("stats.afternoon"), t("stats.evening")],
        true,
      ),
    [stats, period, first, end, language, t],
  );
  const index = report.peaks.length - 1;
  const [when, amount] = report.peaks[index] ?? ["", 0];
  const trend = useMemo(
    () =>
      comparisons(
        rows,
        period,
        start,
        end,
        stats,
        index,
        when,
        amount,
        Boolean(result?.partial || result?.fallback),
      ),
    [rows, period, start, end, stats, index, when, amount, result],
  );
  const peakTitle = [t("stats.hour"), t("stats.day"), t("stats.bestWeek"), t("stats.month")][index];
  const dateLabel = useMemo(
    () =>
      new Intl.DateTimeFormat(language, {
        calendar: "gregory",
        month: "short",
        day: "numeric",
        weekday: "short",
      }),
    [language],
  );
  const monthLabel = useMemo(
    () =>
      new Intl.DateTimeFormat(language, {
        calendar: "gregory",
        month: "long",
        year: "numeric",
      }),
    [language],
  );
  const peakValue = !amount
    ? "—"
    : index === 0
      ? when
      : index === 1
        ? dateLabel.format(new Date(when + "T12:00:00"))
        : index === 2
          ? t("stats.weekNumber") +
            " " +
            (1 + Math.floor((Date.parse(when) - Date.parse(first)) / 604800000))
          : monthLabel.format(new Date(when + "-01T12:00:00"));
  const peakDate = !amount ? "—" : index === 0 ? first : when;
  const timedFilms = stats.events.filter((row) => row.movie?.runtime).length;
  return (
    <>
      <div className="flex flex-wrap items-center gap-3 text-xs text-ink-muted">
        <span className="inline-flex items-center gap-2">
          <i className="size-2 rounded-full bg-success" />
          {source}
        </span>
        <span>
          {t("Cache")} · {minute.format(15)}
        </span>
        <span dir="ltr">10 API / {minute.format(15)}</span>
        <div className="ms-auto flex items-center gap-3">
          {result && <bdi>{new Date(result.synced).toLocaleString(language)}</bdi>}
          {result && works.length > 0 && enabled && (
            <ShareSummary
              auto={autoShare && !loading && enabled}
              stats={stats}
              range={first + " – " + end}
              source={
                kind === "all"
                  ? source
                  : source +
                    " · " +
                    t(
                      (
                        {
                          anime: "Anime",
                          other: "stats.noAnime",
                          series: "Series",
                          movie: "Movies",
                        } as Record<string, string>
                      )[kind],
                    )
              }
              duration={duration}
              peak={[peakTitle, peakValue, duration(amount)].join(" · ")}
              partial={result.partial}
              period={period}
              labels={labels}
              choose={changePeriod}
            />
          )}
          {confirmClear ? (
            <>
              <button
                type="button"
                disabled={clearing}
                onClick={async () => {
                  setClearing(true);
                  try {
                    await clearStatsGenres();
                    await clearStatsHistory(source);
                    setResult(undefined);
                    setError("");
                    setCleared(true);
                  } catch {
                    setError("stats.storage");
                  } finally {
                    askClear(false);
                    setClearing(false);
                  }
                }}
              >
                {t("Confirm")}
              </button>
              <button type="button" disabled={clearing} onClick={() => askClear(false)}>
                {t("Cancel")}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="text-xs text-ink-muted hover:text-ink"
                disabled={loading || cleared}
                onClick={() => askClear(true)}
              >
                {t("stats.clear")}
              </button>
              <RefreshButton
                spinning={loading}
                onClick={() => {
                  setCleared(false);
                  refresh((v) => v + 1);
                }}
              />
            </>
          )}
        </div>
      </div>
      {confirmClear && (
        <p role="status">
          {t("stats.clearScope")} · {source}
        </p>
      )}
      {cleared && <p role="status">{t("stats.cleared")}</p>}
      {error && <p role="alert">{t(error)}</p>}
      {result?.fallback && (
        <p role="status">
          {t(result.fallback)} · {t("Cache")}
        </p>
      )}
      {result?.volatile && <p role="status">{t("stats.storage")}</p>}
      {result?.partial && <p role="status">{t("stats.partial")}</p>}
      {stats.missing > 0 && (
        <p>
          {t("stats.missing")} · {stats.missing}
        </p>
      )}
      {!result ? (
        loading && <p role="status">{t("Loading")}…</p>
      ) : !works.length ? (
        <div className={panel}>{t("No results found.")}</div>
      ) : (
        <>
          <StatisticsCards
            kind={kind}
            trend={trend}
            periodIndex={period}
            peakIndex={index}
            animeSeries={sum(series.filter((w) => w.anime))}
            animeFilms={sum(movies.filter((w) => w.anime))}
            peakTitle={peakTitle}
            peakValue={peakValue}
            peakDate={peakDate}
            peakMinutes={amount}
            first={first}
            end={end}
            days={days}
            source={source}
            duration={duration}
            seriesMinutes={sum(series)}
            filmMinutes={sum(movies)}
            episodes={stats.episodes}
            series={series.length}
            films={movies.length}
            timedFilms={timedFilms}
          />
          <div className="watch-panels grid gap-4 lg:grid-cols-2">
            <Genres model={genres} duration={duration} />
            <Charts
              report={report}
              kind={kind}
              split={split}
              setSplit={setSplit}
              duration={duration}
            />
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <h3 className="text-lg font-bold">
              {t("Watched")} · {works.filter(genres.matches).length}
            </h3>
            <input
              type="search"
              data-tv-text-field=""
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("Search")}
              aria-label={t("Search")}
              className={field + " ms-auto w-52 max-w-full"}
            />
            <select
              aria-label={t("Sort")}
              className={field}
              value={sort}
              onChange={(e) => setSort(e.target.value)}
            >
              <option value="duration">{t("Duration")} ↓</option>
              <option value="count">{t("Activity")} ↓</option>
              <option value="latest">{t("Newest")}</option>
              <option value="first">{t("Oldest")}</option>
            </select>
          </div>
          <div
            className={
              kind === "movie" || kind === "series"
                ? "grid grid-cols-1"
                : "grid grid-cols-1 gap-10 lg:gap-16 lg:grid-cols-2"
            }
            dir="rtl"
          >
            {kind !== "movie" && (
              <Shelf
                query={query}
                individual={stats.individual.filter(genres.matches)}
                label={kind === "anime" ? t("stats.animeSeries") : t("Series")}
                works={series.filter(genres.matches)}
                duration={duration}
              />
            )}
            {kind !== "series" && (
              <Shelf
                query={query}
                label={kind === "anime" ? t("stats.animeMovies") : t("Movies")}
                works={movies.filter(genres.matches)}
                duration={duration}
              />
            )}
          </div>
        </>
      )}
    </>
  );
}

function Charts({
  report,
  kind,
  split,
  setSplit,
  duration,
}: ChartMode & {
  duration: (minutes: number) => string;
  kind: string;
  report: ReturnType<typeof activityFor>;
}) {
  const language = useUiLanguage();
  const hours = useMemo(
    () =>
      new Intl.NumberFormat(language, {
        maximumFractionDigits: 1,
        style: "unit",
        unit: "hour",
        unitDisplay: "narrow",
      }),
    [language],
  );
  const t = useT();
  const { activity, mode } = report;
  if (!activity.length) return <div className={panel}>{t("No results found.")}</div>;
  const gridTemplateColumns = "repeat(" + activity.length + ",minmax(0,1fr))";
  const categories = !split
    ? [{ key: "minutes" as const, label: t("Watch time") }]
    : (
        [
          { key: "series", label: t("Series") },
          { key: "movie", label: t("Movies") },
          { key: "anime", label: t("Anime") },
        ] as const
      ).filter((c) => kind === "all" || kind === c.key || (kind === "other" && c.key !== "anime"));
  const peak = Math.max(1, ...activity.flatMap((d) => categories.map((c) => d[c.key])));
  return (
    <div className={panel + " watch-activity flex min-w-0 flex-col"}>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <strong className="me-auto text-base">
          {t("Activity")}
          {mode === 2 ? " · " + t("stats.weekLabel") : ""}
        </strong>
        <div className="flex rounded-xl border border-edge-soft p-1 text-sm font-semibold">
          {[false, true].map((v) => (
            <button
              type="button"
              key={String(v)}
              aria-pressed={split === v}
              className={
                "rounded-lg px-3 py-1 " + (split === v ? "bg-accent text-canvas" : "text-ink-muted")
              }
              onClick={() => setSplit(v)}
            >
              {v ? t("stats.separate") : t("stats.combined")}
            </button>
          ))}
        </div>
      </div>
      <div className="mb-2 flex flex-wrap gap-4 text-xs text-ink-muted">
        {categories.map((c) => (
          <span key={c.key}>
            <i className={"inline-block size-2 rounded-full watch-" + c.key} /> {c.label}
          </span>
        ))}
      </div>
      <div
        className="grid flex-1 border-b border-edge-soft text-center text-xs"
        style={{
          gridTemplateColumns,
          background:
            "repeating-linear-gradient(to top,var(--color-edge-soft) 0 1px,transparent 1px 40px)",
        }}
      >
        {activity.map((d, i) => (
          <div key={i} className="flex min-h-40 items-end justify-center gap-1">
            {categories
              .map((c) => d[c.key])
              .map((n, j) => (
                <div
                  key={categories[j].key}
                  title={d.label + " · " + categories[j].label + " · " + (split ? n : duration(n))}
                  className={"relative min-w-0 flex-1 max-w-6 rounded-t watch-" + categories[j].key}
                  style={{ height: (n / peak) * 84 + "%", minHeight: n > 0 ? 3 : 0 }}
                >
                  {n > 0 && (
                    <span className="absolute -top-5 inset-x-0 text-center whitespace-nowrap">
                      {split ? n : activity.length > 6 ? hours.format(n / 60) : duration(n)}
                    </span>
                  )}
                </div>
              ))}
          </div>
        ))}
      </div>
      <div style={{ gridTemplateColumns }} className="mt-2 grid text-center text-xs text-ink-muted">
        {activity.map((_, i) => (
          <span key={i}>{activity[i].label}</span>
        ))}
      </div>
    </div>
  );
}

function Shelf({
  query,
  label,
  works: grouped,
  individual,
  duration,
}: {
  query: string;
  individual?: Stats["works"];
  label: string;
  works: Stats["works"];
  duration: (n: number) => string;
}) {
  const t = useT();
  const { openMeta } = useViewActions();
  const [limit, setLimit] = useStatsState(individual ? "seriesLimit" : "movieLimit", 6);
  const [ungroup, setUngroup] = useStatsState(individual ? "ungroup" : "filmUngroup", false);
  const language = useUiLanguage();
  const sentinel = useRef<HTMLDivElement>(null);
  const pool = ungroup && individual ? individual : grouped;
  const search = query.trim().toLocaleLowerCase(language).split(/\s+/).filter(Boolean);
  const works = search.length
    ? pool.filter((w) => {
        const episode = w.episode
          ? " S" + (w.episode.season ?? "") + "E" + (w.episode.number ?? "")
          : "";
        const text = (w.name + episode + " " + w.latest).toLocaleLowerCase(language);
        return search.every((token) => text.includes(token));
      })
    : pool;
  const previousQuery = useRef(query);
  useEffect(() => {
    if (previousQuery.current !== query) setLimit(6);
    previousQuery.current = query;
  }, [query, setLimit]);
  useEffect(() => {
    const node = sentinel.current;
    if (!node || limit >= works.length) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          setLimit((n) => n + 12);
        }
      },
      { rootMargin: "0px 0px 300px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [limit, works.length, ungroup, query]);
  const longest = works.reduce((max, w) => Math.max(max, w.minutes), 1);
  return (
    <section dir={isRtl(language) ? "rtl" : "ltr"} className="min-w-0">
      <h4 className="mb-3 flex items-center gap-3 text-base font-semibold">
        {ungroup ? t("stats.episodes") : label}
        <span className="rounded-full bg-accent-soft px-3 text-sm text-accent">{works.length}</span>
        {individual && (
          <label className="ms-auto flex items-center gap-2 text-sm font-normal">
            <input
              type="checkbox"
              className="size-4 accent-accent"
              checked={ungroup}
              onChange={(e) => {
                setUngroup(e.target.checked);
                setLimit(6);
              }}
            />
            {t("stats.ungroup")}
          </label>
        )}
      </h4>
      {!works.length && <p className="text-ink-muted">{t("No results found.")}</p>}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {works.slice(0, limit).map((w) => {
          const src = w.poster
            ? "https://simkl.in/posters/" + encodeURIComponent(w.poster) + "_m.jpg"
            : w.imdb
              ? "https://images.metahub.space/background/medium/" + w.imdb + "/img"
              : null;
          return (
            <button
              type="button"
              key={w.key}
              disabled={!w.imdb}
              onClick={() =>
                w.imdb &&
                openMeta(
                  { id: w.imdb, name: w.name, type: w.type },
                  w.episode?.season != null && w.episode.number != null
                    ? { episodeHint: { season: w.episode.season, episode: w.episode.number } }
                    : undefined,
                )
              }
              className="overflow-hidden rounded-xl border border-edge-soft bg-elevated/50 text-start transition-colors enabled:hover:border-accent"
            >
              <div className="relative grid aspect-video place-items-center overflow-hidden bg-accent-soft text-accent">
                <Film />
                {src && (
                  <img
                    className="absolute inset-0 size-full object-cover object-[center_30%]"
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    src={src}
                    alt=""
                    onError={(e) => {
                      e.currentTarget.hidden = true;
                    }}
                  />
                )}
                {w.anime && (
                  <span className="absolute start-2 top-2 rounded-md bg-canvas/90 px-2 py-1 text-xs font-semibold text-ink">
                    {t("Anime")}
                  </span>
                )}
              </div>
              <div className="p-3">
                <div dir="auto" className="truncate font-bold" title={w.name}>
                  {w.name}
                </div>
                <div className="mt-2 flex flex-wrap gap-1 text-xs text-ink-muted">
                  <span title={w.missing ? t("stats.missing") + " · " + w.missing : undefined}>
                    {w.minutes ? duration(w.minutes) : t("stats.missing")}
                  </span>
                  {w.episode ? (
                    <bdi dir="ltr">
                      {w.episode.season != null ? "S" + w.episode.season + " " : ""}
                      {w.episode.number != null ? "E" + w.episode.number : t("Episodes")}
                    </bdi>
                  ) : (
                    (w.type === "series" || w.count > 1) && (
                      <span>
                        · {w.type === "series" ? t("Episodes") : "×"} {w.count}
                      </span>
                    )
                  )}
                </div>
                <div className="my-2 h-1 rounded-full bg-raised">
                  <div
                    className="h-full rounded-full bg-accent"
                    style={{ width: (w.minutes / longest) * 100 + "%" }}
                  />
                </div>
                <bdi className="text-xs text-ink-muted">
                  {w.watchedAt
                    ? new Date(w.watchedAt).toLocaleString(language, {
                        calendar: "gregory",
                        dateStyle: "short",
                        timeStyle: "short",
                      })
                    : w.latest}
                </bdi>
              </div>
            </button>
          );
        })}
      </div>
      {limit < works.length && <div ref={sentinel} aria-hidden className="h-px" />}
    </section>
  );
}
