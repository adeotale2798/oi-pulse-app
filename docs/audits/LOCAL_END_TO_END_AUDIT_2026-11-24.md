# Local end-to-end audit — 2026-11-24

## 1. Executive summary

- **Version:** V24.26
- **Boundary:** Existing Windows worktree; it contained unrelated staged/unstaged changes before this audit. The configured database name is `oi_pulse`, but its host is not local. No database connection, read, or write was made.
- **Completion:** Automated validation and public-page checks completed. Authenticated Admin was exercised with isolated tests and fake Mongo storage; live Admin/browser and broker/feed checks remain untested.
- **Findings:** 4 fixed findings; no open findings from this audit.

The full backend and frontend suites, frontend coverage threshold, frontend lint, and isolated production build passed. The Admin-only Kill Switch / Auto RM role-resolution defect was fixed. Transient Admin-auth and platform-config read failures now remain retryable without clearing the Admin session, showing editable defaults, or writing over saved settings. The public maintenance screen now uses the sanitized public NIFTY preview instead of requesting protected history. The Events phone layout is covered by a responsive component test, and the accessible maintenance and Admin login pages had no horizontal overflow at the measured widths. No external database, production Admin session, broker, or live-order actions were used.

## 2. What went well

- The Events regression test verifies that the economic-events/NSE-holidays directory is the phone view, while the calendar and selected-day panel remain available at tablet widths. The focused Events test passed 5/5.
- The maintenance page and Admin login page rendered without horizontal overflow at viewport widths 320, 361, 375, 390, 431, 768, and 1025 CSS pixels. These checks do not represent the authenticated Events page.
- Backend tests, frontend Node assertion tests, frontend Jest tests and its configured expiry-helper coverage threshold, lint, Python compilation, and production compilation all completed successfully.
- Admin execution-feature availability now uses the authenticated role instead of the opaque account-scoped owner ID. A regression test verifies Admin availability remains true when Public rollout is off.
- Admin session-store failures now produce a retryable 503 instead of an invalid-login 401. The dashboard, Header, Sidebar, and Admin controls ignore explicitly unavailable auth state rather than treating it as a Public role.
- Admin platform-config reads now fail closed on Mongo errors instead of showing defaults; a save is not attempted if the existing config cannot be loaded. Config write errors also return a retryable 503.
- Fake-Mongo FastAPI tests save/reload valid Admin settings and verify config-read outages cannot trigger writes. Admin Settings UI tests cover transient load/save errors and retry behavior.
- The public maintenance screen no longer calls protected NIFTY history; it uses the sanitized public login-preview endpoint and preserves the existing session-only live ticker updates.
- The code-only Graphify map was refreshed without clustering or HTML visualization: 7,932 nodes, 20,615 edges, and 304 communities. Seven spec/data files yielded no symbols in the AST extractor.

## 3. Findings

### AUD-001 — Maintenance page requests protected NIFTY history

- **Severity:** Low
- **Status:** Fixed
- **Confidence:** High — observed in the unauthenticated browser and confirmed in source.
- **Impact:** Before the fix, the unauthenticated maintenance page requested `/api/history/NIFTY`, which requires a desk user and returned 401.
- **Evidence:** The earlier browser observation and route/source inspection confirmed the public component called the protected history endpoint.
- **Fix and validation:** The maintenance page now seeds its NIFTY display only from `/api/public/login-preview/oi`, which returns a sanitized public snapshot; live ticker updates remain unchanged. The component regression test verifies the public endpoint is used and `/history/NIFTY` is not requested.

### AUD-002 — Admin execution controls were gated by Public rollout

- **Severity:** Medium
- **Status:** Fixed
- **Confidence:** High — reproduced by the supplied Admin-only/Public-off screenshots and confirmed in source.
- **Impact:** Admin's account-scoped owner key is an opaque hash, but the status response inferred Admin role only when the owner key was the literal `"admin"`. It therefore evaluated Admin availability as Public availability, hiding Kill Switch and Auto RM when Public rollout was off.
- **Evidence and reproduction:** With Admin availability enabled and Public availability/rollout disabled, the Admin dashboard omitted both controls. Enabling Public made them appear. `order_execution_scope_id()` returns an `oe:<digest>` key; `_order_execution_feature_response()` incorrectly used that key to infer role.
- **Fix and validation:** The status response now receives the authenticated role explicitly for feature availability and Live readiness. Regression coverage in [test_order_execution_isolation.py](../../backend/tests/test_order_execution_isolation.py) passes for Admin-only, member-hidden, and Public-member-enabled cases. The full backend suite passed.

