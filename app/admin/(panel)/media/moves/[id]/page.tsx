import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import MoveProgress, { type MoveFile } from "@/components/admin/media/moves/MoveProgress";
import { STATE_LABEL } from "@/components/admin/media/moves/move-copy";
import FreshState from "@/components/admin/ui/FreshState";
import PageHeader from "@/components/admin/ui/PageHeader";
import { badgeClass } from "@/components/admin/ui/styles";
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

const SHOWN = 200;

export const metadata: Metadata = {
  title: "Media move",
  robots: "noindex, nofollow, nocache",
};

const fileOf = ({ id, label, error, cleanAfter }: MediaMoveItemRow): MoveFile => ({ id, label, error, until: cleanAfter ? formatDateTime(cleanAfter) : null });

async function MoveContent({ params }: { params: Promise<{ id: string }> }) {
  const user = await getOptionalUser();
  if (!user || user.mustChangePassword || !hasPermission(user, "manageMediaAccounts")) return notFound();

  const { id } = await params;
  const move = await repos.mediaMoves.get(id);
  if (!move) return notFound();
  const [counts, failed, moved, accounts, resting, stepUp] = await Promise.all([
    repos.mediaMoves.counts([id]),
    repos.mediaMoves.items(id, ["failed"], SHOWN),
    repos.mediaMoves.items(id, ["switched"], SHOWN),
    mediaAccountOptions(),
    movesRest(),
    stepUpPanelState(user),
  ]);
  const nameOf = (accountId: string) => accounts.find((account) => account.id === accountId)?.name ?? accountId;

  return (
    <div className="max-w-4xl space-y-8">
      <PageHeader
        title={move.fromAccountId ? `${nameOf(move.fromAccountId)} to ${nameOf(move.toAccountId)}` : `Chosen files to ${nameOf(move.toAccountId)}`}
        description={`Started ${formatDateTime(move.createdAt)}.`}
        back={{ href: "/admin/media/moves", label: "Moves" }}
        meta={<span className={badgeClass}>{STATE_LABEL[move.state]}</span>}
      />
      <MoveProgress move={{ id, state: move.state, note: move.note, counts, resting }} failed={failed.map(fileOf)} moved={moved.map(fileOf)} shown={SHOWN} stepUp={stepUp} />
    </div>
  );
}

export default function MovePage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<MoveSkeleton />}>
      <FreshState>
        <MoveContent params={params} />
      </FreshState>
    </Suspense>
  );
}
