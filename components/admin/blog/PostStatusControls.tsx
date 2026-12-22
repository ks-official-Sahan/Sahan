"use client";

import { useActionState, useEffect, useState } from "react";

import LocalDateTimeField from "@/components/admin/ui/LocalDateTimeField";
import { buttonVariants, fieldClass } from "@/components/admin/ui/styles";
import { archivePostAction, setPostStatusAction } from "@/lib/actions/blog";
import { idleState } from "@/lib/actions/state";
import { toast } from "@/lib/admin/toast";

import PublishCheck from "./checks/PublishCheck";
import PublishSheet from "./checks/PublishSheet";

// Publish / unpublish / archive / schedule for a saved post. These are submit
// buttons with their own formAction inside the editor's <form>, never a
// nested <form>: HTML forbids nesting, the parser drops the inner tag, and
// the server HTML then disagrees with the hydrated tree. A formAction submit
// also sends the editor's fields, but setPostStatusAction reads only `id`,
// `action` and `publishAt`, so unsaved edits are ignored, never written.

type PostStatus = "DRAFT" | "SCHEDULED" | "PUBLISHED" | "ARCHIVED";

export default function PostStatusControls({
  postId,
  status,
  publishAt,
  canPublish,
  canUseAi,
  canDelete,
}: {
  postId: string;
  status: PostStatus;
  publishAt: string | null;
  canPublish: boolean;
  canUseAi: boolean;
  canDelete: boolean;
}) {
  const [state, dispatch, pending] = useActionState(setPostStatusAction, idleState);
  const [archiveState, archiveDispatch, archivePending] = useActionState(archivePostAction, idleState);

  const [publishOpen, setPublishOpen] = useState(false);
  const [scheduleOpen, setScheduleOpen] = useState(false);

  const handleAction = (actionName: string) => (formData: FormData) => {
    setPublishOpen(false);
    formData.set("action", actionName);
    dispatch(formData);
  };

  useEffect(() => {
    if (state.message) toast.success(state.message);
    if (state.error) toast.error(state.error);
  }, [state]);

  useEffect(() => {
    if (archiveState.message) toast.success(archiveState.message);
    if (archiveState.error) toast.error(archiveState.error);
  }, [archiveState]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {canPublish && status !== "PUBLISHED" ? (
          <>
            <button type="button" onClick={() => setPublishOpen(true)} disabled={pending} className={buttonVariants.small}>
              Publish now
            </button>
            <PublishSheet
              open={publishOpen}
              onClose={() => setPublishOpen(false)}
              target={{ postId }}
              canUseAi={canUseAi}
              description="Checks and publishes the last saved version. Save first to include your edits."
            >
              <button type="submit" formAction={handleAction("publish")} disabled={pending} className={buttonVariants.primary}>
                {pending ? "Publishing…" : "Publish"}
              </button>
            </PublishSheet>
          </>
        ) : null}
        {canPublish && status !== "DRAFT" && status !== "ARCHIVED" ? (
          <button type="submit" formAction={handleAction("unpublish")} disabled={pending} className={buttonVariants.small}>
            Move to draft
          </button>
        ) : null}
        {canDelete && status !== "ARCHIVED" ? (
          <button type="submit" formAction={archiveDispatch} disabled={archivePending} className={buttonVariants.smallDanger}>
            Archive
          </button>
        ) : null}
      </div>
      {(canPublish || canDelete) && <p className="text-xs text-muted-foreground">Acts on the last saved version. Save first to include your edits.</p>}

      {canPublish ? (
        <details onToggle={(event) => setScheduleOpen(event.currentTarget.open)}>
          <summary className="admin-disclosure text-sm">Schedule for later</summary>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <label htmlFor="post-publish-at" className="sr-only">
              Publish at
            </label>
            <LocalDateTimeField id="post-publish-at" name="publishAt" defaultValue={publishAt} className={fieldClass} />
            <button type="submit" formAction={handleAction("schedule")} disabled={pending} className={buttonVariants.small}>
              {pending ? "Saving…" : "Schedule"}
            </button>
          </div>
          {state.fieldErrors?.publishAt ? <p className="mt-1 text-xs text-destructive">{state.fieldErrors.publishAt}</p> : null}
          {scheduleOpen ? (
            <div className="mt-3">
              <PublishCheck target={{ postId }} canUseAi={canUseAi} />
            </div>
          ) : null}
        </details>
      ) : null}
    </div>
  );
}
