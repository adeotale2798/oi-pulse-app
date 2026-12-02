# StrikLenz — development

For a first run, follow **[LOCAL_SETUP.md](./LOCAL_SETUP.md)** (venv, yarn, Mongo, `uvicorn`, CRA). This page is the map for changing the system without breaking it.

Before making any change, use the canonical
[change maintenance checklist](./CHANGE_CHECKLIST.md). It lists the required
frontend/backend file locations, comment rules, tests, documentation, version
updates, and shipping steps for every AI or human agent.

### Dashboard tab visibility

Dashboard tabs have no always-visible close control. On desktop, right-click a
tab or focus it and press **Shift+F10** to open its page options; on touch
screens, long-press the tab. Choose **Hide** to remove it from the current
dashboard layout. The trailing **+** control restores hidden pages. On phones,
the restore and Events controls share a more translucent dock over the scrolling
tabs. It rounds only at the restore-button end and reaches the screen's right
edge, letting the next page peek through; tabs still scroll fully into view.
The Events chevron points down when tiles are hidden and up when they are open.
Keep both actions available.

On phones, the sticky quote row pairs the existing full-label GIFT NIFTY quote
with NIFTY when the full index cards are shown, with a session-status dot matching the
desktop GIFT indicator. When all three core indices are enabled, the grid
allocates four columns and spans NIFTY across two so its paired quotes remain
readable alongside SENSEX and BANKNIFTY. On scroll, it hides GIFT NIFTY and
keeps current prices visible for all enabled indices. The paired GIFT quote uses
the same stacked label, price, and daily-change typography as the NIFTY and
SENSEX cards; its name truncates with an ellipsis when the paired column is
narrow, while its full accessible name remains available. The first quote
request is retried if market status changes before its startup delay completes,
so closed-market status cannot leave the index cards blank. OI Change shows an
explicit loading state until its initial data request completes.

The OI Change toolbar keeps the heading prominent and the Show OI switch in a
compact outlined control. Call OI and Put OI changes stay on separate rows at
all widths, with stronger label contrast and compact percentages to avoid
crowding. Its title mark matches the shared 20px page-title mark used elsewhere.
The history-warming countdown updates in its own component so its one-second
clock does not re-render the full dashboard and live chart.
Timeframe choices use compact minute labels in a three-column grid on phones
and full “Last N Min” labels on desktop; hour labels stay unchanged and the
two-hour option remains hidden on phones. On narrower desktop panels, pills
wrap with consistent spacing instead of compressing their labels; hover styling
does not lift pills into the chart above.
The Open Interest chart uses the same Admin-configured ATM distance-guide
toggle and interval as OI Change.
The OI Change toolbar wraps inside narrow dashboard panels rather than
shrinking or clipping its controls. The Error Log dialog keeps its loading,
empty, and unavailable states compact, expanding the list area when rows exist.

The public sidebar note loads immediately and independently of the auth-state
lookup. A missing note is shown as empty, while a failed read is shown as an
error with a retry action rather than being presented as an empty saved note.

The phone OI chart keeps position P&L tooltips inside the chart bounds so edge
strikes remain readable without changing broker-book P&L values.

### Events calendar

The Events page uses a month-navigable calendar beside a browsable, filterable
directory on wide screens; narrow screens stack the two panels. Dates combine
the current NSE holiday list (including Admin-uploaded years) with the curated
economic calendar; selecting a marked day shows all entries for that date.
The directory shows upcoming items first and keeps past items behind a
separately expandable, keyboard-accessible section. Upcoming items and expanded
past items have independent height-limited, touch-scrollable regions on both
wide and narrow screens. Opening past records gives both lists balanced space
instead of letting the upcoming list dominate; the filter and past toggle stay
visible, and the header reports separate upcoming/past counts.
Today is blue, NSE holidays are yellow, weekends are red, and special sessions
are blue. Economic events use criticality colors: critical red, high orange,
medium amber, and low slate.
The OI Change strike selector reports the actual strike rows in the selected
window so a narrow snapshot is distinguishable from a wider selection.
The OI Change chart can show shared Admin-configured dotted distance guides on
both sides of ATM. The interval defaults to 0.5%; guides extend to the visible
strike-range edges, including the nearest interval at each edge, and labels
sit on one shared horizontal line above the plot. Each target snaps to a visible
strike.
The Events tile's calendar shortcut restores a user-hidden Events tab before opening it;
if the page is disabled by account access settings, the shortcut explains why
it cannot open rather than silently doing nothing.
Below tablet width, the Events tab opens directly to the scrollable economic
events and NSE holidays directory; the compact month calendar and selected-day
details remain available on tablets and desktop.

