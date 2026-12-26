import { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import FreshState from "@/components/admin/ui/FreshState";
import Notice from "@/components/admin/ui/Notice";
import PageHeader from "@/components/admin/ui/PageHeader";
import { Status, StatusBand } from "@/components/admin/ui/StatusBand";
import { linkClass, listFrameClass } from "@/components/admin/ui/styles";
import Icon from "@/components/icons/Icon";
import { chatSwitchedOn } from "@/lib/ai/availability";
import { loadChatbotSettings } from "@/lib/ai/chatbot-settings";
import { providerLabel } from "@/lib/ai/credentials/deps";
import { loadAiRuntime } from "@/lib/ai/runtime";
import { hasPermission, requirePermission } from "@/lib/auth/dal";
import { repos } from "@/lib/data";
import { log } from "@/lib/log";
import type { Permission } from "@/lib/auth/permissions";
import { getSetting } from "@/lib/settings/service";

import ChatbotSkeleton from "./skeleton";

export const metadata: Metadata = {
  title: "Chatbot",
  robots: "noindex, nofollow, nocache",
};

// Each needs one of the permissions its page checks: no link to a page the person cannot open.
const SETTINGS_PERMISSIONS: Permission[] = ["manageChatbot", "manageSettings"];
const PAGES: { href: string; title: string; note: string; permissions: Permission[] }[] = [
  { href: "/admin/chatbot/conversations", title: "Conversations", note: "What visitors asked, and what the chatbot answered.", permissions: ["viewChatHistory"] },
  { href: "/admin/chatbot/knowledge", title: "Knowledge", note: "Everything the chatbot knows and where it came from.", permissions: ["manageChatbotTraining"] },
  { href: "/admin/chatbot/training", title: "Training Data", note: "Answers written by hand for questions visitors ask.", permissions: ["manageChatbotTraining"] },
  { href: "/admin/chatbot/improvements", title: "Improvements", note: "Draft answers to approve, edit or dismiss.", permissions: ["manageChatbotTraining"] },
  { href: "/admin/chatbot/settings", title: "Settings", note: "The switch, how it sounds, its questions and its daily limit.", permissions: SETTINGS_PERMISSIONS },
  { href: "/admin/chatbot/playground", title: "Playground", note: "Try a question or new settings before visitors get them.", permissions: ["manageChatbot"] },
];

async function ChatbotDashboardContent() {
  const user = await requirePermission("viewChatHistory");
  const [runtime, settings, { dailyReplyLimit }, replies] = await Promise.all([
    loadAiRuntime("chat"),
    loadChatbotSettings(),
    getSetting("chatbot.config"),
    repos.chatDaily.today(new Date()).catch((error: unknown) => {
      log.error("chat daily count could not be read", { error: error instanceof Error ? error.name : "unknown" });
      return null;
    }),
  ]);
  const on = chatSwitchedOn(runtime, settings);
  const first = runtime.providers[0];
  const limitReached = replies !== null && replies >= dailyReplyLimit;
  const canOpen = (permissions: Permission[]) => permissions.some((permission) => hasPermission(user, permission));

  return (
    <div className="space-y-8">
      <PageHeader title="Chatbot" description="Whether it answers visitors now, and everything that shapes its answers." />

      <StatusBand>
        <Status id="chatbot-state" title="On the public site" figure={on ? "On" : "Off"} tone={on ? "text-success" : undefined}>
          <p>{on ? "Visitors see the chat." : "Visitors do not see the chat."}</p>
        </Status>
        <Status id="chatbot-provider" title="First in configured chain" figure={first ? (providerLabel(first.group ?? first.name) ?? first.name) : "Nobody"} tone={first ? undefined : "text-warning"}>
          <p>{runtime.providers.length > 1 ? `${runtime.providers.length - 1} more to try if it fails.` : first ? "Nothing else is tried if it fails." : "No provider is set up."}</p>
        </Status>
        <Status
          id="chatbot-replies"
          title="Replies today"
          tone={limitReached ? "text-warning" : undefined}
          figure={
            replies === null ? (
              "Unknown"
            ) : (
              <>
                {replies.toLocaleString("en")} <span className="text-base text-muted-foreground">of {dailyReplyLimit.toLocaleString("en")}</span>
              </>
            )
          }
        >
          <p>{replies === null ? "The count could not be read." : limitReached ? "Limit reached: visitors see the contact options until midnight UTC." : "Starts again at midnight UTC."}</p>
        </Status>
      </StatusBand>

      {!on ? (
        <Notice tone="warning">
          <p>
            The chatbot is switched off.{" "}
            {canOpen(SETTINGS_PERMISSIONS) ? (
              <>
                Switch it on in{" "}
                <Link href="/admin/chatbot/settings" className={linkClass}>
                  Chatbot settings
                </Link>
                .{" "}
              </>
            ) : null}
            Everything below stays available.
          </p>
        </Notice>
      ) : !first ? (
        <Notice tone="warning">No AI provider can answer for the chatbot. Visitors still see the chat, and it shows them the contact options instead of a reply.</Notice>
      ) : null}

      <nav aria-label="Chatbot pages">
        <ul className={`${listFrameClass} divide-y divide-border`}>
          {PAGES.filter((page) => canOpen(page.permissions)).map((page) => (
            <li key={page.href}>
              <Link
                href={page.href}
                className="group flex min-h-16 items-center gap-4 px-5 py-3.5 transition-colors duration-150 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring s640:px-6"
              >
                <span className="grid min-w-0 flex-1 gap-x-6 gap-y-0.5 s768:grid-cols-[11rem_minmax(0,1fr)] s768:items-baseline">
                  <span className="text-[0.9375rem] font-semibold">{page.title}</span>
                  <span className="text-sm text-muted-foreground">{page.note}</span>
                </span>
                <Icon
                  lucideIconName="ChevronDown"
                  className="size-4 shrink-0 -rotate-90 text-muted-foreground transition-[color,translate] duration-150 ease-out-strong group-hover:text-foreground motion-safe:group-hover:translate-x-0.5"
                />
              </Link>
            </li>
          ))}
        </ul>
      </nav>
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
