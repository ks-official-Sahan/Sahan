-- Extra screenshots per project, and the last result of the public link check.
ALTER TABLE "projects" ADD COLUMN "gallery" JSONB NOT NULL DEFAULT '[]';
ALTER TABLE "projects" ADD COLUMN "linkHealth" JSONB NOT NULL DEFAULT '{}';
