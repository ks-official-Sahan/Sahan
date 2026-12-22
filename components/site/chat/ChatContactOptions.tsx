import ChatContactForm from "@/components/chatbot/ChatContactForm";
import { Site } from "@/config/site";

const LINK = "press inline-flex min-h-8 items-center rounded-full border border-bBORDERFADE bg-bCARD px-3 text-xs font-semibold";

const LINKS = [
  { label: "WhatsApp", href: Site.whatsAppUrl, newTab: true },
  { label: "Telegram", href: Site.telegramUrl, newTab: true },
  { label: "Email", href: `mailto:${Site.email}`, newTab: false },
];

/**
 * Ways to reach the owner, under a message that says the assistant cannot answer (lib/chatbot/daily-limit.ts).
 * Only the first such message holds the form, so what the visitor typed stays when they send another message.
 */
export default function ChatContactOptions({ withForm }: { withForm: boolean }) {
  return (
    <div className="mt-2 space-y-3">
      <ul aria-label="Contact options" className="flex flex-wrap gap-2">
        {LINKS.map(({ label, href, newTab }) => (
          <li key={label}>
            <a href={href} {...(newTab ? { target: "_blank", rel: "noopener noreferrer" } : {})} className={LINK}>
              {label}
              {newTab ? <span className="sr-only"> (opens in a new tab)</span> : null}
            </a>
          </li>
        ))}
      </ul>
      {withForm ? <ChatContactForm /> : null}
    </div>
  );
}
