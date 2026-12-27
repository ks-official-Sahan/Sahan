import { isValidCronSecret } from "@/lib/cron/auth";
import { log } from "@/lib/log";
import { moveMessageSchema, runMoveMessage } from "@/lib/media/move/steps";

// One bounded run of a move between Media accounts, or the daily sweep
// (lib/media/move/steps.ts). Verified like every cron route, before the body is
// read. QStash repeats whatever is not a 2xx; a repeat is safe, files are claimed.

export const maxDuration = 60;

export async function POST(request: Request) {
  if (!isValidCronSecret(request.headers.get("authorization"), process.env.CRON_SECRET)) {
    return new Response(null, { status: 401 });
  }
  const message = moveMessageSchema.safeParse(await request.json().catch(() => null));
  if (!message.success) return new Response(null, { status: 400 });

  try {
    return Response.json({ status: await runMoveMessage(message.data) });
  } catch (err) {
    log.error("cron media-moves step: unexpected error", { moveId: message.data.moveId, error: String(err) });
    return new Response(null, { status: 500 });
  }
}
