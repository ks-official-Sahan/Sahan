import Icon, { type IconSpec } from "@/components/icons/Icon";
import type { MediaKind } from "@/lib/data/media";
import { KIND_LABEL } from "@/lib/media/library-params";
import { cn } from "@/lib/utils";

const ICONS: Record<Exclude<MediaKind, "IMAGE">, IconSpec> = {
  VIDEO: { lucideIconName: "Video" },
  AUDIO: { lucideIconName: "Music" },
  DOCUMENT: { name: "file-description" },
};

/** Stands in for the picture of a file that has none. `small` is the icon alone, beside text that names the kind. */
export default function FileTile({ kind, small = false, className }: { kind: Exclude<MediaKind, "IMAGE">; small?: boolean; className?: string }) {
  if (small) {
    return (
      <span className={cn("grid place-items-center bg-muted text-muted-foreground", className)}>
        <Icon {...ICONS[kind]} className="size-5" />
      </span>
    );
  }
  return (
    <span className={cn("admin-dots flex flex-col items-center justify-center gap-2 text-muted-foreground", className)}>
      <span className="grid size-12 place-items-center rounded-full border border-border bg-card">
        <Icon {...ICONS[kind]} className="size-5" />
      </span>
      <span className="text-xs font-semibold">{KIND_LABEL[kind]}</span>
    </span>
  );
}
