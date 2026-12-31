import { sitePageMetadata } from "@/lib/cms/page-metadata";
import type { Metadata } from "next";

export const generateMetadata = (): Promise<Metadata> => sitePageMetadata("/contact", "contact");

export default function ContactLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return <div>{children}</div>;
}
