"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

// Click-to-load iframe of a project's live site. Shown only for sites whose
// headers allow embedding here (linkHealth[url].embed, set by the link-health
// cron), so a blocked site never renders an empty frame. Nothing third-party
// loads until the visitor asks for it.

const VIEWS = {
  desktop: { label: "Desktop", width: 1280, height: 800 },
  phone: { label: "Phone", width: 390, height: 780 },
} as const;
type View = keyof typeof VIEWS;

export default function LivePreview({ url, title }: { url: string; title: string }) {
  const [loaded, setLoaded] = useState(false);
  const [view, setView] = useState<View>("desktop");
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const { width, height } = VIEWS[view];

  // Fit the fixed-size viewport into the column without reflowing the site.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => setScale(Math.min(1, el.clientWidth / width));
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    return () => observer.disconnect();
  }, [width]);

  return (
    <section aria-labelledby="live-title" className="mt-16">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h2 id="live-title" className="text-2xl font-semibold">
          Live preview
        </h2>
        <div role="group" aria-label="Preview size" className="flex gap-1 rounded-full border border-bBORDERFADE p-1">
          {(Object.keys(VIEWS) as View[]).map((key) => (
            <button
              key={key}
              type="button"
              aria-pressed={view === key}
              onClick={() => setView(key)}
              className={cn(
                "min-h-11 rounded-full px-4 text-sm transition-colors",
                view === key ? "bg-bCARD_SHADE_BOLD font-medium" : "opacity-70 hover:opacity-100"
              )}
            >
              {VIEWS[key].label}
            </button>
          ))}
        </div>
      </div>
      <div ref={box} className="mt-6 flex justify-center">
        <div
          className="relative overflow-hidden rounded-[24px] border border-bBORDERFADE bg-bCARD"
          style={{ width: width * scale, height: height * scale }}
        >
          {loaded ? (
            <iframe
              src={url}
              title={`${title}: live site`}
              // allow-same-origin keeps the site's own storage and logins working; it
              // is still a different origin from this page, so it cannot reach us.
              sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
              referrerPolicy="strict-origin-when-cross-origin"
              className="absolute left-0 top-0 origin-top-left border-0"
              style={{ width, height, transform: `scale(${scale})` }}
            />
          ) : (
            <div className="grid size-full place-items-center p-6 text-center">
              <div>
                <p className="text-sm opacity-70">Loads {new URL(url).host} here, as a visitor sees it.</p>
                <button type="button" className="btn btn-primary mt-4" onClick={() => setLoaded(true)}>
                  Load live site
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
