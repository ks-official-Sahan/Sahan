import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { TrainingControl, TrainingFilterSelect } from "@/components/admin/chatbot/TrainingControl";
import ActionForm, { ConfirmSubmitButton, Field, SubmitButton } from "@/components/admin/ui/ActionForm";
import VersionField from "@/components/admin/ui/VersionField";
import PageHeader from "@/components/admin/ui/PageHeader";
import { badgeClass, badgeSuccessClass, buttonVariants, cardClass, fieldClass } from "@/components/admin/ui/styles";
import {
  createSkillAction,
  deleteSkillAction,
  deleteSkillGroupAction,
  publishSkillAction,
  reorderSkillAction,
  updateSkillAction,
  updateSkillGroupAction,
} from "@/lib/actions/works";
import type { ActionState } from "@/lib/actions/state";
import { countText } from "@/lib/admin/format";
import { hasPermission, requirePermission } from "@/lib/auth/dal";
import { matchesTraining, parseTrainingFilter } from "@/lib/chatbot/knowledge/tags";
import { trainingFor } from "@/lib/chatbot/knowledge/training";
import { repos } from "@/lib/data";
import { cn } from "@/lib/utils";
import { Suspense } from "react";
import FreshState from "@/components/admin/ui/FreshState";
import SkillGroupSkeleton from "./skeleton";

export const metadata: Metadata = { title: "Edit Skill Group", robots: "noindex, nofollow, nocache" };

