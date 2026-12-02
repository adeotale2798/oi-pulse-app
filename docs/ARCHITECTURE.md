# StrikLenz — architecture

## System overview

StrikLenz is a **publisher-polled open-interest desk** for Indian index options. A FastAPI process uses one Zerodha Kite Connect token to poll option chains, upsert strike-level snapshots in MongoDB, and serve a React desk. Guests never share that token for their book.

```mermaid
flowchart LR
  Kite[Kite Connect] --> Tracker[OITracker poll]
  Tracker --> Mongo[(MongoDB oi_snapshots)]
  Tracker --> Alerts[alerts + Telegram]
  Tracker --> API[FastAPI /api]
  API --> React[React desk]
        Member[Google or email member session] --> Entitlements[Plan entitlements]
  Entitlements --> React[React member desk]
  GuestKite[Guest / Pro Kite login] --> Positions[Caller-owned Positions]
```

## Frontend

- Entry: `frontend/src/pages/Dashboard.jsx` (active index, OI cache, tabs).
- OI Change shows selected-window Call/Put totals in both the chart header and
  lower summary, with black labels and side-aware value colors; phones show
  Call/Put summary rows and compact minute labels in a three-column pill grid
  without the two-hour option; hour labels are unchanged. Phones also omit Replay /
  How-to-read controls, and focused timeframe pills clear the sticky bias strip.
  The phone sticky
  quote row pairs GIFT NIFTY with NIFTY until scrolling, then shows prices for
  every enabled index without the GIFT tile. Admin Market Intel tiles use
  compact label/value rows immediately above the OI refresh footer. These are
  presentation changes only.
- The live Dashboard may show a compact, role-aware getting-started panel on its
  main page. Its dismiss preference is browser-local and role-scoped; the
  anonymous fictional walkthrough never renders it. Admin setup actions remain
  Admin-only, while broker-position navigation is offered only when the caller
  is entitled to that page.
- Order Execution stores day-scoped, account-isolated Kill Switch check and
  Auto RM reconciliation summaries in its existing event collection. The
  Admin audit joins those outcomes to the current Admin Kite order/trade
  snapshot without creating a separate report collection.
- The secondary desktop panel starts closed by default below 1280px, where the
  main desk and side panel otherwise compete for horizontal space. An explicit
  saved preference still wins, and users can reopen or resize the panel.
- The product version remains visible to all users. Opening the About/version
  details requires a server-confirmed Admin session; Free, Premium, and Pro
  members and guests do not see release notes.
- OI-chart position marks read the current caller-owned Positions book; hover
  and keyboard focus show broker-reported unrealised P&L, while tap/click pins
  it until dismissal or an outside tap. P&L is not derived from OI.
- Public showcase: `frontend/src/pages/SiteWalkthrough.jsx` gates an anonymous
  `/sitewalkthrough` route, then mounts the real `Dashboard.jsx` in demo mode.
  Route isolation recognizes case and percent-encoded variants as well, matching
  React Router's route behavior.
  `lib/siteWalkthroughApi.js` supplies fictional fixtures through an Axios
  adapter scoped to this pathname; dashboard reads do not reach the backend,
  and writes are held in memory. The only backend request is the public
  `/auth/state` availability check. Raw spot and straddle WebSockets are
  disabled; CAS and admin-only surfaces remain hidden.
  The walkthrough starts with the slim header without changing the visitor's
  saved normal-desk header preference.
  Synthetic index quotes, OI, options, and straddles share a deterministic
  clock and follow regular 09:15–15:30 IST NSE hours, with published
  special-session hours honored; closed markets hold the prior final sample.
  Fixture-backed market-only Desk AI context, a fictional local journal, and
  stable-cadence sample alerts are labelled. The demo never fetches Admin
  trade-cycle settings; journal edits remain in memory.
  Admins control availability from either Admin Settings or the dashboard
  Admin toggle; both write the same saved setting. When disabled, public
  landing-page demo links are hidden and direct walkthrough access stops at
  the public auth-state check without mounting the demo dashboard.
