import type { PrismaNeon } from "@prisma/adapter-neon";

import { type DatabaseName, otherDatabase } from "./active";

// One Prisma client over two databases. Every statement and every transaction
// asks which database is active; a transaction then stays on that one.

type Adapter = Awaited<ReturnType<PrismaNeon["connect"]>>;
type Query = Parameters<Adapter["queryRaw"]>[0];
type Isolation = Parameters<Adapter["startTransaction"]>[0];
type Factory = Pick<PrismaNeon, "provider" | "adapterName" | "connect">;

/** In the message of every write the fence refuses (lib/standby/fence.ts). */
export const FENCED = "standby database refuses writes";

function fenced(error: unknown): boolean {
  const { message, cause } = (error ?? {}) as { message?: unknown; cause?: { message?: unknown; originalMessage?: unknown } };
  return [message, cause?.message, cause?.originalMessage].some((text) => typeof text === "string" && text.includes(FENCED));
}

export interface Routing {
  active(): Promise<DatabaseName>;
  note(name: DatabaseName): void;
}

export function routedAdapter(factories: Record<DatabaseName, Factory>, { active, note }: Routing): Factory {
  return {
    provider: factories.primary.provider,
    adapterName: factories.primary.adapterName,
    async connect() {
      // Opening an adapter makes a pool, not a connection: an unused database is never woken.
      const adapters = { primary: await factories.primary.connect(), backup: await factories.backup.connect() };

      // A refused write changed nothing, so it is safe to send once more to the other database.
      const send = async <T>(run: (adapter: Adapter) => Promise<T>): Promise<T> => {
        const name = await active();
        try {
          return await run(adapters[name]);
        } catch (error) {
          if (!fenced(error)) throw error;
          const other = otherDatabase(name);
          const result = await run(adapters[other]);
          note(other);
          return result;
        }
      };

      const routed: Pick<Adapter, "provider" | "adapterName" | "queryRaw" | "executeRaw" | "executeScript" | "startTransaction" | "getConnectionInfo" | "dispose"> = {
        provider: adapters.primary.provider,
        adapterName: adapters.primary.adapterName,
        queryRaw: (query: Query) => send((adapter) => adapter.queryRaw(query)),
        executeRaw: (query: Query) => send((adapter) => adapter.executeRaw(query)),
        executeScript: (script: string) => send((adapter) => adapter.executeScript(script)),
        async startTransaction(isolation?: Isolation) {
          const name = await active();
          const tx = await adapters[name].startTransaction(isolation);
          // The caller's transaction is lost, but its next try goes to the right database.
          const watch = <Args extends unknown[], T>(run: (...args: Args) => Promise<T>) => async (...args: Args) => {
            try {
              return await run(...args);
            } catch (error) {
              if (fenced(error)) note(otherDatabase(name));
              throw error;
            }
          };
          tx.queryRaw = watch(tx.queryRaw.bind(tx));
          tx.executeRaw = watch(tx.executeRaw.bind(tx));
          return tx;
        },
        getConnectionInfo: () => adapters.primary.getConnectionInfo(),
        dispose: async () => {
          await Promise.all([adapters.primary.dispose(), adapters.backup.dispose()]);
        },
      };
      return routed as Adapter;
    },
  };
}
