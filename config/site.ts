const PHONE = "+94768701148";

export const Site = {
  siteName: "Sahan",
  fooTxt: "Sahan.",
  gitHubUser: "@ks-official-sahan",
  tagline: "✨ Never Give Up Until I Make a Difference!",
  gitHubUrl: "https://github.com/ks-official-sahan",
  author: "Sahan",
  authorFullName: "Sahan Sachintha",
  authorPortfolio: "#",
  email: "ks.official.sahan@gmail.com",
  phone: PHONE,
  phoneDisplay: "+94 76-870-1148",
  location: "Tangalle, Sri Lanka · Available for remote work",
  org: "Datalake Creative",
  orgUrl: "https://datalakecreative.com",
  myRole: "Full-Stack Software Engineer",
  companyRole: "Software Engineer at Datalake Creative Ltd",
  // Both links are built from the phone number. Swap `telegramUrl` for a
  // https://t.me/<username> link if a public Telegram username exists.
  whatsAppUrl: `https://wa.me/${PHONE.replace(/\D/g, "")}?text=${encodeURIComponent(
    "Hi Sahan, I found your portfolio and would like to talk about a project."
  )}`,
  telegramUrl: `https://t.me/${PHONE}`,
};

export const SiteMetadata = {
  title: "Sahan Sachintha",
  description:
    "Sahan Sachintha (Sahan Sac) is a full-stack software engineer from Tangalle, Sri Lanka, at Datalake Creative, building Next.js, React and mobile apps.",
  author: "Sahan Sachintha",
  siteUrl: "https://sahansachintha.com",
  /** Schema.org Person @id shared by this site and every client site's Developer Profile. A fixed identifier, not a link: it stays on .com even while the domain is down. */
  personId: "https://sahansachintha.com/#person",
  githubUsername: "ks-official-sahan",
  twitterUsername: "@SahanSubasingha",
  ogSiteName: "Sahan Sachintha",
  legalName: "Sahan Sachintha",
};

/**
 * Who the site is about, for search engines and AI assistants: every name the
 * owner goes by, one home location, and the profiles that are his. Feeds the
 * Person JSON-LD, llms.txt and humans.txt, so all three always agree.
 * Several other people share the name "Sahan Sachintha"; the location, GitHub
 * and npm handles are what tell this one apart.
 */
export const Identity = {
  givenName: "Sahan",
  additionalName: "Sachintha",
  familyName: "Subasinghe Arachchi",
  fullLegalName: "Subasin Arachchige Sahan Sachintha",
  /** The spelling he uses day to day ("Sahan Subasinghe"), and the one people search for. */
  fullNameVariant: "Subasinghe Arachchige Sahan Sachintha",
  aliases: [
    "Sahan Sac",
    "Sahan Subasinghe",
    "Sahan Sub",
    "S A Sahan",
    "S A S Sachintha",
    "KS Official Sahan",
    "King Sahan",
    "Sahan Sachintha Subasinghe",
    "Sahan Sachintha Subasin Arachchi",
    "Sahan Sachintha Subasinghe Arachchi",
    "Subasinghe Arachchige Sahan Sachintha",
    "Subasin Arachchige Sahan Sachintha",
    "ks-official-sahan",
    "sahan-sac",
  ],
  /** The names shown in visible page text (footer), so name searches match words on the page, not only JSON-LD. */
  knownAs: ["Sahan Sac", "Sahan Subasinghe", "Sahan Sub"],
  /** One home town everywhere. Matara is the nearest city, so profiles listing Matara are the same person. */
  locality: "Tangalle",
  region: "Southern Province",
  country: "LK",
  nearby: "Matara",
  locationLine: "Tangalle (near Matara), Southern Province, Sri Lanka; also works from Colombo",
  /** One source for the CV, About, llms.txt and the Person JSON-LD. */
  education: { degree: "BEng (Hons) in Software Engineering", name: "IIC University of Cambodia", note: "graduated April 2026" },
  /**
   * The owner's own accounts: schema.org sameAs. `footer` and `about` say where a
   * link is also shown. The site's own hosts stay out: the .com names do not
   * resolve, and the other vercel.app names redirect to the canonical one
   * (already the Person url).
   */
  accounts: [
    { label: "GitHub", href: "https://github.com/ks-official-sahan", footer: true, about: true },
    { label: "LinkedIn", href: "https://www.linkedin.com/in/sahan-sachintha", footer: true, about: true },
    { label: "npm", href: "https://www.npmjs.com/org/sahan-sac", footer: true, about: true },
    { label: "X", href: "https://x.com/SahanSubasingha", footer: false, about: true },
    { label: "YouTube", href: "https://www.youtube.com/@Sahan.Motion", footer: false, about: true },
    { label: "npm profile", href: "https://www.npmjs.com/~ks-official-sahan", footer: false, about: false },
    { label: "Facebook", href: "https://www.facebook.com/sahan.sachintha.52", footer: false, about: false },
    { label: "Instagram", href: "https://www.instagram.com/sahan.subasinghe", footer: false, about: false },
    { label: "TikTok", href: "https://www.tiktok.com/@sahan.sn", footer: false, about: false },
    { label: "Skool", href: "https://www.skool.com/@sahan-sachintha-3378", footer: false, about: false },
    { label: "Skool (second account)", href: "https://www.skool.com/@sahan-sachintha-5401", footer: false, about: false },
  ],
  /** Developer pages on client sites he built: pages about him, not his accounts (schema.org subjectOf). */
  developerPages: [
    "https://lakeviewtangalle.com/developer",
    "https://www.evision-it.com/en/developer",
    "https://valoremrealestate.ae/developer",
    "https://d.valoremrealestate.ae/developer",
    "https://valorem-ae.vercel.app/developer",
    "https://valorempropertyfinder.com/developer",
    "https://questside.ae/developer",
    "https://distresspropertiesindubai.com/developer",
    "https://greenroamer.vercel.app/developer",
    "https://ppa-rcc.vercel.app/developer",
  ],
} as const;

