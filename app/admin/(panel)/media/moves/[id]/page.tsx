import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import MoveProgress, { type MoveFile } from "@/components/admin/media/moves/MoveProgress";
import { STATE_BADGE, STATE_LABEL, totalsOf } from "@/components/admin/media/moves/move-copy";
import FreshState from "@/components/admin/ui/FreshState";
import PageHeader from "@/components/admin/ui/PageHeader";
import { buttonVariants } from "@/components/admin/ui/styles";
import { formatDateTime } from "@/lib/admin/format";
import { getOptionalUser, hasPermission } from "@/lib/auth/dal";
import { stepUpPanelState } from "@/lib/auth/step-up";
import { repos } from "@/lib/data";
import type { MediaMoveItemRow } from "@/lib/data/media-moves";
import { mediaAccountOptions } from "@/lib/media/account-options-now";
import { movesRest } from "@/lib/media/move/deps";
import MoveSkeleton from "./skeleton";

/** An undo reads the old copy, and without QStash the move runs after this page's actions. */
export const maxDuration = 60;

/** Files in each list of one page. */
const SHOWN = 200;

export const metadata: Metadata = {
  title: "Media move",
  robots: "noindex, nofollow, nocache",
};

const fileOf = ({ id, label, error, cleanAfter }: MediaMoveItemRow): MoveFile => ({ id, label, error, until: cleanAfter ? formatDateTime(cleanAfter) : null });

interface PageProps {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ page?: string }>;
}

async function MoveContent({ params, searchParams }: PageProps) {
  const user = await getOptionalUser();
  if (!user || user.mustChangePassword || !hasPermission(user, "manageMediaAccounts")) return notFound();

  const { id } = await params;
  const move = await repos.mediaMoves.get(id);
  if (!move) return notFound();
  const counts = await repos.mediaMoves.counts([id]);
  const undoable = counts.reduce((sum, count) => (count.state === "switched" ? sum + count.files : sum), 0);
  const pages = Math.max(1, Math.ceil(Math.max(totalsOf(counts).failed, undoable) / SHOWN));
  const page = Math.min(pages, Math.max(1, Number.parseInt((await searchParams).page ?? "1", 10) || 1));
  const skip = (page - 1) * SHOWN;
  const [failed, moved, accounts, resting, inFlight, stepUp] = await Promise.all([
    repos.mediaMoves.items(id, ["failed"], SHOWN, skip),
    repos.mediaMoves.items(id, ["switched"], SHOWN, skip),
    mediaAccountOptions(),
    movesRest(),
    repos.mediaMoves.inFlight(id),
    stepUpPanelState(user),
  ]);
  const nameOf = (accountId: string) => accounts.find((account) => account.id === accountId)?.name ?? accountId;

  return (
    <div className="max-w-4xl space-y-8">
      <PageHeader
        title={move.fromAccountId ? `${nameOf(move.fromAccountId)} to ${nameOf(move.toAccountId)}` : `Chosen files to ${nameOf(move.toAccountId)}`}
        description={`Started ${formatDateTime(move.createdAt)}.`}
        back={{ href: "/admin/media/moves", label: "Moves" }}
        meta={<span className={STATE_BADGE[move.state]}>{STATE_LABEL[move.state]}</span>}
      />
      <MoveProgress move={{ id, state: move.state, note: move.note, counts, resting, inFlight }} failed={failed.map(fileOf)} moved={moved.map(fileOf)} stepUp={stepUp} />
      {pages > 1 ? (
        <nav aria-label="Pages of files" className="flex flex-wrap items-center gap-3 text-sm">
          {page > 1 ? (
            <Link href={`?page=${page - 1}`} className={buttonVariants.small}>
              Previous
            </Link>
          ) : null}
          <p className="tabular-nums">
            Page {page} of {pages}
          </p>
          {page < pages ? (
            <Link href={`?page=${page + 1}`} className={buttonVariants.small}>
              Next
            </Link>
          ) : null}
        </nav>
      ) : null}
    </div>
  );
}

export default function MovePage(props: PageProps) {
  return (
    <Suspense fallback={<MoveSkeleton />}>
      <FreshState>
        <MoveContent {...props} />
      </FreshState>
    </Suspense>
  );
}
