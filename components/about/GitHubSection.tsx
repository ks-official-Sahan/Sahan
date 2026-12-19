import HomeSection from "@/components/home/HomeSection";
import SectionHeading from "@/components/home/SectionHeading";
import Icon from "@/components/icons/Icon";
import type { PageContent } from "@/lib/cms/registry";
import type { GitHubShowcase, ShowcaseCalendar } from "@/lib/github-feed/showcase";

// Server component: no client JS beyond the hover-animated icons. Dates are
// formatted from the data (UTC, fixed locale), never from the current time, so
// the prerendered HTML and its cached copies always agree.

type Content = PageContent<"about">["github"];

const CELL = 11;
const GAP = 3;
const STEP = CELL + GAP;
const LABEL_H = 16;
// Intensity 0-4, theme-aware: the empty cell follows the text colour, the rest the accent.
const FILL = ["fill-current opacity-[0.08]", "fill-bICON opacity-30", "fill-bICON opacity-55", "fill-bICON opacity-80", "fill-bICON"];

const dateFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const shortFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const fmtDate = (iso: string, short = false) => (short ? shortFmt : dateFmt).format(new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso));
const num = (n: number) => n.toLocaleString("en-US");

const external = { target: "_blank", rel: "noopener noreferrer" } as const;

function Calendar({ calendar, label }: { calendar: ShowcaseCalendar; label: string }) {
  const width = calendar.weeks.length * STEP - GAP;
  const height = LABEL_H + 7 * STEP - GAP;
  return (
    <figure className="min-w-0">
      {/* Scrolls sideways on narrow screens, newest weeks in view first. */}
      <div className="-mx-1 overflow-x-auto px-1 pb-1 [direction:rtl]" tabIndex={0} role="region" aria-label={label}>
        <svg
          viewBox={`0 0 ${width} ${height}`}
          width={width}
          height={height}
          className="block max-w-none [direction:ltr] lg:h-auto lg:w-full"
          role="img"
          aria-label={`${num(calendar.total)} contributions from ${fmtDate(calendar.from)} to ${fmtDate(calendar.to)}`}
        >
          {calendar.months.map((month) => (
            <text key={`${month.label}-${month.week}`} x={month.week * STEP} y={10} className="fill-current text-[10px] opacity-60">
              {month.label}
            </text>
          ))}
          {calendar.weeks.map((week, x) =>
            week.map((level, y) =>
              level === null ? null : <rect key={`${x}-${y}`} x={x * STEP} y={LABEL_H + y * STEP} width={CELL} height={CELL} rx={2.5} className={FILL[level]} />
            )
          )}
        </svg>
      </div>
      <figcaption className="mt-3 flex items-center justify-end gap-1.5 text-xs opacity-60" aria-hidden="true">
        Less
        {FILL.map((fill) => (
          <svg key={fill} width={CELL} height={CELL} className="block">
            <rect width={CELL} height={CELL} rx={2.5} className={fill} />
          </svg>
        ))}
        More
      </figcaption>
    </figure>
  );
}

const Stat = ({ value, label }: { value: string; label: string }) => (
  <div className="flex flex-col gap-1">
    <dd className="text-[length:clamp(1.5rem,2.6vw,2rem)] font-semibold leading-none tabular-nums tracking-[-0.02em]">{value}</dd>
    <dt className="order-first text-xs uppercase tracking-[0.12em] opacity-60">{label}</dt>
  </div>
);

