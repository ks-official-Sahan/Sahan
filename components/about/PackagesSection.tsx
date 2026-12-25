import HomeSection from "@/components/home/HomeSection";
import SectionHeading from "@/components/home/SectionHeading";
import Icon from "@/components/icons/Icon";
import type { PageContent } from "@/lib/cms/registry";
import type { PackagesShowcase } from "@/lib/npm/public";
import { NPM_SCOPE } from "@/lib/npm/view";

// Server component, no client JS. The date is formatted from the data (UTC,
// fixed locale), never from the current time, as in GitHubSection.

type Content = PageContent<"about">["packages"];

const dateFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const num = (n: number) => n.toLocaleString("en-US");
const external = { target: "_blank", rel: "noopener noreferrer" } as const;
const SCOPE_URL = `https://www.npmjs.com/org/${NPM_SCOPE.slice(1)}`;

export default function PackagesSection({ data, content }: { data: PackagesShowcase; content: Content }) {
  return (
    <HomeSection id="packages" labelledBy="packages-title">
      <SectionHeading
        id="packages-title"
        title={content.title}
        description={content.description}
        action={
          <a href={SCOPE_URL} {...external} className="press inline-flex min-h-11 items-center gap-2 font-semibold text-bICON underline-offset-4 hover:underline">
            {content.profileLabel}
            <Icon name="arrow-up-right" className="size-4" />
            <span className="sr-only">(opens in a new tab)</span>
          </a>
        }
      />

      <ul className="mt-10 grid grid-cols-1 gap-3 s640:grid-cols-2 lg:grid-cols-3">
        {data.packages.map((pkg) => (
          <li key={pkg.name}>
            <a
              href={pkg.url}
              {...external}
              className="press surface group flex h-full flex-col gap-2 rounded-2xl bg-bCARD p-5 focus-visible:outline-2 focus-visible:outline-offset-2"
            >
              <span className="flex items-center justify-between gap-3">
                <span className="min-w-0 break-words font-mono text-sm font-semibold">{pkg.name}</span>
                <Icon name="arrow-up-right" className="size-4 shrink-0 opacity-50 transition-[opacity,transform] duration-200 ease-out group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:opacity-100 group-focus-visible:opacity-100 motion-reduce:transition-none" />
              </span>
              {pkg.description && <span className="line-clamp-3 text-sm leading-snug opacity-70">{pkg.description}</span>}
              <span className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 text-xs tabular-nums opacity-70">
                <span>v{pkg.version}</span>
                <span>
                  {num(pkg.weeklyDownloads)} {content.downloadsLabel}
                </span>
                {pkg.featured && <span className="font-semibold uppercase tracking-[0.12em]">{content.featuredLabel}</span>}
              </span>
              <span className="sr-only">(opens in a new tab)</span>
            </a>
          </li>
        ))}
      </ul>

      <p className="mt-10 text-xs opacity-70">
        {content.updatedLabel} <time dateTime={data.generatedAt.slice(0, 10)}>{dateFmt.format(new Date(data.generatedAt))}</time>
      </p>
    </HomeSection>
  );
}
