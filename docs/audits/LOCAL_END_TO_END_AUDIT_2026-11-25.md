# Local end-to-end audit — 2026-11-25

## Executive summary

- **Rerun time:** 2026-11-25 13:54 IST.
- **Code-tree version:** V24.37. The already-running local services were not
  restarted. Current `/ready` and `/api/version` responses still report
  V24.36.
- **Environment:** Frontend/backend are reachable on loopback. The current
  `backend/.env` names `oi_pulse`; the earlier audit recorded
  `oi_pulse_local_audit_2026_11_25`. The running process's active database was
  not independently verified, so no database-backed account/data APIs were
  called in this rerun.
- **Status:** Partial audit. The complete configured automated suite and
  focused fake-broker/UI execution tests passed. A stale local backend, an
  unverified database boundary, and zero measured coverage for core Dashboard,
  Positions, and CAS panels prevent a claim of full end-to-end verification.
  One source-confirmed performance risk remains open; reported live execution
  and Admin-auth incidents were not reproduced.
- **Write-test follow-up:** Safe Admin settings writes were exercised against a
  fresh, uniquely named local Mongo database, verified by readback, restored,
  and then removed. The configured non-loopback `oi_pulse` database and
  already-running services were not touched.
- **Finding counts:** 1 high-potential issue not reproduced, 4 medium
  open/not-reproduced findings, and 1 low-severity issue fixed.
- **Overall:** The existing fake-broker Kill Switch/Auto RM suite and the full
  frontend suite pass. Post-login Terms verification now uses the branded
  loading state and a single authenticated status request in the normal path;
  server verification remains fail-closed. The loopback frontend returns HTTP
  200, while the backend health/version endpoints report V24.36 against the
  V24.37 worktree. Authenticated screens, account positions, instrument rows,
  protection API latency, and live execution were not inspected in this
  rerun.

## What went well

- Current safe health checks: `/ready` returned HTTP 200 and `/api/version`
  reported V24.36; `http://localhost:3000/dashboard` returned HTTP 200. The
  backend process was not restarted, and no browser JavaScript/API journey was
  started against the unverified database.
- The already-open local dashboard mounted and displayed its LIVE freshness
  indicator. This indicator does not establish that broker positions or order
  execution are available.
- Existing Order Execution UI behavior is designed to use settings returned by
  the status response immediately; history and Auto RM positions load
  separately. A focused component test verifies the settings form is visible
  while history is still pending.
- Existing fake-Kite tests cover the Kill Switch/Auto RM lifecycle, including
  confirmed exits/protection, metadata failures, ambiguous submissions,
  account isolation, and recovery after a stream disconnect.
- The post-login Terms gate now uses the app's branded loading state rather
  than a Terms-specific checking screen. Its focused tests verify the single
  status request, Terms content from that response, acceptance blocking,
  returning-user behavior, and retry after a transient outage.
- The full execution-specific test subset passed: fake-broker runtime,
  account isolation, postback, and Admin audit tests passed alongside the
  three execution-related frontend suites.
- The focused SettingsModal suite passed (9 tests). Its Order Execution
  response fixture now includes the rollout and operator-readiness booleans
  returned by the backend defaults, eliminating a React uncontrolled-input
  warning that was caused by the incomplete test fixture, not runtime behavior.
- The local Admin session had succeeded earlier in this audit session. No
  attempt was made to provoke an authentication failure.
- No live orders were placed, cancelled, or modified. CAS was not activated.

## Functionality inventory

Source inventory for this pass covered the public routes (`/`, `/login`,
`/signup`, `/sitewalkthrough`, `/legal/:document`), Admin/member routes
(`/admin`, `/admin/settings`, `/admin/settings/landingpage`,
`/admin/subscriptions`, `/admin/membership-analytics`,
`/admin/order-execution-audit`, `/account`, `/account/feedback`,
`/account/journal`, `/kite-callback`), and the authenticated Dashboard route.
The Dashboard source lists 14 tabs: OI Change, Open Interest, Strike Table,
Sell Candidates, Build-up, Positions, Alerts, Activity, Events, Straddle,
Index Risk, CAS, Market Intel, and Global Markets.

This is an inventory, not a claim that every route or tab was opened and
interacted with in a live browser. Full configured tests exercised available
unit/API suites; the runtime walk-through is blocked until the local database
boundary and backend/worktree version are aligned. Destructive controls,
configuration writes, live broker actions, and data-bearing routes were not
used to manufacture test states.

## Findings

### AUD-001 — Positions polling performs frequent broker and persistence work

