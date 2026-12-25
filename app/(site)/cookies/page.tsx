import Link from "next/link";

import LegalPage from "@/components/legal/LegalPage";
import CookieSettingsButton from "@/components/site/consent/CookieSettingsButton";
import { PageMetadata } from "@/config/site";
import { pageMetadata } from "@/lib/metadata";
import type { Metadata } from "next";

export const metadata: Metadata = pageMetadata("/cookies", PageMetadata.cookies);

// Cookie and storage inventory, from the code: lib/consent.ts,
// packages/chat-kit/src/visitor-cookie.ts, context/AudioContext.tsx,
// components/common/CommandPalette.tsx and next-themes. Update with them.
export default function CookiesPage() {
  return (
    <LegalPage
      id="cookies-title"
      title="Cookie policy"
      summary="The few cookies and browser storage this site uses, what each is for, and how to change your choice."
    >
      <h2>Your choice</h2>
      <p>
        Optional analytics load only if you choose &quot;Allow analytics&quot;. That choice is remembered for 12 months.
        &quot;Essential only&quot; is remembered for 12 hours, after which you are asked once more. You can change your mind at any
        time:
      </p>
      <p>
        <CookieSettingsButton className="btn btn-quiet btn-sm" />
      </p>

      <h2>Essential (always on)</h2>
      <ul>
        <li>
          <strong>sahan_consent</strong>: remembers your cookie choice. 12 months after an accept, 12 hours after a decline.
        </li>
        <li>
          <strong>sahan_chat_vid</strong>: a random, signed visitor id, set when you use the chat assistant. It makes sure only you
          can rate the replies in your conversation, and limits use fairly when your network address cannot be read. 180 days.
        </li>
        <li>
          <strong>sahan_chat_conv</strong>: signed copies of the random ids of up to five of your newest conversations, set when you
          use the chat assistant. It makes sure only your browser can continue them, and links a contact form you send from the chat
          to its conversation. It ends with your browser session.
        </li>
        <li>
          <strong>Browser storage</strong>: your light or dark theme, sound on or off, and recent command palette picks. Stored only in
          your browser and never sent to the server.
        </li>
        <li>
          <strong>Cloudflare Turnstile</strong>: may set its own cookie while checking a form submission is from a person.
        </li>
      </ul>

      <h2>Analytics (only if you allow them)</h2>
      <ul>
        <li>
          <strong>Vercel Analytics</strong>: counts page views. Vercel says it uses no cookies and does not identify visitors.
        </li>
        <li>
          <strong>Vercel Speed Insights</strong>: measures how fast pages load on real devices.
        </li>
      </ul>

      <h2>Visit counts without cookies</h2>
      <p>
        Whatever you choose, the site counts visits with its own counter, which sets no cookie and stores nothing in your browser.
        The <Link href="/privacy">privacy policy</Link> explains what it records.
      </p>
    </LegalPage>
  );
}
