import { z } from "zod";

import { Identity, PageMetadata, Site } from "@/config/site";
import { DESCRIPTION_MAX, TITLE_MAX } from "@/lib/seo/copy";

import { defineSection, group, link, list, longtext, stringList, text, toggle } from "../define";
import { httpsUrl, items, long, sitePath, str, strings } from "../schema-parts";

// What every page shares: who the owner is, the menus, and the search titles.
// Publishing one of these refreshes the whole public site (lib/cache/plan.ts),
// so they need the settings permission. The email, phone and names used for
// sign-in, forms and the chat privacy filter stay in config/site.ts.

const EVERY_PAGE = ["/"];
const REFRESHES = "Publishing refreshes every public page, so make your changes together.";

const menuItem = z.object({ label: str(24), href: sitePath });
const menuFields = [
  text("label", "Label", { maxLength: 24 }),
  text("href", "Page", { maxLength: 200, help: "A page of this site, such as /about." }),
];

const uniqueHrefs = (list: Array<{ href: string }>) => new Set(list.map((item) => item.href)).size === list.length;

const SEO_PAGES = [
  ["home", "Home"],
  ["about", "About"],
  ["works", "Works"],
  ["updates", "Updates"],
  ["contact", "Contact"],
  ["feedback", "Feedback"],
  ["cv", "CV"],
  ["privacyRequest", "Privacy request"],
] as const;
type SeoPage = (typeof SEO_PAGES)[number][0];

const seoEntry = z.object({ title: str(TITLE_MAX), description: long(DESCRIPTION_MAX) });

