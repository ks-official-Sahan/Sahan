"use client";

import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import ActionForm, { ConfirmSubmitButton } from "@/components/admin/ui/ActionForm";
import EmptyState from "@/components/admin/ui/EmptyState";
import { deleteChatSessionAction } from "@/lib/actions/chatbot";
import { queryKeys } from "@/lib/cache/query-keys";
import { badgeClass, buttonVariants, linkClass, tableClass, tableFrameClass, tdClass, thClass } from "@/components/admin/ui/styles";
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
  const { data: sessions = [], isFetching, isError } = useAdminChatbotSessions({ limit: CHAT_SESSIONS_PAGE_SIZE, offset, ...(filter ? { filter } : {}) });

  const isEmpty = !isFetching && !isError && sessions.length === 0 && offset === 0;
  if (isEmpty && !filter) {
    return <EmptyState title="No conversations yet" description="Visitor chats will appear here once someone uses the chatbot." />;
  }

  return (
    <div className="space-y-4">
      <div role="group" aria-label="Filter conversations" className="no-scrollbar flex w-fit max-w-full gap-1 overflow-x-auto rounded-full border border-border bg-card p-1">
        {FILTERS.map(({ value, label }) => (
          <button
            key={label}
            type="button"
            aria-pressed={filter === value}
            onClick={() => {
              setFilter(value);
              setOffset(0);
            }}
            className={cn(
              "h-9 shrink-0 rounded-full px-4 text-sm font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(pointer:coarse)]:h-11",
              filter === value ? "bg-muted text-foreground ring-1 ring-inset ring-foreground/25" : "text-muted-foreground hover:bg-muted hover:text-foreground"
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {isError ? (
        <p role="alert" className="rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          Could not refresh conversations. Showing the last loaded list.
        </p>
      ) : null}

      {isEmpty ? (
        <EmptyState title="No matching conversations" description="No conversation has a reply like this." />
      ) : (
        <div className={tableFrameClass} aria-busy={isFetching}>
          <table className={cn(tableClass, "min-w-0 s640:min-w-[40rem]", isFetching && "opacity-80 transition-opacity")}>
            <thead className="border-b border-border">
              <tr>
                <th scope="col" className={thClass}>
                  Session ID
                </th>
                <th scope="col" className={`${thClass} hidden s640:table-cell`}>
                  Messages
                </th>
                <th scope="col" className={thClass}>
                  Lead Captured
                </th>
                <th scope="col" className={`${thClass} hidden s640:table-cell`}>
                  Contact
                </th>
                <th scope="col" className={`${thClass} hidden s640:table-cell`}>
                  Date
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
                    <Link href={`/admin/chatbot/conversations/${session.sessionId}`} className={`${linkClass} font-mono text-sm`}>
                      {session.sessionId.slice(0, 8)}...
                    </Link>
                    <span className="mt-0.5 block text-xs text-muted-foreground s640:hidden">{session.inquiry?.email || "-"} · {formatDateTime(session.createdAt)}</span>
                  </td>
                  <td className={`${tdClass} tabular-nums hidden s640:table-cell`}>{session.messagesCount}</td>
                  <td className={tdClass}>
                    {session.capturedLead ? (
                      <span className={badgeClass}>Yes</span>
                    ) : (
                      <span className="text-muted-foreground">No</span>
                    )}
                  </td>
                  <td className={`${tdClass} hidden s640:table-cell`}>{session.inquiry?.email || "-"}</td>
                  <td className={`${tdClass} tabular-nums text-muted-foreground hidden s640:table-cell`}>{formatDateTime(session.createdAt)}</td>
                  {canDelete ? (
                    <td className={`${tdClass} text-right`}>
                      <ActionForm
                        action={deleteChatSessionAction}
                        removesItself
                        onResult={(result) => {
                          if (result.ok) void queryClient.invalidateQueries({ queryKey: queryKeys.admin.chatbotSessions.all });
                        }}
                      >
                        <input type="hidden" name="sessionId" value={session.sessionId} />
                        <ConfirmSubmitButton
                          variant="smallDanger"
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
            disabled={sessions.length < CHAT_SESSIONS_PAGE_SIZE}
            className={buttonVariants.small}
          >
            Older
          </button>
        </nav>
      ) : null}
    </div>
  );
}
