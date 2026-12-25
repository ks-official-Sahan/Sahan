// Apart from ./share-link so the editor's bundle does not carry node:crypto.

/** Lifetimes the editor offers, in days. */
export const SHARE_LINK_DAYS = [1, 7, 30] as const;
export type ShareLinkDays = (typeof SHARE_LINK_DAYS)[number];