- **Severity/status:** Medium · open
- **Confidence:** High that the code path runs as described; the effect on the
  reported crashes has not been measured.
- **Evidence:** The Dashboard starts with a 2-second Positions interval and
  applies the Admin-configured interval with a 1-second minimum. The shared
  Positions book poller calls `/api/positions`. On a successful request the
  backend fetches Kite positions and margin data, then schedules trade-ledger
  persistence and Admin journal snapshot work.
- **Observed behavior:** The shared browser recorded repeated Positions
  requests roughly 1.5 seconds apart. The audit guard aborted them before they
  reached the backend; the currently configured interval was not read.
- **Impact:** At the default cadence this can produce about 30 book requests
  per minute per active browser, with multiple broker reads and asynchronous
  persistence per successful request. This is a credible load contributor,
  not proven to be the cause of the reported slowness or crashes.
- **References:** `frontend/src/pages/Dashboard.jsx` (Positions interval),
  `frontend/src/lib/positionsBookPoll.js` (live cadence),
  `frontend/src/lib/positionsBook.js` (shared poller),
  `backend/server.py` (Positions route, margin calls, ledger persistence).
- **Validation:** Full backend/frontend suites passed. Browser requests were
  blocked by the audit guard, so backend load was not generated or measured.
  Changing the cadence would alter protected polling semantics and was not
  authorized by this audit.

### AUD-002 — Historical live protection failure remains unverified

- **Severity/status:** High potential impact · not reproduced
- **Confidence:** Low on the underlying production cause.
- **Evidence:** The historical sanitized event supplied for this incident
  identifies a `NetworkException` during Order Execution event processing,
  but does not include the underlying Kite operation, HTTP status, or full
  server traceback. In this local browser, `/api/order-execution/status` was
  intentionally aborted by the audit guard; the resulting `net::ERR_FAILED`
  and “Protection status is unavailable” UI are guard artifacts. The fake
  broker suite passes but cannot establish live Kite connectivity.
- **Impact:** If the historical live failure recurs, Kill Switch or Auto RM may
  remain degraded; this run does not establish whether it recurred or why.
- **References:** `backend/order_execution_runtime.py`,
  `frontend/src/components/OrderExecutionControls.jsx`,
  `backend/tests/test_order_execution_e2e.py`.
- **Validation:** 847 backend tests passed, including fake-broker execution
  tests. No live order or account-position call was made.

### AUD-003 — Admin authentication incident not reproduced

- **Severity/status:** Medium potential impact · not reproduced
- **Confidence:** Low on the original failure cause.
- **Evidence:** Local Admin login had succeeded earlier in the session and the
  dashboard remained mounted. The current protection-status request was
  blocked before reaching authentication middleware, so it cannot confirm or
  disprove the reported production authentication error.
- **Impact:** A production session-store outage or invalid session could still
  prevent Admin controls from loading; no production logs were available to
  attribute the incident.
- **References:** `backend/server.py` Admin-session lookup and
  `backend/tests/test_admin_auth_resilience.py`.
- **Validation:** The full backend suite passed. No production authentication
  attempt or session-store fault was induced.

### AUD-004 — Post-login Terms verification used a redundant serial request

- **Severity/status:** Low · fixed
- **Confidence:** High; confirmed in source and focused component tests.
- **Evidence:** `EntryTermsGate` previously fetched public Terms content and
  then fetched authenticated Terms status, even though the status response
  already contains current content and revision. It showed a separate
  “Checking current Terms…” screen during those requests.
- **Impact:** Added an unnecessary sequential request and exposed a
  Terms-specific wait state on every authenticated entry.
- **Fix:** Use the existing branded loading state and the authenticated status
  response for both Terms content and acceptance. The desk remains blocked
  until verification succeeds; acceptance, legacy migration, update notices,
  and retry behavior remain in place.
- **References:** `frontend/src/components/EntryTermsGate.jsx`,
  `frontend/src/components/EntryTermsGate.spec.js`,
  `backend/server.py` (`GET /legal/terms/status`).
- **Validation:** 5 focused Terms-gate tests passed; the complete configured
  validation suite passed.

### AUD-005 — Local runtime does not match the audited worktree or verified data boundary

- **Severity/status:** Medium · open (environment blocker; not confirmed as a
  product defect)
- **Confidence:** High for the observed version/configuration mismatch; unknown
  for the active database used by the running process.