- Positions: `PositionsPanel.jsx` + `PositionsAnalyzeModal.jsx` + `PositionsBrainPanel.jsx` (Admin-only short-book guidance in `lib/positionsBrain.js`). The Sell Candidates page and OI posture card are also Admin-only; the server strips the page from public settings and returns the posture toggle only to Admin. Members see their own positions and neutral risk-factor summaries; actionable book guidance remains on the Admin desk. The internal Risk Management view uses the same enriched open-position rows and poll lifecycle; scenario calculations live in `lib/positionsRisk.js`. Positions keeps the configured live cadence during an instrument's MCX session, checks for newly opened MCX trades once per minute outside NSE hours, and remains independent of the MCX OI enable switch. The background journal reconciliation continues through 23:59 IST; the EOD snapshot then freezes open/total P&L while same-day booked corrections may still reconcile.
- Market Intel popup polls the user's already-scored `/market-intel/popup` candidates. It suppresses the existing queue on first load, then alerts once per newly appearing event cluster; foreground users get an in-app toast and opted-in users get the existing OS notification when the page is backgrounded. Basic members do not see the popup; Premium/Pro entitlement is required for members. It does not create a separate news source or market signal.
- Market Intel and Overnight Hold floating panels are desktop-resizable; each user's dimensions persist in browser local storage and are clamped to the viewport. Phone sheets remain full-width and viewport-bounded. Overnight Hold applies its opacity preference to the panel surface only, keeping text opaque, and uses one content scroll area for the brief and AI guidance.
- During the configured CAS indicative-price window, the sidebar shows both NIFTY and SENSEX indicative quotes above the Expiries Included list, independent of the currently selected OI index.
- Market Intel outcome evaluation runs on its own 60-second worker tick and reads retained `oi_snapshots` only. News-source requests remain gated by their configured cadence. A dedicated Google News source covers India-linked international company developments, while material mentions of uploaded NIFTY / SENSEX constituents receive additional India relevance during scoring. Evaluations are keyed to the existing event cluster, so related headlines contribute one outcome sample. Direction results include empirical hit rates by heuristic-strength band; separate VIX / per-index realized-range comparisons are also grouped by catalyst and hidden until minimum samples exist.
- Market Intel maps current-day, source-backed company stories to uploaded constituent weights for NIFTY, BANKNIFTY, and SENSEX; broad India-linked macro, oil, and geopolitical catalysts are mapped to all three. In addition to broad feeds, the ingest worker maintains public Google News queries targeting results/material events for each index's 12 highest-weight uploaded constituents, within the existing source cadence. `/market-intel/index-risk` derives a daily exposure summary from retained `mi_articles`, `index_constituents`, and the NSE event calendar without a new poller or collection. It exact-matches scheduled quarterly-result companies to direct-company headlines, labels result-news found / company-news-only / no matching news, and reports whether the calendar is stale or missing; no matching story is not treated as proof that no result was published. The exposure score is heuristic, not a probability; direction remains tentative. The UI prioritizes risk, direction, scheduled result coverage, and the leading headline, with evidence details collapsed by default. Market Intel articles and its existing per-user popup carry the same index mapping, and Index Risk reuses the summary only when the user can access Market Intel.
- Desk AI requests `/oi/{index}/change` only while `/market/status` reports
  `is_oi_polling: true`. Overnight Hold also reads `/oi/{index}/change` after
  polling closes so it can analyze the latest stored session snapshots; this is
  read-only and does not restart polling or request new Kite data. It limits
  session-OI evidence to the enabled desk indices, so a disabled index without
  stored snapshots cannot invalidate otherwise complete evidence.
- Domain JS: `frontend/src/lib/` — `universe.js`, `positionPayoff.js`, `holidays.js`, `journalYearHeat.js`, `indexEventsApi.js`.
- Trade Journal archive imports are parsed and held in browser-tab memory; the imported cycle-ledger calendar is visibly separate from saved `trade_journal` P&L and never posts archive contents to the API.
- While the saved Trade Journal is open, its month and period totals refresh on the configured Positions cadence; selected current-day P&L refreshes without overwriting in-progress notes, and the UI shows the last refresh or a stale-data warning. Admins can use **Sync now** to force-fetch Kite positions and charges, persist the snapshot through the existing journal rules, and refresh the visible views.
- Admin Journal period controls use configured enabled underlyings plus instruments with saved legs in the selected range. The year heatmap keeps individual broker-instrument rows; period net-after-charge amounts and percentages remain unavailable for one instrument because Kite charges are stored at whole-book level.
- Index Impact and Index Risk use one short-lived, role-separated frontend event cache to coalesce duplicate requests. The backend concurrently reads event rows, constituents, metadata, and auth state; fuzzy matching narrows candidates before applying the existing match rules.
- HTTP: `frontend/src/lib/api.js` (axios, admin/guest headers).
- Dashboard ticker strips filter their display to the current
  `enabled_indices` from `/config`; a disabled quote is not left visible as a
  non-selectable chip. Admin Index Management reports the same tracker setting
  used by `/config` and `/tickers`, rather than treating a potentially stale
  registry flag as active desk state.
