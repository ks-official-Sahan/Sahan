import { strict as assert } from "node:assert";
import { test } from "node:test";

import { DEFAULT_SITE_URLS } from "./active-url";
import { shouldRedirectHost, type HostRedirectInput } from "./host-redirect";

const base: HostRedirectInput = {
  method: "GET",
  pathname: "/works",
  host: "dev.example-client.com",
  siteOrigins: DEFAULT_SITE_URLS,
  deploymentHosts: ["sahan-abc123-team.vercel.app", undefined],
  production: true,
};

test("redirects page requests on a host that is not the site's own", () => {
  assert.equal(shouldRedirectHost(base), true);
  assert.equal(shouldRedirectHost({ ...base, method: "HEAD", host: "Sahan-Ruddy.vercel.app" }), true);
});

test("never redirects the site's own domains, the deployment's hosts or localhost", () => {
  for (const origin of DEFAULT_SITE_URLS) assert.equal(shouldRedirectHost({ ...base, host: new URL(origin).hostname }), false, origin);
  assert.equal(shouldRedirectHost({ ...base, host: "SAHANSAC.vercel.app" }), false);
  assert.equal(shouldRedirectHost({ ...base, host: "sahan-abc123-team.vercel.app" }), false);
  assert.equal(shouldRedirectHost({ ...base, host: "localhost" }), false);
  assert.equal(shouldRedirectHost({ ...base, host: "" }), false);
});

test("never redirects outside production, unsafe methods or /api", () => {
  assert.equal(shouldRedirectHost({ ...base, production: false }), false);
  assert.equal(shouldRedirectHost({ ...base, method: "POST" }), false);
  assert.equal(shouldRedirectHost({ ...base, pathname: "/api/cron/backup" }), false);
  assert.equal(shouldRedirectHost({ ...base, pathname: "/api" }), false);
  assert.equal(shouldRedirectHost({ ...base, pathname: "/apiary" }), true);
});
