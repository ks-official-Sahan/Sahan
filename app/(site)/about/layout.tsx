import { sitePageMetadata } from "@/lib/cms/page-metadata";
import type { Metadata } from "next";

export const generateMetadata = (): Promise<Metadata> => sitePageMetadata("/about", "about");

export default function AboutLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return <div>{children}</div>;
}
