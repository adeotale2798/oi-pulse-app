# Local end-to-end readiness audit — 2026-11-09

## Executive summary

- **Audited source version:** V22.00.
- **Completion:** Partial runtime audit; full automated suites completed.
- **Result:** **Not ready for public launch.** All automated backend and frontend tests pass, ESLint passes, and the production frontend builds. The currently running local backend reports Mongo-dependent startup is incomplete, public auth state is unavailable, and the local signup page cannot register or sign in. Production hosting, database, OAuth, email, DNS/TLS, backups, and legal-owner readiness were not verified.
- **Safety boundary:** Read-only GET checks only. No `.env` or credentials were read, no settings/data/credentials were changed, and no market refresh, external paid API call, CAS operation, or broker order was performed.

## What went well

- The local frontend responded HTTP 200; `/ready` responded with `ok=true`; `/api/version` reported V22.00.
- The complete backend suite passed: **604 passed** (11 deprecation warnings).
- The complete frontend Jest suite passed: **58 suites, 273 tests**.
- Full frontend ESLint passed; the optimized production build compiled successfully.
- Both standalone Node assertion tests passed: `carryTruth.test.js` and `strikeRange.test.js`.
- `git diff --check` passed during final validation.
- The V22.00 email/password account code is source- and test-covered. Its backend routes store PBKDF2 hashes, gate signup through Admin membership settings, require Terms acceptance, use the existing auth rate limiter, and keep Google/ unverified email identities from being silently merged.

## Findings

### AUD-011 — Database-dependent backend is not ready

- **Severity/status:** High · open · launch blocker
- **Confidence:** High; reproduced by local GET requests.
- **Evidence:** `/api/status` returned `running=false`, `mode=offline`, `booting=true`; `/api/auth/state` returned `auth_unavailable=true`. The shared local browser showed the signup page as unavailable and repeated HTTP 503 responses. `/ready` still returned HTTP 200, so it only proves process-level availability and must not be used by itself as a database-ready launch gate.
- **Impact:** Authentication/configuration and other database-backed app flows cannot be relied on. Public launch or account creation against this runtime would fail.
- **References:** [server.py](../../backend/server.py), [LOCAL_SETUP.md](../LOCAL_SETUP.md), [HOSTING.md](../HOSTING.md).
- **Validation:** Read-only checks of `/ready`, `/api/version`, `/api/status`, and `/api/auth/state`. No DB URI or account data was inspected.

### AUD-012 — Public legal/operator readiness remains incomplete

- **Severity/status:** High · open · launch blocker for commercial/public promotion
- **Confidence:** Source-confirmed.
- **Evidence:** The public legal pages state that the service operator identity, support/privacy/billing contact, request process, and legal review are not yet complete. The Terms and Privacy pages explicitly say they are draft product disclosures, not complete legal advice or proof of compliance.
- **Impact:** Visitors lack the operator/contact and request channels needed to understand who operates the service and how to raise privacy or billing issues.
- **References:** [PublicLegalPage.jsx](../../frontend/src/pages/PublicLegalPage.jsx), [ABOUT.md](../ABOUT.md).
- **Validation:** Source review only; no legal review was performed.

### AUD-013 — Manual email accounts have no verification or recovery email

- **Severity/status:** High · open · launch decision required
- **Confidence:** Source-confirmed.
- **Evidence:** Email/password signup activates accounts immediately. No outbound email provider, verification flow, or password-reset flow is configured; the signup UI and legal copy disclose this.
- **Impact:** An account can be created with an address the user does not control, and a forgotten password has no self-service recovery. Google and password accounts using the same address are deliberately not auto-linked.
- **References:** [Login.jsx](../../frontend/src/pages/Login.jsx), [server.py](../../backend/server.py), [ABOUT.md](../ABOUT.md), [PublicLegalPage.jsx](../../frontend/src/pages/PublicLegalPage.jsx).
- **Validation:** Backend/frontend signup tests passed. No email delivery was attempted; none is configured.

### AUD-014 — Production deployment and data boundary are unverified

