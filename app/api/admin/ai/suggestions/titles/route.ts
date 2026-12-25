import type { NextRequest } from "next/server";
import { z } from "zod";

import { suggestTitles } from "@sahan-sac/blog-kit/suggestions";

import { extractText } from "@/lib/cms/rich-text";

import { openSuggestion, suggestionResponse } from "../gate";
import { keepRunning } from "@/lib/ai/keep-running";

// POST /api/admin/ai/suggestions/titles: several titles for the post being written.

export const maxDuration = 60;

const bodySchema = z.object({ postId: z.string().max(64).optional(), title: z.string().trim().max(200), html: z.string().trim().min(1).max(200_000) });

export async function POST(request: NextRequest) {
  const opened = await openSuggestion(request, bodySchema, "Write some of the post first.");
  if ("response" in opened) return opened.response;
  const { title, html } = opened.data;
  return suggestionResponse(await keepRunning(suggestTitles({ title, contentText: extractText(html) }, opened.ai, { signal: request.signal })));
}
