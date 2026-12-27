import Icon from "@/components/icons/Icon";
import { signOutAction } from "@/lib/actions/auth";

export interface UserMenuUser {
  name: string | null;
  email: string;
  role: string;
}

const ROLE_LABEL: Record<string, string> = {
  DEVELOPER: "Developer",
  SUPER_ADMIN: "Super admin",
  MANAGER: "Manager",
  EDITOR: "Editor",
};

/** Who is signed in, and the sign-out button (a form, so it works without script). */
export default function UserMenu({ user }: { user: UserMenuUser }) {
  return (
    <div className="flex items-center gap-2">
      <div className="hidden min-w-0 max-w-32 text-right s768:block s1280:max-w-48">
        <p title={user.name ?? user.email} className="truncate text-sm font-semibold leading-tight">{user.name ?? user.email}</p>
        <p className="truncate text-xs leading-tight text-muted-foreground">
          {ROLE_LABEL[user.role] ?? user.role}
        </p>
      </div>
      <form action={signOutAction}>
        <button
          type="submit"
          className="inline-flex h-10 min-w-10 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-full px-2.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground s480:px-3.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Icon name="logout" className="size-4" />
          <span className="sr-only s480:not-sr-only">Sign out</span>
        </button>
      </form>
    </div>
  );
}
