import assert from "node:assert/strict";
import { test } from "node:test";

import { projectSchema } from "./projects";

const row = {
  id: "p1",
  slug: "e2e-project",
  title: "Project",
  tagline: "t",
  description: "d",
  role: "Engineer",
  category: "product",
  status: "live",
  platforms: [],
  tech: [],
  links: [],
  image: null,
  year: "2025",
  featured: false,
  sortOrder: 0,
  published: true,
};

// Regression 42177a9: a null organization/organizationUrl or a date string from the DB dropped every project row.
test("projectSchema accepts null organization fields and ISO date strings from the database", () => {
  const parsed = projectSchema.safeParse({
    ...row,
    organization: null,
    organizationUrl: null,
    createdAt: "2025-01-02T00:00:00.000Z",
    updatedAt: "2025-01-03T00:00:00.000Z",
  });
  assert.equal(parsed.success, true, parsed.success ? "" : parsed.error.message);
  assert.ok(parsed.data.createdAt instanceof Date);
});
