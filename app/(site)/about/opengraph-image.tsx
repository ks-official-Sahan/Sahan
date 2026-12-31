import { ImageResponse } from "next/og";

import { PageMetadata, SiteMetadata } from "@/config/site";
import { getPageContent } from "@/lib/cms/loaders";
import { siteUrl } from "@/lib/site-url";

// The social card of this page: the same design as app/opengraph-image.tsx, with
// this page's own title and description (the CMS, Site-wide). No params and only
// cached reads, so it is prerendered.
export const alt = PageMetadata.about.title;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function Image() {
  const [origin, site] = await Promise.all([siteUrl(), getPageContent("site")]);
  const host = origin.replace("https://", "");
  const meta = site.seo.about;
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          alignItems: "flex-start",
          padding: "80px",
          backgroundColor: "#0a0a0a",
          backgroundImage: "radial-gradient(circle at 25% 15%, rgba(145,255,0,0.18), transparent 45%)",
          fontFamily: "sans-serif",
        }}
      >
        <div
          style={{
            fontSize: 32,
            color: "#91FF00",
            fontWeight: 700,
            letterSpacing: 2,
            textTransform: "uppercase",
            display: "flex",
          }}
        >
          {SiteMetadata.legalName}
        </div>
        <div
          style={{
            fontSize: 68,
            color: "#ffffff",
            fontWeight: 800,
            marginTop: 24,
            lineHeight: 1.15,
            display: "flex",
          }}
        >
          {meta.title}
        </div>
        <div
          style={{
            fontSize: 28,
            color: "#a0a0a0",
            marginTop: 28,
            display: "flex",
            maxWidth: "85%",
          }}
        >
          {meta.description}
        </div>
        <div
          style={{
            fontSize: 26,
            color: "#91FF00",
            marginTop: 60,
            display: "flex",
          }}
        >
          {host}/about
        </div>
      </div>
    ),
    { ...size }
  );
}
