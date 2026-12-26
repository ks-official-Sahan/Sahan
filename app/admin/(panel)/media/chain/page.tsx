import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import UploadChains from "@/components/admin/media/UploadChains";
import EmptyState from "@/components/admin/ui/EmptyState";
import FreshState from "@/components/admin/ui/FreshState";
import Notice from "@/components/admin/ui/Notice";
import PageHeader from "@/components/admin/ui/PageHeader";
import { getOptionalUser, hasPermission } from "@/lib/auth/dal";
import { stepUpPanelState } from "@/lib/auth/step-up";
import { repos } from "@/lib/data";
import { mediaStorage, uploadLimits } from "@/lib/media/storage";
import { chainsApply, mayTakeFiles, type UploadChains as Chains } from "@/lib/media/upload-chain";
import UploadChainSkeleton from "./skeleton";

export const metadata: Metadata = {
  title: "Upload chain",
  robots: "noindex, nofollow, nocache",
};

async function UploadChainContent() {
  const user = await getOptionalUser();
  if (!user || user.mustChangePassword || !hasPermission(user, "manageMediaAccounts")) return notFound();

  // Read now, not from the kept copy: the reasons shown must match the accounts as they are.
  const [{ uploads }, rows, chainRows, stepUp] = await Promise.all([mediaStorage(0), repos.mediaAccounts.list(), repos.mediaUploadChains.list(), stepUpPanelState(user)]);
  // One byte: an account that is exactly at its cap takes nothing.
  const limits = await uploadLimits(uploads, 1);
  const applies = chainsApply(uploads);
  const usable = applies ? uploads.map((account) => account.id) : [];
  const chains = Object.fromEntries(chainRows.map((row) => [row.type, row.accountIds])) as Chains;
  const fallback = uploads.find((account) => mayTakeFiles(account.id, limits));

  return (
    <div className="space-y-8">
      <PageHeader title="Upload chain" description="The order in which accounts are tried for a new file. Files already stored stay where they are." />
      {applies ? null : (
        <Notice tone="warning">
          <p>
            {rows.length > 0 ? "No account in the panel can take files, so the accounts set in the environment take them and the chains below do not apply yet." : "The accounts set in the environment take new files. Chains order the accounts added in the panel."}{" "}
            {fallback ? (
              <>
                The next file goes to <span className="font-semibold">{fallback.id}</span>.
              </>
            ) : (
              "None of those can take a file now, so uploads are refused."
            )}
          </p>
        </Notice>
      )}
      {rows.length > 0 ? (
        <UploadChains
          chains={chains}
          unsavedMain={applies ? usable : rows.map((row) => row.id)}
          facts={{ accounts: rows.map(({ id, name, readOnly, testPassed }) => ({ id, name, readOnly, testPassed })), usable, limits }}
          applies={applies}
          stepUp={stepUp}
        />
      ) : (
        <EmptyState title="No media accounts yet" description="Add an account in the panel to choose where new files go." />
      )}
    </div>
  );
}

export default function UploadChainPage() {
  return (
    <Suspense fallback={<UploadChainSkeleton />}>
      <FreshState>
        <UploadChainContent />
      </FreshState>
    </Suspense>
  );
}
