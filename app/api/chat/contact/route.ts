import type { NextRequest } from "next/server";

import { CHAT_CONVERSATION_COOKIE, verifyConversationCookie } from "@/lib/chatbot/conversation-cookie";
import { getEnv } from "@/lib/env";
import { submitInquiry } from "@/lib/inquiries/submit";
import { log } from "@/lib/log";

// The contact form inside the chat: the same checks, limits and emails as
// /api/contact. The conversation comes only from the signed cookie; an id in
// the body is ignored. Nothing here reaches an AI or the stored chat messages.
export async function POST(request: NextRequest) {
  return submitInquiry(request, {
    source: "chatbot",
    onCreated: async (inquiry, save) => {
      const secret = getEnv().INTERNAL_SIGNING_SECRET;
      const sessionId = secret ? verifyConversationCookie(request.cookies.get(CHAT_CONVERSATION_COOKIE)?.value, secret) : null;
      if (!sessionId) return;
      // The lead matters more than its link: the conversation may have been deleted since.
      // Its own write, after the lead's: a link that fails never undoes the lead, also when both wait in the queue.
      await save(["chat", "linkInquiry", sessionId, inquiry.id]).catch((error) =>
        log.warn("Failed to link the lead to its conversation", { inquiryId: inquiry.id, error: String(error) })
      );
    },
  });
}
