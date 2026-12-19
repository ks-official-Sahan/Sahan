import { siteUrl } from "@/lib/site-url";

// RFC 9727 API catalog: points agents at the public content API
// (docs/headless-api.md), its OpenAPI description and its health check.
export async function GET() {
  const origin = await siteUrl();
  const linkset = {
    linkset: [
      {
        anchor: `${origin}/api/content/v1`,
        "service-desc": [{ href: `${origin}/openapi.json`, type: "application/vnd.oai.openapi+json;version=3.1" }],
        "service-doc": [{ href: "https://github.com/ks-official-sahan/Sahan/blob/master/docs/headless-api.md", type: "text/html" }],
        status: [{ href: `${origin}/api/health`, type: "application/json" }],
      },
    ],
  };
  return new Response(JSON.stringify(linkset), {
    headers: { "Content-Type": 'application/linkset+json; profile="https://www.rfc-editor.org/info/rfc9727"' },
  });
}
