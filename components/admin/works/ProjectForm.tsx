"use client";

import { useState, type ReactNode } from "react";

import ActionForm, { Field, SubmitButton } from "@/components/admin/ui/ActionForm";
import VersionField from "@/components/admin/ui/VersionField";
import { cardClass, fieldClass } from "@/components/admin/ui/styles";
import type { ActionState } from "@/lib/actions/state";
import { cn } from "@/lib/utils";
import type { Project, ProjectCategory, ProjectImage, ProjectLink, ProjectPlatform, ProjectStatus } from "@/types/project";

import PlatformsField from "./fields/PlatformsField";
import ProjectImageField from "./fields/ProjectImageField";
import ProjectGalleryField from "./fields/ProjectGalleryField";
import ProjectLinksField from "./fields/ProjectLinksField";
import TagListField from "./fields/TagListField";

// Create and edit share this component, matching BlogEditorForm's pattern.
// Field names line up 1:1 with lib/actions/works.ts's createProjectSchema.

export interface EditableProject extends Omit<Project, "platforms" | "tech" | "links" | "image" | "gallery"> {
  id?: string;
  /** ISO updatedAt of the row being edited; the save is refused if the row changed since. */
  updatedAt?: string;
  platforms: ProjectPlatform[];
  tech: string[];
  links: ProjectLink[];
  image: ProjectImage | null;
  gallery: ProjectImage[];
}

const EMPTY_PROJECT: EditableProject = {
  slug: "",
  title: "",
  tagline: "",
  description: "",
  role: "",
  organization: "",
  organizationUrl: "",
  category: "product",
  status: "unpublished",
  platforms: [],
  tech: [],
  year: String(new Date().getFullYear()),
  image: null,
  gallery: [],
  links: [],
};

const capitalize = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);
const CATEGORIES: ProjectCategory[] = ["product", "freelance", "contract", "internship", "internal"];
const STATUSES: ProjectStatus[] = ["live", "demo", "upcoming", "unpublished", "offline", "private"];

export default function ProjectForm({
  action,
  project,
  sidePanel,
}: {
  action: (previous: ActionState, formData: FormData) => Promise<ActionState>;
  project?: EditableProject;
  /** Edit page only: publish/feature/delete controls, rendered in the right column. */
  sidePanel?: ReactNode;
}) {
  const initial = project ?? EMPTY_PROJECT;
  const isEdit = Boolean(project?.id);

  const [platforms, setPlatforms] = useState<ProjectPlatform[]>(initial.platforms);
  const [tech, setTech] = useState<string[]>(initial.tech);
  const [links, setLinks] = useState<ProjectLink[]>(initial.links);
  const [image, setImage] = useState<ProjectImage | null>(initial.image);
  const [gallery, setGallery] = useState<ProjectImage[]>(initial.gallery);

  return (
    // sidePanel holds its own forms (publish, delete), so it sits outside this
    // one: a nested <form> is dropped by the HTML parser and its buttons would
    // submit the update instead. `contents` keeps both in the same grid.
    // Explicit rows on lg: the fields span all three; the image card, save card and
    // side panel stack in the right column, and the last 1fr row takes the slack so no
    // card is stretched to match the long left column.
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px] lg:grid-rows-[auto_auto_1fr]">
      <ActionForm action={action} className="contents">
        {project?.id ? <input type="hidden" name="id" defaultValue={project.id} /> : null}
        {project?.updatedAt ? <VersionField value={project.updatedAt} /> : null}

        <div className="min-w-0 space-y-6 lg:col-start-1 lg:row-span-3 lg:row-start-1">
          <div className={cn(cardClass, "space-y-4")}>
            <div className="grid grid-cols-1 gap-4 s768:grid-cols-2">
              <Field label="Title" name="title" required defaultValue={initial.title} />
              {isEdit ? (
                <div>
                  <label htmlFor="project-slug" className="text-sm font-medium">Slug</label>
                  <input id="project-slug" value={initial.slug} disabled aria-describedby="project-slug-hint" className={cn(fieldClass, "mt-1.5")} />
                  <p id="project-slug-hint" className="mt-1 text-xs text-muted-foreground">Slugs cannot be changed after creation.</p>
                </div>
              ) : (
                <Field
                  label="Slug"
                  name="slug"
                  required
                  defaultValue={initial.slug}
                  hint="Used in the project URL. Cannot be changed later."
                  autoComplete="off"
                />
              )}
            </div>

            <Field label="Tagline" name="tagline" required defaultValue={initial.tagline} />
            <Field label="Description" name="description" required multiline defaultValue={initial.description} />

            <div className="grid grid-cols-1 gap-4 s768:grid-cols-2">
              <Field label="Role" name="role" required defaultValue={initial.role} />
              <Field label="Year" name="year" required defaultValue={initial.year} />
              <Field label="Organization (optional)" name="organization" defaultValue={initial.organization ?? ""} />
              <Field
                label="Organization URL (optional)"
                name="organizationUrl"
                type="url"
                defaultValue={initial.organizationUrl ?? ""}
                placeholder="https://…"
              />
            </div>

            <div className="grid grid-cols-1 gap-4 s768:grid-cols-2">
              <div>
                <label htmlFor="project-category" className="text-sm font-medium">
                  Category
                </label>
                <select id="project-category" name="category" defaultValue={initial.category} className={cn(fieldClass, "mt-1.5")}>
                  {CATEGORIES.map((value) => (
                    <option key={value} value={value}>
                      {capitalize(value)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="project-status" className="text-sm font-medium">
                  Status
                </label>
                <select id="project-status" name="status" defaultValue={initial.status} className={cn(fieldClass, "mt-1.5")}>
                  {STATUSES.map((value) => (
                    <option key={value} value={value}>
                      {capitalize(value)}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <PlatformsField name="platforms" value={platforms} onChange={setPlatforms} />
            <TagListField
              label="Tech stack"
              name="tech"
              items={tech}
              onChange={setTech}
              placeholder="e.g. Next.js — press Enter to add"
            />
          </div>

          <div className={cardClass}>
            <ProjectLinksField name="links" links={links} onChange={setLinks} />
          </div>

          <div className={cardClass}>
            <ProjectGalleryField name="gallery" images={gallery} onChange={setGallery} />
          </div>
        </div>

        <div className={cn(cardClass, "lg:col-start-2 lg:row-start-1")}>
          <ProjectImageField name="image" image={image} onChange={setImage} />
        </div>

        <div className={cn(cardClass, "lg:col-start-2 lg:row-start-2")}>
          <SubmitButton pendingLabel="Saving…" className="w-full">
            {isEdit ? "Save changes" : "Create project"}
          </SubmitButton>
        </div>
      </ActionForm>
      {sidePanel ? <div className="space-y-6 lg:col-start-2 lg:row-start-3">{sidePanel}</div> : null}
    </div>
  );
}
