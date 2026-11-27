# Workspace Rules & Session State Reference

> [!NOTE]
> The **canonical** rule and session-state files remain in `.agents/rules/rule.md` and `.agents/session_state.md` so Antigravity automatically discovers and loads them across restarts.

The files in this folder (`rule.md` and `session_state.md`) are human-readable copies kept in sync with `.agents/`:

- [`rule.md`](./rule.md) — Synced copy of [`../../.agents/rules/rule.md`](../../.agents/rules/rule.md) (data preservation, restart recovery protocol, persistent PostgreSQL storage, idempotent seeding).
- [`session_state.md`](./session_state.md) — Synced copy of [`../../.agents/session_state.md`](../../.agents/session_state.md) (architecture decisions, project milestones, verified test results, run instructions).
