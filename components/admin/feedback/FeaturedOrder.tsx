"use client";

import { moveFeedbackAction, setFeedbackFeaturedAction } from "@/lib/actions/feedback";
import type { FeedbackRow } from "@/lib/data/feedback";
import ActionForm from "@/components/admin/ui/ActionForm";
import FlipBody from "@/components/admin/ui/FlipBody";
import { buttonVariants, cardClass, tableClass, tableFrameClass, tdClass, thClass } from "@/components/admin/ui/styles";
import Icon from "@/components/icons/Icon";
import FeedbackAvatar from "./FeedbackAvatar";

// Order of the Featured quotes on the public site. Each button is its own
// server action, so a move is one atomic change and the list animates on refresh.
const MOVES = [
  { direction: "up", icon: "arrow-narrow-up", label: "Move up" },
  { direction: "down", icon: "arrow-narrow-down", label: "Move down" },
  { direction: "top", icon: null, label: "Move to top" },
] as const;

const moveButton = "inline-flex h-9 min-w-9 items-center justify-center rounded-full border border-input bg-card text-sm font-semibold transition-colors hover:border-foreground/50 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-input disabled:hover:bg-card [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:min-w-11";

export default function FeaturedOrder({ rows }: { rows: FeedbackRow[] }) {
  return (
    <section aria-labelledby="featured-order-heading" className={`${cardClass} space-y-4 p-4 s640:p-6`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="featured-order-heading" className="text-base font-semibold">
          Featured order
        </h2>
        <p className="text-sm text-muted-foreground">Top of the list shows first on the public site.</p>
      </div>

      <div className={tableFrameClass}>
        <table className={tableClass}>
          <thead className="border-b border-border bg-muted/40">
            <tr>
              <th scope="col" className={thClass}>
                <span className="sr-only">Position</span>
              </th>
              <th scope="col" className={thClass}>
                Name
              </th>
              <th scope="col" className={thClass}>
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <FlipBody className="admin-cascade divide-y divide-border">
            {rows.map((row, index) => {
              return (
                <tr key={row.id} data-flip={row.id} className="transition-colors duration-100 hover:bg-muted/60">
                  <td className={`${tdClass} w-12 text-center text-xs tabular-nums text-muted-foreground`}>{index + 1}</td>
                  <td className={tdClass}>
                    <span className="flex items-center gap-3">
                      <FeedbackAvatar name={row.name} url={row.avatarUrl} className="size-8" />
                      <span className="min-w-0">
                        <span className="block truncate font-semibold">{row.name}</span>
                        {row.roleLine ? <span className="block truncate text-xs text-muted-foreground">{row.roleLine}</span> : null}
                      </span>
                    </span>
                  </td>
                  <td className={tdClass}>
                    <div className="flex flex-wrap items-center justify-end gap-1.5">
                      <ActionForm action={moveFeedbackAction} showMessage={false} className="flex items-center gap-1.5">
                        <input type="hidden" name="id" value={row.id} />
                        {MOVES.map((move) => {
                          const disabled = move.direction === "down" ? index === rows.length - 1 : index === 0;
                          return (
                            <button
                              key={move.direction}
                              type="submit"
                              name="direction"
                              value={move.direction}
                              aria-label={`${move.label} ${row.name}`}
                              title={`${move.label} ${row.name}`}
                              disabled={disabled}
                              className={moveButton}
                            >
                              {move.icon ? <Icon name={move.icon} className="size-4" /> : <span aria-hidden="true" className="px-2 text-xs">Top</span>}
                            </button>
                          );
                        })}
                      </ActionForm>
                      <ActionForm action={setFeedbackFeaturedAction} showMessage={false} removesItself>
                        <input type="hidden" name="id" value={row.id} />
                        <input type="hidden" name="featured" value="false" />
                        <button type="submit" className={buttonVariants.small}>
                          Unfeature
                        </button>
                      </ActionForm>
                    </div>
                  </td>
                </tr>
              );
            })}
          </FlipBody>
        </table>
      </div>
    </section>
  );
}
