import Link from "next/link";
import type { ReactNode } from "react";

import { cloudinaryImageUrl, cloudinarySrcSet } from "@sahan-sac/media-kit/delivery";

import { HomeContainer } from "@/components/home/HomeSection";
import Photo from "@/components/site/Photo";
import { Site, SiteMetadata } from "@/config/site";
import type { BlogPostSummary, BlogPostView } from "@/lib/blog/queries";
import { extractToc, renderPostContent } from "@/lib/blog/render";

import TocSpy from "./TocSpy";

// One post as an article: the public /updates/[slug] page and the signed
// preview (/preview/post/[id]) render the same markup, so a preview cannot
// drift from what readers will see.

/** An edit counts as an update worth showing only when it lands a day or more after publishing. */
const UPDATE_THRESHOLD_MS = 24 * 60 * 60 * 1000;

/** Cover widths for srcset: phone, phone at 2x, and the 720px column at 2x. */
const COVER_WIDTHS = [480, 960, 1440] as const;

const dayFormat = new Intl.DateTimeFormat("en-US", { day: "numeric", month: "long", year: "numeric" });

function wasUpdated(post: BlogPostView): boolean {
  if (!post.publishedAt || !post.updatedAt) return false;
  return new Date(post.updatedAt).getTime() - new Date(post.publishedAt).getTime() >= UPDATE_THRESHOLD_MS;
}

