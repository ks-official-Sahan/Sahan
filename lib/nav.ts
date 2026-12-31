/**
 * Whether a menu link is the page being read: the page itself or one below it, so
 * /updates/<slug> keeps Updates lit. On Vercel, the ISR re-render of `/` sees its
 * canonical URL as `/index` (a local `next build` does not); matching only `/` made
 * the drawer's active dot differ from the client, a #418 that threw away and
 * re-rendered the whole body.
 */
export function isCurrentPage(pathname: string, href: string): boolean {
  // A link to a part of a page is not a page of its own.
  if (/[?#]/.test(href)) return false;
  if (href === "/") return pathname === "/" || pathname === "/index";
  const page = href.replace(/\/+$/, "");
  return pathname === page || pathname.startsWith(`${page}/`);
}

/** Where a link to a part of Home goes when that part is hidden (Content, Home, Show or hide sections). */
const INSTEAD: Readonly<Record<string, string>> = {
  works: "/works",
  services: "/about",
  why: "/about",
  process: "/contact",
  toolbox: "/about",
  feedback: "/feedback",
  faq: "/contact",
};

/** `href`, or the page that covers the same thing when it points at a hidden part of Home. */
export function homeHref(href: string, show: Readonly<Record<string, boolean>>): string {
  const section = /^\/?#(.+)$/.exec(href)?.[1];
  return section && show[section] === false ? (INSTEAD[section] ?? href) : href;
}
