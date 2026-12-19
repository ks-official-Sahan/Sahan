-- What each API client's feed shows: its own repository choices and npm packages
-- (lib/api-clients/config.ts). '{}' means "follow the site's choices, no packages",
-- so existing clients get the same response as before.

ALTER TABLE "api_clients" ADD COLUMN "config" JSONB NOT NULL DEFAULT '{}';