export default function GitHubSection({ data, content }: { data: GitHubShowcase; content: Content }) {
  const languageTotal = data.languages.reduce((sum, language) => sum + language.repos, 0);
  const stats = [
    data.calendar && { value: num(data.calendar.total), label: content.contributionsLabel },
    data.calendar && data.calendar.longestStreak > 0 && { value: `${data.calendar.longestStreak} days`, label: content.streakLabel },
    data.stars > 0 && { value: num(data.stars), label: content.starsLabel },
    { value: num(data.publicRepos), label: content.reposLabel },
  ].filter((stat): stat is { value: string; label: string } => Boolean(stat));

  return (
    <HomeSection id="github" labelledBy="github-title">
      <SectionHeading
        id="github-title"
        title={content.title}
        description={content.description}
        action={
          <a href={data.profileUrl} {...external} className="press inline-flex min-h-11 items-center gap-2 font-semibold text-bICON underline-offset-4 hover:underline">
            <Icon name="github" className="size-4" />
            {content.profileLabel}
            <span className="sr-only">(opens in a new tab)</span>
          </a>
        }
      />

      <dl className="mt-10 flex flex-wrap gap-x-14 gap-y-6 border-y border-bBORDERFADE py-6">
        {stats.map((stat) => (
          <Stat key={stat.label} {...stat} />
        ))}
      </dl>

      {data.calendar && (
        <div className="mt-8">
          <Calendar calendar={data.calendar} label={content.contributionsLabel} />
        </div>
      )}

      <div className="mt-12 grid grid-cols-1 gap-12 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] lg:gap-16">
        {data.repos.length > 0 && (
          <div>
            <h3 className="text-xs uppercase tracking-[0.12em] opacity-60">{content.reposTitle}</h3>
            <ul className="mt-4 grid grid-cols-1 gap-3 s640:grid-cols-2">
              {data.repos.map((repo) => (
                <li key={repo.url}>
                  <a
                    href={repo.url}
                    {...external}
                    className="press group flex h-full flex-col gap-2 rounded-xl border border-bBORDERFADE p-4 transition-colors hover:border-current/30 focus-visible:outline-2 focus-visible:outline-offset-2"
                  >
                    <span className="flex items-center justify-between gap-3">
                      <span className="truncate font-semibold">{repo.name}</span>
                      <Icon name="arrow-up-right" className="size-4 shrink-0 opacity-50 transition-opacity group-hover:opacity-100" />
                    </span>
                    {repo.description && <span className="line-clamp-2 text-sm leading-snug opacity-70">{repo.description}</span>}
                    <span className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 text-xs tabular-nums opacity-60">
                      {repo.language && <span>{repo.language}</span>}
                      {repo.stars > 0 && <span aria-label={`${repo.stars} stars`}>★ {num(repo.stars)}</span>}
                      <span>{fmtDate(repo.pushedAt, true)}</span>
                    </span>
                    <span className="sr-only">(opens in a new tab)</span>
                  </a>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="flex flex-col gap-12">
          {data.languages.length > 0 && (
            <div>
              <h3 className="text-xs uppercase tracking-[0.12em] opacity-60">{content.languagesTitle}</h3>
              <div className="mt-4 flex h-2 overflow-hidden rounded-full" aria-hidden="true">
                {data.languages.map((language, index) => (
                  <span key={language.name} className="h-full bg-bICON" style={{ width: `${(language.repos / languageTotal) * 100}%`, opacity: 1 - index * 0.17 }} />
                ))}
              </div>
              <ul className="mt-4 flex flex-col gap-2 text-sm">
                {data.languages.map((language, index) => (
                  <li key={language.name} className="flex items-center gap-2">
                    <span className="size-2 rounded-full bg-bICON" style={{ opacity: 1 - index * 0.17 }} aria-hidden="true" />
                    <span className="font-medium">{language.name}</span>
                    <span className="ml-auto tabular-nums opacity-60">
                      {Math.round((language.repos / languageTotal) * 100)}%
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {data.activity.length > 0 && (
            <div>
              <h3 className="text-xs uppercase tracking-[0.12em] opacity-60">{content.activityTitle}</h3>
              <ol className="mt-4 flex flex-col gap-3 border-l border-bBORDERFADE pl-4 text-sm">
                {data.activity.map((item) => (
                  <li key={item.key} className="relative leading-snug">
                    <span className="absolute -left-[21px] top-1.5 size-2 rounded-full bg-bICON" aria-hidden="true" />
                    <span className="opacity-70">{item.verb} </span>
                    <a href={item.url} {...external} className="font-medium underline-offset-4 hover:underline">
                      {item.repo.split("/")[1]}
                    </a>
                    {item.count > 1 && <span className="opacity-60"> ×{item.count}</span>}
                    <time dateTime={item.date} className="block text-xs tabular-nums opacity-60">
                      {fmtDate(item.date)}
                    </time>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </div>
      </div>

      <p className="mt-10 text-xs opacity-60">
        {content.updatedLabel} <time dateTime={data.generatedAt}>{fmtDate(data.generatedAt)}</time>
      </p>
    </HomeSection>
  );
}
