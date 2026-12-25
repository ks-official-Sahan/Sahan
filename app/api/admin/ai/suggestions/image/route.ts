import type { NextRequest } from "next/server";
import { z } from "zod";

import { acceptsImages } from "@sahan-sac/ai-core/models";
import { describeImage } from "@sahan-sac/blog-kit/suggestions";

import { loadLibraryImage } from "@/lib/blog/suggestions/image";
import { repos } from "@/lib/data";
import { absoluteUrl } from "@/lib/site-url";

import { openSuggestion, suggestionResponse } from "../gate";
import { keepRunning } from "@/lib/ai/keep-running";

// POST /api/admin/ai/suggestions/image: a description for one library image,
// from a provider that accepts images.

export const maxDuration = 60;

const bodySchema = z.object({ postId: z.string().max(64).optional(), title: z.string().trim().max(200), mediaId: z.string().min(1).max(64).optional(), src: z.string().min(1).max(2000) });

export async function POST(request: NextRequest) {
  const opened = await openSuggestion(request, bodySchema, "Choose an image first.");
  if ("response" in opened) return opened.response;
  if (!opened.ai.providers.some(acceptsImages)) return suggestionResponse({ ok: false, error: "No AI provider that accepts images is available." });
  const loaded = await loadLibraryImage(opened.data, { media: repos.media, absoluteUrl });
  if (!loaded.ok) return suggestionResponse(loaded);
  return suggestionResponse(await keepRunning(describeImage({ image: loaded.image, title: opened.data.title }, opened.ai, { signal: request.signal })));
}
