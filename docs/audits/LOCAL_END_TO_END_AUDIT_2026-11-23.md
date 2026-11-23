# Local end-to-end audit — 2026-11-23

## Executive summary

- **Audited version:** V22.03.
- **Environment:** Local frontend/backend using a new, isolated Mongo database
  named `oi_pulse_local_audit_20261123`; the configured remote database was not
  queried.
- **Status:** Partial. Startup, safe API reads, the first-entry Terms gate, and
  the public fictional dashboard walkthrough were checked. Live-data and
  authenticated role-specific workflows were not available or not exercised.
- **Overall:** All automated suites and frontend checks passed. The walkthrough
  rendered and clearly identified its content as fictional. No confirmed
  functional defect was reproduced. Two chart-size console warnings were
  observed during walkthrough startup; their user impact is unconfirmed. This
  audit is not a certification of live market data or trading workflows.

## What went well

- Local `/ready`, `/api/version`, `/api/status`, `/api/auth/state`,
  `/api/config`, `/api/market/status`, and public site-configuration routes
  returned HTTP 200.
- The local loopback development Admin entry displayed the required Terms gate.
  The consent checkbox was not accepted on the user's behalf.
- `/sitewalkthrough` rendered a dashboard clearly marked **PUBLIC DEMO** with
  fictional sample data and a notice that changes reset on refresh. Existing
  dashboard areas visible in the walkthrough included index/expiry controls,
  OI Change, market-information tiles, Market Memory, and existing chart
  panels. No chart features were added.
- The app code and demo adapter distinguish walkthrough fixtures from private
  account data; see [Dashboard](../../frontend/src/pages/Dashboard.jsx),
  [SiteWalkthrough](../../frontend/src/pages/SiteWalkthrough.jsx), and
  [siteWalkthroughApi](../../frontend/src/lib/siteWalkthroughApi.js).
- The public NSE Market Lens landing page eventually loaded its beta market
  ticker, sector browser, popular screen categories, and screen cards with
  descriptions and matching-stock counts. Its “Ask AI” and “New Screen” entry
  points were visible.

## Findings

### AUD-001 — Existing chart components log size warnings at walkthrough startup

- **Severity/status:** Low · open observation
- **Confidence:** 6/10 that there is a layout-measurement issue; user impact was
  not established.
- **Evidence:** Opening `/sitewalkthrough` at a desktop viewport logged two
  Recharts warnings reporting width and height of `-1`. The charts were visible
  in the rendered page afterward.
- **Impact:** The warning may indicate a transient container measurement or a
  responsive-layout edge case. No missing chart or broken interaction was
  confirmed.
- **References:** [Dashboard](../../frontend/src/pages/Dashboard.jsx) and
  [SiteWalkthrough](../../frontend/src/pages/SiteWalkthrough.jsx).
- **Validation:** Browser console observation only. Phone/tablet sizing and
  live-data chart behavior were not tested. No product changes were made.

No other reproducible product defect was established. In particular, OI API
responses returning HTTP 503 in the empty isolated environment are recorded as
an environment/data boundary below, not as a product failure.

## Automated validation

- Backend: `cd backend; .venv\Scripts\python.exe -m pytest -q` — **710 passed**,
  with two Starlette/AnyIO deprecation warnings.
- Frontend: `cd frontend; npm run test:jest` — **59 suites and 275 tests
  passed**.
- Frontend lint: `npm run lint` — passed.
- Frontend production build: `npm run build` — compiled successfully. Node
  emitted an `fs.F_OK` deprecation warning.
- `git diff --check` — passed.

## Data and integration boundary

- The audit used only the fresh local database `oi_pulse_local_audit_20261123`.
  The Atlas/remote database was not accessed, and the database URI is omitted.
- A loopback-only development Admin bypass was enabled for the local process.
  No Terms acceptance, settings save, manual data pull, credential change,
  guest approval, CAS action, or broker order was performed.
- No Kite credentials or live OI snapshots were configured; market polling was
  off and the market was closed. `/api/oi/NIFTY` and
  `/api/oi/NIFTY/change` returned HTTP 503, while the history read returned
  HTTP 200 with an empty result. These results are consistent with this
  deliberately empty, offline test database and do not establish live-feed
  behavior.
