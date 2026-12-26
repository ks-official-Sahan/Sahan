import type { ReactNode } from "react";

import Icon from "@/components/icons/Icon";
import { cn } from "@/lib/utils";

const TONES = {
  danger: { box: "border-destructive/40 bg-destructive/10", mark: "text-destructive", icon: <Icon lucideIconName="AlertCircle" className="size-4" /> },
  warning: { box: "border-warning/40 bg-warning/10", mark: "text-warning", icon: <Icon name="triangle-alert" className="size-4" /> },
} as const;

/**
 * One message that needs a look, set off from the content around it: icon and
 * tint carry the tone, the text stays ink so it reads at full contrast.
 * `alert` announces it; leave it off for a standing fact.
 */
export default function Notice({ tone, title, alert = false, className, children }: { tone: keyof typeof TONES; title?: ReactNode; alert?: boolean; className?: string; children?: ReactNode }) {
  const look = TONES[tone];
  return (
    <div role={alert ? "alert" : undefined} className={cn("flex items-start gap-3 rounded-2xl border px-4 py-3.5 text-sm", look.box, className)}>
      <span className={cn("mt-0.5 shrink-0", look.mark)}>{look.icon}</span>
      <div className="min-w-0 flex-1 space-y-1">
        {title}
        {children}
      </div>
    </div>
  );
}
