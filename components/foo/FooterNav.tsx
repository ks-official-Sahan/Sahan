"use client";
import { usePathname, useRouter } from "next/navigation";
import React, { useEffect, useState } from "react";

import Icon from "@/components/icons/Icon";

const FooterNav = ({ className }: { className?: string }) => {
  const [currentPath, setCurrentPath] = useState("");
  const path = usePathname();

  const router = useRouter();

  const handleNavigation = (
    href: "home" | "about" | "works" | "updates" | "contact"
  ) => {
    if (href === "home") {
      router.push("/", { scroll: true });
    } else if (href === "about") {
      router.push("/about", { scroll: true });
    } else if (href === "works") {
      router.push("/works", { scroll: true });
    } else if (href === "updates") {
      router.push("/updates", { scroll: true });
    } else if (href === "contact") {
      router.push("/contact", { scroll: true });
    }
  };

  useEffect(() => {
    const changeCurrentPath = () => {
      if (path === "/") {
        setCurrentPath("home");
      } else if (path.endsWith("about")) {
        setCurrentPath("about");
      } else if (path.endsWith("works")) {
        setCurrentPath("works");
      } else if (path.endsWith("updates")) {
        setCurrentPath("updates");
      } else if (path.endsWith("contact")) {
        setCurrentPath("contact");
      }
    };

    changeCurrentPath();
  }, [path]);

  return (
    <nav
      aria-label="Footer"
      className={`${className} w-fit h-fit border rounded-[12px] flex items-center`}
    >
      <div className="flex flex-col">
        <div className="flex items-center">
          <button
            type="button"
            onClick={() => handleNavigation("home")}
            aria-label="Home"
            aria-current={currentPath === "home" ? "page" : undefined}
            className={`min-w-[50px] w-[50px] h-[50px] border-b border-r rounded-tl-[12px] rounded-r-none rounded-b-none
                ${
                  currentPath === "home"
                    ? "bg-[#f7f7f7] dark:bg-[#00000032] text-green-700 dark:text-[#91FF00]"
                    : "bg-transparent text-neutral-600 dark:text-[#9c9c9c]"
                }
                `}
          >
            <div className="w-full h-full flex justify-center items-center">
              <Icon name="home" className="size-5" />
            </div>
          </button>
          <button
            type="button"
            onClick={() => handleNavigation("about")}
            aria-label="About"
            aria-current={currentPath === "about" ? "page" : undefined}
            className={`min-w-[50px] w-[50px] h-[50px] border-b border-r bg-transparent rounded-none
                 ${
                   currentPath === "about"
                     ? "bg-[#f7f7f7] dark:bg-[#00000032] text-green-700 dark:text-[#91FF00]"
                     : "bg-transparent text-neutral-600 dark:text-[#9c9c9c]"
                 }
                `}
          >
            <div className="w-full h-full flex justify-center items-center">
              <Icon name="user" className="size-5" />
            </div>
          </button>
        </div>
        <div className="flex items-center">
          <button
            type="button"
            onClick={() => handleNavigation("works")}
            aria-label="Works"
            aria-current={currentPath === "works" ? "page" : undefined}
            className={`min-w-[50px] w-[50px] h-[50px] border-r rounded-bl-[12px] bg-transparent rounded-r-none rounded-t-none
                ${
                  currentPath === "works"
                    ? "bg-[#f7f7f7] dark:bg-[#00000032] text-green-700 dark:text-[#91FF00]"
                    : "bg-transparent text-neutral-600 dark:text-[#9c9c9c]"
                }
                `}
          >
            <div className="w-full h-full flex justify-center items-center">
              <Icon name="stack-3" className="size-5" />
            </div>
          </button>
          <button
            type="button"
            onClick={() => handleNavigation("updates")}
            aria-label="Updates"
            aria-current={currentPath === "updates" ? "page" : undefined}
            className={`min-w-[50px] w-[50px] h-[50px] border-r bg-transparent rounded-none
                ${
                  currentPath === "updates"
                    ? "bg-[#f7f7f7] dark:bg-[#00000032] text-green-700 dark:text-[#91FF00]"
                    : "bg-transparent text-neutral-600 dark:text-[#9c9c9c]"
                }
                `}
          >
            <div className="w-full h-full flex justify-center items-center">
              <Icon lucideIconName="Rss" className="size-5" />
            </div>
          </button>
        </div>
      </div>
      <button
        type="button"
        onClick={() => handleNavigation("contact")}
        aria-label="Contact"
        aria-current={currentPath === "contact" ? "page" : undefined}
        className={`flex items-center justify-center min-w-[50px] w-[50px] h-[100px] rounded-r-[12px] bg-transparent rounded-l-none
            ${
              currentPath === "contact"
                ? "bg-[#f7f7f7] dark:bg-[#00000032] text-green-700 dark:text-[#91FF00]"
                : "bg-transparent text-neutral-600 dark:text-[#9c9c9c]"
            }
            `}
      >
        <div className="-rotate-90 w-[84px] h-[34px] shrink-0 px-[13px] rounded-full border flex items-center gap-[4px]">
          <Icon name="hand-heart" className="size-3" />{" "}
          <span className="text-[10px] font-semibold ">Contact</span>
        </div>
      </button>
    </nav>
  );
};

export default FooterNav;
