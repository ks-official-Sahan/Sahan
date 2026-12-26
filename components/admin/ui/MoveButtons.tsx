import Icon from "@/components/icons/Icon";

import { iconButtonClass } from "./styles";

/** The Up and Down buttons of a row in an ordered list. `data-action` lets the list put focus back on the row that moved. */
export default function MoveButtons({ name, first, last, disabled = false, onMove }: { name: string; first: boolean; last: boolean; disabled?: boolean; onMove: (direction: "up" | "down") => void }) {
  return (
    <>
      <button type="button" data-action="up" disabled={disabled || first} onClick={() => onMove("up")} aria-label={`Move ${name} up`} title="Move up" className={iconButtonClass}>
        <Icon lucideIconName="ChevronDown" className="size-4 rotate-180" />
      </button>
      <button type="button" data-action="down" disabled={disabled || last} onClick={() => onMove("down")} aria-label={`Move ${name} down`} title="Move down" className={iconButtonClass}>
        <Icon lucideIconName="ChevronDown" className="size-4" />
      </button>
    </>
  );
}
