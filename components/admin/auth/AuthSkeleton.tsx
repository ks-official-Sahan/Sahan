// The <Suspense> fallback of the sign-in and forgot-password pages: the card
// outline shows at once while the page reads cookies and the URL. A component,
// not a loading.tsx for the whole (auth) group: set-password and confirm-email
// must block and answer with their final content, and a group boundary made
// them stream, which left two copies of the form in the DOM for a moment
// (e2e/auth-flows.spec.ts caught it).
export default function AuthSkeleton() {
  return (
    <div role="status" aria-label="Loading" className="rounded-3xl border border-border bg-card p-6 shadow-[var(--admin-pop)] s480:p-8">
      <div className="admin-skeleton h-7 w-32 rounded-full" />
      <div className="admin-skeleton mt-3 h-4 w-48 rounded-full" />
      <div className="admin-skeleton mt-8 h-14 rounded-xl" />
      <div className="admin-skeleton mt-4 h-14 rounded-xl" />
      <div className="admin-skeleton mt-8 h-12 rounded-full" />
    </div>
  );
}
