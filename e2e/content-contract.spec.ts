import { expect, test } from "./test";

/**
 * The contract of the public content API (/api/content/v1/*). Other sites read these
 * responses, so a field that is renamed, removed or changes type breaks them without any
 * error here. Adding a field is allowed; changing one listed below needs a new API version.
 */

type Kind = "string" | "number" | "boolean" | "array" | "object";
type Shape = Record<string, Kind>;

const kindOf = (value: unknown) => (value === null ? "null" : Array.isArray(value) ? "array" : typeof value);

function expectShape(row: unknown, shape: Shape, where: string) {
  expect(kindOf(row), where).toBe("object");
  for (const [field, kind] of Object.entries(shape)) {
    expect(kindOf((row as Record<string, unknown>)[field]), `${where}.${field}`).toBe(kind);
  }
}

const POST: Shape = {
  id: "string",
  slug: "string",
  title: "string",
  excerpt: "string",
  date: "string",
  publishedAt: "string",
  updatedAt: "string",
  readMinutes: "number",
  tags: "array",
};

const LISTS: Array<{ name: string; row: Shape; child?: { field: string; row: Shape } }> = [
  {
    name: "projects",
    row: { slug: "string", title: "string", description: "string", category: "string", status: "string", featured: "boolean", tech: "array", links: "array", updatedAt: "string" },
    child: { field: "links", row: { kind: "string", url: "string" } },
  },
  { name: "services", row: { id: "string", name: "string", services: "array" }, child: { field: "services", row: { id: "string", key: "string", name: "string", description: "string" } } },
  { name: "skills", row: { id: "string", key: "string", label: "string", skills: "array" }, child: { field: "skills", row: { id: "string", name: "string", type: "string" } } },
  { name: "experience", row: { company: "string", role: "string", period: "string", current: "boolean", highlights: "array" } },
];

for (const list of LISTS) {
  test(`/api/content/v1/${list.name} keeps its fields`, async ({ request }) => {
    const response = await request.get(`/api/content/v1/${list.name}`);
    expect(response.status()).toBe(200);
    const body = await response.json();
    expect(body.apiVersion).toBe(1);
    expect(Array.isArray(body.data)).toBe(true);
    expect(body.data.length, "the seed has at least one row").toBeGreaterThan(0);
    for (const [index, row] of body.data.entries()) {
      expectShape(row, list.row, `${list.name}[${index}]`);
      if (!list.child) continue;
      for (const child of row[list.child.field]) expectShape(child, list.child.row, `${list.name}[${index}].${list.child.field}`);
    }
  });
}

test("/api/content/v1/posts keeps its page and post fields", async ({ request }) => {
  const response = await request.get("/api/content/v1/posts?limit=1");
  expect(response.status()).toBe(200);
  const body = await response.json();
  expect(body.apiVersion).toBe(1);
  expect(Object.keys(body.data).sort()).toEqual(["items", "nextCursor"]);
  expect(body.data.items).toHaveLength(1);
  expectShape(body.data.items[0], POST, "posts.items[0]");
  expect(body.data.items[0]).not.toHaveProperty("contentHtml");

  const one = await request.get(`/api/content/v1/posts/${body.data.items[0].slug}`);
  expect(one.status()).toBe(200);
  const post = await one.json();
  expect(post.apiVersion).toBe(1);
  expectShape(post.data, { ...POST, contentHtml: "string", contentText: "string" }, "post");

  // The cursor of one page opens the next one, with no post repeated.
  if (body.data.nextCursor) {
    expect(typeof body.data.nextCursor).toBe("string");
    const next = await request.get(`/api/content/v1/posts?limit=1&cursor=${encodeURIComponent(body.data.nextCursor)}`);
    expect(next.status()).toBe(200);
    expect((await next.json()).data.items[0].slug).not.toBe(body.data.items[0].slug);
  }
});

test("/api/content/v1/pages/about is one object of sections", async ({ request }) => {
  const response = await request.get("/api/content/v1/pages/about");
  expect(response.status()).toBe(200);
  const body = await response.json();
  expect(body.apiVersion).toBe(1);
  expect(kindOf(body.data)).toBe("object");
  for (const [name, section] of Object.entries(body.data)) expect(kindOf(section), name).toBe("object");
});

test("errors and cache headers keep their form", async ({ request }) => {
  for (const path of ["/api/content/v1/pages/nope", "/api/content/v1/posts/no-such-post"]) {
    const missing = await request.get(path);
    expect(missing.status(), path).toBe(404);
    expect(typeof (await missing.json()).error, path).toBe("string");
  }
  for (const path of ["/api/content/v1/projects?x=1", "/api/content/v1/posts?limit=0", "/api/content/v1/posts?cursor=nope"]) {
    const bad = await request.get(path);
    expect(bad.status(), path).toBe(400);
    expect(typeof (await bad.json()).error, path).toBe("string");
  }

  const first = await request.get("/api/content/v1/skills");
  const headers = first.headers();
  expect(headers["access-control-allow-origin"]).toBe("*");
  expect(headers["cache-control"]).toContain("s-maxage=");
  expect(headers.etag).toMatch(/^"[\w-]+"$/);
  const again = await request.get("/api/content/v1/skills", { headers: { "if-none-match": headers.etag } });
  expect(again.status()).toBe(304);

  const preflight = await request.fetch("/api/content/v1/skills", { method: "OPTIONS" });
  expect(preflight.status()).toBe(204);
});
