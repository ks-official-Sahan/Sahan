import type { KnowledgeFilter, KnowledgeKind, KnowledgePartRow } from "@/lib/data/knowledge";
import { KNOWLEDGE_KINDS } from "@/lib/data/knowledge";
import type { Permission } from "@/lib/auth/permissions";

// The Knowledge page's URL state (?kind, ?state, ?q, ?page) and where each part's original is edited.

export const KNOWLEDGE_PAGE_SIZE = 25;
export const KNOWLEDGE_PATH = "/admin/chatbot/knowledge";

export interface KnowledgeListParams {
  kind?: KnowledgeKind;
  state?: "usable" | "blocked";
  q: string;
  page: number;
}

type Raw = Record<string, string | string[] | undefined>;
const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

/** Anything malformed falls back to the default instead of failing the page. */
export function parseKnowledgeListParams(raw: Raw): KnowledgeListParams {
  const state = one(raw.state);
  return {
    kind: KNOWLEDGE_KINDS.find((kind) => kind === one(raw.kind)),
    state: state === "usable" || state === "blocked" ? state : undefined,
    q: (one(raw.q) ?? "").trim().slice(0, 200),
    page: Math.max(1, Math.min(10_000, parseInt(one(raw.page) ?? "1", 10) || 1)),
  };
}

export const knowledgeFilter = ({ kind, state, q, page }: KnowledgeListParams): KnowledgeFilter => ({
  kind,
  blocked: state ? state === "blocked" : undefined,
  query: q || undefined,
  limit: KNOWLEDGE_PAGE_SIZE,
  offset: (page - 1) * KNOWLEDGE_PAGE_SIZE,
});

export function knowledgeHref({ kind, state, q, page }: KnowledgeListParams): string {
  const search = new URLSearchParams();
  if (kind) search.set("kind", kind);
  if (state) search.set("state", state);
  if (q) search.set("q", q);
  if (page > 1) search.set("page", String(page));
  const query = search.toString();
  return query ? `${KNOWLEDGE_PATH}?${query}` : KNOWLEDGE_PATH;
}

/** Where the original is edited, and what a person needs to open it. The owner part comes from the site's own code. */
export function originalOf({ kind, refId }: Pick<KnowledgePartRow, "kind" | "refId">, groupOf: ReadonlyMap<string, string>): { href: string; permission: Permission } | null {
  const id = encodeURIComponent(refId);
  const group = groupOf.get(refId);
  switch (kind) {
    case "owner":
      return null;
    case "training":
      return { href: `/admin/chatbot/training/${id}`, permission: "manageChatbotTraining" };
    case "page":
      return { href: `/admin/content/${id}`, permission: "editPages" };
    case "work":
      return { href: `/admin/works/projects/${id}`, permission: "editCollections" };
    case "experience":
      return { href: `/admin/works/experience/${id}`, permission: "editCollections" };
    // These two are edited inside their group; the services summary belongs to none.
    case "service":
      return { href: group ? `/admin/works/services/${encodeURIComponent(group)}` : "/admin/works/services", permission: "editCollections" };
    case "skill":
      return { href: group ? `/admin/works/skills/${encodeURIComponent(group)}` : "/admin/works/skills", permission: "editCollections" };
    case "repository":
    case "package":
      return { href: "/admin/api-clients", permission: "manageApiClients" };
    case "post":
      return { href: `/admin/blog/${id}`, permission: "editBlog" };
    case "feedback":
      return { href: `/admin/feedback/${id}`, permission: "feedback:read" };
  }
}
