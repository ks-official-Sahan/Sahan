import React from "react";
import WrapperBody from "@/components/wrappers/WrapperBody";
import { TextHoverEffect } from "@/components/ui/text-hover-effect";
import { Site } from "@/config/site";
import SAHAN_ICON from "../icons/Sahan";
import Link from "next/link";
import FooterNav from "@/components/foo/FooterNav";
import CookieSettingsButton from "@/components/site/consent/CookieSettingsButton";

const LEGAL_LINKS = [
  { href: "/privacy", label: "Privacy" },
  { href: "/terms", label: "Terms" },
  { href: "/cookies", label: "Cookies" },
  { href: "/refunds", label: "Refunds" },
] as const;

const legalItem = "inline-flex min-h-6 items-center opacity-65 underline-offset-4 transition-opacity hover:opacity-100 hover:underline";

const Footer = () => {
  return (
    <footer className="z-[1000] flex w-full flex-col items-center border-t border-[#0000001f] dark:border-[#ffffff1f] pt-[40px] pb-[80px] bg-[#f7f7f73f] dark:bg-[#1A1A1A] backdrop-blur-sm absolute bottom-0 px-4">
      <WrapperBody>
        <div className="w-full flex justify-between items-center">
          <div className="flex flex-col">
            <SAHAN_ICON className="fill-black dark:fill-white" />
            <div className="text-[12px] font-medium  pt-[60px]">
              <span className="opacity-65">Design & Developed By</span>{" "}
              <p className="text-green-700 dark:text-[#91FF00]">
                {Site.gitHubUser}
              </p>
            </div>
          </div>

          <div className="sm:hidden w-[511px]">
            <TextHoverEffect text={Site.fooTxt} />
          </div>

          <FooterNav />
        </div>
        <nav aria-label="Legal" className="mt-8">
          <ul className="flex flex-wrap gap-x-5 gap-y-2 text-[12px] font-medium">
            {LEGAL_LINKS.map((link) => (
              <li key={link.href}>
                <Link href={link.href} className={legalItem}>
                  {link.label}
                </Link>
              </li>
            ))}
            <li>
              <CookieSettingsButton className={legalItem} />
            </li>
          </ul>
        </nav>
      </WrapperBody>
    </footer>
  );
};

export default Footer;
