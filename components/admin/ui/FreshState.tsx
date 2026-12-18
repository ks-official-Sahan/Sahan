"use client";

import { Fragment, type ReactNode } from "react";
import { useRouter } from "next/navigation";

/**
 * Starts a page's client state over on every fresh navigation to it.
 *
 * With Cache Components, Next keeps a visited page mounted and hidden, and
 * shows it again with its old state. An edit form reopened after a save then
 * showed the values from before the save, beside the new version stamp, so
 * saving again quietly undid the first save. Keying on `bfcacheId` resets on a
 * link or a redirect and still restores a draft on browser back and forward
 * (node_modules/next/dist/docs/app/guides/preserving-ui-state.md).
 */
export default function FreshState({ children }: { children: ReactNode }) {
  const { bfcacheId } = useRouter();
  return <Fragment key={bfcacheId}>{children}</Fragment>;
}
