import { test, describe } from "node:test";
import { strict as assert } from "node:assert";

import { parseMonitorConfig } from "./config";
import { SEED_PRODUCTS, seedMonitoring } from "./seed";

describe("monitoring seed", () => {
  test("every seeded config passes its kind's schema", () => {
    for (const product of SEED_PRODUCTS) {
      for (const monitor of product.monitors) {
        const parsed = parseMonitorConfig(monitor.kind, monitor.config);
        assert.ok(parsed.ok, `${product.slug}/${monitor.name}: ${parsed.ok ? "" : parsed.error}`);
      }
    }
  });

  test("seeds once; a second run with Products present changes nothing", async () => {
    const products: string[] = [];
    const repo = {
      async listProducts() {
        return products.map((id) => ({ id }));
      },
      async createProduct(data: { name: string }) {
        products.push(data.name);
        return { id: data.name };
      },
      async createMonitor() {
        return {};
      },
    } as unknown as Parameters<typeof seedMonitoring>[0];

    const first = await seedMonitoring(repo);
    assert.equal(first.seeded, true);
    assert.equal(products.length, SEED_PRODUCTS.length);
    const second = await seedMonitoring(repo);
    assert.deepEqual(second, { seeded: false, reason: "products exist" });
    assert.equal(products.length, SEED_PRODUCTS.length);
  });
});
