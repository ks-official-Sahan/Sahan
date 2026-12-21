"use client";

import Icon from "@/components/icons/Icon";
import { Site } from "@/config/site";
import Image from "next/image";
import { usePathname } from "next/navigation";
import React from "react";

const OPEN_EVENT = "portrait-viewer:open";

/** Opens the viewer mounted by the site shell; the hero and nav portraits both call it. */
export const openPortraitViewer = () => window.dispatchEvent(new Event(OPEN_EVENT));

/** A portrait that opens the viewer. Server components can render it. */
export const PortraitTrigger = (props: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
  <button type="button" aria-label={`View photos of ${Site.authorFullName}`} onClick={openPortraitViewer} {...props} />
);

const PHOTOS = [
  { label: "Close-up", src: "/me/sahan-close-up.webp", alt: `Close-up portrait of ${Site.authorFullName}`, fit: "object-cover" },
  { label: "Full length", src: "/me/sahan-full.webp", alt: `Full-length photo of ${Site.authorFullName}`, fit: "object-contain object-bottom" },
] as const;

// One card with a photo on each face. It flips with depth and, on a mouse,
// leans toward the pointer. Motion lives in style/globals.css (.pv-*).
const PortraitViewer = () => {
  const dialog = React.useRef<HTMLDialogElement>(null);
  const tilt = React.useRef<HTMLDivElement>(null);
  // The large photos are not requested until the viewer is first opened.
  const [loaded, setLoaded] = React.useState(false);
  const [side, setSide] = React.useState(0);
  const pathname = usePathname();

  React.useEffect(() => {
    const open = () => {
      if (dialog.current?.open) return;
      setLoaded(true);
      setSide(0);
      dialog.current?.showModal();
      // The card is a pointer shortcut hidden from assistive tech; start on the switch.
      dialog.current?.querySelector<HTMLElement>("[aria-pressed]")?.focus();
    };
    window.addEventListener(OPEN_EVENT, open);
    return () => window.removeEventListener(OPEN_EVENT, open);
  }, []);

  // A modal left open across a navigation leaves the next page inert.
  React.useEffect(() => dialog.current?.close(), [pathname]);

  const lean = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== "mouse" || !tilt.current) return;
    const box = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - box.left) / box.width - 0.5;
    const y = (event.clientY - box.top) / box.height - 0.5;
    tilt.current.style.setProperty("--pv-ry", `${(x * 14).toFixed(2)}deg`);
    tilt.current.style.setProperty("--pv-rx", `${(-y * 10).toFixed(2)}deg`);
  };
  const level = () => {
    tilt.current?.style.removeProperty("--pv-ry");
    tilt.current?.style.removeProperty("--pv-rx");
  };

  return (
    <dialog
      ref={dialog}
      aria-label={`Photos of ${Site.authorFullName}`}
      onClick={(event) => {
        if (event.target === event.currentTarget) event.currentTarget.close();
      }}
      onKeyDown={(event) => {
        if (event.key === "ArrowLeft" || event.key === "ArrowRight") setSide((current) => 1 - current);
      }}
      className="pv m-auto max-h-none max-w-none overflow-visible bg-transparent p-0 text-[#e7e7e3] backdrop:bg-black/[0.88]"
    >
      <div className="flex flex-col items-center gap-5">
        <div className="pv-stage" onPointerMove={lean} onPointerLeave={level}>
          <div ref={tilt} className="pv-tilt">
            <button
              type="button"
              tabIndex={-1}
              aria-hidden="true"
              data-side={side}
              onClick={() => setSide(1 - side)}
              className="pv-flip relative block aspect-[3/4] w-[min(86vw,calc((100dvh-9rem)*0.75),30rem)] cursor-pointer"
            >
              {PHOTOS.map((photo, index) => (
                <span key={photo.src} data-active={side === index ? "" : undefined} className="pv-face portrait-ground absolute inset-0 overflow-hidden rounded-[28px]">
                  {loaded ? (
                    <Image src={photo.src} alt={side === index ? photo.alt : ""} fill loading="eager" sizes="(min-width: 560px) 480px, 86vw" className={photo.fit} />
                  ) : null}
                </span>
              ))}
            </button>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <div role="group" aria-label="Photo" className="flex rounded-full bg-white/10 p-1">
            {PHOTOS.map((photo, index) => (
              <button
                key={photo.label}
                type="button"
                aria-pressed={side === index}
                onClick={() => setSide(index)}
                className="press min-h-11 rounded-full px-5 text-[15px] font-semibold text-[#e7e7e3] transition-colors duration-200 aria-pressed:bg-[#e7e7e3] aria-pressed:text-[#16171a]"
              >
                {photo.label}
              </button>
            ))}
          </div>
          <button type="button" aria-label="Close photos" onClick={() => dialog.current?.close()} className="press flex h-[52px] w-[52px] items-center justify-center rounded-full bg-white/10 text-[#e7e7e3]">
            <Icon name="x" className="size-5" />
          </button>
        </div>
      </div>
    </dialog>
  );
};

export default PortraitViewer;
