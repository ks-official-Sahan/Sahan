import type { CmsPage } from "@/lib/cms/registry";

// How the CMS pages are named and reached in the admin. Kept apart from the
// registry, which holds content rules and must not know about admin screens.

export const CMS_PAGE_INFO: Record<CmsPage, { label: string; path: string; blurb: string }> = {
  home: { label: "Home", path: "/", blurb: "Hero, proof, services, process, FAQ and the closing call to action." },
  about: { label: "About", path: "/about", blurb: "Intro, bento cards, services, skills and experience wording." },
  works: { label: "Works", path: "/works", blurb: "Hero, tabs, results and the behind-the-scenes block." },
  updates: { label: "Updates", path: "/updates", blurb: "Hero and filter titles for the updates list." },
  contact: { label: "Contact", path: "/contact", blurb: "Hero, form wording, tips and social links." },
  feedback: { label: "Feedback", path: "/feedback", blurb: "The Feedback page, its form, and the feedback section on Home, About and Works." },
  cv: { label: "CV", path: "/cv", blurb: "Section titles of the CV. Roles, skills and projects come from their own lists." },
  "privacy-request": { label: "Privacy request", path: "/privacy/request", blurb: "Title and summary above the data request form." },
  site: { label: "Site-wide", path: "/", blurb: "Your role and education, profile links, menus, and the search title of every page." },
};
