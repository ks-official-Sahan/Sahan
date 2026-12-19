import { test } from "node:test";
import { strictEqual } from "node:assert";
import { Projects } from "@/contents/projects";
import { Experience } from "@/contents/experience";
import { loadProjects } from "./projects";
import { loadExperience } from "./experience";

test("projects: seeded data structure matches", async () => {
  const fakeDb = {
    project: {
      findMany: async () =>
        Projects.map((p, i) => ({
          id: `project-${i}`,
          slug: p.slug,
          title: p.title,
          tagline: p.tagline,
          description: p.description,
          role: p.role,
          organization: p.organization ?? null,
          organizationUrl: p.organizationUrl ?? null,
          category: p.category,
          status: p.status,
          platforms: p.platforms ?? [],
          tech: p.tech ?? [],
          links: p.links ?? [],
          image: p.image ?? null,
          year: p.year,
          featured: p.featured ?? false,
          sortOrder: i,
          published: true,
          createdAt: new Date(),
          updatedAt: new Date(),
        })),
    },
  };

  const loaded = await loadProjects(fakeDb);
  strictEqual(loaded.length, Projects.length);
  loaded.forEach((item, i) => {
    strictEqual(item.slug, Projects[i].slug);
    strictEqual(item.featured, Projects[i].featured ?? false);
  });
});

test("experience: seeded data structure matches", async () => {
  const fakeDb = {
    experience: {
      findMany: async () =>
        Experience.map((e, i) => ({
          id: `exp-${i}`,
          company: e.company,
          companyUrl: e.companyUrl ?? null,
          role: e.role,
          period: e.period,
          type: e.type,
          location: e.location ?? null,
          highlights: e.highlights ?? [],
          current: e.current ?? false,
          sortOrder: i,
          published: true,
          createdAt: new Date(),
          updatedAt: new Date(),
        })),
    },
  };

  const loaded = await loadExperience(fakeDb);
  strictEqual(loaded.length, Experience.length);
  loaded.forEach((item, i) => {
    strictEqual(item.company, Experience[i].company);
    strictEqual(item.type, Experience[i].type);
  });
});

test("syncProjects: upserts by slug, follows file order, keeps flags, moves admin-only rows last", async () => {
  const { syncProjects } = await import("./seed");
  type Row = { id: string; slug: string; sortOrder: number; published: boolean; featured: boolean; title: string };
  const rows: Row[] = [
    { id: "a", slug: "admin-only", sortOrder: 0, published: true, featured: false, title: "Admin only" },
    { id: "b", slug: "beta", sortOrder: 1, published: false, featured: true, title: "Old beta" },
  ];
  const projects = {
    listForAdmin: async () => [...rows].sort((x, y) => x.sortOrder - y.sortOrder),
    update: async (id: string, data: Partial<Row>) => void Object.assign(rows.find((row) => row.id === id)!, data),
    create: async (data: Omit<Row, "id">) => {
      const row = { ...data, id: `n${rows.length}` };
      rows.push(row);
      return row;
    },
  };
  const file = [
    { ...Projects[0], slug: "alpha", title: "Alpha" },
    { ...Projects[1], slug: "beta", title: "New beta" },
  ];
  const result = await syncProjects({ projects } as never, file);

  strictEqual(JSON.stringify(result), JSON.stringify({ created: ["alpha"], updated: ["beta"] }));
  const order = [...rows].sort((x, y) => x.sortOrder - y.sortOrder).map((row) => row.slug);
  strictEqual(order.join(), "alpha,beta,admin-only");
  const beta = rows.find((row) => row.slug === "beta")!;
  strictEqual(beta.title, "New beta");
  strictEqual(beta.published, false); // an existing row keeps its flags
  strictEqual(beta.featured, true);
  strictEqual(rows.find((row) => row.slug === "alpha")!.published, true);
});
