import { z } from "zod";

import { defineSection, longtext, text } from "../define";
import { long, str } from "../schema-parts";

export const privacyRequestSections = {
  hero: defineSection({
    page: "privacy-request",
    key: "hero",
    label: "Title and summary",
    description: "The form and the four legal pages stay fixed.",
    schema: z.object({ title: str(80), summary: long(300) }),
    fields: [
      text("title", "Page title", { maxLength: 80 }),
      longtext("summary", "Summary", { maxLength: 300, rows: 3, help: "Keep the reply time the same as in the privacy policy." }),
    ],
    defaults: () => ({
      title: "Ask about your data",
      summary: "See, correct or delete the personal data this site holds about you. You'll get a written reply within one month, free of charge.",
    }),
    consumers: ["/privacy/request"],
  }),
} as const;
