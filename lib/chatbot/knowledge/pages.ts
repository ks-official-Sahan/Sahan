import type { PartSection } from "@sahan-sac/chat-kit/parts";

import type { CmsPage, PageContent } from "@/lib/cms/registry";

// The approved page text: each field is named here, so a field added to a page
// never reaches the chatbot by itself. Button labels and form texts say nothing
// about the owner and are left out, and so is a section that is hidden on its page.

type Sections<P extends CmsPage> = (content: PageContent<P>) => Array<PartSection | false>;

const bullets = (items: readonly string[]) => items.map((item) => `- ${item}`).join("\n");
const paragraphs = (...texts: Array<string | false | null | undefined>) => texts.filter(Boolean).join("\n");

const PAGES: { [P in CmsPage]: { url: string; sections: Sections<P> } } = {
  home: {
    url: "/",
    sections: ({ hero, why, process, faq, visibility }) => [
      { title: "Home page", text: paragraphs(hero.title, hero.subtitle, hero.status) },
      visibility.why && { title: why.title, text: paragraphs(why.subtitle, bullets(why.points.map((point) => `${point.title}: ${point.body}`))) },
      visibility.process && { title: "How a project works", text: process.steps.map((step, index) => `${index + 1}. ${step.title}: ${step.body}`).join("\n") },
      ...(visibility.faq ? faq.questions : []).map(({ question, answer }) => ({ title: question, text: paragraphs(answer.intro, bullets(answer.points ?? []), answer.outro) })),
    ],
  },
  about: {
    url: "/about",
    sections: ({ hero, bento, visibility }) => [
      { title: "About page", text: paragraphs(`${hero.titleLine1} ${hero.titleLine2}`, hero.description) },
      visibility.bento && { title: bento.cardTitle, text: paragraphs(bento.cardDescription, bento.availabilityStatus) },
    ],
  },
  works: {
    url: "/works",
    sections: ({ hero }) => [{ title: "Works page", text: paragraphs(hero.title, hero.description, hero.status) }],
  },
  updates: {
    url: "/updates",
    sections: ({ hero }) => [{ title: "Updates page", text: paragraphs(`${hero.w1} ${hero.w2}`, hero.subtitle) }],
  },
  contact: {
    url: "/contact",
    sections: ({ hero, tips, socials, visibility }) => [
      { title: "Contact options", core: true, text: paragraphs(hero.title, hero.description, hero.status, visibility.socials && bullets(socials.items.map((item) => `${item.label}: ${item.href}`))) },
      visibility.tips && { title: tips.title, text: bullets(tips.items) },
    ],
  },
  feedback: {
    url: "/feedback",
    sections: ({ hero, steps }) => [
      { title: hero.title, text: paragraphs(hero.description, ...steps.items.map((step, index) => `${index + 1}. ${step.title}: ${step.text}`)) },
    ],
  },
  "privacy-request": {
    url: "/privacy/request",
    sections: ({ hero }) => [{ title: hero.title, text: hero.summary }],
  },
  // The CV repeats About and the lists, and the site-wide details are the owner's
  // own part (./originals.ts).
  cv: { url: "/cv", sections: () => [] },
  site: { url: "/", sections: () => [] },
};

/** Pages whose text is never in the Knowledge, so there is nothing to train on. */
export const PAGES_WITHOUT_TEXT: ReadonlySet<CmsPage> = new Set(["cv", "site"]);

export function pageSections<P extends CmsPage>(page: P, content: PageContent<P>): PartSection[] {
  const { url, sections } = PAGES[page];
  return sections(content).filter((section) => section !== false).map((section) => ({ url, ...section }));
}
