# Which AI model built what

Purpose: record which Claude model built which part of the repo, from git Co-Authored-By trailers, plus the owner's stated workflow for Dec 2026.

Last updated: 2026-12-22

## Method

- Command: `git log --format='%h %ad %s%n%b' --date=short`, and `git log --all -i --grep='Co-Authored-By: Claude'`.
- Repo history: 664 commits (`git log --all`). 18 carry a Claude trailer.
- Trailer values seen: "Claude" (11 commits), "Claude Sonnet 4.6" (5), "Claude Sonnet 5" (2), "Claude Opus 5.6" (8, AI release 1 commits from 2026-12-22).
- Commits without a trailer: model UNKNOWN. Git does not record it. Do not infer it from dates or subjects.
- No git evidence for Claude 3.7, GPT-4o or o3-mini. Not listed as builders.

## Commits with a model trailer

| Date | Hash | Model trailer | Area (commit subject) |
|---|---|---|---|
| 2026-09-20 | f0df17f | Claude Sonnet 4.6 | fix: address all high/medium/low review findings |
| 2026-09-21 | 11bd5d7 | Claude Sonnet 5 | fix: address CodeRabbit accessibility and correctness findings |
| 2026-09-21 | 7faddd4 | Claude Sonnet 4.6 | fix: wrap WorksExplorer in Suspense boundary (static render) |
| 2026-09-21 | cabb20f | Claude Sonnet 4.6 | fix: skill picker vertical marquee |
| 2026-09-21 | 41a535e | Claude Sonnet 4.6 | fix: SkillGroupCard marquee when skills > 3 |
| 2026-09-21 | ad897f6 | Claude Sonnet 4.6 | fix: LinkedIn and X icon viewBox |
| 2026-09-21 | a7c590f | Claude Sonnet 5 | fix: LinkedIn and X icon logo paths |
| 2026-12-14 | 0b8c745 | Claude | fix(account): keep toast when passkey or authenticator removed |
| 2026-12-17 | 741bb4e | Claude | feat(admin): ink, mint and violet design system |
| 2026-12-17 | e7de440 | Claude | feat(admin): shell redesign, collapsible menus, two-key shortcuts |
| 2026-12-17 | cc4653b | Claude | feat(admin): dashboard and leads redesign |
| 2026-12-17 | 90d5274 | Claude | feat(admin): sign-in redesign and instant navigation |
| 2026-12-17 | e73a14c | Claude | feat(admin): unlock page with Turnstile; Turnstile hardening |
| 2026-12-17 | 4343a31 | Claude | feat(admin): six-cell one-time code |
| 2026-12-17 | 859c6c7 | Claude | fix(admin): motion audit fixes |
| 2026-12-18 | 5d33c7f | Claude | fix(admin): design review fixes; unlock fails open on Cloudflare outage |
| 2026-12-18 | 1415407 | Claude | fix(admin): four stat tiles from 1280px |
| 2026-12-18 | 33e1c69 | Claude | docs(admin): DESIGN.md and token sidecar |
| 2026-12-22 | 9fd5b05 | Claude Opus 5.6 | test(ai): the Anthropic models page is titled with the provider's full label (#138) |
| 2026-12-22 | ca6cf12 | Claude Opus 5.6 | fix(ai): Overview chain rows follow the saved chain; providers not set up say so (#139) |
| 2026-12-22 | 3348197 | Claude Opus 5.6 | Merge ticket/139 into ticket/142 |
| 2026-12-22 | 4b66618 | Claude Opus 5.6 | feat(ai): usage limits per provider and model (#142) |
| 2026-12-22 | b1482d9 | Claude Opus 5.6 | fix(ai): images and the single-provider live test obey usage limits (#142) |
| 2026-12-22 | ab213cc | Claude Opus 5.6 | wip(ai): partial work on #140, saved after a restart |
| 2026-12-22 | 8f095d9 | Claude Opus 5.6 | wip(ai): partial work on #152, saved after a restart |
| 2026-12-22 | 03929da | Claude Opus 5.6 | wip(ai): partial work on #143, saved after a restart |

## Dec 2026 PR sessions (no trailer in git)

Owner-stated workflow, not verifiable from git. Built with Claude Opus 5.5 orchestrating Claude Haiku 5.5 sub-agents.

| PR | Merge commit | Area |
|---|---|---|
| #124 | 9ac5781 | Monitoring redesign (dashboard, Product pages, incidents) |
| #125 | 53ad11b | Workflows fix (remove legacy claude-review.yml, 010f272) |
| #126 | 645a41d | Feedback, backups detail and restore, API clients dashboard |
| #128 | cf902ee | Legal, PDPA pages, cookie consent, data request form |

The commits in these PRs (for example 3530b11, e7f08bd, c6db669, 23ea1b1) have no Co-Authored-By trailer. Mark them "owner-stated: Opus 5.5 + Haiku 5.5" in any audit that needs model names.

## Project rule (CLAUDE.md, AGENTS.md)

- Sub-agents use Haiku 5.5.
- Avoid Sonnet and Opus for sub-agents. Use them only for the orchestrator, and keep that use minimal.
- Commit 08eefad (2026-10-10, "docs(agents): use haiku 5.5 for subagents") records the change.
- Commits 33702a8 and e6ace0d (2026-10-09) moved claude.yml and claude-review.yml to Haiku 5.5.

## Row template

| YYYY-MM-DD | short hash | model trailer, or "none" | area (commit subject) |

Add a row for each commit that carries a trailer. Commits without one stay unlisted or are marked "none".
