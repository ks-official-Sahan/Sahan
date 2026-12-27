import Link from "next/link";
import type { ReactNode } from "react";

import FileTile from "@/components/admin/media/FileTile";
import TrendChartLazy from "@/components/admin/dashboard/TrendChartLazy";
import ProgressBar from "@/components/admin/ui/ProgressBar";
import { badgeClass, badgeDangerClass, badgeSuccessClass, badgeWarningClass, linkClass, listFrameClass, thClass } from "@/components/admin/ui/styles";
import { formatDateTime } from "@/lib/admin/format";
import type { MediaStatFile } from "@/lib/data/media-stats";
import { photoUrl } from "@/lib/image-loader.mjs";
import { countText, fileName, fileNote, formatBytes, type AccountHealth, type MediaOverviewData, type Share } from "@/lib/media/overview";

// The parts of the Media overview, all rendered on the server except the trend
// chart. Every bar is decoration: the words beside it carry the figures.

const LIBRARY = "/admin/media/library";
const textLink = `${linkClass} inline-flex min-h-6 items-center`;

/** One titled part of the page. `data` null means it could not be read: the part says so and the others stand. */
function Panel<T>({ id, title, note, data, action, children }: { id: string; title: string; note?: ReactNode; data: T | null; action?: ReactNode; children: (data: T) => ReactNode }) {
  return (
    <section aria-labelledby={id} className={listFrameClass}>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 px-5 py-5 s640:px-6">
        <div className="min-w-0 flex-1 basis-56 space-y-1">
          <h2 id={id} className="text-base font-semibold">
            {title}
          </h2>
          {note ? <p className="text-sm text-muted-foreground">{note}</p> : null}
        </div>
        {action}
      </div>
      {data === null ? <p className="border-t border-border px-5 py-4 text-sm s640:px-6">This could not be read just now. Reload the page to try again.</p> : children(data)}
    </section>
  );
}

function Quiet({ children }: { children: ReactNode }) {
  return <p className="border-t border-border px-5 py-4 text-sm text-muted-foreground s640:px-6">{children}</p>;
}

/** Ranked bars in one colour, longest first. Each name opens the library filtered to it. */
export function StoragePanel({ id, title, filter, shares }: { id: string; title: string; filter: "account" | "kind"; shares: Share[] | null }) {
  return (
    <Panel id={id} title={title} note="Recorded here." data={shares}>
      {(rows) => {
        // Each bar is its share of everything, as the words beside it say.
        const total = rows.reduce((sum, share) => sum + share.bytes, 0);
        return (
          <ul className="divide-y divide-border border-t border-border">
            {rows.map((share) => (
              <li key={share.key} className="space-y-2 px-5 py-3.5 s640:px-6">
                <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 text-sm">
                  {share.key ? (
                    <Link href={`${LIBRARY}?${new URLSearchParams({ [filter]: share.key })}`} prefetch={false} className={`${textLink} min-w-0 [overflow-wrap:anywhere]`}>
                      {share.name}
                    </Link>
                  ) : (
                    <span className="font-semibold">{share.name}</span>
                  )}
                  <span className="text-xs tabular-nums text-muted-foreground">{share.text}</span>
                </div>
                {/* One full bar compares nothing. */}
                {rows.length > 1 ? <ProgressBar done={share.bytes} total={total} /> : null}
              </li>
            ))}
          </ul>
        );
      }}
    </Panel>
  );
}