- Membership screens: `AccountSettings.jsx` owns member preferences and billing, `MemberJournal.jsx` writes caller-scoped Pro journal rows, `AdminSubscriptions.jsx` is the admin member-control surface, and `AdminMembershipAnalytics.jsx` is the separate Admin growth/revenue overview. Admin plan configuration is separate from Public guest access.
- Public trust pages route through `PublicLegalPage.jsx` at `/legal/terms`, `/legal/privacy`, `/legal/subscriptions`, and `/legal/risk`, and are linked from landing and sign-in footers. The pages describe current data/billing behavior, carry a visible publication-readiness notice, and explicitly do not claim to be complete legal advice or regulatory approval. Membership Analytics uses stacked mobile cards for wide reconciliation, cohort, and member tables so phones do not require sideways scrolling for those records.
- Admin, member, and guest desk entry pass through `EntryTermsGate.jsx` before children render. The gate requires explicit checkbox acceptance for a dated terms revision, links to `/legal/terms`, blocks Escape and outside dismissal, and signs out on Decline. Browser storage acceptance is revision-stamped, so clearing storage or publishing a new revision requires acceptance again.
- The public product walkthrough includes a silent, original 24-second motion film and a text transcript. The film uses illustrative visuals only, follows the Basic / Premium / Pro feed and privacy boundaries, and does not read live quotes or member data.
- Razorpay cancellation is immediate: cancellation, payment failure, and terminal/non-active provider lifecycle events remove paid entitlement and set the member plan to Basic. Admin subscription health derives current accessible plan counts from member records and all-time billing totals from deduplicated `billing_events`.
- `/admin/membership-analytics` is Admin-only. It uses untruncated member records for signup cohorts and current plan totals, date-bounded checkout/billing records for period activity, stored subscriptions for current plan/MRR estimates and the earliest observed successful charge timestamp, and signature-verified deduplicated provider events for collected/refunded amounts. Pre-period refund balances are loaded only for payments refunded in the selected range because provider refund amounts are cumulative. The monthly worksheet can be exported as CSV for manual comparison with provider settlements; it excludes fees, taxes, disputes, and payout timing. “Not active now” is observed cohort attrition, not a period churn rate, and the dashboard does not infer renewals from events that cannot distinguish them. Admin sees response duration and document counts; elevated duration or volume is logged. MRR is an estimate based on current regular configured prices; older events may not have amounts or first-paid timestamps. Optional UTM labels and referrer host are sanitized at member signup and written only when a member is first created.
- Subscription cancellation may include one optional fixed reason category stored in the redacted Admin member audit; no free-text cancellation notes are collected and cancellation remains immediate.
- Estimated MRR includes provider-active subscriptions even when the member account is Admin-suspended (billing may continue), but excludes Admin-granted entitlements.
- Period billing and checkout queries use the selected dates. Paid-conversion checks query only subscriptions belonging to that signup cohort from signup through the current time; pre-range refund balances are loaded only for payments refunded in the selected range.
- Basic is the public label for the backward-compatible `normal` plan ID. Auth state reports whether a member's assigned plan is enabled; disabled-plan members retain account access but are directed to `/account` and only currently available paid plans.
- Admin plan pricing supports optional first-period prices per paid-plan cadence. Checkout attaches that cadence's Razorpay offer ID and stores/returns the configured first-period price; Admin must verify in the Razorpay Dashboard that the provider offer is a single-use flat discount equal to regular price minus offer price, with offer failure set to block payment. The provider API does not expose offer terms for this checkout to compare automatically, so the app only verifies the matching ID is present. Later subscription cycles retain the regular Razorpay plan amount.
- Admin Settings → Google Sign-In stores the guest-login flag separately from Google OAuth readiness and the timed Public-access window. Guest sign-in defaults off; the API enforces the setting for guest entry and pending-approval token polling, while existing guest sessions remain governed by Public access.
- Admin Settings → Public entry connection controls the retry-screen wait (5–60 seconds, default 10). The public `/api/public/boot-config` response contains only this non-sensitive duration; the frontend fetches it in parallel with `/api/auth/state` so configuration does not add a sequential request delay.
- Landing-page display is managed at `/admin/settings/landingpage`; section/card visibility is served by `/api/public/site-config`. The broker directory is hidden by default, and its marketing switches do not control broker OAuth integrations or member entitlements.
- Landing-page section text, navigation labels, feature-card copy, FAQ entries, plan marketing descriptions, and screenshot titles are editable from Admin Settings → Landing Page. The editor saves only bounded, allowlisted public copy; membership entitlements, prices, and live feed behavior remain configured separately. The Pro showcase uses a clearly fictional, compact PositionMeter mockup in place of the Desk AI preview; this does not change Pro access to Desk AI. The public landing page uses smooth anchor navigation with an active-section indicator, with reduced-motion preferences respected. If the Admin holiday-upload endpoint is unavailable, the plan preview uses the app's built-in NSE holiday calendar rather than fictional dates.
- The landing-page “Step inside the terminal” carousel opens on Straddle, Strike Pressure, and Trade Journal in that order; remaining previews retain their order. Strike Pressure uses the app's centered session-bias bar presentation over fictional sample snapshots and remains clearly labeled as illustrative, without changing dashboard pressure behavior.
- The public landing ticker refreshes the shared `/tickers` feed for the three core indices and all Admin-enabled indices, plus `/tickers/extras` for India VIX and GIFT NIFTY. Those five symbols remain in the display even when a quote is unavailable; unavailable numbers are shown as dashes, never as invented live prices. It refreshes at the dashboard's 60-second cadence. The strip sits 25px below the hero; the hero clips horizontal overflow only and reserves bottom clearance so the floating animated preview's full shadow remains visible.
- Landing-page OI sample metadata labels the illustrative expiry as 28 Sep · Monthly. The hero eyebrow says “Live options intelligence” without repeating index names. Desk AI marketing copy describes its consolidated view across Market Intel, Global Markets and Indian index movers; only exact legacy default copy is migrated, so custom Admin copy remains intact.
- Fictional OI charts in the landing-page product and plan previews show 11 strikes around ATM for readability. Admin-captured chart previews retain their complete captured strike range; the live dashboard is unaffected.
- Admin Settings → Landing Page also controls the global plan **More info** visibility. When disabled, public pricing cards omit the details buttons and the public plan-preview and screenshot endpoints return 404; plan prices and member entitlements are unchanged.
- The public landing feature grid highlights Full Option Chain, Strike Pressure, Global Markets, Straddle, Market & Global Events, and Desk AI under “Everything the desk needs, in one view.” The former OI Distribution card is removed; its saved visibility migrates to the replacement Straddle and Events cards. The product demo includes clearly labeled illustrative Straddle and Market & Global Events previews.
- Public plan **More info** dialogs fetch selected entitled features and one sanitized, Admin-captured shared-data snapshot from `/api/public/landing-plan-preview/{plan}` only when opened. The snapshot lives under `settings.landing_page.plan_demo_snapshot` and remains static until the Admin explicitly refreshes it. Captured sources are publisher OI, straddle, index events, exchange holidays, Market Intel, Global Markets, the publisher's shared alert tape, and a whitelisted heavyweight cash tape for Desk AI (constituent, index, weight, move, breadth, source, and timestamp only). A missing or empty feed is illustrated with visibly labeled fictional sample data, never presented as live. Member alert inboxes, preferences, broker credentials, positions, private journals, and trade cycles are excluded. Positions and journal examples stay local and fictional. Desk AI uses shared-market context only and never accesses, analyzes, or comments on member positions. Feature order and copy are Admin-configurable; optional screenshots remain supporting illustrations.
- Public plan previews distinguish OI Change, Open Interest, Strike Table, Build-up, and Straddle. Build-up examples show neutral OI/price measurements without directional labels; Index Risk shows event dates and supplied index weight, not a generated risk score. Premium alert-inbox rows (including Market Intel and Global Markets examples) are fictional local content and are never sourced from member alert history. These display-only changes do not alter captured Desk AI or live dashboard data.
- Non-admin dashboard views retain raw OI, PCR, and Max Pain measurements while hiding the directional session summary, verdict/support-resistance tiles, build-up classifications, GEX direction guide, and directional Market Memory categories/reactions. Market Memory remains available as neutral historical measurements. Admin continues to receive the existing analytical views; chart signal chips and position-aware guidance remain Admin-only.
- Pro members save their own encrypted broker app API key and secret in their stable member-ID-keyed `user_kite` record; their name/email and immutable first-linked Kite user ID remain in `members` rather than being duplicated in the credential vault. The app credentials persist across daily token expiry, sign-out, and plan lapses; each trading day the member must generate or paste a fresh request token. Signing out clears only the daily access token, while replacing credentials invalidates that token but cannot change the linked Kite identity. Guest book login continues using the publisher app.
- State: React local state + refs for poll caches. No Redux.

