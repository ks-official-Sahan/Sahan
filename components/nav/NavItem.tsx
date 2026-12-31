import Link from "next/link";
import React from "react";

import LinkPendingHint from "./LinkPendingHint";

const NavItem = ({ item, current, className = "" }: NavItemProps) => {
  return (
    <Link
      href={item.href}
      aria-current={current ? "page" : undefined}
      className={`
        relative flex items-center justify-center select-none
        rounded-full font-medium text-[15px] tracking-[-0.01em]
        press transition-colors duration-150
        h-11 px-4 ${className}
        ${
          current
            ? "border border-black/10 bg-white font-semibold text-black shadow-[0_1px_2px_rgba(0,0,0,0.08)] dark:border-white/15 dark:bg-white/[0.08] dark:text-white dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]"
            : "border border-transparent text-black/60 hover:text-black dark:text-white/65 dark:hover:text-white"
        }
      `}
    >
      {item.label}
      <LinkPendingHint />
    </Link>
  );
};

export default NavItem;
