import type { ChatSite } from "@sahan-sac/chat-kit/types";

import { Site, SiteMetadata } from "@/config/site";
import type { PageContent } from "@/lib/cms/registry";

/** The owner identity the chatbot speaks for, mapped once from config/site.ts: the code defaults. publishedOwner() lays the CMS values over them. */
export const chatSite: ChatSite = {
  author: Site.author,
  authorFullName: Site.authorFullName,
  role: Site.myRole,
  company: Site.companyRole,
  location: Site.location,
  tagline: Site.tagline,
  email: Site.email,
  phoneDisplay: Site.phoneDisplay,
  gitHubUrl: Site.gitHubUrl,
  siteUrl: SiteMetadata.siteUrl,
  description: SiteMetadata.description,
  kind: "portfolio",
  scope: "their portfolio, work, projects, skills, experience",
  linkExample: "[Project Name](/works) when referencing portfolio content",
};

/** chatSite with the published role, employer, location and descriptions (Site-wide in the CMS). */
export const publishedOwner = ({ identity, seo }: Pick<PageContent<"site">, "identity" | "seo">): ChatSite => ({
  ...chatSite,
  role: identity.role,
  company: identity.position,
  location: identity.location,
  tagline: identity.tagline,
  description: seo.home.description,
});
