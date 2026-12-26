import ProgressBar from "@/components/admin/ui/ProgressBar";
import { badgeDangerClass, badgeWarningClass } from "@/components/admin/ui/styles";
import { formatDateTime } from "@/lib/admin/format";
import type { AccountUsage, Figure, LimitFigure } from "@/lib/media/usage/view";

import { sizeText } from "./account-copy";

// One account's storage, cap and plan (#204's figures). Each figure names its
// source; one that is not known says why.

const plain = (value: number) => value.toLocaleString("en-US", { maximumFractionDigits: 2 });

function Row({ label, figure, format = plain, warn = false }: { label: string; figure: Figure | LimitFigure; format?: (value: number) => string; warn?: boolean }) {
  const limit = "limit" in figure ? figure.limit : null;
  return (
    <div className="min-w-0">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="text-sm">
        {figure.value === null ? (
          <>Not available. {figure.unavailable}</>
        ) : (
          <>
            <span className="font-semibold tabular-nums">
              {format(figure.value)}
              {limit === null ? "" : ` of ${format(limit)}`}
            </span>
            {warn ? <span className="ml-2 font-semibold text-warning">Near the free allowance</span> : null}
          </>
        )}
        <span className="block text-xs text-muted-foreground">
          {figure.source}
          {figure.at ? `, ${formatDateTime(figure.at)}` : ""}
        </span>
      </dd>
    </div>
  );
}

const gridClass = "grid grid-cols-1 gap-x-6 gap-y-3 s640:grid-cols-2";
const summaryClass = "inline-flex min-h-6 cursor-pointer items-center rounded-sm text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export default function StorageFigures({ usage }: { usage: AccountUsage }) {
  const { recorded, measured, storageCapBytes, creditCap, usedBytes, state, reason, listing, lastTry, creditNote, cloudinary, r2 } = usage;
  const cap = reason === "credits" ? "credit cap" : "storage cap";
  return (
    <div className="space-y-4">
      <dl className={gridClass}>
        <Row label="Recorded storage" figure={recorded} format={sizeText} />
        <Row label="Measured storage" figure={measured} format={sizeText} />
      </dl>
      <div className="space-y-1.5 text-sm">
        {storageCapBytes === null ? null : <ProgressBar done={usedBytes} total={storageCapBytes} />}
        <p className="flex flex-wrap items-center gap-2">
          <span>
            {storageCapBytes === null ? "No storage cap" : `${sizeText(usedBytes)} of the ${sizeText(storageCapBytes)} storage cap`}
            {creditCap === null ? "" : `, credit cap ${plain(creditCap)} a month`}.
          </span>
          {state === "full" ? <span className={badgeDangerClass}>At its {cap}</span> : state === "warning" ? <span className={badgeWarningClass}>Near its {cap}</span> : null}
        </p>
        {state === "full" ? <p className="text-muted-foreground">New files go to another account.</p> : null}
        {creditNote ? <p className="text-muted-foreground">{creditNote}</p> : null}
        {listing ? (
          <p className="text-muted-foreground">
            Measuring is not finished: {sizeText(listing.bytes)} in {plain(listing.objects)} files so far. The next run goes on from there.
          </p>
        ) : null}
        {lastTry?.problem ? (
          <p className="text-muted-foreground">
            Last try to measure, {formatDateTime(lastTry.at)}: {lastTry.problem}
          </p>
        ) : null}
      </div>
      {cloudinary ? (
        <details>
          <summary className={summaryClass}>Cloudinary plan{cloudinary.plan ? `: ${cloudinary.plan}` : ""}</summary>
          <dl className={`${gridClass} mt-3`}>
            <Row label="Credits" figure={cloudinary.credits} />
            <Row label="Storage" figure={cloudinary.storage} format={sizeText} />
            <Row label="Bandwidth" figure={cloudinary.bandwidth} format={sizeText} />
            <Row label="Transformations" figure={cloudinary.transformations} />
            <Row label="Objects" figure={cloudinary.objects} />
          </dl>
        </details>
      ) : null}
      {r2 ? (
        <details>
          <summary className={summaryClass}>Cloudflare free allowance</summary>
          <p className="mt-2 text-sm text-muted-foreground">{r2.note}</p>
          {r2.problem ? <p className="mt-1 text-sm text-muted-foreground">{r2.problem}</p> : null}
          <dl className={`${gridClass} mt-3`}>
            <Row label="Storage" figure={r2.storage} format={sizeText} warn={r2.storage.nearLimit} />
            <Row label="Class A operations this month" figure={r2.classA} warn={r2.classA.nearLimit} />
            <Row label="Class B operations this month" figure={r2.classB} warn={r2.classB.nearLimit} />
            {r2.unknownOperations.value ? <Row label="Operations of an unknown class" figure={r2.unknownOperations} /> : null}
          </dl>
        </details>
      ) : null}
    </div>
  );
}
