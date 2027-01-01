import { findSecrets } from "@sahan-sac/ai-core/guard";

import { stripTags } from "./chart";
import { repositoryText, workText, type PrivateSourceKind, type RepositorySource, type WorkSource } from "./sources";

// What a private Post source may send, and what its text may not contain.
// Pure. Patterns cannot find every name, so the developer still reads and
// confirms the result (lib/blog/sources/core.ts).

/** What the row itself says about a person: removed wherever it appears. */
export interface KnownPerson {
  name?: string | null;
  email?: string | null;
  phone?: string | null;
}

export interface RedactOptions {
  person?: KnownPerson;
  /** Leads and admin notes: also removes names after a greeting or sign-off, and company names. */
  people?: boolean;
}

/** Three times what one source may send (MAX_SOURCE_LENGTH), so what is removed rarely shortens the result. */
const MAX_REDACT_LENGTH = 12_000;

const mark = (what: string) => `[${what} removed]`;
const MARK = /\[(?:secret|link|email|phone|address|name|company|path|code|id) removed\]/;

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Characters that hide a word from a pattern: compatibility forms, and invisible ones. */
const plain = (text: string) => text.normalize("NFKC").replace(/[\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff]/g, "");

/** Longer than any word: a key, a token or encoded data. Removed first, so no pattern scans it. */
const BLOB = /\S{300,}/g;
const FENCED_CODE = /(```|~~~)[\s\S]*?(?:\1|$)/g;
const CODE_LINE = /^[ \t]*(?:(?:import|export|const|let|var|function|class|def|return|if|for|while|public|private|package|using|from)\b.*[;{}=]|#include\b.*|.*(?:=>|[;{}])[ \t]*$|[@+-]{3}\s.*)$/;
const GIT_REMOTE = /[\w.-]+@[\w.-]+:[^\s\]]+/g;
const LINK = /(?:[a-z][a-z0-9+.-]*:\/\/|mailto:|tel:|www\.)[^\s\]]+/gi;
const EMAIL = /[\p{L}\p{N}._%+'-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*/giu;
const SPELLED_EMAIL = /[\w.+-]+\s*[[(]\s*at\s*[\])]\s*[\w-]+(?:\s*(?:\.|[[(]\s*dot\s*[\])])\s*\w+)+/gi;
const PATH = /(?:[a-z]:\\[^\s\]]+|(?<![\w\]])~?\.{0,2}\/[\w.@-]+(?:\/[\w.@-]*)*|(?:[\w.@-]+\/){2,}[\w.@-]*|[\w.@-]+\/[\w@-]+\.[\w.-]+)/gi;
const HOST = /(?:\blocalhost\b|\b\d{1,3}(?:\.\d{1,3}){3}\b|(?<![0-9a-f:])(?:[0-9a-f]{0,4}:){3,7}[0-9a-f]{1,4}\b)(?::\d+)?(?:\/[^\s\]]*)?/gi;
/** A bare domain or a file name: both have to go, and they look the same. */
const DOTTED = /(?<![\p{L}\p{N}_-])(?:[\p{L}\p{N}_-]+\.)+\p{L}[\p{L}\p{N}]{1,23}(?:[/:?#][^\s\]]*)?/giu;
const DOTFILE = /(?<![\p{L}\p{N}_.)\]])\.(?!net\b)[a-z][\w-]{2,}(?:\.\w+)*/giu;
/** Technologies written like a file name. */
const TECHNOLOGIES = new Set(["next.js", "node.js", "vue.js", "nuxt.js", "react.js", "three.js", "express.js", "nest.js", "d3.js", "chart.js", "asp.net", "socket.io"]);
const COMMIT = /\b(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7,64}\b/gi;
const PHONE = /(?<![\p{L}\p{N}])[+(]*\p{Nd}(?:[\s().\-–/]{0,3}\p{Nd}){6,}(?![\p{L}\p{N}])/gu;
const DATES = /^(?:(?:19|20)\d\d\s?[-–/]\s?(?:19|20)\d\d|(?:19|20)\d\d[-/.]\d\d?[-/.]\d\d?)$/;
const STREET = /(?:\b[Nn]o\.?\s*)?\b\d{1,5}[\w/-]*,?\s+(?:[A-Z][\w'.]*\s+){1,4}(?:Street|St|Road|Rd|Avenue|Ave|Lane|Ln|Drive|Dr|Mawatha|Place|Boulevard|Blvd|Court|Square|Way|Gardens|Terrace)\b\.?/g;

const NAME = "(?!I\\b)\\p{Lu}[\\p{L}\\p{M}'.-]*(?:[ \\t]+\\p{Lu}[\\p{L}\\p{M}'.-]*){0,3}";
const INTRODUCED = new RegExp(`((?:\\b(?:[Mm]y name is|[Nn]ame:|I am|I[’']m|[Tt]his is|[Dd]ear|[Hh]i|[Hh]ello|[Cc]lient:|[Cc]ontact:)[ \\t]+)|(?:\\b(?:[Rr]egards|[Tt]hanks|[Tt]hank you|[Ss]incerely|[Cc]heers|[Bb]est|[Yy]ours)[,.!]?\\s*\\n\\s*))${NAME}`, "gu");
const TITLED = new RegExp(`\\b(?:Mr|Mrs|Ms|Miss|Dr|Prof|Rev)\\.?[ \\t]+${NAME}`, "gu");
const COMPANY = /(?:\p{Lu}[\p{L}\p{N}&'.-]*[ \t]+){1,5}(?:\((?:Pvt|Private)\)[ \t]*)?(?:Ltd|Limited|Inc|LLC|LLP|PLC|GmbH|Corp|Corporation|Pty|Pvt|Holdings|Company)\b\.?/gu;

/** Not a person's name, and ordinary words in a message. */
const SHARED_MAILBOX = /^(?:info|web|website|contact|hello|admin|sales|support|mail|team|office|help|me|hi)$/i;

/** The parts of a person's details worth removing, longest first so a full name goes before its parts. */
function personParts({ name, email, phone }: KnownPerson): Array<readonly [part: string, what: string]> {
  const [local = "", domain = ""] = plain(email ?? "").split("@");
  const names = [plain(name ?? "").trim(), ...plain(name ?? "").split(/[^\p{L}\p{M}\p{N}]+/u), ...local.split(/[^\p{L}\p{N}]+/u).filter((part) => !SHARED_MAILBOX.test(part))];
  // The name of a company is often only in the address: jo@acme-studio.com.
  const companies = domain.split(".").slice(0, -1).flatMap((label) => [label, label.replaceAll("-", " ")]).filter((label) => !/^(?:com?|net|org|gov|edu|ac)$/i.test(label));
  return [
    ...[...names, ...companies].filter((part) => part.length >= 2).map((part) => [part, "name"] as const),
    ...(phone?.trim() ? [[plain(phone).trim(), "phone"] as const] : []),
  ].sort(([a], [b]) => b.length - a.length);
}

function redactOnce(input: string, { person, people }: RedactOptions): string {
  let text = input.replace(BLOB, mark("code"));
  // Text already replaced is left alone, so a person called "Link" cannot break a mark.
  const replace = (pattern: RegExp, by: string | ((match: string, ...groups: string[]) => string)) => {
    text = text
      .split(new RegExp(`(${MARK.source})`))
      .map((part, index) => (index % 2 ? part : typeof by === "string" ? part.replace(pattern, () => by) : part.replace(pattern, by)))
      .join("");
  };

  for (const secret of findSecrets(text).sort((a, b) => b.length - a.length)) text = text.replaceAll(secret, mark("secret"));
  text = text.replace(FENCED_CODE, mark("code"));
  text = text.split("\n").map((line) => (CODE_LINE.test(line) ? mark("code") : line)).join("\n");
  replace(LINK, mark("link"));
  replace(GIT_REMOTE, mark("link"));
  replace(SPELLED_EMAIL, mark("email"));
  replace(EMAIL, mark("email"));
  if (person) {
    for (const [part, what] of personParts(person)) {
      replace(new RegExp(`(?<![\\p{L}\\p{N}])${escape(part)}(?![\\p{L}\\p{N}])`, "giu"), mark(what));
    }
  }
  replace(HOST, mark("link"));
  replace(PATH, mark("path"));
  replace(DOTTED, (match) => (TECHNOLOGIES.has(match.toLowerCase()) ? match : mark("link")));
  replace(DOTFILE, mark("path"));
  replace(STREET, mark("address"));
  replace(COMMIT, mark("id"));
  replace(PHONE, (match) => (DATES.test(match) ? match : mark("phone")));
  if (people) {
    replace(COMPANY, mark("company"));
    replace(TITLED, mark("name"));
    replace(INTRODUCED, (_match, before) => `${before}${mark("name")}`);
  }
  return text;
}

/** Removes secrets, code, links, file names, addresses, emails and phone numbers. Run it on edited text too. */
export function redactPrivate(text: string, options: RedactOptions = {}): string {
  const all = plain(text);
  // The cut drops its last word: half an address matches no pattern.
  let current = all.length > MAX_REDACT_LENGTH ? all.slice(0, MAX_REDACT_LENGTH).replace(/\S*$/, "") : all;
  // A replacement can join two parts into something new. shortcut: five passes, raise it if text ever needs more.
  for (let pass = 0; pass < 5; pass++) {
    const next = redactOnce(current, options);
    if (next === current) break;
    current = next;
  }
  return current;
}

// ─── Approved fields of each private kind. None of them has a link field. ────

/** Read by the model with the source, and by the developer in the preview. */
const PRIVATE_NOTE = "Private source. Use it as background only: never name it, quote it or link to it.";

const noted = (text: string) => `${PRIVATE_NOTE}\n${text}`;

export const privateRepositoryText = ({ name, description, languages, topics }: Omit<RepositorySource, "url">): string =>
  noted(repositoryText({ name, description, languages, topics }));

export const unpublishedWorkText = (item: Omit<WorkSource, "links" | "path" | "organizationUrl">): string =>
  noted(workText({
    title: item.title,
    tagline: item.tagline,
    description: item.description,
    role: item.role,
    organization: item.organization,
    category: item.category,
    status: item.status,
    year: item.year,
    platforms: item.platforms,
    tech: item.tech,
  }));

export const unpublishedPostText = ({ title, excerpt, text }: { title: string; excerpt?: string | null; text?: string | null }): string =>
  noted([`Unpublished post: ${title.trim()}`, excerpt?.trim() && `Summary: ${excerpt.trim()}`, text?.trim() && `Text: ${text.trim()}`].filter(Boolean).join("\n"));

export const leadText = ({ topic, message }: { topic?: string | null; message: string }): string =>
  noted([topic?.trim() && `Topic: ${topic.trim()}`, `Message: ${message.trim()}`].filter(Boolean).join("\n"));

export const adminNoteText = ({ notes }: { notes: string }): string => noted(`Note: ${notes.trim()}`);

// ─── The output check ────────────────────────────────────────────────────────

/** What a private source's name and links look like. Server only: never send, log or store it. */
export interface SourceWatch {
  names: readonly string[];
  /** Addresses or site paths. */
  links: readonly string[];
}

/** Never holds the name or link that was found. */
export interface SourceMention {
  kind: PrivateSourceKind;
  id: string;
  /** "unknown": the source is gone, so its name could not be looked for. */
  found: "name" | "link" | "unknown";
}

// Without Latin accents: a slug has "cafe-nord" for "Café Nord".
const words = (text: string) => plain(text).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();

const linkForm = (text: string) => plain(text).toLowerCase().replaceAll("&amp;", "&").replace(/^[a-z][a-z0-9+.-]*:\/\//, "").replace(/^www\./, "").replace(/[/?#]+$/, "");

/** Whether text or HTML names or links to a source, however the name is cased, spaced or split by tags. */
export function mentionIn(text: string, watch: SourceWatch): "name" | "link" | null {
  // Run by run, so one stray % cannot switch the decoding off for the whole text.
  const decoded = text.replace(/(?:%[0-9a-f]{2})+/gi, (run) => {
    try {
      return decodeURIComponent(run);
    } catch {
      return run;
    }
  });
  const raw = plain(decoded).toLowerCase().replaceAll("&amp;", "&");
  // A site path also counts after the site's own address.
  const linked = watch.links.map(linkForm).some((link) => link.length > 1 && new RegExp(`${link.startsWith("/") ? "" : "(?<![\\p{L}\\p{N}_])"}${escape(link)}(?![\\p{L}\\p{N}_-])`, "u").test(raw));
  if (linked) return "link";

  const variants = [words(decoded), words(stripTags(decoded))];
  const named = watch.names.map(words).some((name) => {
    if (!name) return false;
    const joined = name.replaceAll(" ", "");
    // "Secret Rocket", "secret-rocket" and "secretRocket" are one name. A short one must stand alone.
    return variants.some((variant) => ` ${variant} `.includes(` ${name} `) || (joined.length >= 6 && variant.replaceAll(" ", "").includes(joined)));
  });
  return named ? "name" : null;
}
