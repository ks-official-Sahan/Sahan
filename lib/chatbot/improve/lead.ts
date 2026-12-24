import "server-only";

import { trainingTerms } from "@sahan-sac/ai-core/policy";
import type { AiProvider } from "@sahan-sac/ai-core/providers";

import { startDraft, type DraftActor, type DraftDeps } from "@/lib/chatbot/draft-answers";
import type { Repos } from "@/lib/data";

import type { Proposal } from "./propose";
import { redactLead, wordsOf } from "./redact";

// A Draft answer proposed from a lead, only when a person asks for it (#180).
// The AI gets the redacted text and nothing else of the lead.

/** Only leads from the contact form. The chatbot form promises that no AI sees it, and a privacy request is never material. */
export const leadMayBeUsed = (source: string) => source === "contact-form";

/** Providers whose recorded terms say they do not train on what they receive. Unknown terms count as no permission. */
export const noTrainingProviders = (providers: readonly AiProvider[]) => providers.filter((provider) => trainingTerms(provider.group ?? provider.name).verdict === "no");

/** Kinds whose words are technologies and offers, never client names. */
const VOCABULARY = new Set(["skill", "service", "package"]);

export interface LeadDraftDeps extends DraftDeps {
  repos: Pick<Repos, "inquiries"> & { knowledge: Pick<Repos["knowledge"], "all"> };
  propose: (text: string) => Promise<Proposal>;
}

export type LeadDraftResult = { ok: true } | { ok: false; error: "lead_not_found" | "not_usable" | "nothing_left" | "ai_failed" };

export async function draftFromLead(input: { inquiryId: string; actor: DraftActor }, deps: LeadDraftDeps): Promise<LeadDraftResult> {
  const [lead, parts] = await Promise.all([deps.repos.inquiries.findById(input.inquiryId), deps.repos.knowledge.all(500)]);
  if (!lead) return { ok: false, error: "lead_not_found" };
  if (!leadMayBeUsed(lead.source)) return { ok: false, error: "not_usable" };
  const known = new Set(parts.filter(({ kind }) => VOCABULARY.has(kind)).flatMap(({ title, text }) => wordsOf(`${title} ${text}`)));
  const text = redactLead(lead, known);
  if (!text) return { ok: false, error: "nothing_left" };

  const proposal = await deps.propose(text);
  if (!proposal.ok) return { ok: false, error: "ai_failed" };
  const saved = await startDraft({ question: proposal.question, answer: proposal.answer, inquiryId: lead.id, actor: input.actor }, deps);
  return saved.ok ? { ok: true } : { ok: false, error: "lead_not_found" };
}
