-- Requests per API client per UTC day, by outcome (/admin/api-clients/[id]).

CREATE TABLE "api_client_usage" (
    "clientId" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "ok" INTEGER NOT NULL DEFAULT 0,
    "limited" INTEGER NOT NULL DEFAULT 0,
    "failed" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "api_client_usage_pkey" PRIMARY KEY ("clientId","day")
);

ALTER TABLE "api_client_usage" ADD CONSTRAINT "api_client_usage_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "api_clients"("id") ON DELETE CASCADE ON UPDATE CASCADE;