- **Severity/status:** High · open · launch blocker
- **Confidence:** High that this audit did not establish the required production facts.
- **Evidence:** No production host, deployment target, DNS/TLS, production CORS/trusted-host configuration, Kite redirect registration, backup/restore proof, or isolated production database identity was verified in this run. The current worktree contains uncommitted changes, including the V22.00 auth work, Graphify setup, and a modified [backend/.env.example](../../backend/.env.example); that example file was not opened or altered during this audit.
- **Impact:** There is no evidence that the built app is deployed coherently, that production secrets/data are isolated, or that a rollback/backup is ready.
- **References:** [HOSTING.md](../HOSTING.md), [CHANGE_CHECKLIST.md](../CHANGE_CHECKLIST.md), [AGENTS.md](../../AGENTS.md).
- **Validation:** No deploy, DNS change, database migration, commit, reset, or push was performed.

## Automated validation

- **Backend:** `pytest -q` — **604 passed**, 11 warnings. Warnings are existing pytest/FastAPI `on_event` deprecations.
- **Frontend:** `yarn test:jest --watchAll=false --runInBand` — **58 suites passed, 273 tests passed**.
- **Frontend lint:** `yarn lint` — passed.
- **Frontend build:** `yarn build` — compiled successfully. The build emitted a Node `fs.F_OK` deprecation warning.
- **Standalone frontend assertions:** `carryTruth.test.js` and `strikeRange.test.js` — passed. Node emitted a module-type performance warning for the latter.
- **Test-fixture corrections during this run:** The market-memory config test was updated to pass the required FastAPI `Request`; the ShotTour test now excludes the intentional logo SVG circle when checking for chart markers. Neither change alters app behavior.
- The Jest run emitted Recharts zero-size-container warnings and expected debug traces, but no tests failed.

## Data and integration boundary

- Local ports 3000 and 8000 were already active; neither service was restarted. No local MongoDB listener was present. The configured database identity could not be verified without inspecting the protected environment file, so no URI or database name is reported.
- `/api/status` indicated the backend was still booting/offline; no successful live OI feed, Kite token health, or market-hours behavior was validated.
- Auth state showed unavailable because the database-backed configuration was inaccessible; the returned false flags are fallback behavior, not proof of the saved production settings.
- The audit made no state-changing API requests and did not run a full dashboard journey, paid billing, verification email, guest approval, or live-market/order workflow.

## Coverage matrix

| Area | Coverage | Notes |
|---|---|---|
| Backend pytest suite | Tested | 604 passed |
| Frontend Jest suite | Tested | 58 suites / 273 tests passed |
| ESLint and production build | Tested | Both passed |
| Local frontend HTTP response | Partial | HTTP 200; current shared browser showed stale/unavailable auth UI and repeated 503s |
| Backend startup and database | Blocked | Process responds, but status says booting/offline and auth state unavailable |
| Production hosting, DNS, TLS, CORS, OAuth redirect | Untested | No deployment target or production config verified |
| Real Google/email signup, guest approval, member account journey | Blocked/untested | Database/config unavailable; tests use fakes |
| Kite/OI freshness and public market data | Untested | No live session/provider check performed |
| Billing, email verification/reset, journal, positions, CAS/orders | Untested | No external or state-changing flow run |
| Privacy/legal readiness | Source-reviewed only | Required operator/contact/legal-review details remain incomplete |

## Follow-up before making the app public

1. Restore and verify MongoDB connectivity against the intended database; confirm the database identity privately without placing its URI in logs/reports. Use a staging or isolated copy for release checks.
2. Define a true readiness gate for the deployment (Mongo and required startup services), or ensure the platform does not route public traffic solely on the current process-only `/ready` result.
3. Choose and configure the production host/domain/TLS, CORS and trusted hosts, Google OAuth redirect URLs, backups/restore, and a cutover/rollback plan. Follow [HOSTING.md](../HOSTING.md); do not run two live pollers against the same database.
4. Configure outbound email with verification and password-reset flows, or explicitly decide that unverified email accounts are acceptable before enabling public signup.
5. Supply the actual legal operator identity, privacy/support/billing request channels, refund process, and obtain qualified legal review of the public disclosures.
6. With production-like isolated data, verify public landing, email and Google signup/login, guest access, member entitlements, mobile layout, read-only market pages, OI/feed freshness during an open market session, and deployment cache/CORS behavior. Do not execute live-order/CAS actions as part of launch testing.
7. Resolve pending worktree changes and review the final release diff before PR/merge/deployment; preserve the modified [backend/.env.example](../../backend/.env.example) until its owner confirms its intended change.
