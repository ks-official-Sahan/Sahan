"use client";

import { WRITING_LENGTHS, WRITING_TONES } from "@sahan-sac/blog-kit/outline";

import ActionForm, { SubmitButton } from "@/components/admin/ui/ActionForm";
import Notice from "@/components/admin/ui/Notice";
import { fieldClass } from "@/components/admin/ui/styles";
import { saveBlogScheduleAction } from "@/lib/actions/blog-schedule";
import type { BlogQueue } from "@/lib/settings/schema";
import { cn } from "@/lib/utils";

/** The daily schedule (publishBlog) and what a new topic starts with. */
export default function ScheduleForm({ value, configured }: { value: BlogQueue; configured: boolean }) {
  return (
    <ActionForm action={saveBlogScheduleAction} className="space-y-5">
      {configured ? null : (
        <Notice tone="warning">
          <p id="schedule-not-configured">QStash is not configured, so the schedule cannot run. Set QSTASH_TOKEN and CRON_SECRET, then redeploy.</p>
        </Notice>
      )}
      <div className="flex items-start justify-between gap-6">
        <div className="min-w-0 space-y-1">
          <label htmlFor="schedule-enabled" className="block cursor-pointer text-sm font-semibold">
            Write one draft a day from the Topic queue
          </label>
          <p id="schedule-hint" className="max-w-[60ch] text-xs text-muted-foreground">
            Takes the first waiting topic. Nothing is published: a person reviews every draft. Switching this off stops new topics; one already being written is finished.
          </p>
        </div>
        <input
          id="schedule-enabled"
          type="checkbox"
          name="enabled"
          defaultChecked={value.enabled}
          aria-describedby={configured ? "schedule-hint" : "schedule-not-configured schedule-hint"}
          className="admin-switch"
        />
      </div>
      <div className="grid grid-cols-1 gap-4 s640:grid-cols-2">
        <div>
          <label htmlFor="schedule-length" className="text-sm font-medium">
            Default length
          </label>
          <select id="schedule-length" name="length" defaultValue={value.length} className={cn(fieldClass, "mt-1.5")}>
            {WRITING_LENGTHS.map((length) => (
              <option key={length}>{length}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="schedule-tone" className="text-sm font-medium">
            Default tone
          </label>
          <select id="schedule-tone" name="tone" defaultValue={value.tone} className={cn(fieldClass, "mt-1.5")}>
            {WRITING_TONES.map((tone) => (
              <option key={tone}>{tone}</option>
            ))}
          </select>
        </div>
      </div>
      <p className="text-xs text-muted-foreground">New topics start with this length and tone. Topics already in the queue keep theirs.</p>
      <SubmitButton variant="small" pendingLabel="Saving...">
        Save schedule
      </SubmitButton>
    </ActionForm>
  );
}
