import previews from "@/lib/works/previews.json";
import type { Project, ProjectImage } from "@/types/project";

/** A photo's tiny blurred preview (scripts/upload-assets.mjs). For server components: the previews never reach the browser as one file. */
export const previewOf = (src: string): string | undefined => (previews as Record<string, string>)[src];

const withPreview = <T extends ProjectImage | undefined>(image: T): T => (image ? { ...image, preview: previewOf(image.src) } : image);

/** The project with a preview on every photo. For server components, as above. */
export const withPreviews = (project: Project): Project => ({ ...project, image: withPreview(project.image), gallery: project.gallery?.map(withPreview) });
