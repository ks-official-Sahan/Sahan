import "server-only";

import type { Repos } from "@/lib/data/repos";

import type { Project } from "@/types/project";
import type { ExperienceEntry } from "@/types/experience";
import type { ServiceCategory } from "@/types/service";
import type { SkillCategory, Skill } from "@/types/skills";

// Idempotent seed for collections: only fills empty tables. Imported by
// prisma/seed-collections.ts and run once per deployment. Collections stay
// separate from the CMS because they are real CRUD data (with reordering and
// publishing), not versioned page sections.

// The file entry as a row. `published` and `featured` are left to callers:
// seeding sets them, a sync keeps whatever the admin panel chose.
function projectContent(project: Project, sortOrder: number) {
  return {
    slug: project.slug,
    title: project.title,
    tagline: project.tagline,
    description: project.description,
    role: project.role,
    organization: project.organization || null,
    organizationUrl: project.organizationUrl || null,
    category: project.category,
    status: project.status,
    platforms: project.platforms || [],
    tech: project.tech || [],
    links: project.links || [],
    image: project.image ?? null,
    gallery: project.gallery || [],
    year: project.year,
    sortOrder,
  };
}

export async function seedProjects(tx: Pick<Repos, "projects">, defaults: Project[]): Promise<void> {
  const existing = await tx.projects.count();
  if (existing > 0) return;

  await tx.projects.createMany(
    defaults.map((project, index) => ({
      ...projectContent(project, index),
      featured: project.featured || false,
      published: true,
    }))
  );
}

/**
 * Brings the database in line with contents/projects.ts: creates missing
 * projects (published), overwrites the content of existing ones and applies
 * the file's order. Admin-only rows keep their content and move after the
 * file's projects. Publish and feature flags are never touched. Overwrites
 * admin edits to file projects, so it is run by hand (pnpm db:sync-projects).
 */
export async function syncProjects(
  tx: Pick<Repos, "projects">,
  defaults: Project[]
): Promise<{ created: string[]; updated: string[] }> {
  const created: string[] = [];
  const updated: string[] = [];
  // listForAdmin is in sortOrder, so admin-only rows keep their relative order.
  const rows = await tx.projects.listForAdmin();
  const bySlug = new Map(rows.map((row) => [row.slug, row]));
  const fileIds = new Set<string>();

  for (const [index, project] of defaults.entries()) {
    const row = bySlug.get(project.slug);
    if (row) {
      await tx.projects.update(row.id, projectContent(project, index));
      fileIds.add(row.id);
      updated.push(project.slug);
    } else {
      await tx.projects.create({ ...projectContent(project, index), featured: project.featured || false, published: true });
      created.push(project.slug);
    }
  }

  const extras = rows.filter((row) => !fileIds.has(row.id));
  for (const [offset, row] of extras.entries()) {
    await tx.projects.update(row.id, { sortOrder: defaults.length + offset });
  }
  return { created, updated };
}

export async function seedExperience(tx: Pick<Repos, "experiences">, defaults: ExperienceEntry[]): Promise<void> {
  const existing = await tx.experiences.count();
  if (existing > 0) return;

  const items = defaults.map((entry, index) => ({
    company: entry.company,
    companyUrl: entry.companyUrl || null,
    role: entry.role,
    period: entry.period,
    type: entry.type,
    location: entry.location || null,
    highlights: entry.highlights || [],
    current: entry.current || false,
    sortOrder: index,
    published: true,
  }));

  await tx.experiences.createMany(items);
}

export async function seedServices(tx: Pick<Repos, "serviceGroups" | "services">, defaults: ServiceCategory[]): Promise<void> {
  if (await tx.serviceGroups.count() > 0) return;

  for (const [groupIndex, category] of defaults.entries()) {
    const group = await tx.serviceGroups.create({ name: category.name, sortOrder: groupIndex });
    await tx.services.createMany(category.services.map((service, serviceIndex) => ({
      key: service.id,
      groupId: group.id,
      iconKey: service.iconKey ?? "CircleHelp",
      name: service.name,
      description: service.description,
      done: service.done ?? null,
      sortOrder: serviceIndex,
      published: true,
    })));
  }
}

const SKILL_ICON_KEYS: Record<string, string> = {
  GraphQL: "IconBrandGraphql", Redux: "IconBrandRedux", Django: "IconBrandDjango",
  Figma: "IconBrandFigma", Docker: "IconBrandDocker", Azure: "IconBrandAzure",
  Vercel: "IconBrandVercel", Cloudflare: "IconBrandCloudflare", Firebase: "IconBrandFirebase",
  Prisma: "IconBrandPrisma", Supabase: "IconBrandSupabase",
};

function skillIconKey(skill: Skill): string {
  if (skill.variant === "stroke") return SKILL_ICON_KEYS[skill.name] ?? "Code2";
  const file = skill.iconSrc?.split("/").at(-1)?.replace(/\.svg$/i, "");
  return file ?? skill.name.toLowerCase().replace(/[^a-z0-9_-]/g, "");
}

export async function seedSkills(tx: Pick<Repos, "skillGroups" | "skills">, defaults: SkillCategory[]): Promise<void> {
  if (await tx.skillGroups.count() > 0) return;

  for (const [groupIndex, category] of defaults.entries()) {
    const group = await tx.skillGroups.create({ key: category.id, label: category.category, sortOrder: groupIndex });
    await tx.skills.createMany(category.skills.map((skill, skillIndex) => ({
      groupId: group.id,
      name: skill.name,
      abbr: skill.abbr,
      type: skill.type,
      iconKey: skillIconKey(skill),
      variant: skill.variant ?? "fill",
      colorLight: skill.baseColor.light,
      colorDark: skill.baseColor.dark,
      sortOrder: skillIndex,
      published: true,
    })));
  }
}
