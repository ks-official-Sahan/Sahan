@AGENTS.md

Avoid using token burning agents, use token efficient sub-agents using token-efficiency and caveman skills, and use haiku 5.5 for the agents with these skills, and ensure to give detailed instructions need to ensure best results. Do not use token-heavy models like sonnet 5.5 or opus 5.5 models for agents, if must have to use them, keep it to minimum and handover the heavy work to multiple subagents with token-efficient models.

## Agent skills

### Issue tracker

Issues live in GitHub Issues on ks-official-Sahan/Sahan, via the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Default five labels: needs-triage, needs-info, ready-for-agent, ready-for-human, wontfix. See `docs/agents/triage-labels.md`.

### Domain docs

Multi-context: root `GLOSSARY-MAP.md` points at the app glossary and one per package. See `docs/agents/domain.md`.
