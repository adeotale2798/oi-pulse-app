# Order Execution and Risk Protection

## Existing dependency map

```text
Dashboard Header
  └─ AdminControls (Maintenance / Public access)
       └─ authenticated FastAPI routes in backend/server.py

Admin broker account
  └─ OITracker + encrypted credentials collection
       └─ tracker.kite_service.kite

Member broker account
  └─ encrypted user_kite record keyed by stable member ID
       └─ server._user_kite_client() → member-owned KiteConnect session

Guest broker account
  └─ encrypted user_kite record keyed to the guest session
       └─ server._user_kite_client() → guest-owned KiteConnect session
          (guest OAuth uses the publisher's broker app registration)

Positions UI
  └─ GET /api/positions → caller-specific broker session
       └─ kite_positions.py normalization

Market-data WebSockets
  ├─ /api/ws/spot
  └─ /api/ws/straddle/{index}
     These stream market data and are not order-event monitors.

MongoDB
  ├─ settings: existing Admin settings documents
  ├─ user_kite: encrypted broker app keys, secrets and daily access tokens
  ├─ member_audit / error_logs: existing audit and error mechanisms
  └─ order_execution_*: per-account settings and state, monitor leases,
     shared-app-key connection slots, idempotency records, protective-order
     mappings, one-time WebSocket credentials and private history

Dashboard Header
  └─ AdminControls → OrderExecutionControls
       ├─ authenticated REST status/settings/history
       └─ one-time token → private Order Execution WebSocket

Admin Settings
  └─ ORDER EXECUTION → global availability, policy limits and live gate
```

## Settings persistence and dashboard visibility

No separate Mongo seed script is required. The Admin policy is stored under the
existing platform settings document; `load_global_settings()` overlays saved
values on built-in defaults (Admin availability defaults on, Public availability
defaults off). The account's own Kill Switch and Auto RM preferences are
initialized on its first authenticated status request with protection OFF and
Monitor-only defaults. Those account defaults do not control whether the
buttons are visible.

The dashboard shows a feature button only when
`GET /api/order-execution/status` succeeds and returns `available: true` for
that feature. Admin availability is configured separately under Admin
Settings → Order Execution → Customize Admin and individual Public access.
After changing it, save the policy. Turning the switch off and on is not a
database migration and does not create missing account preferences.

The status response already includes the authenticated account's current
feature settings. The settings dialog uses those values immediately; event
history and Auto RM positions load independently and cannot keep the editable
settings form behind a spinner. A missing settings object uses the settings
endpoint as a fallback. The shared Kite instrument map is cached for five
minutes between reconciliations to avoid rebuilding it from the full dump on
every pass; the per-account Kite refresh for a missing contract remains in
place.

Auto RM resolves a position using Kite's `(exchange, tradingsymbol)` instrument
key, then validates strike, expiry, option type, token, exchange, and segment
from the instrument row. Kite's [documented instrument dump](https://kite.trade/docs/connect/v3/market-quotes/#instruments)
can leave `name` blank for index derivatives; only in that case, the configured
index name prefix identifies the underlying. A populated but mismatching `name`
is still rejected. Strike and option type are never parsed from symbol spelling.

