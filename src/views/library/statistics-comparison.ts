import { localDay, summarize, type Play } from "./statistics";

function shift(day: string, days: number) {
  const date = new Date(day + "T12:00:00");
  date.setDate(date.getDate() + days);
  return localDay(date);
}
function lengthOf(start: string, end: string) {
  return Math.round((Date.parse(end) - Date.parse(start)) / 86400000) + 1;
}
function priorMonth(day: string) {
  const date = new Date(day + "T12:00:00");
  date.setMonth(date.getMonth() - 1, 1);
  return localDay(date);
}

// Match elapsed days, clamping to the end of the previous calendar period.
export function previousRange(period: number, start: string, end: string) {
  if (period === 4) return null;
  const days = lengthOf(start, end);
  const from =
    period === 3
      ? String(Number(start.slice(0, 4)) - 1) + "-01-01"
      : period === 2
        ? priorMonth(start)
        : shift(start, -(period === 1 ? 7 : days));
  const last = shift(start, -1);
  const through = shift(from, days - 1);
  return { from, through: through < last ? through : last };
}
export function changePercent(value: number, previous: number) {
  if (previous <= 0) return null;
  return Math.round((value / previous - 1) * 1000) / 10;
}
export function comparisons(
  rows: Play[],
  period: number,
  start: string,
  end: string,
  current: ReturnType<typeof summarize>,
  index: number,
  when: string,
  amount: number,
  unreliable: boolean,
) {
  const range = previousRange(period, start, end);
  if (!range) return null;
  const unavailable = { daily: null, peak: null, previous: null, peakPrevious: null };
  if (unreliable || !when || current.missing) return unavailable;
  const previous = summarize(rows, range.from, range.through);
  const average = previous.minutes / lengthOf(range.from, range.through);
  const daily = previous.missing
    ? null
    : changePercent(current.minutes / lengthOf(start, end), average);
  let prior: Play[];
  if (index === 0) {
    const boundary = new Date(start + "T" + when + ":00").getTime();
    prior = rows.filter((row) => {
      const at = Date.parse(row.watched_at);
      return at >= boundary - 3600000 && at < boundary;
    });
  } else {
    const anchor = index === 3 ? when + "-01" : when;
    const before = index === 3 ? priorMonth(anchor) : shift(anchor, index === 2 ? -7 : -1);
    const last =
      index === 3
        ? shift(shift(anchor, 32).slice(0, 7) + "-01", -1)
        : shift(anchor, index === 2 ? 6 : 0);
    const actual = anchor < start ? start : anchor;
    const through = end < last ? end : last;
    const matched = shift(before, lengthOf(actual, through) - 1);
    prior = summarize(rows, before, matched < anchor ? matched : shift(anchor, -1)).events;
  }
  const peakBase = summarize(prior, "", "9999-12-31");
  return {
    daily,
    peak: peakBase.missing ? null : changePercent(amount, peakBase.minutes),
    previous: previous.missing ? null : average,
    peakPrevious: peakBase.missing ? null : peakBase.minutes,
  };
}
