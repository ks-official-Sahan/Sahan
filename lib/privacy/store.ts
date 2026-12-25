import "server-only";

import { after } from "next/server";

import { isDbUnavailable } from "@/lib/data";
import { mailLeadOnly, notifyOwner } from "@/lib/inquiries/notify";
import { draftInquiry, type CreateInquiryInput } from "@/lib/inquiries/service";
import { log } from "@/lib/log";
import { saver } from "@/lib/neon/outbox";

const liveDeps = { saver, notifyOwner, mailLeadOnly, after };
export type StorePrivacyRequestDeps = typeof liveDeps;

/**
 * Stores a privacy request as a lead and emails the owner after the response.
 * While the database rests or does not answer, the lead waits in the queue and
 * the email still goes out. When neither took it, the owner gets it by email
 * alone. False only when the request reached nobody: the visitor must be told.
 */
export async function storePrivacyRequest(input: CreateInquiryInput, deps: StorePrivacyRequestDeps = liveDeps): Promise<boolean> {
  const { data, row: inquiry } = draftInquiry(input);
  try {
    // One writer: the email's status writes are queued behind the lead.
    const save = deps.saver("forms");
    await save(["inquiries", "create", data]);
    deps.after(async () => {
      try {
        await deps.notifyOwner(inquiry, save);
      } catch (error) {
        log.error("privacy request notify failed", { inquiryId: inquiry.id, error: error instanceof Error ? error.message : String(error) });
      }
    });
    return true;
  } catch (error) {
    // As for the contact form: the owner still gets the request by email.
    const { name, email, topic, message } = inquiry;
    if (isDbUnavailable(error) && (await deps.mailLeadOnly({ name, email, topic, message, phone: null }))) return true;
    log.error("privacy request create failed", { topic, error: error instanceof Error ? error.message : String(error) });
    return false;
  }
}
