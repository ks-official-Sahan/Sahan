import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import FreshState from "@/components/admin/ui/FreshState";
import PageHeader from "@/components/admin/ui/PageHeader";
import { badgeDangerClass, badgeSuccessClass, badgeWarningClass, cardClass, linkClass } from "@/components/admin/ui/styles";
import ChatMarkdown from "@/components/site/chat/ChatMarkdown";
import { formatDateTime } from "@/lib/admin/format";
import { hasPermission, requirePermission } from "@/lib/auth/dal";
import { CHAT_SESSION_ID, readReplySources } from "@/lib/chatbot/conversation";
import { repos } from "@/lib/data";
import type { ChatConversationMessageRow, ChatConversationRow } from "@/lib/data/chat";

import ConversationSkeleton from "./skeleton";

export const metadata: Metadata = {
  title: "Conversation",
  robots: "noindex, nofollow, nocache",
};

// shortcut: only the newest messages are shown, add paging if a real conversation gets this long.
const MESSAGE_LIMIT = 300;

const SEARCH_LABELS: Record<string, string> = { voyage: "Voyage search", text: "Text search" };

function Lead({ conversation, canOpenLead }: { conversation: ChatConversationRow; canOpenLead: boolean }) {
  const { inquiry, leadName, leadContact } = conversation;
  if (!inquiry && !leadName && !leadContact) return null;
  return (
    <section aria-labelledby="conversation-lead" className={cardClass}>
      <h2 id="conversation-lead" className="text-base font-semibold">
        Lead
      </h2>
      <p className="mt-2 break-words text-sm">
        {[inquiry?.name ?? leadName, inquiry?.email ?? leadContact].filter(Boolean).join(" · ")}
      </p>
      {inquiry && canOpenLead ? (
        <Link href={`/admin/leads/${inquiry.id}`} className={`${linkClass} mt-3 inline-block text-sm`}>
          Open lead
        </Link>
      ) : null}
    </section>
  );
}

function Message({ message }: { message: ChatConversationMessageRow }) {
  const isReply = message.role === "assistant";
  const sources = readReplySources(message.sources);
  const facts = [message.model, message.provider, message.search && (SEARCH_LABELS[message.search] ?? message.search), message.searchNote].filter(Boolean);
  return (
    <li className={cardClass}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h3 className="text-sm font-semibold">{isReply ? "Assistant" : "Visitor"}</h3>
        <time dateTime={message.createdAt.toISOString()} className="text-xs tabular-nums text-muted-foreground">
          {formatDateTime(message.createdAt)}
        </time>
        {message.answered === false ? <span className={badgeWarningClass}>Unanswered</span> : null}
        {message.rating === 1 ? <span className={badgeSuccessClass}>Helpful</span> : null}
        {message.rating === -1 ? <span className={badgeDangerClass}>Not helpful</span> : null}
      </div>
      <div className="mt-3 max-w-[70ch] text-sm">
        {isReply ? <ChatMarkdown text={message.content} /> : <p className="whitespace-pre-wrap break-words leading-relaxed">{message.content}</p>}
      </div>
      {sources.length > 0 ? (
        <div className="mt-4 text-sm">
          <h4 className="text-xs font-semibold text-muted-foreground">Sources</h4>
          <ul className="mt-1.5 space-y-1.5">
            {sources.map(({ title, href }, index) => (
              <li key={index} className="break-words">
                {href ? (
                  <a href={href} target="_blank" rel="noopener noreferrer" className={linkClass}>
                    {title}
                    <span className="sr-only"> (opens in a new tab)</span>
                  </a>
                ) : (
                  title
                )}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {facts.length > 0 ? <p className="mt-4 break-words text-xs text-muted-foreground">{facts.join(" · ")}</p> : null}
    </li>
  );
}

async function ConversationPageContent({ params }: { params: Promise<{ sessionId: string }> }) {
  const user = await requirePermission("viewChatHistory");
  const { sessionId } = await params;
  const conversation = CHAT_SESSION_ID.test(sessionId) ? await repos.chat.findConversation(sessionId, MESSAGE_LIMIT) : null;
  if (!conversation) notFound();

  return (
    <div className="space-y-8">
      <PageHeader
        title="Conversation"
        description={`Started ${formatDateTime(conversation.createdAt)}${conversation.pagePath ? ` on ${conversation.pagePath}` : ""}`}
        back={{ href: "/admin/chatbot/conversations", label: "Conversations" }}
      />
      <Lead conversation={conversation} canOpenLead={hasPermission(user, "viewLeads")} />
      <section aria-labelledby="conversation-messages" className="space-y-4">
        <h2 id="conversation-messages" className="text-base font-semibold">
          Messages
        </h2>
        {conversation.messages.length === MESSAGE_LIMIT ? (
          <p className="text-sm text-muted-foreground">Only the last {MESSAGE_LIMIT} messages are shown.</p>
        ) : null}
        {conversation.messages.length === 0 ? (
          <p className="text-sm text-muted-foreground">No messages were stored.</p>
        ) : (
          <ol className="space-y-4">
            {conversation.messages.map((message) => (
              <Message key={message.id} message={message} />
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}

export default function ConversationPage(props: Parameters<typeof ConversationPageContent>[0]) {
  return (
    <Suspense fallback={<ConversationSkeleton />}>
      <FreshState>
        <ConversationPageContent {...props} />
      </FreshState>
    </Suspense>
  );
}
