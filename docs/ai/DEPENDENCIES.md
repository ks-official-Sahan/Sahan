# Approved dependency list: root app and workspace packages.

Last updated: 2026-12-20

Source: `package.json` (root), `packages/*/package.json`. Versions as declared (semver range). Purpose is inferred from name or usage; "see usage" = not verified.

## Rules

- No new npm package without owner approval. Ask first, state the reason and the size.
- Prefer an existing package in this list, or a platform feature, over a new one.
- Workspace packages are `@sahan-sac/*` (`workspace:*` or `workspace:^`). Change them in `packages/`, not by copying code.
- Do not add a dependency for a few lines of code (`AGENTS.md` asks for minimal over-engineering).
- Engines: Node `>=24.0.0` (root `package.json`). Package manager: pnpm (`pnpm-lock.yaml`, `pnpm install --frozen-lockfile` in CI).
- Prisma is pinned at `7.10.0` (root). Playwright at `~1.64.1`. Next at `~16.5.1`. React at `~19.2.8`.

## Root: dependencies

| Package | Version | Purpose |
| --- | --- | --- |
| next | ~16.5.1 | Framework |
| react, react-dom | ~19.2.8 | UI |
| @prisma/client | ^7.10.0 | ORM client |
| @prisma/adapter-neon | ^7.10.0 | Prisma driver adapter for Neon |
| @neondatabase/serverless | ^1.1.0 | Neon Postgres driver |
| ws | ^8.21.3 | WebSocket (Neon driver) |
| better-auth | ^1.7.6 | Auth |
| @simplewebauthn/server, /browser | ^13.3.3, ^13.3.0 | Passkeys (WebAuthn) |
| @upstash/redis | ^1.38.4 | Redis client |
| @upstash/ratelimit | ^2.1.0 | Rate limiting |
| ai | ^7.0.107 | Vercel AI SDK |
| @ai-sdk/openai | ^4.0.71 | OpenAI provider for `ai` |
| @tanstack/react-query | ^5.103.2 | Client data fetching cache (see usage) |
| @mantine/core, @mantine/hooks | ^7.17.8 | UI components and hooks |
| @tiptap/react, /pm, /starter-kit, /extension-link, /extension-image | ^3.31.3 | Rich text editor |
| sanitize-html | ^2.17.7 | HTML sanitizing (rich text, see `lib/cms/rich-text.ts`) |
| marked | ^18.0.14 | Markdown to HTML |
| turndown | ^7.2.4 | HTML to Markdown |
| zod | ^4.6.5 | Schema validation |
| resend | ^6.28.1 | Email API |
| nodemailer | ^10.0.10 | SMTP email |
| sharp | ^0.35.5 | Image processing |
| qrcode | ^1.5.4 | QR codes |
| gsap, @gsap/react | ^3.13.0, ^2.1.2 | Animation |
| three (dev: @types/three) | ^0.187.0 | Home hero 3D scene, loaded lazily (owner approved 2026-12-20) |
| motion | ^14.0.0 | Animation (see usage) |
| recharts | ^3.10.1 | Charts |
| lucide-react | ^0.445.0 | Icons |
| @tabler/icons-react | ^3.20.0 | Icons |
| @radix-ui/react-icons, @radix-ui/react-slot | ^1.3.0, ^1.1.0 | Icons, slot primitive |
| class-variance-authority | ^0.7.0 | Component variants |
| clsx | ^2.1.1 | Class name joining |
| tailwind-merge | ^2.5.4 | Tailwind class merging |
| tailwindcss-animate | ^1.0.7 | Tailwind animation plugin |
| next-themes | ^0.4.6 | Theme switching |
| mini-svg-data-uri | ^1.4.4 | SVG data URIs (see usage) |
| @vercel/analytics | ^2.0.1 | Vercel analytics |
| @vercel/speed-insights | ^2.0.0 | Vercel speed metrics |
| server-only | ^0.0.1 | Build guard against client import |
| @sahan-sac/ai-core | workspace:* | Workspace package |
| @sahan-sac/analytics-kit | workspace:* | Workspace package |
| @sahan-sac/auth-kit | workspace:* | Workspace package |
| @sahan-sac/blog-kit | workspace:* | Workspace package |
| @sahan-sac/chat-kit | workspace:* | Workspace package |
| @sahan-sac/email-kit | workspace:* | Workspace package |
| @sahan-sac/media-kit | workspace:* | Workspace package |

