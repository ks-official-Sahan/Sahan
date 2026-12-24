"use client";

import { useEffect, useRef, useState } from "react";

import type { ChatSource } from "@sahan-sac/chat-kit/types";

import Icon from "@/components/icons/Icon";
import ChatContactForm from "@/components/chatbot/ChatContactForm";
import { asksForContact } from "@/lib/chatbot/contact-intent";
import { useChat } from "@/lib/chatbot/use-chat";

import ChatContactOptions from "./ChatContactOptions";
import ChatMarkdown from "./ChatMarkdown";
import ReplyRating from "./ReplyRating";
import ChatSources from "./ChatSources";

interface ChatMessage {
  /** Shows the contact options under the message. */
  contact?: boolean;
  role: "user" | "assistant";
  content: string;
  /** Present on stored replies only; what a rating is sent with. */
  replyId?: string;
  cutShort?: boolean;
  sources?: ChatSource[];
  /** Already on screen while it was written, so it does not animate in again. */
  streamed?: boolean;
}

interface ChatWidgetProps {
  greeting: string;
  /** Shown until the visitor sends a first message. */
  suggestedQuestions: readonly string[];
  siteUrl?: string;
}

// Styled with the same tokens as the rest of the public site (bCARD,
// bBORDERFADE, bICON, .press/.lift from style/globals.css — see
// ContactChannels.tsx and the status-dot components for the same
// convention), instead of hardcoded Tailwind blue/green/gray, so the widget
// reads as part of the portfolio and not a bolted-on default component.
export default function ChatWidget({ greeting, suggestedQuestions, siteUrl }: ChatWidgetProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  /** The reply being written: its sentences so far. */
  const [partial, setPartial] = useState("");
  const [input, setInput] = useState("");
  const [sessionId] = useState(() => {
    // Generate a simple UUID-like sessionId
    return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
  });
  const { send, isPending: isLoading } = useChat(sessionId);
  // "asked": a message asked for contact, so the form shows without taking focus.
  // "chosen": the visitor pressed the button, so focus moves into it.
  const [contactForm, setContactForm] = useState<"asked" | "chosen" | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const launcherRef = useRef<HTMLButtonElement>(null);
  const didMountRef = useRef(false);

  const scrollToBottom = () => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    messagesEndRef.current?.scrollIntoView({ behavior: reduced ? "auto" : "smooth" });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, partial]);

  // Move focus into the panel's input on open; return it to the launcher on
  // close. Skips the very first render so mounting the widget never steals
  // focus from wherever the page already put it.
  useEffect(() => {
    if (!didMountRef.current) {
      didMountRef.current = true;
      return;
    }
    if (isOpen) {
      inputRef.current?.focus();
    } else {
      launcherRef.current?.focus();
    }
  }, [isOpen]);

  // Escape closes; Tab is trapped inside the panel while open, so keyboard
  // and screen-reader users can't tab out into page content the trigger
  // visually floats above.
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setIsOpen(false);
        return;
      }
      if (event.key !== "Tab" || !panelRef.current) return;

      const focusable = panelRef.current.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];

      if (event.shiftKey && (document.activeElement === first || document.activeElement === panelRef.current)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isOpen]);

  const handleSend = async (text: string) => {
    if (!text.trim() || isLoading) return;

    const userMessage = { role: "user" as const, content: text };
    setMessages((prev) => [...prev, userMessage]);
    setInput("");
    if (asksForContact(userMessage.content)) setContactForm((form) => form ?? "asked");

    let streamed = false;
    const result = await send(userMessage.content, (text) => {
      streamed = true;
      setPartial(text);
    });
    const reply = result.ok
      ? { content: result.reply, cutShort: result.cutShort, contact: result.cutShort, sources: result.sources, replyId: result.replyId }
      : { content: result.error, contact: result.contact };
    setPartial("");
    setMessages((prev) => [...prev, { role: "assistant" as const, ...reply, streamed }]);
  };

  // The wrapper ignores taps: it keeps the hidden panel's size and would
  // otherwise block the page under it. Panel and launcher opt back in.
  return (
    <div className="pointer-events-none fixed bottom-[max(1.25rem,env(safe-area-inset-bottom))] right-[max(1rem,env(safe-area-inset-right))] z-50 flex flex-col items-end lg:bottom-24 lg:right-10">
      {/* Panel: scales in from the trigger, never from scale(0) (see
          style/globals.css's .press/.lift for the same easing convention).
          Kept mounted so the exit transition can play instead of unmounting
          instantly. `inert` while closed keeps it out of both tab order and
          the accessibility tree on top of the opacity/pointer-events already
          hiding it visually. */}
      <div
        ref={panelRef}
        id="chat-widget-panel"
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label="Chat"
        inert={!isOpen}
        style={{ transitionTimingFunction: "var(--ease-out)" }}
        className={`mb-3 flex outline-none h-[min(28rem,calc(100dvh-11rem))] w-[min(22rem,calc(100vw-2.5rem))] origin-bottom-right flex-col overflow-hidden rounded-[20px] border border-bBORDERFADE bg-bCARD shadow-2xl shadow-black/20 transition-[opacity,transform] duration-200 ${
          isOpen ? "pointer-events-auto scale-100 opacity-100" : "pointer-events-none scale-95 opacity-0"
        }`}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-bBORDERFADE px-4 py-3.5">
          <div className="flex items-center gap-2.5">
            <span className="relative flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-bICON_FADE text-bICON">
              <Icon name="brain-circuit" className="size-4" />
              <span className="absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full bg-bICON ring-2 ring-bCARD" aria-hidden="true" />
            </span>
            <h2 className="text-sm font-semibold">Portfolio assistant</h2>
          </div>
          <button
            type="button"
            onClick={() => setIsOpen(false)}
            className="press flex h-8 w-8 items-center justify-center rounded-full text-current opacity-70 transition-colors hover:bg-bICON_FADE hover:opacity-100"
            aria-label="Close chat"
          >
            <Icon name="x" className="size-4" />
          </button>
        </div>

        {/* Messages: role="log" + aria-live="polite" announces each new
            message (and the typing indicator below) to screen readers as it
            arrives, without re-reading the whole history every time. A reply
            being written is inert, so it is announced once, when it is
            finished and becomes a message. */}
        <div className="flex-1 overflow-y-auto overscroll-contain p-4">
        <div role="log" aria-live="polite" aria-label="Conversation" className={`space-y-1 ${messages.length === 0 && !contactForm ? "h-full" : ""}`}>
          {messages.length === 0 && !isLoading && (
            <div className="flex min-h-full flex-col items-center justify-center gap-1.5 text-center">
              <p className="text-sm font-semibold opacity-70">{greeting}</p>
              <p className="text-xs opacity-70">How can I help?</p>
              {suggestedQuestions.length > 0 && (
                <ul aria-label="Suggested questions" className="mt-3 flex w-full flex-col gap-2">
                  {suggestedQuestions.map((question, index) => (
                    <li key={index}>
                      <button
                        type="button"
                        onClick={() => {
                          // The button goes away with the first message; keep focus inside the dialog.
                          panelRef.current?.focus();
                          handleSend(question);
                        }}
                        className="press w-full break-words rounded-[16px] border border-bBORDERFADE bg-bFCARD px-3.5 py-2 text-left text-sm transition-colors hover:border-bICON"
                      >
                        {question}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          {messages.map((msg, idx) => (
            <div
              key={idx}
              className={`${msg.streamed ? "" : "chat-msg"} flex ${msg.role === "user" ? "justify-end" : "justify-start"} ${
                idx > 0 && messages[idx - 1].role !== msg.role ? "!mt-3" : ""
              }`}
            >
              <div
                className={`max-w-[85%] rounded-[16px] px-3.5 py-2 text-sm ${
                  msg.role === "user"
                    ? "rounded-br-[6px] bg-bICON text-white dark:text-black"
                    : "rounded-bl-[6px] bg-bFCARD"
                }`}
              >
                {msg.role === "assistant" ? (
                  <>
                    <ChatMarkdown text={msg.content} />
                    {msg.sources && msg.sources.length > 0 && <ChatSources sources={msg.sources} />}
                    {msg.cutShort && <p className="mt-2 text-xs opacity-80">This reply was cut short. You can still get in touch:</p>}
                    {msg.contact ? <ChatContactOptions withForm={messages.findIndex((m) => m.contact) === idx} /> : null}
                    {msg.replyId ? <ReplyRating replyId={msg.replyId} /> : null}
                  </>
                ) : (
                  <p className="break-words leading-relaxed">{msg.content}</p>
                )}
              </div>
            </div>
          ))}
          {partial && (
            <div inert data-chat-partial="" className="!mt-3 flex justify-start">
              <div className="max-w-[85%] rounded-[16px] rounded-bl-[6px] bg-bFCARD px-3.5 py-2 text-sm">
                <ChatMarkdown text={partial} />
              </div>
            </div>
          )}
          {isLoading && !partial && (
            <div className="flex justify-start">
              <div className="flex items-center gap-1.5 rounded-[16px] rounded-bl-[6px] bg-bFCARD px-3.5 py-3">
                <span className="sr-only">Portfolio assistant is typing…</span>
                <span
                  aria-hidden="true"
                  className="h-1.5 w-1.5 typing-dot rounded-full bg-current opacity-60 [animation-delay:0ms]"
                />
                <span
                  aria-hidden="true"
                  className="h-1.5 w-1.5 typing-dot rounded-full bg-current opacity-60 [animation-delay:120ms]"
                />
                <span
                  aria-hidden="true"
                  className="h-1.5 w-1.5 typing-dot rounded-full bg-current opacity-60 [animation-delay:240ms]"
                />
              </div>
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>
        {/* Outside the log, so a screen reader is not read the whole form when it appears. */}
        {contactForm ? (
          <div className="mt-3">
            <ChatContactForm
              autoFocus={contactForm === "chosen"}
              onClose={() => {
                setContactForm(null);
                inputRef.current?.focus();
              }}
            />
          </div>
        ) : null}
        <p role="status" className="sr-only">{contactForm === "asked" ? "A contact form is shown after the conversation." : ""}</p>
        </div>

        {/* Input */}
        <div className="border-t border-bBORDERFADE p-3">
          <div className="flex items-end gap-2 rounded-full border border-bBORDERFADE bg-bFCARD px-2 py-1.5 focus-within:border-bICON focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[var(--b-icon)]">
            <input
              ref={inputRef}
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value.slice(0, 1000))}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  handleSend(input);
                }
              }}
              placeholder="Type a message..."
              enterKeyHint="send"
              disabled={isLoading}
              aria-label="Message"
              className="min-w-0 flex-1 bg-transparent px-2 py-1.5 text-sm outline-none placeholder:opacity-50 disabled:opacity-50"
            />
            <button
              type="button"
              onClick={() => handleSend(input)}
              disabled={isLoading || !input.trim()}
              className="press flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-bICON text-white transition-opacity disabled:opacity-30 dark:text-black"
              aria-label="Send message"
            >
              <Icon name="send" className="size-3.5" />
            </button>
          </div>
          <div className="mt-1.5 flex min-h-6 items-center justify-between gap-2 px-1 text-[11px] text-secondaryT">
            <p>{input.length}/1000</p>
            {contactForm ? null : (
              <button type="button" onClick={() => setContactForm("chosen")} className="press min-h-6 font-semibold underline underline-offset-4">
                Send Sahan a message
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Trigger */}
      <button
        ref={launcherRef}
        type="button"
        onClick={() => setIsOpen((open) => !open)}
        aria-expanded={isOpen}
        aria-controls="chat-widget-panel"
        aria-label={isOpen ? "Close chat" : "Open chat"}
        className="press pointer-events-auto flex h-11 w-11 items-center justify-center rounded-full bg-foreground text-background shadow-lg shadow-black/20 transition-transform"
      >
        <span className="relative grid h-6 w-6 place-items-center">
          <Icon name="brain-circuit" className={`size-6 ${`absolute transition-[opacity,transform] duration-200 ${
              isOpen ? "scale-75 opacity-0" : "scale-100 opacity-100"
            }`}`} />
          <Icon name="x" className={`size-[22px] ${`absolute transition-[opacity,transform] duration-200 ${
              isOpen ? "scale-100 opacity-100" : "scale-75 opacity-0"
            }`}`} />
        </span>
      </button>
    </div>
  );
}