- Startup made public, non-authenticated requests used by the app's calendar,
  FII/DII, and fallback-data workers. No paid integration or broker endpoint
  was exercised.
- On the NSE beta page, screen data appeared after an initial empty category
  state. The browser also reported blocked inline/`akam` scripts under the
  site's CSP; the core page later populated. This is an observation about the
  NSE site/browser session, not a StrikLenz finding.

## Coverage matrix

- **Tested:** Local startup, readiness, version/status, and read-only health/config
  probes; expected health routes returned HTTP 200.
- **Partial:** Terms gate (checkbox observed, consent not submitted); public
  dashboard walkthrough (desktop render only); NSE popular screens (landing and
  loaded cards observed).
- **Not tested:** Public landing/login/legal end-to-end flows; Admin/member/
  guest data workflows; live publisher OI, guest broker books, CAS, and order
  paths; phone/tablet layout and accessibility navigation; NSE saved screens,
  screen builder, and AI search.
- **Boundaries:** No real account data was used. No credentials, live snapshots,
  settings saves, query submissions, or trading actions were performed.

## Follow-up recommendations

These are product opportunities, not confirmed defects:

1. **Make first use role-aware.** After the consent gate, guide each role through
   the existing setup and relevant desk areas. Explain the publisher-versus-
   guest Kite ownership boundary and distinguish the fictional demo from live
   data. Link to existing pages rather than adding new market-data features.
2. **Verify the no-feed experience with an operator-configured session.** The
   empty local database correctly could not prove real feed behavior. Confirm
   that the existing freshness/status indicators tell users whether data is
   current, stale, unavailable, or simply outside market hours.
3. **Polish the existing desk at tablet/phone widths.** The desktop walkthrough
   showed a dense multi-panel surface and horizontal scrolling inside the OI
   area. Test whether collapsing secondary panels or clarifying the scroll
   affordance improves navigation. This is responsive polish only; do not add
   charts.
4. **Borrow only the relevant NSE interaction pattern.** NSE's concise screen
   cards communicate a criterion, rationale, and result count. If users need
   it, apply that pattern to existing StrikLenz market-intel or desk presets.
   The NSE product's broad equity/fundamental screener is a different product
   scope; do not copy it or scrape its data without an approved data source and
   licensing.

For the repeatable safety and evidence requirements, see
[END_TO_END_AUDIT.md](../END_TO_END_AUDIT.md).

## Follow-up pass — V23.01 source, 2026-11-23

This later pass supplements the earlier V22.03 runtime audit above; it does not
replace its distinct environment observations. The source tree is now V23.01.
The existing local backend returned HTTP 200 from `/api/version` with V23.01.
No service was restarted.

The public `/sitewalkthrough` route currently displayed the configured
maintenance notice, so its dashboard preview was unavailable in this pass.
Authenticated Admin/member/guest dashboard behavior and post-fix browser
navigation could not be verified without credentials or changing the local
maintenance configuration. The earlier walkthrough findings remain separate.

### Findings updated

#### AUD-001 — Carry brief can affirm holdability without live OI evidence

- **Severity/status:** High · fixed in V23.01 source.
- **Confidence:** 10/10 for the code path and regression coverage.
- **Fix:** The carry verdict now requires valid session OI evidence for every
  enabled index before describing an overnight hold as sized. Missing or
  incomplete evidence displays **Check live OI data** and suppresses the
  affirmative hold score label. Independent high-risk event guidance remains
  cautious.
- **References:** [overnightBrief.js](../../frontend/src/lib/overnightBrief.js),
  [OvernightGapBrief.jsx](../../frontend/src/components/OvernightGapBrief.jsx),
  [carryFocus.js](../../frontend/src/lib/carryFocus.js),
  [AI.md](../AI.md).
- **Validation:** Focused missing, incomplete, valid-OI, and high-risk-event
  tests passed; the complete frontend Jest suite passed. No OI calculation,
  polling, or live-data behavior was changed.

#### AUD-002 — OI/Straddle unavailable data can remain in loading placeholders

- **Severity/status:** Low · fixed in source.
- **Confidence:** 9/10, source-confirmed.
- **Fix/evidence:** OI and Straddle now distinguish unavailable/error results
  from active loading and empty session history.
