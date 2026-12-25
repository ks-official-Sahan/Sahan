import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense, type ReactNode } from "react";

import { chatbotSwitchOn } from "@sahan-sac/ai-core/availability";

import AiSwitchForm from "@/components/admin/ai/AiSwitchForm";
import PrivacyApproval from "@/components/admin/chatbot/PrivacyApproval";
import AiContextForm from "@/components/admin/settings/AiContextForm";
import ChatbotConfigForm from "@/components/admin/settings/ChatbotConfigForm";
import FreshState from "@/components/admin/ui/FreshState";
import PageHeader from "@/components/admin/ui/PageHeader";
import { setChatbotSwitchAction } from "@/lib/actions/ai-switches";
import { loadChatbotSettings } from "@/lib/ai/chatbot-settings";
import { setLeadDraftsAction, setWeeklyDraftsAction } from "@/lib/actions/chatbot-ai-uses";
import { chatAvailable } from "@/lib/ai/availability";
import { loadAiRuntime } from "@/lib/ai/runtime";
import { hasPermission, requireUser } from "@/lib/auth/dal";
import { SUPER_ROLE } from "@/lib/auth/permissions";
import { aiUsesNow } from "@/lib/chatbot/improve/switches";
import { readChatbotPrivacy } from "@/lib/chatbot/privacy";
import { conversationCutoff } from "@/lib/chatbot/privacy-text";
import { repos } from "@/lib/data";
import { getEnv } from "@/lib/env";
import { log } from "@/lib/log";
import { getSetting } from "@/lib/settings/service";
import ChatbotSettingsSkeleton from "./skeleton";

export const metadata: Metadata = {
  title: { absolute: "Chatbot settings - Admin" },
};

async function loadPrivacy() {
  try {
    const [record, expired] = await Promise.all([readChatbotPrivacy(), repos.chat.countExpired(conversationCutoff())]);
    return { ...record, expired };
  } catch (error) {
    log.error("chatbot privacy section could not be read", { error: error instanceof Error ? error.name : "unknown" });
    return null;
  }
}

