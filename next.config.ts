import type { NextConfig } from "next";

import { SECURITY_HEADERS } from "./lib/security/headers";
import { deliveryPatterns, storageAccountsFromEnv } from "./packages/media-kit/src/accounts";
import { buildPublicCsp } from "./lib/security/public-csp";
import { DEVICE_WIDTHS, DIRS, SITE_ASSETS, photoUrl, trackUrl } from "./lib/image-loader.mjs";

const dev = process.env.NODE_ENV !== "production";

const nextConfig: NextConfig = {
  typescript: {
    // Next drops errors in test files, so a build does not spend time on them. CI's `tsc` checks every file.
    tsconfigPath: dev ? "tsconfig.json" : "tsconfig.build.json",
    // The slowest step of a Vercel build. CI type checks the same commit of a pull request,
    // and the production build still checks, so a type error cannot go live.
    ignoreBuildErrors: process.env.VERCEL_ENV === "preview",
  },
  // The Docker image sets NEXT_OUTPUT=standalone: a self-contained server.js
  // with only the traced node_modules. Vercel builds leave it unset.
  ...(process.env.NEXT_OUTPUT === "standalone" ? { output: "standalone" as const } : {}),
  // Version-skew protection for rolling container deploys (assets carry
  // ?dpl=<id>). Vercel sets its own when skew protection is on.
  ...(process.env.NEXT_DEPLOYMENT_ID ? { deploymentId: process.env.NEXT_DEPLOYMENT_ID } : {}),
  // Cache Components: pages are dynamic unless cached with "use cache";
  // cacheLife/cacheTag replace the revalidate segment config and
  // unstable_cache (lib/cache/cached.ts).
  cacheComponents: true,
  // Off globally on purpose. With it on, Next serves an App Shell for a slug
  // it has not prerendered, so /updates/[slug] and /works/[slug] answer 200
  // before notFound() runs (a soft 404) and /works/[slug] fails its prerender:
  // 10 e2e failures. Routes opt in one by one with `export const prefetch =
  // "partial"` instead; the admin does, in app/admin/layout.tsx
  // (node_modules/next/dist/docs/app/guides/adopting-partial-prefetching.md, "Adopting incrementally").
  partialPrefetching: false,
  // No per-instance cache memory in production. It learns about a tag purge only
  // on the instance that ran it, so another instance could rebuild a page from
  // its old copy and keep that for a whole day. Fills read Redis instead
  // (lib/cache/cached.ts), which every instance checks for purges.
  cacheMaxMemorySize: 0,
  poweredByHeader: false,
  // Gzip in `next start` only. In dev it buys nothing on localhost, and its
  // per-response gzip stream is what raises MaxListenersExceededWarning [Gzip]
  // on long streamed pages. Vercel compresses at the edge either way.
  compress: !dev,
  async headers() {
    // Static headers for every route, plus a baseline CSP for everything
    // except /admin and /api/admin: those get their own per-request nonce
    // CSP from proxy.ts, so this entry excludes them by source pattern —
    // sending both would put two conflicting Content-Security-Policy headers
    // on the same admin response.
    return [
      { source: "/:path*", headers: SECURITY_HEADERS.map((header) => ({ ...header })) },
      {
        source: "/((?!admin(?:/|$)|api/admin(?:/|$)).*)",
        headers: [{ key: "Content-Security-Policy", value: buildPublicCsp({ dev }) }],
      },
      // Agent discovery on the home page (RFC 8288, RFC 9727 section 3).
      {
        source: "/",
        headers: [
          {
            key: "Link",
            value: '</.well-known/api-catalog>; rel="api-catalog", </openapi.json>; rel="service-desc"; type="application/vnd.oai.openapi+json", </llms.txt>; rel="describedby"; type="text/plain"',
          },
        ],
      },
      // A Feedback invite's path is a secret: other sites get the origin at most, and no cache or index keeps it.
      {
        source: "/f/:path*",
        headers: [
          { key: "Referrer-Policy", value: "strict-origin" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
          { key: "Cache-Control", value: "private, no-store" },
        ],
      },
      // Agents fetch the catalog cross-origin.
      { source: "/.well-known/api-catalog", headers: [{ key: "Access-Control-Allow-Origin", value: "*" }] },
      // Admin pages and admin APIs: strictly private, no-store, no-cache so proxies and browsers never retain sensitive data
      {
        source: "/admin/:path*",
        headers: [
          { key: "Cache-Control", value: "private, no-cache, no-store, max-age=0, must-revalidate" },
          { key: "Pragma", value: "no-cache" },
        ],
      },
      {
        source: "/api/admin/:path*",
        headers: [
          { key: "Cache-Control", value: "private, no-cache, no-store, max-age=0, must-revalidate" },
          { key: "Pragma", value: "no-cache" },
        ],
      },
      // Skill logos (CSS-mask sources) are requested on every page that lists
      // skills; the names are not content-hashed, so cache for a day and serve
      // stale while revalidating rather than marking them immutable.
      {
        source: "/icons/skills/:file*",
        headers: [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" }],
      },
    ];
  },
  // The photos and the music were files here once: old posts, database rows and links from
  // other sites still name those addresses. Temporary, so browsers do not keep them for good.
  async redirects() {
    return [
      {
        source: `/:dir(${DIRS.join("|")})/:name.:ext(webp|png|jpg|jpeg)`,
        destination: photoUrl(`${SITE_ASSETS}image/upload/v1/site/:dir/:name`, 1920),
        permanent: false,
      },
      { source: "/aud/:name.mp3", destination: trackUrl("/aud/:name.mp3"), permanent: false },
    ];
  },
  images: {
    // Vercel's resizer is metered: the site's photos are on Cloudinary, which resizes
    // them by address (lib/image-loader.mjs, scripts/upload-assets.mjs).
    loader: "custom",
    loaderFile: "./lib/image-loader.mjs",
    deviceSizes: DEVICE_WIDTHS,
    imageSizes: [128, 256],
    qualities: [70, 75, 80, 85, 90, 95],
    remotePatterns: [
      {
        protocol: "https",
        hostname: "avatars.githubusercontent.com",
        port: "",
        pathname: "/**",
      },
      {
        protocol: "https",
        hostname: "raw.githubusercontent.com",
        port: "",
        pathname: "/**",
      },
      // Only this site's own media accounts: each Cloudinary cloud's path and
      // each bucket's public base. A "**" fallback would let the optimizer
      // fetch from anyone's account on a shared host.
      ...deliveryPatterns(storageAccountsFromEnv(process.env).accounts).map((pattern) => ({
        protocol: "https" as const,
        ...pattern,
      })),
    ],
  },
  experimental: {
    optimizePackageImports: [
      "@mantine/core",
      "@mantine/hooks",
      "@tabler/icons-react",
      "lucide-react",
    ],
  },
  reactStrictMode: true,
};

export default nextConfig;
