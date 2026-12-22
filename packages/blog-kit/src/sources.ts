import { defuse } from "@sahan-sac/ai-core/guard";

// Post sources: existing items a writer selects so the AI writes accurately
// about them. Pure and browser-safe. Each kind has one interface (its approved
// fields) and one function that copies those fields by name into text. A record
// is never spread or serialised, so a column added later cannot reach a prompt.
//
// Preview and send both call buildSourcesText(), and its text is already in the
// form wrapUserData() sends, so what the writer reads is what the model gets.

/** Anyone who may use the AI helpers can select these. The Topic queue accepts only these. */
export const PUBLIC_SOURCE_KINDS = ["work", "experience", "skill", "service", "repository", "package", "post", "feedback"] as const;
/** Developer only (#157). Refused for everyone until then. */
export const PRIVATE_SOURCE_KINDS = ["privateRepository", "unpublishedWork", "unpublishedPost", "lead", "adminNote"] as const;
export const POST_SOURCE_KINDS = [...PUBLIC_SOURCE_KINDS, ...PRIVATE_SOURCE_KINDS] as const;

export type PublicSourceKind = (typeof PUBLIC_SOURCE_KINDS)[number];
export type PrivateSourceKind = (typeof PRIVATE_SOURCE_KINDS)[number];
export type PostSourceKind = (typeof POST_SOURCE_KINDS)[number];

/** All that is ever stored or sent to the server about a source: never a name or content. */
export interface PostSourceRef {
  kind: PostSourceKind;
  id: string;
}

export const isPublicSourceKind = (kind: string): kind is PublicSourceKind => (PUBLIC_SOURCE_KINDS as readonly string[]).includes(kind);
export const isPrivateSourceKind = (kind: string): kind is PrivateSourceKind => (PRIVATE_SOURCE_KINDS as readonly string[]).includes(kind);

export const sourceKey = (ref: PostSourceRef): string => `${ref.kind}:${ref.id}`;

/** Most sources one post may use, and the longest text one of them adds. */
export const MAX_SOURCES = 10;
export const MAX_SOURCE_LENGTH = 4000;
const SEPARATOR = "\n\n---\n\n";
/** The longest text buildSourcesText() can return, so the prompt never cuts what was previewed. */
export const MAX_SOURCES_LENGTH = MAX_SOURCES * MAX_SOURCE_LENGTH + (MAX_SOURCES - 1) * SEPARATOR.length;
const SHORTENED = "\n[shortened]";

// ─── Approved fields per kind ──────────────────────────────────────────────

export interface WorkSource {
  title: string;
  tagline?: string | null;
  description?: string | null;
  role?: string | null;
  organization?: string | null;
  organizationUrl?: string | null;
  category?: string | null;
  status?: string | null;
  year?: string | null;
  platforms?: readonly string[];
  tech?: readonly string[];
  /** The links the public page offers, already checked as safe. */
  links?: readonly { kind: string; url: string; label?: string }[];
  /** Site path of its page, e.g. "/works/slug". */
  path?: string | null;
}

export interface ExperienceSource {
  role: string;
  company: string;
  companyUrl?: string | null;
  period?: string | null;
  type?: string | null;
  location?: string | null;
  highlights?: readonly string[];
}

export interface SkillSource {
  name: string;
  type?: string | null;
  group?: string | null;
}

export interface ServiceSource {
  name: string;
  group?: string | null;
  description?: string | null;
  done?: { title: string; href?: string; list: readonly { name: string; count: number }[] } | null;
}

export interface RepositorySource {
  name: string;
  description?: string | null;
  languages?: readonly string[];
  topics?: readonly string[];
  url?: string | null;
}

export interface PackageSource {
  name: string;
  version?: string | null;
  description?: string | null;
  url?: string | null;
}

export interface EarlierPostSource {
  title: string;
  excerpt?: string | null;
  text?: string | null;
  /** Site path of the post, e.g. "/updates/slug". */
  path?: string | null;
}

/** Never the email: it has no field here. */
export interface FeedbackSource {
  name: string;
  role?: string | null;
  message: string;
}