### Admin Settings sections

Admin Settings places Configuration, Terms & disclosures, and User feedback
behind top-level section buttons. Only the selected section is displayed; the
configuration Save action appears only while Configuration is selected.

### Order Execution

The Dashboard's Kill Switch and Auto RM controls use account-specific broker
sessions, persistent execution state, and independent user activation. Admin
Settings controls feature availability and policy limits; it does not activate
protection on an account. Settings are persisted under the authenticated user
and connected broker account pair; never accept either identity from a request
payload or reuse one account's state after a broker-account change. Live
execution remains gated off by default. Follow
[ORDER_EXECUTION.md](./ORDER_EXECUTION.md) for the architecture, API,
postback configuration, safety gates, and operational validation required
before enabling live orders. Public members and guests access their own
controls from the account profile menu only when Admin enables the feature;
guests remain unable to submit live orders.
Auto RM positions paused after a manual stop cancellation are resumed from a
dedicated selector window; users can choose individual or all paused positions,
and must verify each broker-confirmed stop after the request.
The account-level settings dialogs show mode and core settings first; technical
status is collapsed by default, while optional rules and activity remain
available. This is presentation only and does not change account settings,
confirmations, reconciliation, or execution safety gates.
The Admin menu's Daily execution audit is read-only and reconciles the day's
runtime check summaries and existing app records with the Admin Kite orderbook
and trade book. The runtime persists day-scoped check and per-position
reconciliation summaries in the existing events collection; the audit page
itself creates no report or separate collection. It shows sanitized errors,
check outcomes, evaluation counts, and broker confirmation separately. Phone
and tablet Admin tools stay within the viewport and scroll internally; the
audit uses complete stacked records below desktop width, including trade fills,
tags, and broker/application status.

The authenticated live dashboard shows a dismissible, role-aware getting-started
guide on its main page. Its browser-local dismissal is scoped by role, and its
actions must respect Admin-only configuration and member/guest Positions
entitlements. Do not mount the guide in the anonymous `/sitewalkthrough`; its
fixtures and public-demo notice are a separate experience. The resizable
secondary panel is opt-in by default below 1280px, but an explicit saved choice
must remain respected.

### Public product walkthrough

The `/sitewalkthrough` route is an anonymous preview of the actual Dashboard,
not a separate mock interface. `lib/siteWalkthroughApi.js` must intercept every
dashboard request on that pathname with fictional fixtures and in-memory
write handling; unknown fixtures must never fall through to live data. The
only permitted backend request is the public `/auth/state` check used to
respect the administrator's walkthrough toggle. Keep CAS, admin controls, and
live account data hidden, and keep spot/straddle WebSockets disabled. A local
fictional journal fixture may be shown; its Admin trade-cycle setting must not
be fetched, and edits must remain in memory.
Label all values as fictional sample data. Edits must reset on refresh and
must never reach MongoDB, account data, or broker services.
The sample indices, OI, option premiums, and straddles share a deterministic
clock, evolve only during NSE sessions (regular 09:15–15:30 IST, excluding
weekends and full holidays; published special sessions follow their listed
hours), and freeze at the prior session close otherwise. Keep the walkthrough's
faster refresh cadence isolated from normal dashboard polling.
Desk AI market context, cash movers, breadth, and news must come from fictional
fixtures; the demo brief must not contain trade recommendations. Sample strike
alerts use stable 90-second IDs so dashboard polls produce occasional in-app
notifications rather than repeated toasts.
Clearly mark these as samples and do not issue sound/browser notifications for
them. The administrator controls availability from **Header → Admin Settings →
Site walkthrough**, not Admin configuration. When disabled, render the branded
maintenance screen and do not mount the dashboard or fetch market data.