- **Validation:** Source review and the full automated suite; authenticated
  live-feed behavior was not exercised in this pass.

#### AUD-003 — Overflow tabs lose selected-tab and panel-label semantics

- **Severity/status:** Medium · fixed in V23.01 source.
- **Confidence:** 10/10 for rendered-component regression tests.
- **Fix:** Visible tabs have stable IDs and panel controls; an active page in
  More remains represented as the selected tab, and the More menu button is
  outside the tablist. Dashboard panels label themselves against those tab
  IDs. The phone navigation now exposes its active page and panel control.
- **References:** [OverflowTabBar.jsx](../../frontend/src/components/OverflowTabBar.jsx),
  [Dashboard.jsx](../../frontend/src/pages/Dashboard.jsx),
  [MobileBottomNav.jsx](../../frontend/src/components/MobileBottomNav.jsx).
- **Validation:** Focused DOM tests cover visible and overflow selection and
  the tab-to-panel relationship. The walkthrough's maintenance mode prevented
  a post-fix authenticated browser check.

#### AUD-004 — Local developer warning intercepts mobile dock navigation

- **Severity/status:** Medium · fixed in source.
- **Confidence:** 10/10 for the responsive-class regression test.
- **Fix:** The warning sits above the dock on narrow screens while retaining
  its prior desktop placement.
- **References:** [AuthGate.jsx](../../frontend/src/components/AuthGate.jsx),
  [AuthGate.spec.js](../../frontend/src/components/AuthGate.spec.js).
- **Validation:** Focused test and complete frontend Jest suite passed. No
  post-fix authenticated browser interaction was performed.

#### AUD-009 — Twelve Data cadence does not cap aggregate daily credits

- **Severity/status:** High · open; requires an operator plan decision.
- **Evidence/impact:** Per-minute pacing does not establish an aggregate daily
  account-credit cap. The account-level dashboard reading in the earlier audit
  cannot attribute usage to this app.
- **Validation:** No paid provider request or quota-setting change was made.
  Choose the account's daily allowance, reserve, and stop/notify behavior
  before implementing a cap.

#### AUD-010 — `/ready` may remain green after Mongo startup failure

- **Severity/status:** Medium · open; deployment readiness contract unconfirmed.
- **Evidence/impact:** Source review indicates `/ready` is process readiness,
  while Mongo startup is separate. A platform relying on `/ready` alone may
  not detect a failed database boot.
- **Validation:** Not induced; no database failure or deployment-probe setting
  was changed. Decide whether the hosting contract expects dependency
  readiness before changing this behavior.

### Follow-up validation and boundaries

- `scripts/test-all.ps1`: **740 backend tests passed**; focused backend
  coverage gate **25 passed, 100% line/branch coverage**; all standalone
  frontend assertion scripts passed; **65 Jest suites / 296 tests passed**;
  frontend lint and production build passed. `git diff --check` passed.
- Repository-wide coverage remains partial: backend line coverage **49%** and
  frontend line coverage **28.52%**. The focused 100% gate is not whole-app
  coverage.
- The V23.01 local backend `/api/version` endpoint returned HTTP 200. The
  frontend was viewed at `localhost`; the alternate `127.0.0.1` origin remains
  disallowed by the configured CORS origin.
- No account credentials or private account data were inspected. No settings
  save, paid-provider call, manual market poll, Fresh Pull, CAS action, broker
  order, service restart, or maintenance override was performed.
- The code-only graph refresh produced **7,433 nodes, 19,351 edges, and 293
  communities**. Integrity diagnostics found no dangling/missing or collapsed
  edges; **15 self-loops** remain. Graph extraction also reported partial
  syntax extraction in the existing `PositionsPanel.jsx` and `metricGuides.js`,
  and no symbols from 75 code files (the extractor identifies these as
  possible data files or unsupported inputs). These are graph-index limitations,
  not confirmed runtime defects.

The public walkthrough, authenticated dashboard journeys, and market-session
feed remain unverified in this follow-up. The quota policy, Mongo-aware
readiness contract, and remaining repository-wide coverage require separate
operator or scoped follow-up decisions.
