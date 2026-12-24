import Link from "next/link";

import type { ChatSource } from "@sahan-sac/chat-kit/types";

const LINK = "inline-flex min-h-6 items-center break-words font-medium underline underline-offset-2";

/** The pages a reply was based on. The addresses come from the Knowledge, checked by the server. */
export default function ChatSources({ sources }: { sources: readonly ChatSource[] }) {
  return (
    <div data-chat-sources="" className="mt-2 border-t border-bBORDERFADE pt-2 text-xs">
      <p className="opacity-80">Read more:</p>
      <ul>
        {sources.map(({ title, url }) => (
          <li key={url}>
            {url.startsWith("/") ? (
              <Link href={url} className={LINK}>
                {title}
              </Link>
            ) : (
              <a href={url} target="_blank" rel="noopener noreferrer" className={LINK}>
                {title}
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