The public auth screen is available at `/login` and `/signup` in one centered,
responsive account card, with Login/Sign Up tabs and Google/email methods where
enabled. `/signup` collects first/last name, email, password confirmation, and
required Terms acceptance alongside Google OAuth. New accounts follow the Admin
membership-signup switch and start on Basic. Passwords are salted and hashed
before storage. No outbound email provider is configured, so manual accounts
are active immediately and email verification/password-reset emails are not
available. Google accounts are not silently merged with unverified manual
accounts that share an address. Guest full-name access remains a separate
Admin-gated Login option. The auth card does not poll market feeds; live data is
shown in the original left-side login visual using the limited public
`/tickers`, `/public/login-preview/oi`, and `/market/status` endpoints. That
preview must never fall back to fictional walkthrough values or request private
account data; it should label unavailable/stale data honestly.

Admin Settings owns the published Terms text and revision. Acceptance is stored
against the durable member ID or a one-way digest of the guest session ID;
never mark a newer Terms revision accepted just because a user saw the update
toast. The initial gate is blocking only for accounts with no recorded
acceptance. Returning users who accepted an earlier revision get one
non-blocking in-app notice per published revision.

The authenticated `/account/feedback` page is available to members and active
guests, and the same account/profile menu links to it. Keep feedback ownership
checks server-side: user reads and downloads must be limited to their own
submission, while list/update operations in Admin Settings require Admin auth.
Store attachment bytes separately from feedback metadata to stay within
MongoDB's document limit; enforce the three-file, 10 MB, and content-signature
limits on the server, not only in the browser. The form may prefill an editable
contact address from the caller's own account email and collect an optional
private 1–5 rating; never publish those ratings as reviews or search metadata
without a separate explicit opt-in and compliance review.

### Interactive subscription plan details

The public pricing **More info** dialogs are a plan explorer, separate from
the `/sitewalkthrough` Dashboard route. Each configured member feature should
have a concise explanation, its user edge, and an in-place preview. Admin
Settings → Landing Page controls global visibility of these dialogs, feature
order and copy for each plan, and has
an explicit **Capture current app data / Refresh captured data** action. Only
that Admin action requests and stores a sanitized, static snapshot of shared
publisher OI, straddle, index events, exchange holidays, Market Intel, Global
Markets, the publisher desk alert tape, and a whitelisted heavyweight cash
snapshot (constituent/index, weight, move, breadth, source, timestamp) for the
Desk AI briefing. Fetch `/public/landing-plan-preview/{plan}`
endpoint only when a plan detail opens; do not include the snapshot in general
`/public/site-config`.

Never capture a member-filtered alert inbox, member preferences, broker
credentials, positions, private journal data, or trade cycles. Positions and
journal examples remain local fictional data; the member Desk AI preview is a
read-only market-session briefing with captured breadth and heavyweight
weight/move facts. It never accesses, analyzes, or comments on member positions.
The capture filter must exclude the endpoint's buyer/seller ideas and all
private/account context. Missing or empty feeds use visibly labeled fictional
samples in the public walkthrough, never values presented as live or captured.
Admins can preview the current unsaved walkthrough configuration in place.
Optional screenshots supplement, rather than replace, the feature previews.

The public feature grid is titled **Everything the desk needs, in one view**.
Keep the current cards synchronized between `Landing.jsx`, Admin Landing Page,
the backend landing-card allowlist, and the landing-copy editor. Straddle and
Market & Global Events each have explicitly illustrative sample previews in the
product demo; do not present their fictional values as live data. The retired
OI Distribution card must not return.

### Public landing-page motion film

The product walkthrough embeds the original, silent 24-second
`frontend/public/striklenz-overview.mp4` film with its poster image. It explains
the shared Basic OI desk, Premium alerts and market context, and Pro's private
broker-connected Positions, journal, neutral risk summary, and market-context
Desk AI. Its interface and chart values are illustrative; never replace the
shared OI / member-book distinction with sample data presented as live. the
film uses the same StrikLenz waveform mark as the app and landing-page headers.
The player has native controls, is not autoplayed when reduced motion is
requested, and sits beside a readable plan summary and transcript.