### AUD-003 — Transient Admin auth failures could clear the session and switch the UI to Public

- **Severity:** Medium
- **Status:** Fixed
- **Confidence:** High for the code path; the production incident was not independently reproduced from live logs.
- **Impact:** A Mongo error during Admin-session lookup was swallowed as “no session,” so protected settings endpoints returned HTTP 401. The global 401 handler clears the ephemeral Admin token. Separately, `/auth/state` can explicitly report `auth_unavailable`; several UI consumers previously applied its `is_admin: false` field as a real role change, and the dashboard's Admin-controls poller rebroadcast that result.
- **Evidence:** `_find_one_capped()` previously returned `None` for database exceptions; `require_admin()` then returned “Admin only.” `auth_state()` already marks a missing database with `auth_unavailable`, but its consumers did not distinguish that from an authoritative Public response. The user reports intermittent Admin Settings failures and the dashboard showing only Public controls; no production request logs or authenticated browser trace were available.
- **Fix and validation:** Admin-session lookups now log the failure type and return HTTP 503 when the store is unavailable; missing, invalid, and expired tokens remain 401. Auth state consumers preserve the last verified role on explicit unavailability and do not rebroadcast it. Regression tests cover 503 vs 401, valid Admin access, Admin config save/reload using fake Mongo, and the Admin Settings load/save outage UI.

### AUD-004 — Platform-config read failures could load defaults and risk replacing saved settings

- **Severity:** Medium
- **Status:** Fixed
- **Confidence:** High for the code path; no production database trace was available.
- **Impact:** The shared platform-config loader treated Mongo read errors as an empty document. Admin Settings could therefore show defaults; if a subsequent write succeeded after a transient read failure, the read-modify-write route could replace saved provider configuration, including encrypted credentials, with values derived from the empty document.
- **Evidence:** `_load_platform_config()` catches lookup exceptions and returns `{}`. The Admin config GET exposed that result as defaults, while POST built `google`, `razorpay`, and broker subdocuments from the same empty result.
- **Fix and validation:** Admin platform-config GET and POST now use a bounded strict lookup and return HTTP 503 on read failure; POST does not attempt a write in that case. Write failures also return HTTP 503. Tests cover read failure, skipped write, write failure, and valid save/reload with fake Mongo.

## 4. Automated validation

| Check | Result |
|---|---|
| Backend full suite (`pytest -q`, run from `backend/`) | 828 passed |
| Frontend Node assertions (`yarn test:node`) | 71 passed; 0 failed |
| Frontend Jest coverage (`yarn test:coverage`) | 73 suites and 342 tests passed; configured expiry helper line threshold met; overall source line coverage 31.23% |
| Focused Admin auth resilience tests | 8 backend tests and 20 frontend tests passed |
| Focused MaintenanceScreen component test | 6 passed; public preview used and protected history not requested |
| Frontend lint (`eslint src`) | Passed |
| Production build (`yarn build`, with output directed to an isolated temporary directory) | Compiled successfully; 96 output files verified; temporary output removed |
| Focused Events component test | 5 passed |
| Python compilation (`server.py`, `app_version.py`, focused tests) | Passed |
| `git diff --check` | Passed |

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
| Backend and frontend automated tests/required coverage thresholds | Tested; all reported checks passed |
| Events phone/tablet responsive behavior | Tested by component regression test |
| Public maintenance and Admin login page rendering/overflow | Partially tested; unauthenticated pages only |
| Authenticated Events visual appearance and scrolling | Untested; Admin access unavailable |
| Admin settings | Save/reload and outage handling tested with an isolated fake database; live browser workflow and real Mongo persistence untested |
| Other protected API configuration, journals, and audit pages in a browser | Untested; protected screens were not opened |
| Mongo-backed persistence and data freshness | Untested; no database access |
| Kite login/session, live feed, postback, reconciliation, kill switch, Auto RM, or broker order lifecycle | Untested; no broker actions or live integration checks |
| Keyboard/accessibility review of protected screens | Untested |

## 7. Follow-up

1. With an authorized Admin session, verify the Events page on phone and tablet, including list scrolling and the tablet calendar.
2. Before any Live rollout, have an operator verify Kite credentials, egress-IP whitelist, postback reachability, and reconnection/reconciliation behavior with an approved test account; begin in Monitor-only.

The Admin auth-resilience and platform-config outage fixes, plus valid Admin settings save/reload behavior, were tested and documented. The pre-existing worktree changes were preserved.
