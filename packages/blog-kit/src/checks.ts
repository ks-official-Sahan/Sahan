import { findSecrets } from "@sahan-sac/ai-core/guard";

// The rules of the check before publishing that need no AI and no network.
// Pure: the caller parses the HTML, fetches the links and loads earlier posts.
// A finding only warns; nothing here can block a publish.

export type CheckKind =
  | "secret"
  | "private-link"
  | "admin-link"
  | "email"
  | "phone"
  | "missing-alt"
  | "broken-link"
  /** A site that refuses automatic checks, a timeout, or a link over the limit: unknown, not broken. */
  | "unchecked-link"
  | "overlap"
  /** Found by the host: the post may name or link to a private Post source. Never says which. */
  | "private-source"
  /** The host could not look for a private Post source: unknown, not clean. */
  | "unchecked-source"
  /** From the claims check, which uses AI: a hint, never proof. */
  | "unsupported-claim";

export type CheckField = "title" | "excerpt" | "content" | "coverAlt" | "seoTitle" | "seoDescription";

/** Public fields that hold no prose: only the private source check reads them. */
export type CheckMetaField = "slug" | "category" | "tags";

/** Where a finding is: a field and, when known, the exact text, link address or image address in it. */
export interface CheckPlace {
  field: CheckField | CheckMetaField;
  text?: string;
  href?: string;
  src?: string;
}

export interface CheckFinding {
  kind: CheckKind;
  /** One sentence for the writer. Never repeats a secret. */
  message: string;
  place: CheckPlace;
  /** Another page worth opening, such as the earlier post an overlap is with. */
  relatedUrl?: string;
}

/** What a finished check returns. A check that failed returns nothing: the screen then says it did not run. */
export interface CheckResult {
  findings: CheckFinding[];
}

export interface CheckablePost {
  /** Plain text per field; the body keeps one line per block. */
  texts: Partial<Record<CheckField, string>>;
  /** Every link in the body, as written. */
  links: { href: string }[];
  /** Every image in the body. */
  images: { src: string; alt: string }[];
  hasCover: boolean;
}

export interface EarlierPost {
  title: string;
  /** The opening of the post. */
  text: string;
  url: string;
}

export interface CheckRules {
  /** The site's own origins. The first one resolves links without a host. */
  siteOrigins: string[];
  ownEmails: string[];
  ownPhones: string[];
  /** True for a loopback, private-range or internal-only host name. */
  isPrivateHost: (host: string) => boolean;
  earlier: EarlierPost[];
}

