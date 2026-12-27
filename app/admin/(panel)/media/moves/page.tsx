import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { progressText, STATE_BADGE, STATE_LABEL, totalsOf } from "@/components/admin/media/moves/move-copy";
import EmptyState from "@/components/admin/ui/EmptyState";
import FreshState from "@/components/admin/ui/FreshState";
import PageHeader from "@/components/admin/ui/PageHeader";
import { buttonVariants, linkClass, listFrameClass } from "@/components/admin/ui/styles";
import { formatDateTime } from "@/lib/admin/format";
import { getOptionalUser, hasPermission } from "@/lib/auth/dal";
import { repos } from "@/lib/data";
import { mediaAccountOptions } from "@/lib/media/account-options-now";
import { cn } from "@/lib/utils";
import MovesSkeleton from "./skeleton";

const LATEST = 20;

export const metadata: Metadata = {
  title: "Media moves",
  robots: "noindex, nofollow, nocache",
};

async function MovesContent() {
  const user = await getOptionalUser();
  if (!user || user.mustChangePassword || !hasPermission(user, "manageMediaAccounts")) return notFound();

  const [moves, accounts] = await Promise.all([repos.mediaMoves.list(LATEST), mediaAccountOptions()]);
  const counts = await repos.mediaMoves.counts(moves.map((move) => move.id));
  const names = new Map(accounts.map(({ id, name }) => [id, name]));
  const nameOf = (id: string) => names.get(id) ?? id;

  return (
    <div className="max-w-4xl space-y-8">
      <PageHeader title="Moves" description={`Files on their way from one account to another. The latest ${LATEST} moves are listed.`} />
      {moves.length === 0 ? (
        <EmptyState
          title="No moves yet"
          description="Select files in the Library, or empty an account on the Accounts page."
          action={
            <Link href="/admin/media/library" className={buttonVariants.small}>
              Open the Library
            </Link>
          }
        />
      ) : (
        <ul className={cn(listFrameClass, "divide-y divide-border")}>
          {moves.map((move) => (
            <li key={move.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-4 text-sm">
              <div className="min-w-0 flex-1 basis-60 space-y-1">
                <Link href={`/admin/media/moves/${move.id}`} className={cn(linkClass, "inline-flex min-h-6 items-center [overflow-wrap:anywhere]")}>
                  {move.fromAccountId ? `${nameOf(move.fromAccountId)} to ${nameOf(move.toAccountId)}` : `Chosen files to ${nameOf(move.toAccountId)}`}
                </Link>
                <p className="text-muted-foreground tabular-nums">
                  {formatDateTime(move.createdAt)}. {progressText(totalsOf(counts.filter((count) => count.moveId === move.id)))}.
                </p>
              </div>
              <span className={STATE_BADGE[move.state]}>{STATE_LABEL[move.state]}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function MovesPage() {
  return (
    <Suspense fallback={<MovesSkeleton />}>
      <FreshState>
        <MovesContent />
      </FreshState>
    </Suspense>
  );
}
