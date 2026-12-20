import { Metadata } from "next";
import { dehydrate, HydrationBoundary } from "@tanstack/react-query";

import { hasPermission, requirePermission } from "@/lib/auth/dal";
import { getServerQueryClient } from "@/lib/cache/query-client.server";
import { queryKeys } from "@/lib/cache/query-keys";
import { listSessionSummaries } from "@/lib/chatbot/session";
import { CHAT_SESSIONS_PAGE_SIZE } from "@sahan-sac/chat-kit/session-summaries";
import ConversationsClient from "@/components/admin/chatbot/ConversationsClient";
import PageHeader from "@/components/admin/ui/PageHeader";
import { Suspense } from "react";
import FreshState from "@/components/admin/ui/FreshState";
import ConversationsSkeleton from "./skeleton";

export const metadata: Metadata = {
  title: "Conversations",
  robots: "noindex, nofollow, nocache",
};

async function ConversationsPageContent() {
  const user = await requirePermission("viewChatHistory");

  // First page rendered from the server; the client then polls for new chats.
  const params = { limit: CHAT_SESSIONS_PAGE_SIZE, offset: 0 };
  const queryClient = getServerQueryClient();
  await queryClient.prefetchQuery({
    queryKey: queryKeys.admin.chatbotSessions.list(params),
    queryFn: () => listSessionSummaries(params),
  });

  return (
    <div className="space-y-8">
      <PageHeader
        title="Conversations"
        description="Recent chat sessions from visitors. Click a session to view the full conversation."
        back={{ href: "/admin/chatbot", label: "Chatbot" }}
      />

      <HydrationBoundary state={dehydrate(queryClient)}>
        <ConversationsClient canDelete={hasPermission(user, "manageChatbot")} />
      </HydrationBoundary>
    </div>
  );
}

export default function ConversationsPage() {
  return (
    <Suspense fallback={<ConversationsSkeleton />}>
      <FreshState>
        <ConversationsPageContent />
      </FreshState>
    </Suspense>
  );
}
