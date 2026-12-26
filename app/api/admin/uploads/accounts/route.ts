import { NextResponse } from "next/server";

import { getOptionalUser, hasPermission } from "@/lib/auth/dal";
import { uploadChoices } from "@/lib/media/storage";

// GET /api/admin/uploads/accounts
// The Media accounts a person may choose for an upload: { accounts: [{ id, name }] }.
// Nothing else about an account leaves the server here: setup details are for
// manageMediaAccounts only.

const NO_STORE = { "Cache-Control": "no-store" };

export async function GET() {
  const user = await getOptionalUser();
  if (!user || user.mustChangePassword || !hasPermission(user, "uploadMedia")) return new NextResponse(null, { status: 404, headers: NO_STORE });
  return NextResponse.json({ accounts: await uploadChoices() }, { headers: NO_STORE });
}
