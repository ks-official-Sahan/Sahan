import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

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
import SettingsLayout, { type SettingsSection } from "@/components/admin/settings/SettingsLayout";
import { getCachedIntegrationHealth } from "@/lib/admin/integrations";
import { repos } from "@/lib/data";
import { bypassKeysFromEnv } from "@/lib/admin/maintenance-bypass";
import { hasPermission, requireUser } from "@/lib/auth/dal";
import { SUPER_ROLE } from "@/lib/auth/permissions";
import { getKnownIps } from "@/lib/auth/session-store";
import { getEnv } from "@/lib/env";
import { watchedResults } from "@/lib/health/watch-deps";
import { outboxSizes } from "@/lib/neon/outbox";
import { budgetOff, readNeonState } from "@/lib/neon/rest";
import { clientIp, UNKNOWN_IP } from "@/lib/security/ip";
import { isIndexNowConfigured } from "@/lib/seo/indexnow";
import { LIMIT_RANGE } from "@/lib/settings/schema";
import { getSetting } from "@/lib/settings/service";
import PageHeader from "@/components/admin/ui/PageHeader";
import { insetListClass, linkClass } from "@/components/admin/ui/styles";
import { Status, StatusBand } from "@/components/admin/ui/StatusBand";
import FreshState from "@/components/admin/ui/FreshState";
import SettingsSkeleton from "./skeleton";

export const metadata: Metadata = {
  title: { absolute: "Settings - Admin" },
};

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

  const sections: (SettingsSection | false | null)[] = [
    canManageSettings &&
      maintenance && {
        id: "maintenance",
        group: "Public site",
        title: "Maintenance mode",
        nav: "Maintenance",
        description: "Close the public site for a while and tell visitors when to come back.",
        content: <MaintenanceForm value={maintenance} bypassConfigured={bypassKeysFromEnv() !== null} />,
      },
    canManageSettings &&
      features && {
        id: "features",
        group: "Public site",
        title: "Feature flags",
        nav: "Features",
        description: "What the public site shows.",
        content: <FeaturesForm value={features} />,
      },
    // Moved (#146): the anchors stay, so an old link to #chatbot or #ai-context lands here and goes on.
    (canConfigureChatbot || canManageSettings) && {
      id: "ai",
      group: "Public site",
      title: "AI and chatbot",
      nav: "AI and chatbot",
      description: "These settings have their own pages.",
      content: (
        <ul className={`${insetListClass} text-sm`}>
          <MovedRow id="chatbot" href="/admin/chatbot/settings" title="Chatbot settings" text="On or off, tone, greeting and what it may say" />
          {canManageSettings ? <MovedRow id="ai-context" href="/admin/ai/blog" title="Blog writer" text="The blog assistant, its schedule, and the guidance every AI feature follows" /> : null}
        </ul>
      ),
    },
    canManageAllowlist &&
      ipAllowlist && {
        id: "ip-allowlist",
        group: "Access",
        title: "Admin IP allowlist",
        nav: "IP allowlist",
        description: "Let only known addresses reach the admin.",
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
        group: "Access",
        title: "Passkey sign-in",
        nav: "Passkey sign-in",
        description: "Let accounts sign in with a passkey alone, without the password or a second step.",
        content: <PasskeySignInForm value={passkeySignIn} />,
      },
    canManageSettings &&
      emailRouting && {
        id: "email-routing",
        group: "Email",
        title: "Email routing",
        nav: "Email routing",
        description: "Which service sends, and where contact form messages go.",
        content: <EmailRoutingForm value={emailRouting} copyRecipients={getEnv().EMAIL_CC.length} />,
      },
    canManageSettings &&
      databaseLimits && {
        id: "database-limits",
        group: "System",
        title: "Database limits",
        nav: "Database limits",
        description:
          "The free plan allows a set amount of compute time and data transfer each month. The site spares the database before it runs out.",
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
    canClearCache && {
      id: "cache",
      group: "System",
      title: "Cache",
      nav: "Cache",
      description: "Rebuild every cached page and refresh the maintenance and allowlist copies. The next visits are slower for a moment.",
      content: <ClearCacheButton />,
    },
    canManageSettings && {
      id: "seo-tools",
      group: "System",
      title: "SEO tools",
      nav: "SEO tools",
      description: "Rebuild what search engines and AI tools read, without waiting for the next change.",
      content: <SeoToolsPanel indexNowConfigured={isIndexNowConfigured()} />,
    },
    canManageCron && {
      id: "scheduled-jobs",
      group: "System",
      title: "Scheduled jobs",
      nav: "Scheduled jobs",
      description: "Run a daily job now instead of waiting for it.",
      content: <CronManager canRunCron={canManageCron} canRunAuditPrune={canManageCron && canManageSettings} />,
    },
    canManageSettings &&
      canViewSecurity && {
      id: "integrations",
      group: "System",
      title: "Integration health",
      nav: "Integrations",
      description: "Each outside service, whether it is set up and whether it answers. Secrets are never shown. AI providers are on the AI overview.",
      content: (
        <Suspense fallback={<HealthSkeleton />}>
          <IntegrationHealth />
        </Suspense>
      ),
    },
  ];
  const visible = sections.filter((section): section is SettingsSection => Boolean(section));

  return (
    <div className="space-y-8">
      <PageHeader title="Settings" description="How the site, sign-in, email and database work. Each section saves on its own, and every change is audited." />

      {maintenance || ipAllowlist ? (
        <StatusBand>
          {maintenance ? (
            <Status id="settings-site" title="Public site" figure={maintenance.enabled ? "In maintenance" : "Live"} tone={maintenance.enabled ? "text-warning" : undefined}>
              {maintenance.enabled ? "Visitors see the maintenance message." : "Visitors see every page."}
            </Status>
          ) : null}
          {ipAllowlist ? (
            <Status id="settings-access" title="Admin access" figure={ipAllowlist.enabled ? "Listed addresses" : "Any address"}>
              {!ipAllowlist.enabled
                ? "The IP allowlist is off."
                : callerIp === UNKNOWN_IP
                  ? "The allowlist is on, but cannot be enforced here."
                  : `${ipAllowlist.ips.length} on the allowlist.`}
            </Status>
          ) : null}
          {databaseLimits ? <DatabaseCell state={neonState} /> : null}
        </StatusBand>
      ) : null}

      <SettingsLayout sections={visible} />
    </div>
  );
}

