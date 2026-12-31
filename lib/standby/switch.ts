import type { BackupDb } from "@/lib/backup/sql";
import { type DatabaseName, otherDatabase, type StandbyState } from "@/lib/db/active";

import { copySchema, type CopyResult } from "./copy";
import { closeForWrites, isClosed, openForWrites } from "./fence";

// Moves the site between the two databases. The rule every step keeps: the
// target opens only after the source is closed, so two databases never accept
// writes at once. The caller holds the lock (./run.ts).

export interface SwitchDeps {
  databases: Record<DatabaseName, BackupDb>;
  schema: string;
  save(state: StandbyState): Promise<void>;
  now(): number;
  /** For each copy, both ways. */
  timeoutMs: number;
}

const QUICK_MS = 15_000;

const write = (db: BackupDb, run: Parameters<BackupDb["transaction"]>[0]) => db.transaction(run, { snapshot: false, timeoutMs: QUICK_MS });

export async function copyToStandby(state: StandbyState, deps: SwitchDeps): Promise<{ state: StandbyState; copied: CopyResult }> {
  const copied = await copySchema(deps.databases[state.active], deps.databases[otherDatabase(state.active)], deps.schema, deps.timeoutMs);
  const next = { ...state, copy: { at: deps.now(), rows: copied.rows } };
  await deps.save(next);
  return { state: next, copied };
}

export async function switchDatabase(state: StandbyState, deps: SwitchDeps): Promise<{ state: StandbyState; copied: CopyResult }> {
  const { databases, schema } = deps;
  const to = otherDatabase(state.active);
  // A database that does not answer stops it here, before anything changed.
  for (const name of [state.active, to] as const) await write(databases[name], (query) => isClosed(query, schema));
  await deps.save({ ...state, switching: { to, at: deps.now() } });
  let copied: CopyResult;
  try {
    // The target first: an open target then always means that the copy finished (recoverSwitch).
    await write(databases[to], (query) => closeForWrites(query, schema));
    // Then the source, so the copy below has the last accepted write.
    await write(databases[state.active], (query) => closeForWrites(query, schema));
    copied = await copySchema(databases[state.active], databases[to], schema, deps.timeoutMs);
  } catch (error) {
    // The target is still closed. Give the site its database back.
    await write(databases[state.active], (query) => openForWrites(query, schema));
    await deps.save({ ...state, switching: null });
    throw error;
  }
  await write(databases[to], (query) => openForWrites(query, schema));
  const at = deps.now();
  // The database left behind is an exact copy at this moment.
  const next: StandbyState = { active: to, since: at, switching: null, copy: { at, rows: copied.rows } };
  await deps.save(next);
  return { state: next, copied };
}

/** Finishes or undoes a switch whose run stopped half way. The fences say how far it came. */
export async function recoverSwitch(state: StandbyState, deps: SwitchDeps): Promise<StandbyState> {
  if (!state.switching) return state;
  const { databases, schema } = deps;
  const { to } = state.switching;
  const closed = (name: DatabaseName) => databases[name].transaction((query) => isClosed(query, schema), { snapshot: false, timeoutMs: QUICK_MS });
  // The target opens last. A closed source with an open target means only the save was missing.
  if ((await closed(state.active)) && !(await closed(to))) {
    const at = deps.now();
    const next: StandbyState = { active: to, since: at, switching: null, copy: { at, rows: state.copy?.rows ?? 0 } };
    await deps.save(next);
    return next;
  }
  await write(databases[state.active], (query) => openForWrites(query, schema));
  const next = { ...state, switching: null };
  await deps.save(next);
  return next;
}
