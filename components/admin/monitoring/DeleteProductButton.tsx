"use client";

import { useRouter } from "next/navigation";

import ActionForm, { ConfirmSubmitButton } from "@/components/admin/ui/ActionForm";
import { deleteProductAction } from "@/lib/actions/monitoring";

/** Deletes a Product from its own page, then goes back to the dashboard: the page it was on no longer exists. */
export default function DeleteProductButton({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  return (
    <ActionForm action={deleteProductAction} removesItself onResult={(state) => state.ok && router.replace("/admin/monitoring")}>
      <input type="hidden" name="id" value={id} />
      <ConfirmSubmitButton variant="smallDanger" confirmMessage={`Delete "${name}" and all its Monitors and history?`} pendingLabel="Deleting...">
        Delete product
      </ConfirmSubmitButton>
    </ActionForm>
  );
}
