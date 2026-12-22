"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { CHAT_STREAM_TYPE } from "@sahan-sac/chat-kit/types";

import { GENERIC_ERROR, readReply, type ChatReply } from "./read-reply";

// The chat widget's one network call. Deliberately plain fetch, not a client
// cache library: a chat turn is a one-off POST (nothing to cache or share),
// and the public site ships no data-fetching runtime to every visitor for it.
//
// Never retried automatically: by the time a request fails the server may
// already have stored the visitor's message and called the model, so a
// silent retry would duplicate both. The visitor retries by sending again.

/** Sends one chat turn; resolves to the assistant's reply or a visitor-facing error message. */
export function useChat(sessionId: string) {
  const [isPending, setIsPending] = useState(false);
  const inFlight = useRef<AbortController | null>(null);

  // Leaving the page stops the reply, so the Provider stops writing it.
  useEffect(() => () => inFlight.current?.abort(), []);

  const send = useCallback(
    async (message: string, onText: (text: string) => void): Promise<ChatReply> => {
      if (inFlight.current) return { ok: false, error: "Please wait for the current reply.", contact: false };
      const controller = new AbortController();
      inFlight.current = controller;
      setIsPending(true);
      try {
        const response = await fetch("/api/chat", {
          method: "POST",
          // A signed visitor cookie may be set server-side for rate limiting; it
          // must travel with every turn, so this is never weakened to "omit".
          credentials: "same-origin",
          headers: { "Content-Type": "application/json", Accept: `${CHAT_STREAM_TYPE}, application/json` },
          body: JSON.stringify({ sessionId, message }),
          signal: controller.signal,
        });
        return await readReply(response, onText);
      } catch {
        return { ok: false, error: GENERIC_ERROR, contact: false };
      } finally {
        inFlight.current = null;
        setIsPending(false);
      }
    },
    [sessionId]
  );

  return { send, isPending };
}
