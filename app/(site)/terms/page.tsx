import Link from "next/link";

import LegalPage from "@/components/legal/LegalPage";
import { PageMetadata, Site } from "@/config/site";
import { pageMetadata } from "@/lib/metadata";
import type { Metadata } from "next";

export const metadata: Metadata = pageMetadata("/terms", PageMetadata.terms);

export default function TermsPage() {
  return (
    <LegalPage
      id="terms-title"
      title="Terms of use"
      summary="The rules for using this site. Paid work is covered by a separate written agreement for each project."
    >
      <h2>About this site</h2>
      <p>
        This is the portfolio of {Site.authorFullName}. It shows past work, writing and services, and lets you get in touch. By using
        it you accept these terms.
      </p>

      <h2>Projects and payments</h2>
      <p>
        Nothing is sold and no payment is taken on this site. Prices, scope, timelines and refunds for any project are agreed in
        writing before work starts. See the <Link href="/refunds">refund policy</Link>.
      </p>

      <h2>Content</h2>
      <p>
        The site&apos;s text, code samples, designs and images belong to {Site.authorFullName} or are used with permission. Project
        screenshots remain the property of their clients. You may link to and quote short parts with credit; ask before reusing
        anything else.
      </p>
      <p>
        Client feedback is shown in the words its authors sent, and only after they agreed to publish it. It is not edited and not
        paid for.
      </p>

      <h2>Acceptable use</h2>
      <p>
        Do not try to break, overload or get around the security of the site, send spam through its forms, or use the chat assistant
        to produce harmful content. Access may be limited for anyone who does.
      </p>

      <h2>Chat assistant</h2>
      <p>
        The chat assistant is an AI. Its answers can be wrong and are not a quote, a promise or professional advice. Confirm anything
        important by email.
      </p>

      <h2>No guarantee</h2>
      <p>
        The site is provided as it is. It is kept accurate and available with care, but without a guarantee of either. To the extent
        the law allows, no liability is accepted for loss caused by using it.
      </p>

      <h2>Law</h2>
      <p>These terms are governed by the laws of Sri Lanka.</p>

      <h2>Contact</h2>
      <p>
        Questions about these terms: <a href={`mailto:${Site.email}`}>{Site.email}</a>. Your data is covered by the{" "}
        <Link href="/privacy">privacy policy</Link>.
      </p>
    </LegalPage>
  );
}
