import assert from "node:assert/strict";
import { test } from "node:test";

import { experienceSchema } from "./experience";

// Regression 42177a9: a null companyUrl/location or a date string from the DB dropped every experience row.
test("experienceSchema accepts null companyUrl and location and ISO date strings", () => {
  const parsed = experienceSchema.safeParse({
    id: "e1",
    company: "Acme",
    companyUrl: null,
    role: "Engineer",
    period: "2024",
    type: "full-time",
    location: null,
    highlights: [],
    current: false,
    sortOrder: 0,
    published: true,
    createdAt: "2024-01-02T00:00:00.000Z",
    updatedAt: "2024-01-03T00:00:00.000Z",
  });
  assert.equal(parsed.success, true, parsed.success ? "" : parsed.error.message);
});
