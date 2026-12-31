import "server-only";

import { neonConfig } from "@neondatabase/serverless";
import { PrismaNeon } from "@prisma/adapter-neon";
import { PrismaClient } from "@prisma/client";
import ws from "ws";

import { activeDatabase, type DatabaseName, noteActive, standbyConfigured } from "./active";
import { routedAdapter } from "./routing";
import { dbConfigured, isBuildPhase } from "./state";
import { localDatabaseHost, runtimeConnectionString, runtimeSchema } from "./url";

export { dbConfigured, isBuildPhase };

// The Neon driver needs a WebSocket implementation on Node.
neonConfig.webSocketConstructor = ws;

// Local Postgres (the e2e harness, e2e/compose.yaml) is reached through Neon's
// wsproxy over plain ws://. Honoured only for a loopback database host, so a
// stray NEON_WS_PROXY can never downgrade a real Neon connection.
if (process.env.NEON_WS_PROXY && localDatabaseHost(runtimeConnectionString(process.env))) {
  const proxy = process.env.NEON_WS_PROXY;
  neonConfig.wsProxy = () => `${proxy}/v1`;
  neonConfig.useSecureWebSocket = false;
  neonConfig.pipelineTLS = false;
  neonConfig.pipelineConnect = false;
}

const globalForDb = globalThis as unknown as { sahanDb?: PrismaClient };

function adapterFor(name: DatabaseName): PrismaNeon {
  const env = name === "primary" ? process.env : { DATABASE_URL: process.env.BACKUP_DATABASE_URL };
  const connectionString = runtimeConnectionString(env);
  if (!connectionString) throw new Error(name === "primary" ? "DATABASE_URL is not set" : "BACKUP_DATABASE_URL is not set");

  // The schema goes through the adapter option, not the URL (Prisma 7).
  return new PrismaNeon(
    // Without a limit a connection that never opens holds its caller forever.
    { connectionString, connectionTimeoutMillis: 10_000 },
    { schema: runtimeSchema(env) }
  );
}

/** A client of its own on one named database, for the copy between the two. The caller disconnects it. */
export function openDatabase(name: DatabaseName): PrismaClient {
  return new PrismaClient({ adapter: adapterFor(name) });
}

function createClient(): PrismaClient {
  // With a standby database, each statement goes to the one in use (./routing.ts).
  const adapter = standbyConfigured()
    ? routedAdapter({ primary: adapterFor("primary"), backup: adapterFor("backup") }, { active: activeDatabase, note: noteActive })
    : adapterFor("primary");

  return new PrismaClient({
    adapter,
    // Each statement of an interactive transaction is a round trip to Neon (about
    // 0.3 s), and a cold connection takes seconds. The defaults (2 s to start, 5 s
    // to finish) were shorter than the admin's multi-statement transactions.
    transactionOptions: { maxWait: 10_000, timeout: 15_000 },
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });
}

/** The shared client, created on first use. Throws when DATABASE_URL is unset. */
export function getDb(): PrismaClient {
  globalForDb.sahanDb ??= createClient();
  return globalForDb.sahanDb;
}

/**
 * Lazy handle to the client. Importing this module never connects and never
 * throws, so `next build` works on a machine with no database. The first
 * property access creates the client.
 */
export const db: PrismaClient = new Proxy({} as PrismaClient, {
  get(_target, property) {
    const client = getDb();
    const value = Reflect.get(client, property, client);
    return typeof value === "function" ? value.bind(client) : value;
  },
});
