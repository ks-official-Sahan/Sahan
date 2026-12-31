import LegalPage from "@/components/legal/LegalPage";
import PrivacyRequestForm from "@/components/legal/PrivacyRequestForm";
import { Site } from "@/config/site";
import type { PageContent } from "@/lib/cms/registry";
import Link from "next/link";

export default function PrivacyRequestPageView({ content: { hero } }: { content: PageContent<"privacy-request"> }) {
  return (
    <LegalPage
      id="privacy-request-title"
      title={hero.title}
      summary={hero.summary}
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
