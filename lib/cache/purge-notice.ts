// Tells the admin that a save went through but the cache purge did not.
// invalidate() has about 70 callers with their own return shapes, so the fact
// travels in a short-lived cookie that the admin's Toaster reads with the
// action's own toast. It holds no data and grants nothing.

export const PURGE_NOTICE_COOKIE = "admin-purge-failed";

export const PURGE_NOTICE = "Saved, but the cache did not answer. The public site may show the old version for a while. If it stays, save again.";

/** Browser only: true once per failed purge. */
export function takePurgeNotice(): boolean {
  if (!document.cookie.split("; ").includes(`${PURGE_NOTICE_COOKIE}=1`)) return false;
  document.cookie = `${PURGE_NOTICE_COOKIE}=; path=/admin; max-age=0; samesite=lax`;
  return true;
}
