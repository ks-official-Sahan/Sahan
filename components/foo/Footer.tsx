import Image from "next/image";
import Link from "next/link";
import React from "react";

import { homeContainer } from "@/components/home/HomeSection";
import Icon from "@/components/icons/Icon";
import { BackToTop, CopyEmailButton } from "@/components/foo/FooterActions";
import CookieSettingsButton from "@/components/site/consent/CookieSettingsButton";
import { Site } from "@/config/site";
import { cn } from "@/lib/utils";

const SITE_LINKS = [
  { href: "/", label: "Home" },
  { href: "/about", label: "About" },
  { href: "/works", label: "Works" },
  { href: "/updates", label: "Updates" },
  { href: "/contact", label: "Contact" },
] as const;

const ELSEWHERE = [
  { href: Site.gitHubUrl, label: "GitHub" },
  { href: Site.whatsAppUrl, label: "WhatsApp" },
] as const;

const LEGAL_LINKS = [
  { href: "/privacy", label: "Privacy" },
  { href: "/terms", label: "Terms" },
  { href: "/cookies", label: "Cookies" },
  { href: "/refunds", label: "Refunds" },
] as const;

// Every footer link is a 44px target. The row is the target, not the word, so
// a column of links is one wide path to steer down.
const item =
  "group inline-flex min-h-11 w-full items-center gap-1.5 text-secondaryT transition-colors duration-200 hover:text-foreground focus-visible:text-foreground";
// The underline draws in from the left under the label only.
const line =
  "bg-[linear-gradient(currentColor,currentColor)] bg-[length:0%_1px] bg-[position:0_100%] bg-no-repeat pb-0.5 transition-[background-size] duration-300 ease-out group-hover:bg-[length:100%_1px] group-focus-visible:bg-[length:100%_1px] motion-reduce:transition-none";
const groupLabel = "mb-1 text-sm font-semibold text-foreground";

// The last screen of every page: who this is, the one address that reaches
// him, where to go next, and the name set large enough to leave with.
const Footer = () => (
  <footer className="relative w-full overflow-hidden">
    <div className={cn(homeContainer, "pt-12")}>
      <div className="grid gap-x-10 gap-y-12 border-t border-foreground/[0.08] pt-12 lg:grid-cols-[1.5fr_1fr]">
        <div className="flex flex-col gap-8">
          <div className="flex items-center gap-4">
            <span className="portrait-ground relative block size-14 shrink-0 overflow-hidden rounded-2xl">
              <Image src="/me/sahan-close-up.webp" alt="" fill sizes="56px" className="object-cover [object-position:50%_18%]" />
            </span>
            <p className="flex flex-col gap-1">
              <span className="text-[17px] font-semibold leading-tight">{Site.authorFullName}</span>
              <span className="text-sm text-secondaryT">{Site.myRole}</span>
              <span className="text-sm text-secondaryT">{Site.location}</span>
            </p>
          </div>

          <div>
            <h2 className={groupLabel}>Email</h2>
            <div className="flex flex-col gap-3 s480:flex-row s480:items-center s480:gap-5">
              <a
                href={`mailto:${Site.email}`}
                className="group inline-flex min-h-11 items-center break-all text-[length:clamp(1.0625rem,0.8rem+1.5vw,1.75rem)] font-semibold tracking-[-0.02em]"
              >
                <span className={line}>{Site.email}</span>
              </a>
              <CopyEmailButton />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-x-8">
          <nav aria-labelledby="footer-site">
            <h2 id="footer-site" className={groupLabel}>
              Site
            </h2>
            <ul>
              {SITE_LINKS.map((link) => (
                <li key={link.href}>
                  <Link href={link.href} className={item}>
                    <span className={line}>{link.label}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          <nav aria-labelledby="footer-elsewhere">
            <h2 id="footer-elsewhere" className={groupLabel}>
              Elsewhere
            </h2>
            <ul>
              {ELSEWHERE.map((link) => (
                <li key={link.label}>
                  <a href={link.href} target="_blank" rel="noopener noreferrer" className={item}>
                    <span className={line}>{link.label}</span>
                    <Icon
                      name="arrow-up-right"
                      className="size-4 transition-transform duration-200 ease-out group-hover:-translate-y-0.5 group-hover:translate-x-0.5 motion-reduce:transition-none"
                    />
                    <span className="sr-only"> (opens in a new tab)</span>
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        </div>
      </div>

      <div className="mt-10 flex flex-col gap-4 text-sm lg:flex-row lg:items-center lg:justify-between">
        <nav aria-label="Legal">
          <ul className="flex flex-wrap gap-x-5">
            {LEGAL_LINKS.map((link) => (
              <li key={link.href}>
                <Link href={link.href} className={cn(item, "w-auto")}>
                  <span className={line}>{link.label}</span>
                </Link>
              </li>
            ))}
            <li>
              <CookieSettingsButton className={cn(item, "w-auto underline-offset-4 hover:underline")} />
            </li>
          </ul>
        </nav>
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
          <p className="text-secondaryT">© {Site.authorFullName}</p>
          <BackToTop />
        </div>
      </div>
    </div>

    {/* The name as the closing mark; decorative, the brand block above says it in text. */}
    <p
      aria-hidden="true"
      className="pointer-events-none -mb-[0.2em] mt-8 select-none bg-gradient-to-b from-foreground/[0.14] to-foreground/[0.02] bg-clip-text text-center text-[length:clamp(5rem,25vw,28rem)] font-[650] leading-none tracking-[-0.06em] text-transparent"
    >
      {Site.fooTxt}
    </p>
  </footer>
);

export default Footer;
