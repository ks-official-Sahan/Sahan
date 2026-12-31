# Standby database

Approved by the owner on 2026-12-31.

## Why
Neon Free suspends a project once it has used 100 compute hours in a month. On 2026-12-31 the primary reached 110% and every page or action that needs the database failed. The second Neon project (`BACKUP_DATABASE_URL`) was empty and nothing used it.

## Goals
- The site moves to the standby database at 95% of the primary's limit, and back when the primary has room again.
- Only one database accepts writes at any moment, and no accepted write is lost.
- The backups feature always works on the active database.

## Non-goals
- Switching by itself after a sudden outage. The last copy can be a day old, and switching back would then erase newer data on the primary. The site keeps its saved copies and its write queue instead.
- Copying anything outside the schema `sahan`.

## Approaches
1. **Scheduled full copies, one writer (chosen).** Simple, needs seconds of compute, and works both ways.
2. Logical replication. Seconds behind, but a connected subscriber keeps the publisher awake: about 180 compute hours a month against 100. It does not copy schema changes either.
3. Writing to both databases on every request. Doubles the compute, and one failed half leaves them different.

## Design
- **Routing** (`lib/db/routing.ts`). A Prisma driver adapter picks the database for each statement or transaction from one Redis value, read at most every 15 seconds by each server.
- **Fence** (`lib/standby/fence.ts`). Triggers on every table refuse writes on the database that is not active. Redis says where to go; Postgres enforces it. A server with an old answer is refused, and then uses the other database. The refusal counts as "database unavailable", so visitor writes go to the existing queue.
- **Copy** (`lib/standby/copy.ts`). One snapshot of every table, `_prisma_migrations` excepted, replaces the target's tables in one transaction. Both sides must have the same migrations. Row counts and content hashes must match, or the copy rolls back.
- **Switch** (`lib/standby/switch.ts`). Fence the source, copy, open the target, then change the Redis value. The target opens only after the source is closed. Any failure before that reopens the source; a crash is put right by the next run.
- **Schedule.** Daily, every 6 hours above the first warning level, and the switch at 95%. `/api/cron/standby` decides (`lib/standby/decide.ts`).

## Exception to CONSTRAINTS.md
The switch back replaces the primary's `sahan` tables. The owner approved this. It never touches another schema, and it refuses when a table outside the schema refers to one inside it.
