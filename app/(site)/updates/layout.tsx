import { sitePageMetadata } from "@/lib/cms/page-metadata";
import type { Metadata } from "next";

export const generateMetadata = (): Promise<Metadata> => sitePageMetadata("/updates", "updates");

export default function UpdatesLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return <div>{children}</div>;
}
