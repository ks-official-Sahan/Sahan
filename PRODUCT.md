# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Clients (primary).** Founders and businesses looking for an engineer to build a web product. They arrive from search, AI answers, LinkedIn or a referral, skim proof, and decide whether to start a conversation.
- **Recruiters and hiring managers (secondary).** They check track record, stack depth and seniority, then open the CV, the experience timeline or LinkedIn.
- **The owner and editors (admin).** Sahan and invited editors run the site's content, blog, media, leads and chatbot from `/admin`.

## Product Purpose

Personal portfolio and lead engine for Sahan Sachintha, a full-stack software engineer in Sri Lanka available for remote work. Success: a qualified client sends a message (contact form, WhatsApp, Telegram, email); a recruiter reaches the CV or a contact channel.

## Positioning

A working engineer's portfolio that is itself a production system: a self-built CMS with roles, audit, backups, monitors, a RAG chatbot, a headless content API and agent-readiness. The site is evidence of the skills it sells.

## Operating Context

- Public site: home, works (case studies), about (experience, services, skills), updates (blog), contact, CV (printable).
- Admin: Operate-mode CMS used on desktop and phone; leads inbox, blog editor, media library, users/roles, monitoring.
- Discovery through Google, AI answer engines (llms.txt, Markdown negotiation, JSON-LD), LinkedIn and GitHub.

## Capabilities and Constraints

- Next.js (App Router, `proxy.ts`), Prisma on Neon Postgres, Tailwind + Mantine, GSAP available.
- Content is CMS-driven (`lib/cms/registry`); copy changes go through CMS defaults, not hard-coded strings.
- Security, cache and audit rules in `AGENTS.md` are binding.

## Brand Commitments

- Name: Sahan Sachintha. Role line: Full-Stack Software Engineer.
- Keep the current identity and evolve it (confirmed 2026-12-14): lime signal accent, CRT monitor mascot, dark-first site with a real light theme.
- Tagline: "Never Give Up Until I Make a Difference!"

## Evidence on Hand

- Real projects with cover art (on Cloudinary, `docs/admin.md`) and CMS project records.
- Real experience timeline (`contents/experience.ts`, CMS), services, skills, GitHub stats.
- No testimonials or client logos with permission on file. Do not invent reviews, client counts, ratings or urgency.

## Product Principles

1. Clients first, recruiters always one click away (CV, experience).
2. Prove, don't claim: show shipped work and the site's own engineering.
3. Honest UX only: no fake urgency, fake proof, confirm-shaming or hard-to-leave flows.
4. Fast and calm: answers inside 400 ms, motion that confirms, never decorates.
5. Readable by people and machines alike (SEO, AEO, GEO).

## Accessibility & Inclusion

WCAG 2.2 AA. Respect `prefers-reduced-motion`. Eye-friendly dark mode (no pure black, no pure white body text).
