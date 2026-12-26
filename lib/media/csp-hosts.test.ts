import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { buildCsp } from "@sahan-sac/auth-kit/security";

import { adminHosts, panelHosts, parseMediaHosts } from "./csp-hosts";

const row = (provider: string, settings: Record<string, string>, readOnly = false) => ({ id: "a", provider, settings, readOnly });
const S3 = { region: "eu-west-1", bucket: "media", publicUrl: "https://cdn.example.com:8443/files" };

test("each panel account gives its public host and its upload origin, from the settings alone", () => {
  assert.deepEqual(panelHosts([row("cloudinary", { cloudName: "demo" }), row("r2", { accountId: "a".repeat(32), bucket: "media", publicUrl: "https://pub.example.com" }), row("s3", S3)]), {
    delivery: ["https://res.cloudinary.com", "https://pub.example.com", "https://cdn.example.com:8443"],
    upload: ["https://api.cloudinary.com", `https://${"a".repeat(32)}.r2.cloudflarestorage.com`, "https://media.s3.eu-west-1.amazonaws.com"],
  });
});

test("a read-only account serves files but takes no uploads; a damaged one gives nothing", () => {
  assert.deepEqual(panelHosts([row("s3", S3, true)]).upload, []);
  assert.deepEqual(panelHosts([row("s3", {}), row("other", S3), row("s3", null as unknown as Record<string, string>)]), { delivery: [], upload: [] });
});

test("a host that would widen the policy is never copied, and a copy that holds one is not used", () => {
  assert.deepEqual(panelHosts([row("s3", { ...S3, publicUrl: "https://*.example.com", endpoint: "https://*" })]), { delivery: [], upload: [] });
  const good = { delivery: ["https://cdn.example.com"], upload: [] };
  assert.deepEqual(parseMediaHosts(good), good);
  for (const host of ["https:", "https://*", "http://a.example", "https://a.example; script-src *", "https://a.example/path", "*", "'unsafe-inline'", 1]) {
    assert.equal(parseMediaHosts({ ...good, delivery: [host] }), null, String(host));
  }
  for (const raw of [null, undefined, "x", [], {}, { delivery: [] }, { delivery: Array(5000).fill("https://a.example"), upload: [] }]) assert.equal(parseMediaHosts(raw), null);
});

test("the panel's hosts are added to the environment's, which stand alone when there is no copy", () => {
  const environment = { imgHosts: ["https://res.cloudinary.com"], connectHosts: ["https://api.cloudinary.com"] };
  assert.deepEqual(adminHosts(environment, null), { imgHosts: environment.imgHosts, mediaHosts: environment.imgHosts, connectHosts: environment.connectHosts });
  const hosts = adminHosts(environment, { delivery: ["https://res.cloudinary.com", "https://cdn.example.com"], upload: ["https://up.example.com"] });
  assert.deepEqual(hosts, {
    imgHosts: ["https://res.cloudinary.com", "https://cdn.example.com"],
    mediaHosts: ["https://res.cloudinary.com", "https://cdn.example.com"],
    connectHosts: ["https://api.cloudinary.com", "https://up.example.com"],
  });
  const csp = buildCsp({ nonce: "n", dev: false, ...hosts });
  assert.match(csp, /img-src [^;]*https:\/\/cdn\.example\.com/);
  assert.match(csp, /connect-src [^;]*https:\/\/up\.example\.com/);
});

test("every admin page's policy comes from the shared copy", () => {
  const proxy = readFileSync(new URL("../../proxy.ts", import.meta.url), "utf8");
  assert.equal(proxy.match(/readKvSetting\("media\.hosts"\)/g)?.length, 1);
  assert.equal(proxy.match(/return withCsp\(request\)/g), null, "every caller passes the hosts");
});
