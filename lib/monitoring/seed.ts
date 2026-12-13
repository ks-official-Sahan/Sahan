import type { MonitorRepo, MonitorKindValue } from "@/lib/data/monitoring";

// Initial Products and Monitors. Runs only while no Product exists, so it never
// overwrites what the owner changed. Monitors whose kind needs a token (VERCEL
// project IDs are unknown) are left for the admin form.

interface SeedMonitor {
  kind: MonitorKindValue;
  name: string;
  config: Record<string, unknown>;
}

interface SeedProduct {
  name: string;
  slug: string;
  notes?: string;
  monitors: SeedMonitor[];
}

const http = (name: string, url: string): SeedMonitor => ({ kind: "HTTP", name, config: { url } });
const gha = (repo: string, workflow: string): SeedMonitor => ({
  kind: "GITHUB_ACTIONS",
  name: `Deploy (${workflow})`,
  config: { repo: `ks-official-Sahan/${repo}`, workflow },
});

export const SEED_PRODUCTS: SeedProduct[] = [
  { name: "LakeViewVilla", slug: "lakeviewvilla", monitors: [http("Website", "https://lakeviewtangalle.com")] },
  { name: "Evision IT", slug: "evision-it", monitors: [http("Website", "https://evision-it.com")] },
  { name: "Green Roamer", slug: "green-roamer", monitors: [http("Website", "https://greenroamer.vercel.app")] },
  { name: "QuestSide", slug: "questside", monitors: [http("Website", "https://questside.ae")] },
  {
    name: "Valorem Admin Panel",
    slug: "valorem-admin-panel",
    monitors: [http("Website", "https://valorem.ae"), gha("ValoremAdminPanel", "prod-web-deploy.yml")],
  },
  { name: "Valorem Distress", slug: "valorem-distress", monitors: [http("Website", "https://valoremrealestate.ae"), gha("ValoremDistress", "prod-web-deploy.yml")] },
  { name: "Valorem Property Finder", slug: "valorem-property-finder", monitors: [http("Website", "https://valorempropertyfinder.com")] },
  { name: "distress", slug: "distress", monitors: [http("Website", "https://distresspropertiesindubai.com"), gha("distress", "prod-deploy.yml")] },
  {
    name: "Portfolio",
    slug: "portfolio",
    notes: "Portfolio site. sahansachintha.com is expected to be down until its DNS is moved.",
    monitors: [
      http("Vercel URL", "https://sahansachintha.vercel.app"),
      http("Custom domain", "https://sahansachintha.com"),
      { kind: "DNS", name: "A record", config: { name: "sahansachintha.com", type: "A" } },
    ],
  },
  { name: "wise-biz", slug: "wise-biz", notes: "Not deployed yet. Add Monitors once it is live.", monitors: [] },
];

export type SeedOutcome = { seeded: false; reason: "products exist" } | { seeded: true; products: number; monitors: number };

/** Creates the seed Products and Monitors, once. Idempotent: a second run finds Products and does nothing. */
export async function seedMonitoring(repo: Pick<MonitorRepo, "listProducts" | "createProduct" | "createMonitor">, now = new Date()): Promise<SeedOutcome> {
  if ((await repo.listProducts(now)).length > 0) return { seeded: false, reason: "products exist" };

  let monitors = 0;
  for (const product of SEED_PRODUCTS) {
    const created = await repo.createProduct({ name: product.name, slug: product.slug, workId: null, notes: product.notes ?? null });
    for (const monitor of product.monitors) {
      await repo.createMonitor({ productId: created.id, kind: monitor.kind, name: monitor.name, enabled: true, config: monitor.config });
      monitors++;
    }
  }
  return { seeded: true, products: SEED_PRODUCTS.length, monitors };
}