/** `Label: value` lines, leaving out what is empty. */
function lines(rows: ReadonlyArray<readonly [label: string, value: string | null | undefined]>): string {
  return rows.flatMap(([label, value]) => (value?.trim() ? [`${label}: ${value.trim()}`] : [])).join("\n");
}
const list = (values: readonly string[] | undefined) => values?.join(", ");

export function workText(item: WorkSource): string {
  return lines([
    ["Work", item.title],
    ["Summary", item.tagline],
    ["Role", item.role],
    ["Organization", item.organization],
    ["Organization link", item.organizationUrl],
    ["Category", item.category],
    ["Status", item.status],
    ["Year", item.year],
    ["Platforms", list(item.platforms)],
    ["Technologies", list(item.tech)],
    ["Page", item.path],
    ["Links", item.links?.map((link) => `${link.label ?? link.kind} ${link.url}`).join(", ")],
    ["Description", item.description],
  ]);
}

export function experienceText(item: ExperienceSource): string {
  return lines([
    ["Experience", `${item.role} at ${item.company}`],
    ["Company link", item.companyUrl],
    ["Period", item.period],
    ["Type", item.type],
    ["Location", item.location],
    ["Highlights", item.highlights?.map((highlight) => `\n- ${highlight}`).join("")],
  ]);
}

export function skillText(item: SkillSource): string {
  return lines([
    ["Skill", item.name],
    ["Type", item.type],
    ["Group", item.group],
  ]);
}

export function serviceText(item: ServiceSource): string {
  return lines([
    ["Service", item.name],
    ["Group", item.group],
    ["Description", item.description],
    [item.done?.title ?? "", item.done?.list.map((entry) => `${entry.name} (${entry.count})`).join(", ")],
    ["Link", item.done?.href],
  ]);
}

export function repositoryText(item: RepositorySource): string {
  return lines([
    ["Repository", item.name],
    ["Description", item.description],
    ["Languages", list(item.languages)],
    ["Topics", list(item.topics)],
    ["Link", item.url],
  ]);
}

export function packageText(item: PackageSource): string {
  return lines([
    ["Package", item.name],
    ["Version", item.version],
    ["Description", item.description],
    ["Link", item.url],
  ]);
}

export function earlierPostText(item: EarlierPostSource): string {
  return lines([
    ["Earlier post", item.title],
    ["Summary", item.excerpt],
    ["Page", item.path],
    ["Text", item.text],
  ]);
}

export function feedbackText(item: FeedbackSource): string {
  return lines([
    ["Client feedback from", item.name],
    ["Role", item.role],
    ["Message", item.message],
  ]);
}

// ─── The one builder ───────────────────────────────────────────────────────

/** Text exactly as the prompt carries it: no control characters or forged fence markers, and within the per-source cap. */
export function finalSourceText(text: string): string {
  const clean = defuse(text).trim();
  return clean.length <= MAX_SOURCE_LENGTH ? clean : clean.slice(0, MAX_SOURCE_LENGTH - SHORTENED.length).replace(/[\uD800-\uDBFF]$/, "") + SHORTENED;
}

/** The sources part of a prompt. Items keep the order the writer chose. */
export function buildSourcesText(texts: readonly string[]): string {
  return defuse(
    texts
      .slice(0, MAX_SOURCES)
      .map(finalSourceText)
      .filter(Boolean)
      .join(SEPARATOR),
  );
}

/** SHA-256 (hex) of a preview's text. Sending needs it, so text that changed since the preview is refused. */
export async function sourcesDigest(text: string): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

// ─── What preview and send answer ──────────────────────────────────────────

export interface SourcePreviewItem extends PostSourceRef {
  /** Its name, for the preview's heading and Remove button. */
  label: string;
  /** This item's part of `text`. */
  text: string;
}

export interface SourcesPreview {
  /** The whole text, exactly as sent. Empty when no source is left. */
  text: string;
  digest: string;
  items: SourcePreviewItem[];
  /** Not public any more, unknown, refused or unreadable: one answer for all four, so none of them is confirmed. */
  dropped: PostSourceRef[];
}

/** One entry of the picker: enough to choose, never a body. */
export interface SourceOption extends PostSourceRef {
  label: string;
  detail?: string;
}
