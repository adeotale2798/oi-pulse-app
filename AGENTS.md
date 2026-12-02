# StrikLenz — notes for humans and AI

**Current version: V25.35** (`VERSION` at repo root).

This is an Indian-market **open interest desk** branded **StrikLenz** (display name: repo-root `APP_NAME`). Indices: NIFTY, SENSEX, BANKNIFTY. FastAPI + MongoDB + React, live data from **Zerodha Kite Connect**.

Read first:

1. [README.md](README.md) — what the app is, how it works, user edge, how it is configured
2. [docs/ORDER_EXECUTION.md](docs/ORDER_EXECUTION.md) — active account-level Kill Switch and Auto RM
3. [docs/VERSIONING.md](docs/VERSIONING.md) — bump `5.00` → `5.01` on updates; `6.00` when a whole new feature ships
4. [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — system map; [docs/ENGINEERING_RULES.md](docs/ENGINEERING_RULES.md) — how to change it
5. [docs/AI_DEVELOPMENT_RULES.md](docs/AI_DEVELOPMENT_RULES.md) — rules for coding agents
6. [docs/CHANGE_CHECKLIST.md](docs/CHANGE_CHECKLIST.md) — mandatory change, comment, test, documentation, and ship checklist
7. [docs/ABOUT.md](docs/ABOUT.md) — APIs and auth
8. [docs/DATA.md](docs/DATA.md) — Mongo collections and the poll pipeline
9. [docs/LOCAL_SETUP.md](docs/LOCAL_SETUP.md) — run locally
10. [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) — add an underlying / API / UI
11. [docs/HOSTING.md](docs/HOSTING.md) — leaving Emergent, Oracle Cloud vs keeping Mongo, GoDaddy DNS
12. [docs/AI.md](docs/AI.md) — rule copilot on the carry brief; optional LLM over OI + book
13. [docs/END_TO_END_AUDIT.md](docs/END_TO_END_AUDIT.md) — repeatable read-only local audit workflow; sample: [docs/audits/LOCAL_END_TO_END_AUDIT_2026-09-29.md](docs/audits/LOCAL_END_TO_END_AUDIT_2026-09-29.md)

Rules of the product:

- Publisher Kite token owns **OI / charts**. Guest books use **their own** Kite login.
- Publisher OI is a protected critical path: `OITracker` owns publisher OI
  snapshot requests and persists snapshots before publishing them as fresh.
  OI/read features must consume the stored snapshot stream only; they must not
  launch full-chain Kite requests, block the poll loop, or mark a failed write
  successful. The existing Straddle premium sampler uses separate lightweight
  ATM quotes through the publisher client; it must not write OI snapshots or
  update the OI cache, and it still shares provider-side rate limits.
  Provider, network, database, or process outages can still cause gaps; show
  stale/error state rather than claiming data is complete.
- Admin daily P&L journal is **admin-only**; Pro also has a separate private member journal.
- Admin configuration → **Public / Admin dashboard pages**: two ticks per page (guests vs admin desk).
- Ranked sell candidates and conditional sell-side guidance are Admin-only; never expose them to guests or paid members. Keep shared alerts and customer Desk AI market-only.
- CAS is discontinued and frozen; its retained files are legacy source only.
  Agents must never inspect, change, test, audit, document, or otherwise work
  on CAS, including its 15:20 Auto Trade and CAS expiry automation. Leave
  retained CAS files untouched; do not treat the CAS runbook as an active
  contract.
- Account-level Kill Switch and Auto RM are active, supported Order Execution features, separate from CAS. When directly requested, maintain and test them using [docs/ORDER_EXECUTION.md](docs/ORDER_EXECUTION.md); this does not authorize CAS work.
- After a finished change: bump version per `docs/VERSIONING.md`, open a PR, **merge to main**. Always. Checklist: [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md#ship--merge-to-main). New index/stock: [add-an-underlying checklist](docs/DEVELOPMENT.md#add-an-underlying) (hours, poll, Positions, journal Others, phone chrome). New UI: same PR on phone; do not grow header/sidebar.
- Protected live-data rule: without explicit administrator approval for that exact
  change, do not modify Positions, OI Change, Open Interest, strike/expiry math,
  Straddle, snapshot freshness/order, broker-book mapping, or poll
  semantics. UI polish and safe admin configuration changes remain allowed.
- Every code change must follow [docs/CHANGE_CHECKLIST.md](docs/CHANGE_CHECKLIST.md),
  including meaningful comments for major/non-obvious frontend and backend
  behavior, updates to stale comments, focused tests, documentation, and
  lockstep versioning.
- Passwordless admin is permitted only for loopback requests in local
  development when explicitly enabled; follow
  [docs/LOCAL_DEVELOPMENT_AUTH.md](docs/LOCAL_DEVELOPMENT_AUTH.md) and never
  enable it in staging or production.
- For an explicit full/local end-to-end audit request, follow
  [docs/END_TO_END_AUDIT.md](docs/END_TO_END_AUDIT.md): read-only, isolated local
  data, preserve the worktree, and create a sanitized dated report.
