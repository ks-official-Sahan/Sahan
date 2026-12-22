"use client";

import ActionForm, { Field, SubmitButton } from "@/components/admin/ui/ActionForm";
import { updateBlogGuidanceAction, updateChatbotGuidanceAction } from "@/lib/actions/settings";
import { MAX_AI_CONTEXT_LENGTH, type AiContext } from "@/lib/settings/schema";

// Standing guidance for the models, one box per scope. Global is added to
// every AI request, then the feature's own box after it. It steers voice and
// facts; the fixed rules (JSON shape, links, secrecy) always win. The boxes
// moved off Settings (#146): blog, SEO and shared guidance to Blog writer, the
// chatbot's to Chatbot settings. Each form saves only its own boxes.

type Scope = "global" | "blog" | "seo" | "chatbot";

const SCOPES: Record<Scope, { label: string; hint: string }> = {
  global: {
    label: "Everywhere",
    hint: "Voice, audience and facts every AI feature should know, for example: write in British English; I am a full-stack engineer in Colombo.",
  },
  blog: { label: "Blog assistant", hint: "How posts should read: structure preferences, topics to stress or avoid, how to sign off." },
  seo: { label: "SEO suggestions", hint: "Keywords to favour, brand terms, how titles and descriptions should sound." },
  chatbot: { label: "Chatbot", hint: "What the chatbot should say about availability, rates or projects, and what it must not discuss." },
};

const FORMS = {
  blog: { action: updateBlogGuidanceAction, scopes: ["global", "blog", "seo"] as Scope[], save: "Save AI guidance" },
  chatbot: { action: updateChatbotGuidanceAction, scopes: ["chatbot"] as Scope[], save: "Save chatbot guidance" },
} as const;

export default function AiContextForm({ value, form }: { value: AiContext; form: keyof typeof FORMS }) {
  const { action, scopes, save } = FORMS[form];
  return (
    <ActionForm action={action} className="space-y-4">
      {scopes.map((scope) => (
        <Field
          key={scope}
          label={SCOPES[scope].label}
          name={scope}
          multiline
          maxLength={MAX_AI_CONTEXT_LENGTH}
          defaultValue={value[scope] ?? ""}
          hint={SCOPES[scope].hint}
        />
      ))}
      <p className="text-xs text-muted-foreground">
        Added after each prompt&apos;s own rules, which always win. Never paste secrets or keys here: the models see this text.
      </p>
      <SubmitButton variant="secondary" pendingLabel="Saving...">{save}</SubmitButton>
    </ActionForm>
  );
}
