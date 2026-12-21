import type { GitHubFeed } from "./view";

// What the public portfolio shows from the GitHub feed (/about's GitHub
// section). It is built only from buildFeed's output, so the admin's
// visibility settings already apply; on top of that it keeps public repos and
// public events only (a private repo shown to the owner's other sites is still
// left off the open web) and drops everything the section does not render.

const GITHUB = "https://github.com/";
const REPO_NAME = /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// 8 = four rows of two, about the height of the languages and activity cards beside them.
export const SHOWCASE_REPOS = 8;
export const SHOWCASE_EVENTS = 6;
export const SHOWCASE_LANGUAGES = 5;

export interface ShowcaseRepo {
  name: string;
  url: string;
  description: string | null;
  language: string | null;
  stars: number;
  forks: number;
  pushedAt: string;
}

export interface ShowcaseActivity {
  key: string;
  verb: string;
  repo: string;
  url: string;
  date: string;
  count: number;
}

export interface ShowcaseCalendar {
  total: number;
  longestStreak: number;
  bestDay: { date: string; count: number } | null;
  /** One entry per week, Sunday first; null where the year has no such day. 0-4 intensity. */
  weeks: (number | null)[][];
  /** The contribution count behind each cell of `weeks`. Counts only: no repo is named. */
  counts: (number | null)[][];
  months: { label: string; week: number }[];
  /** Contributions per calendar month, oldest first; `month` is "YYYY-MM". */
  monthTotals: { month: string; count: number }[];
  from: string;
  to: string;
}

export interface GitHubShowcase {
  login: string;
  name: string | null;
  profileUrl: string;
  publicRepos: number;
  followers: number;
  stars: number;
  calendar: ShowcaseCalendar | null;
  languages: { name: string; repos: number }[];
  repos: ShowcaseRepo[];
  activity: ShowcaseActivity[];
  generatedAt: string;
}

const VERBS: Record<string, string> = {
  PushEvent: "Pushed to",
  CreateEvent: "Created",
  PullRequestEvent: "Worked on a pull request in",
  ReleaseEvent: "Released",
  IssuesEvent: "Worked on issues in",
  ForkEvent: "Forked",
  PublicEvent: "Open-sourced",
};

const day = (iso: string) => iso.slice(0, 10);

function levels(counts: number[]): (count: number) => number {
  const sorted = counts.filter((count) => count > 0).sort((a, b) => a - b);
  if (sorted.length === 0) return () => 0;
  const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
  const [p25, p50, p75] = [at(0.25), at(0.5), at(0.75)];
  return (count) => (count <= 0 ? 0 : count <= p25 ? 1 : count <= p50 ? 2 : count <= p75 ? 3 : 4);
}

function toCalendar(contributions: NonNullable<GitHubFeed["contributions"]>): ShowcaseCalendar | null {
  const days = contributions.weeks.flat();
  if (days.length === 0) return null;
  const level = levels(days.map((d) => d.count));

  let longestStreak = 0;
  let streak = 0;
  let bestDay: ShowcaseCalendar["bestDay"] = null;
  for (const d of days) {
    streak = d.count > 0 ? streak + 1 : 0;
    longestStreak = Math.max(longestStreak, streak);
    if (d.count > 0 && (!bestDay || d.count > bestDay.count)) bestDay = { date: d.date, count: d.count };
  }

  const monthCounts = new Map<string, number>();
  for (const d of days) monthCounts.set(d.date.slice(0, 7), (monthCounts.get(d.date.slice(0, 7)) ?? 0) + d.count);

  const months: ShowcaseCalendar["months"] = [];
  const counts: ShowcaseCalendar["counts"] = [];
  const weeks = contributions.weeks.map((week, index) => {
    const cells: (number | null)[] = Array(7).fill(null);
    const weekCounts: (number | null)[] = Array(7).fill(null);
    for (const d of week) {
      const weekday = new Date(`${d.date}T00:00:00Z`).getUTCDay();
      cells[weekday] = level(d.count);
      weekCounts[weekday] = d.count;
    }
    counts.push(weekCounts);
    const month = week[0] ? Number(week[0].date.slice(5, 7)) - 1 : -1;
    const previous = months.at(-1);
    if (month >= 0 && MONTHS[month] !== previous?.label) {
      // A label two weeks or less before the next one would overlap it.
      if (previous && index - previous.week < 3) months.pop();
      months.push({ label: MONTHS[month], week: index });
    }
    return cells;
  });

  return {
    total: contributions.total,
    longestStreak,
    bestDay,
    weeks,
    counts,
    months,
    monthTotals: [...monthCounts].map(([month, count]) => ({ month, count })),
    from: days[0].date,
    to: days.at(-1)!.date,
  };
}

const DAY_MS = 86_400_000;

/** The date ("YYYY-MM-DD") of the cell in week `week`, weekday `weekday` (0 is Sunday). The calendar's days are consecutive from `from`. */
export function calendarDate(calendar: Pick<ShowcaseCalendar, "from">, week: number, weekday: number): string {
  const first = new Date(`${calendar.from}T00:00:00Z`);
  return new Date(first.getTime() + (week * 7 + weekday - first.getUTCDay()) * DAY_MS).toISOString().slice(0, 10);
}

export function toShowcase(feed: GitHubFeed): GitHubShowcase {
  const publicRepos = feed.repos.filter(
    (repo) => !repo.private && !repo.fork && !repo.archived && repo.html_url?.startsWith(GITHUB)
  );

  const languageCounts = new Map<string, number>();
  for (const repo of publicRepos) {
    if (repo.language) languageCounts.set(repo.language, (languageCounts.get(repo.language) ?? 0) + 1);
  }

  // Feed order: the admin's featured repos first, then the most recently pushed.
  const repos = publicRepos.slice(0, SHOWCASE_REPOS).map((repo) => ({
    name: repo.name,
    url: repo.html_url!,
    description: repo.description,
    language: repo.language,
    stars: repo.stargazers_count,
    forks: repo.forks_count,
    pushedAt: repo.pushed_at ?? repo.updated_at,
  }));

  // Consecutive events of one kind in one repo on one day read as one line.
  const activity: ShowcaseActivity[] = [];
  const newestFirst = [...feed.events].sort((a, b) => b.created_at.localeCompare(a.created_at));
  for (const event of newestFirst) {
    const name = event.repo.name;
    const verb = VERBS[event.type];
    if (event.private || !name || !REPO_NAME.test(name) || !verb) continue;
    const last = activity.at(-1);
    if (last && last.verb === verb && last.repo === name && last.date === day(event.created_at)) {
      last.count += 1;
      continue;
    }
    if (activity.length === SHOWCASE_EVENTS) break;
    activity.push({ key: event.id, verb, repo: name, url: `${GITHUB}${name}`, date: day(event.created_at), count: 1 });
  }

  const profileUrl = feed.user.html_url.startsWith(GITHUB) ? feed.user.html_url : `${GITHUB}${encodeURIComponent(feed.user.login)}`;

  return {
    login: feed.user.login,
    name: feed.user.name,
    profileUrl,
    publicRepos: feed.user.public_repos,
    followers: feed.user.followers,
    stars: publicRepos.reduce((sum, repo) => sum + repo.stargazers_count, 0),
    calendar: feed.contributions ? toCalendar(feed.contributions) : null,
    languages: [...languageCounts]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, SHOWCASE_LANGUAGES)
      .map(([name, repos]) => ({ name, repos })),
    repos,
    activity,
    generatedAt: feed.generated_at,
  };
}
