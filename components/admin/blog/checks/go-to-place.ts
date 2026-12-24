import type { CheckPlace } from "@sahan-sac/blog-kit/checks";

const FIELD_ID: Record<Exclude<CheckPlace["field"], "content">, string> = {
  title: "post-title",
  excerpt: "excerpt",
  coverAlt: "featured-image-alt",
  seoTitle: "seoTitle",
  seoDescription: "seoDescription",
  slug: "post-slug",
  category: "post-category",
  tags: "post-tags",
};

function goToInput(input: HTMLInputElement | HTMLTextAreaElement, needles: (string | undefined)[]) {
  // A collapsed sidebar card: open it first, a hidden field cannot take focus.
  const panel = input.closest<HTMLElement>("[id][hidden]");
  if (panel) document.querySelector<HTMLElement>(`[aria-controls="${CSS.escape(panel.id)}"]`)?.click();
  requestAnimationFrame(() => {
    input.focus();
    input.scrollIntoView({ block: "center" });
    const needle = needles.find((text) => text && input.value.includes(text));
    if (!needle) return;
    const start = input.value.indexOf(needle);
    input.setSelectionRange(start, start + needle.length);
    // Browsers do not scroll a text box to a selection made by script. Close enough by share of the text.
    input.scrollTop = (input.scrollHeight * start) / input.value.length - input.clientHeight / 2;
  });
}

/** The range that covers `text`, also when formatting splits it over several nodes. */
function findText(root: HTMLElement, text: string): Range | null {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes: { node: Node; start: number }[] = [];
  let all = "";
  while (walker.nextNode()) {
    nodes.push({ node: walker.currentNode, start: all.length });
    all += walker.currentNode.nodeValue ?? "";
  }
  const start = all.indexOf(text);
  if (start < 0) return null;
  const at = (offset: number) => nodes.findLast((entry) => entry.start <= offset)!;
  const first = at(start);
  const last = at(start + text.length - 1);
  const range = document.createRange();
  range.setStart(first.node, start - first.start);
  range.setEnd(last.node, start + text.length - last.start);
  return range;
}

/** Moves to a finding: focuses its field and selects the text, link or image when it is still there. */
export function goToPlace({ field, text, href, src }: CheckPlace) {
  if (field !== "content") {
    const input = document.getElementById(FIELD_ID[field]);
    if (input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement) goToInput(input, [text]);
    return;
  }

  const markdown = document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Post body, Markdown"]');
  if (markdown) {
    // Markdown escapes some characters of the text, such as the _ in a key.
    goToInput(markdown, [text, text?.replace(/[\\_*[\]`]/g, "\\$&"), href, src]);
    return;
  }

  const body = document.querySelector<HTMLElement>('[role="textbox"][aria-label="Post body"]');
  if (!body) return;
  body.focus({ preventScroll: true });
  const element =
    (href !== undefined && [...body.querySelectorAll("a")].find((link) => link.getAttribute("href") === href)) ||
    (src !== undefined && [...body.querySelectorAll("img")].find((image) => image.getAttribute("src") === src)) ||
    null;
  let range = text ? findText(body, text) : null;
  if (element) {
    range = document.createRange();
    if (href !== undefined) range.selectNodeContents(element);
    else range.selectNode(element);
  }
  if (!range) {
    body.scrollIntoView({ block: "center" });
    return;
  }
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
  (element ?? range.startContainer.parentElement)?.scrollIntoView({ block: "center" });
}
