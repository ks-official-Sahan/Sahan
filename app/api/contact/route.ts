import type { NextRequest } from "next/server";

import { submitInquiry } from "@/lib/inquiries/submit";

export async function POST(request: NextRequest) {
  return submitInquiry(request, { source: "contact-form" });
}
