// Finds one media file's address in stored text and swaps it for another.
// Every use (the switch of a move, "is it still used", a late save) goes
// through this one matcher, so they never disagree. Pure: no database, no env.

import { isAbsoluteHttpsUrl } from "@/lib/cms/href";

export interface AddressChange {
  from: string;
  to: string;
}

interface Address {
  /** The part every written form of the address contains, for a cheap search first. */
  needle: string;
  /** Regular expression source with two groups: the transformation, and the format. */
  pattern: string;
  /** Set for a Cloudinary file, whose address can carry a transformation and another format. */
  cloudinary: { base: string; type: string; version: string; id: string; format: string } | null;
}

const CLOUDINARY = /^https:\/\/res\.cloudinary\.com\/([^/]+)\/(image|video|raw)\/upload\/(v\d+\/)?(.+)$/;
// Cloudinary's own parameter names, so a folder such as "my_files/" is not read as a transformation.
// A variable ("$width_200") stands beside them.
const PARAM = String.raw`(?:\$[A-Za-z][A-Za-z0-9]*|ac|af|ar|a|bo|br|b|cs|co|c|dl|dn|dpr|du|d|eo|e|fl|fn|fps|f|g|h|if|ki|l|o|pg|p|q|r|so|sp|t|u|vc|vs|w|x|y|z)_[^/,\s"'<>]+`;
const TRANSFORMATION = `(?:${PARAM}(?:,${PARAM})*/)*`;
const SIGNATURE = String.raw`(?:s--[\w-]+--/)?`;
const FORMATS = "jpe?g|jpe|png|webp|avif|gif|svg|hei[cf]|tiff?|bmp|ico|jxl|jp2|pdf|mp4|webm|mov|m4v|ogv|mkv|avi|m3u8|mpd|mp3|wav|ogg|m4a|aac|flac";
const FORMAT = new RegExp(String.raw`\.(?:${FORMATS})$`, "i");
/** What would make it a longer address. A full stop only counts when more follows it, as it also ends sentences. */
const END = String.raw`(?![\p{L}\p{N}_%~/+@=-]|\.[\p{L}\p{N}])`;

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

/** Refuses anything that is not a plain https file address, so a swap can never break out of an HTML attribute or match everything. */
function assertAddress(url: string): void {
  if (!isAbsoluteHttpsUrl(url) || new URL(url).pathname.length < 2 || /["'<>\\&?#]/.test(url)) {
    throw new Error("Not a media file address");
  }
}

function parse(url: string): Address {
  assertAddress(url);
  const match = CLOUDINARY.exec(url);
  if (!match) {
    const rest = url.slice("https://".length);
    return { needle: rest, pattern: `https?:\\/\\/${escape(rest)}()()${END}`, cloudinary: null };
  }
  const [, cloud, type, version = "", rest] = match;
  // A raw file's extension is part of its id and it has no other format.
  const format = type === "raw" ? "" : (FORMAT.exec(rest)?.[0] ?? "");
  const id = format ? rest.slice(0, -format.length) : rest;
  const base = `https://res.cloudinary.com/${cloud}/${type}/upload/`;
  const formats = type === "raw" ? "()" : `(\\.(?:${FORMATS}${format && `|${escape(format.slice(1))}`}))?`;
  return {
    needle: id,
    pattern: `https?:\\/\\/${escape(base.slice("https://".length))}${SIGNATURE}(${TRANSFORMATION})(?:v\\d+/)?${escape(id)}${formats}${END}`,
    cloudinary: { base, type, version, id, format },
  };
}

/** Text every written form of `url` contains, for a coarse search in the database. */
export const addressNeedle = (url: string): string => parse(url).needle;

export function usesAddress(text: string, url: string): boolean {
  const { needle, pattern } = parse(url);
  return text.includes(needle) && new RegExp(pattern, "u").test(text);
}

/** The new address in the form the old one was written: a transformation and format only carry over to the same kind of Cloudinary file. */
function rewritten(from: Address, to: Address, url: string, transformation: string, format: string | undefined): string {
  const target = to.cloudinary;
  if (!target || !from.cloudinary || target.type === "raw" || target.type !== from.cloudinary.type) return url;
  const asStored = (format ?? "") === from.cloudinary.format;
  return `${target.base}${transformation}${target.version}${target.id}${asStored ? target.format : (format ?? "")}`;
}

/** A function that applies every change to a text in one pass, so no address is changed twice. */
export function addressSwapper(changes: readonly AddressChange[]): (text: string) => string {
  const parsed = changes.map(({ from, to }) => ({ from: parse(from), to: parse(to), url: to }));
  return (text) => {
    const present = parsed.filter(({ from }) => text.includes(from.needle));
    if (present.length === 0) return text;
    const pattern = new RegExp(present.map(({ from }) => `(${from.pattern})`).join("|"), "gu");
    return text.replace(pattern, (_whole, ...groups: Array<string | undefined>) => {
      const index = present.findIndex((_, i) => groups[i * 3] !== undefined);
      const { from, to, url } = present[index];
      return rewritten(from, to, url, groups[index * 3 + 1] ?? "", groups[index * 3 + 2]);
    });
  };
}

/** Applies `change` to every string in a JSON value; `key` is the nearest property name. Returns the same object when nothing changed. */
export function mapStrings<T>(value: T, change: (text: string, key: string) => string, key = ""): T {
  if (typeof value === "string") return change(value, key) as T;
  if (Array.isArray(value)) {
    const next = value.map((item) => mapStrings(item, change, key));
    return next.some((item, i) => item !== value[i]) ? (next as T) : value;
  }
  if (value === null || typeof value !== "object" || Object.getPrototypeOf(value) !== Object.prototype) return value;
  const entries = Object.entries(value).map(([name, item]) => [name, item, mapStrings(item, change, name)] as const);
  return entries.some(([, before, after]) => before !== after) ? (Object.fromEntries(entries.map(([name, , after]) => [name, after])) as T) : value;
}

/**
 * The late-save correction: what someone saves from an editor opened before a
 * move, with every old address replaced. `to` must be where the file is now,
 * not where that one move put it: pairs are never chained. Run it on the raw
 * input, before validation and sanitizing. An address only typed in another
 * form (percent-encoded inside another address) is not found.
 */
export function correctAddresses<T>(value: T, changes: readonly AddressChange[]): T {
  return changes.length === 0 ? value : mapStrings(value, addressSwapper(changes));
}
