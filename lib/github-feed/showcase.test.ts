import assert from "node:assert/strict";
import { test } from "node:test";

import { githubFeedSchema } from "@/lib/settings/schema";

import { calendarDate, SHOWCASE_EVENTS, SHOWCASE_REPOS, toShowcase } from "./showcase";
import type { GitHubSnapshot, RepoSnapshot } from "./types";
import { buildFeed } from "./view";

// Synthetic fixtures only: never a real private repo name.
const repo = (id: number, name: string, extra: Partial<RepoSnapshot> = {}): RepoSnapshot => ({
  id,
  name,
  url: `https://github.com/owner/${name}`,
  description: null,
  language: "TypeScript",
  topics: [],
  stars: 1,
  forks: 0,
  updatedAt: "2026-01-01T00:00:00Z",
  pushedAt: `2026-01-${String(10 + id).padStart(2, "0")}T00:00:00Z`,
  isPrivate: false,
  isFork: false,
  isArchived: false,
  ...extra,
});

const snapshot: GitHubSnapshot = {
  fetchedAt: "2026-12-16T00:00:00Z",
  source: "token",
  user: { login: "owner", name: "O", url: "https://github.com/owner", avatarUrl: "a", bio: null, followers: 7, following: 2, publicRepos: 5, privateRepos: 9 },
  repos: [
    repo(1, "public-one", { language: "Go", stars: 4 }),
    repo(2, "public-two"),
    repo(3, "secret-alpha", { isPrivate: true }),
    repo(4, "a-fork", { isFork: true }),
    repo(5, "old-thing", { isArchived: true }),
  ],
  events: [
    { id: "e1", type: "PushEvent", repo: "owner/public-one", createdAt: "2026-12-15T10:00:00Z", isPublic: true },
    { id: "e2", type: "PushEvent", repo: "owner/public-one", createdAt: "2026-12-15T09:00:00Z", isPublic: true },
    { id: "e3", type: "PushEvent", repo: "owner/secret-alpha", createdAt: "2026-12-14T00:00:00Z", isPublic: false },
    { id: "e4", type: "WatchEvent", repo: "someone/else", createdAt: "2026-12-13T00:00:00Z", isPublic: true },
    { id: "e5", type: "CreateEvent", repo: "owner/public-two", createdAt: "2026-12-12T00:00:00Z", isPublic: true },
  ],
  contributions: {
    total: 9,
    weeks: [
      [
        { date: "2026-11-29", count: 0 },
        { date: "2026-11-30", count: 1 },
      ],
      [
        { date: "2026-12-01", count: 2 },
        { date: "2026-12-02", count: 6 },
        { date: "2026-12-03", count: 0 },
      ],
    ],
  },
};

const settings = (value: Partial<ReturnType<typeof githubFeedSchema.parse>> = {}) => githubFeedSchema.parse(value);
const show = (value = {}) => toShowcase(buildFeed(snapshot, settings({ showPrivateEvents: true, ...value })));

test("private repos stay off the public page even when the feed shows them", () => {
  const out = show({ shownPrivate: [3] });
  const body = JSON.stringify(out);
  assert.ok(!body.includes("secret-alpha"), "no private repo name");
  assert.ok(!body.includes("\"9\"") && !("privateRepos" in out), "no private repo count");
  assert.deepEqual(out.repos.map((r) => r.name), ["public-two", "public-one"]);
});

test("forks and archived repos are left out; featured order comes first", () => {
  assert.deepEqual(show({ featured: [1] }).repos.map((r) => r.name), ["public-one", "public-two"]);
});

test("a repo hidden in the admin disappears with its activity", () => {
  const out = show({ hidden: [1] });
  assert.ok(!JSON.stringify(out).includes("public-one"));
  assert.deepEqual(out.activity.map((a) => a.repo), ["owner/public-two"]);
});

