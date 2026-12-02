# Rules for AI coding agents on StrikLenz

For local passwordless admin testing, follow
[`LOCAL_DEVELOPMENT_AUTH.md`](./LOCAL_DEVELOPMENT_AUTH.md). Preserve its
backend-only, opt-in, development-only, loopback-only enforcement; never enable
the bypass on staging or production.

**Frozen scope: CAS is discontinued.** Never inspect, change, test, audit,
document, or otherwise work on CAS, including its 15:20 Auto Trade, CAS expiry
automation, UI, API, tests, and runbooks. Leave its retained files untouched.
Account-level Kill Switch and Auto RM are separate, active Order Execution
features; maintain and test them only when requested, using
[`ORDER_EXECUTION.md`](./ORDER_EXECUTION.md). Do not confuse Auto RM with CAS
Auto Trade.

1. Read [ARCHITECTURE.md](./ARCHITECTURE.md), [ENGINEERING_RULES.md](./ENGINEERING_RULES.md), [../AGENTS.md](../AGENTS.md), and `VERSION` before coding.
2. Reuse `universe`, holidays, payoff, journal helpers. Do not create a second index list.
3. Never duplicate services/components/utilities that already exist.
4. Follow existing names and folders. New underlyings go in `universe` first.
5. Do not modify unrelated files. Do not drive-by reformat.
6. Do not remove working features. Publisher Kite owns OI; guest books use guest Kite; journal is admin-only.
7. Never hardcode secrets. Use env + vault. Keep `.env.example` updated.
8. Do not add dependencies unless the task cannot be done with the current stack.
   For every package or lockfile update, complete the package, dependency, and
   supply-chain risk section in [`CHANGE_CHECKLIST.md`](./CHANGE_CHECKLIST.md):
   review advisories and breaking changes, inspect the full lockfile diff, run
   frozen installation and validation, check protected-data boundaries, and
   document rollback steps.
9. Add tests for universe, hours, symbol parse, payoff, and money math you change.
10. Update docs when architecture or the catalog changes.
11. Keep diffs small. Bump version lockstep when shipping ([VERSIONING.md](./VERSIONING.md)).
12. Run the nearest pytest / `node *.test.js`. Do not claim a full rewrite of `server.py` was required for a catalog change.
13. Check regressions: default enabled indices still NIFTY/SENSEX/BANKNIFTY; settings still reject unknown ids; MCX majors stay off until Admin enables them.
14. Prefer incremental changes. Do not enable Crude/Gold/Silver/NG polling as a surprise (admin Enable is the switch).
15. No temporary hacks (fake spot, NSE hours for MCX, hardcoded tokens).
16. Significant choices → `docs/decisions/ADR-NNN-*.md`.
17. Inspect `oi_service.get_snapshot` before inventing a new chain fetcher.
18. Do not rewrite `Dashboard.jsx` / `PositionsPanel.jsx` / `server.py` “for cleanliness”.
19. Decide from the repo when the behavior is already specified (version bump, universe, auth headers).
21. After a finished change: bump version, open a PR, **merge to `main`**. Do not leave work only on a feature branch.
22. New index / stock / commodity: follow the checklist in [DEVELOPMENT.md](./DEVELOPMENT.md#add-an-underlying) — `session_group` hours, poll only in those hours, Positions shows the Kite leg, journal + heatmap **Others**, phone chrome, tests, merge to main.
23. New desk UI: phone in the same PR. Do not grow header/sidebar/sticky chrome — extra indices use `INDEX_CHIP_CAP` (dropdown / slide). Follow [DEVELOPMENT.md](./DEVELOPMENT.md#add-a-ui-component).
24. Before introducing a number (poll ms, hours, threshold, TTL): check Admin configuration (`DEFAULT_SETTINGS`, SettingsModal, `/settings`, `/config`). If a setting exists, read it end to end (UI + backend loop + labels). Do not cap it tighter than the form allows.
25. Protected live-data rule: do not change OI, OI Change, Open Interest, strike
    math, Positions, broker-book/P&L mapping, Straddle, snapshot
    freshness, expiry selection, or poll semantics unless the administrator
    explicitly approves that exact behavior change. UI polish and safe settings
    changes may proceed; otherwise stop and ask. `OITracker` is the sole owner
    of publisher full-chain OI snapshot requests. OI read routes and new OI
    features must use persisted snapshots, never launch a parallel full-chain
    request or await feature-specific work in the capture/persist path. The
    existing Straddle premium sampler is a separate lightweight ATM quote
    path; it must not write OI snapshots or update the OI cache, and it shares
    provider-side limits. A successful poll means the snapshot upsert
    succeeded; failures must remain visible as stale/error state. Do not promise
    zero gaps during Kite, network, MongoDB, or process outages.
26. Before every edit, read [`CHANGE_CHECKLIST.md`](./CHANGE_CHECKLIST.md).
    Major/non-obvious frontend and backend behavior must have a concise
    why/invariant comment. If code changes invalidate a nearby comment, update
    that comment in the same change. Complete the checklist's tests, docs,
    version, diff, and ship steps.
