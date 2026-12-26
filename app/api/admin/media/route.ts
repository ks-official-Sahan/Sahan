import { notFound } from "next/navigation";
import { NextResponse, type NextRequest } from "next/server";

import { getOptionalUser, hasPermission } from "@/lib/auth/dal";
import { repos } from "@/lib/data";
import { log } from "@/lib/log";
import { readLibraryParams } from "@/lib/media/library-params";

const NO_STORE = { "Cache-Control": "private, no-store" };
const DEFAULT_LIMIT = 24;
const MAX_LIMIT = 60;

function decodeCursor(value: string | null): { id: string; createdAt: Date } | undefined | null {
  if (!value) return undefined;
  try {
    const parsed = JSON.parse(Buffer.from(value, "base64url").toString("utf8")) as { id?: unknown; createdAt?: unknown };
    if (typeof parsed.id !== "string" || !/^[\w-]{1,64}$/.test(parsed.id) || typeof parsed.createdAt !== "string") return null;
    const createdAt = new Date(parsed.createdAt);
    if (!Number.isFinite(createdAt.getTime()) || createdAt.toISOString() !== parsed.createdAt) return null;
    return { id: parsed.id, createdAt };
  } catch {
    return null;
  }
}

function encodeCursor(cursor: { id: string; createdAt: Date }): string {
  return Buffer.from(JSON.stringify({ id: cursor.id, createdAt: cursor.createdAt.toISOString() })).toString("base64url");
}

export async function GET(request: NextRequest) {
  const user = await getOptionalUser();
  if (!user || user.mustChangePassword || !hasPermission(user, "viewMedia")) {
    notFound();
  }

  const params = request.nextUrl.searchParams;
  const rawLimit = Number(params.get("limit") ?? DEFAULT_LIMIT);
  if (!Number.isInteger(rawLimit) || rawLimit < 1 || rawLimit > MAX_LIMIT) {
    return NextResponse.json({ error: `limit must be between 1 and ${MAX_LIMIT}.` }, { status: 400, headers: NO_STORE });
  }

  const { params: filters, invalid } = readLibraryParams(params);
  if (invalid) return NextResponse.json({ error: `Invalid media ${invalid}.` }, { status: 400, headers: NO_STORE });

  const after = decodeCursor(params.get("after"));
  if (after === null) return NextResponse.json({ error: "Invalid cursor." }, { status: 400, headers: NO_STORE });

  try {
    const rows = await repos.media.listPage({ query: filters.q || undefined, kind: filters.kind, origin: filters.origin, accountId: filters.account, after, take: rawLimit + 1 });
    const hasMore = rows.length > rawLimit;
    const items = rows.slice(0, rawLimit);
    const last = items.at(-1);
    return NextResponse.json(
      {
        items: items.map(({ id, url, kind, alt, title, folder, width, height, provider, accountId }) => ({
          mediaId: id,
          src: url,
          kind,
          alt: alt ?? "",
          title,
          folder,
          width,
          height,
          // The site's LOCAL files are on no account.
          accountId: provider === "LOCAL" ? null : accountId,
        })),
        nextCursor: hasMore && last ? encodeCursor({ id: last.id, createdAt: last.createdAt }) : null,
      },
      { headers: NO_STORE }
    );
  } catch (error) {
    log.error("admin media list failed", { error: error instanceof Error ? error.message : String(error) });
    return NextResponse.json({ error: "Could not load media." }, { status: 500, headers: NO_STORE });
  }
}
