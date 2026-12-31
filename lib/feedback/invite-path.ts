// Pure and free of imports: the page view beacon and the chat loader ship it to every public page.

const PREFIX = "/f/";

export const feedbackInvitePath = (token: string) => `${PREFIX}${token}`;

/** A Feedback invite page. Its path is a secret, so nothing may record it. */
export const isFeedbackInvitePath = (pathname: string) => pathname.startsWith(PREFIX);

/** The token of a Feedback invite path, or null for any other path. */
export const feedbackInviteToken = (pathname: string) => (isFeedbackInvitePath(pathname) ? pathname.slice(PREFIX.length).replace(/\/$/, "") : null);