const URL_TEXT =
  /(?<![\w.@/-])(?:https?:\/\/[^\s<>"'`]+|(?:localhost(?=\/|:\d)|\d{1,3}(?:\.\d{1,3}){3}(?!\.?\w)|(?:[\w-]{1,63}\.){1,8}[a-z]{2,24}(?=\/|:\d))(?::\d{1,5})?(?:\/[^\s<>"'`]*)?)/gi;
const EMAIL = /(?<![\w.%+-])[a-z0-9._%+-]{1,64}@(?:[a-z0-9-]{1,63}\.){1,8}[a-z]{2,24}(?![\w-])/gi;
/** Addresses reserved for documentation, and the user name of a git remote. */
const EXAMPLE_EMAIL = /^git@|[@.]example\.(?:com|org|net)$|\.(?:example|test|invalid)$/i;
/** International or leading-zero numbers, or the 3-3-4 form. Plain long numbers and dates pass. */
const PHONE = /(?<![\w.+/=-])(?:(?:\+\d|\(?0\d)[\d ().\u00a0-]{6,20}\d|\(?\d{3}\)?[ .\u00a0-]\d{3}[ .\u00a0-]\d{4})(?![\w-])/g;

function samePhone(found: string, own: string): boolean {
  const digits = found.replace(/\D/g, "").replace(/^0+/, "");
  // A local form (077…) is the end of the international one (+94 77…).
  return digits.length >= 8 && own.replace(/\D/g, "").endsWith(digits);
}

function toUrl(raw: string, base?: string): URL | null {
  try {
    return new URL(raw, base);
  } catch {
    return null;
  }
}

const isWeb = (url: URL) => url.protocol === "https:" || url.protocol === "http:";

function urlProblem(url: URL, rules: CheckRules): { kind: CheckKind; message: string } | null {
  if (url.username || url.password) return { kind: "private-link", message: "This link contains a user name or password." };
  if (rules.isPrivateHost(url.hostname)) return { kind: "private-link", message: "This link points to a private or local address." };
  if (!rules.siteOrigins.some((origin) => toUrl(origin)?.host === url.host)) return null;
  if (/^\/(?:api\/)?admin(?:\/|$)/i.test(url.pathname)) return { kind: "admin-link", message: "This link points to the admin panel." };
  if (/^\/preview(?:\/|$)/i.test(url.pathname)) return { kind: "private-link", message: "This is a private preview link." };
  return null;
}

const STOP_WORDS = new Set("a an and are as at be by for from how i in into is it my of on or our the this that to we what when why with you your".split(" "));

const words = (text: string) => text.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];

/** Shared part of two titles, 0 to 1, ignoring small words. */
function titleOverlap(a: string, b: string): number {
  const left = new Set(words(a).filter((word) => !STOP_WORDS.has(word)));
  const right = new Set(words(b).filter((word) => !STOP_WORDS.has(word)));
  const shared = [...left].filter((word) => right.has(word)).length;
  return shared === 0 ? 0 : shared / (left.size + right.size - shared);
}

const RUN = 5;
function wordRuns(text: string): Set<string> {
  const list = words(text);
  return new Set(list.slice(0, Math.max(0, list.length - RUN + 1)).map((_, index) => list.slice(index, index + RUN).join(" ")));
}

function overlapFindings(post: CheckablePost, earlier: EarlierPost[]): CheckFinding[] {
  const title = post.texts.title ?? "";
  const body = wordRuns(post.texts.content ?? "");
  return earlier.flatMap((other): CheckFinding[] => {
    const opening = [...wordRuns(other.text)];
    const copied = opening.length > 0 && opening.filter((run) => body.has(run)).length / opening.length >= 0.3;
    if (!copied && titleOverlap(title, other.title) < 0.6) return [];
    const message = copied ? `This post repeats text from "${other.title}".` : `The title is close to an earlier post, "${other.title}".`;
    return [{ kind: "overlap", message, place: { field: "title" }, relatedUrl: other.url }];
  });
}

/** Every rule that needs no network, for one post. */
export function checkPost(post: CheckablePost, rules: CheckRules): CheckFinding[] {
  const findings: CheckFinding[] = [];
  const seen = new Set<string>();
  const add = (value: string, finding: CheckFinding) => {
    const key = `${finding.kind} ${value}`;
    if (seen.has(key)) return;
    seen.add(key);
    findings.push(finding);
  };
  const ownEmails = new Set(rules.ownEmails.map((email) => email.toLowerCase()));

  const scanSecrets = (text: string, place: (match: string) => CheckPlace) => {
    for (const match of findSecrets(text)) add(match, { kind: "secret", message: "This looks like a secret key or token.", place: place(match) });
  };
  const scanEmails = (text: string, place: (match: string) => CheckPlace) => {
    for (const [match] of text.matchAll(EMAIL)) {
      if (ownEmails.has(match.toLowerCase()) || EXAMPLE_EMAIL.test(match)) continue;
      add(match.toLowerCase(), { kind: "email", message: `Email address: ${match}`, place: place(match) });
    }
  };
  const scanPhones = (text: string, place: (match: string) => CheckPlace) => {
    for (const [match] of text.matchAll(PHONE)) {
      const digits = match.replace(/\D/g, "");
      if (digits.length < 9 || digits.length > 15 || rules.ownPhones.some((own) => samePhone(match, own))) continue;
      add(digits, { kind: "phone", message: `Phone number: ${match}`, place: place(match) });
    }
  };
  const scanText = (text: string, place: (match: string) => CheckPlace) => {
    scanSecrets(text, place);
    for (const [match] of text.matchAll(URL_TEXT)) {
      const raw = match.replace(/(?<![.,;:!?)\]}])[.,;:!?)\]}]+$/, "");
      const url = toUrl(/^https?:/i.test(raw) ? raw : `http://${raw}`);
      const problem = url && urlProblem(url, rules);
      if (problem) add(url.host + url.pathname + url.search, { ...problem, place: place(raw) });
    }
    // Digits or an @ inside a web address are not a phone number or an email.
    const prose = text.replace(URL_TEXT, " ");
    scanEmails(prose, place);
    scanPhones(prose, place);
  };

  for (const [field, text] of Object.entries(post.texts) as [CheckField, string][]) {
    scanText(text, (match) => ({ field, text: match }));
  }

  for (const { href } of post.links) {
    const place = () => ({ field: "content" as const, href });
    let decoded = href;
    try {
      decoded = decodeURIComponent(href);
    } catch {
      // A stray % in the address: scan it as written.
    }
    scanSecrets(decoded, place);
    if (/^tel:/i.test(href)) scanPhones(decoded.slice(4), place);
    const url = toUrl(href, rules.siteOrigins[0]);
    const problem = url && isWeb(url) ? urlProblem(url, rules) : null;
    if (url && problem) add(url.host + url.pathname + url.search, { ...problem, place: place() });
    else scanEmails(decoded.replace(/^mailto:/i, ""), place);
  }

  post.images.forEach(({ src, alt }, index) => {
    if (alt.trim()) scanText(alt, () => ({ field: "content", src }));
    // The public page leaves out an image without a description (sanitizeRich).
    else add(String(index), { kind: "missing-alt", message: "This image has no description, so readers will not see it.", place: { field: "content", src } });
  });
  if (post.hasCover && !post.texts.coverAlt?.trim()) {
    add("cover", { kind: "missing-alt", message: "The featured image has no description.", place: { field: "coverAlt" } });
  }

  return [...findings, ...overlapFindings(post, rules.earlier)];
}

/** The web links worth fetching, once each. A private, admin or preview link is already a finding and is never fetched. */
export function linksToFetch(post: CheckablePost, rules: CheckRules): { href: string; url: string }[] {
  const byUrl = new Map<string, string>();
  for (const { href } of post.links) {
    if (href.startsWith("#")) continue;
    const url = toUrl(href, rules.siteOrigins[0]);
    if (!url || !isWeb(url) || urlProblem(url, rules)) continue;
    url.hash = "";
    if (!byUrl.has(url.href)) byUrl.set(url.href, href);
  }
  return [...byUrl].map(([url, href]) => ({ href, url }));
}
