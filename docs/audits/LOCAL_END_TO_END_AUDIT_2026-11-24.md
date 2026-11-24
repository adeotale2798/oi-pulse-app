# Local end-to-end audit — 2026-11-24

## 1. Executive summary

- **Version:** V24.20
- **Boundary:** Existing Windows worktree; it contained unrelated staged/unstaged changes before this audit. The configured database name is `oi_pulse`, but its host is not local. No database connection, read, or write was made.
- **Completion:** Automated validation and public-page checks completed. Authenticated Admin and live broker/feed checks remain untested.
- **Findings:** 1 low-severity open finding; 0 high, medium, fixed, or not-reproduced findings.

The full backend and frontend suites, frontend lint, and isolated production build passed. The Events phone layout is covered by a responsive component test, and the accessible maintenance and Admin login pages had no horizontal overflow at the measured widths. The protected Events page could not be visually inspected without Admin authentication, and no broker, database, or live-order actions were performed.

## 2. What went well

- Local `/ready` and `/api/version` returned HTTP 200; the version endpoint reported V24.20.
- The Events regression test verifies that the economic-events/NSE-holidays directory is the phone view, while the calendar and selected-day panel remain available at tablet widths. The focused Events test passed 5/5.
- The maintenance page and Admin login page rendered without horizontal overflow at viewport widths 320, 361, 375, 390, 431, 768, and 1025 CSS pixels. These checks do not represent the authenticated Events page.
- Backend tests, frontend Node assertion tests, frontend Jest tests, lint, and production compilation all completed successfully.
- The code-only Graphify map was refreshed after the source change. Graph extraction reported pre-existing parser warnings in `PositionsPanel.jsx` and `metricGuides.js`; the graph was still rebuilt.

## 3. Findings

### AUD-001 — Maintenance page requests protected NIFTY history

- **Severity:** Low
- **Status:** Open
- **Confidence:** High — observed in the unauthenticated browser and confirmed in source.
- **Impact:** While the public maintenance page is shown, its NIFTY history request receives HTTP 401 and the page reports that history is unavailable. This is limited to the public maintenance experience; it does not demonstrate a broker or data-integrity failure.
- **Evidence and reproduction:** Visit the maintenance page without signing in and observe the request to `/api/history/NIFTY` returning 401. The request is made by [MaintenanceScreen.jsx](../../frontend/src/components/MaintenanceScreen.jsx#L176); the history route requires `require_desk_user` in [server.py](../../backend/server.py#L2993).
- **Validation:** Browser observation plus route/client source inspection. No code change was made during the audit.
- **Suggested follow-up:** Confirm whether public maintenance should omit this request or whether the page is expected to be authenticated; then align the UI and route behavior.

## 4. Automated validation

| Check | Result |
|---|---|
| Backend full suite (`pytest -q`, run from `backend/`) | 819 passed in 7.32s |
| Frontend Node assertions (`yarn test:node`) | 71 passed; 0 failed |
| Frontend Jest (`craco test --watchAll=false --runInBand`) | 73 suites and 334 tests passed |
| Frontend lint (`eslint src`) | Passed |
| Production build (`yarn build`, with output directed to an isolated temporary directory) | Compiled successfully; 96 output files verified; temporary output removed |
| Focused Events component test | 5 passed |
| `git diff --check` | Passed; Git emitted permission warnings while scanning existing `.pytest_cache` directories |
| Local `/ready`, `/api/version` | Both HTTP 200 |

Non-fatal tool output included Node experimental-loader/module-type warnings, a Recharts test-container size warning, and a Node `fs.F_OK` deprecation warning during build. None caused a test, lint, or build failure.

## 5. Data and integration boundary

- **Database:** Configuration names `oi_pulse`; configured host is not local. No database connection or data access was performed, so isolation and database readiness were not independently verified.
- **Authentication:** Browser was unauthenticated. No credentials or local auth bypass were used.
- **Kite/feed:** The page displayed “Market closed.” Live feed freshness, Kite credentials, whitelist egress, postback reachability, and reconnection behavior were not verified.
- **Status endpoint:** `/api/status` was not called because source inspection showed it can schedule a best-effort external Kite-maintenance bulletin probe.
- **Trading:** No live or demo broker orders, cancellations, setting changes, manual polls, or other state-changing actions were performed.
- **Provider telemetry:** No provider dashboard or external usage totals were inspected; no usage claims are made.

## 6. Coverage matrix

| Area | Coverage |
|---|---|
| Backend and frontend automated tests | Tested; all reported checks passed |
| Events phone/tablet responsive behavior | Tested by component regression test |
| Public maintenance and Admin login page rendering/overflow | Partially tested; unauthenticated pages only |
| Authenticated Events visual appearance and scrolling | Untested; Admin access unavailable |
| Admin settings, API configuration, journals, and audit pages in a browser | Untested; automated tests ran, but protected screens were not opened |
| Mongo-backed persistence and data freshness | Untested; no database access |
| Kite login/session, live feed, postback, reconciliation, kill switch, Auto RM, or broker order lifecycle | Untested; no broker actions or live integration checks |
| Keyboard/accessibility review of protected screens | Untested |

## 7. Follow-up

1. With an authorized Admin session, verify the Events page on phone and tablet, including list scrolling and the tablet calendar.
2. Resolve AUD-001 after confirming the intended public maintenance-page behavior.
3. Before any Live rollout, have an operator verify Kite credentials, egress-IP whitelist, postback reachability, and reconnection/reconciliation behavior with an approved test account; begin in Monitor-only.

No product changes beyond the requested Events responsive layout and its directly related tests/documentation/version update were made as part of this audit. The pre-existing worktree changes were preserved.
