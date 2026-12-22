"use client";

import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";

import { chatShownOn, questionsFor, type ChatPageSettings } from "@/lib/chatbot/pages";

// `next/dynamic` with `ssr: false` is only allowed from a Client Component in
// Next 16, so the lazy import lives here, one boundary below the server
// layout that decides whether to render this at all.
const ChatWidget = dynamic(() => import("./ChatWidget"), { ssr: false });

// The browser downloads the widget when <ChatWidget> first renders. On a page
// where the chatbot is off it never renders, so its code is never requested.
// The path is read here and not in the layout: a layout does not render again
// when the visitor moves between pages.
export default function ChatWidgetLoader({ greeting, siteUrl, ...settings }: ChatPageSettings & { greeting: string; siteUrl: string }) {
  const pathname = usePathname();
  if (!chatShownOn(settings, pathname)) return null;
  return <ChatWidget greeting={greeting} suggestedQuestions={questionsFor(settings, pathname)} siteUrl={siteUrl} />;
}
