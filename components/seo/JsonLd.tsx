import { Identity, SiteMetadata } from "@/config/site";
import type { PageContent } from "@/lib/cms/registry";
import { assetUrl } from "@/lib/image-loader.mjs";
import { jsonLdHtml } from "@/lib/seo/json-ld";

const JsonLd = ({ origin, site }: { origin?: string; site: PageContent<"site"> }) => {
  if (!origin) return null;
  const { identity, profiles } = site;
  const { description } = site.seo.home;
  const personJsonLd = {
    "@context": "https://schema.org",
    "@type": "Person",
    "@id": SiteMetadata.personId,
    name: SiteMetadata.legalName,
    givenName: Identity.givenName,
    additionalName: Identity.additionalName,
    familyName: Identity.familyName,
    alternateName: profiles.aliases,
    url: origin,
    image: { "@type": "ImageObject", url: assetUrl("/me/sahan-card.jpg"), caption: SiteMetadata.legalName },
    jobTitle: identity.role,
    description,
    // Tells this Sahan Sachintha apart from the others who share the name.
    disambiguatingDescription: `${identity.role} from ${identity.locationLine}, working remotely at ${identity.org}. GitHub ${SiteMetadata.githubUsername}, npm @sahan-sac.`,
    nationality: { "@type": "Country", name: "Sri Lanka" },
    homeLocation: {
      "@type": "Place",
      name: `${identity.locality}, Sri Lanka`,
      address: {
        "@type": "PostalAddress",
        addressLocality: identity.locality,
        addressRegion: identity.region,
        addressCountry: Identity.country,
      },
    },
    address: {
      "@type": "PostalAddress",
      addressLocality: identity.locality,
      addressRegion: identity.region,
      addressCountry: Identity.country,
    },
    worksFor: {
      "@type": "Organization",
      name: identity.org,
      url: identity.orgUrl,
    },
    alumniOf: { "@type": "CollegeOrUniversity", name: identity.education.school },
    knowsAbout: [
      "Full-stack web development",
      "Mobile app development",
      "Next.js",
      "React",
      "TypeScript",
      "React Native",
      "Expo",
      "Node.js",
      "NestJS",
      "PostgreSQL",
      "Prisma",
      "Real estate websites",
      "Hospitality booking websites",
    ],
    sameAs: profiles.accounts.map((account) => account.href),
    subjectOf: Identity.developerPages.map((url) => ({ "@type": "ProfilePage", url })),
  };

  const websiteJsonLd = {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: SiteMetadata.ogSiteName,
    alternateName: ["Sahan Sac", "Sahan Sachintha portfolio"],
    url: origin,
    description,
    inLanguage: "en",
    author: {
      "@type": "Person",
      "@id": SiteMetadata.personId,
      name: SiteMetadata.legalName,
      url: origin,
    },
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLdHtml(personJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLdHtml(websiteJsonLd) }}
      />
    </>
  );
};

export default JsonLd;
