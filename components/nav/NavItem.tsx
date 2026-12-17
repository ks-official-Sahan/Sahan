import Link from "next/link";
import React from "react";

import LinkPendingHint from "./LinkPendingHint";

const NavItem = ({
  currentPath,
  title,
  path = title === "Home" ? "" : title.toLowerCase(),
  className = "",
}: NavItemProps) => {
  const isCurrentPath = currentPath === title.toLowerCase();

  return (
    <Link
      href={`/${path}`}
      aria-current={isCurrentPath ? "page" : undefined}
      className={`
        relative flex items-center justify-center select-none
        rounded-full font-medium text-[13.5px] tracking-[-0.01em]
        press transition-colors duration-150
        h-[33px] px-[18px] ${className}
        ${
          isCurrentPath
            ? "border border-black/10 bg-white font-semibold text-black shadow-[0_1px_2px_rgba(0,0,0,0.08)] dark:border-white/15 dark:bg-white/[0.08] dark:text-white dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]"
            : "border border-transparent text-black/60 hover:text-black dark:text-white/65 dark:hover:text-white"
        }
      `}
    >
      {title}
      <LinkPendingHint />
    </Link>
  );
};

export default NavItem;
