"use client";

import { useState, type ReactNode } from "react";

import ActionForm, { Field, SubmitButton } from "@/components/admin/ui/ActionForm";
import VersionField from "@/components/admin/ui/VersionField";
import { cardClass, fieldClass, fieldPairClass, formAsideClass, formSaveClass } from "@/components/admin/ui/styles";
import type { ActionState } from "@/lib/actions/state";
import { cn } from "@/lib/utils";
import type { EmploymentType } from "@/types/experience";

import TagListField from "./fields/TagListField";

// Create and edit share this component. Field names line up 1:1 with
// lib/actions/works.ts's createExperienceSchema.

export interface EditableExperience {
  id?: string;
  /** ISO updatedAt of the row being edited; the save is refused if the row changed since. */
  updatedAt?: string;
  company: string;
  companyUrl: string;
  role: string;
  period: string;
  type: EmploymentType;
  location: string;
  highlights: string[];
  current: boolean;
}

const capitalize = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);
const EMPTY_EXPERIENCE: EditableExperience = {
  company: "",
  companyUrl: "",
  role: "",
  period: "",
  type: "full-time",
  location: "",
  highlights: [],
  current: false,
};

const TYPES: EmploymentType[] = ["full-time", "contract", "part-time", "internship", "freelance"];

export default function ExperienceForm({
  action,
  experience,
  sidePanel,
}: {
  action: (previous: ActionState, formData: FormData) => Promise<ActionState>;
  experience?: EditableExperience;
  /** Edit page only: publish/delete controls, rendered in the right column. */
  sidePanel?: ReactNode;
}) {
  const initial = experience ?? EMPTY_EXPERIENCE;
  const isEdit = Boolean(experience?.id);

  const [highlights, setHighlights] = useState<string[]>(initial.highlights);
  const [current, setCurrent] = useState(initial.current);

  return (
    // sidePanel holds its own forms (publish, delete), so it sits outside this
    // one: a nested <form> is dropped by the HTML parser and its buttons would
    // submit the update instead. `contents` keeps both in the same grid.
    <div className={cn(formAsideClass, "lg:grid-rows-[auto_1fr]")}>
      <ActionForm action={action} className="contents">
        {experience?.id ? <input type="hidden" name="id" defaultValue={experience.id} /> : null}
        {experience?.updatedAt ? <VersionField value={experience.updatedAt} /> : null}

        <div className="min-w-0 space-y-6 lg:col-start-1 lg:row-span-2 lg:row-start-1">
          <div className={cn(cardClass, "space-y-4")}>
            <div className={fieldPairClass}>
              <Field label="Company" name="company" required defaultValue={initial.company} />
              <Field
                label="Company URL (optional)"
                name="companyUrl"
                type="url"
                defaultValue={initial.companyUrl}
                placeholder="https://…"
              />
              <Field label="Role" name="role" required defaultValue={initial.role} />
              <Field label="Period" name="period" required defaultValue={initial.period} placeholder="e.g. 2023 — Present" />
              <Field label="Location (optional)" name="location" defaultValue={initial.location} />
              <div>
                <label htmlFor="experience-type" className="text-sm font-medium">
                  Employment type
                </label>
                <select id="experience-type" name="type" defaultValue={initial.type} className={cn(fieldClass, "mt-1.5")}>
                  {TYPES.map((value) => (
                    <option key={value} value={value}>
                      {capitalize(value)}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                name="current"
                value="true"
                checked={current}
                onChange={(event) => setCurrent(event.target.checked)}
                className="h-4 w-4 rounded border-input text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              This is the current role
            </label>

            <TagListField
              label="Highlights"
              name="highlights"
              items={highlights}
              onChange={setHighlights}
              placeholder="A highlight sentence — press Enter to add"
              multiline
            />
          </div>
        </div>

        <div data-pinned-save className={cn(cardClass, formSaveClass, "lg:col-start-2 lg:row-start-1")}>
          <SubmitButton pendingLabel="Saving…" className="w-full">
            {isEdit ? "Save changes" : "Create experience entry"}
          </SubmitButton>
        </div>
      </ActionForm>
      {sidePanel ? <div className="space-y-6 lg:col-start-2 lg:row-start-2">{sidePanel}</div> : null}
    </div>
  );
}
