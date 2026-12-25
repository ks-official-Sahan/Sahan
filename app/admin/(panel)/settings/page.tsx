import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { Suspense, type ReactNode } from "react";

import ClearCacheButton from "@/components/admin/settings/ClearCacheButton";
import CronManager from "@/components/admin/settings/CronManager";
import DatabaseLimitsForm from "@/components/admin/settings/DatabaseLimitsForm";
import EmailRoutingForm from "@/components/admin/settings/EmailRoutingForm";
import FeaturesForm from "@/components/admin/settings/FeaturesForm";
import IntegrationHealthPanel from "@/components/admin/settings/IntegrationHealthPanel";
import IpAllowlistForm from "@/components/admin/settings/IpAllowlistForm";
import MaintenanceForm from "@/components/admin/settings/MaintenanceForm";
import PasskeySignInForm from "@/components/admin/settings/PasskeySignInForm";
import SeoToolsPanel from "@/components/admin/settings/SeoToolsPanel";
import SettingsNav from "@/components/admin/settings/SettingsNav";
import { getCachedIntegrationHealth } from "@/lib/admin/integrations";
import { repos } from "@/lib/data";
import { bypassKeysFromEnv } from "@/lib/admin/maintenance-bypass";
import { hasPermission, requireUser } from "@/lib/auth/dal";
import { SUPER_ROLE } from "@/lib/auth/permissions";
import { getKnownIps } from "@/lib/auth/session-store";
import { getEnv } from "@/lib/env";
import { outboxSizes } from "@/lib/neon/outbox";
import { budgetOff, readNeonState } from "@/lib/neon/rest";
import { clientIp } from "@/lib/security/ip";
import { isIndexNowConfigured } from "@/lib/seo/indexnow";
import { LIMIT_RANGE } from "@/lib/settings/schema";
import { getSetting } from "@/lib/settings/service";
import PageHeader from "@/components/admin/ui/PageHeader";
import FreshState from "@/components/admin/ui/FreshState";
import SettingsSkeleton from "./skeleton";

export const metadata: Metadata = {
  title: { absolute: "Settings - Admin" },
};

interface SectionSpec {
  id: string;
  title: string;
  /** Shorter label for the section navigation. */
  nav: string;
  description: string;
  content: ReactNode;
}

