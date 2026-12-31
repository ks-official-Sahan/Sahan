import Icon from "@/components/icons/Icon";
import HeroAssembly from "@/components/home/HeroAssembly";
import { HomeContainer, stagger } from "@/components/home/HomeSection";
import type { PageContent } from "@/lib/cms/registry";
import { PortraitTrigger } from "@/components/site/PortraitViewer";
import { Site } from "@/config/site";
import Photo from "@/components/site/Photo";
import { previewOf } from "@/lib/works/previews";
import Link from "next/link";
import { homeHref } from "@/lib/nav";
import React from "react";

// One promise, one filled action, and the product taken apart beside it.
//   phone / tablet (<1024)  the assembly on top, copy and actions in thumb reach below
//   laptop and up (1024+)   copy left, the assembly fills the right of the screen
//                           from under the header to past the fold
interface HomeHeroProps {
  content: PageContent<"home">["hero"];
  /** Which sections of the page are shown: the picture links to four of them. */
  show: PageContent<"home">["visibility"];
  /** Track-record numbers, shown under the actions. */
  proof: React.ReactNode;
}

// The arrow says where the link goes: down the page, or on to another page.
const ctaIcon = (href: string) => (href.startsWith("#") ? "arrow-narrow-down" : "arrow-narrow-right");

const HomeHero = ({ content: hero, show, proof }: HomeHeroProps) => (
  <section id="hero" aria-labelledby="hero-title" className="relative w-full overflow-hidden">
    <HeroAssembly show={show} className="mt-[72px] h-[24svh] min-h-[148px] w-full s640:h-[30svh] s640:min-h-[168px] short:h-[19svh] short:min-h-[120px] flat:absolute flat:right-0 flat:top-16 flat:mt-0 flat:h-[calc(100svh-4rem)] flat:min-h-0 flat:w-[40%] lg:absolute lg:right-0 lg:top-20 lg:mt-0 lg:h-[min(calc(100svh-5rem),54rem)] lg:w-[46%] s1920:w-[42%]" />
    <HomeContainer className="relative lg:pointer-events-none">
      <div className="flex flex-col items-start gap-6 pb-[clamp(3rem,6vw,5rem)] pt-4 short:gap-4 flat:w-[58%] flat:gap-3 flat:pb-8 flat:pt-24 lg:pointer-events-auto lg:min-h-[min(100svh,62rem)] lg:w-[54%] lg:justify-center lg:pb-16 lg:pt-36">
        {/* Who is speaking, before the claim: face, name and availability. */}
        <div style={stagger(0)} className="hero-rise flex items-center gap-4">
          <PortraitTrigger data-hero-portrait className="press cursor-zoom-in portrait-ground relative block h-[108px] w-[90px] shrink-0 overflow-hidden rounded-3xl short:h-14 short:w-12 short:rounded-2xl flat:h-14 flat:w-12 flat:rounded-2xl lg:h-[152px] lg:w-[126px] [@media(min-width:1280px)_and_(min-height:820px)]:h-[188px] [@media(min-width:1280px)_and_(min-height:820px)]:w-[156px] [@media(min-width:1280px)_and_(min-height:820px)]:rounded-[28px]">
            <Photo
              src="/me/sahan-close-up.webp"
              preview={previewOf("/me/sahan-close-up.webp")}
              alt={`Portrait of ${Site.authorFullName}`}
              fill
              preload
              sizes="(min-width: 1280px) 156px, (min-width: 1024px) 126px, 90px"
              className="object-cover [object-position:50%_18%]"
            />
          </PortraitTrigger>
          <span className="flex flex-col gap-1.5">
            <span className="text-[17px] font-semibold leading-tight lg:text-xl">{Site.authorFullName}</span>
            <span className="inline-flex items-center gap-2.5 text-sm font-medium text-secondaryT">
              <span aria-hidden="true" className="status-ping relative h-2 w-2 shrink-0 rounded-full bg-bCHIPSELECTED text-bCHIPSELECTED" />
              {hero.status}
            </span>
          </span>
        </div>

        <h1
          id="hero-title"
          style={stagger(1)}
          className="hero-rise text-balance text-[length:clamp(2.125rem,1rem+4.6vw,4.5rem)] font-[650] leading-[0.98] tracking-[-0.04em] flat:text-[1.75rem]"
        >
          {hero.title}
        </h1>

        <p
          style={stagger(2)}
          className="hero-rise max-w-[40ch] text-[length:clamp(1.05rem,0.9rem+0.5vw,1.3rem)] leading-[1.45] text-secondaryT flat:text-[15px]"
        >
          {hero.subtitle}
        </p>

        <div
          style={stagger(3)}
          className="hero-rise mt-2 flex w-full short:mt-0 short:items-start flat:mt-0 flex-col gap-3 s480:w-auto s480:flex-row s480:flex-wrap s480:items-center"
        >
          <Link href={homeHref(hero.primary.href, show)} className="btn btn-primary arrow-nudge min-h-14 px-7 short:min-h-12 flat:min-h-12">
            {hero.primary.label}
            <Icon name={ctaIcon(homeHref(hero.primary.href, show))} className="size-[18px]" />
          </Link>
          <Link href={homeHref(hero.secondary.href, show)} className="btn btn-quiet arrow-nudge min-h-14 short:min-h-12 flat:min-h-12">
            {hero.secondary.label}
            <Icon name={ctaIcon(homeHref(hero.secondary.href, show))} className="size-[18px]" />
          </Link>
        </div>

        <div style={stagger(4)} className="hero-rise mt-4 w-full lg:mt-8">
          {proof}
        </div>
      </div>
    </HomeContainer>
  </section>
);

export default HomeHero;
