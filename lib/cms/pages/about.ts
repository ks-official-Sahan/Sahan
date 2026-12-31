import { defineSection, longtext, text, visibilitySection } from "@/lib/cms/define";
import { long, str } from "@/lib/cms/schema-parts";
import { AboutContent } from "@/contents/about";
import { HomeContent } from "@/contents/home";
import { Identity, Site, SiteMetadata } from "@/config/site";
import { z } from "zod";

// Sections of the about page (docs/plan/admin-cms-adr.md, section 8).

const heroSchema = z.object({
  titleLine1: str(60),
  titleLine2: str(60),
  description: long(400),
  primaryLabel: str(30),
  secondaryLabel: str(30),
  cvLabel: str(30),
});

const factsSchema = z.object({
  title: str(80),
  intro: long(600),
  fullNameLabel: str(30),
  knownAsLabel: str(30),
  basedInLabel: str(30),
  worksAtLabel: str(30),
  educationLabel: str(30),
  profilesLabel: str(30),
});

const bentoSchema = z.object({
  title: str(100),
  cardTitle: str(60),
  cardDescription: long(300),
  companiesLabel: str(50),
  freelanceLabel: str(50),
  availabilityStatus: str(50),
  emailLabel: str(30),
  messageLabel: str(30),
  githubLabel: str(50),
  githubContributionsLabel: str(30),
  githubReposLabel: str(30),
  githubFollowersLabel: str(30),
  githubNote: str(100),
});

const experienceSchema = z.object({
  title: str(60),
  description: long(250),
  typeLabelFulltime: str(20),
  typeLabelContract: str(20),
  typeLabelParttime: str(20),
  typeLabelInternship: str(20),
  typeLabelFreelance: str(20),
  currentBadge: str(20),
});

const githubSchema = z.object({
  title: str(60),
  description: long(250),
  profileLabel: str(40),
  contributionsLabel: str(40),
  streakLabel: str(40),
  starsLabel: str(40),
  reposLabel: str(40),
  languagesTitle: str(40),
  reposTitle: str(40),
  activityTitle: str(40),
  updatedLabel: str(40),
});

const packagesSchema = z.object({
  title: str(60),
  description: long(250),
  profileLabel: str(40),
  downloadsLabel: str(40),
  featuredLabel: str(30),
  updatedLabel: str(40),
});

const servicesSchema = z.object({
  title: str(60),
  subtitle: str(100),
  marqueeLabel: str(30),
  ctaLabel: str(30),
});

const skillsSchema = z.object({
  title: str(100),
  description: str(100),
});