The desk UI is **index-agnostic** given `enabled_indices` from `/config`. Strike step and labels come from `universe`.

## Backend

| Module | Role |
|--------|------|
| `server.py` | Routes, admin/guest/member auth, entitlements, billing lifecycle, CORS |
| `membership.py` | Plan feature ceilings, member preference normalization, and 09:00 IST alert-retention boundaries |
| `oi_tracker.py` | Async poll, settings, snapshot write, alerts |
| `oi_service.py` | Instruments dump → chain quotes → snapshot |
| `universe.py` | Catalog of underlyings; `desk_index_config()` feeds `INDEX_CONFIG` |
| `market_hours.py` | NSE + per-`session_group` MCX hours; Muhurat; journal EOD lock |
| `kite_positions.py` / `user_kite.py` | Publisher vs guest book |
| `cas_bridge.py` / `cas_rule_expiry_automation/` | Classic 15:28 CAS **SELL both** wings |
| `cas_auto_trade.py` / `cas_indicative_nse.py` | Separate 15:20 arm: NSE homepage `indicativeClose` vs frozen Kite NIFTY → one ATM **BUY**; manual exit. Operator manual: [CAS_AUTO_TRADE_15_20.md](./CAS_AUTO_TRADE_15_20.md) |
| `trade_journal.py` | Admin journal snapshots |
| `notifier.py` | Telegram |

