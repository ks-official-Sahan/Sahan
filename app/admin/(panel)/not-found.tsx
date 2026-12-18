import Link from "next/link";

import EmptyState from "@/components/admin/ui/EmptyState";
import { buttonVariants } from "@/components/admin/ui/styles";

// Admin styled 404 for signed-in users. It sits inside (panel), so the shell
// stays around it. A notFound() thrown by the panel layout itself skips this
// file and lands on the public 404, which is what an unauthenticated visitor
// must see (docs/plan/admin-cms-adr.md, section 4.4).
export default function PanelNotFound() {
  return (
    <div className="grid min-h-[calc(100dvh-6.5rem)] place-items-center s768:min-h-[calc(100dvh-7.5rem)]">
      <div className="w-full max-w-xl">
      <EmptyState
        heading="h1"
        title="Page not found"
        description="This admin page does not exist, or it is not available to you."
        action={
          <Link href="/admin" className={buttonVariants.secondary}>
            Back to dashboard
          </Link>
        }
      />
      </div>
    </div>
  );
}