export const aboutSections = {
  hero: defineSection({
    page: "about",
    key: "hero",
    label: "Hero Section",
    description: "Main introduction with name, roles, and call-to-action buttons",
    schema: heroSchema,
    fields: [
      text("titleLine1", "Title Line 1", { maxLength: 60, placeholder: "Innovator. Entrepreneur." }),
      text("titleLine2", "Title Line 2", { maxLength: 60, placeholder: "Software Engineer." }),
      longtext("description", "Description", { maxLength: 400, rows: 4 }),
      text("primaryLabel", "Primary Button", { maxLength: 30, placeholder: "Start a project" }),
      text("secondaryLabel", "Secondary Button", { maxLength: 30, placeholder: "See my work" }),
      text("cvLabel", "CV Link", { maxLength: 30, placeholder: "Read my CV" }),
    ],
    defaults: () => ({
      titleLine1: AboutContent.SE1.title.line1,
      titleLine2: AboutContent.SE1.title.line2,
      description: AboutContent.SE1.description,
      primaryLabel: "Start a project",
      secondaryLabel: "See my work",
      cvLabel: "Read my CV",
    }),
    consumers: ["/about"],
  }),

  facts: defineSection({
    page: "about",
    key: "facts",
    label: "Facts Section",
    description: "The direct answer to who you are. The location, employer, education and profile links are edited under Site-wide.",
    schema: factsSchema,
    fields: [
      text("title", "Section Title", { maxLength: 80 }),
      longtext("intro", "Introduction", { maxLength: 600, rows: 5, help: "Several people share your name. Say what tells you apart." }),
      text("fullNameLabel", "Full Name Label", { maxLength: 30 }),
      text("knownAsLabel", "Other Names Label", { maxLength: 30 }),
      text("basedInLabel", "Location Label", { maxLength: 30 }),
      text("worksAtLabel", "Employer Label", { maxLength: 30 }),
      text("educationLabel", "Education Label", { maxLength: 30 }),
      text("profilesLabel", "Profile Links Label", { maxLength: 30 }),
    ],
    defaults: () => ({
      title: `Who is ${SiteMetadata.legalName}?`,
      intro: `${SiteMetadata.legalName} is a full-stack software engineer from ${Identity.locality}, Sri Lanka. He works remotely at ${Site.org} and builds websites, web apps and mobile apps for clients in Sri Lanka and the UAE. Other people share this name: this one is ${SiteMetadata.githubUsername} on GitHub and @sahan-sac on npm.`,
      fullNameLabel: "Full name",
      knownAsLabel: "Also known as",
      basedInLabel: "Based in",
      worksAtLabel: "Works at",
      educationLabel: "Education",
      profilesLabel: "Profiles",
    }),
    consumers: ["/about"],
  }),

  bento: defineSection({
    page: "about",
    key: "bento",
    label: "Story Bento Section",
    description: "Grid of cards: about story, current role, numbers, GitHub stats, and availability",
    schema: bentoSchema,
    fields: [
      text("title", "Section Title", { maxLength: 100, placeholder: "A bit about me" }),
      text("cardTitle", "Story Card Title", { maxLength: 60, placeholder: "Who I Am" }),
      longtext("cardDescription", "Story Card Description", { maxLength: 300, rows: 3 }),
      text("companiesLabel", "Companies Count Label", { maxLength: 50, placeholder: "Companies and teams worked with" }),
      text("freelanceLabel", "Freelance Count Label", { maxLength: 50, placeholder: "Freelance projects delivered" }),
      text("availabilityStatus", "Availability Status", { maxLength: 50, placeholder: "Available for remote work" }),
      text("emailLabel", "Email Button", { maxLength: 30, placeholder: "Email me" }),
      text("messageLabel", "Message Button", { maxLength: 30, placeholder: "Send a message" }),
      text("githubLabel", "GitHub Card Label", { maxLength: 50, placeholder: "GitHub Activity" }),
      text("githubContributionsLabel", "GitHub Contributions Stat", { maxLength: 30, placeholder: "Contributions" }),
      text("githubReposLabel", "GitHub Repos Stat", { maxLength: 30, placeholder: "Public Repos" }),
      text("githubFollowersLabel", "GitHub Followers Stat", { maxLength: 30, placeholder: "Followers" }),
      text("githubNote", "GitHub Note", { maxLength: 100, placeholder: "Contributions counted over the last year" }),
    ],
    defaults: () => ({
      title: "A bit about me",
      cardTitle: AboutContent.bento.B1.title,
      cardDescription: AboutContent.bento.B1.description,
      companiesLabel: "Companies and teams worked with",
      freelanceLabel: "Freelance projects delivered",
      availabilityStatus: "Available for remote work",
      emailLabel: "Email me",
      messageLabel: "Send a message",
      githubLabel: "GitHub Activity",
      githubContributionsLabel: "Contributions",
      githubReposLabel: "Public Repos",
      githubFollowersLabel: "Followers",
      githubNote: "Contributions counted over the last year",
    }),
    consumers: ["/about", "/cv"],
  }),

  services: defineSection({
    page: "about",
    key: "services",
    label: "Services Section",
    description: "Services overview with marquee and category selection",
    schema: servicesSchema,
    fields: [
      text("title", "Section Title", { maxLength: 60 }),
      text("subtitle", "Section Subtitle", { maxLength: 100 }),
      text("marqueeLabel", "Marquee Label", { maxLength: 30, placeholder: "All services" }),
      text("ctaLabel", "Call-to-action Button", { maxLength: 30, placeholder: "Discuss a project" }),
    ],
    defaults: () => ({
      title: HomeContent.service.title,
      subtitle: HomeContent.service.subtitle,
      marqueeLabel: "All services",
      ctaLabel: "Discuss a project",
    }),
    consumers: ["/about"],
  }),

  skills: defineSection({
    page: "about",
    key: "skills",
    label: "Skills Section",
    description: "Technical skills overview with layout toggle",
    schema: skillsSchema,
    fields: [
      text("title", "Section Title", { maxLength: 100 }),
      text("description", "Section Subtitle", { maxLength: 100 }),
    ],
    defaults: () => ({
      title: AboutContent.KB.title,
      description: AboutContent.KB.description,
    }),
    consumers: ["/about"],
  }),

  experience: defineSection({
    page: "about",
    key: "experience",
    label: "Experience Section",
    description: "Work experience ledger with employment type badges",
    schema: experienceSchema,
    fields: [
      text("title", "Section Title", { maxLength: 60, placeholder: "Work experience" }),
      longtext("description", "Section Description", { maxLength: 250, rows: 2 }),
      text("typeLabelFulltime", "Full-time Label", { maxLength: 20, placeholder: "Full-time" }),
      text("typeLabelContract", "Contract Label", { maxLength: 20, placeholder: "Contract" }),
      text("typeLabelParttime", "Part-time Label", { maxLength: 20, placeholder: "Part-time" }),
      text("typeLabelInternship", "Internship Label", { maxLength: 20, placeholder: "Internship" }),
      text("typeLabelFreelance", "Freelance Label", { maxLength: 20, placeholder: "Freelance" }),
      text("currentBadge", "Current Role Badge", { maxLength: 20, placeholder: "Current" }),
    ],
    defaults: () => ({
      title: "Work experience",
      description: "Companies and engagements I have worked with, from full-time roles to contract and freelance projects.",
      typeLabelFulltime: "Full-time",
      typeLabelContract: "Contract",
      typeLabelParttime: "Part-time",
      typeLabelInternship: "Internship",
      typeLabelFreelance: "Freelance",
      currentBadge: "Current",
    }),
    consumers: ["/about", "/cv"],
  }),
  github: defineSection({
    page: "about",
    key: "github",
    label: "GitHub Section",
    description: "Live GitHub activity: contribution calendar, top languages, public repos and recent work. Which repos appear is set at API clients > GitHub feed; private repos never show here.",
    schema: githubSchema,
    fields: [
      text("title", "Section Title", { maxLength: 60, placeholder: "On GitHub" }),
      longtext("description", "Section Description", { maxLength: 250, rows: 2 }),
      text("profileLabel", "Profile Link Label", { maxLength: 40, placeholder: "View profile" }),
      text("contributionsLabel", "Contributions Label", { maxLength: 40, placeholder: "Contributions in the last year" }),
      text("streakLabel", "Longest Streak Label", { maxLength: 40, placeholder: "Longest streak" }),
      text("starsLabel", "Stars Label", { maxLength: 40, placeholder: "Stars earned" }),
      text("reposLabel", "Public Repos Label", { maxLength: 40, placeholder: "Public repos" }),
      text("languagesTitle", "Languages Title", { maxLength: 40, placeholder: "Most used" }),
      text("reposTitle", "Repositories Title", { maxLength: 40, placeholder: "Repositories" }),
      text("activityTitle", "Activity Title", { maxLength: 40, placeholder: "Recent activity" }),
      text("updatedLabel", "Updated Label", { maxLength: 40, placeholder: "Updated" }),
    ],
    defaults: () => ({
      title: "On GitHub",
      description: "What I have been building lately, straight from GitHub and refreshed every hour.",
      profileLabel: "View profile",
      contributionsLabel: "Contributions in the last year",
      streakLabel: "Longest streak",
      starsLabel: "Stars earned",
      reposLabel: "Public repos",
      languagesTitle: "Most used",
      reposTitle: "Repositories",
      activityTitle: "Recent activity",
      updatedLabel: "Updated",
    }),
    consumers: ["/about"],
  }),
  packages: defineSection({
    page: "about",
    key: "packages",
    label: "Packages Section",
    description: "The npm packages published under the owner's scope, with live versions and weekly downloads. Which packages appear is set at API clients > npm packages.",
    schema: packagesSchema,
    fields: [
      text("title", "Section Title", { maxLength: 60, placeholder: "On npm" }),
      longtext("description", "Section Description", { maxLength: 250, rows: 2 }),
      text("profileLabel", "Profile Link Label", { maxLength: 40, placeholder: "View on npm" }),
      text("downloadsLabel", "Downloads Label", { maxLength: 40, placeholder: "downloads a week" }),
      text("featuredLabel", "Featured Badge", { maxLength: 30, placeholder: "Featured" }),
      text("updatedLabel", "Updated Label", { maxLength: 40, placeholder: "Updated" }),
    ],
    defaults: () => ({
      title: "On npm",
      description: "Open-source packages I publish and maintain. Versions and downloads come straight from npm and refresh every hour.",
      profileLabel: "View on npm",
      downloadsLabel: "downloads a week",
      featuredLabel: "Featured",
      updatedLabel: "Updated",
    }),
    consumers: ["/about"],
  }),
  visibility: visibilitySection(
    "about",
    {
      facts: "Facts",
      bento: { label: "Story cards", help: "The story text stays on the CV." },
      services: "Services",
      skills: "Skills",
      experience: "Work experience",
      github: "GitHub",
      packages: "Packages",
      feedback: "Feedback",
    },
    // Home links to the services and skills here, and drops the link when they are hidden.
    ["/about", "/"]
  ),
} as const;
