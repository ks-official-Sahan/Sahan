"use server";

import { revalidatePath } from "next/cache";

import { authorizeAction } from "@/lib/actions/guard";
import { done, fail, fieldErrorsFrom, type ActionState } from "@/lib/actions/state";
import { AI_BLOG, AI_TOPICS } from "@/lib/admin/active";
import { blogQueueSchema } from "@/lib/settings/schema";
import { updateSetting } from "@/lib/settings/service";

/** The Topic queue's daily schedule and the length and tone a new topic starts with. updateSetting writes the audit row. */
export async function saveBlogScheduleAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const auth = await authorizeAction("publishBlog");
  if (!auth.ok) return fail(auth.error);

  const parsed = blogQueueSchema.safeParse({
    enabled: formData.get("enabled") === "on",
    length: formData.get("length") ?? undefined,
    tone: formData.get("tone") ?? undefined,
  });
  if (!parsed.success) return fail("Could not save the schedule.", fieldErrorsFrom(parsed.error.issues));

  await updateSetting("blog.queue", parsed.data, auth.user);
  revalidatePath(AI_BLOG);
  revalidatePath(AI_TOPICS);
  return done(parsed.data.enabled ? "Saved. The daily schedule is on." : "Saved. The daily schedule is off.");
}
