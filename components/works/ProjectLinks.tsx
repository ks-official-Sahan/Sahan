import Icon from "@/components/icons/Icon";
import { linkIcons, linkLabels } from "@/components/works/ProjectPreview";
import { resolveLinks } from "@/lib/works/links";
import { cn } from "@/lib/utils";
import type { Project } from "@/types/project";

/**
 * A project's links as real buttons: the first working link is primary, the
 * rest quiet. A link the last health check found down is not a link at all,
 * so nobody is sent to a dead page; it stays listed so the visitor knows it
 * exists. Shared by the card dialog and the project page.
 */
export default function ProjectLinks({
  project,
  className,
}: {
  project: Pick<Project, "links" | "linkHealth">;
  className?: string;
}) {
  const links = resolveLinks(project);
  if (links.length === 0) return null;
  const primaryUrl = links.find((link) => !link.down)?.url;

  return (
    <ul aria-label="Links" className={cn("flex flex-wrap gap-3", className)}>
      {links.map((link) => {
        const label = link.label ?? linkLabels[link.kind];
        if (link.down) {
          return (
            <li
              key={link.url}
              data-link-state="down"
              className="inline-flex min-h-12 max-w-full flex-wrap items-center gap-2 rounded-full border border-dashed border-bBORDERFADE px-5 text-[15px] opacity-70"
            >
              <Icon {...linkIcons[link.kind]} size={17} />
              {label}
              <span className="text-sm">· unreachable right now</span>
            </li>
          );
        }
        return (
          <li key={link.url} className="max-w-full">
            <a
              href={link.url}
              target="_blank"
              rel="noopener noreferrer"
              className={cn("btn arrow-nudge", link.url === primaryUrl ? "btn-primary" : "btn-quiet")}
            >
              <Icon {...linkIcons[link.kind]} size={17} />
              {label}
              <Icon name="arrow-up-right" className="arrow-nudge-icon size-4" />
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          </li>
        );
      })}
    </ul>
  );
}
