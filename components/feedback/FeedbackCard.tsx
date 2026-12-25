import Photo from "@/components/site/Photo";
import type { PublicFeedback } from "@/lib/data/feedback";
import { cn } from "@/lib/utils";

/** Up to two initials, for writers who sent no photo. */
export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const letters = parts.length > 1 ? [parts[0], parts[parts.length - 1]] : parts;
  return letters.map((part) => [...part][0]?.toUpperCase() ?? "").join("") || "?";
}

export const FeedbackAvatar = ({ name, url, className }: { name: string; url: string | null; className?: string }) =>
  url ? (
    <Photo src={url} alt="" width={48} height={48} sizes="48px" className={cn("size-12 shrink-0 rounded-full object-cover", className)} />
  ) : (
    <span aria-hidden="true" className={cn("grid size-12 shrink-0 place-items-center rounded-full bg-bICON_FADE text-sm font-semibold text-bICON", className)}>
      {initialsOf(name)}
    </span>
  );

/** Five stars, read as one phrase by screen readers. A span, because it also sits inside a paragraph. */
export const Rating = ({ value }: { value: number }) => (
  <span role="img" className="flex gap-0.5 text-bICON" aria-label={`Rated ${value} out of 5`}>
    {[1, 2, 3, 4, 5].map((star) => (
      <svg key={star} aria-hidden="true" viewBox="0 0 20 20" className={cn("size-4", star > value && "opacity-25")} fill="currentColor">
        <path d="M10 1.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L10 14.9l-5.2 2.7 1-5.8L1.5 7.7l5.9-.9L10 1.5z" />
      </svg>
    ))}
  </span>
);

// Plain text only: a writer's words are never rendered as HTML. `large` is the
// single-entry layout, where one quote carries the whole section.
const FeedbackCard = ({ item, className, large = false }: { item: PublicFeedback; className?: string; large?: boolean }) => (
  <figure className={cn("relative flex h-full flex-col gap-5 rounded-[20px] border border-bBORDERFADE bg-bCARD p-6 s640:p-7", large && "s640:gap-6 lg:p-9", className)}>
    {large && (
      <span aria-hidden="true" className="pointer-events-none absolute right-6 top-2 select-none font-serif text-[7rem] leading-none text-bICON opacity-15 s640:right-8">
        &ldquo;
      </span>
    )}
    {item.rating ? <Rating value={item.rating} /> : null}
    <blockquote className={cn("flex-1 whitespace-pre-line text-pretty text-[15px] leading-relaxed s640:text-base", large && "text-[length:clamp(1.05rem,0.95rem+0.5vw,1.35rem)] s640:text-[length:clamp(1.05rem,0.95rem+0.5vw,1.35rem)]")}>
      <p>{item.message}</p>
    </blockquote>
    <figcaption className="flex items-center gap-3 border-t border-bBORDERFADE pt-5">
      <FeedbackAvatar name={item.name} url={item.avatarUrl} />
      <span className="min-w-0">
        <span className="block truncate font-semibold">{item.name}</span>
        {item.roleLine || item.serviceName ? (
          <span className="block truncate text-sm opacity-70">{[item.roleLine, item.serviceName].filter(Boolean).join(" · ")}</span>
        ) : null}
      </span>
    </figcaption>
  </figure>
);

export default FeedbackCard;
