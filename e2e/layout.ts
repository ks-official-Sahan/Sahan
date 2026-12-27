// What a page looks like when its data does not fit: the checks e2e/worst-case.spec.ts runs on
// every page. Read-only, and free of page names, so any spec can use them.
import type { Page } from "@playwright/test";

/** Layout breaks at the current viewport, one line each. Empty when the page holds. */
export function layoutProblems(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out = new Set<string>();
    const root = document.documentElement;
    const width = root.clientWidth;
    const describe = (el: Element) => {
      const text = (el.getAttribute("aria-label") ?? el.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 40);
      return `${el.tagName.toLowerCase()}.${(el.getAttribute("class") ?? "").split(/\s+/).slice(0, 4).join(".")} "${text}"`;
    };
    /** The nearest ancestor that cuts or scrolls sideways; null when nothing does. */
    const frame = (el: Element) => {
      for (let box = el.parentElement; box && box !== document.body; box = box.parentElement) {
        const overflow = getComputedStyle(box).overflowX;
        if (overflow !== "visible") return { box: box.getBoundingClientRect(), scrolls: /auto|scroll/.test(overflow) };
      }
      return null;
    };

    if (root.scrollWidth > width + 1) {
      const wide = [...document.body.querySelectorAll("*")].filter((el) => el.getBoundingClientRect().right > width + 1 && !frame(el));
      out.add(`page is ${root.scrollWidth}px wide on ${width}px: ${wide.slice(0, 3).map(describe).join(", ")}`);
    }

    // A list, tab bar or panel with nothing in it is a heading over a blank box.
    for (const el of document.querySelectorAll("main :is(ul, ol, dl, [role=tablist], [role=tabpanel])")) {
      if (!el.childElementCount && !el.textContent?.trim() && !el.closest("[aria-hidden=true], [aria-live]") && el.checkVisibility()) out.add(`empty list: ${describe(el)}`);
    }

    for (const el of document.body.querySelectorAll("a[href], button, select, textarea, input:not([type=hidden]), img, .rounded-full")) {
      // `break-ui` is the dataset switch of scripts/break-ui.mts, not part of the site.
      if (el.closest("[inert], [aria-hidden=true], #break-ui") || !el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
      const box = el.getBoundingClientRect();
      if (box.width <= 1 || box.height <= 1) continue; // sr-only
      if (el.matches("a, button, select, textarea, input")) {
        const around = frame(el);
        // A link inside a line of text may be cut by "…": its start is enough. Anything else needs its centre.
        const centre = getComputedStyle(el).display === "inline" ? box.left + 24 : box.left + box.width / 2;
        if (!around?.scrolls && (centre > width || (around && centre > around.box.right + 1))) out.add(`cannot be reached: ${describe(el)}`);
      }
      const name = el.getAttribute("class") ?? "";
      const [w, h] = ["w", "h"].map((side) => name.match(new RegExp(`(?:^|\\s)${side}-(\\d[\\d.]*)(?:\\s|$)`))?.[1]);
      // `h-9 w-9 s640:w-auto` stops being a square, so a size that changes with the screen is not checked.
      const square = !/:(?:w|h|size)-/.test(name) && (/(?:^|\s)size-\d/.test(name) || (w !== undefined && w === h));
      if (square && el.matches(".rounded-full") && Math.abs((el as HTMLElement).offsetWidth - (el as HTMLElement).offsetHeight) > 2) {
        out.add(`squashed to ${Math.round(box.width)}x${Math.round(box.height)}: ${describe(el)}`);
      }
      // Images of other hosts are the network's business, not the layout's.
      if (el instanceof HTMLImageElement && el.complete && !el.naturalWidth && el.currentSrc && !/^https?:/.test(el.currentSrc.replace(location.origin, ""))) {
        out.add(`broken image: ${el.currentSrc.slice(0, 100)} ${describe(el)}`);
      }
    }
    return [...out];
  });
}

/** Text no reader should see: programming values, half an emoji, and counts that do not agree with their word. */
export function textProblems(text: string): string[] {
  const rules: [string, RegExp][] = [
    ["raw value", /\b(?:NaN|undefined|Invalid Date)\b|\[object \w+\]|\uFFFD/g],
    ["half a character", /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g],
    ["singular count", /(?<![\d.,:/-])1 (?:new |unread |open |failed |published |live )?(?:items|posts|users|people|inquiries|entries|rows|works|projects|skills|services|sections|events|replies|messages|files|requests|failures|times|minutes|hours|days|topics|sessions|members|results|tokens|calls|questions|checks|monitors|products|emails|clients|webhooks)\b/gi],
    ["plural shortcut", /\b[a-z]{3,}\((?:s|es|ies)\)/gi],
    ["ungrouped amount", /[$€£]\d{4,}/g],
  ];
  return rules.flatMap(([rule, pattern]) => [...new Set(text.match(pattern) ?? [])].map((hit) => `${rule}: "${hit}"`));
}
