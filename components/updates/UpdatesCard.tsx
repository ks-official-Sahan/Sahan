import Link from "next/link";
import React from "react";

import Icon from "@/components/icons/Icon";

// Ambient `UpdatesCardProps` comes from types/updates.d.ts.
const UpdatesCard = ({ id, slug, title, date, content, topic, tags }: UpdatesCardProps) => (
  <article
    aria-labelledby={`update-${id}`}
    className="surface lift group relative flex flex-col gap-4 rounded-[20px] bg-bCARD p-6 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-bICON s640:p-8"
  >
    <div className="flex flex-wrap items-center justify-between gap-3">
      <span className="rounded-full bg-bICON_FADE px-3 py-1 text-xs font-semibold text-bICON">
        {topic}
      </span>
      <span className="text-sm tabular-nums text-secondaryT">{date}</span>
    </div>

    <div>
      <h3
        id={`update-${id}`}
        className="text-balance text-xl font-semibold leading-snug [overflow-wrap:anywhere] s768:text-2xl"
      >
        {/* The link covers the whole card, so the card is one large target. */}
        <Link href={`/updates/${slug}`} className="focus-visible:outline-none after:absolute after:inset-0 after:rounded-[20px]">
          {title}
        </Link>
      </h3>
      <p className="mt-3 line-clamp-3 max-w-[70ch] text-[15px] leading-relaxed text-secondaryT s768:text-base">
        {content}
      </p>
    </div>

    <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      {tags.length > 0 ? (
        <ul className="flex flex-wrap gap-2" aria-label="Tags">
          {tags.map((tag) => (
            <li key={tag} className="rounded-full bg-foreground/[0.06] px-3 py-1 text-xs font-medium text-secondaryT">
              {tag}
            </li>
          ))}
        </ul>
      ) : (
        <span />
      )}
      <span aria-hidden="true" className="inline-flex items-center gap-1.5 text-sm font-semibold text-bICON">
        Read
        <Icon name="arrow-up-right" className="size-4 rotate-45 transition-transform duration-200 group-hover:translate-x-0.5 motion-reduce:transition-none" />
      </span>
    </div>
  </article>
);

export default UpdatesCard;
