import type { ReactNode } from "react";
import {
  Calendar,
  Clock3,
  Film,
  Monitor,
  Sparkles,
  TrendingUp,
  ChartNoAxesCombined,
  Tv,
  type LucideIcon,
} from "lucide-react";
import { useT, useUiLanguage } from "@/lib/i18n";
import "./statistics-cards.css";

function Card({
  icon: Icon,
  label,
  value,
  children,
  trend,
}: {
  icon: LucideIcon;
  label: string;
  value: ReactNode;
  children: ReactNode;
  trend?: ReactNode;
}) {
  return (
    <article className="watch-metric">
      <h3>
        <Icon size={21} aria-hidden />
        {label}
      </h3>
      <div className="watch-metric-value">{value}</div>
      {trend}
      <div className="watch-metric-details">{children}</div>
    </article>
  );
}

function Detail({
  icon: Icon,
  label,
  children,
}: {
  icon?: LucideIcon;
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="watch-detail">
      {Icon && <Icon size={18} aria-hidden />}
      <span>{label}</span>
      {children}
    </div>
  );
}

function Trend({ value, label }: { value: number | null; label: string }) {
  const locale = useUiLanguage();
  const sign = value === null || value === 0 ? "flat" : value > 0 ? "up" : "down";
  return (
    <div className="watch-trend">
      <bdi dir="ltr" data-sign={sign}>
        {sign === "up" ? "↑ " : sign === "down" ? "↓ " : ""}
        {value === null
          ? "—"
          : new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(Math.abs(value)) +
            "%"}
      </bdi>
      <span>{label}</span>
    </div>
  );
}
type Props = {
  kind: string;
  trend: ReturnType<typeof import("./statistics-comparison").comparisons>;
  periodIndex: number;
  peakIndex: number;
  animeFilms: number;
  animeSeries: number;
  peakTitle: string;
  peakValue: string;
  peakDate: string;
  peakMinutes: number;
  first: string;
  end: string;
  days: number;
  source: string;
  duration: (value: number) => string;
  seriesMinutes: number;
  filmMinutes: number;
  episodes: number;
  series: number;
  films: number;
  timedFilms: number;
};
export function StatisticsCards({
  kind,
  trend,
  periodIndex,
  peakIndex,
  animeFilms,
  animeSeries,
  peakTitle,
  peakValue,
  peakDate,
  peakMinutes,
  first,
  end,
  days,
  source,
  duration,
  seriesMinutes,
  filmMinutes,
  episodes,
  series,
  films,
  timedFilms,
}: Props) {
  const t = useT();
  const locale = useUiLanguage();
  const total = seriesMinutes + filmMinutes;
  const split = [
    { key: "series", name: t("Series"), time: seriesMinutes - animeSeries },
    { key: "movie", name: t("Movies"), time: filmMinutes - animeFilms },
    { key: "anime", name: t("Anime"), time: animeSeries + animeFilms },
  ].filter((x) => x.time > 0);
  let acc = 0;
  const parts = split.map((x) => {
    const prev = acc;
    acc += x.time;
    return { ...x, pct: Math.round((acc * 100) / total) - Math.round((prev * 100) / total) };
  });
  const prior = [
    t("stats.prevHour"),
    t("stats.prevDay"),
    t("stats.prevWeek"),
    t("stats.prevMonth"),
    t("stats.prevYear"),
    t("stats.prevPeriod"),
  ];
  const dailyLabel = prior[periodIndex === 5 ? 5 : periodIndex + 1];
  const period = new Intl.NumberFormat(locale, {
    style: "unit",
    unit: "day",
    unitDisplay: "long",
  }).format(days);
  const average = timedFilms ? Math.round(filmMinutes / timedFilms) : 0;
  const plural = new Intl.PluralRules(locale);
  function count(n: number, single: string, multiple: string) {
    if (locale !== "ar") return String(n);
    if (n === 2)
      return single === t("Movie")
        ? t("stats.dualMovies")
        : single === t("Episode")
          ? t("stats.dualEpisodes")
          : t("stats.dualSeries");
    const suffix = plural.select(n) === "few" ? multiple : single;
    return n + " " + suffix;
  }
  return (
    <div className="watch-metrics">
      <div className="watch-metric-row">
        <Card
          trend={trend && <Trend value={trend.peak} label={prior[peakIndex]} />}
          label={peakTitle}
          icon={ChartNoAxesCombined}
          value={peakValue}
        >
          {trend ? (
            <Detail icon={Calendar} label={t("Previous")}>
              <bdi>{duration(trend.peakPrevious ?? 0)}</bdi>
            </Detail>
          ) : (
            <Detail icon={Calendar} label={t("stats.peakDate")}>
              <bdi dir="ltr">{peakDate}</bdi>
            </Detail>
          )}
          <Detail icon={Clock3} label={t("Watch time")}>
            <bdi>{duration(peakMinutes)}</bdi>
          </Detail>
        </Card>
        <Card label={t("stats.estimated")} icon={Clock3} value={duration(total)}>
          <Detail label={t("stats.split")}>
            {total ? (
              <>
                <div className="watch-split">
                  {parts.map((x) => (
                    <div
                      className={"watch-" + x.key}
                      key={x.key}
                      title={x.name + " " + x.pct + "%"}
                      style={{ width: (x.time * 100) / total + "%" }}
                    />
                  ))}
                </div>
                <small>
                  {parts.map((x) => (
                    <bdi key={x.key}>
                      {x.name}&nbsp;{x.pct}%
                    </bdi>
                  ))}
                </small>
              </>
            ) : (
              <bdi>—</bdi>
            )}
          </Detail>
          <Detail label={t("stats.active")}>
            <strong>{source}</strong>
          </Detail>
        </Card>
        {kind !== "movie" && (
          <Card
            label={t("stats.episodes")}
            icon={Monitor}
            value={count(episodes, t("Episode"), t("stats.episodePlural"))}
          >
            <Detail label={t("stats.seriesTime")} icon={Clock3}>
              <bdi>{duration(seriesMinutes)}</bdi>
            </Detail>
            <Detail label={t("stats.shows")} icon={Tv}>
              <bdi>{count(series, t("stats.show"), t("stats.seriesPlural"))}</bdi>
            </Detail>
          </Card>
        )}
        {kind !== "series" && (
          <Card
            label={t("stats.films")}
            icon={Film}
            value={count(films, t("Movie"), t("stats.moviePlural"))}
          >
            <Detail label={t("Average runtime")} icon={Sparkles}>
              <bdi>{duration(average)}</bdi>
            </Detail>
            <Detail label={t("stats.filmTime")} icon={Film}>
              <bdi>{duration(filmMinutes)}</bdi>
            </Detail>
          </Card>
        )}
        <Card
          trend={trend && <Trend value={trend.daily} label={dailyLabel} />}
          label={t("stats.daily")}
          icon={TrendingUp}
          value={duration(Math.round(total / Math.max(1, days)))}
        >
          {trend && (
            <Detail label={t("stats.prevAvg")} icon={Clock3}>
              <bdi>{duration(Math.round(trend.previous ?? 0))}</bdi>
            </Detail>
          )}
          <Detail label={t("stats.period")} icon={Calendar}>
            {trend ? (
              <bdi title={first + " – " + end}>{period}</bdi>
            ) : (
              <bdi dir="ltr">{first === end ? end : first + " – " + end}</bdi>
            )}
          </Detail>
        </Card>
      </div>
    </div>
  );
}
