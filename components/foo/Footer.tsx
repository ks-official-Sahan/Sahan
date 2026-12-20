import Image from "next/image";
import Link from "next/link";
import React from "react";

import { homeContainer } from "@/components/home/HomeSection";
import Icon from "@/components/icons/Icon";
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
  { href: `mailto:${Site.email}`, label: "Email" },
] as const;

const LEGAL_LINKS = [
  { href: "/privacy", label: "Privacy" },
  { href: "/terms", label: "Terms" },
  { href: "/cookies", label: "Cookies" },
  { href: "/refunds", label: "Refunds" },
] as const;

// Every footer link is a 44px target with the same quiet-to-ink hover.
const item =
  "inline-flex min-h-11 items-center gap-1.5 text-secondaryT underline-offset-4 transition-colors duration-200 hover:text-foreground hover:underline";
const groupLabel = "mb-1 text-sm font-semibold";

// The last screen of every page: who this is, where to go next, and the name
// set large enough to be the thing a visitor leaves with.
const Footer = () => (
  <footer className="relative w-full overflow-hidden">
    <div className={cn(homeContainer, "pt-12")}>
      <div className="grid gap-10 border-t border-foreground/[0.08] pt-10 s640:grid-cols-2 lg:grid-cols-[1.6fr_1fr_1fr]">
        <div className="flex items-center gap-4 s640:col-span-2 lg:col-span-1 lg:items-start">
          <span className="portrait-ground relative block size-14 shrink-0 overflow-hidden rounded-2xl">
            <Image src="/me/sahan-close-up.webp" alt="" fill sizes="56px" className="object-cover [object-position:50%_18%]" />
          </span>
          <p className="flex flex-col gap-1">
            <span className="text-[17px] font-semibold leading-tight">{Site.authorFullName}</span>
            <span className="text-sm text-secondaryT">{Site.myRole}</span>
            <span className="text-sm text-secondaryT">{Site.location}</span>
          </p>
        </div>

        <nav aria-label="Footer">
          <p className={groupLabel}>Site</p>
          <ul className="grid grid-cols-2 gap-x-6 s640:grid-cols-1">
            {SITE_LINKS.map((link) => (
              <li key={link.href}>
                <Link href={link.href} className={item}>
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <div>
          <p className={groupLabel}>Elsewhere</p>
          <ul>
            {ELSEWHERE.map((link) => (
              <li key={link.label}>
                <a href={link.href} target="_blank" rel="noopener noreferrer" className={item}>
                  {link.label}
                  <Icon name="arrow-up-right" className="size-4" />
                  <span className="sr-only"> (opens in a new tab)</span>
                </a>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="mt-8 flex flex-col gap-2 text-sm lg:flex-row lg:items-center lg:justify-between">
        <nav aria-label="Legal">
          <ul className="flex flex-wrap gap-x-5">
            {LEGAL_LINKS.map((link) => (
              <li key={link.href}>
                <Link href={link.href} className={item}>
                  {link.label}
                </Link>
              </li>
            ))}
            <li>
              <CookieSettingsButton className={item} />
            </li>
          </ul>
        </nav>
        <p className="text-secondaryT">
          Designed and developed by{" "}
          <a href={Site.gitHubUrl} target="_blank" rel="noopener noreferrer" className={cn(item, "text-foreground")}>
            {Site.gitHubUser}
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
        </p>
      </div>
    </div>

    {/* The name as the closing mark; decorative, the brand block above says it in text. */}
    <p
      aria-hidden="true"
      className="pointer-events-none -mb-[0.2em] mt-8 select-none text-center text-[length:clamp(5rem,25vw,28rem)] font-[650] leading-none tracking-[-0.06em] text-foreground/[0.07]"
    >
      {Site.fooTxt}
    </p>
  </footer>
);

export default Footer;
