import type { ChatDailyRepo } from "../chat-daily";
import type { DbClient } from "./client";
import { table } from "./raw";

// A string, not a Date: casting a timestamp to a date would follow the database session's time zone.
const utcDay = (now: Date) => now.toISOString().slice(0, 10);

export function chatDailyRepo(client: DbClient): ChatDailyRepo {
  return {
    async claim(limit, now) {
      // The SELECT's WHERE guards the first reply of a day (limit 0); the conflict's WHERE guards every later one.
      const rows = await client.$queryRaw<Array<{ replies: number }>>`
        INSERT INTO ${table("chat_daily_counts")} AS counter ("day", "replies")
        SELECT ${utcDay(now)}::text::date, 1
        WHERE ${limit}::int > 0
        ON CONFLICT ("day") DO UPDATE SET "replies" = counter."replies" + 1
        WHERE counter."replies" < ${limit}::int
        RETURNING "replies"`;
      return rows.length > 0;
    },

    async today(now) {
      const row = await client.chatDailyCount.findUnique({ where: { day: new Date(utcDay(now)) }, select: { replies: true } });
      return row?.replies ?? 0;
    },
  };
}
