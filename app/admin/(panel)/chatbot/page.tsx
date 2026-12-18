import { Metadata } from "next";
import Link from "next/link";

import { chatbotEnabled } from "@/lib/ai/availability";
import { hasPermission, requirePermission } from "@/lib/auth/dal";
import { buttonVariants, cardClass } from "@/components/admin/ui/styles";
import { Suspense } from "react";
import PanelLoading from "@/app/admin/(panel)/loading";

export const metadata: Metadata = {
  title: "Chatbot",
  robots: "noindex, nofollow, nocache",
};

async function ChatbotDashboardContent() {
  // Check permission for viewing chat history
  const user = await requirePermission("viewChatHistory");
  // SUPER_ADMIN reads chats but cannot train the bot: no link to a page it cannot open.
  const canTrain = hasPermission(user, "manageChatbotTraining");

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Chatbot Management</h1>
        <p className="mt-1 text-sm text-muted-foreground">Manage conversations and training data for the chatbot.</p>
      </div>

      {!chatbotEnabled() && (
        <p role="status" className="rounded-md border border-border bg-muted p-3 text-sm">
          The chatbot is turned off by ENABLE_CHATBOT (or no AI provider key is set), so visitors do not see it. Conversations and
          training data stay available here.
        </p>
      )}

      <div className="grid grid-cols-1 gap-6 s768:grid-cols-2">
        <section className={cardClass} aria-labelledby="conversations-heading">
          <h2 id="conversations-heading" className="text-base font-medium">
            Conversation History
          </h2>
          <p className="mb-4 mt-1 text-sm text-muted-foreground">View and manage chat sessions from visitors.</p>
          <Link href="/admin/chatbot/conversations" className={buttonVariants.primary}>
            View Conversations
          </Link>
        </section>

        {canTrain ? (
          <section className={cardClass} aria-labelledby="training-heading">
            <h2 id="training-heading" className="text-base font-medium">
              Training Data
            </h2>
            <p className="mb-4 mt-1 text-sm text-muted-foreground">
              Create and manage FAQ entries and training examples.
            </p>
            <Link href="/admin/chatbot/training" className={buttonVariants.primary}>
              Manage Training Data
            </Link>
          </section>
        ) : null}
      </div>
    </div>
  );
}

export default function ChatbotDashboard() {
  return (
    <Suspense fallback={<PanelLoading />}>
      <ChatbotDashboardContent />
    </Suspense>
  );
}
