import assert from "node:assert/strict";
import { describe, it } from "node:test";

import sharp from "sharp";

import { feedbackPruneJob, type FeedbackPruneDb } from "@/lib/cron/jobs";
import { reorder, type FeedbackRow, type PublicFeedback } from "@/lib/data/feedback";
import { normalizeAvatar, sniffImage } from "@/lib/feedback/avatar";
import { homeFeedback } from "@/lib/feedback/public";
import { feedbackFormSchema, fieldErrors } from "@/lib/feedback/schema";
import { trashedFile } from "@/lib/trash/media-file";

describe("reorder", () => {
  const ids = ["a", "b", "c", "d"];
  it("moves up, down and to the top", () => {
    assert.deepEqual(reorder(ids, "c", "up"), ["a", "c", "b", "d"]);
    assert.deepEqual(reorder(ids, "b", "down"), ["a", "c", "b", "d"]);
    assert.deepEqual(reorder(ids, "d", "top"), ["d", "a", "b", "c"]);
  });
  it("refuses moves past either end and unknown ids", () => {
    assert.equal(reorder(ids, "a", "up"), null);
    assert.equal(reorder(ids, "a", "top"), null);
    assert.equal(reorder(ids, "d", "down"), null);
    assert.equal(reorder(ids, "zz", "up"), null);
  });
});

describe("feedbackFormSchema", () => {
  const valid = { name: " Ada ", email: "ADA@Example.com", message: "Shipped on time and the code was a pleasure to read.", consent: "on", token: "t" };

  it("accepts a minimal submission and normalises it", () => {
    const parsed = feedbackFormSchema.parse(valid);
    assert.equal(parsed.name, "Ada");
    assert.equal(parsed.email, "ada@example.com");
    assert.equal(parsed.rating, null);
    assert.equal(parsed.roleLine, null);
    assert.equal(parsed.serviceGroupId, null);
    assert.equal(parsed.website, "");
  });

  it("parses a rating and rejects one out of range", () => {
    assert.equal(feedbackFormSchema.parse({ ...valid, rating: "4" }).rating, 4);
    assert.equal(feedbackFormSchema.safeParse({ ...valid, rating: "6" }).success, false);
    assert.equal(feedbackFormSchema.safeParse({ ...valid, rating: "2.5" }).success, false);
  });

  it("requires consent, a real email and a long enough message", () => {
    const result = feedbackFormSchema.safeParse({ ...valid, consent: undefined, email: "nope", message: "too short" });
    assert.equal(result.success, false);
    const errors = fieldErrors(result.error!);
    assert.ok(errors.consent && errors.email && errors.message);
  });

  it("rejects line breaks in single-line fields (header injection)", () => {
    assert.equal(feedbackFormSchema.safeParse({ ...valid, name: "Ada\nBcc: x@y.z" }).success, false);
    assert.equal(feedbackFormSchema.safeParse({ ...valid, roleLine: "CTO\r\nAcme" }).success, false);
  });
});

describe("avatar", () => {
  it("sniffs JPEG, PNG and WebP by magic bytes only", () => {
    assert.equal(sniffImage(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])), "jpeg");
    assert.equal(sniffImage(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), "png");
    assert.equal(sniffImage(new TextEncoder().encode("RIFF\0\0\0\0WEBPVP8 ")), "webp");
    assert.equal(sniffImage(new TextEncoder().encode("<svg xmlns=")), null);
    assert.equal(sniffImage(new Uint8Array([0x47, 0x49, 0x46, 0x38])), null);
  });

  it("re-encodes to a 256px WebP and drops metadata", async () => {
    const png = await sharp({ create: { width: 600, height: 400, channels: 3, background: "#3366ff" } })
      .withMetadata({ exif: { IFD0: { Copyright: "secret" } } })
      .png()
      .toBuffer();
    const out = await normalizeAvatar(new Uint8Array(png));
    assert.ok(out);
    const meta = await sharp(out).metadata();
    assert.equal(meta.format, "webp");
    assert.equal(meta.width, 256);
    assert.equal(meta.height, 256);
    assert.equal(meta.exif, undefined);
  });

  it("refuses non-images and fake headers", async () => {
    assert.equal(await normalizeAvatar(new TextEncoder().encode("not an image")), null);
    assert.equal(await normalizeAvatar(new Uint8Array([0xff, 0xd8, 0xff, 0x00, 0x01])), null);
    assert.equal(await normalizeAvatar(new Uint8Array()), null);
  });
});

describe("homeFeedback", () => {
  const item = (id: string, featured: boolean): PublicFeedback => ({ id, name: id, roleLine: null, message: "m", rating: null, avatarUrl: null, featured, createdAt: "2026-01-01T00:00:00.000Z", serviceName: null });

  it("keeps only Featured, even one", () => {
    assert.deepEqual(homeFeedback([item("a", false), item("b", true), item("c", false)]).map((row) => row.id), ["b"]);
  });
  it("keeps order and caps at six", () => {
    const all = ["1", "2", "3", "4", "5", "6", "7"].map((id) => item(id, true));
    assert.deepEqual(homeFeedback(all).map((row) => row.id), ["1", "2", "3", "4", "5", "6"]);
  });
});

describe("feedbackPruneJob", () => {
  const row = (id: string, avatar: boolean) => ({ id, avatarAccountId: avatar ? "acc" : null, avatarPublicId: avatar ? `feedback/${id}` : null }) as FeedbackRow;

  it("deletes expired Rejected rows, then their avatar files", async () => {
    let cutoff: Date | undefined;
    const removed: string[] = [];
    const db = {
      feedback: {
        expiredRejected: async (before: Date) => {
          cutoff = before;
          return [row("a", true), row("b", false)];
        },
        delete: async (ids: string[]) => ids.map((id) => row(id, id === "a")),
      },
    } as unknown as FeedbackPruneDb;
    const now = Date.UTC(2026, 11, 31);
    const result = await feedbackPruneJob(db, now, async (file) => void removed.push(file.publicId));
    assert.deepEqual(result, { deleted: 2 });
    assert.equal(cutoff?.getTime(), now - 30 * 24 * 60 * 60 * 1000);
    assert.deepEqual(removed, ["feedback/a"]);
  });

  it("reports an error instead of throwing", async () => {
    const db = { feedback: { expiredRejected: async () => { throw new Error("db down"); } } } as unknown as FeedbackPruneDb;
    const result = await feedbackPruneJob(db, Date.now(), async () => undefined);
    assert.equal(result.deleted, 0);
    assert.ok(result.error);
  });
});

describe("trashedFile for Feedback", () => {
  it("returns the avatar file of a trashed Feedback, or null without one", () => {
    assert.deepEqual(trashedFile("Feedback", { row: { avatarAccountId: "acc", avatarPublicId: "feedback/x" } }), { accountId: "acc", publicId: "feedback/x", resourceType: "image" });
    assert.equal(trashedFile("Feedback", { row: { avatarAccountId: null, avatarPublicId: null } }), null);
    assert.equal(trashedFile("Feedback", null), null);
  });
});