export default function PostArticle({ post, related, banner }: { post: BlogPostView; related: BlogPostSummary[]; banner?: ReactNode }) {
  const author = post.authorName || SiteMetadata.author;
  // contentHtml is sanitized on save and again by the loader; this only adds
  // chart SVGs and table scroll regions (lib/blog/render.ts).
  const bodyHtml = renderPostContent(post.contentHtml);
  const toc = extractToc(bodyHtml);
  // One list, shown twice: a closed disclosure in the column on small screens,
  // a sticky rail beside it on wide ones. Only one is displayed at a time.
  const tocList =
    toc.length >= 3 ? (
      <ol data-toc className="space-y-0.5">
        {toc.map((item) => (
          <li key={item.id} className={item.level === 3 ? "pl-4" : undefined}>
            <a
              href={`#${item.id}`}
              className={`flex min-h-9 items-center border-l-2 border-transparent py-1 pl-3 leading-snug hover:text-foreground hover:underline aria-[current]:border-bICON aria-[current]:font-semibold aria-[current]:text-bICON ${item.level === 3 ? "text-secondaryT" : ""}`}
            >
              {item.text}
            </a>
          </li>
        ))}
      </ol>
    ) : null;

  return (
    <article aria-labelledby="post-title" className="w-full pb-16 pt-[clamp(6.5rem,12vw,9rem)]">
      {/* Reading progress: CSS scroll timeline only, so it costs no script and is absent where unsupported. */}
      <div aria-hidden="true" className="read-progress" />
      {tocList ? <TocSpy ids={toc.map((item) => item.id)} /> : null}
      <HomeContainer>
        <div className="mx-auto max-w-[72ch] s1280:grid s1280:max-w-[70rem] s1280:grid-cols-[minmax(0,72ch)_16rem] s1280:justify-between s1280:gap-12">
        <div className="min-w-0">
          {banner}
          <nav aria-label="Breadcrumb" className="text-sm text-secondaryT">
            <ol className="flex flex-wrap items-center gap-1.5">
              <li>
                <Link href="/" className="inline-flex min-h-11 items-center hover:text-foreground hover:underline">
                  Home
                </Link>
              </li>
              <li aria-hidden="true">/</li>
              <li>
                <Link href="/updates" className="inline-flex min-h-11 items-center hover:text-foreground hover:underline">
                  Updates
                </Link>
              </li>
            </ol>
          </nav>

          <div className="mt-4 flex flex-wrap items-center gap-3 text-sm">
            <span className="rounded-full bg-bICON_FADE px-3 py-1 text-xs font-semibold text-bICON">
              {post.topic}
            </span>
            <span className="text-secondaryT">{post.readMinutes} min read</span>
          </div>

          <h1
            id="post-title"
            className="mt-4 text-balance text-[length:clamp(2rem,1.1rem+3.6vw,3.25rem)] font-semibold leading-[1.08] tracking-[-0.02em]"
          >
            {post.title}
          </h1>

          <div className="mt-6 flex items-center gap-3 text-sm text-secondaryT">
            {author === SiteMetadata.author || author === Site.author ? (
              <Photo src="/me/sahan-mark.webp" alt="" width={40} height={40} sizes="40px" className="portrait-ground size-10 rounded-full object-cover" />
            ) : null}
            <p>
              <span className="block font-semibold text-foreground">{author}</span>
            {post.publishedAt ? (
              <>
                <time dateTime={post.publishedAt}>{dayFormat.format(new Date(post.publishedAt))}</time>
              </>
            ) : post.date ? (
              <>{post.date}</>
            ) : null}
            {wasUpdated(post) ? (
              <>
                {" · Updated "}
                <time dateTime={post.updatedAt!}>{dayFormat.format(new Date(post.updatedAt!))}</time>
              </>
            ) : null}
            </p>
          </div>

          {post.coverUrl && post.coverWidth && post.coverHeight ? (
            <Photo
              src={post.coverUrl}
              // The column is 720px wide. 640 makes a 2x screen take the 1280 copy, not the 1920 one.
              sizes="(min-width: 800px) 640px, 100vw"
              alt={post.coverAlt || ""}
              width={post.coverWidth}
              height={post.coverHeight}
              // The cover is this page's largest paint: fetch it first, never lazily.
              preload
              fetchPriority="high"
              className="mt-8 h-auto w-full rounded-[20px] border border-bBORDERFADE object-cover"
            />
          ) : post.coverUrl ? (
            // Size unknown, which next/image needs.
            // eslint-disable-next-line @next/next/no-img-element -- remote Cloudinary or LOCAL asset, not build-time optimized here
            <img
              src={cloudinaryImageUrl(post.coverUrl, { width: 1440 })}
              srcSet={cloudinarySrcSet(post.coverUrl, COVER_WIDTHS)}
              // The article column is at most 72ch (~720px) wide.
              sizes="(min-width: 800px) 720px, 100vw"
              alt={post.coverAlt || ""}
              width={post.coverWidth}
              height={post.coverHeight}
              // The cover is this page's largest paint: fetch it first, never lazily.
              fetchPriority="high"
              decoding="async"
              className="mt-8 h-auto w-full rounded-[20px] border border-bBORDERFADE object-cover"
            />
          ) : null}

          {tocList ? (
            <details className="surface mt-8 rounded-[20px] bg-bCARD text-sm s1280:hidden">
              <summary className="flex min-h-12 cursor-pointer items-center justify-between gap-3 px-5 font-semibold">
                On this page
                <span className="text-xs font-medium tabular-nums text-secondaryT">{toc.length} {toc.length === 1 ? "section" : "sections"}</span>
              </summary>
              <nav aria-label="On this page" className="px-5 pb-4">
                {tocList}
              </nav>
            </details>
          ) : null}

          <div
            className="post-content mt-8 text-[15px] s768:text-[17px]"
            dangerouslySetInnerHTML={{ __html: bodyHtml }}
          />

          {post.tags.length > 0 ? (
            <ul className="mt-8 flex flex-wrap gap-2" aria-label="Tags">
              {post.tags.map((tag) => (
                <li
                  key={tag}
                  className="rounded-full border border-bBORDERFADE bg-bCHIP px-3 py-1 text-xs font-medium"
                >
                  {tag}
                </li>
              ))}
            </ul>
          ) : null}

          {related.length > 0 ? (
            <section aria-labelledby="related-title" className="mt-16">
              <h2 id="related-title" className="text-xl font-semibold">
                Related updates
              </h2>
              <ul className="mt-5 grid gap-3 s640:grid-cols-2">
                {related.map((item) => (
                  <li key={item.slug} className="min-w-0 s640:only:col-span-2">
                    <Link href={`/updates/${item.slug}`} className="press surface group block h-full rounded-2xl bg-bCARD p-5 [overflow-wrap:anywhere]">
                      <span className="mb-2 block text-xs font-medium text-secondaryT">
                        {item.topic} · {item.readMinutes} min read
                      </span>
                      <span className="font-semibold group-hover:underline">{item.title}</span>
                      <span className="mt-1.5 line-clamp-2 block text-sm leading-relaxed text-secondaryT">{item.excerpt}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          <p className="mt-12">
            <Link href="/updates" className="btn btn-quiet btn-sm">
              All updates
            </Link>
          </p>
        </div>
        {tocList ? (
          <aside className="hidden s1280:block">
            <nav aria-label="On this page" className="no-scrollbar sticky top-28 max-h-[calc(100dvh-13rem)] overflow-y-auto pb-10 text-sm [mask-image:linear-gradient(to_bottom,#000_calc(100%-2.5rem),transparent)]">
              <p className="mb-3 text-xs font-semibold uppercase tracking-[0.08em] text-secondaryT">On this page</p>
              {tocList}
            </nav>
          </aside>
        ) : null}
        </div>
      </HomeContainer>
    </article>
  );
}