export function UploadsPanel({ uploads }: { uploads: MediaOverviewData["uploads"] }) {
  const caption = `Uploads per day, last ${uploads?.days.length ?? 30} days`;
  return (
    <Panel id="media-uploads" title="Uploads per day" note="Recorded here, in UTC. The site's own files are not uploads. A file later deleted is no longer counted." data={uploads}>
      {({ total, days }) =>
        total === 0 ? (
          <Quiet>No uploads in the last {days.length} days.</Quiet>
        ) : (
          <>
            <div className="px-3 s640:px-4">
              <TrendChartLazy days={days} series={[{ key: "uploads", label: "Uploads", color: "hsl(var(--chart-1))" }]} />
            </div>
            <details className="mt-3 border-t border-border">
              <summary className="admin-disclosure min-h-11 px-5 text-sm s640:px-6">
                Numbers by day<span className="sr-only">: Uploads per day</span>
              </summary>
              <div
                className="max-h-60 overflow-auto overscroll-contain border-t border-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                tabIndex={0}
                role="region"
                aria-label={`${caption}, scrollable table`}
              >
                <table className="w-full text-left text-sm">
                  <caption className="sr-only">{caption}</caption>
                  <thead className="sticky top-0 bg-card shadow-[inset_0_-1px_0_hsl(var(--border))]">
                    <tr>
                      <th scope="col" className={`${thClass} pl-5 s640:pl-6`}>Day (UTC)</th>
                      <th scope="col" className={`${thClass} pr-5 text-right s640:pr-6`}>Uploads</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {days.map((row) => (
                      <tr key={row.day}>
                        <td className="py-2 pl-5 pr-3 tabular-nums s640:pl-6">{row.day}</td>
                        <td className="py-2 pl-3 pr-5 text-right tabular-nums s640:pr-6">{row.uploads.toLocaleString("en")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          </>
        )
      }
    </Panel>
  );
}

/** A short list of files, each linked to its page. `total` is every file the list stands for. */
export function FilesPanel({ id, title, note, empty, list, names }: { id: string; title: string; note: string; empty: string; list: { total?: number; files: MediaStatFile[] } | null; names: Record<string, string> }) {
  return (
    <Panel id={id} title={title} note={note} data={list}>
      {({ total, files }) =>
        files.length === 0 ? (
          <Quiet>{empty}</Quiet>
        ) : (
          <>
            <ul className="divide-y divide-border border-t border-border">
              {files.map((file) => (
                <li key={file.id} className="flex items-center gap-4 px-5 py-3 text-sm s640:px-6">
                  {file.kind === "IMAGE" ? (
                    // eslint-disable-next-line @next/next/no-img-element -- admin thumbnail of a stored file
                    <img src={photoUrl(file.url, 160)} alt="" loading="lazy" className="size-11 shrink-0 rounded-lg border border-border bg-muted object-cover" />
                  ) : (
                    <FileTile kind={file.kind} small className="size-11 shrink-0 rounded-lg border border-border" />
                  )}
                  <div className="min-w-0 flex-1">
                    <Link href={`/admin/media/${file.id}`} prefetch={false} className={`${textLink} max-w-full [overflow-wrap:anywhere]`}>
                      {fileName(file)}
                    </Link>
                    <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{fileNote(file, names)}</p>
                  </div>
                  <span className="shrink-0 tabular-nums text-muted-foreground">{formatBytes(file.sizeBytes)}</span>
                </li>
              ))}
            </ul>
            {total !== undefined && total > files.length ? (
              <p className="border-t border-border px-5 py-3 text-xs text-muted-foreground s640:px-6">
                Showing {files.length} of {total.toLocaleString("en")}.{" "}
                <Link href={LIBRARY} className={textLink}>
                  See every file in the library
                </Link>
              </p>
            ) : null}
          </>
        )
      }
    </Panel>
  );
}

const STATE_BADGE = { warning: { className: badgeWarningClass, text: "Near its cap" }, full: { className: badgeDangerClass, text: "Full" } } as const;
const TEST = {
  passed: { className: badgeSuccessClass, text: "Test passed" },
  failed: { className: badgeDangerClass, text: "Test failed" },
  none: { className: badgeClass, text: "Not tested" },
} as const;

function AccountRow({ account }: { account: AccountHealth }) {
  const state = account.state === "warning" || account.state === "full" ? STATE_BADGE[account.state] : null;
  const test = account.test ? TEST[account.test] : null;
  const facts: Array<[string, string]> = [
    ["Recorded here", account.recordedBytes === null ? "Not available" : formatBytes(account.recordedBytes)],
    ["Reported by provider", account.measuredBytes === null ? "Not measured" : `${formatBytes(account.measuredBytes)}${account.measuredAt ? `, ${formatDateTime(account.measuredAt)}` : ""}`],
    ["Last connection test", account.source === "environment" ? "Not tested here" : formatDateTime(account.testedAt)],
  ];
  return (
    <li className="grid gap-x-8 gap-y-3 px-5 py-4 s640:px-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <div className="min-w-0 space-y-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <h3 className="text-sm font-semibold [overflow-wrap:anywhere]">{account.name}</h3>
          {state ? <span className={state.className}>{state.text}</span> : null}
          {test ? <span className={test.className}>{test.text}</span> : null}
          {account.readOnly ? <span className={badgeClass}>Read-only</span> : null}
          {account.source === "environment" ? <span className={badgeClass}>From the environment</span> : null}
        </div>
        {account.caps.map((cap) => (
          <div key={cap.kind} className="space-y-1.5 pt-1">
            <p className="text-xs tabular-nums">{cap.text}</p>
            <ProgressBar done={cap.used} total={cap.cap} />
          </div>
        ))}
        {account.state === "full" ? <p className="text-xs text-muted-foreground">New files should go to another account.</p> : null}
        {account.creditsUnknown ? <p className="text-xs text-muted-foreground">Its credit cap cannot be checked: the service has reported no credits.</p> : null}
      </div>
      <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm s640:grid-cols-3">
        {facts.map(([label, value]) => (
          <div key={label} className="min-w-0">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
    </li>
  );
}

export function AccountsPanel({ accounts, canManage }: { accounts: AccountHealth[] | null; canManage: boolean }) {
  const near = accounts?.filter((account) => account.state === "warning" || account.state === "full").length ?? 0;
  return (
    <Panel
      id="media-accounts"
      title="Account health"
      note={near > 0 ? `${countText(near, "account is", "accounts are")} at 80% or more of a cap.` : "A warning shows from 80% of a cap, and an account is full at 95%."}
      data={accounts}
      action={
        canManage ? (
          <Link href="/admin/media/accounts" className={textLink}>
            Manage accounts
          </Link>
        ) : null
      }
    >
      {(rows) =>
        rows.length === 0 ? (
          <Quiet>No Media account is set up, so files cannot be uploaded yet.</Quiet>
        ) : (
          <ul className="divide-y divide-border border-t border-border">
            {rows.map((account) => (
              <AccountRow key={account.id} account={account} />
            ))}
          </ul>
        )
      }
    </Panel>
  );
}
