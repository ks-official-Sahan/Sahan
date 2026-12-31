import FeedbackPageView from "@/components/pages/FeedbackPageView";
import { getPageContent } from "@/lib/cms/loaders";
import { sitePageMetadata } from "@/lib/cms/page-metadata";
import { getServices } from "@/lib/collections";
import { getApprovedFeedback } from "@/lib/feedback/public";
import type { Metadata } from "next";

export const generateMetadata = (): Promise<Metadata> => sitePageMetadata("/feedback", "feedback");

export default async function FeedbackPage() {
  const [content, home, items, services] = await Promise.all([getPageContent("feedback"), getPageContent("home"), getApprovedFeedback(), getServices()]);
  return <FeedbackPageView content={content} home={home} items={items} services={services} />;
}
