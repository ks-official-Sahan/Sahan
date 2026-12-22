// Shared by the settings page and the server, which checks the typed text again.

/** Conversations are deleted this many days after their last message (#178). */
export const CONVERSATION_KEEP_DAYS = 180;

export const WORDING_LIVE_TEXT = "privacy wording is live";

/** Names the number, so a confirmation made for one number never starts a deletion of another. */
export const startDeletionText = (count: number) => `delete ${count} conversation${count === 1 ? "" : "s"}`;

export const conversationCutoff = (now = Date.now()) => new Date(now - CONVERSATION_KEEP_DAYS * 24 * 60 * 60 * 1000);