// Every mutation on this screen requires DEVELOPER-only permissions
// (manageSettings, manageIpAllowlist, clearSystemCache); manageCron is also
// held by MANAGER by default, so the page itself opens for anyone holding at
// least one of the four, and renders only the sections that permission
// covers. Integration health pings external services, so it streams in
// behind a Suspense boundary instead of holding up the rest of the page.
// Design: docs/plan/admin-cms-adr.md, Step 16.
async function SettingsPageContent() {
  // headers() starts before the first await: a Server Action's re-render can
  // outlive its response, and a request API first called after that throws.
  const headersPromise = headers();
  const user = await requireUser();

  const canManageSettings = hasPermission(user, "manageSettings");
  const canManageAllowlist = hasPermission(user, "manageIpAllowlist");
  const canClearCache = hasPermission(user, "clearSystemCache");
  const canManageCron = hasPermission(user, "manageCron");
  const canConfigureChatbot = hasPermission(user, "manageChatbot");
  const canViewSecurity = hasPermission(user, "viewSecurityStatus");
  // Passwordless sign-in changes how every account signs in: developers only.
  const canSwitchPasskeySignIn = canManageSettings && user.role === SUPER_ROLE;
  if (!canManageSettings && !canManageAllowlist && !canClearCache && !canManageCron && !canConfigureChatbot) notFound();

  // The usage and the queue are read from Redis for this request only, after the
  // sign-in check above, so never during a build. A failed read shows as such.
  const [features, maintenance, ipAllowlist, emailRouting, requestHeaders, knownIps, passkeySignIn, databaseLimits, neonState, queue] = await Promise.all([
    canManageSettings ? getSetting("features") : Promise.resolve(null),
    canManageSettings ? getSetting("maintenance") : Promise.resolve(null),
    canManageAllowlist ? getSetting("security.ipAllowlist") : Promise.resolve(null),
    canManageSettings ? getSetting("email.routing") : Promise.resolve(null),
    headersPromise,
    canManageAllowlist ? getKnownIps() : Promise.resolve([]),
    canSwitchPasskeySignIn ? getSetting("security.passkeySignIn") : Promise.resolve(null),
    canManageSettings ? getSetting("database.limits") : Promise.resolve(null),
    canManageSettings ? readNeonState().catch(() => null) : Promise.resolve(null),
    canManageSettings ? outboxSizes() : Promise.resolve(null),
  ]);

  const callerIp = clientIp(requestHeaders);

  const sections: (SectionSpec | false | null)[] = [
    canManageSettings &&
      features && {
        id: "features",
        title: "Feature flags",
        nav: "Features",
        description: "Control which features are active on the public site.",
        content: <FeaturesForm value={features} />,
      },
    canManageSettings &&
      maintenance && {
        id: "maintenance",
        title: "Maintenance mode",
        nav: "Maintenance",
        description: "Put the public site into maintenance while /admin, /api/admin and /api/cron keep working.",
        content: <MaintenanceForm value={maintenance} bypassConfigured={bypassKeysFromEnv() !== null} />,
      },
    canManageAllowlist &&
      ipAllowlist && {
        id: "ip-allowlist",
        title: "Admin IP allowlist",
        nav: "IP allowlist",
        description: "Restrict /admin and /api/admin to specific addresses.",
        content: (
          <IpAllowlistForm
            value={ipAllowlist}
            callerIp={callerIp}
            knownIps={knownIps.map((known) => ({ ...known, lastSeenAt: known.lastSeenAt.toISOString() }))}
          />
        ),
      },
    canSwitchPasskeySignIn &&
      passkeySignIn && {
        id: "passkey-sign-in",
        title: "Passkey sign-in",
        nav: "Passkey sign-in",
        description: "Let accounts sign in with a passkey alone, without the password or a second step.",
        content: <PasskeySignInForm value={passkeySignIn} />,
      },
    // Moved (#146): these notes link to the new pages. The anchors stay, so an old link lands here and goes on.
    canConfigureChatbot && {
      id: "chatbot",
      title: "Chatbot",
      nav: "Chatbot",
      description: "The chatbot's on/off switch, tone, greeting and guidance moved.",
      content: <MovedNote href="/admin/chatbot/settings" text="Open Chatbot settings" />,
    },
    canManageSettings && {
      id: "ai-context",
      title: "AI context",
      nav: "AI context",
      description: "Guidance for the AI features moved.",
      content: (
        <MovedNote
          href="/admin/ai/blog"
          text="Open Blog writer for the blog, SEO and shared guidance"
          second={{ href: "/admin/chatbot/settings", text: "Open Chatbot settings for the chatbot's guidance" }}
        />
      ),
    },
    canManageSettings &&
      emailRouting && {
        id: "email-routing",
        title: "Email routing",
        nav: "Email routing",
        description: "Override where contact form notifications and replies go.",
        content: <EmailRoutingForm value={emailRouting} copyRecipients={getEnv().EMAIL_CC.length} />,
      },
    canManageSettings &&
      databaseLimits && {
        id: "database-limits",
        title: "Database limits",
        nav: "Database limits",
        description:
          "The free database plan allows a set amount of compute time and data transfer each month. Choose when the site starts to spare it, and what keeps working while the database rests.",
        content: (
          <DatabaseLimitsForm
            value={databaseLimits}
            ranges={LIMIT_RANGE}
            status={
              neonState && {
                level: neonState.level,
                hold: neonState.hold,
                used: neonState.used,
                storageFull: neonState.storageFull,
                reportedAt: neonState.report?.at ?? null,
                periodEnd: neonState.report?.usage.periodEnd ?? null,
              }
            }
            queue={queue}
            budgetOff={budgetOff()}
          />
        ),
      },
    canManageSettings &&
      canViewSecurity && {
      id: "integrations",
      title: "Integration health",
      nav: "Integrations",
      description: "Configured status and a live check for each external service. No secret is ever shown. AI provider health is on the AI overview.",
      content: (
        <Suspense fallback={<HealthSkeleton />}>
          <IntegrationHealth />
        </Suspense>
      ),
    },
    canManageSettings && {
      id: "seo-tools",
      title: "SEO tools",
      nav: "SEO tools",
      description: "Regenerate llms.txt, revalidate the sitemap, and ping IndexNow (Bing + indexnow.org) with every public URL.",
      content: <SeoToolsPanel indexNowConfigured={isIndexNowConfigured()} />,
    },
    canClearCache && {
      id: "cache",
      title: "Cache",
      nav: "Cache",
      description: "Invalidate every cache tag and re-sync the maintenance and allowlist mirrors read by the proxy.",
      content: <ClearCacheButton />,
    },
    canManageCron && {
      id: "scheduled-jobs",
      title: "Scheduled jobs",
      nav: "Scheduled jobs",
      description: "Run a cron job now instead of waiting for its daily schedule.",
      content: <CronManager canRunCron={canManageCron} canRunAuditPrune={canManageCron && canManageSettings} />,
    },
  ];
  const visible = sections.filter((section): section is SectionSpec => Boolean(section));

  return (
    <div className="space-y-8">
      <PageHeader title="Settings" description="Site-wide configuration. Each section needs its own permission, and every change is audited." />

      <div className="lg:grid lg:grid-cols-[12rem_minmax(0,1fr)] lg:gap-10">
        <SettingsNav items={visible.map(({ id, nav }) => ({ id, label: nav }))} />
        <div className="min-w-0 max-w-4xl space-y-8 pb-[54dvh]">
          {visible.map((section) => (
            <Section key={section.id} id={section.id} title={section.title} description={section.description}>
              {section.content}
            </Section>
          ))}
        </div>
      </div>
    </div>
  );
}