export const PageMetadata = {
  home: {
    title: `${SiteMetadata.title} (Sahan Sac) | ${Site.myRole}`,
    description: SiteMetadata.description,
  },
  about: {
    title: "About Sahan Sachintha, software engineer in Sri Lanka",
    description:
      "Who is Sahan Sachintha (Sahan Sac)? A full-stack software engineer from Tangalle, Sri Lanka, at Datalake Creative. His background, skills and projects.",
  },
  works: {
    title: "Web and mobile projects",
    description:
      "Web apps, mobile products, and client systems shipped by Sahan Sachintha, a full-stack software engineer at Datalake Creative. Each project has its own page.",
  },
  updates: {
    title: "Engineering notes and releases",
    description:
      "Notes from Sahan Sachintha on shipping software: releases, data fetching, security, and the work behind the products at Datalake Creative.",
  },
  feedback: {
    title: "Client feedback",
    description:
      "What clients and collaborators say about working with Sahan Sachintha, a full-stack software engineer. Worked together? Share your own feedback.",
  },
  privacy: {
    title: "Privacy policy",
    description:
      "How Sahan Sachintha's portfolio site collects, uses and protects personal data under Sri Lanka's PDPA, and how to see, correct or delete yours.",
  },
  privacyRequest: {
    title: "Privacy request",
    description: "Ask to see, correct or delete the personal data Sahan Sachintha's portfolio site holds about you. Replies within one month.",
  },
  cookies: {
    title: "Cookie policy",
    description: "The cookies and browser storage Sahan Sachintha's portfolio site uses, what each is for, and how to change your choice.",
  },
  terms: {
    title: "Terms of use",
    description: "The terms for using Sahan Sachintha's portfolio site, its forms and chat assistant. Project work has its own written agreement.",
  },
  refunds: {
    title: "Refund policy",
    description: "No payments are taken on Sahan Sachintha's portfolio site. Refunds for client projects follow each project's written agreement.",
  },
  cv: {
    title: "CV and Résumé",
    description:
      "CV of Sahan Sachintha, full-stack software engineer at Datalake Creative: experience, skills, selected projects and GitHub work. Print or save it as a PDF.",
  },
  contact: {
    title: "Start a software project",
    description:
      "Contact Sahan Sachintha about a web or mobile project. He replies by email or WhatsApp. He is a full-stack engineer at Datalake Creative.",
  },
};
