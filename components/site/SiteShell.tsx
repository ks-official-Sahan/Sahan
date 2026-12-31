
import FloatingAudioSwitch from "@/components/common/FloatingAudioSwitch";
import SiteBackdrop from "@/components/site/SiteBackdrop";
import SitePalette from "@/components/site/SitePalette";
import PortraitViewer from "@/components/site/PortraitViewer";
import ConsentGate from "@/components/site/consent/ConsentGate";
import Footer from "@/components/foo/Footer";
import Navigation from "@/components/nav/Navigation";
import JsonLd from "@/components/seo/JsonLd";
import { ThemeProvider } from "@/components/theme/ThemeProvider";
import { AudioProvider } from "@/context/AudioContext";
import type { PageContent } from "@/lib/cms/registry";

/**
 * Public site chrome: skip link, providers, navigation, audio switch,
 * footer. Rendered by app/(site)/layout.tsx and by the root 404
 * (app/not-found.tsx). Do not import it from the root layout or anything
 * under app/admin — admin mounts its own Mantine provider and CSS
 * (app/admin/layout.tsx) because MediaPicker still needs them; nothing here
 * pulls Mantine, NextUI or Shoelace into the public bundle any more (moved
 * out of Nav.tsx/SideBar.tsx/Navigation.tsx — plain markup, CSS transitions
 * and lib/use-reduced-motion instead). The former loading-screen splash
 * (components/animations/LoadingScreen.tsx, deleted) blocked first paint for
 * up to 2.5s on every load with no reduced-motion check and no functional
 * purpose (a timer, not real load state); removed rather than gated, since
 * the page underneath renders fine without it.
 * Keep it free of Suspense boundaries and suspending awaits, or the 404 would
 * stream and answer 200.
 */
export default function SiteShell({
  children,
  origin,
  site,
}: Readonly<{
  children: React.ReactNode;
  /** Host that answers. Omitted on the 404, which stays free of awaits. */
  origin?: string;
  /** The site-wide content. The 404 passes the code defaults, for the same reason. */
  site: PageContent<"site">;
}>) {
  return (
    <ThemeProvider enableSystem attribute="class" defaultTheme="light" barColors={{ light: "#e7e7e3", dark: "#141517" }}>
      <JsonLd origin={origin} site={site} />
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[2000] focus:rounded-full focus:bg-bCHIPSELECTED focus:px-4 focus:py-2 focus:text-[#16171a] focus:outline-none"
      >
        Skip to content
      </a>
      <SiteBackdrop />
      <AudioProvider>
        {/* Header and drawer sit outside <main>: the drawer pushes and scales
            <main> (style/globals.css .site-page), and a transformed ancestor
            would capture these fixed-position elements. */}
        <Navigation menu={site.navigation.menu} action={site.navigation.action} />
        <FloatingAudioSwitch />
        <SitePalette menu={site.navigation.menu} action={site.navigation.action} />
        <PortraitViewer />
        {/* Vercel's scripts are served only on Vercel (elsewhere they 404 and log
            console errors), and load only after the visitor allows analytics. */}
        <ConsentGate vercel={Boolean(process.env.VERCEL)} />
        <main className="site-page flex flex-col min-h-svh w-full overflow-x-clip">
          <div id="main-content" className="flex-1">
            {children}
          </div>
          <Footer site={site} />
        </main>
      </AudioProvider>
    </ThemeProvider>
  );
}
