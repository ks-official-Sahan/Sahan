// Text for a refused provider switch. Kept out of the "use server" action file, which may export only actions.

const STALE = "Someone else changed this. Review their change first.";
const UNEXPECTED = "Something went wrong. Please try again.";

/** The message for a refused switch; the same text the page shows for every refusal. */
export function switchMessage(error: string): string {
  if (error === "stale") return STALE;
  if (error === "step_up_needed") return "Unlock sensitive AI actions first.";
  if (error === "unreadable") return "The saved configuration could not be read. Try again in a moment.";
  if (error === "unknown_provider") return "That provider is not known.";
  if (error === "not_allowed") return "You cannot do that.";
  return UNEXPECTED;
}