`INDEX_CONFIG` is **derived**, not a second hardcoded map. Adding Gold is a universe + `session_group` hours + FUT-spot change, not a new copy of NIFTY.

## Database

See [DATA.md](./DATA.md). Snapshots key on `index` string (today `NIFTY` / `SENSEX` / `BANKNIFTY`). Future MCX ids would be new `index` values in the same collection — no new collection required.

## API

Prefix `/api`. `/config` returns `indices` (live `INDEX_CONFIG`) plus additive `universe` (full catalog including `pollable: false` MCX rows). OI routes: `/oi/{index}`, `/oi/{index}/change`, `/history/{index}`. Auth in [ABOUT.md](./ABOUT.md).

## Auth

Admin password → `admin_sessions` → `X-Admin-Token`. Remember-me IP-bound.
Guest: public flag + approval → `X-Guest-Token`. Member: verified Google identity
or email/password credentials → durable account record + member session; member access is
independent of the guest door and every member route checks the configured plan.
Shared OI always uses the publisher token. Guest/Pro Positions use the caller's
encrypted Kite token, stored under a stable member identity for members.
Razorpay webhook signatures, not browser redirects, change paid entitlements.

## Data flow (OI)

1. The tracker, if an enabled underlying is in session (or `FORCE_ALWAYS_POLL`), calls `KiteService.get_snapshot` on the configured OI cadence.
2. The snapshot is upserted to Mongo before it updates the in-memory current snapshot or successful-poll heartbeat.
3. API routes read that stored/current snapshot stream; frontend traffic does not initiate a publisher Kite request.

### Publisher OI critical path

`OITracker` is the sole owner of publisher OI quote acquisition. The scheduled
loop, watchdog, credential refresh, and explicit Admin Fresh Pull all serialize
through its poll lock and shared per-index fetch path. A timed-out blocking Kite
request remains registered until it finishes; later cycles reuse or wait for
that request rather than launching overlapping requests for the same index.

