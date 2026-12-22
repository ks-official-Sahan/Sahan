import { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import PageHeader from "@/components/admin/ui/PageHeader";
import { cardClass } from "@/components/admin/ui/styles";
import { chatAvailable } from "@/lib/ai/availability";
import { loadChatbotSettings } from "@/lib/ai/chatbot-settings";
import { loadAiRuntime } from "@/lib/ai/runtime";
import { hasPermission, requirePermission } from "@/lib/auth/dal";
import FreshState from "@/components/admin/ui/FreshState";
import ChatbotSkeleton from "./skeleton";

export const metadata: Metadata = {
  title: "Chatbot",
  robots: "noindex, nofollow, nocache",
};

const cardLinkClass = `${cardClass} block transition-colors hover:border-foreground/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring`;

async function ChatbotDashboardContent() {
  // Check permission for viewing chat history
  const user = await requirePermission("viewChatHistory");
  // SUPER_ADMIN reads chats but cannot train the bot: no link to a page it cannot open.
  const canTrain = hasPermission(user, "manageChatbotTraining");

  return (
    <div className="space-y-8">
      <PageHeader title="Chatbot" />

      {!chatAvailable(await loadAiRuntime("chat"), await loadChatbotSettings()) && (
        <p role="status" className="rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm">
          The chatbot is switched off (or no AI provider is set), so visitors do not see it. Switch it on in{" "}
          <Link href="/admin/chatbot/settings" className="font-medium underline underline-offset-4">
            Chatbot settings
          </Link>
          . Conversations and training data stay available here.
        </p>
      )}

      <div className="grid grid-cols-1 gap-6 s768:grid-cols-2">
        <Link href="/admin/chatbot/conversations" className={cardLinkClass}>
          <h2 className="text-base font-medium">Conversations</h2>
          <p className="mt-1 text-sm text-muted-foreground">View and manage chat sessions from visitors.</p>
        </Link>

        {canTrain ? (
          <Link href="/admin/chatbot/knowledge" className={cardLinkClass}>
            <h2 className="text-base font-medium">Knowledge</h2>
            <p className="mt-1 text-sm text-muted-foreground">See everything the chatbot knows and where it came from.</p>
          </Link>
        ) : null}

        {canTrain ? (
          <Link href="/admin/chatbot/training" className={cardLinkClass}>
            <h2 className="text-base font-medium">Training Data</h2>
            <p className="mt-1 text-sm text-muted-foreground">Create and manage FAQ entries and training examples.</p>
          </Link>
        ) : null}

        {canTrain ? (
          <Link href="/admin/chatbot/improvements" className={cardLinkClass}>
            <h2 className="text-base font-medium">Improvements</h2>
            <p className="mt-1 text-sm text-muted-foreground">Approve, edit or dismiss draft answers.</p>
          </Link>
        ) : null}
      </div>
    </div>
  );
}

export default async function ChatbotDashboard() {
  return (
    <Suspense fallback={<ChatbotSkeleton />}>
      <FreshState>
        <ChatbotDashboardContent />
      </FreshState>
    </Suspense>
  );
}
