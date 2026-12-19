import { cn } from "@/lib/utils";

// Initials until a photo is set. The name next to it carries the meaning, so the image is decorative.
export default function FeedbackAvatar({ name, url, className }: { name: string; url: string | null; className?: string }) {
  const initials =
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? "")
      .join("") || "?";

  return (
    <span className={cn("inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-border bg-muted text-xs font-semibold text-muted-foreground", className)}>
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element -- admin avatar from the Cloudinary account, already sized server-side
        <img src={url} alt="" width={40} height={40} loading="lazy" className="size-full object-cover" />
      ) : (
        <span aria-hidden="true">{initials}</span>
      )}
    </span>
  );
}
