import Photo from "@/components/site/Photo";
import Link from "next/link";
import React from "react";

import { homeContainer } from "@/components/home/HomeSection";
import Icon from "@/components/icons/Icon";
import { BackToTop, CopyEmailButton } from "@/components/foo/FooterActions";
import CookieSettingsButton from "@/components/site/consent/CookieSettingsButton";
import { Identity, Site } from "@/config/site";
import { cn } from "@/lib/utils";

const SITE_LINKS = [
  { href: "/", label: "Home" },
  { href: "/about", label: "About" },
  { href: "/works", label: "Works" },
  { href: "/updates", label: "Updates" },
  { href: "/cv", label: "CV" },
  { href: "/feedback", label: "Feedback" },
  { href: "/contact", label: "Contact" },
] as const;

const ELSEWHERE = [
  { href: Site.gitHubUrl, label: "GitHub" },
  { href: "https://www.linkedin.com/in/sahan-sachintha", label: "LinkedIn" },
  { href: "https://www.npmjs.com/org/sahan-sac", label: "npm" },
  { href: Site.whatsAppUrl, label: "WhatsApp" },
  { href: Site.telegramUrl, label: "Telegram" },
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
const fact = "text-xs text-secondaryT";

// The last screen of every page, on one card: who this is, every way to reach
// him, where to go next, and the name set large enough to leave with.
const Footer = () => (
  <footer className="relative w-full overflow-hidden">
    <div className={cn(homeContainer, "pt-12")}>
      <div className="surface rounded-[28px] bg-bCARD p-[clamp(1.5rem,4vw,3rem)]">
        <div className="grid gap-x-10 gap-y-10 lg:grid-cols-[1.2fr_1.3fr_1.2fr]">
          <div className="flex items-center gap-4 lg:items-start">
            <span className="portrait-ground relative block size-14 shrink-0 overflow-hidden rounded-2xl">
              <Photo src="/me/sahan-close-up.webp" alt="" fill sizes="56px" className="object-cover [object-position:50%_18%]" />
            </span>
            <p className="flex flex-col gap-1">
              <span className="text-[17px] font-semibold leading-tight">{Site.authorFullName}</span>
              <span className="text-sm text-secondaryT">{Site.myRole}</span>
              {/* Visible on every page so name searches ("Sahan Sac", "Sahan Subasinghe") match page text, not only JSON-LD. */}
              <span className="text-xs text-secondaryT">
                Also known as {Identity.knownAs.join(", ")} · {Identity.fullNameVariant}
              </span>
            </p>
          </div>

          <div>
            <h2 className={groupLabel}>Contact</h2>
            <dl className="flex flex-col">
              <div className="grid min-h-11 grid-cols-1 items-center gap-x-2 py-1.5 s640:grid-cols-[4rem_minmax(0,1fr)] s640:py-0">
                <dt className={fact}>Email</dt>
                <dd className="-mr-3 flex min-w-0 items-center">
                  <a href={`mailto:${Site.email}`} className="group inline-flex min-h-11 min-w-0 items-center break-all text-sm font-medium s480:text-[15px]">
                    <span className={line}>{Site.email}</span>
                  </a>
                  <CopyEmailButton />
                </dd>
              </div>
              <div className="grid min-h-11 grid-cols-1 items-center gap-x-2 py-1.5 s640:grid-cols-[4rem_minmax(0,1fr)] s640:py-0">
                <dt className={fact}>Phone</dt>
                <dd>
                  <a href={`tel:${Site.phone}`} className="group inline-flex min-h-11 items-center text-[15px] font-medium tabular-nums">
                    <span className={line}>{Site.phoneDisplay}</span>
                  </a>
                </dd>
              </div>
              <div className="grid min-h-11 grid-cols-1 items-center gap-x-2 py-1.5 s640:grid-cols-[4rem_minmax(0,1fr)] s640:py-0">
                <dt className={fact}>Based in</dt>
                <dd className="text-[15px] font-medium">{Site.location}</dd>
              </div>
            </dl>
          </div>

          <div className="grid grid-cols-2 gap-x-8">
            {/* No prefetch below: every page shows these links, and few visitors follow one. */}
            <nav aria-labelledby="footer-site">
              <h2 id="footer-site" className={groupLabel}>
                Site
              </h2>
              <ul>
                {SITE_LINKS.map((link) => (
                  <li key={link.href}>
                    <Link href={link.href} prefetch={false} className={item}>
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

        <div className="mt-8 flex flex-col gap-4 border-t border-foreground/[0.08] pt-4 text-sm lg:flex-row lg:items-center lg:justify-between">
          <nav aria-label="Legal">
            <ul className="flex flex-wrap gap-x-5">
              {LEGAL_LINKS.map((link) => (
                <li key={link.href}>
                  <Link href={link.href} prefetch={false} className={cn(item, "w-auto min-w-11")}>
                    <span className={line}>{link.label}</span>
                  </Link>
                </li>
              ))}
              <li>
                <CookieSettingsButton className={cn(item, "w-auto underline-offset-4 hover:underline")} />
              </li>
            </ul>
          </nav>
          <div className="flex flex-col items-start gap-3 s640:flex-row s640:items-center s640:justify-between">
            <p className="text-secondaryT">© {Site.authorFullName}</p>
            <BackToTop />
          </div>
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
