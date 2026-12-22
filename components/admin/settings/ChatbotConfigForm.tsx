"use client";

import ActionForm, { Field, SubmitButton } from "@/components/admin/ui/ActionForm";
import { fieldClass } from "@/components/admin/ui/styles";
import { updateChatbotConfigAction } from "@/lib/actions/settings";
import type { ChatbotConfig } from "@/lib/settings/schema";
import { cn } from "@/lib/utils";

// Tone, greeting and daily limit (manageChatbot). The on/off switch is on the same page, in its own form.
export default function ChatbotConfigForm({ value }: { value: ChatbotConfig }) {
  return (
    <ActionForm action={updateChatbotConfigAction} className="space-y-4">
      <div>
        <label htmlFor="tone" className="text-sm font-medium">
          Tone
        </label>
        <select id="tone" name="tone" defaultValue={value.tone} className={cn(fieldClass, "mt-1.5")}>
          <option value="professional">Professional</option>
          <option value="friendly">Friendly</option>
          <option value="casual">Casual</option>
        </select>
      </div>

      <Field label="Greeting" name="greeting" multiline defaultValue={value.greeting} />

      <Field
        label="AI replies a day"
        name="dailyReplyLimit"
        type="number"
        inputMode="numeric"
        required
        defaultValue={String(value.dailyReplyLimit)}
        hint="For the whole site, counted from midnight UTC. After this many, visitors see the contact options. 0 means no AI replies."
      />

      <p className="text-xs text-muted-foreground">
        Training data version: {value.trainingDataVersion} (managed on the chatbot training screen).
      </p>

      <SubmitButton variant="secondary" pendingLabel="Saving...">Save chatbot</SubmitButton>
    </ActionForm>
  );
}
