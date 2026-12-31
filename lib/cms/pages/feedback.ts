import { z } from "zod";

import { defineSection, list, longtext, text } from "../define";
import { items, long, str } from "../schema-parts";

// Sections of the Feedback page, and of the feedback section on Home, About and
// Works. The consent sentence and the form's checks stay in code: they describe
// what the site does with the data.

const EVERYWHERE = ["/feedback", "/", "/about", "/works"];

export const feedbackSections = {
  hero: defineSection({
    page: "feedback",
    key: "hero",
    label: "Hero section",
    description: "Heading, description and the three buttons",
    schema: z.object({ title: str(80), description: long(200), shareLabel: str(40), workLabel: str(40), aboutLabel: str(40) }),
    fields: [
      text("title", "Heading", { maxLength: 80 }),
      longtext("description", "Description", { maxLength: 200, rows: 2 }),
      text("shareLabel", "Button to the form", { maxLength: 40 }),
      text("workLabel", "Button to Works", { maxLength: 40 }),
      text("aboutLabel", "Button to About", { maxLength: 40 }),
    ],
    defaults: () => ({
      title: "Client feedback",
      description: "What clients and collaborators say about working together, in their own words.",
      shareLabel: "Share your feedback",
      workLabel: "See the work",
      aboutLabel: "About me",
    }),
    consumers: ["/feedback"],
  }),

  list: defineSection({
    page: "feedback",
    key: "list",
    label: "Invitation to write",
    description: "The card beside the entries while there are one or two, and the message while there are none. The entries themselves are on the Feedback screen.",
    schema: z.object({
      inviteTitle: str(80),
      inviteText: long(200),
      writeLabel: str(40),
      reviewNote: str(120),
      emptyTitle: str(100),
      emptyText: long(200),
    }),
    fields: [
      text("inviteTitle", "Card title", { maxLength: 80 }),
      longtext("inviteText", "Card text", { maxLength: 200, rows: 2 }),
      text("writeLabel", "Button to the form", { maxLength: 40 }),
      text("reviewNote", "Note under the button", { maxLength: 120 }),
      text("emptyTitle", "Title with no entries", { maxLength: 100, help: "On the Feedback page." }),
      longtext("emptyText", "Text with no entries", { maxLength: 200, rows: 2, help: "On the Feedback page." }),
    ],
    defaults: () => ({
      inviteTitle: "Worked with me too?",
      inviteText: "Add a few honest lines about the project. They help the next client decide.",
      writeLabel: "Write feedback",
      reviewNote: "Reviewed before it appears. Your email is never shown.",
      emptyTitle: "No feedback published yet.",
      emptyText: "If we have worked together, yours can be the first entry here.",
    }),
    consumers: EVERYWHERE,
  }),

  steps: defineSection({
    page: "feedback",
    key: "steps",
    label: "How it works",
    description: "The numbered steps beside the form",
    schema: z.object({ title: str(80), items: items(z.object({ title: str(60), text: str(200) }), 1, 6) }),
    fields: [
      text("title", "Section title", { maxLength: 80 }),
      list("items", "Steps", {
        itemLabel: "Step",
        min: 1,
        max: 6,
        fields: [text("title", "Title", { maxLength: 60 }), text("text", "Text", { maxLength: 200 })],
      }),
    ],
    defaults: () => ({
      title: "How it works",
      items: [
        { title: "Write a few lines", text: "What we built, how it went, and what changed for you." },
        { title: "It is reviewed", text: "Every entry is read before it appears. Your email is never shown." },
        { title: "It goes live", text: "You get an email when it is published on this page." },
      ],
    }),
    consumers: ["/feedback"],
  }),

  form: defineSection({
    page: "feedback",
    key: "form",
    label: "Feedback form",
    description: "Heading, button and the thank-you message. The field names, the consent sentence and the error messages stay fixed.",
    schema: z.object({ title: str(80), intro: long(200), submitLabel: str(40), successTitle: str(80), successText: long(300) }),
    fields: [
      text("title", "Form heading", { maxLength: 80 }),
      longtext("intro", "Form introduction", { maxLength: 200, rows: 2 }),
      text("submitLabel", "Send button", { maxLength: 40 }),
      text("successTitle", "Thank-you title", { maxLength: 80 }),
      longtext("successText", "Thank-you text", { maxLength: 300, rows: 3 }),
    ],
    defaults: () => ({
      title: "Share your feedback",
      intro: "Worked with me? A few honest lines help others decide.",
      submitLabel: "Send feedback",
      successTitle: "Thank you for your feedback",
      successText:
        "It means a lot. We'll review it soon, and you'll get an email when it's live on the site. A thank-you note is on its way to your inbox.",
    }),
    consumers: ["/feedback"],
  }),

  block: defineSection({
    page: "feedback",
    key: "block",
    label: "Section on other pages",
    description: "The feedback section on Home, About and Works. It shows the entries marked Featured. Each of those pages can hide it.",
    schema: z.object({
      title: str(80),
      description: long(200),
      allLabel: str(40),
      moreText: str(80),
      moreLabel: str(40),
      emptyHeading: str(80),
      emptyDescription: long(200),
      emptyTitle: str(100),
      emptyText: long(200),
    }),
    fields: [
      text("title", "Section title", { maxLength: 80 }),
      longtext("description", "Section description", { maxLength: 200, rows: 2 }),
      text("allLabel", "Button to the Feedback page", { maxLength: 40 }),
      text("moreText", "Line under three or more entries", { maxLength: 80 }),
      text("moreLabel", "Link in that line", { maxLength: 40 }),
      text("emptyHeading", "Section title with no entries", { maxLength: 80 }),
      longtext("emptyDescription", "Section description with no entries", { maxLength: 200, rows: 2 }),
      text("emptyTitle", "Invitation title with no entries", { maxLength: 100 }),
      longtext("emptyText", "Invitation text with no entries", { maxLength: 200, rows: 2 }),
    ],
    defaults: () => ({
      title: "What clients say",
      description: "Words from the people I've built with, shared in their own words.",
      allLabel: "All feedback",
      moreText: "Worked with me?",
      moreLabel: "Share your feedback",
      emptyHeading: "Client feedback",
      emptyDescription: "Reviews from the people I've built with will appear here.",
      emptyTitle: "Worked with me? Be the first to say how it went.",
      emptyText: "A few honest lines about what we built and what changed for you help the next client decide.",
    }),
    consumers: ["/", "/about", "/works"],
  }),
} as const;
