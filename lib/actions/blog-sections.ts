"use server";

import { revalidatePath } from "next/cache";

import { authorizeAction } from "@/lib/actions/guard";
import { hasPermission } from "@/lib/auth/dal";
import { lateSectionSchema } from "@/lib/blog/writing/schema";
import { applyLateSection } from "@/lib/blog/writing/section-store";
import type { SavedPost } from "@/lib/blog/writing/sections";
import { writingView, type WritingView } from "@/lib/blog/writing/view";
import { isDbUnavailable, repos } from "@/lib/data";
import { log } from "@/lib/log";

export type LateSectionResult = { ok: true; writing: WritingView; post: SavedPost | null } | { ok: false; error: string; latest?: WritingView };

/** Uses a section that was finished after the Outline or the section changed. The writer was asked first. */
export async function applyLateSectionAction(input: unknown): Promise<LateSectionResult> {
  const auth = await authorizeAction("editBlog");
  if (!auth.ok) return { ok: false, error: auth.error };
  if (!hasPermission(auth.user, "generateAI")) return { ok: false, error: "You do not have permission to write with AI." };

  const parsed = lateSectionSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "This text cannot be used. Write the section again." };
  const { sessionId } = parsed.data;

  try {
    if (!(await repos.writing.find(sessionId))?.postId) return { ok: false, error: "This Outline no longer exists." };
    const result = await applyLateSection(auth.user, parsed.data);
    if (result.status === "saved") {
      revalidatePath("/admin/blog");
      return { ok: true, writing: writingView(result.session, auth.user), post: result.post };
    }
    if (result.status === "closed") return { ok: false, error: "Only a draft can be written in steps." };
    const latest = await repos.writing.find(sessionId);
    return { ok: false, error: "This section changed again. Nothing was saved.", ...(latest ? { latest: writingView(latest, auth.user) } : {}) };
  } catch (error) {
    log.error("apply late section failed", { error: error instanceof Error ? error.message : String(error) });
    return { ok: false, error: isDbUnavailable(error) ? "The database is not answering. Please try again." : "Something went wrong. Please try again." };
  }
}