function MovedNote({ href, text, second }: { href: string; text: string; second?: { href: string; text: string } }) {
  return (
    <p className="space-y-2 text-sm">
      <a href={href} className="inline-flex min-h-6 items-center font-medium underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        {text}
      </a>
      {second ? (
        <>
          <br />
          <a href={second.href} className="inline-flex min-h-6 items-center font-medium underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            {second.text}
          </a>
        </>
      ) : null}
    </p>
  );
}

async function IntegrationHealth() {
  // One read of the scheduled results, beside the cached live statuses (#144).
  const [statuses, scheduled] = await Promise.all([getCachedIntegrationHealth(), repos.healthState.integrationResults()]);
  return <IntegrationHealthPanel statuses={statuses} scheduled={scheduled} />;
}

function HealthSkeleton() {
  return (
    <div aria-busy="true" aria-label="Checking integrations" className="space-y-2">
      {Array.from({ length: 5 }, (_, index) => (
        <div key={index} className="h-10 animate-pulse rounded-md bg-muted motion-reduce:animate-none" />
      ))}
    </div>
  );
}

function Section({ id, title, description, children }: { id: string; title: string; description: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-24 border-t border-border pt-8 first:border-t-0 first:pt-0">
      <h2 id={`${id}-title`} className="text-base font-semibold">
        {title}
      </h2>
      <p className="mb-6 mt-1 text-sm text-muted-foreground">{description}</p>
      {children}
    </section>
  );
}

export default function SettingsPage() {
  return (
    <Suspense fallback={<SettingsSkeleton />}>
      <FreshState>
        <SettingsPageContent />
      </FreshState>
    </Suspense>
  );
}