- **Evidence:** The worktree `VERSION` is V24.37, but current loopback
  `/ready` and `/api/version` both report V24.36. The current
  `backend/.env` declares `DB_NAME=oi_pulse`, while the prior audit recorded
  `oi_pulse_local_audit_2026_11_25`. The running process's effective DB name
  was not independently verified.
- **Impact:** The browser cannot verify V24.37 runtime behavior against a
  confirmed isolated database. Restarting the process or calling authenticated
  data endpoints could disrupt the owner or expose/persist real account data.
- **Validation:** Frontend route returned HTTP 200; `/ready` and `/api/version`
  responded with V24.36. No service restart or DB-backed API request was made.
- **Resolution required:** Confirm an isolated local database and explicitly
  authorize a safe service restart/browser pass before testing the live app.

### AUD-006 — Core live dashboard panels have no measured frontend coverage

- **Severity/status:** Medium · open (coverage gap)
- **Confidence:** High; measured by the configured frontend coverage run.
- **Evidence:** The Jest coverage report lists `Dashboard.jsx`,
  `PositionsPanel.jsx`, and `CasPanel.jsx` at 0% statement coverage. This is
  despite the complete configured suite passing.
- **Impact:** The automated suite does not establish rendering, responsive
  behavior, or interaction correctness for these core panels. Unit tests for
  services and helper modules cannot substitute for a full browser journey.
- **Validation:** Full frontend suite passed (74 suites, 354 tests); the
  coverage report showed zero statements exercised in these three files.
- **Resolution required:** Add isolated UI/integration coverage or conduct a
  browser walkthrough after the local data boundary is verified. Do not use
  live order-submitting controls for that walkthrough.

## Automated validation

Command: `powershell -ExecutionPolicy Bypass -File scripts/test-all.ps1`

- Backend: **847 passed**.
- Feedback/expiry helper coverage gate: **25 passed**, 100% line and branch
  coverage.
- Frontend: **74 suites and 354 tests passed**; standalone Node assertions
  passed.
- Frontend lint: passed.
- Production frontend build: compiled successfully.
- `git diff --check`: passed for tracked changes; the new report was separately
  checked for trailing whitespace.
- Focused execution subset: **82 backend tests** passed using fake broker
  objects; **21 tests across 3 frontend suites** passed.
- Focused SettingsModal suite: **9 tests passed** with no React
  uncontrolled-input warning after aligning its mocked policy with backend
  defaults.
- No production/live broker API or database endpoint was exercised.
- Non-blocking existing toolchain warnings included Node experimental-loader /
  module-type warnings and the `fs.F_OK` deprecation warning.

## Data and integration boundary

- Current configuration exposes only the database name `oi_pulse`; the actual
  running-process DB was not verified. The prior audit's isolated DB
  observation is not assumed to describe this rerun.
- Current safe runtime responses were `/ready` 200 / V24.36,
  `/api/version` V24.36, and frontend route HTTP 200. The worktree is V24.37.
- `/api/status` was not called in this rerun because it schedules a cached
  external maintenance-bulletin probe. Its earlier `mode=live` observation is
  not a current broker-readiness check.
- The prior audit pass recorded the process-level live-order gate as off; it
  was not re-read in this rerun. No broker orders, cancellations, or
  modifications were attempted in either pass.
- Browser guards blocked `/api/positions` and `/api/order-execution/**` before
  backend receipt. Their `net::ERR_FAILED` messages are not product API
  failures.
- `/api/positions` was not called directly because it schedules persistent
  ledger/journal work. The current Admin index and Positions-poll settings
  were not queried: available settings reads can refresh or persist
  day-specific alert defaults, which is outside this read-only audit.
- The public `/api/status` endpoint was timed for responsiveness. It returned
  `mode=live`, but the unauthenticated response omits private Kite readiness
  fields. That endpoint also schedules the application's best-effort public
  maintenance-bulletin probe; no Kite or paid-provider request was manually
  triggered.
- No broker positions, instrument rows, balances, usernames, or raw account
  payloads were read or recorded.

## Coverage matrix

