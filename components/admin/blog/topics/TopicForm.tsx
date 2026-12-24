"use client";

import { WRITING_LENGTHS, WRITING_TONES } from "@sahan-sac/blog-kit/outline";
import { useId, useState } from "react";

import ActionForm, { Field, SubmitButton } from "@/components/admin/ui/ActionForm";
import { fieldClass } from "@/components/admin/ui/styles";
import { createTopicAction, updateTopicAction } from "@/lib/actions/blog-topics";
import type { TopicView } from "@/lib/blog/topics/view";
import type { BlogQueue } from "@/lib/settings/schema";
import { cn } from "@/lib/utils";

import { NO_SOURCES, refsOf, type SourceSelection } from "../sources/selection";
import SourcePicker from "../sources/SourcePicker";

/** What a new topic starts with (Blog writer settings). */
export type TopicDefaults = Pick<BlogQueue, "length" | "tone">;

/** Adds a topic, or edits the one given. Inside a `<details>`, which a save closes. */
export default function TopicForm({ topic, defaults }: { topic?: TopicView; defaults?: TopicDefaults }) {
  const [saves, setSaves] = useState(0);
  return (
    <ActionForm
      action={topic ? updateTopicAction : createTopicAction}
      closeOnSuccess
      // A new topic starts from empty fields again.
      onResult={(state) => state.ok && !topic && setSaves((count) => count + 1)}
      className="space-y-4 pt-4"
    >
      <TopicFields key={saves} topic={topic} defaults={defaults} />
    </ActionForm>
  );
}

function TopicFields({ topic, defaults }: { topic?: TopicView; defaults?: TopicDefaults }) {
  const id = useId();
  const [sources, setSources] = useState<SourceSelection>(topic ? { ...NO_SOURCES, chosen: topic.sources } : NO_SOURCES);
  return (
    <>
      {topic ? <input type="hidden" name="id" value={topic.id} /> : null}
      <input type="hidden" name="sources" value={JSON.stringify(refsOf(sources))} />
      <Field label="Title" name="title" required maxLength={200} defaultValue={topic?.title} hint="What the post is about. The draft gets this title." />
      <Field label="Notes" name="notes" multiline maxLength={2000} defaultValue={topic?.notes} hint="Points to cover, the reader, what to leave out." />
      <div className="grid grid-cols-1 gap-4 s640:grid-cols-2">
        <div>
          <label htmlFor={`${id}-length`} className="text-sm font-medium">
            Length
          </label>
          <select id={`${id}-length`} name="length" defaultValue={topic?.length ?? defaults?.length ?? "Medium"} className={cn(fieldClass, "mt-1.5")}>
            {WRITING_LENGTHS.map((length) => (
              <option key={length}>{length}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor={`${id}-tone`} className="text-sm font-medium">
            Tone
          </label>
          <select id={`${id}-tone`} name="tone" defaultValue={topic?.tone ?? defaults?.tone ?? "Professional"} className={cn(fieldClass, "mt-1.5")}>
            {WRITING_TONES.map((tone) => (
              <option key={tone}>{tone}</option>
            ))}
          </select>
        </div>
      </div>
      <SourcePicker previewSaved value={sources} onChange={setSources} />
      <SubmitButton pendingLabel="Saving...">{topic ? "Save topic" : "Add topic"}</SubmitButton>
    </>
  );
}
