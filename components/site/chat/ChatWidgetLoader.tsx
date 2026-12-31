"use client";

import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";

import { chatShownOn, questionsFor, type ChatPageSettings } from "@/lib/chatbot/pages";
import { isFeedbackInvitePath } from "@/lib/feedback/invite-path";

// `next/dynamic` with `ssr: false` is only allowed from a Client Component in
// Next 16, so the lazy import lives here, one boundary below the server
// layout that decides whether to render this at all.
const ChatWidget = dynamic(() => import("./ChatWidget"), { ssr: false });

// The browser downloads the widget when <ChatWidget> first renders. On a page
// where the chatbot is off it never renders, so its code is never requested.
// The path is read here and not in the layout: a layout does not render again
// when the visitor moves between pages.
export default function ChatWidgetLoader({ greeting, ...settings }: ChatPageSettings & { greeting: string }) {
  const pathname = usePathname();
  // The chat stores the page it was opened on, and an invite's path is a secret.
  if (isFeedbackInvitePath(pathname) || !chatShownOn(settings, pathname)) return null;
  return <ChatWidget greeting={greeting} suggestedQuestions={questionsFor(settings, pathname)} />;
}
