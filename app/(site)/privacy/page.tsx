import Link from "next/link";

import LegalPage from "@/components/legal/LegalPage";
import { PageMetadata, Site } from "@/config/site";
import { pageMetadata } from "@/lib/metadata";
import type { Metadata } from "next";

export const metadata: Metadata = pageMetadata("/privacy", PageMetadata.privacy);

// Every fact here comes from the code: retention periods from lib/cron/jobs.ts,
// lib/trash/policy.ts, packages/analytics-kit and docs/backups.md; services
// from lib/env.ts. Change this page when those change (docs/legal.md).
export default function PrivacyPage() {
  return (
    <LegalPage
      id="privacy-title"
      title="Privacy policy"
      summary="What this site collects, why, who helps process it, how long it is kept, and how to see, correct or delete it."
    >
      <h2>Who is responsible</h2>
      <p>
        This site is run by {Site.authorFullName}, an individual software engineer based in Sri Lanka, who is the controller of the personal
        data described here. For anything about your data, email <a href={`mailto:${Site.email}`}>{Site.email}</a> or use the{" "}
        <Link href="/privacy/request">data request form</Link>.
      </p>
      <p>
        This policy follows Sri Lanka&apos;s Personal Data Protection Act, No. 9 of 2022, as amended. The same rights are offered to
        every visitor, wherever they live.
      </p>

      <h2>What is collected and why</h2>
      <ul>
        <li>
          <strong>Contact form:</strong> your name, email, the topic and your message. Used only to reply to you
          and to discuss the work you ask about. If you choose WhatsApp instead, the message is sent through WhatsApp and this site
          stores nothing.
        </li>
        <li>
          <strong>Feedback form:</strong> your name, email, optional role and company, the service, an optional rating, your message
          and an optional photo. Your email is never shown; it is used to thank you and to tell you when your feedback is published.
          Feedback is published only after review and only with your consent.
        </li>
        <li>
          <strong>Chat assistant:</strong> the messages you send and its replies, linked to a random conversation id that lives only in
          the open page, so the conversation can continue and the answers can be improved. If your network address cannot be read, a
          cookie with a random visitor id is used only to limit how often the chat can be used.
        </li>
        <li>
          <strong>Data requests:</strong> your name, email and request, to act on it and keep a record that it was handled.
        </li>
        <li>
          <strong>Visit counts:</strong> the page, the referring site, the device type, browser, operating system and country of each
          visit. No cookie is used. Unique visitors are counted with an id derived from a random value that changes every day and is
          deleted after two days, so a visitor cannot be followed from one day to the next.
        </li>
        <li>
          <strong>Security:</strong> your IP address is turned into a one-way hash to limit abuse, and forms use Cloudflare Turnstile
          to tell people from bots.
        </li>
        <li>
          <strong>Optional analytics:</strong> only if you choose &quot;Allow analytics&quot;, Vercel Analytics and Speed Insights
          measure page views and loading speed. See the <Link href="/cookies">cookie policy</Link>.
        </li>
      </ul>
      <p>
        The legal bases are your consent (feedback, optional analytics), steps you ask for before a possible contract (contact
        form), and a legitimate interest in running a secure, working site (visit counts, security). Nothing is sold, and nothing is
        used for advertising or automated decisions about you.
      </p>

      <h2>Who helps process it</h2>
      <p>These services process data on this site&apos;s behalf, some outside Sri Lanka:</p>
      <ul>
        <li>Vercel: hosting, and the optional analytics.</li>
        <li>Neon: the database, hosted in the United States.</li>
        <li>Upstash: short-lived counters and caches.</li>
        <li>Resend and Brevo: sending email.</li>
        <li>Cloudinary: storing feedback photos.</li>
        <li>Cloudflare: Turnstile bot checks.</li>
        <li>An AI model provider (currently Google Gemini or OpenRouter): answering chat messages.</li>
      </ul>

      <h2>How long it is kept</h2>
      <ul>
        <li>Contact messages, feedback and chat conversations: until they are no longer needed, or until you ask for deletion.</li>
        <li>Rejected feedback and its photo: deleted automatically after 30 days.</li>
        <li>Deleted items: held in a trash for 30 days, then removed for good.</li>
        <li>Email delivery records: 90 days.</li>
        <li>
          A record that a message was deleted, holding only your name and email: up to 365 days in the site&apos;s internal
          activity log, to show the deletion was done.
        </li>
        <li>Visit counts: 90 days.</li>
        <li>
          Encrypted backups: up to 14 daily, 8 weekly and 6 monthly copies. Data deleted from the site leaves the backups as they
          age out.
        </li>
      </ul>

      <h2>Your rights</h2>
      <p>You can ask to:</p>
      <ul>
        <li>see the personal data held about you;</li>
        <li>correct data that is wrong or incomplete;</li>
        <li>delete your data, or withdraw a consent you gave;</li>
        <li>object to or restrict how your data is used.</li>
      </ul>
      <p>
        Send a request through the <Link href="/privacy/request">data request form</Link> or by email. You will get a written reply
        within one month, free of charge. If you are not satisfied, you can complain to Sri Lanka&apos;s Data Protection Authority.
      </p>

      <h2>Children</h2>
      <p>
        This site is not meant for anyone under 16. If you are under 16, please do not send personal data. If a child&apos;s data was
        sent, ask for it to be deleted and it will be.
      </p>

      <h2>Email</h2>
      <p>
        You only receive emails you caused: a reply to your message, a thank-you for feedback, or a note that it was published. There
        is no newsletter or marketing list, so there is nothing to unsubscribe from. Reply to any email to have your data removed.
      </p>

      <h2>Changes</h2>
      <p>When this policy changes, the date at the top changes with it.</p>
    </LegalPage>
  );
}
