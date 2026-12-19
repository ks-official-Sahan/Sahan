"use client";

import { useEffect, useRef, useState } from "react";

import Icon from "@/components/icons/Icon";
import { cn } from "@/lib/utils";

// A live, sandboxed frame of a Product's site, rendered at a real device width
// and scaled down to fit, so the site lays out as a visitor sees it. The frame
// only mounts after the box is measured: that also lets the sandbox drop
// allow-same-origin for this site's own origin, which would otherwise let the
// framed page script its way out of the sandbox and into the admin panel.

const VIEWS = {
  desktop: { label: "Desktop", width: 1280, height: 800 },
  phone: { label: "Phone", width: 390, height: 780 },
} as const;
type View = keyof typeof VIEWS;

const sandboxFor = (url: string) => (new URL(url).origin === window.location.origin ? "allow-scripts" : "allow-scripts allow-same-origin");

function useFit(width: number) {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState<number | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => setScale(Math.min(1, el.clientWidth / width));
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    return () => observer.disconnect();
  }, [width]);
  return { box, scale };
}

function Frame({ url, title, width, height, scale, interactive }: { url: string; title: string; width: number; height: number; scale: number; interactive: boolean }) {
  const [loaded, setLoaded] = useState(false);
  return (
    <>
      {!loaded ? <div aria-hidden="true" className="absolute inset-0 animate-pulse bg-muted motion-reduce:animate-none" /> : null}
      <iframe
        src={url}
        title={title}
        loading="lazy"
        sandbox={sandboxFor(url)}
        referrerPolicy="no-referrer"
        onLoad={() => setLoaded(true)}
        tabIndex={interactive ? undefined : -1}
        className={cn(
          "absolute left-0 top-0 origin-top-left border-0 bg-white transition-opacity duration-200 ease-[var(--ease-out)]",
          loaded ? "opacity-100" : "opacity-0",
          !interactive && "pointer-events-none"
        )}
        style={{ width, height, transform: `scale(${scale})` }}
      />
    </>
  );
}

/** Card thumbnail: desktop width, look-only. Hidden from assistive tech and the tab order; the card's link says where it goes. */
export function SiteThumbnail({ url }: { url: string }) {
  const { width, height } = VIEWS.desktop;
  const { box, scale } = useFit(width);
  return (
    <div ref={box} aria-hidden="true" inert className="relative aspect-[16/10] overflow-hidden bg-muted">
      {scale ? <Frame url={url} title="" width={width} height={height} scale={scale} interactive={false} /> : null}
    </div>
  );
}

/** Detail page preview: pick a page, a device width, reload, or open the site. */
export function SitePreview({ pages }: { pages: Array<{ id: string; name: string; url: string; frameable: boolean }> }) {
  const [pageId, setPageId] = useState(pages[0]?.id);
  const [view, setView] = useState<View>("desktop");
  const [reloads, setReloads] = useState(0);
  const { width, height } = VIEWS[view];
  const { box, scale } = useFit(width);
  const page = pages.find((p) => p.id === pageId) ?? pages[0];
  if (!page) return null;
  const host = new URL(page.url).host;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {pages.length > 1 ? (
          <div role="group" aria-label="Page to preview" className="flex flex-wrap gap-1 rounded-full border border-border p-1">
            {pages.map((p) => (
              <button key={p.id} type="button" aria-pressed={p.id === page.id} onClick={() => setPageId(p.id)} className={segment(p.id === page.id)}>
                {p.name}
              </button>
            ))}
          </div>
        ) : null}
        <div role="group" aria-label="Preview width" className="flex gap-1 rounded-full border border-border p-1">
          {(Object.keys(VIEWS) as View[]).map((key) => (
            <button key={key} type="button" aria-pressed={view === key} onClick={() => setView(key)} className={segment(view === key)}>
              {VIEWS[key].label}
            </button>
          ))}
        </div>
        <div className="ms-auto flex gap-1">
          <button type="button" disabled={!page.frameable} onClick={() => setReloads((n) => n + 1)} className={iconButton} aria-label={`Reload the preview of ${host}`}>
            <Icon lucideIconName="RotateCw" className="size-4" />
          </button>
          <a href={page.url} target="_blank" rel="noopener noreferrer" className={iconButton} aria-label={`Open ${host} in a new tab`}>
            <Icon lucideIconName="ExternalLink" className="size-4" />
          </a>
        </div>
      </div>

      <div ref={box} className="flex justify-center">
        <div
          className="relative overflow-hidden rounded-xl border border-border bg-muted shadow-[var(--admin-lift)]"
          style={scale ? { width: width * scale, height: height * scale } : { width: "100%", aspectRatio: `${width} / ${height}` }}
        >
          {!page.frameable ? (
            <div className="absolute inset-0 grid place-items-center p-6 text-center">
              <div className="max-w-sm space-y-2">
                <Icon lucideIconName="Monitor" className="mx-auto size-6 text-muted-foreground" />
                <p className="text-sm font-medium">{host} does not allow previews</p>
                <p className="text-xs text-muted-foreground">Its headers refuse being shown inside another site. Open it in a new tab instead.</p>
              </div>
            </div>
          ) : scale ? (
            <Frame key={`${page.url}#${reloads}#${view}`} url={page.url} title={`${page.name}: live preview of ${host}`} width={width} height={height} scale={scale} interactive />
          ) : null}
        </div>
      </div>
      {page.frameable ? (
        <p className="text-xs text-muted-foreground">Blank frame? {host} may block embedding in a way its headers do not show. Open it in a new tab instead.</p>
      ) : null}
    </div>
  );
}

const segment = (active: boolean) =>
  cn(
    "min-h-9 rounded-full px-3.5 text-[13px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [@media(pointer:coarse)]:min-h-11",
    active ? "bg-foreground text-background" : "text-muted-foreground hover:bg-muted hover:text-foreground"
  );
const iconButton =
  "grid size-9 place-items-center rounded-full border border-border text-muted-foreground transition-[color,background-color,transform] duration-150 hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-safe:active:scale-[0.97] disabled:pointer-events-none disabled:opacity-40 [@media(pointer:coarse)]:size-11";
