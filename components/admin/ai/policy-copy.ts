import type { PolicyAnswer, PolicyField } from "@/lib/ai/admin/policy";

// The words for a provider's paid use and prompt training.

export const POLICY_LABEL: Record<PolicyField, string> = { paidUse: "Paid use", promptTraining: "Prompt training" };
// The empty choice: paid use follows the environment; prompt training has no environment value, so it is "Not decided".
export const POLICY_EMPTY: Record<PolicyField, string> = { paidUse: "Follow the environment", promptTraining: "Not decided" };
export const POLICY_HELP: Record<PolicyField, string> = {
  paidUse: "Allows requests to this provider to cost money.",
  promptTraining: "Allows chat messages to be sent to this provider, which may train on them.",
};

/** What each answer does, for the confirmation. */
export const POLICY_CONFIRM: Record<PolicyField, Record<PolicyAnswer, (label: string) => { question: string; confirm: string }>> = {
  paidUse: {
    allowed: (label) => ({ question: `Allow paid use of ${label}? Requests to it may cost money.`, confirm: "Allow paid use" }),
    blocked: (label) => ({
      question: `Block paid use of ${label}? Its paid models are no longer used. Requests go to the next provider in the chain, or fail if there is none.`,
      confirm: "Block paid use",
    }),
    environment: (label) => ({
      question: `Follow the environment for paid use of ${label}? The answer saved here is removed, and the hosting settings decide whether requests may cost money.`,
      confirm: "Follow the environment",
    }),
  },
  promptTraining: {
    allowed: (label) => ({ question: `Allow prompt training by ${label}? Chat messages may be sent to it, and it may train on them.`, confirm: "Allow prompt training" }),
    blocked: (label) => ({
      question: `Block prompt training by ${label}? Chat messages are no longer sent to its models that may train on them.`,
      confirm: "Block prompt training",
    }),
    environment: (label) => ({
      question: `Leave prompt training by ${label} undecided? The answer saved here is removed, and the default rule for this provider applies until someone decides.`,
      confirm: "Leave undecided",
    }),
  },
};
