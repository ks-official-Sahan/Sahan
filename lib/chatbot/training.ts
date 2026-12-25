import type { ChatTrainingInput, ChatTrainingRow } from "@/lib/data/chat";

import { privateDetailIn } from "./private-details";
import { chatSite } from "./site";

// The rules for a Training entry that a person writes in the admin form.

// The site's own address and number in any usual form: +94 76-870-1148, 0768701148, wa.me/94768701148.
const [country, ...national] = chatSite.phoneDisplay.split(" ");
const spaced = (digits: string) => [...digits.replace(/\D/g, "")].join("[\\s().-]*");
const OWN_CONTACT = new RegExp(
  `(?<![\\w.+-])${chatSite.email.replace(/[.+]/g, "\\$&")}(?![\\w-]|\\.\\w)|(?<!\\d)(?:(?:\\+|00)?${spaced(country)}|0)[\\s().-]*${spaced(national.join(""))}(?![\\s().-]*\\d)`,
  "gi",
);

type Text = Pick<ChatTrainingInput, "question" | "answer">;

/** Field errors for a text that must not become public, or null. The site's own public contact details may stay. */
export function privateTrainingErrors(text: Text): Partial<Record<keyof Text, string>> | null {
  const errors: Partial<Record<keyof Text, string>> = {};
  for (const field of ["question", "answer"] as const) {
    const found = privateDetailIn(text[field].replace(OWN_CONTACT, " | "));
    if (found) errors[field] = `This looks like it holds ${found}. Remove it, then save again.`;
  }
  return Object.keys(errors).length > 0 ? errors : null;
}

/** What an audit row keeps of an entry: never its text, which must be gone once the entry is. */
export const trainingFacts = ({ category, priority, isActive }: ChatTrainingRow) => ({ category, priority, isActive });

export const trainingTextChanged = (before: Text, after: Text) => before.question !== after.question || before.answer !== after.answer;
