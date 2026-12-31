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
          <strong>Feedback invitations:</strong> if I have worked with you, I may send you a personal link to that form. It holds your
          name and, if given, your email, the service and a short note, used only to ask you once and to fill in the form for you.
        </li>
        <li>
          <strong>Chat assistant:</strong> the messages you send and its replies, linked to a random conversation id kept in the open
          page and in a cookie that ends with your browser session, so the conversation can continue. If you leave your contact
          details in the chat, they are saved as an enquiry together with the conversation. Two necessary cookies support the chat:
          one with a random visitor id, and one that lets only your browser continue its conversations and links a contact form sent
          from the chat to one. See the <Link href="/cookies">cookie policy</Link>.
        </li>
        <li>
          <strong>Improving the chat assistant&apos;s answers:</strong> once a week, questions the assistant could not answer well may
          be sent to an AI provider to draft better answers. Text that looks like a personal detail, such as an email address or phone
          number, is removed first. That removal is automatic and may miss something. A person reviews every draft before the
          assistant uses it.
        </li>
        <li>
          <strong>Drafts written from an enquiry:</strong> when you send an enquiry, an AI provider may be given a copy with your
          personal details removed, to propose a general question and answer for the assistant. That removal is automatic and may
          miss something. A person reviews every draft before it is used.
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
        form), and a legitimate interest in running a secure, working site and in improving the chat assistant&apos;s answers, and in asking past clients for feedback (visit
        counts, security, reviewing questions, feedback invitations). You can object to this use at any time. Nothing is sold, and nothing is used for
        advertising or automated decisions about you.
      </p>

      <h2>Who helps process it</h2>
      <p>These services process data on this site&apos;s behalf, some outside Sri Lanka:</p>
      <ul>
        <li>Vercel: hosting, and the optional analytics.</li>
        <li>Neon: the database, hosted in the United States.</li>
        <li>
          Upstash: short-lived counters and caches. When the database is resting, a chat message or a form entry is held there,
          encrypted, until it is saved to the database, normally within two hours and at most about a day.
        </li>
        <li>Resend and Brevo: sending email.</li>
        <li>Cloudinary: storing feedback photos.</li>
        <li>Cloudflare: Turnstile bot checks.</li>
        <li>
          AI providers, which answer chat messages and draft improved answers. A message goes to one of them, and to another if the
          first does not respond: Google (Gemini and Vertex AI), OpenRouter, Groq, NVIDIA, Mistral, Cloudflare Workers AI, OpenAI,
          Anthropic, DeepSeek, xAI and Perplexity. OpenRouter passes the message on to the company that runs the chosen model.
          Depending on the plan, some of these companies may use what they receive to improve their own services, so please do not
          put sensitive details in the chat.
        </li>
        <li>
          Voyage AI: finding the parts of this site that match your question. It receives public site content, and your question
          after text that looks like a secret or a personal detail is removed.
        </li>
      </ul>

      <h2>How long it is kept</h2>
      <ul>
        <li>Contact messages and feedback: until they are no longer needed, or until you ask for deletion.</li>
        <li>
          Chat conversations: deleted automatically within a few days of 180 days after the last message. A conversation linked to
          an enquiry is kept with that enquiry. You can ask for either to be deleted sooner.
        </li>
        <li>
          Questions and answers written from conversations or enquiries, with personal details removed: until they are no longer
          needed.
        </li>
        <li>Rejected feedback and its photo: deleted automatically after 30 days.</li>
        <li>
          Feedback invitations, holding a name and, if given, an email and a short note: deleted automatically 30 days after they
          are used, withdrawn or expire. An unused one expires after 30 days.
        </li>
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
        You only receive emails you caused: a reply to your message, a thank-you for feedback, or a note that it was published. The
        one exception is a personal invitation to give feedback, sent once to someone I have worked with, with no reminders. There
        is no newsletter or marketing list, so there is nothing to unsubscribe from. Reply to any email to have your data removed.
      </p>

      <h2>Changes</h2>
      <p>When this policy changes, the date at the top changes with it.</p>
    </LegalPage>
  );
}
