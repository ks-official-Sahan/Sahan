import { Identity, Site, SiteMetadata } from "@/config/site";
import { assetUrl } from "@/lib/image-loader.mjs";
import { jsonLdHtml } from "@/lib/seo/json-ld";

const JsonLd = ({ origin }: { origin?: string }) => {
  if (!origin) return null;
  const personJsonLd = {
    "@context": "https://schema.org",
    "@type": "Person",
    "@id": SiteMetadata.personId,
    name: SiteMetadata.legalName,
    givenName: Identity.givenName,
    additionalName: Identity.additionalName,
    familyName: Identity.familyName,
    alternateName: [...Identity.aliases],
    url: origin,
    image: { "@type": "ImageObject", url: assetUrl("/me/sahan-card.jpg"), caption: SiteMetadata.legalName },
    jobTitle: Site.myRole,
    description: SiteMetadata.description,
    // Tells this Sahan Sachintha apart from the others who share the name.
    disambiguatingDescription: `${Site.myRole} from ${Identity.locationLine}, working remotely at ${Site.org}. GitHub ${SiteMetadata.githubUsername}, npm @sahan-sac.`,
    nationality: { "@type": "Country", name: "Sri Lanka" },
    homeLocation: {
      "@type": "Place",
      name: `${Identity.locality}, Sri Lanka`,
      address: {
        "@type": "PostalAddress",
        addressLocality: Identity.locality,
        addressRegion: Identity.region,
        addressCountry: Identity.country,
      },
    },
    address: {
      "@type": "PostalAddress",
      addressLocality: Identity.locality,
      addressRegion: Identity.region,
      addressCountry: Identity.country,
    },
    worksFor: {
      "@type": "Organization",
      name: Site.org,
      url: Site.orgUrl,
    },
    alumniOf: [
      { "@type": "CollegeOrUniversity", name: Identity.education.name },
      { "@type": "EducationalOrganization", name: Identity.education.via },
    ],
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
    sameAs: [...Identity.profiles],
    subjectOf: Identity.developerPages.map((url) => ({ "@type": "ProfilePage", url })),
  };

  const websiteJsonLd = {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: SiteMetadata.ogSiteName,
    alternateName: ["Sahan Sac", "Sahan Sachintha portfolio"],
    url: origin,
    description: SiteMetadata.description,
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
