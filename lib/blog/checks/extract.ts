import "server-only";

import sanitizeHtml from "sanitize-html";

import type { CheckablePost } from "@sahan-sac/blog-kit/checks";

export interface PostFields {
  title: string;
  excerpt: string;
  /** Editor HTML, as typed: the published copy has already lost its images without a description. */
  content: string;
  coverMediaId: string;
  coverAlt: string;
  seoTitle: string;
  seoDescription: string;
}

/** A post as saved, with the public fields that only the private source check reads. */
export interface SavedPostFields extends PostFields {
  id: string;
  slug: string;
  category: string;
  tags: string[];
}

const BLOCK_END = /<(?:\/(?:p|div|li|h[1-6]|blockquote|pre|tr|td|th|figcaption|summary)|br\s*\/?)>/gi;

/** Plain text with a line per block, so a key wrapped over lines stays readable to the rules. */
function plainText(html: string): string {
  return sanitizeHtml(html.replace(BLOCK_END, "$&\n"), { allowedTags: [], allowedAttributes: {} })
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&");
}

export function toCheckablePost(fields: PostFields): CheckablePost {
  const links: CheckablePost["links"] = [];
  const images: CheckablePost["images"] = [];
  // Used as a parser only: the output is dropped.
  sanitizeHtml(fields.content, {
    allowedTags: ["a", "img"],
    allowedAttributes: false,
    transformTags: {
      a: (tagName, attribs) => {
        if (attribs.href) links.push({ href: attribs.href });
        return { tagName, attribs };
      },
      img: (tagName, attribs) => {
        images.push({ src: attribs.src ?? "", alt: attribs.alt ?? "" });
        return { tagName, attribs };
      },
    },
  });
  return {
    texts: {
      title: fields.title,
      content: plainText(fields.content),
      excerpt: fields.excerpt,
      coverAlt: fields.coverMediaId ? fields.coverAlt : "",
      seoTitle: fields.seoTitle,
      seoDescription: fields.seoDescription,
    },
    links,
    images,
    hasCover: Boolean(fields.coverMediaId),
  };
}
