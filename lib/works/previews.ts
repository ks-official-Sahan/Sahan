import previews from "@/lib/works/previews.json";
import type { Project, ProjectImage } from "@/types/project";

const withPreview = <T extends ProjectImage | undefined>(image: T): T => (image ? { ...image, preview: (previews as Record<string, string>)[image.src] } : image);

/** Adds each photo's tiny blurred preview (scripts/resize-photos.mjs). For server components: the previews never reach the browser as one file. */
export const withPreviews = (project: Project): Project => ({ ...project, image: withPreview(project.image), gallery: project.gallery?.map(withPreview) });