// The chatbot's switch, tone and greeting, and guidance (#146). Each section keeps
// the permission it had on Settings: the switch needs manageChatbotTraining and
// manageChatbot or manageSettings (see lib/actions/ai-switches.ts), the tone and
// greeting manageChatbot, the guidance manageSettings. The page opens for anyone
// holding manageChatbot or manageSettings. The privacy record (#178) is for developers only.
async function ChatbotSettingsContent() {
  const user = await requireUser();
  const canConfigure = hasPermission(user, "manageChatbot");
  const canGuide = hasPermission(user, "manageSettings");
  if (!canConfigure && !canGuide) notFound();
  const canSwitch = (canConfigure || canGuide) && hasPermission(user, "manageChatbotTraining");

  const isDeveloper = user.role === SUPER_ROLE;

  const [runtime, settings, config, aiContext, privacy, aiUses] = await Promise.all([
    loadAiRuntime("chat"),
    loadChatbotSettings(),
    canConfigure ? getSetting("chatbot.config") : null,
    canGuide ? getSetting("ai.context") : null,
    isDeveloper ? loadPrivacy() : null,
    canSwitch ? aiUsesNow() : null,
  ]);
  const on = chatbotSwitchOn(getEnv(), runtime.switches.chatbot, settings);

  const sections: (SectionSpec | false | null)[] = [
    {
      id: "switch",
      title: "Chatbot on or off",
      description: "Whether the chatbot widget shows on the public site and answers visitors. Until this is saved, ENABLE_CHATBOT and the feature flag decide.",
      content: (
        <AiSwitchForm
          action={setChatbotSwitchAction}
          label="Show the chatbot widget on the public site"
          checked={on}
          disabled={!canSwitch}
          confirmMessage="Save this chatbot switch? Visitors see the change straight away."
          hint={
            canSwitch
              ? "Without a chat provider that is on, visitors see the contact options instead of answers. Visitors see the change at once."
              : "Changing this switch needs the training permission and chatbot or settings access. The box shows the current state."
          }
        />
      ),
    },
    canConfigure &&
      config && {
        id: "tone",
        title: "Personality, questions, pages and daily limit",
        description: "How the chatbot sounds, what it suggests asking, which pages show it, and how many replies the AI may give in a day.",
        content: <ChatbotConfigForm value={config} />,
      },
    canGuide &&
      aiContext && {
        id: "guidance",
        title: "Chatbot guidance",
        description: "Standing guidance for the chatbot: what it should say about availability, rates or projects, and what it must not discuss.",
        content: <AiContextForm value={aiContext} form="chatbot" />,
      },
    aiUses && {
      id: "ai-uses",
      title: "AI help with draft answers",
      description: "Both are off at first. They need the new privacy wording to be live, and every draft waits for approval on Improvements.",
      content: (
        <div className="space-y-6">
          {aiUses.allowed ? null : (
            <p role="status" className="text-sm">
              These cannot be switched on until a developer records that the new privacy wording is live.
            </p>
          )}
          <AiSwitchForm
            action={setWeeklyDraftsAction}
            label="Draft answers once a week from unanswered and badly rated questions"
            checked={aiUses.weeklyDrafts}
            disabled={!aiUses.allowed}
            confirmMessage="Save this switch? When it is on, questions with personal details removed go to the chat AI providers once a week."
            hint="Runs on Monday morning (UTC), for the questions most people asked. You get one email when new drafts are ready."
          />
          <AiSwitchForm
            action={setLeadDraftsAction}
            label="Let the AI propose a draft answer from a lead"
            checked={aiUses.leadDrafts}
            disabled={!aiUses.allowed}
            confirmMessage="Save this switch? When it is on, a person can send a lead's text, with personal details removed, to an AI provider."
            hint="Only when someone asks for it on a lead from the contact form, and only with providers whose terms say they do not train on it."
          />
        </div>
      ),
    },
    isDeveloper && {
        id: "privacy",
        title: "Conversation deletion and privacy",
        description: "Conversations are deleted 180 days after their last message, except those linked to a lead. This and the AI uses of conversations stay off until the new privacy wording is live.",
        content: privacy ? (
          <PrivacyApproval {...privacy} />
        ) : (
          <p role="status" className="text-sm">
            The privacy record could not be read. Reload the page to try again.
          </p>
        ),
      },
  ];
  const visible = sections.filter((section): section is SectionSpec => Boolean(section));

  return (
    <div className="space-y-8">
      <PageHeader title="Chatbot settings" description="Switch the chatbot on or off, its personality, questions, pages and daily limit, and its guidance. Every change is audited." />
      {!chatAvailable(runtime, settings) ? (
        <p role="status" className="rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm">
          The chatbot will not answer until a chat provider is set up, even when it is switched on.
        </p>
      ) : null}
      <div className="max-w-4xl space-y-8">
        {visible.map((section) => (
          <Section key={section.id} id={section.id} title={section.title} description={section.description}>
            {section.content}
          </Section>
        ))}
      </div>
    </div>
  );
}

interface SectionSpec {
  id: string;
  title: string;
  description: string;
  content: ReactNode;
}

function Section({ id, title, description, children }: { id: string; title: string; description: string; children: ReactNode }) {
  return (
    <section aria-labelledby={`${id}-title`} className="border-t border-border pt-8 first:border-t-0 first:pt-0">
      <h2 id={`${id}-title`} className="text-base font-semibold">
        {title}
      </h2>
      <p className="mb-6 mt-1 text-sm text-muted-foreground">{description}</p>
      {children}
    </section>
  );
}

export default function ChatbotSettingsPage() {
  return (
    <Suspense fallback={<ChatbotSettingsSkeleton />}>
      <FreshState>
        <ChatbotSettingsContent />
      </FreshState>
    </Suspense>
  );
}
