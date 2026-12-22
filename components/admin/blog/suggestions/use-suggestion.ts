"use client";

import { useEffect, useRef, useState } from "react";

/** One suggestion request at a time; calling `run` while it is running cancels it. */
export function useSuggestion<T>(tool: "titles" | "links" | "image") {
  const request = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => () => request.current?.abort(), []);

  async function run(body: Record<string, unknown>): Promise<T | null> {
    if (request.current) {
      request.current.abort();
      return null;
    }
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/admin/ai/suggestions/${tool}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      // A 404 (AI switched off) has no JSON body.
      const data = (await response.json().catch(() => null)) as ({ ok: boolean; error?: string } & T) | null;
      if (controller.signal.aborted) return null;
      if (data?.ok) return data;
      setError(data?.error || "Could not get suggestions.");
    } catch {
      if (!controller.signal.aborted) setError("The AI assistant is unreachable right now.");
    } finally {
      request.current = null;
      setBusy(false);
    }
    return null;
  }

  return { busy, error, run };
}
