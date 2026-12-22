import type { PartSection } from "@sahan-sac/chat-kit/parts";

import type { CmsPage, PageContent } from "@/lib/cms/registry";

// The approved page text: each field is named here, so a field added to a page
// never reaches the chatbot by itself. Button labels and form texts say nothing
// about the owner and are left out.

type Sections<P extends CmsPage> = (content: PageContent<P>) => PartSection[];

const bullets = (items: readonly string[]) => items.map((item) => `- ${item}`).join("\n");
const paragraphs = (...texts: Array<string | null | undefined>) => texts.filter(Boolean).join("\n");

const PAGES: { [P in CmsPage]: { url: string; sections: Sections<P> } } = {
  home: {
    url: "/",
    sections: ({ hero, why, process, faq }) => [
      { title: "Home page", text: paragraphs(hero.title, hero.subtitle, hero.status) },
      { title: why.title, text: paragraphs(why.subtitle, bullets(why.points.map((point) => `${point.title}: ${point.body}`))) },
      { title: "How a project works", text: process.steps.map((step, index) => `${index + 1}. ${step.title}: ${step.body}`).join("\n") },
      ...faq.questions.map(({ question, answer }) => ({ title: question, text: paragraphs(answer.intro, bullets(answer.points ?? []), answer.outro) })),
    ],
  },
  about: {
    url: "/about",
    sections: ({ hero, bento }) => [
      { title: "About page", text: paragraphs(`${hero.titleLine1} ${hero.titleLine2}`, hero.description) },
      { title: bento.cardTitle, text: paragraphs(bento.cardDescription, bento.availabilityStatus) },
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
    sections: ({ hero, tips, socials }) => [
      { title: "Contact options", core: true, text: paragraphs(hero.title, hero.description, hero.status, bullets(socials.items.map((item) => `${item.label}: ${item.href}`))) },
      { title: tips.title, text: bullets(tips.items) },
    ],
  },
};

export function pageSections<P extends CmsPage>(page: P, content: PageContent<P>): PartSection[] {
  const { url, sections } = PAGES[page];
  return sections(content).map((section) => ({ url, ...section }));
}