export const siteSections = {
  identity: defineSection({
    page: "site",
    key: "identity",
    label: "About you",
    description: `Your role, employer, location and education, as shown in the footer, About, the CV, search engines and the chatbot. ${REFRESHES}`,
    schema: z.object({
      role: str(60),
      position: str(100),
      org: str(80),
      orgUrl: httpsUrl,
      tagline: str(120),
      location: str(120),
      locationLine: str(160),
      locality: str(60),
      region: str(60),
      education: z.object({ degree: str(120), school: str(120), note: str(80) }),
    }),
    fields: [
      text("role", "Role", { maxLength: 60, help: "Your job title, such as Full-Stack Software Engineer." }),
      text("position", "Current position", { maxLength: 100, help: "Shown beside the role on the CV." }),
      text("org", "Employer", { maxLength: 80 }),
      text("orgUrl", "Employer's website", { maxLength: 300, help: "Starts with https://" }),
      text("tagline", "Tagline", { maxLength: 120, help: "Shown under your introduction on About." }),
      text("location", "Location, short", { maxLength: 120, help: "Footer, Contact and CV." }),
      text("locationLine", "Location, full", { maxLength: 160, help: "The facts on About, search engines and humans.txt." }),
      text("locality", "Home town", { maxLength: 60, help: "For search engines." }),
      text("region", "Province", { maxLength: 60, help: "For search engines." }),
      group("education", "Education", [
        text("degree", "Degree", { maxLength: 120 }),
        text("school", "University", { maxLength: 120 }),
        text("note", "Note on the CV", { maxLength: 80, help: "Such as the graduation date." }),
      ]),
    ],
    defaults: () => ({
      role: Site.myRole,
      position: Site.companyRole,
      org: Site.org,
      orgUrl: Site.orgUrl,
      tagline: Site.tagline,
      location: Site.location,
      locationLine: Identity.locationLine,
      locality: Identity.locality,
      region: Identity.region,
      education: { degree: Identity.education.degree, school: Identity.education.name, note: Identity.education.note },
    }),
    consumers: EVERY_PAGE,
    editPermission: "manageSettings",
  }),

  profiles: defineSection({
    page: "site",
    key: "profiles",
    label: "Names and profiles",
    description: `Other names people search for, and your accounts elsewhere. Search engines read all of them. ${REFRESHES}`,
    schema: z.object({
      knownAs: strings(1, 6, 60),
      aliases: strings(1, 30, 80),
      accounts: items(z.object({ label: str(40), href: httpsUrl, footer: z.boolean(), about: z.boolean() }), 1, 30).refine(uniqueHrefs, "Each link must be different"),
    }),
    fields: [
      stringList("knownAs", "Also known as", { itemLabel: "Name", min: 1, max: 6, maxLength: 60, help: "Shown in the footer and on About." }),
      stringList("aliases", "Every other spelling", { itemLabel: "Spelling", min: 1, max: 30, maxLength: 80, help: "For search engines and llms.txt only." }),
      list("accounts", "Accounts", {
        itemLabel: "Account",
        min: 1,
        max: 30,
        help: "Only accounts that are yours. The first LinkedIn link is also on the CV.",
        fields: [
          text("label", "Name", { maxLength: 40 }),
          text("href", "Link", { maxLength: 300, help: "Starts with https://" }),
          toggle("footer", "Show in the footer"),
          toggle("about", "Show on About"),
        ],
      }),
    ],
    defaults: () => ({
      knownAs: [...Identity.knownAs],
      aliases: [...Identity.aliases],
      accounts: Identity.accounts.map((account) => ({ ...account })),
    }),
    consumers: EVERY_PAGE,
    editPermission: "manageSettings",
  }),

  navigation: defineSection({
    page: "site",
    key: "navigation",
    label: "Menus",
    description: `The menu at the top, the menu on phones, and the footer links. The legal links stay fixed. ${REFRESHES}`,
    schema: z.object({
      menu: items(menuItem, 1, 7).refine(uniqueHrefs, "Each page can be listed once"),
      action: menuItem,
      footer: items(menuItem, 1, 10).refine(uniqueHrefs, "Each page can be listed once"),
    }),
    fields: [
      list("menu", "Menu", {
        itemLabel: "Menu link",
        min: 1,
        max: 7,
        help: "On phones all of them show. On wide screens Home is the logo, and the page of the main button is left out.",
        fields: menuFields,
      }),
      group("action", "Main button", menuFields, { help: "The highlighted button beside the menu." }),
      list("footer", "Footer links", { itemLabel: "Footer link", min: 1, max: 10, fields: menuFields }),
    ],
    defaults: () => ({
      menu: [
        { label: "Home", href: "/" },
        { label: "About", href: "/about" },
        { label: "Works", href: "/works" },
        { label: "Updates", href: "/updates" },
        { label: "Contact", href: "/contact" },
      ],
      action: { label: "Start a project", href: "/contact" },
      footer: [
        { label: "Home", href: "/" },
        { label: "About", href: "/about" },
        { label: "Works", href: "/works" },
        { label: "Updates", href: "/updates" },
        { label: "CV", href: "/cv" },
        { label: "Feedback", href: "/feedback" },
        { label: "Contact", href: "/contact" },
      ],
    }),
    consumers: EVERY_PAGE,
    editPermission: "manageSettings",
  }),

  seo: defineSection({
    page: "site",
    key: "seo",
    label: "Search titles and descriptions",
    description: `What search results and shared links say about each page. Projects and posts have their own. ${REFRESHES}`,
    schema: z.object(Object.fromEntries(SEO_PAGES.map(([key]) => [key, seoEntry])) as Record<SeoPage, typeof seoEntry>),
    fields: SEO_PAGES.map(([key, label]) =>
      group(key, label, [
        text("title", "Title", { maxLength: TITLE_MAX, help: "Your name is added at the end when it fits." }),
        longtext("description", "Description", {
          maxLength: DESCRIPTION_MAX,
          rows: 3,
          help: key === "home" ? "Also describes you in the site's data for search engines and to the chatbot." : undefined,
        }),
      ])
    ),
    defaults: () => Object.fromEntries(SEO_PAGES.map(([key]) => [key, { ...PageMetadata[key] }])) as Record<SeoPage, { title: string; description: string }>,
    consumers: EVERY_PAGE,
    editPermission: "manageSettings",
  }),
} as const;
