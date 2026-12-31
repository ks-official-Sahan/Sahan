import PrivacyRequestPageView from "@/components/pages/PrivacyRequestPageView";
import { getPageContent } from "@/lib/cms/loaders";
import { sitePageMetadata } from "@/lib/cms/page-metadata";
import type { Metadata } from "next";

export const generateMetadata = (): Promise<Metadata> => sitePageMetadata("/privacy/request", "privacyRequest");

export default async function PrivacyRequestPage() {
  return <PrivacyRequestPageView content={await getPageContent("privacy-request")} />;
}