## Root: devDependencies

| Package | Version | Purpose |
| --- | --- | --- |
| @playwright/test | ~1.64.1 | E2E tests |
| @axe-core/playwright | ^4.14.1 | Accessibility checks in e2e |
| @electric-sql/pglite, @electric-sql/pglite-socket | ^0.5.8, ^0.2.12 | In-process Postgres for local e2e (`scripts/e2e-pglite.mjs`) |
| prisma | 7.10.0 | Prisma CLI |
| typescript | ^5.6.3 | Type checking |
| tsx | ^4.23.15 | Run TS scripts and tests |
| eslint | ^9.39.5 | Lint |
| eslint-config-next | ~16.5.1 | Next lint rules |
| eslint-plugin-react-hooks | latest | Lint rules |
| eslint-plugin-simple-import-sort | latest | Import order |
| eslint-plugin-tailwindcss | latest | Tailwind class lint |
| tailwindcss | ^3.4.14 | CSS |
| postcss | ^8.4.47 | CSS pipeline |
| postcss-preset-mantine, postcss-simple-vars | ^1.17.0, ^7.0.1 | Mantine CSS preset and variables |
| @changesets/cli | ^3.0.3 | Package versioning and release |
| @types/* (node, react, react-dom, nodemailer, qrcode, sanitize-html, turndown, ws) | see package.json | Type definitions |

Note: `eslint-plugin-*` entries use `latest`, not a pinned range. Pin them if they cause drift.

## Workspace packages (`packages/*`)

| Package | Version | Key runtime deps (from package.json) |
| --- | --- | --- |
| @sahan-sac/ai-core | 0.6.2 | @ai-sdk/openai, @anthropic-ai/sdk, ai, zod, server-only |
| @sahan-sac/analytics-kit | 0.2.1 | peer: @upstash/redis |
| @sahan-sac/auth-kit | 0.15.1 | @upstash/ratelimit, @upstash/redis, bcryptjs, ua-parser-js; peers: better-auth, hono, next, pg, drizzle-orm, @simplewebauthn/server |
| @sahan-sac/auth-kit-client | 0.1.1 | peers: better-auth, react |
| @sahan-sac/blog-kit | 0.6.2 | marked, turndown, zod, server-only, @sahan-sac/ai-core |
| @sahan-sac/chat-kit | 0.6.2 | server-only, @sahan-sac/ai-core |
| @sahan-sac/email-kit | 0.8.1 | zod; peers: resend, nodemailer |
| @sahan-sac/media-kit | 0.4.2 | zod, server-only |

Package devDependencies (tsup, tsx, typescript, drizzle-kit, hono, pg, prisma, etc.) are listed in each `packages/*/package.json`.

### Approved: `@anthropic-ai/sdk` (ai-core, ticket #131)

- Version: `1.24.0`, pinned exactly in `packages/ai-core/package.json`. Released 2026-12-21, so `pnpm-workspace.yaml` lists it under `minimumReleaseAgeExclude`; remove that entry once the release is a day old or more.
- Approved by the owner (ticket #131, parent #130).
- Purpose: Claude calls in `@sahan-sac/ai-core` through the official SDK, replacing the plain REST adapter. It adds effort, native JSON output and refusal fallback. SDK retries are off (`maxRetries: 0`), because the chain retries.
- Size: one package, with a few transitive packages (`json-schema-to-ts`, `ts-algebra`, `@opentelemetry/api`).
