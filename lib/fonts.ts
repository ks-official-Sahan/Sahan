import localFont from "next/font/local";

// Self-hosted (Latin subset, from @fontsource, SIL OFL 1.1; licenses in
// app/fonts/). next/font/google fetches from fonts.googleapis.com at build and
// dev time and silently falls back to a system font when that fails, so a
// flaky network or a blocked build host changed the site's typography.
// next/font/local reads the files from the repo instead: same preload,
// font-display and size-adjusted fallback, no network.

// Inter variable with the optical-size axis: text cut at body sizes, the
// Display cut at heading sizes (font-optical-sizing is auto), one 73 KB file.
export const inter = localFont({
  src: "../app/fonts/inter-latin-opsz-normal.woff2",
  weight: "100 900",
  display: "swap",
  variable: "--font-inter",
});

export const righteous = localFont({
  src: "../app/fonts/righteous-latin-400-normal.woff2",
  weight: "400",
  display: "swap",
});