async function EditSkillGroupPageContent({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ training?: string | string[] }> }) {
  const { id } = await params;
  const user = await requirePermission("editCollections");
  const canPublish = hasPermission(user, "publishCollections");

  const canTrain = hasPermission(user, "manageChatbotTraining");
  const filter = parseTrainingFilter((await searchParams).training);
  const [group, training] = await Promise.all([repos.skillGroups.findWithSkills(id), trainingFor("skill")]);
  if (!group) notFound();
  // The index is the place in the whole group, which the order buttons need.
  const shown = group.skills.map((skill, index) => ({ skill, index })).filter((item) => matchesTraining(training, item.skill.id, filter));

  async function saveGroup(previous: ActionState, formData: FormData): Promise<ActionState> {
    "use server";
    return updateSkillGroupAction(previous, formData);
  }

  async function removeGroup(previous: ActionState, formData: FormData): Promise<ActionState> {
    "use server";
    const result = await deleteSkillGroupAction(previous, formData);
    if (result.ok) redirect("/admin/works/skills");
    return result;
  }

  return (
    <div className="w-full max-w-4xl space-y-6">
      <PageHeader
        back={{ href: "/admin/works/skills", label: "Skills" }}
        title={group.label}
        description={
          <>
            <span className="font-mono">{group.key}</span> · {countText(group.skills.length, "skill")}
          </>
        }
      />

      <div className={cardClass}>
        <h2 className="mb-3 text-sm font-semibold">Group</h2>
        <ActionForm action={saveGroup} className="flex flex-wrap items-end gap-3">
          <input type="hidden" name="id" value={group.id} />
          <VersionField value={group.updatedAt.toISOString()} />
          <Field label="Label" name="label" required defaultValue={group.label} className="min-w-56 flex-1" />
          <SubmitButton variant="secondary" pendingLabel="Saving…">
            Save label
          </SubmitButton>
        </ActionForm>

        {canPublish ? (
          <ActionForm action={removeGroup} className="mt-4 border-t border-border pt-4">
            <input type="hidden" name="id" value={group.id} />
            <ConfirmSubmitButton
              variant="danger"
              pendingLabel="Deleting…"
              confirmMessage={`Delete "${group.label}" and its ${countText(group.skills.length, "skill")}? This cannot be undone.`}
            >
              Delete group
            </ConfirmSubmitButton>
          </ActionForm>
        ) : null}
      </div>

      <div className="space-y-4">
        <h2 className="text-lg font-semibold tracking-tight">Skills</h2>

        {group.skills.length > 0 ? <TrainingFilterSelect value={filter} /> : null}

        {group.skills.length === 0 ? (
          <p className="text-sm text-muted-foreground">No skills in this group yet.</p>
        ) : shown.length === 0 ? (
          <p className="text-sm text-muted-foreground">No skill matches this training filter.</p>
        ) : (
          shown.map(({ skill, index }) => (
            <div key={skill.id} className={cardClass}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="min-w-0 text-sm font-medium [overflow-wrap:anywhere]">{skill.name}</span>
                <div className="flex items-center gap-2">
                  <span className={skill.published ? badgeSuccessClass : badgeClass}>{skill.published ? "Published" : "Draft"}</span>
                  {canPublish ? (
                    <div className="flex items-center gap-1">
                      {index === 0 ? (
                        <button type="button" disabled aria-hidden className={`${buttonVariants.small} opacity-30`}>
                          ↑
                        </button>
                      ) : (
                        <ActionForm action={reorderSkillAction} showMessage={false}>
                          <input type="hidden" name="id" value={skill.id} />
                          <input type="hidden" name="direction" value="up" />
                          <SubmitButton variant="small" pendingLabel="…">
                            <span aria-hidden>↑</span>
                            <span className="sr-only">Move {skill.name} up</span>
                          </SubmitButton>
                        </ActionForm>
                      )}
                      {index === group.skills.length - 1 ? (
                        <button type="button" disabled aria-hidden className={`${buttonVariants.small} opacity-30`}>
                          ↓
                        </button>
                      ) : (
                        <ActionForm action={reorderSkillAction} showMessage={false}>
                          <input type="hidden" name="id" value={skill.id} />
                          <input type="hidden" name="direction" value="down" />
                          <SubmitButton variant="small" pendingLabel="…">
                            <span aria-hidden>↓</span>
                            <span className="sr-only">Move {skill.name} down</span>
                          </SubmitButton>
                        </ActionForm>
                      )}
                    </div>
                  ) : null}
                </div>
              </div>

              <TrainingControl kind="skill" refId={skill.id} name={skill.name} status={training[skill.id]} canManage={canTrain} canAdd={skill.published} className="mt-2" />

              <ActionForm action={updateSkillAction} className="mt-3 grid grid-cols-1 gap-3 s768:grid-cols-2">
                <input type="hidden" name="id" value={skill.id} />
                <VersionField value={skill.updatedAt.toISOString()} />
                <Field label="Name" name="name" required defaultValue={skill.name} />
                <Field label="Abbreviation" name="abbr" required defaultValue={skill.abbr} />
                <Field label="Sub-group (type)" name="type" required defaultValue={skill.type} hint="e.g. frontend" />
                <Field label="Icon key" name="iconKey" required defaultValue={skill.iconKey} />
                <div>
                  <label htmlFor={`skill-variant-${skill.id}`} className="text-sm font-medium">
                    Icon variant
                  </label>
                  <select
                    id={`skill-variant-${skill.id}`}
                    name="variant"
                    defaultValue={skill.variant}
                    className={cn(fieldClass, "mt-1.5")}
                  >
                    <option value="fill">Fill</option>
                    <option value="stroke">Stroke</option>
                  </select>
                </div>
                <div />
                <Field label="Color (light mode)" name="colorLight" required defaultValue={skill.colorLight} placeholder="#000000" />
                <Field label="Color (dark mode)" name="colorDark" required defaultValue={skill.colorDark} placeholder="#ffffff" />
                <SubmitButton variant="secondary" pendingLabel="Saving…">
                  Save skill
                </SubmitButton>
              </ActionForm>

              {canPublish ? (
                <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border pt-3">
                  <ActionForm action={publishSkillAction}>
                    <input type="hidden" name="id" value={skill.id} />
                    <input type="hidden" name="publish" value={skill.published ? "false" : "true"} />
                    <SubmitButton variant="small" pendingLabel="Working…">
                      {skill.published ? "Unpublish" : "Publish"}
                    </SubmitButton>
                  </ActionForm>
                  <ActionForm action={deleteSkillAction} removesItself>
                    <input type="hidden" name="id" value={skill.id} />
                    <ConfirmSubmitButton
                      variant="smallDanger"
                      pendingLabel="Deleting…"
                      confirmMessage={`Delete "${skill.name}"? This cannot be undone.`}
                    >
                      Delete
                    </ConfirmSubmitButton>
                  </ActionForm>
                </div>
              ) : null}
            </div>
          ))
        )}
      </div>

      <div className={cardClass}>
        <h2 className="mb-3 text-sm font-semibold">Add a skill</h2>
        <ActionForm action={createSkillAction} className="grid grid-cols-1 gap-3 s768:grid-cols-2">
          <input type="hidden" name="groupId" value={group.id} />
          <Field label="Name" name="name" required />
          <Field label="Abbreviation" name="abbr" required />
          <Field label="Sub-group (type)" name="type" required hint="e.g. frontend" />
          <Field label="Icon key" name="iconKey" required />
          <div>
            <label htmlFor="new-skill-variant" className="text-sm font-medium">
              Icon variant
            </label>
            <select id="new-skill-variant" name="variant" defaultValue="fill" className={cn(fieldClass, "mt-1.5")}>
              <option value="fill">Fill</option>
              <option value="stroke">Stroke</option>
            </select>
          </div>
          <div />
          <Field label="Color (light mode)" name="colorLight" required placeholder="#000000" />
          <Field label="Color (dark mode)" name="colorDark" required placeholder="#ffffff" />
          <SubmitButton pendingLabel="Adding…" className="s768:col-span-2">
            Add skill
          </SubmitButton>
        </ActionForm>
      </div>
    </div>
  );
}

export default function EditSkillGroupPage(props: Parameters<typeof EditSkillGroupPageContent>[0]) {
  return (
    <Suspense fallback={<SkillGroupSkeleton />}>
      <FreshState>
        <EditSkillGroupPageContent {...props} />
      </FreshState>
    </Suspense>
  );
}
