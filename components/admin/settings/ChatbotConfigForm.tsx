"use client";

import { MAX_PERSONALITY_LENGTH } from "@sahan-sac/chat-kit/types";

import ActionForm, { Field, SubmitButton, useActionResult } from "@/components/admin/ui/ActionForm";
import { fieldClass } from "@/components/admin/ui/styles";
import { updateChatbotConfigAction } from "@/lib/actions/settings";
import { CHAT_PAGE_KEYS, CHAT_PAGE_LABELS, MAX_QUESTION_LENGTH, MAX_SUGGESTED_QUESTIONS } from "@/lib/chatbot/pages";
import type { ChatbotConfig } from "@/lib/settings/schema";
import { cn } from "@/lib/utils";

/** One list per page. Opens by itself when a list in it was refused. */
function PageQuestions({ value }: { value: ChatbotConfig["pageQuestions"] }) {
  const { fieldErrors } = useActionResult();
  const refused = Object.keys(fieldErrors ?? {}).some((name) => name.startsWith("pageQuestions."));
  return (
    <details open={refused || undefined}>
      <summary className="admin-disclosure min-h-9 w-fit text-sm">Questions for one page</summary>
      <div className="space-y-5 pt-3">
        <p className="text-xs text-muted-foreground">A page left empty shows the general questions.</p>
        {CHAT_PAGE_KEYS.map((key) => (
          <Field
            key={key}
            label={`Questions: ${CHAT_PAGE_LABELS[key]}`}
            name={`pageQuestions.${key}`}
            multiline
            defaultValue={value[key]?.join("\n") ?? ""}
          />
        ))}
      </div>
    </details>
  );
}

// How the chatbot sounds, what it suggests, where it shows and its daily limit (manageChatbot). The on/off switch is on the same page, in its own form.
export default function ChatbotConfigForm({ value }: { value: ChatbotConfig }) {
  return (
    <ActionForm action={updateChatbotConfigAction} className="space-y-5">
      <div className="grid grid-cols-1 gap-5 s480:grid-cols-2">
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
        <div>
          <label htmlFor="replyLength" className="text-sm font-medium">
            Reply length
          </label>
          <select id="replyLength" name="replyLength" defaultValue={value.replyLength} className={cn(fieldClass, "mt-1.5")}>
            <option value="short">Short</option>
            <option value="medium">Medium</option>
            <option value="long">Long</option>
          </select>
        </div>
      </div>

      <Field
        label="Personality"
        name="personality"
        multiline
        maxLength={MAX_PERSONALITY_LENGTH}
        hint={`How replies should sound, in your own words. It changes style only, never the safety rules. Up to ${MAX_PERSONALITY_LENGTH} characters.`}
        defaultValue={value.personality}
      />

      <Field label="Greeting" name="greeting" multiline defaultValue={value.greeting} />

      <Field
        label="Suggested questions"
        name="suggestedQuestions"
        multiline
        hint={`One per line, up to ${MAX_SUGGESTED_QUESTIONS}, each up to ${MAX_QUESTION_LENGTH} characters. Shown before the first message.`}
        defaultValue={value.suggestedQuestions.join("\n")}
      />
      <PageQuestions value={value.pageQuestions} />

      <fieldset>
        <legend className="text-sm font-medium">Pages that show the chatbot</legend>
        <div className="mt-1.5 grid grid-cols-1 gap-x-4 s640:grid-cols-2">
          {CHAT_PAGE_KEYS.map((key) => (
            <label key={key} className="flex min-h-9 cursor-pointer items-center gap-2.5 text-sm [@media(pointer:coarse)]:min-h-11">
              <input
                type="checkbox"
                name="pages"
                value={key}
                defaultChecked={!value.hiddenPages.includes(key)}
                className="size-4 accent-[hsl(var(--foreground))]"
              />
              {CHAT_PAGE_LABELS[key]}
            </label>
          ))}
        </div>
      </fieldset>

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

      <SubmitButton variant="small" pendingLabel="Saving...">Save chatbot</SubmitButton>
    </ActionForm>
  );
}
