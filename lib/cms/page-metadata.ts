import "server-only";

import type { Metadata } from "next";

import { pageMetadata } from "@/lib/metadata";

import { getPageContent } from "./loaders";
import type { PageContent } from "./registry";

/** The metadata of a page from the published search titles (Site-wide, Search titles and descriptions). */
export async function sitePageMetadata(path: string, page: keyof PageContent<"site">["seo"]): Promise<Metadata> {
  const { seo } = await getPageContent("site");
  return pageMetadata(path, seo[page]);
}
