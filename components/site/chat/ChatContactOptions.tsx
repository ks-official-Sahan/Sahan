import Link from "next/link";

import { Site } from "@/config/site";

const LINK = "press inline-flex min-h-8 items-center rounded-full border border-bBORDERFADE bg-bCARD px-3 text-xs font-semibold";

/** Ways to reach the owner, under a message that says the assistant cannot answer (lib/chatbot/daily-limit.ts). */
export default function ChatContactOptions() {
  const external = [
    { label: "WhatsApp", href: Site.whatsAppUrl },
    { label: "Telegram", href: Site.telegramUrl },
  ];
  return (
    <ul aria-label="Contact options" className="mt-2 flex flex-wrap gap-2">
      <li>
        <Link href="/contact" className={LINK}>
          Contact form
        </Link>
      </li>
      {external.map(({ label, href }) => (
        <li key={label}>
          <a href={href} target="_blank" rel="noopener noreferrer" className={LINK}>
            {label}
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
        </li>
      ))}
      <li>
        <a href={`mailto:${Site.email}`} className={LINK}>
          Email
        </a>
      </li>
    </ul>
  );
}