After a successful Kite response, Mongo upsert is the commit boundary. Only a
committed snapshot updates `last_snapshot`, `successful_snapshots`, and
`last_successful_poll_at`. If Mongo rejects a write, the snapshot stays pending
in process memory and is retried before another request for that index; the
poller does not show the failed write as fresh. A process restart while Mongo
is unavailable can still lose that in-memory pending snapshot.

Market Memory, OI-backed Straddle samples, alert evaluation, retention pruning,
Telegram notifications, and OI Change page reads are downstream of the
committed OI stream. They run outside the capture critical path and cannot hold
up the next Kite poll. The existing Straddle premium sampler and its tick /
WebSocket fallbacks make separate lightweight ATM quote requests through the
publisher client; they do not write OI snapshots or update the OI cache, but
they share provider-side rate limits. The Straddle payoff route reads committed
OI only. New OI consumers must read `oi_snapshots` or derived state and must
not add full-chain publisher quote calls, extra poll loops, or blocking awaits
to the capture path.
Order Execution uses its own Kite client; provider-side rate limits can still
be shared because both clients use the same credentials.

This design prevents application-managed overlap and false freshness; it cannot
guarantee a snapshot when Kite, the network, MongoDB, or the host is unavailable,
nor capture every market change between REST polls. During those failures the
system must retain the last committed data and expose its real timestamp/error,
not fabricate or silently advance freshness.

## External integrations

- **Kite** — instruments CSV, quote (OI, LTP, OHLC, depth), positions, margins.
- **Telegram** — optional alerts / 15:15 IST wrap (never the book).
- **Optional LLM** — desk guide; see [AI.md](./AI.md).
- **API Configuration** — Admin Settings inventories outbound provider endpoints from backend source, configured Market Intel and Desk AI providers, plus explicit runtime-assembled OAuth, Razorpay, Telegram and Kite SDK routes. This is not a catalog of internal `/api` routes. Safe outbound HTTP telemetry records only route, method, status and duration in `external_api_telemetry`; it redacts Telegram bot tokens and never stores credentials, headers, bodies or responses. Browser redirects and WebSocket frames are not counted.

## Deployment

Process + Mongo + static frontend. Hours and poll cadence are admin settings. See [HOSTING.md](./HOSTING.md), [LOCAL_SETUP.md](./LOCAL_SETUP.md).

```
Admin Index Management
        ↓
Kite instruments dump (daily) → kite_underlyings
        ↓
Inspect CE/PE/FUT + quote → capability profile
        ↓
index_registry (enabled)
        ↓
INDEX_CONFIG + settings.enabled_indices
        ↓
OITracker poll → oi_snapshots → OI Change / OI / Straddle / …
```

The Straddle chart prefers recent valid WebSocket ticks and continues its
configured REST tick poll while that stream has not produced fresh data.
Backend fallback snapshots retain their source timestamps and are rejected
after the configured source cadence; repeated use of the same OI snapshot does
not create duplicate Straddle history points. The chart accepts only current,
in-order, non-outlier live ticks, so rejected socket messages cannot make the
WebSocket appear healthy or suppress REST fallback.
Spot quotes are reconciled by source timestamp so a delayed REST snapshot
cannot replace a newer WebSocket value; live REST quotes can replace stale
socket values. REST-backed dashboard pollers also run immediately when market
status transitions from closed to open.
Spot and Straddle socket owners cancel pending reconnect timers when stopped,
so a closed or unmounted feed cannot establish a new connection afterward.
Positions settlement requests are serialized behind an in-flight book refresh,
and a failed request cannot prevent the queued post-login refresh from retrying.

NIFTY / SENSEX / BANKNIFTY migrate into `index_registry` on tracker start. Enabling FINNIFTY (etc.) uses the **same** `get_snapshot` pipeline. Do not add a second OI service.

Admin → Index management (phone: Settings gear → Index management; also Admin configuration → Discover more). APIs are `/api/admin/indices*` (admin token required).

- One poller, many underlyings via `universe` — [decisions/ADR-001-instrument-universe.md](./decisions/ADR-001-instrument-universe.md).
- MCX majors: nearest-FUT ATM + 09:00–23:30 IST when enabled — [decisions/ADR-003-mcx-majors.md](./decisions/ADR-003-mcx-majors.md).
- Publisher OI vs guest book split is a product invariant.
