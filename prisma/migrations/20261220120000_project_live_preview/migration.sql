-- Per-Work switch for the live site preview (public work page and monitoring). On for every existing Work.
ALTER TABLE "projects" ADD COLUMN "livePreview" BOOLEAN NOT NULL DEFAULT true;
