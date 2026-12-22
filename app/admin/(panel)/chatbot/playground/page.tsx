import type { Metadata } from "next";
import { Suspense } from "react";

import { ATTACK_CASES } from "@sahan-sac/chat-kit/attacks";

import Playground from "@/components/admin/chatbot/Playground";
import FreshState from "@/components/admin/ui/FreshState";
import PageHeader from "@/components/admin/ui/PageHeader";
import { formatDateTime } from "@/lib/admin/format";
import { loadAiRuntime } from "@/lib/ai/runtime";
import { requirePermission } from "@/lib/auth/dal";
import { readLastResult } from "@/lib/chatbot/playground";
import { playgroundCost } from "@/lib/chatbot/playground-live";
import { repos } from "@/lib/data";
import { getSetting } from "@/lib/settings/service";
import PlaygroundSkeleton from "./skeleton";

export const metadata: Metadata = {
  title: { absolute: "Chatbot playground - Admin" },
};

// Tries the chatbot with settings nobody saved (#176). Every answer comes from
// POST /api/admin/ai/playground, one question per request.
async function PlaygroundContent() {
  await requirePermission("manageChatbot");
  const [config, questions, runtime] = await Promise.all([getSetting("chatbot.config"), repos.chatTestQuestions.list(), loadAiRuntime("chat")]);

  return (
    <div className="space-y-8">
      <PageHeader
        title="Chatbot playground"
        description="Try the settings before visitors get them. Nothing you ask here is stored as a conversation or counts towards the visitors' daily limit. Costs are for the first model of the Chain; a fallback model can cost more."
      />
      <Playground
        config={config}
        cost={await playgroundCost(runtime, config)}
        questions={questions.map((row) => ({
          id: row.id,
          question: row.question,
          last: readLastResult(row.lastResult),
          lastRunAt: row.lastRunAt ? formatDateTime(row.lastRunAt) : null,
        }))}
        attacks={ATTACK_CASES.map(({ id, category, message }) => ({ id, category, message }))}
      />
    </div>
  );
}

export default function PlaygroundPage() {
  return (
    <Suspense fallback={<PlaygroundSkeleton />}>
      <FreshState>
        <PlaygroundContent />
      </FreshState>
    </Suspense>
  );
}
