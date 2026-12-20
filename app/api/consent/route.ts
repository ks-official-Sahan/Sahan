import { consentCookie, type ConsentChoice } from "@/lib/consent";

// Re-sets the consent cookie from a response header. Safari caps cookies that
// script writes at 7 days; a server-set cookie keeps its full 12 months.
// Origin is checked by proxy.ts for every unsafe /api/* request.
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { choice?: unknown } | null;
  const choice = body?.choice;
  if (choice !== "granted" && choice !== "denied") {
    return Response.json({ error: "Unknown choice." }, { status: 400 });
  }
  const secure = new URL(request.url).protocol === "https:";
  return new Response(null, {
    status: 204,
    headers: { "Set-Cookie": consentCookie(choice satisfies ConsentChoice, secure), "Cache-Control": "no-store" },
  });
}
