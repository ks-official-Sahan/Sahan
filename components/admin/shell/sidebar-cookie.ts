// Plain module, not "use client": a server file importing a constant from a
// client module gets a client reference, not the value.
/** Cookie the server reads, so the first paint already has the right width. */
export const SIDEBAR_COOKIE = "admin-sidebar";
