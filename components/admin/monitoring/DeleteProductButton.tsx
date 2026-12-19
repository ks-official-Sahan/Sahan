"use client";

import { useRouter } from "next/navigation";

import ActionForm, { ConfirmSubmitButton } from "@/components/admin/ui/ActionForm";
import { deleteProductAction } from "@/lib/actions/monitoring";
import type { ActionState } from "@/lib/actions/state";

/** Deletes a Product from its own page, then goes back to the dashboard: the page it was on no longer exists. */
export default function DeleteProductButton({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  // Navigate inside the action, not in onResult: the revalidated page renders not-found and unmounts this form before any effect runs.
  const action = async (previous: ActionState, formData: FormData) => {
    const result = await deleteProductAction(previous, formData);
    if (result.ok) router.replace("/admin/monitoring");
    return result;
  };
  return (
    <ActionForm action={action} removesItself>
      <input type="hidden" name="id" value={id} />
      <ConfirmSubmitButton variant="smallDanger" confirmMessage={`Delete "${name}" and all its Monitors and history?`} pendingLabel="Deleting...">
        Delete product
      </ConfirmSubmitButton>
    </ActionForm>
  );
}
