import type { NextRequest } from "next/server";
import { z } from "zod";

import { suggestPostLinks } from "@/lib/blog/suggestions/links";
import { repos } from "@/lib/data";

import { openSuggestion, suggestionResponse } from "../gate";
import { keepRunning } from "@/lib/ai/keep-running";

// POST /api/admin/ai/suggestions/links: links to our own published posts and
// Works. The addresses come from the database, never from the AI.

export const maxDuration = 60;

const bodySchema = z.object({
  postId: z.string().max(64).optional(),
  title: z.string().trim().max(200),
  html: z.string().trim().min(1).max(200_000),
});

export async function POST(request: NextRequest) {
  const opened = await openSuggestion(request, bodySchema, "Write some of the post first.");
  if ("response" in opened) return opened.response;
  return suggestionResponse(await keepRunning(suggestPostLinks(opened.data, { repos, ai: opened.ai, signal: request.signal })));
}