| Area | Coverage | Notes |
|---|---|---|
| Local readiness and version | Partial | `/ready` 200 and frontend HTTP 200; backend reports V24.36 while worktree is V24.37 |
| Dashboard startup | Partial | Earlier dashboard observation only; current authenticated runtime was not opened against unverified DB |
| Post-login Terms gate | Automated component tests | Branded loading, single status request, content, acceptance, and retry verified; existing browser session did not re-enter the gate |
| Order Execution controls loading | Automated UI + fake backend tests | 21 frontend tests and 82 backend execution tests passed; no live status request or latency measured |
| Kill Switch and Auto RM lifecycle | Automated fake broker | No real Kite session/order flow; no order mutation attempted |
| Admin authentication | Partial | Local login previously succeeded; current auth API was not called; production incident not reproduced |
| Positions polling | Source + prior guarded browser observation | Requests aborted before backend; exact configured cadence unknown; no current account fetch |
| BankNifty disabled visibility | Untested | Current Admin enabled-index configuration was not read |
| Broker positions and instrument metadata | Untested | Positions route can persist ledger/journal data |
| Guest/member workflows and responsive layouts | Untested in this rerun | DB boundary unverified; full visual screen-by-screen review remains incomplete |
| Dashboard / Positions / CAS panel rendering | Coverage gap | `Dashboard.jsx`, `PositionsPanel.jsx`, `CasPanel.jsx` show 0% statement coverage |

## Follow-up

1. Confirm the local runtime uses an isolated DB, align/restart it only with
   owner authorization, and verify it reports the current worktree version.
2. After that boundary is established, perform a read-only browser walkthrough
   across the Dashboard, settings, membership, journal, and legal surfaces;
   never exercise destructive or order-submitting controls.
3. Measure authenticated Positions request frequency and Mongo/Kite call
   counts in the isolated local environment. Any cadence change requires
   explicit approval because it changes protected polling semantics.
4. To identify the historical `NetworkException` cause, inspect the sanitized
   server traceback for that timestamp, including the failing Kite method and
   HTTP/status detail. Do not include credentials or raw account payloads.
5. Recheck BankNifty visibility against the current Admin setting using a
   genuinely read-only configuration source before changing index UI behavior.
6. Do not treat fake-broker success as live-order certification. Keep Live
   execution disabled until operational checks are completed on an approved
   account.

## Follow-up: isolated write-and-reset audit — 2026-11-25 14:13 IST

The owner requested temporary writes followed by reset. The configured
`backend/.env` database host is non-loopback/remote, so it was not used. Instead,
the audit used a previously absent, uniquely named database on the local
MongoDB listener. The in-process FastAPI harness disabled application startup
tasks, loaded no `.env` values, kept the Order Execution Live gate false, and
stubbed CAS egress-IP detection. No broker/provider request, live-data refresh,
CAS activation, or order action was made.

### Temporary writes and reset evidence

- Dashboard/Admin settings: changed visible-page preferences, read them back,
  rejected an invalid Positions interval, restored the captured values, and
  verified the baseline.
- Admin platform/landing settings: toggled public landing, guest sign-in,
  entry wait, and plan-details visibility; read back the values, rejected an
  invalid wait, restored the baseline, and verified it.
- Order Execution Admin policy: temporarily enabled only Public feature
  availability while leaving account activation and Live execution off;
  verified readback, confirmed an unready Live enable was rejected, restored
  the full captured policy, and verified exact equality.
- CAS Admin settings: temporarily changed non-live lot settings with both
  trade arms off, rejected an invalid mode, restored the original in-memory
  policy, and verified exact equality. No CAS reset/activation/injection was
  invoked.
- Terms Admin: rejected too-short content, published temporary content, and
  verified the public readback. This endpoint has no delete/undo operation, so
  reset was performed by dropping the disposable database.
- **Reset verified:** the disposable database was dropped and confirmed absent;
  the unique temporary CAS state-file path was confirmed absent. The
  configured database and its settings were never opened.

### Current automated verification

Reran `powershell -ExecutionPolicy Bypass -File scripts/test-all.ps1` after the
write audit and SettingsModal fixture correction:

- Backend: **847 passed**.
- Feedback/expiry coverage gate: **25 passed**, 100% line and branch coverage.
- Frontend: **74 suites / 354 tests passed**.
- Frontend lint and production build: passed.
- Focused SettingsModal suite: **9 passed**.
- The complete suite emits existing Node module-type / experimental-loader
  warnings; no test, lint, or build failures occurred.

### Remaining boundary

This improves write-path confidence for the listed Admin settings, but it does
not mean every route, user role, responsive screen, external integration, or
edge case was exercised. The full authenticated browser walkthrough remains
blocked by the existing runtime/version and configured-database mismatch.
Guest/member persistence, billing-provider flows, actual broker connectivity,
live order execution, market-data freshness, and the zero-coverage Dashboard,
Positions, and CAS panels remain unverified in a live runtime. Keep those
flows explicitly marked partial or untested; do not infer a pass from the
isolated test database or fake-broker suite.