test("activity: public only, known kinds only, same-day repeats merged", () => {
  const out = show();
  assert.deepEqual(
    out.activity.map((a) => [a.verb, a.repo, a.count, a.url]),
    [
      ["Pushed to", "owner/public-one", 2, "https://github.com/owner/public-one"],
      ["Created", "owner/public-two", 1, "https://github.com/owner/public-two"],
    ]
  );
});

test("activity is newest first even when the feed is not", () => {
  const shuffled = { ...snapshot, events: [snapshot.events[4], snapshot.events[0]] };
  assert.deepEqual(toShowcase(buildFeed(shuffled, settings())).activity.map((a) => a.date), ["2026-12-15", "2026-12-12"]);
});

test("a repo name that is not owner/name is never turned into a link", () => {
  const bad = { ...snapshot, events: [{ id: "x", type: "PushEvent", repo: "owner/../../evil", createdAt: "2026-12-15T00:00:00Z", isPublic: true }] };
  assert.equal(toShowcase(buildFeed(bad, settings())).activity.length, 0);
});

test("calendar: weekday slots, intensity levels, streak and best day", () => {
  const cal = show().calendar!;
  assert.equal(cal.total, 9);
  assert.deepEqual(cal.weeks[0], [0, 1, null, null, null, null, null]); // Sun 29, Mon 30
  assert.deepEqual(cal.weeks[1].slice(2, 5), [cal.weeks[1][2], cal.weeks[1][3], 0]);
  assert.ok(cal.weeks[1][3]! > cal.weeks[1][2]!, "6 reads darker than 2");
  assert.equal(cal.longestStreak, 3);
  assert.deepEqual(cal.bestDay, { date: "2026-12-02", count: 6 });
  assert.deepEqual(cal.months.map((m) => m.label), ["Dec"]); // Nov label at week 0 is replaced: too close to Dec
  assert.equal(cal.from, "2026-11-29");
  assert.equal(cal.to, "2026-12-03");
});

test("calendar: each cell keeps its real count and date, and months are totalled", () => {
  // Consecutive days, as GitHub sends them: a part week, a full week, a part week.
  const day = (date: string, count: number) => ({ date, count });
  const weeks = [
    [day("2026-11-27", 1), day("2026-11-28", 0)],
    ["2026-11-29", "2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05"].map((date, i) => day(date, i === 3 ? 6 : 0)),
    [day("2026-12-06", 2)],
  ];
  const cal = toShowcase(buildFeed({ ...snapshot, contributions: { total: 9, weeks } }, settings())).calendar!;
  assert.equal(cal.counts[0][0], null, "no such day: no count");
  assert.equal(cal.counts[0][5], 1);
  assert.equal(cal.counts[1][3], 6);
  assert.equal(calendarDate(cal, 0, 5), "2026-11-27");
  assert.equal(calendarDate(cal, 1, 3), "2026-12-02");
  assert.equal(calendarDate(cal, 2, 0), "2026-12-06");
  assert.deepEqual(cal.monthTotals, [
    { month: "2026-11", count: 1 },
    { month: "2026-12", count: 8 },
  ]);
});

test("no token: no calendar, stars from shown public repos only", () => {
  const out = toShowcase(buildFeed({ ...snapshot, contributions: null }, settings()));
  assert.equal(out.calendar, null);
  assert.equal(out.stars, 5);
  assert.deepEqual(out.languages, [{ name: "Go", repos: 1 }, { name: "TypeScript", repos: 1 }]);
});

test("lists are capped", () => {
  const many = { ...snapshot, repos: Array.from({ length: 20 }, (_, i) => repo(i + 1, `r${i + 1}`)), events: Array.from({ length: 30 }, (_, i) => ({ id: `e${i}`, type: "PushEvent", repo: `owner/r${(i % 20) + 1}`, createdAt: "2026-12-15T00:00:00Z", isPublic: true })) };
  const out = toShowcase(buildFeed(many, settings()));
  assert.equal(out.repos.length, SHOWCASE_REPOS);
  assert.equal(out.activity.length, SHOWCASE_EVENTS);
});
