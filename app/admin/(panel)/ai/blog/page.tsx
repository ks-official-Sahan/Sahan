import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense, type ReactNode } from "react";

import { blogSwitchOn } from "@sahan-sac/ai-core/availability";

import AiSwitchForm from "@/components/admin/ai/AiSwitchForm";
import ScheduleForm from "@/components/admin/blog/topics/ScheduleForm";
import AiContextForm from "@/components/admin/settings/AiContextForm";
import FreshState from "@/components/admin/ui/FreshState";
import PageHeader from "@/components/admin/ui/PageHeader";
import { setBlogSwitchAction } from "@/lib/actions/ai-switches";
import { blogAvailable } from "@/lib/ai/availability";
import { loadAiRuntime } from "@/lib/ai/runtime";
import { hasPermission, requireUser } from "@/lib/auth/dal";
import { qstashConfig } from "@/lib/blog/topics/qstash";
import { getEnv } from "@/lib/env";
import { getSetting } from "@/lib/settings/service";
import BlogWriterSkeleton from "./skeleton";

export const metadata: Metadata = {
  title: { absolute: "Blog writer - Admin" },
  robots: "noindex, nofollow, nocache",
};

// The blog AI assistant's switch and its guidance (#146). The switch needs manageAi;
// the guidance (blog, SEO and shared text) keeps manageSettings. The page opens for
// anyone holding either, or publishBlog, which the Topic queue's schedule needs.
async function BlogWriterContent() {
  const user = await requireUser();
  const canSwitch = hasPermission(user, "manageAi");
  const canGuide = hasPermission(user, "manageSettings");
  const canSchedule = hasPermission(user, "publishBlog");
  if (!canSwitch && !canGuide && !canSchedule) notFound();

  const [runtime, aiContext, queue] = await Promise.all([
    loadAiRuntime("blog"),
    canGuide ? getSetting("ai.context") : null,
    canSchedule ? getSetting("blog.queue") : null,
  ]);
  const on = blogSwitchOn(getEnv(), runtime.switches.blog);

  const sections: (SectionSpec | false | null)[] = [
    {
      id: "switch",
      title: "Blog AI assistant",
      description: "Whether the assistant shows in the blog editor. Until this is saved, ENABLE_BLOG_AI decides.",
      content: (
        <>
          <AiSwitchForm
            action={setBlogSwitchAction}
            label="Blog AI assistant is on"
            checked={on}
            disabled={!canSwitch}
            confirmMessage="Save this blog AI switch? Editors see the change at once."
            hint={
              canSwitch
                ? "Needs a blog text provider that is on. It uses the blog chain shown on the AI overview."
                : "Changing this switch needs the AI management permission. The box shows the current state."
            }
          />
          {!blogAvailable(runtime) ? (
            <p className="mt-3 text-sm text-muted-foreground">
              The assistant is not answering right now: it is switched off or no blog provider is set.
              {hasPermission(user, "viewAi") ? (
                <>
                  {" "}
                  <Link href="/admin/ai" className="underline underline-offset-4">Open the AI overview</Link>.
                </>
              ) : null}
            </p>
          ) : null}
        </>
      ),
    },
    queue && {
      id: "schedule",
      title: "Topic queue schedule",
      description: "Turns the first waiting topic into a draft each day, and sets what a new topic starts with.",
      content: <ScheduleForm value={queue} configured={qstashConfig(process.env) !== null} />,
    },
    canGuide &&
      aiContext && {
        id: "guidance",
        title: "Writing guidance",
        description: "Standing guidance for blog posts and SEO suggestions, and the voice shared by every AI feature.",
        content: <AiContextForm value={aiContext} form="blog" />,
      },
  ];
  const visible = sections.filter((section): section is SectionSpec => Boolean(section));

  return (
    <div className="space-y-8">
      <PageHeader title="Blog writer" description="The blog AI assistant: on or off, its daily schedule and the guidance it follows. Every change is audited." />
      <div className="max-w-4xl space-y-8">
        {visible.map((section) => (
          <Section key={section.id} id={section.id} title={section.title} description={section.description}>
            {section.content}
          </Section>
        ))}
      </div>
    </div>
  );
}

interface SectionSpec {
  id: string;
  title: string;
  description: string;
  content: ReactNode;
}

function Section({ id, title, description, children }: { id: string; title: string; description: string; children: ReactNode }) {
  return (
    <section aria-labelledby={`${id}-title`} className="border-t border-border pt-8 first:border-t-0 first:pt-0">
      <h2 id={`${id}-title`} className="text-base font-semibold">
        {title}
      </h2>
      <p className="mb-6 mt-1 text-sm text-muted-foreground">{description}</p>
      {children}
    </section>
  );
}

export default function BlogWriterPage() {
  return (
    <Suspense fallback={<BlogWriterSkeleton />}>
      <FreshState>
        <BlogWriterContent />
      </FreshState>
    </Suspense>
  );
}
