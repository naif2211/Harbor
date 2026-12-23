import assert from "node:assert/strict";
import test from "node:test";
import { windowState } from "../src/views/library/statistics-quota.ts";
import { compact, gaps } from "../src/views/library/statistics-store.ts";
import { summarize, activityFor, matchesKind } from "../src/views/library/statistics.ts";

test("stats budget releases one slot at the oldest request's expiry", () => {
  const times = Array.from({ length: 10 }, (_, i) => 100 + i * 500).reverse();
  for (const ttl of [900000, 86400000]) {
    assert.equal(windowState(times, ttl + 99, ttl).retryAt, ttl + 100);
    const released = windowState(times, ttl + 100, ttl);
    assert.equal(released.live.length, 9);
    assert.equal(released.retryAt, 0);
    assert.equal(windowState([...released.live, ttl + 100], ttl + 101, ttl).retryAt, ttl + 600);
  }
});
test("stats can resume missing history without re-fetching covered pages", () => {
  const covered = compact([
    [800, 1000],
    [600, 800],
    [300, 400],
  ]);
  assert.deepEqual(gaps(0, 1100, covered), [
    [1000, 1100],
    [400, 600],
    [0, 300],
  ]);
  assert.deepEqual(gaps(650, 970, covered), []);
});
const show = { title: "Fixture", runtime: 40, ids: { trakt: 12 } };
test("ungrouped episodes retain their genre parent and use absolute watch times", () => {
  const rows = ["2025-03-01T13:00:00+05:00", "2025-03-01T10:00:00Z"].map((watched_at, id) => ({
    id,
    watched_at,
    show,
    episode: { number: id + 1 },
  }));
  const stats = summarize(rows, "2025-02-27", "2025-03-03");
  assert.deepEqual(
    stats.individual.map((w) => w.episode.number),
    [2, 1],
  );
  assert.ok(stats.individual.every((w) => w.groupKey === stats.works[0].key));
});
test("each stats activity total respects the selected type, including anime", () => {
  const rows = [
    { show, episode: { runtime: 30 } },
    { movie: { ...show, runtime: 90 } },
    { show: { ...show, anime: true, ids: { trakt: 13 } }, episode: {} },
  ].map((row, id) => ({ ...row, id, watched_at: "2025-01-02T12:00:00" }));
  for (const [kind, minutes] of Object.entries({
    all: 160,
    movie: 90,
    series: 30,
    anime: 40,
    other: 120,
  })) {
    const stats = summarize(
      rows.filter((row) => matchesKind(row, kind)),
      "2025-01-01",
      "2025-01-07",
    );
    const report = activityFor(stats.events, 1, "2025-01-01", "2025-01-07", "en", []);
    assert.equal(
      report.activity.reduce((sum, b) => sum + b.minutes, 0),
      minutes,
    );
  }
});