The film was authored for StrikLenz using the timed scene-and-beat workflow
described by [NullMotion](https://github.com/blixvip/NullMotion). No NullMotion
brand marks, reference footage, or showcase assets are bundled. The renderer
uses the NullMotion-pinned `mp4-muxer` 5.2.1 library under its MIT license; the
notice and license are in `scripts/vendor/`. To regenerate the film, run
`node scripts/render_landing_film_server.cjs`, open `http://127.0.0.1:4350/` in
Chrome or Edge, and choose **Render video and poster**. H.264 frames are
timestamped and encoded locally with WebCodecs into the MP4; the page writes
the video and poster into `frontend/public/` without calling external services.

The Positions phone header keeps the page title, position status, and warning
controls on separate compact rows. Its PositionMeter entry is labeled "PMeter"
on phone widths and retains the full name on larger screens. Keep mobile chrome
within the panel width without changing controls or Positions behavior.

For an app-owner request to audit the full application locally, follow the
read-only [end-to-end audit workflow](./END_TO_END_AUDIT.md) and create a dated,
sanitized report in `docs/audits/`. The first-run example is
[LOCAL_END_TO_END_AUDIT_2026-09-29.md](./audits/LOCAL_END_TO_END_AUDIT_2026-09-29.md).

## Loading and unavailable data

Use the shared `DataLoadingState` for app/auth startup and compact dashboard
panel loading. Keep a panel's last successful data visible during refresh and
label it as updating. Stop the animation after a failed request or an empty
closed-session response, and explain that live data is unavailable rather than
leaving an indefinite loader. Respect the global reduced-motion preference.
These states are presentation-only and must not change the provider or OI poll
cadence.

Market Memory is derived from successful OI snapshots and makes no separate
market-data request. Its card refreshes the summary every 30 seconds while
visible, preserves the last successful result on a read error, and reports the
age of the latest snapshot. Shared visibility is controlled in Admin
configuration → Data collection; relevance is time-weighted over 20 days.
Its six-level shortlist prioritizes up to three historically supported zones
below spot and three above when both sides have qualifying evidence, then fills
unused slots with nearby structures. Distance is `spot - level`: positive means
price is above a level, negative means it is below. Missing-side levels are not
fabricated. Keep its refresh lifecycle separate from the OI poller.

### Positions Risk Management

The Risk Management subpage is an additive, read-only view inside Positions. It
consumes the already-enriched rows from the existing caller-owned `/positions`
book and does not add a Kite request or change the book mapping or poll cadence.
The option Delta, Gamma, Theta, and IV are model-derived from the existing
option LTP, underlying spot, strike, and expiry inputs; they are not Kite
Greek/IV quotes. Scenarios reprice each option at the stressed inputs and
compare the modeled price with the live option quote; they are estimates, not
predictions. Portfolio comparisons use INR impact for a common percentage move
because raw index-point Deltas across different underlyings are not directly
additive.

### PositionMeter Greek and IV conventions

- **Delta:** approximate INR change for a 1% move in each held underlying,
  holding IV and time fixed. The cross-index portfolio sensitivity assumes all held
  underlyings move by the same percentage and direction; it is not a
  correlation forecast.
- **Gamma:** the second-order curvature term, `½ × signed Gamma × underlying
  move²`, shown in INR for the selected percentage shock. Equal up/down moves
  have the same Gamma-only sign. Short Gamma can make losses accelerate as
  Delta changes.
- **Theta:** estimated INR change over one calendar day, holding spot and IV
  fixed. The shared helper caps displayed theta by remaining extrinsic value
  near expiry; it is still theoretical, nonlinear, and not a daily credit.
- **Vega:** estimated INR response per one IV percentage point. PositionMeter
  multiplies this by the selected IV-point shock; signed quantity makes long
  and short Vega point in opposite directions.
- **Implied volatility:** not supplied as a direct Kite quote. It is inferred
  from option LTP, spot, strike, and expiry with the frontend Black–Scholes
  solver (6.5% continuously compounded rate; no dividend input). Quote spread,
  staleness, and model assumptions can distort it. An increase from 20% to
  21% is +1 IV point (100 basis points), not a 1% relative increase.

The main market-impact view uses plain-language scenarios and full option
repricing. Additional whole-book estimates are tucked under a collapsed
advanced section so the default page can focus on the seller's expiry groups.
PositionMeter's compact summary uses the existing `/positions` `pnl_today`
broker total for Today's P&L (booked plus open MTM). "Premium captured" is
open-short quantity × multiplier × (average entry price − latest positive option LTP);
its percentage is weighted against the total entry premium. It is an entry-to-
current mark, not today's booked profit, and is not an executable exit quote.
It is before brokerage and other costs.
"Premium left to decay" sums remaining extrinsic value on open short options;
it excludes hedge costs and is neither net package profit nor a guarantee.
Both totals are withheld if any relevant short leg lacks required inputs.
PositionMeter sorts the full open book by package alert urgency first while
keeping legs together, then prioritizes sold legs near the existing Positions
adjustment band. The alert names the option and its reason. Strike coverage
compares only equal index, expiry, strike, and option type; this is a quantity
offset, not a broker-defined strategy or a guarantee of protection. The
Positions feed has no per-option quote timestamp, so freshness shows the age of
the last Positions read and explicitly discloses that missing quote time.
The "Check now" list includes only sold legs with a package warning, missing
risk data, or the existing near-strike adjustment flag; it shows same-index,
same-expiry, same-strike, same-option-type bought quantity as a comparison,
not as proof of a strategy or guaranteed cover. The extra expiry attention
label requires both the existing Positions expiry-day flag and near-strike
flag, so expiry by itself does not create this check-now cue. This does not
change the package risk calculations.
PositionMeter also displays the existing Positions daily booked-loss guard
(caution / stop-adds / defend at the configured wallet percentages) and its
available-funds "crumbs" check (<0.5% of wallet). These are existing controls,
not new PositionMeter limits; missing inputs are shown as unavailable. Open
MTM is not substituted for the guard's booked-after-charges P&L.
Position
alerts are evaluated on a same-index, same-expiry package: every leg in that
bucket is repriced together, so bought options can offset sold-option stress.
The positions feed does not provide a strategy identifier, so this bucket is a
transparent risk grouping, not proof that every leg belongs to one intended
trade. The default list keeps those buckets together and orders strikes from
low to high, with CE and PE legs visible at each strike. The seller package
view summarizes combined open P&L, INR Delta per 1% move, net Theta per day,
net Gamma impact for the selected shock, current close value of sold options,
and full-repricing scenario P&L. Its strike table keeps CE and PE sell/buy
quantities separate and shows the net Delta and Gamma contribution at each
strike; quantities already include lots and are not multiplied by lot size
again. By default, only the expiry summary, open P&L, net Delta, and net Theta
are shown. Strike details and scenario estimates are collapsed until requested.

Bought options are labeled **Hedge leg** and are not independently assigned
High/Watch solely because their premium may decay. Alert status is assigned to
the sold legs based on the combined package outcome. A package with missing
required market inputs is marked unavailable as a whole rather than
understating its risk. Near-expiry short Gamma can trigger Watch only when the
net package Gamma is short and material. These labels are alerts, not
maximum-loss estimates; short-option losses may exceed the current premium by
a large amount.

The risk thresholds and shock sizes are user-adjustable and stored in the
current browser. Watch starts when the worse modeled loss from the configured
up/down underlying and IV shocks plus one day reaches the Watch percentage of
the package's current sold-option value. High alert uses the configured
critical percentage. An adverse recent IV move can also reach these limits
when a recent IV change is available for every leg in the package. “Within
limits” means these tests didn't reach a threshold; it is not a safety
guarantee. IV is implied volatility, shown as a percentage; an IV move from
20% to 21% is +1 IV point, not a 1% option-price change. IV change compares two
recent successful Positions reads in the current browser session; the
existing feed does not provide option quote timestamps or durable option-IV
history. Missing Greeks, unsupported instruments, failed reads, and aged book
responses, as well as an unavailable option expiry needed to group a hedge, are
displayed as unavailable rather than zero exposure.

Further reading on option mechanics (definitions and general educational
material; not Indian contract specifications or trade recommendations):
[OIC Greeks overview](https://www.optionseducation.org/advancedconcepts/understanding-options-greeks),
[Delta](https://www.optionseducation.org/advancedconcepts/delta),
[Gamma](https://www.optionseducation.org/advancedconcepts/gamma),
[Theta](https://www.optionseducation.org/advancedconcepts/theta),
[Vega](https://www.optionseducation.org/advancedconcepts/vega), and
[OIC glossary](https://www.optionseducation.org/referencelibrary/optionsglossary?filter=I).

The maintenance page should remain vertically scrollable on short phone
viewports; desktop can retain its fixed-screen composition. Validate the
maintenance shell at a narrow phone width and short viewport height.

Market Intel's `impact_score` is event importance and must not be presented as
direction. `directional_market_impact` reads the headline first and uses the
summary only when the headline has no directional cue; summary-derived reads
must remain identified as less direct and capped in strength. Negated price
cues must not be treated as evidence of the opposite move, mixed cues must
stay mixed, and company-only news without an Indian-market link must remain
unclear. Preserve the distinction in page and popup labels, use a green up
arrow for likely market-up news and a red down arrow for likely market-down
news. Do not describe rule scores as probabilities: that requires timestamped
market outcomes plus out-of-sample backtesting.

## Prerequisites

Python 3.11+, Node 18+ / Yarn 1.x, MongoDB 6+, optional Kite API key + daily token.

## Environment

Copy examples (real files are gitignored):

```bash
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env.local
```

Documented keys: [LOCAL_SETUP.md](./LOCAL_SETUP.md). Never put Kite secrets in git or `REACT_APP_*`.

## Release checks

GitHub Actions workflow `.github/workflows/release-checks.yml` runs the full
backend pytest suite and the frontend standalone Node tests, Jest coverage,
ESLint, and production build on pull requests and pushes to `main`. Configure
the repository's branch protection/ruleset to require the `backend-tests` and
`frontend-quality` checks before merge; workflow definitions cannot enable
those repository settings themselves.

## Commands

```bash
# API
cd backend && source .venv/bin/activate
pip install -r requirements.txt
uvicorn server:app --reload --host 0.0.0.0 --port 8000

# UI
cd frontend && yarn install && yarn start

# Tests (from backend/)
# Tests (from backend/)
python -m pytest tests/test_universe.py tests/test_fno_symbol.py tests/test_expiry_kind.py tests/test_trade_ledger.py tests/test_market_hours.py tests/test_event_risk.py tests/test_holiday_calendar.py tests/test_guest_access.py tests/test_app_brand.py tests/test_oi_change_lookback.py tests/test_cas_auto_trade.py -q

# Frontend unit (standalone Node assertion files; run individually or via the
# repository's frontend test harness, not as a Jest glob)
node frontend/src/lib/universe.test.js
node frontend/src/lib/expiryKind.test.js
node frontend/src/lib/dataTruth.test.js
node frontend/src/lib/appVersion.test.js
node frontend/src/lib/optionSide.test.js
node frontend/src/lib/indexEventRisk.test.js
node frontend/src/lib/holidays.test.js
node frontend/src/lib/holidayReminder.test.js
node frontend/src/lib/journalYearHeat.test.js
node frontend/src/lib/journalPct.test.js
node frontend/src/lib/capitalGuard.test.js
node frontend/src/lib/positionsBrain.test.js
node frontend/src/lib/positionsRisk.test.js
node frontend/src/lib/positionHedge.test.js
node frontend/src/lib/marketIntel.test.js
node frontend/src/lib/tickerRegime.test.js
node frontend/src/lib/positionsColumns.test.js
node frontend/src/lib/adr.test.js
```

Health: `http://localhost:8000/api/status`. UI talks to `REACT_APP_BACKEND_URL`.

## Lint / format / build

Frontend: `yarn build` (CRA). ESLint is present; do not mass-reformat unrelated files. Backend: follow existing style; no Black mandate in-repo.

## Debugging

- Tracker not polling or data stale: inspect `/api/status` mode, market hours,
  token/error state, `last_successful_poll_at`, and metrics. `pending_snapshot_writes`
  points to Mongo persistence trouble; `snapshot_fetches_in_flight` plus
  `poll_timeouts` points to a slow/unresponsive Kite request. `successful_snapshots`
  counts durable Mongo commits, not just successful quote responses. OI Change
  GETs are read-only and do not trigger Kite requests.
- Empty chain: instruments dump name/segment mismatch (`universe.kite_name` + `segment`).
- Guest book empty: they must Connect Zerodha; publisher token is not used.

## Add an underlying

**Preferred:** Admin → **Index management** (desktop Admin menu, or phone/tablet Settings gear) → search Kite → Enable / Disable. That writes `index_registry` and `enabled_indices`. The existing poller picks it up.

Daily F&O dump for Index management is **not** auto-run after token save. Search or Sync in Index management loads the Kite name list on demand. Optional CLI: `cd backend && python preload_fno.py`.

### Checklist (required for every new index, stock, or commodity)

Copy this into the PR. Do not ship with boxes unchecked.

- [ ] **Session hours researched** — NSE index/stock F&O vs MCX group (non-agri 09:00–23:30 IST in US DST / 23:55 US standard; select agri 21:00; other agri 17:00). Put `session_group` on the catalog row (`nse` / `mcx_non_agri` / `mcx_select_agri` / `mcx_agri`).
- [ ] **Poll only in those hours** — `index_in_session(id)` must skip the name outside its window. The loop stays alive if *any* enabled name is open (NIFTY must not keep polling after 15:40 just because Gold is live).
- [ ] **Positions** — Kite `positions()` is the full book. Do not filter to NIFTY/SENSEX/BANKNIFTY. New names must appear as legs.
- [ ] **Trade journal** — those legs snapshot into the admin journal. Enabled MCX majors (GOLD, CRUDEOIL, …) have their own year-heatmap row. FINNIFTY / stocks / minis stay in `booked_index_pnl.OTHER`.
- [ ] **Year heatmap** — Trade Journal year view lists desk + enabled MCX majors, plus an **Others** row.
- [ ] **Phone + existing chrome** — ship the same control on phone. Fit extra names into the **existing** header / sidebar / sticky index row (`INDEX_CHIP_CAP` = 3: dropdown or slide, do not grow those panes). The phone index picker must be able to select the new name so its OI loads. Do not invent a larger window.
- [ ] **Enable path** — first Kite dump can exceed 20s; Index management Enable/inspect uses a 90s timeout. Admin lists use Index-management-enabled names (`known_indices`); Tracked indices only control polling (`enabled_indices`). Kite `lot_size` fills chart-signal lots on sync/Enable.
- [ ] **Desk AI** — if the name is MCX and it is the selected index, Desk AI loads that commodity tape; NSE selection keeps the cash heavyweight tape.
- [ ] **Admin config first** — before hardcoding an interval or similar, check SettingsModal / `DEFAULT_SETTINGS`. Use the saved value end to end.
- [ ] Catalog lockstep: `backend/universe.py` **and** `frontend/src/lib/universe.js` (quote hint, `session_group`, `pollable`).
- [ ] Tests: hours (DST vs standard if MCX), symbol prefix, journal OTHER, universe catalog.
- [ ] Version lockstep per [VERSIONING.md](./VERSIONING.md).
- [ ] **Merge the PR to `main`.** Finished work does not sit on a feature branch.

Manual/code path (still valid):

1. Add a row to `backend/universe.py` **and** `frontend/src/lib/universe.js` if it needs a quote hint.
2. MCX majors (CRUDEOIL / GOLD / SILVER / NATURALGAS) are catalogued but **paused on the live desk** (`MCX_DESK_AVAILABLE`). Do not Enable them until that flag is restored.
3. Tests in `test_universe.py` / `test_index_registry.py` / `test_market_hours.py` / `test_trade_journal.py`.
4. Bump version per [VERSIONING.md](./VERSIONING.md).
5. Open a PR and **merge to main**.

Until Enable, the live desk stays NIFTY / SENSEX / BANKNIFTY. Catalog rows are documentation for the next ship.

## Ship / merge to main

Every finished change: bump version → PR → **merge to `main`**. Do not leave work only on `cursor/…` branches. This is also in [ENGINEERING_RULES.md](./ENGINEERING_RULES.md) and [AGENTS.md](../AGENTS.md).

Public vs desk book: guests never see publisher positions, journal, or header Today P&L. Public Positions (if ticked) is the guest’s own Kite login only. `/config` stays secret-free; `/status` strips `kite_user_id` for non-admin.

## Add an API

- New router function in `server.py` (or extract a router if the file is already being touched).
- Preserve old paths. Additive JSON keys only.
- Admin vs public: `Depends(require_admin)` vs existing guest rules.
- Document in [ABOUT.md](./ABOUT.md) if it is user-facing.
- **API Configuration is automatic:** add a provider URL in its backend module and the source inventory will include it in Admin → API Configuration. Add hostname metadata in `backend/external_api_registry.py` for a new provider; register runtime-assembled URLs and SDK route templates explicitly there. Use the shared HTTP telemetry wrapper; keep telemetry separated by HTTP method and never store credentials, headers, bodies, or responses. This inventory covers outbound provider APIs, not internal `/api` routes.

## Add a Mongo collection

- Name + indexes in [DATA.md](./DATA.md).
- Optional fields on existing docs; do not rename `index` / `timestamp` on `oi_snapshots`.
- No wipe except existing Fresh Pull.

## Modify an existing feature

1. Find the current path (UI → `/api` → module).
2. Reuse `universe`, `holidays`, payoff helpers.
3. Keep `data-testid`s.
4. Run the nearest tests.
5. **Admin configuration first.** For any interval, hours, threshold, page tick, or other tunable: keep `SettingsIn`, the `OITracker.save_settings` allowlist, SettingsModal payload, and focused persistence tests aligned. Persist to Mongo before publishing the new in-memory value so a failed write cannot appear saved. Wire UI, sampler, REST, WS, and countdowns to the saved value (clamp only to the allowed range, never a tighter secret cap).

## Protected live-data checklist

The following are production-critical and must not be changed as part of UI polish,
configuration cleanup, or unrelated maintenance:

- [ ] **No OI behavior change** — do not alter Open Interest, OI Change, strike
  calculations, expiry selection, snapshot ordering, freshness rules, or polling
  semantics without explicit admin approval for that specific change.
- [ ] **No Positions behavior change** — do not alter broker-book retrieval,
  position mapping, P&L, guest/admin token ownership, or position-derived risk
  calculations without explicit admin approval.
- [ ] **No Straddle behavior change** — do not alter ATM selection, premium
  calculation, samples, CAS logic, or trade signals without explicit admin approval.
- [ ] **No market-data contract change** — preserve existing API paths, response
  keys, Kite ownership, and stored snapshot fields.
- [ ] **Safe scope confirmed** — UI labels, layout, accessibility, loading states,
  and explicitly requested admin-configurable values are the only default-safe
  changes. If a requested fix crosses this boundary, stop and ask before editing.

## Add a UI component

- `frontend/src/components/Name.jsx`. Data via props or `api`.
- Index lists: `DESK_IDS` / `normalizeEnabledIndices`, never a new `["NIFTY",…]` literal.
- **Phone in the same PR.** Mirror the control on the phone chrome (sticky bar, Settings gear, bottom nav). Do not leave it in a desktop-only dropdown.
- **Do not grow header / sidebar / sticky panes.** Extra items use the existing slot: `INDEX_CHIP_CAP` (3) then dropdown or horizontal slide. Do not invent a larger window.

## External integration

Kite stays in `oi_service` / `user_kite` / `kite_positions`. Telegram in `notifier.py`. Do not call Kite from the browser for OI.

## CAS Auto Trade (15:20)

Operator runbook (clocks, Live vs Paper, first-print rules, CE/PE math): [CAS_AUTO_TRADE_15_20.md](./CAS_AUTO_TRADE_15_20.md). Do not rewrite `CasPanel.jsx` / `cas_bridge.py` “for cleanliness.”

## Deployment

[HOSTING.md](./HOSTING.md). Set `CREDENTIALS_FERNET_KEY` in production. `ENABLE_DEV_MOCK` must stay false.
