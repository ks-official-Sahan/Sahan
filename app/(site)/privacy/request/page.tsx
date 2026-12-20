import LegalPage from "@/components/legal/LegalPage";
import PrivacyRequestForm from "@/components/legal/PrivacyRequestForm";
import { PageMetadata, Site } from "@/config/site";
import { pageMetadata } from "@/lib/metadata";
import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = pageMetadata("/privacy/request", PageMetadata.privacyRequest);

export default function PrivacyRequestPage() {
  return (
    <LegalPage
      id="privacy-request-title"
      title="Ask about your data"
      summary="See, correct or delete the personal data this site holds about you. You'll get a written reply within one month, free of charge."
    >
      <div className="not-prose mt-2">
        <PrivacyRequestForm />
      </div>
      <p>
        Prefer email? Write to <a href={`mailto:${Site.email}`}>{Site.email}</a> instead. How data is handled is explained in the{" "}
        <Link href="/privacy">privacy policy</Link>.
      </p>
    </LegalPage>
  );
}
