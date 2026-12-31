import { z } from "zod";

import { defineSection, text, visibilitySection } from "../define";
import { str } from "../schema-parts";

// The CV is built from the lists of roles, skills and projects, from About (the
// profile text and the experience title) and from the site-wide details (role,
// contact, education). Only its own titles are edited here.

export const cvSections = {
  headings: defineSection({
    page: "cv",
    key: "headings",
    label: "Section titles",
    description: "The profile text and the experience title are edited on About; your role and education under Site-wide.",
    schema: z.object({ profile: str(40), skills: str(40), projects: str(40), github: str(40), education: str(40) }),
    fields: [
      text("profile", "Profile", { maxLength: 40 }),
      text("skills", "Skills", { maxLength: 40 }),
      text("projects", "Projects", { maxLength: 40 }),
      text("github", "GitHub", { maxLength: 40 }),
      text("education", "Education", { maxLength: 40 }),
    ],
    defaults: () => ({ profile: "Profile", skills: "Skills", projects: "Selected projects", github: "GitHub", education: "Education" }),
    consumers: ["/cv"],
  }),
  visibility: visibilitySection("cv", { skills: "Skills", projects: "Projects", github: "GitHub", education: "Education" }, ["/cv"]),
} as const;