The REST [order parameter documentation](https://kite.trade/docs/connect/v3/orders/#regular-order-parameters)
currently omits BFO from its exchange list, while the [official Python SDK](https://github.com/zerodha/pykiteconnect/blob/master/kiteconnect/connect.py)
defines `EXCHANGE_BFO`. The runtime preserves the BFO exchange returned by the
account's position and matching instrument row; this workflow has been
validated with a fake Kite client, not by sending a live BFO order.

The combined status endpoint reads the owner-level broker/runtime state once
for both features, and a successful account-setting PUT returns the updated
feature state so the dashboard does not issue a redundant status request.
The PUT still waits for runtime owner synchronization before acknowledging a
toggle; this keeps the OFF transition from appearing complete before its
account monitor has been reconciled.

If Admin controls are missing, check the saved
`GET /api/admin/order-execution/settings` response for
`settings.availability.kill_switch.admin` and
`settings.availability.auto_rm.admin`, then check
`GET /api/order-execution/status` for each feature's `available` value. A
failed status request is a backend/API availability issue, not evidence that a
seed script is missing. The Admin dashboard now shows a retry affordance for a
failed status request and directs Admin to the policy switches when features
are intentionally unavailable.

Availability and Live readiness use the role from the authenticated request.
The opaque account owner ID is intentionally role-neutral and must never be
used to infer Admin/Public access. In particular, Admin availability must
remain independent of the Public rollout master.

`backend/cas_rule_expiry_automation/kite_client.py` currently provides
CAS-specific market-order helpers; there is no separate general-purpose order
execution service or authenticated user execution stream. Do not call or change
the CAS engine from this feature. The installed KiteTicker supports its
`on_order_update` callback, while the existing market-data stream only handles
price ticks. Order monitoring must therefore be account-scoped and independent
of browser connectivity.

## Safety and rollout contract

- Feature availability (Admin/Public) is separate from each account's desired
  protection state. Public availability defaults off.
- Each saved account is scoped by the server-resolved authenticated user ID and
  connected Kite account ID. The unique `(user_id, broker_account_id)` index
  prevents settings reuse across broker-account changes; clients cannot choose
  either identity. Admin defaults seed newly created account settings only.
- New runtime owner keys are deterministic opaque hashes of that identity
  pair. Legacy owner keys are preserved during settings migration so current
  state, event history and protection mappings remain attached to their account.
- Every account uses only its own resolved Kite session; publisher credentials
  must never be used as a fallback for a member.
- Admin Order Execution creates a separate Kite client from the validated
  publisher account credentials. It must not reuse the client used by publisher
  OI polling; this isolates client/session state while preserving account checks.
- By default new accounts start disabled and in monitor-only mode. Paper execution is
  explicit; live actions require a separate server-side allow setting and an
  explicit account confirmation. Tests use fake broker objects and never call
  a real broker.
- The Admin policy is organized around availability, default values/limits,
  and Live readiness. Resetting that policy changes only Admin policy/defaults
  for future account initialization; it never replaces existing account
  preferences. New accounts are always OFF and Monitor-only.
- Monitor leases prevent multiple application workers from monitoring the same
  account. A separate three-slot Mongo lease pool enforces Kite's shared API-key
  WebSocket connection ceiling across workers, including guest sessions. This
  engine reserves one of Kite's three connections for the existing publisher
  integration and uses at most two connections per shared API key.
- Guest live order submission is deliberately blocked: guests authenticate with
  separate broker accounts but share the publisher's Kite application key.
  Admin and public-member live actions remain behind the Admin policy, an
  egress-IP confirmation, an explicit operator attestation that approved-account
  Kite operational checks passed, and `ORDER_EXECUTION_ALLOW_LIVE`.
- The operator attestation is not a technical verification. Keep it unchecked
  until an operator verifies credentials, the displayed egress-IP whitelist,
  public HTTPS postback reachability, and reconnect/reconciliation behavior on
  an approved test account. Do not send real orders as a connectivity test.
  Leave Live off while those checks run.
- Recommended rollout order: Admin-only Monitor pilot, then one selected Public
  feature at a time in Monitor-only, then account-owner opt-in. Live remains a
  separately gated final stage; new accounts always start OFF and Monitor-only.
- When a feature is made Public, its account dialog shows the detected backend
  egress IP and optional Kite order-postback URL, plus an explicit setup note.
  Users must whitelist the backend's stable public IP in the Kite developer
  application connected to their account; StrikLenz cannot verify Kite's
  whitelist. The postback URL must be publicly reachable over HTTPS. A local
  `localhost` URL is not usable by Kite and is flagged in the UI. Guests remain
  monitor-only for live-order submission.
- The account dialog explains that Monitor-only mode never submits broker
  orders. Kill Switch Live mode can act only on qualifying orders for that
  account; Auto RM Live mode manages protective orders only after broker
  reconciliation. Neither a mode label nor a saved setting means the runtime
  is ready: users must check the reported status and broker connection.
- A feature is ACTIVE only after its account stream is connected, broker orders,
  trades and positions reconcile successfully, and the current order-processing
  pass has no unresolved quote/configuration failure. A successful general
  reconciliation must not erase a per-order failure; a later successful retry
  can clear it. Disconnects and unverified actions are DEGRADED/RECONCILING,
  never success-shaped.
- If a dialog reports that broker data or account configuration was invalid,
  reconnect Kite and verify the linked account before retrying. The server
  keeps the full exception traceback in its logs; `ORDER_EXECUTION_ALLOW_LIVE`
  only arms the server-side Live gate and cannot repair a broker session.
- Auto RM matches each candidate short option against Kite instrument metadata
  and reports its strike, option type, and expiry independently. Missing
  metadata is surfaced as DEGRADED; the runtime never guesses strike, expiry,
  option type, or token from a trading symbol, and never acts on an unresolved
  contract. Kite's documented index rows may have an empty `name`; in that case
  only, a configured index name prefix identifies the underlying after exchange
  and segment have matched. If the shared daily instrument dump has no matching
  eligible contract, the runtime refreshes the exchange instrument master
  through that account's own Kite session and caches the result for up to six
  hours. If the refreshed master still cannot resolve the contract, protection
  remains DEGRADED and no order is submitted. The live desk index configuration
  must carry the Kite exchange, name, and segment.
- The account settings dialog keeps loaded settings visible while streamed
  status changes refresh broker status, positions, or event history. Only its
  initial settings read uses the loading view; a failed initial read shows an
  explicit retry instead of an indefinite spinner.
- Auto RM protects only broker-confirmed net short positions. Pending SELL
  orders and their filled/pending quantities are shown separately; unfilled
  quantity receives no stop until it is reflected in the broker's position.
  After a scale-in, the engine cancels and verifies the old stop, reloads the
  broker position and average sell price, then sizes and prices the replacement
  from that reconciled position.
- A manually cancelled protective stop moves that symbol/product to
  `PAUSED_BY_USER`; reconciliation will not recreate it until the user
  explicitly resumes protection or the position becomes flat. A DAY stop that
  expires after market close is deferred for the next trading session, while
  manual cancellation remains a pause signal. Auto RM does not automatically
  exit positions at day end; users must manage the open position and its stop.
- Paused positions are managed from the separate **Resume paused protection**
  window. The user can select individual positions or all paused positions,
  review the contract and net-short quantity, then explicitly confirm the
  request. `POST /api/order-execution/auto-rm/resume-batch` processes up to 100
  selected positions per request and returns each result separately; the
  dashboard batches larger selections and refreshes the runtime after each
  group. A queued resume is not proof of protection: confirm that the position
  reports Protected and that Kite shows an open stop. This action never closes
  positions.
- Users can preview fictional Kill Switch orders and Auto RM scale-in positions.
  The preview applies current preferences locally and never reads actual
  positions or submits broker orders.
- The engine records order-update receipt, processing, broker acknowledgement
  and reconciliation separately. Execution records contain identifiers and
  outcomes only, never credentials or access tokens.
- Only confirmed order fills and current broker positions can authorize an
  exit quantity. If the engine cannot prove the account, symbol, fill or safe
  remaining exposure, it must not submit an exit or protective order and must
  report degraded protection.
- A broker-accepted action whose acknowledgement is ambiguous is kept in an
  unresolved state; it is not blindly retried. A protective order is marked
  protected only after its broker order history confirms an open stop order.

## Current operational boundary

Order updates are received through account-scoped `KiteTicker.on_order_update`
callbacks and reconciled against broker orders, trades and positions. The
market-data WebSockets are not used for order state. The optional
`POST /api/order-execution/kite-postback` endpoint verifies Kite's
`SHA-256(order_id + order_timestamp + api_secret)` checksum and routes updates
only when exactly one configured account matches both the broker user ID and
application secret. Since Kite's checksum does not authenticate mutable order
fields, a callback never authorizes an action from its order details: the active
account monitor must find the signed order ID in that account's broker order book
and uses only the broker-returned record. It accepts signed updates only for
accounts with an available, enabled protection feature; ambiguous ownership is
ignored. Configure the URL shown in Admin Order Execution settings in each Kite
application that supports postbacks. Postbacks supplement, and do not replace,
account-scoped WebSocket updates or broker reconciliation. Before enabling live
execution in production, validate the deployed Kite API version, callback
configuration, connection leases, reconnection behavior, order lifecycle edge
cases and egress-IP whitelist with broker-approved test accounts. Do not configure `ORDER_EXECUTION_ALLOW_LIVE` until that operational
verification is complete. The Admin policy also requires an explicit
operator-readiness confirmation before it can arm Live.

The account status separates Kite WebSocket connectivity from broker
reconciliation health. A connected WebSocket does not prove that orders,
trades, and positions were read successfully; use the last successful
reconciliation timestamp and current degradation/error state before relying on
protection.

All Order Execution Kite REST calls use a bounded FIFO request queue keyed by a
hash of the Kite API key. MongoDB-backed reservations coordinate request pacing
across backend workers that share that key: calls are spaced by at least 110 ms,
quotes by at least 1.05 seconds, and order actions are capped at 300 per minute.
The in-process queue holds at most 256 requests; duplicate pending order updates
and short WebSocket bursts are coalesced into one authoritative broker snapshot
per account. Today's Admin audit order/trade reads use this same queue, so
opening or refreshing the audit does not bypass pacing.
These limits leave headroom below Kite's published per-key request ceilings, but
other app features or external clients using the same API key still consume the
broker's shared quota.

After Kite returns HTTP 429, the account monitor keeps protection DEGRADED and
the shared request lane pauses for 30 seconds. Repeated 429s double the delay up
to 120 seconds; a successful full reconciliation clears an expired cooldown.
For order placement only, an explicit 429 can be retried up to three total
attempts, and only after the queued order-book read confirms that no order with
the same tag and details exists. An order found in the book is adopted instead
of resubmitted. Auto RM assigns a fresh tag to each stop submission while
retaining a contract-scoped prefix for recovery, so a prior stop cannot satisfy
a new attempt's order-book check. Timeouts and lost acknowledgements remain
ambiguous and are never blindly retried.

## Daily Admin audit

The Admin menu's **Daily execution audit** page is a read-only, one-IST-day
view of existing Kill Switch and Auto RM events/protection mappings. It opens
on today and the date picker loads one selected date at a time; it does not
combine records from multiple days. Auto RM/Kill Switch dialog **Recent
activity** is current-day-only and older entries are omitted when the IST date
changes. The runtime writes daily,
account-scoped summaries into the existing events collection for Kill Switch
eligibility checks, runtime processing failures, and Auto RM position
reconciliations. Each summary retains its latest pass/fail or protection
outcome, sanitized error detail, last-attempt time, and number of recorded
evaluations; this count is not a count of broker orders. Aggregating by day and
order/position keeps repeated polling from creating an unbounded row per tick.
The audit page itself is read-only and creates no separate report or
audit-specific collection. At IST midnight the audit page moves its selection
to the new current day. Historical dates show stored runtime records only:
Kite's orderbook and trade book are live current-day views, so the app does not
compare a historical event against today's broker data or imply that the order
was missing/rejected. The page labels historical broker verification as
unavailable. On today's date, current Kite evidence is joined as before.
At service startup and each IST midnight, prior-day `attempt:` summary
documents are removed from the events collection. Canonical order-action
events and protection mappings are retained because they prevent duplicate
broker actions and represent active Auto RM state; they are not daily audit
summaries.

Order IDs and broker statuses are shown separately from the app's recorded
outcome; filled and pending quantities come from the broker snapshot. Failed
quote checks and unresolved contract metadata are recorded before the runtime
returns without a protection action. If an ambiguous submission is absent from
the current orderbook, the page marks it unconfirmed rather than treating
absence as proof that Kite rejected it. If the broker snapshot is unavailable,
the page still shows app records and explicitly marks broker evidence
unavailable. The endpoint is Admin-authenticated and never reads member or
guest execution records. Mongo BSON datetimes are serialized as explicit UTC
timestamps before reaching the browser; timezone-naive broker timestamp
strings remain interpreted as IST.

## What the runtime does

### Kill Switch

The account monitor receives a broker order update, then reads that account's
broker orders, trades, positions, and the underlying quote. It considers only
BUY orders whose exact exchange/trading-symbol resolves to a supported index
option in the instrument master. The order must also pass the account's
enabled-index, order-type, exemption, optional session-window, and ATM-distance
rules; global Admin limits and coverage are intersected with the account's
preferences. If Kite's instrument row has no `name`, the configured index
prefix is used only to identify the underlying; strike, expiry, and option type
remain sourced from instrument metadata. Orders carrying Auto RM's reserved
`SLZRM` tag are always skipped before eligibility checks, even if a protection
mapping is missing or stale; Kill Switch never cancels Auto RM protective stops.

Monitor-only records a qualifying event and makes no broker changes. In Live
mode, the runtime distinguishes opening exposure from a BUY that only closes a
short. It cancels and confirms any remaining eligible BUY quantity, reconciles
the fills and exact symbol/product position again, and can exit no more than
the confirmed newly opened long quantity still present. Missing or inconsistent
broker data degrades the event instead of guessing an order size.
If Kite's order submission acknowledgement is ambiguous, later account
reconciliations check for the tagged square-off order and verify its order
history; they do not submit a duplicate while the broker order remains absent.

### Auto RM

Auto RM reconciles positions after order updates and on the runtime's periodic
account check. It uses exact exchange, symbol, product, and instrument-master
strike/type/expiry data. It protects the confirmed net short quantity only;
pending SELL quantities are displayed separately and are not stops until
broker positions reflect their fills.

For each eligible short option, the BUY stop trigger is
`average sell price × account multiplier + additional premium`, rounded down
to the instrument tick. The stop limit is above the trigger by the configured
tick offset. Normally the average comes from Kite's net position. If the
current-day fills for the exact exchange, symbol, and product prove a flat
position followed by a reopened short, Auto RM instead replays those fills and
uses the verified VWAP of the active short cycle. It requires the order book's
filled quantities to match the trade book and stable, unambiguous fill ordering.
This keeps a previous short cycle's average from affecting a reopened position;
without a confirmed flat boundary, ordinary scale-ins and reductions continue
to use Kite's net average.

If cycle evidence is incomplete or ambiguous, Auto RM marks the position
`DEGRADED` and does not submit or cancel a stop. If verified cycle VWAP differs
from Kite's average, it prices from that VWAP and surfaces the discrepancy as
`DEGRADED` for review. When a scale-in or quantity change requires replacing a
stop, the runtime marks the old stop for replacement, cancels and confirms it,
re-reads positions/orders/trades, recalculates the basis and quantity, and only
then submits a replacement. A stop trigger does not guarantee execution or a
fill.
If Kite reports a matching stop as `OPEN PENDING`, Auto RM retains the order
without duplicating or cancelling it and reports `PENDING` until broker
confirmation; a changed quantity or trigger still follows the existing
cancel-confirm-refresh-resize path.

Protective DAY-order changes are deferred outside the NSE F&O session. An
expired DAY stop can be reconciled in the next session; a manually cancelled
stop is different and pauses that symbol/product until explicit resume or a
flat position. The runtime does not automatically close short positions at
day end. If a user exits manually and cancels the stop, that cancellation will
not cause Auto RM to recreate it.

## Routes

- Admin policy: `GET/PUT /api/admin/order-execution/settings`
- Per-account control: `GET/PUT /api/order-execution/kill-switch` and
  `GET/PUT /api/order-execution/auto-rm`
- Status/health: `GET /api/order-execution/status` and
  `GET /api/order-execution/broker-health`
- Optional Kite order callback: `POST /api/order-execution/kite-postback`
- Private history: `GET /api/order-execution/{kill-switch,auto-rm}/history`
- Admin daily audit: `GET /api/admin/order-execution/audit/today` (read-only)
- Explicitly resume a manually paused Auto RM position:
  `POST /api/order-execution/auto-rm/resume` with its trading symbol, product,
  and `confirm_resume: true`. The route scopes the mapping to the authenticated
  account and is idempotent while a resume request is pending.
- Private status stream: `POST /api/order-execution/stream-token`, then
  `WS /api/order-execution/stream?token=<one-time-token>`

## API ownership

The authenticated API client helpers live in `frontend/src/lib/api.js`.
The Admin configuration modal contains an Admin-only Order Execution tile
alongside the other configuration tiles. It owns global availability and
policy controls; user activation, status and history remain scoped to the
authenticated broker account. When Admin makes a feature Public, members and
guests can open the account-scoped controls from their profile menu; their
settings are saved and reloaded by authenticated user and broker account.
Compact per-feature info icons show each feature's own next action and behavior
without taking space from the header.
Each account settings dialog starts with quick links for mode, core settings,
optional rules, and recent activity. Admin policy uses matching section links
for access, defaults, and Live readiness; optional rules remain available
without crowding the basic setup.
The Admin-only API Configuration page inventories outbound integrations, not
internal application routes; internal order-execution routes are documented
here and in the authenticated API module.

## Automated verification

Run the backend execution suite from `backend/`:

```text
python -m pytest tests/test_order_execution.py tests/test_order_execution_isolation.py tests/test_order_execution_postback.py tests/test_order_execution_e2e.py -q
```

The end-to-end tests replace both KiteConnect and KiteTicker with deterministic
fakes and use in-memory collections. They cover partial-fill Kill Switch
cancellation and confirmed square-off, failed cancellation, ambiguous
square-off acknowledgement without retry, Auto RM stop sizing/pricing and
overlapping scale-ins, verified flat-to-reopen cycle VWAP and stop replacement
after a fresh broker snapshot, varied reopen sizes, a reversal through flat
with a new short-cycle VWAP, and stop multipliers at the supported low, default,
and high settings while keeping stop quantity equal to broker-confirmed net
short quantity. A nine-case multi-stage runtime matrix applies partial scale-in
fills, another add, small/medium/near-flat reductions, full closure, smaller/
same/larger reopen sizes, a further partial add, and another reduction; every
stage checks the reconciled stop basis, active stop count, and protected
quantity. They also cover fail-closed behavior for incomplete or ambiguous
cycle fills, stale/malformed broker snapshots, duplicate prevention after
reconnect, monitor-only and closed-Live-gate behavior, and stream connection
failure. Separate account-equity tests vary utilized margin from zero to above
wallet capital to ensure margin usage is not added to wallet value. No
credentials, real broker connection, or real order are used. These tests verify
application behavior; they do not replace production Kite/IP-whitelist/
postback operational verification described above.
