"use client";

import { useRef, useState } from "react";

const CHOICES = [
  { value: 1, label: "Helpful" },
  { value: -1, label: "Not helpful" },
] as const;

type Rating = (typeof CHOICES)[number]["value"];

/** Marks one reply as helpful or not. The visitor can change it. */
export default function ReplyRating({ replyId }: { replyId: string }) {
  const [rating, setRating] = useState<Rating | null>(null);
  const [failed, setFailed] = useState(false);
  const saving = useRef(false);

  const rate = async (next: Rating) => {
    if (saving.current || next === rating) return;
    saving.current = true;
    const previous = rating;
    setRating(next);
    setFailed(false);
    const saved = await fetch("/api/chat/rating", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ replyId, rating: next }),
    }).then((response) => response.ok, () => false);
    if (!saved) {
      setRating(previous);
      setFailed(true);
    }
    saving.current = false;
  };

  return (
    <div className="mt-2">
      <div role="group" aria-label="Rate this reply" className="flex flex-wrap gap-1.5">
        {CHOICES.map(({ value, label }) => (
          <button
            key={value}
            type="button"
            aria-pressed={rating === value}
            onClick={() => void rate(value)}
            className={`press min-h-7 rounded-full border px-2.5 text-xs font-medium transition-colors ${
              rating === value ? "border-bICON bg-bICON_FADE" : "border-bBORDERFADE hover:bg-bICON_FADE"
            }`}
          >
            {label}
          </button>
        ))}
      </div>
      {/* The conversation log around this is a live region, so the message is announced. */}
      {failed ? <p className="mt-1 text-xs">Your rating was not saved. Please try again.</p> : null}
    </div>
  );
}