const DATABASE_LEVELS = { normal: "Normal", save: "Saving", stop: "Resting" } as const;

function DatabaseCell({ state }: { state: Awaited<ReturnType<typeof readNeonState>> | null }) {
  const calm = !state || (state.level === "normal" && !state.hold);
  const used = state?.report ? `${Math.floor(Math.max(state.used.compute, state.used.transfer) * 100)}% of the month's allowance used.` : "No usage reported yet.";
  return (
    <Status id="settings-database" title="Database" figure={!state ? "Unknown" : state.hold ? "On hold" : DATABASE_LEVELS[state.level]} tone={calm ? undefined : "text-warning"}>
      {state ? used : "The usage could not be read just now."}
    </Status>
  );
}

function MovedRow({ id, href, title, text }: { id: string; href: string; title: string; text: string }) {
  return (
    <li id={id} className="scroll-mt-40 space-y-0.5 px-4 py-3.5">
      <Link href={href} className={`${linkClass} inline-flex min-h-6 items-center`}>
        {title}
      </Link>
      <p className="text-xs text-muted-foreground">{text}</p>
    </li>
  );
}

async function IntegrationHealth() {
  // One read of the scheduled results, beside the cached live statuses (#144).
  const [statuses, recorded, watched] = await Promise.all([getCachedIntegrationHealth(), repos.healthState.integrationResults(), watchedResults()]);
  // The watched ones come last: they replace the rows an older version left in the database.
  return <IntegrationHealthPanel statuses={statuses} scheduled={[...recorded, ...watched]} foldUnconfigured />;
}

function HealthSkeleton() {
  return (
    <div aria-busy="true" aria-label="Checking integrations" className="space-y-2">
      {Array.from({ length: 5 }, (_, index) => (
        <div key={index} className="admin-skeleton h-12 rounded-xl" />
      ))}
    </div>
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
