"use client";

import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import ActionForm, { ConfirmSubmitButton } from "@/components/admin/ui/ActionForm";
import EmptyState from "@/components/admin/ui/EmptyState";
import { deleteChatSessionAction } from "@/lib/actions/chatbot";
import { queryKeys } from "@/lib/cache/query-keys";
import Notice from "@/components/admin/ui/Notice";
import { badgeSuccessClass, buttonVariants, linkClass, quietDangerClass, segmentClass, segmentItemClass, tableClass, tableFrameClass, tdClass, thClass } from "@/components/admin/ui/styles";
import { useAdminChatbotSessions } from "@/lib/admin/hooks/use-chatbot-sessions";
import { CHAT_SESSIONS_PAGE_SIZE, type ChatSessionFilter } from "@sahan-sac/chat-kit/session-summaries";
import { cn } from "@/lib/utils";
import LinkRow from "@/components/admin/ui/LinkRow";
import { formatDateTime } from "@/lib/admin/format";

const FILTERS: { value: ChatSessionFilter | undefined; label: string }[] = [
  { value: undefined, label: "All" },
  { value: "unanswered", label: "Unanswered" },
  { value: "badly-rated", label: "Badly rated" },
];

export default function ConversationsClient({ canDelete = false }: { canDelete?: boolean }) {
  const queryClient = useQueryClient();
  const [offset, setOffset] = useState(0);
  const [filter, setFilter] = useState<ChatSessionFilter | undefined>();
  const { data: sessions = [], isPending, isPlaceholderData, isError } = useAdminChatbotSessions({ limit: CHAT_SESSIONS_PAGE_SIZE, offset, ...(filter ? { filter } : {}) });

  // Another filter or page is on its way and the old rows are still shown. The 30 s poll does not count: it must not dim the list.
  const stale = isPlaceholderData;
  const isEmpty = !isPending && !stale && !isError && sessions.length === 0;
  if (isEmpty && !filter && offset === 0) {
    return <EmptyState title="No conversations yet" description="Visitor chats will appear here once someone uses the chatbot." />;
  }

  return (
    <div className="space-y-4">
      <div role="group" aria-label="Filter conversations" className={segmentClass}>
        {FILTERS.map(({ value, label }) => (
          <button
            key={label}
            type="button"
            aria-pressed={filter === value}
            onClick={() => {
              setFilter(value);
              setOffset(0);
            }}
            className={segmentItemClass(filter === value)}
          >
            {label}
          </button>
        ))}
      </div>

      {isError ? (
        <Notice tone="danger" alert>
          Could not refresh conversations. Showing the last loaded list.
        </Notice>
      ) : null}

      {isEmpty ? (
        offset > 0 ? (
          <EmptyState title="No older conversations" description="This is the end of the list." />
        ) : (
          <EmptyState title="No matching conversations" description="No conversation has a reply like this." />
        )
      ) : (
        <div className={tableFrameClass} aria-busy={stale || isPending}>
          <table className={cn(tableClass, "min-w-0 s640:min-w-[40rem]", "transition-opacity duration-150", stale && "opacity-60")}>
            <thead className="border-b border-border">
              <tr>
                <th scope="col" className={thClass}>
                  Visitor
                </th>
                <th scope="col" className={`${thClass} hidden s640:table-cell`}>
                  Messages
                </th>
                <th scope="col" className={`${thClass} hidden s640:table-cell`}>
                  Lead
                </th>
                <th scope="col" className={`${thClass} hidden s640:table-cell`}>
                  Started
                </th>
                {canDelete ? (
                  <th scope="col" className={thClass}>
                    <span className="sr-only">Actions</span>
                  </th>
                ) : null}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {sessions.map((session) => (
                <LinkRow key={session.id} href={`/admin/chatbot/conversations/${session.sessionId}`} className="hover:bg-muted/40">
                  <td className={tdClass}>
                    <Link href={`/admin/chatbot/conversations/${session.sessionId}`} className={cn(linkClass, "inline-block min-h-6 break-all")}>
                      {session.inquiry?.email || "Anonymous visitor"}
                    </Link>
                    <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                      <span className="font-mono">{session.sessionId.slice(0, 8)}...</span>
                      <span className="tabular-nums s640:hidden">{formatDateTime(session.createdAt)}</span>
                      {session.capturedLead ? <span className={cn(badgeSuccessClass, "s640:hidden")}>Lead</span> : null}
                    </span>
                  </td>
                  <td className={`${tdClass} tabular-nums hidden s640:table-cell`}>{session.messagesCount}</td>
                  <td className={`${tdClass} hidden s640:table-cell`}>{session.capturedLead ? <span className={badgeSuccessClass}>Lead</span> : <span className="text-muted-foreground">No</span>}</td>
                  <td className={`${tdClass} tabular-nums text-muted-foreground hidden s640:table-cell`}>{formatDateTime(session.createdAt)}</td>
                  {canDelete ? (
                    <td className={`${tdClass} text-right`}>
                      <ActionForm
                        className="flex justify-end"
                        action={deleteChatSessionAction}
                        removesItself
                        onResult={(result) => {
                          if (result.ok) void queryClient.invalidateQueries({ queryKey: queryKeys.admin.chatbotSessions.all });
                        }}
                      >
                        <input type="hidden" name="sessionId" value={session.sessionId} />
                        <ConfirmSubmitButton
                          variant="small"
                          className={quietDangerClass}
                          pendingLabel="Deleting..."
                          confirmMessage="Delete this conversation and all its messages? This cannot be undone."
                        >
                          Delete
                        </ConfirmSubmitButton>
                      </ActionForm>
                    </td>
                  ) : null}
                </LinkRow>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {offset > 0 || sessions.length === CHAT_SESSIONS_PAGE_SIZE ? (
        <nav aria-label="Pagination" className="flex items-center justify-end gap-2 text-sm">
          <button
            type="button"
            onClick={() => setOffset(Math.max(0, offset - CHAT_SESSIONS_PAGE_SIZE))}
            disabled={offset === 0}
            className={buttonVariants.small}
          >
            Newer
          </button>
          <button
            type="button"
            onClick={() => setOffset(offset + CHAT_SESSIONS_PAGE_SIZE)}
            disabled={stale || sessions.length < CHAT_SESSIONS_PAGE_SIZE}
            className={buttonVariants.small}
          >
            Older
          </button>
        </nav>
      ) : null}
    </div>
  );
}
