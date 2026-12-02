/**
 * Admin-only in-app version notes. `user` describes desk changes; `admin`
 * describes ops, APIs, and storage. Keep in lockstep with CHANGELOG.md.
 */
export const RELEASE_NOTES = [
  {
    version: "25.35",
    date: "2026-12-03",
    user: [
      "Straddle payoff now uses the latest committed OI snapshot instead of starting a separate full-chain request when its cache is empty.",
    ],
    admin: [
      "The Straddle payoff endpoint no longer bypasses OITracker or updates its OI cache from an unpersisted chain response.",
    ],
  },
  {
    version: "25.34",
    date: "2026-12-03",
    user: [
      "OI Change reads no longer trigger extra publisher requests. OI snapshots are marked fresh only after storage succeeds, and the dashboard keeps the last committed data visible during storage or feed trouble.",
    ],
    admin: [
      "Publisher OI polling and Fresh Pull share a serialized path; transient Mongo write failures are retried, and poll status exposes pending writes, active fetches, and retries.",
    ],
  },
  {
    version: "25.33",
    date: "2026-12-03",
    user: [
      "The dashboard market feed no longer reconnects on every status refresh, and healthy sanitized feed status no longer appears disconnected.",
    ],
    admin: [
      "The market-feed warning now recognizes sanitized publisher health and still flags explicit token errors.",
    ],
  },
  {
    version: "25.32",
    date: "2026-12-03",
    user: [
      "The dashboard no longer closes and reconnects its market spot feed every time status refreshes.",
    ],
    admin: [],
  },
  {
    version: "25.31",
    date: "2026-12-02",
    user: [
      "OI dashboard polling now uses a separate Kite client from Kill Switch and Auto RM requests.",
    ],
    admin: [
      "Admin Order Execution uses an isolated Kite client for publisher credentials.",
    ],
  },
  {
    version: "25.30",
    date: "2026-12-02",
    user: [
      "OI Change controls now wrap in narrow panels, and its loading countdown no longer refreshes the whole dashboard every second. The Error Log dialog stays compact while loading or unavailable.",
    ],
    admin: [],
  },
  {
    version: "25.29",
    date: "2026-12-02",
    user: [
      "The sidebar note loads immediately and shows a retry action if its saved content cannot be fetched.",
    ],
    admin: [],
  },
  {
    version: "25.28",
    date: "2026-12-02",
    user: [
      "Index quotes no longer remain blank when market status arrives during startup; OI Change shows when its initial data is loading.",
    ],
    admin: [],
  },
  {
    version: "25.27",
    date: "2026-12-02",
    user: [
      "GIFT NIFTY labels now truncate with an ellipsis when phone quote cards are narrow.",
    ],
    admin: [],
  },
  {
    version: "25.26",
    date: "2026-12-02",
    user: [
      "The StrikLenz mark now sits beside the My Positions page heading.",
    ],
    admin: [],
  },
  {
    version: "25.25",
    date: "2026-12-02",
    user: [
      "Opening past events balances the upcoming and past lists, with separate record counts.",
    ],
    admin: [],
  },
  {
    version: "25.24",
    date: "2026-12-02",
    user: [
      "Timeframe buttons keep readable labels and wrap cleanly when the side panel is open.",
    ],
    admin: [],
  },
  {
    version: "25.23",
    date: "2026-12-02",
    user: [
      "Expanded past events and holidays now have their own scroll area, separate from upcoming events.",
    ],
    admin: [],
  },
  {
    version: "25.22",
    date: "2026-12-02",
    user: [
      "Desktop timeframe choices now show full minute labels, and hovering no longer hides a pill beneath the chart.",
    ],
    admin: [],
  },
  {
    version: "25.21",
    date: "2026-12-02",
    user: [
      "Economic events and NSE holidays now scroll within their list on desktop and phones.",
    ],
    admin: [],
  },
  {
    version: "25.20",
    date: "2026-12-02",
    user: [
      "Mobile quote cards remain readable when all three core indices are enabled.",
    ],
    admin: [],
  },
  {
    version: "25.19",
    date: "2026-12-02",
    user: [
      "The paired mobile quote now labels GIFT NIFTY by its full name.",
    ],
    admin: [],
  },
  {
    version: "25.18",
    date: "2026-12-02",
    user: [
      "Scrolling in the Events directory now reaches past events and holidays after they are expanded.",
    ],
    admin: [
      "The Events list scroll region sizes to its available grid row without changing its ordering or filters.",
    ],
  },
  {
    version: "25.17",
    date: "2026-12-02",
    user: [
      "Call and Put OI change values stay on separate rows with clearer labels and less crowded percentages.",
      "Open Interest now follows the same configured ATM distance guides as OI Change.",
    ],
    admin: [
      "The existing ATM-guide toggle and interval setting are shared; no new setting or OI calculation was added.",
    ],
  },
  {
    version: "25.16",
    date: "2026-12-02",
    user: [
      "The OI Change title mark is slightly larger on phones and now matches other dashboard page titles.",
    ],
    admin: [],
  },
  {
    version: "25.15",
    date: "2026-12-02",
    user: [
      "Selecting a phone timeframe no longer leaves the chosen tile obscured beneath the sticky bias strip.",
    ],
    admin: [
      "Desktop timeframe scrolling and OI calculations are unchanged.",
    ],
  },
  {
    version: "25.14",
    date: "2026-12-02",
    user: [
      "Minute timeframe buttons now use compact labels such as Last 1m; the 1 Hr and 3 Hrs labels stay as they were.",
    ],
    admin: [
      "The 2 Hrs choice remains available on wider screens and hidden on phones.",
    ],
  },
  {
    version: "25.13",
    date: "2026-12-02",
    user: [
      "Phone timeframe controls show three choices per row, with the two-hour option kept for wider screens.",
    ],
    admin: [
      "All existing timeframe values and OI calculations remain unchanged.",
    ],
  },
  {
    version: "25.12",
    date: "2026-12-02",
    user: [
      "Phone OI Change shows Call and Put totals on separate, easier-to-scan rows. Timeframe choices now use full labels in a roomier two-column layout.",
    ],
    admin: [
      "OI values, calculation windows, and timeframe options are unchanged; this update only adjusts presentation.",
    ],
  },
  {
    version: "25.11",
    date: "2026-12-02",
    user: [
      "The phone tab dock is more translucent, curves only at the hidden-page end, and reaches the screen edge. The StrikLenz mark is back beside OI Change.",
    ],
    admin: [
      "Dashboard tabs and controls retain their existing selection, restore, and scroll behavior.",
    ],
  },
  {
    version: "25.10",
    date: "2026-12-02",
    user: [
      "The phone hidden-page and Events controls now share a rounded translucent dock, with the next dashboard tab peeking through underneath.",
    ],
    admin: [
      "The tab strip remains horizontally scrollable and its pages remain selectable; no dashboard data behavior changed.",
    ],
  },
  {
    version: "25.09",
    date: "2026-12-02",
    user: [
      "The phone Events control now uses a down/up arrow and the sticky dashboard bar is subtly translucent.",
      "GIFT NIFTY now shows a green live dot during its session and a muted dot outside it.",
      "GIFT's quote typography now matches NIFTY and SENSEX. The phone OI Change header is clearer, Call/Put changes stack, and Show OI has a compact control.",
      "Position P&L popovers stay within the chart near edge strikes.",
    ],
    admin: [
      "GIFT status uses the existing server-reported session flag. Position P&L values and OI calculations are unchanged.",
    ],
  },
  {
    version: "25.08",
    date: "2026-12-02",
    user: [
      "OI-change summaries now show muted Call/Put labels, colored values, and visible percentage changes like the reference image.",
      "Removed the Events arrow and made the phone page-restore and Events controls slightly translucent.",
    ],
    admin: [
      "OI calculations and data sources are unchanged; the phone tabs and Events controls retain their existing behavior.",
    ],
  },
  {
    version: "25.07",
    date: "2026-12-02",
    user: [
      "The phone OI title, GEX guide, and Show OI switch now fit on one compact row; every enabled index shows its daily point move while scrolling.",
      "Updated the restore-pages and Events controls with smaller, clearer panel and expand icons.",
    ],
    admin: [
      "The phone rail continues to use existing quote data; no OI calculations, polling, or desktop behavior changed.",
    ],
  },
  {
    version: "25.06",
    date: "2026-12-02",
    user: [
      "OI change values now use the familiar Call/Put colors with black labels; phone timeframes use shorter labels. GIFT NIFTY shares NIFTY's phone quote card and disappears from the slim scrolled rail.",
      "Phone index cards keep enabled-index prices visible while scrolling, and the restore-pages and Events controls have clearer styling.",
    ],
    admin: [
      "The phone uses the existing GIFT NIFTY extras feed and continues to remove its paired quote whenever NIFTY is disabled; OI calculations and quote sources are unchanged.",
    ],
  },
  {
    version: "25.05",
    date: "2026-12-02",
    user: [
      "Call and Put OI changes now appear both beside the chart controls and in the lower summary; the phone chart header is simpler.",
    ],
    admin: [
      "Market Intel insight tiles use compact label/value rows above the OI refresh status; the OI chart waits for a measured size before first render. OI values and calculations are unchanged.",
    ],
  },
  {
    version: "25.04",
    date: "2026-12-02",
    user: [
      "Call and Put OI Change totals now sit beside Replay and Pulled status, and timeframe choices fit one desktop row.",
    ],
    admin: [
      "Admin Market Intel tiles use less space on phones; OI measurements and calculations are unchanged.",
    ],
  },
  {
    version: "25.03",
    date: "2026-12-02",
    user: [
      "Tapping or clicking an OI-chart position marker keeps its P&L visible until you close it or tap elsewhere.",
    ],
    admin: [
      "Marker hover and keyboard-focus behavior remain supported; OI and broker-position calculations are unchanged.",
    ],
  },
  {
    version: "25.02",
    date: "2026-12-02",
    user: [
      "Hovering, tapping/clicking, or keyboard-focusing an open-position marker on the OI chart shows its broker-reported unrealised P&L.",
    ],
    admin: [
      "The marker tooltip refreshes from the current Positions book; OI and broker-position calculations are unchanged.",
    ],
  },
  {
    version: "25.01",
    date: "2026-12-02",
    user: [
      "Publisher OI quotes now run independently of Order Execution queue waits and cooldowns.",
    ],
    admin: [
      "OI uses its publisher Kite client directly; Order Execution keeps its own paced request queue and 429 cooldown.",
    ],
  },
  {
    version: "25.00",
    date: "2026-12-02",
    user: [
      "Hidden Market Intel, Global Markets/ADRs, and Alerts pages are no longer accessible through direct API calls; Straddle streaming now follows sign-in and page visibility.",
    ],
    admin: [
      "Straddle WebSocket access now requires a valid session and role-specific page visibility. Browser credentials use a dedicated WebSocket subprotocol rather than a URL query parameter.",
    ],
  },
  {
    version: "24.78",
    date: "2026-12-02",
    user: [
      "Order Execution remains focused on account-level Kill Switch and Auto RM; CAS is no longer listed as an active product surface.",
    ],
    admin: [
      "Agent and product guidance now marks CAS as frozen and keeps Kill Switch/Auto RM as separate active features; no runtime behavior changed.",
    ],
  },
  {
    version: "24.77",
    date: "2026-12-02",
    user: [
      "Guest CAS views no longer expose Admin Auto Trade activity or broker order/fill details.",
    ],
    admin: [
      "Guest /cas/status responses omit Admin Auto Trade state/configuration and broker fill/order details; Admin responses and CAS controls are unchanged.",
    ],
  },
  {
    version: "24.76",
    date: "2026-12-02",
    user: [
      "OI Change now distinguishes a missing baseline during warm-up from a temporary failure reading historical snapshots.",
    ],
    admin: [
      "The /oi/{index}/change API marks baseline history read failures while preserving the current OI chain; no OI delta is inferred without a readable baseline.",
    ],
  },
  {
    version: "24.75",
    date: "2026-12-02",
    user: [
      "The Alerts inbox now shows all server-approved index alerts by default and tells you when it cannot refresh.",
    ],
    admin: [
      "Alert-store read failures return HTTP 503 instead of an empty success; the dashboard surfaces automatic refresh failures and continues polling.",
    ],
  },
  {
    version: "24.74",
    date: "2026-12-01",
    user: [
      "The Overnight Gap Brief now recognizes session OI for enabled indices even when a disabled index has no snapshot.",
    ],
    admin: [
      "Overnight OI evidence requests follow Dashboard enabled indices; missing data for disabled indices no longer invalidates the enabled-index evidence check.",
    ],
  },
  {
    version: "24.73",
    date: "2026-12-01",
    user: [
      "Trade Journal summary dates now follow the month selected in the calendar, including year-heatmap month picks.",
    ],
    admin: [
      "Changing the viewed month refreshes period totals for that month; the current month ends at today's IST date, while completed months use the full month.",
    ],
  },
  {
    version: "24.72",
    date: "2026-12-01",
    user: [
      "The Next Holiday tile now fits its long-weekend label inline with the holiday name, keeping the tile compact.",
    ],
    admin: [
      "The full “Long weekend · extra theta” hint remains available in the tile tooltip; holiday data and calendar behavior are unchanged.",
    ],
  },
  {
    version: "24.71",
    date: "2026-12-01",
    user: [
      "Kite quote reads are paced together to reduce avoidable rate-limit responses.",
    ],
    admin: [
      "Publisher and Order Execution quote reads share per-API-key pacing, compatible requests can be batched, and a 429 does not trigger an immediate token fallback retry.",
    ],
  },
  {
    version: "24.70",
    date: "2026-12-01",
    user: [
      "Auto RM now gives each protective-stop submission a fresh broker tag, so retries cannot mistake an older stop for the new order.",
      "Verified short-cycle stop pricing remains isolated when a position is closed and reopened.",
    ],
    admin: [
      "Per-submission tags make HTTP 429 order-book checks idempotent while a contract-scoped prefix keeps active stops recoverable from broker orders.",
    ],
  },
  {
    version: "24.69",
    date: "2026-12-01",
    user: [
      "Auto RM's position-adjustment workflow now has a broader multi-step fake-broker regression matrix; live trading behavior is unchanged.",
      "Verified short-cycle stop pricing remains isolated when a position is closed and reopened.",
    ],
    admin: [
      "Nine runtime scenarios reconcile staged partial fills, repeated scale-ins, reductions through near-flat, full closure, smaller/same/larger reopen quantities, another partial add, and a subsequent reduction. Each stage checks stop basis and net-short quantity.",
    ],
  },
  {
    version: "24.68",
    date: "2026-12-01",
    user: [
      "Auto RM continues to use verified new short-cycle fills when an option position is closed and reopened.",
      "Trade-adjustment and risk-protection scenarios now have broader isolated regression coverage; live trading behavior is unchanged.",
    ],
    admin: [
      "Fake-broker tests cover reversals through flat, partial close/reopen quantities, stop-multiplier extremes, broker-confirmed stop sizing, and varying utilized-margin values without live Kite requests.",
    ],
  },
  {
    version: "24.67",
    date: "2026-12-01",
    user: [
      "Auto RM now bases a protective stop on the new short cycle when an option position is closed and reopened in the same contract.",
      "If broker fill history is incomplete or ambiguous, Auto RM flags the position for review rather than changing its stop.",
    ],
    admin: [
      "The runtime reconciles exact-contract Kite order fills against trades, replays a verified flat/reopen boundary, and records the cycle VWAP and ID. Ordinary scale-ins without a verified flat still use Kite's net average; mismatched VWAP is visible as DEGRADED.",
    ],
  },
  {
    version: "24.66",
    date: "2026-12-01",
    user: [
      "When Kite rate-limits Order Execution requests, the queue verifies orders against the broker before retrying to help avoid duplicates.",
      "Auto RM protective stops are kept separate from Kill Switch actions, and broker-accepted stops awaiting confirmation are shown as pending rather than protected.",
    ],
    admin: [
      "MongoDB-backed per-API-key pacing coordinates Order Execution workers and today's audit reads; WebSocket order bursts share one broker snapshot. HTTP 429 cooldown grows from 30 to 120 seconds. Explicitly rejected placements get at most three attempts after order-book verification; ambiguous acknowledgements are never blindly retried.",
    ],
  },
  {
    version: "24.65",
    date: "2026-11-30",
    user: [
      "The OI change-alert threshold now sits beside the last-pulled time instead of taking a separate row.",
    ],
    admin: [
      "The compact paired controls remain available at phone widths; the threshold value and alert behavior are unchanged.",
    ],
  },
  {
    version: "24.64",
    date: "2026-11-30",
    user: [
      "The OI Change timeframe slider and buttons now appear above the comparison summary, as in the earlier desk layout.",
    ],
    admin: [
      "Timeframe controls and summary are grouped in one tested component; data selection and OI calculations are unchanged.",
    ],
  },
  {
    version: "24.63",
    date: "2026-11-30",
    user: [
      "Restored the full OI Change summary: date and PCR chips, last-pull CE/PE changes, selected-window Call/Put totals, and prices at both comparison snapshots.",
      "Partial history remains clearly marked approximate, with percentage-of-starting-OI context retained.",
    ],
    admin: [
      "The presentation reuses the existing snapshots and summary calculations; no market-data or lookback behavior changed.",
    ],
  },
  {
    version: "24.62",
    date: "2026-11-30",
    user: [
      "The OI Change view again shows summed Call and Put OI changes with their percentage of starting OI.",
      "Partial history is marked approximate; the view explains when it is still waiting for a comparison snapshot.",
    ],
    admin: [
      "The readout reuses the existing visible-strike OI summary and does not change snapshot selection, lookback, or OI calculations.",
    ],
  },
  {
    version: "24.61",
    date: "2026-11-30",
    user: [
      "Admin Error Log records can now expand sanitized technical details when deeper troubleshooting is needed.",
    ],
    admin: [
      "Persisted redacted tracebacks are displayed only on demand; ordinary log rows remain compact.",
    ],
  },
  {
    version: "24.60",
    date: "2026-11-30",
    user: [
      "The Error Log now distinguishes a temporary Admin-session outage from an unavailable error database and offers a safe retry.",
    ],
    admin: [
      "A 503 from Admin session validation occurs before the error-log route reads Mongo; cleanup controls stay disabled until a successful log read.",
    ],
  },
  {
    version: "24.59",
    date: "2026-11-30",
    user: [
      "Removed the duplicate OI last-pulled and refresh-status row from the OI Change view.",
    ],
    admin: [
      "A single shared footer now serves both OI Change and Open Interest, avoiding duplicate market freshness indicators.",
    ],
  },
  {
    version: "24.58",
    date: "2026-11-30",
    user: [
      "Fictional walkthrough OI alerts now stay in-app and cannot play live alert sounds or send push notifications.",
    ],
    admin: [
      "Added required CI checks for full backend/frontend tests, frontend lint, and production build; stabilized date- and session-dependent regression tests.",
    ],
  },
  {
    version: "24.57",
    date: "2026-11-30",
    user: [
      "Admin Upload shows the saved constituent row count and original upload date beside the reuse button.",
    ],
    admin: [
      "The summary comes from the existing upload metadata; confirmation remains freshness-only and does not alter constituent rows or the original upload timestamp.",
    ],
  },
  {
    version: "24.56",
    date: "2026-11-30",
    user: [
      "Admin Upload can confirm saved Nifty 50, Bank Nifty, and Sensex constituents as current without uploading a file when the rows have not changed.",
    ],
    admin: [
      "Confirmation refreshes only the freshness metadata; stored constituent rows and the original upload timestamp remain unchanged.",
    ],
  },
  {
    version: "24.55",
    date: "2026-11-27",
    user: [
      "Auto RM and Kill Switch activity now focuses on the current IST day, and the Admin execution audit can review a selected date.",
      "Daily audit summaries are disposable while broker-action and active-protection records remain retained for safety.",
    ],
    admin: [
      "Execution audit queries are date-scoped in IST; daily attempt summaries are cleaned up without deleting canonical idempotency events or active protection mappings.",
    ],
  },
  {
    version: "24.54",
    date: "2026-11-27",
    user: [
      "The Events screen stays fixed while the monthly calendar and economic-events directory scroll independently.",
      "Past event records remain accessible without moving or resizing the dashboard.",
    ],
    admin: [
      "Calendar and event-directory scrolling stays within their panels; the dashboard viewport remains fixed.",
    ],
  },
  {
    version: "24.53",
    date: "2026-11-27",
    user: [
      "Confirmed Nifty 50, Bank Nifty, and Sensex constituents stay active until a successful replacement upload.",
      "NSE holidays can be refreshed from the official source, with manual CSV/XLSX upload retained as a fallback.",
    ],
    admin: [
      "Constituent replacement remains validation-gated; the holiday refresh validates the complete response, replaces only the fetched year, and is registered for API monitoring.",
    ],
  },
  {
    version: "24.52",
    date: "2026-11-25",
    user: [
      "Overnight Hold can analyze the latest stored OI session after market close instead of reporting OI as unavailable.",
    ],
    admin: [
      "The brief reads the existing /oi/{index}/change endpoint after polling closes; no Kite calls or polling changes were added.",
    ],
  },
  {
    version: "24.51",
    date: "2026-11-25",
    user: [
      "OI Change chart controls use less space on phones, with smaller labels and a compact GEX button.",
    ],
    admin: [
      "The control layout is responsive-only; desktop sizing and all chart actions and data behavior are unchanged.",
    ],
  },
  {
    version: "24.50",
    date: "2026-11-25",
    user: [
      "The Admin Error log now shows clear loading and retry states and explains connection or timeout failures.",
      "Opening a filtered Error log loads once; if its source is no longer available, the log safely falls back to all sources.",
    ],
    admin: [
      "Added Mongo indexes for newest-first error listing and source-filtered listing. Error and mark-seen requests now use the shared 20-second timeout.",
    ],
  },
  {
    version: "24.49",
    date: "2026-11-25",
    user: [
      "Auto RM and Kill Switch settings are easier to scan, with technical status tucked away until needed.",
      "Mode and core settings stay up front; optional rules and activity remain available without competing with the main controls.",
    ],
    admin: [
      "The account-level settings layout changed only presentation. Settings, confirmations, broker reconciliation, Admin/server safety gates, and execution behavior are unchanged.",
    ],
  },
  {
    version: "24.48",
    date: "2026-11-25",
    user: [
      "The overnight carry panel keeps its text fully opaque while retaining the configured background translucency.",
      "Long AI guidance now scrolls with the panel rather than in a nested scroll area.",
    ],
    admin: [
      "The shared floating-popup behavior is unchanged; the carry-panel surface handles its own alpha to keep content readable.",
    ],
  },
  {
    version: "24.47",
    date: "2026-11-25",
    user: [
      "Removed the ATM, PCR, and strike-count summary from the OI Change header.",
      "Restored the alert bell and percentage below the header, and the last-pulled time beside the chart title controls.",
    ],
    admin: [
      "Only OI Change chart chrome changed; the selected strike window, alert threshold, and market-data behavior are unchanged.",
    ],
  },
  {
    version: "24.46",
    date: "2026-11-25",
    user: [
      "The execution audit now opens in the current tab so your existing Admin session stays available.",
    ],
    admin: [
      "Admin authentication remains tab-scoped; no session token is copied or persisted across tabs.",
    ],
  },
  {
    version: "24.45",
    date: "2026-11-25",
    user: [
      "OI Change percentage labels now sit closer to the plot, reducing unused space above the chart.",
      "ATM, PCR, and visible strike-range details now share the header line beside Replay Change.",
    ],
    admin: [
      "Chart spacing and summary placement changed only in the UI; OI values, filters, and strike-range calculations are unchanged.",
    ],
  },
  {
    version: "24.44",
    date: "2026-11-25",
    user: [
      "Kill Switch and Auto RM settings are grouped into core settings and optional rules, with quick links to move between sections.",
    ],
    admin: [
      "Admin Order Execution policy has quick navigation for access, defaults, and Live readiness; all existing controls and safety gates are unchanged.",
    ],
  },
  {
    version: "24.43",
    date: "2026-11-25",
    user: [
      "Auto RM now lets you choose individual or all manually paused positions in a dedicated Resume protection window.",
      "Each resume request shows its own result, and the window reminds you to verify the broker stop before relying on protection.",
    ],
    admin: [
      "Batch resume keeps account ownership checks and the explicit confirmation requirement; the API returns per-position outcomes and refreshes the runtime once per batch.",
    ],
  },
  {
    version: "24.42",
    date: "2026-11-25",
    user: [
      "ATM distance percentage labels now share one horizontal line above the OI Change chart.",
    ],
    admin: [
      "The label baseline is consistent on phone and desktop layouts.",
    ],
  },
  {
    version: "24.41",
    date: "2026-11-25",
    user: [
      "ATM distance guides now span the visible strikes, with percentage labels above the OI Change plot instead of over chart data.",
    ],
    admin: [
      "The interval caption was removed; the final guide at each chart edge snaps to the nearest visible strike.",
    ],
  },
  {
    version: "24.40",
    date: "2026-11-25",
    user: [
      "The OI Change chart can show signed dotted distance guides from ATM, with a default 0.5% interval and compact labels on phones.",
    ],
    admin: [
      "Chart signals settings now include a shared Admin toggle and interval control for ATM distance guides; targets snap to visible strikes and are omitted outside the displayed range.",
    ],
  },
  {
    version: "24.39",
    date: "2026-11-25",
    user: [
      "Kill Switch now reconciles a square-off order that appears in Kite after an ambiguous acknowledgement instead of remaining stuck.",
    ],
    admin: [
      "ACTION_UNKNOWN events re-enter the guarded reconciliation path; a missing broker order still blocks duplicate submission.",
    ],
  },
  {
    version: "24.38",
    date: "2026-11-25",
    user: [
      "The Admin execution audit is easier to scan and search; timestamps now show 12-hour IST with AM/PM.",
      "An open audit page refreshes to the new day's records at IST midnight.",
    ],
    admin: [
      "Prior-day daily attempt summaries are deleted at startup and IST midnight; canonical action-idempotency events and active protection mappings are retained for safety.",
      "Naive Mongo BSON datetimes are normalized as UTC before API serialization, without changing broker-local timestamp strings.",
    ],
  },
  {
    version: "24.37",
    date: "2026-11-25",
    user: [
      "Post-login Terms verification now uses the usual branded loading screen instead of a separate checking message.",
    ],
    admin: [
      "The authenticated Terms status response supplies both current content and acceptance state, avoiding a redundant sequential fetch while preserving fail-closed verification.",
    ],
  },
  {
    version: "24.36",
    date: "2026-11-25",
    user: [
      "Auto RM now recognizes valid Kite index-option rows when the documented instrument name field is blank.",
    ],
    admin: [
      "Blank-name rows are matched by the configured index prefix only after exchange and segment validation; contract details remain sourced from Kite metadata.",
      "Added a fake-Kite SENSEX end-to-end test for the submitted protective stop and broker-history confirmation.",
    ],
  },
  {
    version: "24.35",
    date: "2026-11-25",
    user: [
      "Auto RM can now recognize SENSEX option contracts from Kite metadata instead of incorrectly reporting them as unresolved.",
    ],
    admin: [
      "The live desk index configuration now includes Kite exchange identifiers required by Auto RM's strict contract validator.",
    ],
  },
  {
    version: "24.34",
    date: "2026-11-25",
    user: [
      "The Admin execution audit now shows Kill Switch checks, Auto RM reconciliation outcomes, sanitized errors, and repeat counts.",
      "A temporary Admin session-store outage is explained as an unavailable service with a retry action, not an invalid password.",
    ],
    admin: [
      "Runtime check results are aggregated per account, feature, order/position, and IST day in the existing execution events collection; broker order evidence remains separate.",
      "Admin session lookup logs now distinguish a two-second timeout from database exceptions and redact Mongo URIs and credential-like values.",
    ],
  },
  {
    version: "24.33",
    date: "2026-11-25",
    user: [
      "Kill Switch and Auto RM toggles no longer wait for a redundant full status refresh after saving.",
      "Both protection statuses now load from one shared runtime-state read.",
    ],
    admin: [
      "The toggle PUT response supplies the updated feature state; runtime owner synchronization remains awaited before acknowledging a change.",
      "Order Execution status loads authentication identity alongside global policy and shares the broker/runtime document across features.",
    ],
  },
  {
    version: "24.32",
    date: "2026-11-25",
    user: [
      "Disabled indices no longer remain visible on dashboard ticker strips.",
      "Kill Switch and Auto RM settings open without waiting for activity history or positions to load.",
    ],
    admin: [
      "Index Management now reports the active tracker setting instead of a potentially stale registry flag; stale Admin sessions are refreshed after protected-route 401s.",
      "Cache the shared instrument map between reconciliations while retaining account-scoped missing-contract refresh.",
    ],
  },
  {
    version: "24.31",
    date: "2026-11-25",
    user: [
      "Kill Switch and Auto RM settings no longer flash back to a loading screen during live status updates.",
      "Auto RM refreshes missing option metadata from the connected account's Kite session before leaving an eligible position unresolved.",
    ],
    admin: [
      "Stream updates refresh only status and relevant history/positions; initial settings-load failures now show a retry action.",
      "Missing contracts are refreshed per account and exchange with a six-hour cache; unresolved metadata still results in DEGRADED and no protection order.",
    ],
  },
  {
    version: "24.30",
    date: "2026-11-25",
    user: [
      "Kill Switch now stays visibly degraded when an order-specific check fails instead of appearing ACTIVE after general reconciliation.",
    ],
    admin: [
      "Preserve per-order quote/configuration failures through final status calculation and clear the error only after a successful retry.",
    ],
  },
  {
    version: "24.29",
    date: "2026-11-25",
    user: [
      "Twelve Data quote polling now stops before the app's daily credit budget is exhausted.",
      "Admin poll and connection checks explain when the shared daily budget has been reached.",
    ],
    admin: [
      "ADR, Global Markets, discovery, and connection checks share a persisted 700-credit UTC-day budget, reserving 100 Free-plan credits for other account use.",
    ],
  },
  {
    version: "24.28",
    date: "2026-11-24",
    user: [
      "Disabled Kill Switch and Auto RM protections no longer show stale broker `ValueError` messages.",
      "A broker/configuration failure now provides a reconnect-and-verify Kite account message instead.",
    ],
    admin: [
      "The execution API normalizes legacy exception labels and suppresses stale feature/broker errors when protection is disabled.",
      "Frontend rendering also normalizes late or cached raw exception labels.",
    ],
  },
  {
    version: "24.27",
    date: "2026-11-24",
    user: [
      "Kill Switch and Auto RM now explain broker/configuration failures instead of showing the raw `ValueError` label.",
    ],
    admin: [
      "Runtime status messages remain safe and actionable; the full exception traceback is still written to server logs for diagnosis.",
    ],
  },
  {
    version: "24.26",
    date: "2026-11-24",
    user: [
      "The public maintenance screen no longer shows a protected-history error while loading its NIFTY preview.",
      "Its initial NIFTY snapshot now comes from the same sanitized public preview used by login.",
    ],
    admin: [
      "Maintenance UI now uses `/public/login-preview/oi`; the protected `/history/NIFTY` endpoint is no longer requested from the public screen.",
      "Regression coverage verifies the public request shape and confirms the protected history route is not called.",
    ],
  },
  {
    version: "24.25",
    date: "2026-11-24",
    user: [
      "Admin Settings now shows a retryable error instead of loading default values during a database outage.",
      "A save will not proceed until the saved configuration can be loaded, protecting existing provider credentials and settings.",
    ],
    admin: [
      "Admin platform-config reads use a bounded, strict Mongo lookup; unavailable reads/writes return HTTP 503 and log only the failure type.",
      "Regression tests verify config outages do not attempt writes and valid settings still save and reload.",
    ],
  },
  {
    version: "24.24",
    date: "2026-11-24",
    user: [
      "A brief Admin authentication-service interruption no longer switches the dashboard to Public view or signs you out.",
      "Admin Settings now reports temporary authentication outages as retryable instead of incorrectly saying the page is Admin-only.",
    ],
    admin: [
      "Admin-session database failures return 503 without clearing the browser session token; invalid or expired sessions remain 401.",
      "Auth state consumers keep the last verified role when the backend explicitly reports that authentication is unavailable.",
    ],
  },
  {
    version: "24.23",
    date: "2026-11-24",
    user: [
      "Admin Kill Switch and Auto RM controls now follow the Admin availability switches even when Public rollout is off.",
    ],
    admin: [
      "Order Execution status now evaluates feature and Live readiness from the authenticated role, not the opaque account-scoped owner key.",
    ],
  },
  {
    version: "24.22",
    date: "2026-11-24",
    user: [
      "Admin can now see whether Kill Switch / Auto RM controls are hidden by policy or unavailable because the status API failed, with a retry for the latter.",
      "Order Execution defaults are applied by the app; no separate Mongo seed script is needed.",
    ],
    admin: [
      "Added dashboard diagnostics for unavailable Admin execution features and documented platform-policy versus per-account settings persistence.",
    ],
  },
  {
    version: "24.21",
    date: "2026-11-24",
    user: [
      "If a server deployment temporarily interrupts Terms verification, the page now explains what is happening and retries automatically.",
      "The desk remains protected until the current Terms are confirmed; you can also retry manually without signing in again.",
    ],
    admin: [
      "Terms verification retries transient network/server failures with bounded backoff and continues to block entry until the current revision is verified.",
    ],
  },
  {
    version: "24.20",
    date: "2026-11-24",
    user: [
      "On phones, Events opens to the scrollable economic events and NSE holidays list instead of a compressed monthly calendar.",
      "The month calendar and selected-day details remain available on tablets and desktop.",
    ],
    admin: [
      "Phone Events browsing is list-first, with event/holiday filters and the past-record disclosure kept in the scrollable directory.",
    ],
  },
  {
    version: "24.19",
    date: "2026-11-24",
    user: [
      "Kill Switch and Auto RM dialogs now fit phone screens and remain vertically scrollable; Admin tools are easier to use on phones and tablets.",
      "The execution audit keeps its full order and trade evidence in readable cards on tablets, and the Admin audit shortcut is available in tablet tools.",
    ],
    admin: [
      "Admin tools are viewport-bounded with larger tap targets. Audit cards include broker tags, raw Kite status, and trade-fill evidence.",
    ],
  },
  {
    version: "24.18",
    date: "2026-11-24",
    user: [
      "Admin can review a read-only daily Kill Switch and Auto RM audit with broker order status, filled quantity, and pending quantity.",
      "Ambiguous or missing broker matches remain explicitly unconfirmed instead of being presented as rejected.",
    ],
    admin: [
      "The daily audit joins existing account-scoped execution records with the current-day Kite orderbook and trade book; it adds no audit-specific database writes.",
      "The view is Admin-only and does not expose member or guest execution records.",
    ],
  },
  {
    version: "24.17",
    date: "2026-11-24",
    user: [
      "Admin API Configuration now includes the app's runtime Google Sign-In, Razorpay, Telegram, broker, and Desk AI provider endpoints.",
    ],
    admin: [
      "Corrected the inventory for runtime-assembled integrations and Kite SDK routes, separated telemetry by HTTP method, and ensured Telegram bot tokens are never exposed in endpoint paths.",
      "Clarified that this page inventories outbound provider APIs; internal app routes, browser redirects, and WebSocket frames are outside its scope.",
    ],
  },
  {
    version: "24.16",
    date: "2026-11-24",
    user: [
      "Order Execution now shows Kite WebSocket connectivity separately from broker reconciliation health, including the last successful reconciliation time.",
      "Live remains unavailable until Admin records approved-account operational verification; account defaults remain OFF and Monitor-only.",
    ],
    admin: [
      "Added an operator-readiness gate for credential, whitelist, postback, and reconnect checks, plus staged Admin-first / selective-Public rollout guidance.",
      "Fault-injection tests uncovered and fixed duplicate Kill Switch square-off retries after ambiguous acknowledgements and Auto RM selecting a replaced, cancelled stop over its active replacement.",
    ],
  },
  {
    version: "24.15",
    date: "2026-11-24",
    user: [
      "Order Execution's automated test suite now simulates broker connection, Live Kill Switch actions, Auto RM stops, monitor-only mode, and reconnection without sending real orders.",
      "Failed broker reconciliation now reports a degraded state instead of appearing stuck in progress.",
    ],
    admin: [
      "Added reusable fake Kite/KiteTicker end-to-end fixtures and coverage for live gating, order idempotency, stream recovery, and broker read failures.",
    ],
  },
  {
    version: "24.14",
    date: "2026-11-24",
    user: [
      "Past events and holidays stays visible below the Browse list, even while you scroll upcoming records.",
      "When expanded, past records appear inside the same scrollable list.",
    ],
    admin: [
      "The past-record disclosure is fixed outside the scroll viewport while its expanded content remains within it.",
    ],
  },
  {
    version: "24.13",
    date: "2026-11-24",
    user: [
      "Holiday and Special markers now stack in narrow calendar tiles, so neither is clipped on dates such as November 8.",
    ],
    admin: [
      "Calendar status tags now use a consistent stacked layout to prevent responsive overflow.",
    ],
  },
  {
    version: "24.12",
    date: "2026-11-24",
    user: [
      "The Events calendar has a clearer month header, event and holiday counts, larger date numbers, and more readable date markers.",
      "Use the Today button to return to the current month and date.",
    ],
    admin: [
      "Improved calendar hierarchy and responsive scanning while preserving event impact colors, holiday indicators, and in-panel scrolling.",
    ],
  },
  {
    version: "24.11",
    date: "2026-11-24",
    user: [
      "Calendar dates now show a Holiday and/or Event marker in the top-right corner, including dates with both.",
      "The Browse list has a bounded height and scrolls inside its panel.",
    ],
    admin: [
      "The Events calendar marks holiday and economic-event dates directly and keeps directory scrolling within the viewport.",
    ],
  },
  {
    version: "24.10",
    date: "2026-11-24",
    user: [
      "The Events calendar now fits the available screen height without clipping event names. The selected date's complete details stay above Browse.",
      "Only the Browse economic events and NSE holidays list scrolls; selected event cards are easier to read on narrow screens.",
    ],
    admin: [
      "The Events tab fills its dashboard panel, while calendar cells scale with viewport height and the directory owns the scroll area.",
    ],
  },
  {
    version: "24.09",
    date: "2026-11-24",
    user: [
      "The Events tab now keeps the selected date above the Browse panel and scrolls the event list inside that panel instead of scrolling the whole dashboard page.",
      "Removed the duplicate broker-account badge from the Order Execution header.",
    ],
    admin: [
      "The Events directory uses the remaining dashboard height for its internally scrollable records while calendar and selected-date details stay visible.",
    ],
  },
  {
    version: "24.08",
    date: "2026-11-24",
    user: [
      "The Order Execution header now shows your broker account ID and keeps each feature's next step behind a compact info icon.",
      "Kill Switch and Auto RM guidance is specific to that feature's account status and behavior.",
    ],
    admin: [
      "The authenticated status API returns only the broker account ID resolved for the current caller.",
    ],
  },
  {
    version: "24.07",
    date: "2026-11-24",
    user: [
      "The Events directory no longer has its own scrollbar; upcoming records remain visible while past history is tucked under an expandable section.",
      "Calendar tiles are more compact on phones. NSE holidays are yellow, and today's date has a filled blue highlight.",
    ],
    admin: [
      "The event directory now keeps historical records in a keyboard-accessible collapsed section and uses responsive page flow instead of a nested scrolling list.",
    ],
  },
  {
    version: "24.06",
    date: "2026-11-24",
    user: [
      "Order Execution now shows the last broker reconciliation and warns when account monitoring is stale.",
      "Fictional previews explain partial-fill handling, manual stop cancellation, and end-of-day boundaries without sending broker orders.",
    ],
    admin: [
      "A server-enforced Public rollout switch can expose all current execution features at once; per-feature controls remain available for selective rollout.",
      "The platform Live circuit breaker blocks new Live actions but does not cancel broker orders already placed. Existing Public access is preserved when older policies are upgraded.",
    ],
  },
  {
    version: "24.05",
    date: "2026-11-24",
    user: [
      "Order Execution now shows the next setup action and provides fictional Kill Switch and Auto RM previews without sending broker orders.",
      "Auto RM shows pending SELL quantity separately from confirmed short positions, and displays each protective stop's price and broker order ID.",
      "If you cancel a protective stop manually, Auto RM pauses that position until you explicitly resume it; scale-ins use the broker-reconciled average price and quantity.",
    ],
    admin: [
      "Order Execution policy is grouped by access, defaults/limits, and Live readiness, with advanced policy collapsed and sticky Save / Reset defaults controls.",
      "New accounts remain OFF and Monitor-only; resetting policy defaults does not overwrite existing user preferences.",
    ],
  },
  {
    version: "24.04",
    date: "2026-11-24",
    user: [
      "When Admin enables Order Execution for Public, open your account-scoped Kill Switch and Auto RM controls from your profile menu.",
      "Monitor-only and Live modes now explain whether they can place broker orders; Kite IP-whitelist and optional postback setup details are shown in the account dialog.",
      "The login market preview now clearly degrades when no OI snapshot is available, without blocking sign-in.",
    ],
    admin: [
      "Order Execution policy controls load independently of the slower egress-IP lookup, and local-only postback URLs are clearly flagged.",
      "Public execution settings remain scoped to each authenticated user and connected broker account.",
    ],
  },
  {
    version: "23.08",
    date: "2026-11-24",
    user: [
      "The Events calendar and filterable economic-events / NSE-holiday directory now sit side by side on wide screens and stack on phones.",
      "Upcoming events are listed first, followed by recent history.",
      "OI Change shows how many strike rows are actually present in the selected range.",
    ],
    admin: [
      "Calendar records are ordered by upcoming date, then most-recent past date.",
      "The displayed OI Change strike count reflects rows returned by the current snapshot.",
    ],
  },
  {
    version: "23.07",
    date: "2026-11-23",
    user: [
      "Weekend closures, NSE holidays, and special sessions now have distinct colors.",
      "Economic calendar colors now communicate critical, high, medium, and low impact.",
    ],
    admin: [
      "Calendar severity colors use the economic-event impact ranking rather than event category.",
    ],
  },
  {
    version: "23.06",
    date: "2026-11-23",
    user: [
      "See full calendar from the Events tile now restores the Events page if you had hidden it.",
      "The Events calendar now highlights weekends, NSE holidays, and economic events separately, and shows all items for busy dates.",
      "A filterable bottom directory includes past and upcoming economic events and NSE holidays.",
      "Events and Index Risk shortcuts explain when a page is unavailable instead of silently doing nothing.",
    ],
    admin: [
      "Calendar shortcuts restore eligible user-hidden dashboard tabs and respect account page access settings.",
    ],
  },
  {
    version: "23.05",
    date: "2026-11-23",
    user: [
      "The Events calendar now scrolls inside the desk so every week and selected-day detail stays reachable on shorter screens.",
      "The About panel now includes current release notes instead of stopping at an older release.",
    ],
    admin: [
      "Error Log shows loading and unavailable states explicitly rather than reporting zero stored records before the API responds.",
    ],
  },
  {
    version: "23.04",
    date: "2026-11-23",
    user: [
      "Admin Settings now uses top-level sections for Configuration, Terms & disclosures, and User feedback.",
    ],
    admin: [
      "Only the selected Admin Settings section is shown; the Save action appears only in Configuration.",
    ],
  },
  {
    version: "23.03",
    date: "2026-11-23",
    user: [
      "Market Intel article links are clickable, the Events page has a month calendar, and wider Open Interest strike ranges include the requested strikes.",
    ],
    admin: [
      "Terms headings render safely without interpreting HTML; calendar dates combine NSE holidays with curated economic events.",
    ],
  },
  {
    version: "23.02",
    date: "2026-11-23",
    user: [
      "Feedback is easier to submit with categories, accessible star ratings, and your account email prefilled.",
      "Public legal pages include page-specific sharing and search metadata.",
    ],
    admin: [
      "Admin configuration writes now report persistence failures clearly, and feedback ratings remain private.",
    ],
  },
  {
    version: "23.01",
    date: "2026-11-23",
    user: [
      "The carry brief no longer describes an overnight hold as sized when session OI is incomplete.",
      "Dashboard tabs and mobile navigation have clearer active-page behavior.",
    ],
    admin: [
      "Incomplete enabled-index OI remains unavailable to the overnight sizing summary.",
    ],
  },
  {
    version: "23.00",
    date: "2026-11-23",
    user: [
      "Terms acceptance, updated-Terms notices, private feedback, and monthly expiry handling are more reliable.",
      "Straddle history and Desk AI market context now include every enabled index.",
    ],
    admin: [
      "Terms are editable by Admin; new revisions prompt existing users once without silently changing their recorded acceptance.",
      "Admin feedback inbox and status/reply controls are available in Admin Settings.",
    ],
  },
  {
    version: "21.06",
    date: "2026-10-30",
    user: [
      "Ranked sell candidates and conditional sell-side guidance are restored to the authenticated Admin workspace only.",
      "Guests and paid members continue to receive neutral shared alerts and market-only Desk AI.",
    ],
    admin: [
      "The Admin desk can enable the Sell Candidates page and OI posture card; public page settings cannot enable them.",
      "Admin-only configuration responses expose the recommendation toggle, and the trade-guidance API remains restricted to Admin.",
    ],
  },
  {
    version: "20.81",
    date: "2026-10-29",
    user: [
      "The Admin Journal now shows enabled underlyings and instruments traded in the selected period, with booked P&L attributed to each broker symbol.",
      "Instrument percentages are no longer presented as after-charges when broker charges apply to the whole book.",
      "Index Impact and Index Risk share event loads and show results as soon as the event and constituent data are available.",
    ],
    admin: [
      "Index Impact now fetches event rows, constituents, upload metadata, and auth state concurrently; fuzzy matching uses indexed candidates while preserving match order.",
      "Event responses are briefly cached separately for Admin diagnostics and public event data.",
    ],
  },
  {
    version: "20.80",
    date: "2026-10-29",
    user: [
      "The version number remains visible to everyone; the About and release-details panel is now Admin-only.",
    ],
    admin: [
      "Release details require a server-confirmed Admin session; failed or unavailable auth checks keep the panel closed.",
    ],
  },
  {
    version: "20.37",
    date: "2026-10-15",
    user: [
      "Account settings now keep a private history of subscription changes and provide a direct way to subscribe again after access ends.",
    ],
    admin: [
      "Subscription health now lists individual Basic-blocked accounts and payment states needing review, with direct member management actions.",
    ],
  },
  {
    version: "20.36",
    date: "2026-10-15",
    user: [
      "Cancelling a paid plan or losing paid access returns your account to Basic immediately.",
    ],
    admin: [
      "The subscriptions dashboard now summarizes current plan access and all-time billing events, including members blocked by the Basic-plan setting.",
    ],
  },
  {
    version: "20.10",
    date: "2026-10-14",
    user: [
      "Plan walkthroughs now distinguish OI Change, Open Interest, Strike Table, Build-up, and Straddle, with neutral preview-only market measurements.",
      "Premium's alert-inbox example now demonstrates OI, Market Intel, Global Markets, major-move, and event rows using fictional data.",
    ],
    admin: [
      "Admin-captured Desk AI context and live dashboard behavior remain unchanged.",
    ],
  },
  {
    version: "14.49",
    date: "2026-09-24",
    user: [
      "Configured ADRs remain visible after the US market closes, with CLOSED status and the last successful quote.",
    ],
    admin: [
      "Session gating now applies only to polling; the desk snapshot no longer treats closed configured instruments as missing configuration.",
    ],
  },
  {
    version: "14.48",
    date: "2026-09-24",
    user: [
      "Global Markets and ADR rows now wait for their own venue to open before polling, while closed markets keep their last known quote and show CLOSED.",
      "Version notes now include the current shipped release.",
    ],
    admin: [
      "Session gating is applied per index, FX pair, commodity, crypto instrument, and ADR before provider calls, preventing closed-market rate-limit usage.",
    ],
  },
  {
    version: "14.47",
    date: "2026-09-24",
    user: [
      "Global Markets and ADR polling now share a rolling provider-credit guard, reducing rate-limit interruptions while keeping the last good quote visible.",
    ],
    admin: [
      "Twelve Data requests are coordinated across both feeds instead of relying only on a fixed delay.",
    ],
  },
  {
    version: "14.46",
    date: "2026-09-24",
    user: [
      "ADR Monitor can remain visible and usable independently of the Global Markets feed.",
    ],
    admin: [
      "The Global Markets master switch no longer rewrites dashboard navigation or ADR enablement.",
    ],
  },
  {
    version: "14.45",
    date: "2026-09-24",
    user: [
      "Global Markets and ADR controls now have separate scopes, so switching one does not unexpectedly switch the other.",
    ],
    admin: [
      "Provider and feed settings now preserve failed-save state instead of presenting a false local toggle.",
    ],
  },
  {
    version: "14.44",
    date: "2026-09-24",
    user: [
      "Added restrained live-state visuals for Global Markets, ADRs, positions, Market Memory, and the session timeline.",
    ],
    admin: [
      "New motion respects reduced-motion preferences and does not alter polling, authentication, or trading logic.",
    ],
  },
  {
    version: "11.19",
    date: "2026-09-22",
    user: [
      "Desk panels and the Positions / Market Intelligence surfaces now have clearer layered depth while keeping the same colors.",
    ],
    admin: [
      "Market timing labels the near-ATM glow markers: red S is short and blue L is long.",
    ],
  },
  {
    version: "11.18",
    date: "2026-09-22",
    user: [
      "Positions now show a clean contract name, bold quantity, and a short expiry below. Near-ATM position rings are smaller, and the desk adds quiet depth to Positions and Market Intelligence without changing its colors.",
      "Market Intelligence keeps a freshly pulled overnight story visible on the day it reaches the desk.",
    ],
    admin: [
      "Admin configuration can keep near-ATM position rings visible after the existing Market close, or stop them at that same configured time.",
    ],
  },
  {
    version: "11.17",
    date: "2026-09-22",
    user: [
      "OI Change and Open Interest now label live legs as Long (blue L) and Short (red S). A mark pulses in its colour when its strike is within 1% of ATM. Positions keeps quantity and expiry under the API-backed contract symbol, with a cleaner price and P&L grid.",
    ],
    admin: [
      "The Error log table scrolls horizontally on a phone, so all error fields remain reachable instead of being clipped.",
    ],
  },
  {
    version: "11.16",
    date: "2026-09-18",
    user: [
      "Market Intelligence now flags geopolitical and oil-route shocks more clearly. Admins can refresh configured sources from the desk, and the Overnight, Mkt Intel, and Indicative price cards keep the card you open in front.",
    ],
    admin: [
      "Refresh runs each enabled Market Intelligence source sequentially and prevents duplicate runs. The catalog query adds major geopolitical and oil-market terms without changing admin source settings.",
    ],
  },
  {
    version: "11.15",
    date: "2026-09-18",
    user: [
      "Bought/Sold dots sit on the matching OI candles for the expiry on screen. Switch ±5 / ±25 and they hide or come back with those strikes. Hover (tap on phone) shows lots and P&L.",
    ],
    admin: [
      "Marks follow the live Positions book and the selected expiry. Guests still need Positions public plus their own Kite book.",
    ],
  },
  {
    version: "11.14",
    date: "2026-09-18",
    user: [
      "If you have open options, OI Change and Open Interest show a blue B (bought) or red S (sold) on that strike, above the bar.",
    ],
    admin: [
      "B/S marks come from the live Positions book (same as the Positions page). They follow ATM/strike refreshes. Guests see them only when Positions is public and their Kite book is connected.",
    ],
  },
  {
    version: "11.13",
    date: "2026-09-18",
    user: [
      "Trade journal books the 15:46 IST P&L and then starts the next day. The month window stays large on a computer.",
    ],
    admin: [
      "At 15:46 IST the Positions book is snapshotted into trade_journal and locked. Later Kite prints do not rewrite that date. MCX still locks after commodity close + 5 min.",
    ],
  },
  {
    version: "11.12",
    date: "2026-09-18",
    user: [
      "Trade journal on a computer fills the screen so the month is readable without a tiny window. The error log is taller.",
    ],
    admin: [
      "Journal snapshots keep running after 15:40 and after lock so booked P&L is written to Mongo (open-only 0-book no longer freezes an empty EOD day).",
    ],
  },
  {
    version: "11.11",
    date: "2026-09-18",
    user: [
      "The ADR open/closed clock follows US or German listing hours, so it stays red after that market closes even if a last print is still on screen. The error log window is a bit smaller; long messages wrap.",
    ],
    admin: [
      "Tracked indices is the poll list only. Names Enabled in Index management stay in Admin configuration (alerts, straddle, lot size). Kite lot size fills chart-signal lots on sync/Enable. Error log shows stored count and date range, with delete-from-oldest-days and flush-all.",
    ],
  },
  {
    version: "11.10",
    date: "2026-09-18",
    user: [
      "Header index tiles switch the board on click and show the correct name colours for FINNIFTY and MIDCP. The error log window is larger so messages wrap instead of scrolling sideways.",
    ],
    admin: [
      "Index management Enable/Disable applies without a page refresh. Disabled names drop from Admin alerts, straddle collection, and lot-size fields. GOLD uses Kite GOLD (not GOLDM) and strike step 200. Market Intel retention/min-history can be 0 for a full cleanup.",
    ],
  },
  {
    version: "11.09",
    date: "2026-09-17",
    user: [
      "On the phone, page tabs stay visible after you scroll so you can switch views. NIFTY and SENSEX tiles show Indicative price when it is live. Market news popup keeps one size. Holiday / FII / Events / Impact tiles stay on even if those pages are off.",
    ],
    admin: [
      "Events and Index Risk pages are ticks again. MI ingest skips impact < 50 and near-duplicate headlines; constituent names ≥1% weight are kept. ADR TTM maps to TATAY on OTC. Straddle history is cached and prefetched.",
    ],
  },
  {
    version: "11.08",
    date: "2026-09-17",
    user: [
      "Events (NSE holidays, economic calendar, and index impact) stay on the desk even if Index Risk is turned off. Market Intel shows a real timeout if the news feed is slow — it is stored news, not a Kite dump.",
    ],
    admin: [
      "GET /market-intel queries mi_articles for the IST date instead of scanning the latest 300 rows. ADR poll spends 1 Twelve Data credit per symbol, paced to Basic 8 (8/min, 800/day); 429 backs off 90s and keeps last quotes.",
    ],
  },
  {
    version: "11.07",
    date: "2026-09-17",
    user: [
      "The desk opens on OI Change and only shows pages Admin has enabled — a reload will not list every feature. Phone ADRs are Last / Change / Chg. %; tap a company for the rest. Coverage tiles sit behind an arrow so the list scrolls.",
    ],
    admin: [
      "visible_pages / admin_visible_pages apply before the tab bar paints. Boot ticks are oi-change only until GET /config.",
    ],
  },
  {
    version: "11.06",
    date: "2026-09-17",
    user: [
      "Indicative price on the sidebar and the CAS popup go away when the close settles at 15:30 IST, with change % while they are live. ATM stays on last price during the auction, then becomes the indicative ATM after settle. ADR rows show a real USA/Germany flag and a clock at the end of the row (green open / red closed).",
    ],
    admin: [
      "Default CAS IEP Quote window is 15:20–15:30 IST (Kite IEP). ATM on the live spot tick is rounded from LTP, never 0, never IEP until the window ends.",
    ],
  },
  {
    version: "11.05",
    date: "2026-09-17",
    user: [
      "ADRs show listing flags and a green/red clock for open vs closed. Last updated is the timestamp only. During the closing auction, a dock popup shows Indicative price for NIFTY 50 and SENSEX together; the sidebar prints Indicative price in bold.",
    ],
    admin: [
      "Admin menu has an Indicative price popup toggle. IEP is kept when live ticks omit the field. Indian names on XETRA/FRA are valid listings (e.g. Reliance) with a German flag.",
    ],
  },
  {
    version: "11.04",
    date: "2026-09-17",
    user: [
      "ADRs Last Update and row timestamps render in IST without crashing the page.",
    ],
    admin: [
      "AdrPage imports formatIstStamp from lib/adr (already defined there).",
    ],
  },
  {
    version: "11.03",
    date: "2026-09-17",
    user: [
      "ADRs tab loads. Live quotes sit tight (name price %) with a larger gap before the next name, and the strip moves slower.",
    ],
    admin: [
      "Market Intel date switch JSX compiles. ADR column picker uses the shared ADR_COLUMNS list.",
    ],
  },
  {
    version: "11.02",
    date: "2026-09-17",
    user: [
      "Index quotes on the top rail update live without jumping the loop. Market Intel keeps today’s stories visible while another date loads, and coming back from Positions is instant.",
    ],
    admin: [
      "Live index WebSocket is 1s in session. Admin windows scroll up/down only; the close X sits square in the corner. ADR Edit / Enable / Delete are icons.",
    ],
  },
  {
    version: "11.01",
    date: "2026-09-17",
    user: [
      "LIVE and Market Open · Next Pull stay on the left of the top rail; only the index quotes loop. Trade journal keeps a standard desktop window. Mkt Intel opens in the bottom-right corner. Positions table columns drag left or right. Book radar AI uses your live book. ADRs tab stays on the desk when you tick it in Admin.",
    ],
    admin: [
      "Admin configuration is tiles: Alerts, Market timing, Data collection, Dashboard pages, Chart signals. Ticking ADRs Public/Admin saves (`adrs` is an allowed page). CAS IEP still shows under header LTP and as Indicative Close in the sidebar. Market timing → Preview IEP UI now turns that on at the current clock.",
    ],
  },
  {
    version: "11.00",
    date: "2026-09-17",
    user: [
      "New ADRs tab: Indian ADR quotes in USD (Last, change, volume). Columns, search, and Gainers/Losers/Banking filters. US Open/Closed is New York time. After the US close the last successful print stays on screen.",
    ],
    admin: [
      "Admin → ADRs: Twelve Data key is vaulted (Configured / Not Configured only). Poll 60–3600s, large-move and banking thresholds, add/enable/delete names. Seeded INFY/HDB/IBN/WIT/RDY/SIFY/WNS/TTM. Failures log as source adr without the API key.",
    ],
  },
  {
    version: "10.14",
    date: "2026-09-17",
    user: [
      "The live strip scrolls LIVE, Market Open · Next Pull (Xs), and index quotes as one loop. Hover VIX for the 30-day volatility note (same popover style as GIFT). Journal Previous Day / Next Day skip weekends and holidays. Market Intel chip stays one line on the right and shows unseen critical stories only.",
    ],
    admin: [
      "Telegram bot token and chat ID stay in Admin → Telegram (encrypted; never returned in plaintext). Error log Src chips are the sources already stored, plus All. CAS IEP Quote overlay is on/off with start, end, and 5–60s interval in Admin configuration (defaults 15:20–15:35 IST, 5s).",
    ],
  },
  {
    version: "10.13",
    date: "2026-09-17",
    user: [
      "Live strip says Market Open · Next Pull (Xs) for the next OI pull, not time until the open. Pre-market 9:00–9:15 keeps index prices moving. During the closing auction, Indicative Close / IEP shows when Kite sends it — last price stays last price. Header index chips are normal tiles. Hover VIX for a short volatility note.",
    ],
    admin: [
      "Telegram bot token and chat ID are set in Admin configuration (Fernet vault, same telegram_prefs as filters). GET never returns the raw token. CAS IEP is Kite Quote indicative_close_price only 15:20–15:35 IST.",
    ],
  },
  {
    version: "10.12",
    date: "2026-09-17",
    user: [
      "Straddle no longer counts down to the next refresh after the cash market is closed. Market Intelligence shows a real error when the feed fails instead of pretending there is no news. Admin Error log has a badge for errors you have not opened yet.",
    ],
    admin: [
      "Journal upsert no longer conflicts on eod_locked, so a first snapshot after 15:45 IST is stored. GET /api/market-intel?date=YYYY-MM-DD is a supported filter (400 on invalid date, 200 empty list when none). GET /api/errors/unseen-count and POST /api/errors/mark-seen persist last_error_log_seen_at per admin username.",
    ],
  },
  {
    version: "10.11",
    date: "2026-09-16",
    user: [
      "OI Change strike tooltip stays above the Bias / PCR tiles and the Increase / Decrease legend. The session bias bar stays at the top while you scroll any dashboard tab, including on a phone. ATM ± N recenters when spot moves so ATM stays in the middle of the candles you asked for.",
    ],
    admin: [
      "Header Today P&L is admin-only even if Positions is a public page. Overnight and Desk AI do not pull the publisher book for guests. GET /positions remains desk-user (publisher vs guest Kite).",
    ],
  },
  {
    version: "10.10",
    date: "2026-09-15",
    user: [
      "Mkt Intel and Overnight stay below the top bar when you drag them. They cannot hide under Kite API, and you can always grab them to move again.",
    ],
    admin: [
      "Floating docks clamp below the header (including the Kite token banner). Overnight z-index is above the header so it does not paint underneath.",
    ],
  },
  {
    version: "10.09",
    date: "2026-09-15",
    user: [
      "Market Intelligence stays on the tab bar. The news popup comes back when you turn it on and does not vanish when you tap the Mkt Intel chip. Positions Warn @ sits on the right of the Kite Positions row.",
    ],
    admin: [
      "Mkt Intel tab visibility is only Public/Admin page ticks — not the old personal hide-page pref. RSS dates parse so today’s feed is not empty. Ingest still stores articles in mi_articles for the retention window; settings show the stored count. Popup save reloads the in-app sheet immediately.",
    ],
  },
  {
    version: "10.08",
    date: "2026-09-15",
    user: [
      "After you connect Zerodha, Positions loads the book immediately — no full page refresh.",
    ],
    admin: [
      "Phone Admin configuration and Mkt Intel settings open as a sheet, not a blank blur. Mkt Intel sources scroll in the dialog. Event types on the Market Intelligence page are bold caps (INDIA MACRO, OIL).",
    ],
  },
  {
    version: "10.07",
    date: "2026-09-15",
    user: [
      "Journal and Analyze are clickable again (no dead dim overlay). Closing Market Intel leaves a Mkt Intel chip until the next session, like Overnight.",
    ],
    admin: [
      "Admin configuration uses the original dialog again (phone). Mkt Intel settings: show popup, and optionally keep the chip until next session after close.",
    ],
  },
  {
    version: "10.06",
    date: "2026-09-15",
    user: [
      "Market Intel shows today’s stories only. The news popup has left/right arrows and how many critical stories there are today.",
    ],
    admin: [
      "Phone Admin configuration (and other sheets) pin to the screen with a CSS inset so they cannot open as a blank overlay.",
    ],
  },
  {
    version: "10.05",
    date: "2026-09-15",
    user: [
      "Market news on the phone docks like Overnight: close it to a Mkt Intel chip until the next session, drag it, and use arrows when several stories are waiting. Unhedged Exposure on Positions fits the row.",
    ],
    admin: [
      "Admin configuration and the other settings sheets open on-screen on a phone (no empty blur overlay). Dialogs sit above the mobile tools bar.",
    ],
  },
  {
    version: "10.04",
    date: "2026-09-15",
    user: [
      "When several important stories hit, the news popup has left/right arrows. Scores read Impact 96 and Indian market impact 70, not a bare number.",
    ],
    admin: [
      "Turning off Market Intelligence popups (or hiding the page) does not stop ingest. News is still stored. Desk-wide popup off hides the alert for guests and admin; popup on always shows it to admin. Admin settings and journal are on the phone tools bar.",
    ],
  },
  {
    version: "10.03",
    date: "2026-09-15",
    user: [
      "A down-trending session shows BEAR TREND, not RISK-OFF. News cards put the impact number beside CRITICAL/HIGH/MODERATE. Hedge status says whether leftover lots are extra shorts or extra longs.",
    ],
    admin: [
      "RISK-OFF needs a crash-size % move near the day low. Hedge leftover copy is shorts vs longs for overnight flatten.",
    ],
  },
  {
    version: "10.02",
    date: "2026-09-15",
    user: [
      "Index chips: BULL TREND / BEAR TREND / RANGING / QUIET / RISK-OFF from today’s open and range, not merely down vs yesterday. Strike Pressure follows the path toward your strike. Analyze shows a Summary/Greeks column next to the payoff chart.",
    ],
    admin: [
      "Regime engine uses existing ticker OHLC (prev close, open, high, low, LTP). No new poller.",
    ],
  },
  {
    version: "10.01",
    date: "2026-09-15",
    user: [
      "Live Positions: Strike Pressure shows whether the market is moving toward or away from your strike, plus whether that is favourable or high risk for your long/short. Hedge leftover is shown in lots.",
    ],
    admin: [
      "Admin menu: Desk AI keys and Mkt Intel settings are separate popups. Public RSS feeds start on; catalog APIs need a key. Cannot mark a provider Active without a key (env OpenAI still counts).",
    ],
  },
  {
    version: "10.00",
    date: "2026-09-15",
    user: [
      "New Market Intelligence tab: ranked market-moving news with impact and India relevance. Optional in-app popup for the top two very-high-impact events (not a phone notification). Turn the page or popup off in the page settings.",
    ],
    admin: [
      "Admin configuration: Desk AI provider keys (OpenAI-compatible, including add DeepSeek). Market Intelligence sources (RSS/API/Firecrawl), ingest interval, retention, cleanup. Ingest is delayed after boot so OI start is not blocked.",
    ],
  },
  {
    version: "9.18",
    date: "2026-09-15",
    user: [
      "Positions header now shows Hedge status for open options: fully hedged, leftover lots, or fully unhedged — per underlying and CE/PE. Tap the chip for the breakdown.",
    ],
    admin: [
      "GET /positions includes instrument lot_size when the Kite dump is loaded. Hedge math is frontend, data-driven, no index name list.",
    ],
  },
  {
    version: "9.17",
    date: "2026-09-02",
    user: [
      "15:20 cards show homepage Indicative Close, streaming NIFTY, and previous close. Live needs Start before any BUY. After a fire, the strip explains freeze vs indicative and why CE or PE.",
    ],
    admin: [
      "Live sets mode without enabling until Start. getIndexData is fetched first (2s hot timeout). marketStatus leftover is labeled ignored, not used as NSE live.",
    ],
  },
  {
    version: "9.16",
    date: "2026-09-02",
    user: [
      "15:20 Auto Trade now reads the NSE homepage Indicative Close (the live 15:20 number), not yesterday’s previous close leftover on the old widget.",
    ],
    admin: [
      "cas_indicative_nse polls getIndexData?type=ALL + allIndices indicativeClose only (not cash last; not &&index=NIFTY 50). marketStatus CLOSE leftover still rejected. Live Kite IP allowlist is backend egress.",
    ],
  },
  {
    version: "9.15",
    date: "2026-09-02",
    user: [
      "CAS Paper now waits live for 15:20: cookies and ATM load as soon as you switch Paper on. The 15:20 BUY is a DRY-BUY (no Zerodha fill) and is stored in the Paper test log.",
    ],
    admin: [
      "Auto mode Paper sets enabled immediately and arm_watch() warms NSE cookies. cas_auto_log persists DRY-BUY / NO_TRADE / inject rehearsal rows.",
    ],
  },
  {
    version: "9.14",
    date: "2026-09-02",
    user: [
      "After a large booked day (−5% / −8% of wallet), Positions and Desk AI stop pushing new shorts and sell ideas. What to do is easier to scan. Book score is path risk, not a green light to add.",
    ],
    admin: [
      "desk-guide journal carries day_booked_pct / leftover / wallet. Frontend capitalGuard.js matches −3/−5/−8 bands. Tile order key oiDeskAiTileOrder.v3 puts coach first.",
    ],
  },
  {
    version: "9.13",
    date: "2026-09-02",
    user: [
      "Journal calendar no longer shows the same booked loss on today as yesterday after midnight. Today stays empty until the session actually books something.",
    ],
    admin: [
      "trade_journal writes session_anchor_date (pre-open = last session). Auto clones of the previous day’s booked/exits/win counts are purged.",
    ],
  },
  {
    version: "9.12",
    date: "2026-09-02",
    user: [
      "15:20 Paper: NSE live print updates in the cards as scrape arrives; fire print is separate. Header index tiles show a small regime chip. Day OI bias bar is cleaner.",
    ],
    admin: [
      "Egress IP lookup caches misses (CAS status was waiting on ipify). Auto Trade still probes NSE after EXECUTED for display only.",
    ],
  },
  {
    version: "9.11",
    date: "2026-09-02",
    user: [
      "On 15:20 Auto Trade, Paper now fills the strip under the cards: NSE scrape errors, why a print was skipped, and after a fire — when, how, order id, and latency.",
    ],
    admin: [
      "NSE JSON is probed from 09:15 IST on Paper/Live (5s), 250ms in the 15:20 window. Snapshot adds nse_skip_why, nse_last_*, how, fired_at.",
    ],
  },
  {
    version: "9.10",
    date: "2026-09-01",
    user: [
      "CAS Auto Trade Paper now follows the live 15:20 path without a real Zerodha buy, so you can watch the cash session before turning Live on.",
    ],
    admin: [
      "Paper MARKET BUY skips Kite connect (dry-run only). Inject before 15:20 IST stores last_rehearsal and leaves today’s status free for the real NSE print.",
    ],
  },
  {
    version: "9.09",
    date: "2026-09-01",
    user: [
      "Index regime is clearer: Ranging means the day is chopping (range bigger than the net move), Quiet means almost nothing moved. CAS has two desks on one page — 15:20 Auto Trade (pick lots, buy one ATM) vs 15:28 expiry sells.",
    ],
    admin: [
      "auto_trade_lots is independent of classic CAS lots (1–50). tickerRegime.js classifies from net% and high–low span; tips include the why line.",
    ],
  },
  {
    version: "9.08",
    date: "2026-09-01",
    user: [
      "CAS Auto Trade at 15:20 is documented for the desk: one ATM buy from the first indicative vs frozen NIFTY; you still exit in Positions.",
    ],
    admin: [
      "Read docs/CAS_AUTO_TRADE_15_20.md before Live: clocks, Live mutex with classic CAS, in-memory settings, first-print rules, and the 1 Sep 2026 +27 example.",
    ],
  },
  {
    version: "9.07",
    date: "2026-09-01",
    user: [
      "After the cash market close the board no longer hammers OI and expiry APIs, so the page should not flicker overnight.",
    ],
    admin: [
      "isMarketQuiescent uses IST open/close when /status is missing. Failed expiry fetches keep the last list. /credentials waits for the OI tracker instead of NoneType set_credentials. CAS /cas/status is 60s after hours.",
    ],
  },
  {
    version: "9.06",
    date: "2026-09-01",
    user: [
      "CAS Auto Trade can still take the first 15:20 print when the live NIFTY field has not updated yet, as long as the indicative close field has a real 15:20 clock.",
    ],
    admin: [
      "extract_indicative_hits walks indexLast then closingValue; closingValue without a stamp is skipped. /api/errors uses credentials omit and same-origin sendBeacon only.",
    ],
  },
  {
    version: "9.05",
    date: "2026-09-01",
    user: [
      "CAS Expiry opens again. Market-regime info on the index chips is next to the quote, not nested inside it.",
    ],
    admin: [
      "TickerStrip: InfoTip is a sibling of the index <button>. CasPanel restores the IST countdown clock state.",
    ],
  },
  {
    version: "9.04",
    date: "2026-09-01",
    user: [
      "CAS Expiry page loads again (broken JSX after Auto Trade). Index regime chips ignore a blank LTP instead of calling it a crash.",
    ],
    admin: [
      "Ticker regime lives in tickerRegime.js with tests. Desk AI still maps CE OI lead → call writers / short-call hold; PE OI lead → put writers / short-put hold.",
    ],
  },
  {
    version: "9.03",
    date: "2026-09-01",
    user: [
      "CAS Auto Trade waits for a real 15:20 indicative, not the stuck live NIFTY print, before buying one ATM call or put.",
      "Brains path risk is still from your short calls vs short puts — it is not the header’s index regime chip.",
    ],
    admin: [
      "Engine attaches on API boot; Auto Trade polls ~200ms without classic Activate. Prepare retries until cutoff; a rejected live order is not resent.",
    ],
  },
  {
    version: "9.02",
    date: "2026-09-01",
    user: [
      "CAS Auto Trade can buy one ATM NIFTY call or put off the first 15:20 indicative vs the frozen live index. You still exit yourself in Positions. The old 15:28 sell-both CAS is unchanged.",
    ],
    admin: [
      "NSE JSON is GET /api/marketStatus (indicativenifty50), cookie warmup like FII/DII — not a CSV and not HTML scrape. Default ±15 pts. Inject is Paper/Debug only. Live Auto-Trade cannot be on with classic CAS Live.",
    ],
  },
  {
    version: "9.01",
    date: "2026-09-01",
    user: [
      "Brains now names the stressed short, scores heat from the real book (too close, ITM, expiry, delta, concentration), and writes if/then off your nearest put and call strikes.",
      "Info icons on Brains stay open to read; they no longer slam the side panel shut.",
    ],
    admin: [
      "positionsBrain.js is the decision helper; PositionsBrainPanel is the sheet. Old v1 tile order is discarded for a six-section v2 layout.",
    ],
  },
  {
    version: "9.00",
    date: "2026-09-01",
    user: [
      "Brains launches as the live decision layer: Master Brain, Market Regime Engine, edge/risk/capital deployment, do-not-touch watchlist, adjustment-cost logic, overnight summary, and desk AI priorities.",
      "The brain button now shows a Brain icon and is labeled Brains. The panel keeps the decision flow visible without turning the desk into a generic raw-data dump.",
    ],
    admin: [
      "V9 release adds the practical decision engine: regime detection, risk interpretation, capital sizing logic, and a persistent tile order for the Brains panel.",
    ],
  },
  {
    version: "8.12",
    date: "2026-08-30",
    user: [
      "Brain controls are now visually clearer and better prioritized, with a clear read on portfolio heat, action, and when to de-risk.",
    ],
    admin: [
      "Position Brain now keeps a stable tile order and stronger decision grouping for risk-first review.",
    ],
  },
  {
    version: "8.11",
    date: "2026-08-28",
    user: [
      "The desk adds clearer decision-state blocks so the user can understand edge, risk, and deployment without reading raw metrics.",
    ],
    admin: [
      "UI decision blocks are normalized and separated from the raw overviews for cleaner desk workflows.",
    ],
  },
  {
    version: "8.10",
    date: "2026-08-27",
    user: [
      "Regression polish on the Positions page reduces noise and keeps the active decision layer in front of the book details.",
    ],
    admin: [
      "Compacted tile ordering and panel sequencing improve the desk workflow without disturbing the underlying data model.",
    ],
  },
  {
    version: "8.09",
    date: "2026-08-26",
    user: [
      "Reduced tile clutter and tightened the desk layout to keep the most relevant decisions visible in one place.",
    ],
    admin: [
      "Compact row and panel adjustments standardize the dashboard without disrupting the risk logic underneath.",
    ],
  },
  {
    version: "8.08",
    date: "2026-08-25",
    user: [
      "The alert and tile layout feel cleaner on the desk without losing the actual signal quality or book information.",
    ],
    admin: [
      "Compact layout standardization improves the density and readability of the dashboard and position workbench.",
    ],
  },
  {
    version: "8.07",
    date: "2026-08-24",
    user: [
      "The decision layer now keeps focus on portfolio heat and trade quality instead of raw data overload.",
    ],
    admin: [
      "The desk now prioritizes the decision narrative over generic chart noise in the key risk surfaces.",
    ],
  },
  {
    version: "8.06",
    date: "2026-08-23",
    user: [
      "Radar and Brain stay synchronized so the desk reads like a single intelligence flow instead of separate tools.",
    ],
    admin: [
      "Sidebar architecture is aligned between the Radar and Brains interaction patterns for a consistent desk model.",
    ],
  },
  {
    version: "8.05",
    date: "2026-08-22",
    user: [
      "The desk adds a more actionable read of the current book, with risk and action presented before raw details.",
    ],
    admin: [
      "Action-first risk panels are introduced to summarize exposure and recommended next moves.",
    ],
  },
  {
    version: "8.04",
    date: "2026-08-21",
    user: [
      "A tighter right-panel layout makes the desk easier to scan and operate while still preserving the same data depth.",
    ],
    admin: [
      "The right-side panel structure is standardized for more predictable navigation and reduced visual noise.",
    ],
  },
  {
    version: "8.03",
    date: "2026-08-21",
    user: [
      "Position insight tiles are made more compact and easier to use without losing context for the live desk.",
    ],
    admin: [
      "Tile compactness and spacing are standardized so the desk reads consistently across pages.",
    ],
  },
  {
    version: "8.02",
    date: "2026-08-20",
    user: [
      "The desk starts using more compact, action-oriented tiles across the main workbench and position views.",
    ],
    admin: [
      "Compact view components are unified across the dashboard and positions lanes for consistency.",
    ],
  },
  {
    version: "8.01",
    date: "2026-08-20",
    user: [
      "The Brains concept is refined into a more direct portfolio decision surface, with a dedicated right-side panel and stronger action hierarchy.",
    ],
    admin: [
      "The side-panel architecture is normalized so the Brain experience behaves like an extension of the existing Radar model.",
    ],
  },
  {
    version: "8.00",
    date: "2026-08-19",
    user: [
      "The portfolio workbench gets a more decision-first interface with Brain, risk framing, and a tighter right-panel experience.",
    ],
    admin: [
      "This release delivers the first full portfolio-intelligence pass: Brain panel, interactive controls, and a cleaner desk decision flow.",
    ],
  },
  {
    version: "7.18",
    date: "2026-08-20",
    user: [
      "On the phone OI Change chart, the strike tile is see-through and only stays while you hold a bar — it closes when you move or lift. Strike prices along the bottom are fully visible. Positions: NRML sits on the same line as CALL/PUT, and Exited today sits closer to Insights. Journal From/To dates are separate full-width fields on phone.",
    ],
    admin: [
      "OIChart compact tooltip is press-hold only (touch/pen). Positions mobile cards dropped the extra pb-16 spacer. Journal period dates are stacked on small screens.",
    ],
  },
  {
    version: "7.17",
    date: "2026-08-19",
    user: [
      "Last 15 mins uses the exact clock, including seconds (10:12:47 to 10:27:47), and updates on every poll. The desk keeps recording OI in the background while you are not on the site.",
    ],
    admin: [
      "OI tracker sleeps the remaining poll interval after each cycle (no clock-boundary snap). Window labels show hours:minutes:seconds. Poller + watchdog still run at process start for every enabled index in session.",
    ],
  },
  {
    version: "7.16",
    date: "2026-08-19",
    user: [
      "Last 15 mins (or 5, 10, …) is the last 15 minutes from the current tick, updated on every poll. You should not see a warming-up countdown when the session already has that history.",
    ],
    admin: [
      "_find_previous_snapshot looks at or before now−N (session-open floor). history_ready is true when that baseline exists. oi_change_lookback.pick_baseline_ts.",
    ],
  },
  {
    version: "7.15",
    date: "2026-08-19",
    user: [
      "Straddle chart speed matches Admin configuration. If you set 60 seconds, the chart and the live label both show 60s.",
    ],
    admin: [
      "GET /config and the straddle sampler overlay poll seconds from Mongo settings. Chart bucket = straddle_poll_interval_seconds. oi-settings-saved invalidates fetchConfig cache.",
    ],
  },
  {
    version: "7.14",
    date: "2026-08-19",
    user: [
      "Straddle refresh follows the interval you pick in Admin configuration (15 / 30 / 60 / 120 seconds), including the live 15s label on the chart.",
    ],
    admin: [
      "Removed the 15s UI cap and 30s sampler cap on straddle_poll_interval_seconds. clamp_straddle_poll_seconds / clampConfiguredPollMs only enforce 5–120s. DEVELOPMENT.md: check Admin config before hardcoding.",
    ],
  },
  {
    version: "7.13",
    date: "2026-08-19",
    user: [
      "The green LIVE line counts down to the next update. Straddle last price sits above the dot. Past holidays on Events fold away. CALL and PUT sit beside NRML when there is room, under it on a small screen.",
    ],
    admin: [
      "nextRefreshInSeconds in dataTruth; DeskStatusRail ticks every 1s. Straddle ReferenceDot label is SVG text above the last point. HolidaysTab completed toggle default closed. ProductSidePair uses sm row / default column.",
    ],
  },
  {
    version: "7.12",
    date: "2026-08-19",
    user: [
      "OI Change updates as soon as new data is polled. You should not need to switch 5 min / 15 min to see the move — NIFTY, SENSEX, BANKNIFTY, or any index you enable.",
    ],
    admin: [
      "Dashboard loadOI no longer awaits background indices. GET /oi/{idx}/change prefers a newer Mongo snapshot when last_snapshot is older than 25s, including while the market is open.",
    ],
  },
  {
    version: "7.11",
    date: "2026-08-18",
    user: [
      "On the phone the top bar is just the moving indexes — LAST SESSION, the date, and Market Closed stay on larger screens. Dashboard pages show the desk mark beside the title (not Index Risk). Analyze can jump ±0.5%. Sign out is red. Journal lines up on tablet. Event tiles open a shorter list on the phone.",
    ],
    admin: [
      "DeskStatusRail hides badge/as-of/market-closed below md. PageBrandTitle on OI/straddle/alerts/activity/events/CAS. Portaled info-tile menus clamp width and max-height. Journal chrome uses lg for the desktop calendar.",
    ],
  },
  {
    version: "7.10",
    date: "2026-08-18",
    user: [
      "On the phone, journal P&L uses short rounded figures so the calendar fits; on desktop you still see exact rupees and paisa.",
    ],
    admin: [
      "journalMoney: compactPnl on <md, exactPnl on desktop. Tooltip on tiles still has the exact amount.",
    ],
  },
  {
    version: "7.09",
    date: "2026-08-18",
    user: [
      "Trade journal stays current after close and shows exact rupees (no rounded lakhs). Pick from–to dates and an index to see booked profit, charges, and win %. Closed bar: LAST SESSION, the date, then Market Closed at the last snapshot — indexes keep looping.",
    ],
    admin: [
      "Locked journal rows revise booked P&L on the same IST day. GET /journal/{day} re-snapshots Positions. GET /journal/period?from&to&index.",
    ],
  },
  {
    version: "7.08",
    date: "2026-08-18",
    user: [
      "Expiry-day 0.05 hedges you keep for margin are booked after close (Zerodha already squares them). Profit booked and the journal then match Today P&L. Closed session bar: LAST SESSION + date/time, then Markets closed for the day — no duplicate market-closed sentence.",
    ],
    admin: [
      "settle_expiry_floor_hedges after close+5m or ?settle_expiry=1. Journal lock reads that booked total. VIX window 09:15–15:40 IST.",
    ],
  },
  {
    version: "7.07",
    date: "2026-08-18",
    user: [
      "The desk opens even while live data is still warming up. If the API is slow you get Retry in about a second instead of a stuck black Loading screen.",
    ],
    admin: [
      "Startup yields after Mongo ping; Kite dump is not awaited in the poller. GET /settings Mongo reload is ?reload=1 (Admin configuration). Dashboard uses /config. 15s OI poll floors to 30s until instruments load.",
    ],
  },
  {
    version: "7.06",
    date: "2026-08-18",
    user: [
      "The desk no longer freezes while NIFTY expiries load. Charts and tiles keep working when Kite’s instrument list is refreshing in the background.",
    ],
    admin: [
      "ensure_instruments_fresh uses asyncio.to_thread for kite.instruments(). GET /change Mongo is wait_for. Shared fetchConfig. Default HTTP timeout 12s.",
    ],
  },
  {
    version: "7.05",
    date: "2026-08-18",
    user: [
      "If the live API is stuck, the desk no longer sits on a black Loading screen. You get Retry instead of waiting forever.",
    ],
    admin: [
      "AuthGate races /auth/state at 2.8s. GET /auth/state skips Mongo when db is None; find_one is wait_for 2s. GET /positions caps kite.positions at 10s and kite.quote at 8s.",
    ],
  },
  {
    version: "7.04",
    date: "2026-08-18",
    user: [
      "Positions tiles are the sideways scroller again. Profit booked today includes Kite Booked on legs you only partly closed (not just fully exited). Unbooked is Total minus Booked, like Kite.",
    ],
    admin: [
      "When API realised=0 and unrealised equals pnl, booked falls through to matched buy/sell. pnl_today.unbooked = total − booked, not sum of the unrealised field.",
    ],
  },
  {
    version: "7.03",
    date: "2026-08-18",
    user: [
      "Huge OI shift again shows ATM, spot, time, and the contributing strikes. Positions tiles are larger. Profit booked today matches Kite Booked (not a mix of exited MTM and live LTP). Today P&L shows Unbooked and Booked like Kite.",
    ],
    admin: [
      "booked_pnl prefers Kite realised, then kite pnl minus unrealised. GET /positions pnl_today.booked/unbooked/total is taken before quote MTM. Quote LTP still updates open-leg P&L in the table without rewriting booked.",
    ],
  },
  {
    version: "7.02",
    date: "2026-08-18",
    user: [
      "The Bank Nifty quote-strip toast no longer pops up while you scroll. Profit booked today stays still on refresh. Straddle chart is taller without the Straddle Price pill. The Positions heading and the phone home-screen icon use the pulse mark with a very thin white border.",
    ],
    admin: [
      "GET /config does not reload Mongo. OI poller does not find_one settings every tick. First /change has no also= lookbacks. CSP allows Cloudflare insights. Settings reload is wait_for 2.5s.",
    ],
  },
  {
    version: "7.01",
    date: "2026-08-18",
    user: [
      "Admin Positions auto-refresh is saved and used on the desk. Opening configuration shows the value from the database.",
    ],
    admin: [
      "GET /settings and /config re-read Mongo so multi-worker memory cannot keep a default 30s. Positions poll uses positions_poll_interval_seconds (min 5s) while the cash session is live.",
    ],
  },
  {
    version: "7.00",
    date: "2026-08-18",
    user: [
      "One OI toast with Puts adding — bullish, Put selling increase, the old pressure line, and PE/CE crores. LIVE pulse is green on the white tile. Phone no longer shows Market open / Updated on the top rail. Header type is Outfit. Sell ideas stay on until expiry-day close. Heatmap matches desk green/red. Side OI Change matches the main chart. Header and Positions Today P&L stay on the same number; the book keeps polling on other tabs while the market is open and you have live legs.",
    ],
    admin: [
      "V7.00 major bump (desk chrome + toast copy). First /change for the open index still includes 1/3/5 lookbacks. Header and Positions share one GET /positions feed; live legs poll every 5s on any page during the cash session.",
    ],
  },
  {
    version: "6.45",
    date: "2026-08-18",
    user: [
      "The desk opens from a saved session instead of sitting on Loading for a minute. The chart you are on fills first; other indices catch up a few seconds later. Funds available matches Kite Available margin (not the negative cash line).",
    ],
    admin: [
      "AuthGate no longer waits 3×8s on /auth/state. /change lookbacks gather in parallel with maxTimeMS so Mongo cannot pin the origin. CSP allows data: alert beeps. Funds tile uses kite.margins equity.net (Available margin).",
    ],
  },
  {
    version: "6.44",
    date: "2026-08-18",
    user: [
      "Positions Refresh pulls a full live book. OI last pulled sits under the chart. LIVE is a white tile. Straddle numbers no longer clip. Green Settings is on the far right. Admin tools close when you tap outside.",
    ],
    admin: [
      "Admin tools: configuration through CSV sit above Public; Sign out stays last. Disabled-index toast no longer mentions Index management.",
    ],
  },
  {
    version: "6.43",
    date: "2026-08-18",
    user: [
      "OI Change and Open Interest start at ±5 strikes. Phone charts are tighter. Alerts close with one tap; wording is shorter (Puts/Calls adding). Tap the desk once so alert sounds can play on iPhone.",
    ],
    admin: [
      "Huge-shift no longer stacks toasts under a Radix dialog. iOS uses an HTMLAudio beep because Web Audio stays silent in Silent Mode.",
    ],
  },
  {
    version: "6.42",
    date: "2026-08-18",
    user: [
      "Live P&L on open legs follows quote LTP. Open Interest stays centered when panes are closed (same as OI Change). Hovering a disabled index shows a toast. Home Screen icon matches the rounded in-app mark.",
    ],
    admin: [
      "GET /positions quotes open instruments and marks MTM with the official Kite value formula. Disabled ticker tiles toast instead of cursor-not-allowed.",
    ],
  },
  {
    version: "6.41",
    date: "2026-08-18",
    user: [
      "Charges match Zerodha (₹20 per order, not per fill). LIVE + Market open sit together on the left. Positions Refresh pulls a fresh book. Disabled BNF stays clear, just not clickable.",
    ],
    admin: [
      "Virtual contract note collapses fills by order_id. Positions poll for the whole cash session. PWA standalone asks once to enable notifications.",
    ],
  },
  {
    version: "6.40",
    date: "2026-08-18",
    user: [
      "Kite login returns to striklenz.com. Desk alert sounds play again. Notifications can be turned off. Alerts from another tab collapse to one summary. The top LIVE bar stays one slim scrolling row. Home-screen icon is full green (no white frame) and the in-app mark pulses.",
    ],
    admin: [
      "Kite Connect redirect URL: https://striklenz.com/api/kite/user/callback. Saving Admin configuration applies pages immediately and no longer re-seeds expiries unless enabled indices changed. Disabled indices are not clickable in the header ticker.",
    ],
  },
  {
    version: "6.39",
    date: "2026-08-17",
    user: [
      "If Kite is in overnight maintenance, Positions says so (not a blank zero book). Phone bias bar is shorter; tabs tuck away when you scroll. Friday/Monday holidays show Long weekend on the tile.",
    ],
    admin: [
      "Empty /positions before 7:00 IST plus bulletin/API flags set maintenance. Do not clear that flag on an empty book.",
    ],
  },
  {
    version: "6.38",
    date: "2026-08-17",
    user: [
      "LIVE bar scrolls all enabled indices (same as phone). Switching index keeps OI fresh. Positions keep updating in other tabs only while you have live legs.",
    ],
    admin: [
      "OI poller: max 2 concurrent snapshots so turning MCX on cannot stampede Kite/CPU.",
    ],
  },
  {
    version: "6.37",
    date: "2026-08-17",
    user: [
      "Today P&L stays in the header only. Position insight tiles swipe sideways again. Your book can sit above the list, after Live, or below — drag it or use the placement menu.",
      "Closed-Chrome phone alerts: open Alerts and use Telegram. OI Change’s percent alert is a small bell on the ATM row.",
    ],
    admin: [
      "GOLD / SILVER / CRUDEOIL Kite names stay majors (not GOLDM / CRUDEOILM). Snapshot ATM follows listed MCX strikes so Gold OI does not 503 on a 100-pt catalog step.",
    ],
  },
  {
    version: "6.36",
    date: "2026-08-17",
    user: [
      "Your book is collapsible and can sit above or below the position list. Net Δ now says bullish or bearish.",
      "From 20 December, a reminder asks for next year’s NSE holiday list until the admin uploads it.",
    ],
    admin: [
      "Index management and Settings: MCX master toggle. Off = no commodity data. On = Enable each name to poll only that chain.",
      "Index Risk shows how many constituent names matched the NSE events file, plus close-misses.",
    ],
  },
  {
    version: "6.35",
    date: "2026-08-17",
    user: [
      "Position cards always show CALL or PUT next to NRML. Phone insight tiles are smaller and the same size. Book score sits above the list.",
      "When Chrome is closed on a phone, use Telegram for alerts — in-page banners only work while this tab is open.",
    ],
    admin: [
      "Upload → NSE holiday circular (DATE, NAME, optional SESSION/OPEN/CLOSE). Years in the file replace that year’s built-in holidays. GET /holidays.",
    ],
  },
  {
    version: "6.34",
    date: "2026-08-17",
    user: [
      "On a phone, Today P&L stays in the header. Position cards show CE or PE next to NRML so the side is still clear when the name is cut off.",
    ],
    admin: [
      "Header P&L also shows for guests when Positions is a public page. Same /positions total as desktop.",
    ],
  },
  {
    version: "6.33",
    date: "2026-08-16",
    user: [
      "The desk is now StrikLenz — same OI board, new name on the header, login, and About.",
    ],
    admin: [
      "Display name is repo-root APP_NAME (one line). Rebuild the UI after changing it. Mongo DB name and Kite vault stay as they are.",
    ],
  },
  {
    version: "6.32",
    date: "2026-08-16",
    user: [
      "If the desk is open without an approval queue, enter your full name and you are in. The admin still records who you are.",
    ],
    admin: [
      "Public ▸ Require approval (default on). Off = name saved + guest session immediately. Blocked IPs stay blocked. Recommended host: MongoDB Atlas + one always-on VM; do not put the poller on Vercel.",
    ],
  },
  {
    version: "6.31",
    date: "2026-08-15",
    user: [
      "Index Impact lists every upcoming constituent event (results, board meetings, dividends, AGMs). An empty tile opens on the tile instead of changing page. If the calendar is already past, the tile says so.",
    ],
    admin: [
      "Event days use IST. Re-upload the NSE 1-month calendar when Index Risk is empty but last upload is old. Weight stripes: 3%+ high, 1–3% medium, under 1% low.",
    ],
  },
  {
    version: "6.30",
    date: "2026-08-15",
    user: [
      "NIFTY / SENSEX / BANKNIFTY chips on phone always show last price and day’s change, even when another index is selected or the market is closed.",
    ],
    admin: [
      "/tickers merges Kite LTP with last snapshot per name. Header and mobile share one ticker fetch. Spot WS may push last-session prints on the weekend (still no Kite quote).",
    ],
  },
  {
    version: "6.29",
    date: "2026-08-15",
    user: [
      "Closed-market OI no longer fires toasts. Holiday and event tiles open a list on the tile. FII/DII fills without a click. Switching to Straddle (and other pages) no longer flashes a black screen.",
    ],
    admin: [
      "MCX majors are paused off the desk (no Enable shortcuts, no poll). NSE-only hours gate backend alert eval. /expiries falls back to last snapshot.",
    ],
  },
  {
    version: "6.28",
    date: "2026-08-15",
    user: [
      "Holiday / FII tiles and the alerts side panel are back on first open. Chart still loads the index you have selected; extra names wait until you switch or Search in Index management.",
    ],
    admin: [
      "kite.instruments() is not run for /expiries or tracker start. Index management Search/Sync remains the dump. Desk chrome defaults restored.",
    ],
  },
  {
    version: "6.27",
    date: "2026-08-15",
    user: [
      "If the desk is slow to start you stay signed in — you are not thrown to login. The first screen is lighter; Positions and journal load when you open them.",
    ],
    admin: [
      "AuthGate keeps tokens on 520/timeout. Axios only clears session on real auth 401s. Dashboard/code-split heavy tabs. /auth/state skips alert-index refresh.",
    ],
  },
  {
    version: "6.26",
    date: "2026-08-15",
    user: [
      "The board no longer preloads everything at once. Open an index, a tile, or Index management Search when you need that data.",
    ],
    admin: [
      "F&O dump is on Search/Sync only. Positions tab no longer polls while hidden. FII/DII and impact tiles fetch on open.",
    ],
  },
  {
    version: "6.25",
    date: "2026-08-15",
    user: [
      "The board opens faster: the chart fills first, then the other indices and extras catch up in the background.",
    ],
    admin: [
      "Progressive boot: OI without waiting on /expiries; staggered extras/alerts/tickers/positions; AuthGate shares auth state so Header/Dashboard do not all hit /auth/state at t=0.",
    ],
  },
  {
    version: "6.24",
    date: "2026-08-15",
    user: [
      "Desk is lighter after Kite login — charts should stop hanging on Cloudflare 520/524. Analytics script (PostHog) is gone.",
    ],
    admin: [
      "Token save schedules the F&O dump in the background (no inline instruments + poll). /expiries does not dump Kite. Spot WS is last snapshot only. Background indices sequential + 3min cache. sc.ecombullet.com is not ours; aaisnamkeen.com 520/524 is origin timeout.",
    ],
  },
  {
    version: "6.23",
    date: "2026-08-15",
    user: [
      "Desk loads again after the Gold-price fix — sidebar index chips no longer crash.",
    ],
    admin: [
      "Sidebar/TickerStrip universe imports restored (INDEX_STEP / INDEX_CHIP_CAP).",
    ],
  },
  {
    version: "6.22",
    date: "2026-08-15",
    user: [
      "Adding or refreshing the publisher Kite token now loads the F&O name list for Index management by itself.",
    ],
    admin: [
      "kite_underlyings syncs after set_credentials, on tracker start, and first IST poll. preload_fno.py is optional.",
    ],
  },
  {
    version: "6.21",
    date: "2026-08-15",
    user: [
      "Gold (and other extras) keep their own price when you select them. Index management is Enable or Disable — one tap. Analyze close is on the right; payoff lines are blue (now) and green (expiry). Header tickers slide without a scrollbar.",
    ],
    admin: [
      "Spot WS uses per-index hours + Kite LTP (nearest FUT for MCX). Daily preload_fno.py fills kite_underlyings. Journal heatmap names MCX majors; Others is FINNIFTY/stocks. Desk AI commodity news follows the selected index.",
    ],
  },
  {
    version: "6.20",
    date: "2026-08-15",
    user: [
      "Enable Gold / Crude (and other extras) from Index management without a silent timeout. Charts and Desk AI follow the index you pick. Analyze uses the same emerald chrome as the journal.",
    ],
    admin: [
      "Enable waits up to 90s for the Kite dump and returns the real error. Admin configuration ticks keep extra names (do not drop GOLD on save). Desk AI ?index= for MCX when that name is selected; NSE stays the cash tape. MCX option rows match even if Kite labels them MCX not MCX-OPT.",
    ],
  },
  {
    version: "6.19",
    date: "2026-08-15",
    user: [
      "If Gold or extra names are on the desk, the phone index row stays the same size: pick the name from the dropdown in that row. Header and sidebar do not get bigger.",
    ],
    admin: [
      "INDEX_CHIP_CAP = 3. Phone sticky switcher dropdown when more than three. Checklist: phone in the same PR; do not grow header/sidebar. Index management dialog keeps its original size.",
    ],
  },
  {
    version: "6.18",
    date: "2026-08-15",
    user: [
      "Admin can add Gold / Crude / extra indices from the phone: Settings → Index management.",
    ],
    admin: [
      "Phone and tablet admin tools include Index management. The sheet is full-screen on small screens. Discover more from Admin configuration closes settings first.",
    ],
  },
  {
    version: "6.17",
    date: "2026-08-15",
    user: [
      "Trades outside NIFTY / SENSEX / BANKNIFTY (Gold, Crude, other names) stay on Positions and show as Others on the journal year heatmap. Commodity OI, when enabled, polls in that contract’s own hours.",
    ],
    admin: [
      "session_group on the catalog (nse vs MCX non-agri / select agri / agri). Journal lock follows the latest enabled close. DEVELOPMENT.md checklist: hours, poll, Positions, Others, merge to main.",
    ],
  },
  {
    version: "6.16",
    date: "2026-08-15",
    user: [
      "Kite login from credentials works again. If Gold / Crude / more names are on the desk, the sidebar becomes a dropdown and the header tickers slide instead of crowding.",
    ],
    admin: [
      "CredentialsModal imported safeHttpUrl (ReferenceError was the toast). Index switcher: ≤3 chips, >3 select. Header ticker drag-scroll when more than three quotes.",
    ],
  },
  {
    version: "6.15",
    date: "2026-08-15",
    user: [
      "Crude oil, Gold, Silver, and Natural gas can join the OI board when the desk enables them. Same charts as NIFTY — price comes from the nearest MCX future.",
    ],
    admin: [
      "Index management: Kite names CRUDEOIL / GOLD / SILVER / NATURALGAS (not CRUDEOILM / GOLDM / SILVERM / NATGASMINI). Enable is opt-in. Evening poll 09:00–23:30 IST. Commodity segment required on the publisher Kite login.",
    ],
  },
  {
    version: "6.14",
    date: "2026-08-15",
    user: [
      "Index Risk shows the event board even when nothing is upcoming. Hide the tab with the same Public / Admin ticks as the other dashboard pages.",
    ],
    admin: [
      "Admin configuration compiles again (Alert focus indices JSX). Index Risk Public/Admin ticks work like every other page. Upload stamps stay admin-only.",
    ],
  },
  {
    version: "6.13",
    date: "2026-08-15",
    user: [
      "Analyze payoff colours match the OI desk (green puts, red calls, sky now-curve). NIFTY / SENSEX / BANKNIFTY unchanged.",
    ],
    admin: [
      "Admin menu → Index management: search Kite F&O names, inspect options/OI, enable. Same poller as the three desk indices. Disable hides the ticker and keeps Mongo history.",
    ],
  },
  {
    version: "6.12",
    date: "2026-08-15",
    user: [
      "Same NIFTY / SENSEX / BANKNIFTY desk. The app is now wired so another market can be added from one catalog — Crude / Gold / Silver / gas are listed for later, not on the ticker yet.",
    ],
    admin: [
      "universe.py / universe.js own desk ids. GET /config.universe is additive. MCX pollable=false until MCX hours + nearest FUT spot. Engineering docs + ADR-001.",
    ],
  },
  {
    version: "6.11",
    date: "2026-08-15",
    user: [
      "Analyze is a payoff studio: legs beside the chart, OI overlay, SD bands, projected P&L, and target/date sliders. On a phone, Chart and Legs are tabs. Add booked P&L if you want closed legs on the curve.",
    ],
    admin: [
      "PositionsAnalyzeModal layout only — computeIndexPayoff math unchanged. Booked offset is closed-leg realised, not a second MTM.",
    ],
  },
  {
    version: "6.10",
    date: "2026-08-15",
    user: [
      "Journal holidays show their real names (not “Holi”). Overnight hold wording is no longer “carry shorts”. Phone sidebar stays under the OI Pulse header. Telegram session wrap at 15:15 IST — never your book.",
    ],
    admin: [
      "Book radar copy respects uploaded constituents. Kite request_token can be pasted as a full URL; checksum vs used-token errors are separate. OI first-load paints the active index first. Telegram digest moved from market close to 15:15 IST.",
    ],
  },
  {
    version: "6.09",
    date: "2026-08-14",
    user: [
      "Journal no longer crashes when you open a month that has a holiday. Year heatmap puts each index’s booked P&L on its own row (e.g. Thursday SENSEX on August). Phone header shows OI Pulse and the version.",
    ],
    admin: [
      "Holiday cells must keep the holiday object — `obj && true` is boolean true in JS. Heatmap infers index from tradingsymbol when leg.index is missing; remainder goes to Other.",
    ],
  },
  {
    version: "6.08",
    date: "2026-08-14",
    user: [
      "Trade journal now books partial closes (e.g. 3 lots out of 13), not only fully exited legs. Calendar P&L matches Positions booked today.",
    ],
    admin: [
      "Journal snapshot sums Kite realised on still-open rows plus flat exits. GET /positions pnl_today.booked is that total.",
    ],
  },
  {
    version: "6.07",
    date: "2026-08-14",
    user: [
      "Diwali Muhurat is a live session on the OI charts, not a holiday. The desk polls that window; a full holiday still stays on last session.",
    ],
    admin: [
      "Kite has no session-open API. OI poll uses NSE Muhurat hours plus a fresh quote last_trade_time. is_trading_day includes special sessions.",
    ],
  },
  {
    version: "6.06",
    date: "2026-08-14",
    user: [
      "Journal skips weekends and full holidays. Diwali Muhurat (and any day the market actually prints) is a trading day. Friday stays until the next open.",
    ],
    admin: [
      "Journal session ≠ OI is_trading_day: Muhurat books at 20:00 IST. Live fills/quotes on a listed holiday still snapshot. OI poll unchanged.",
    ],
  },
  {
    version: "6.05",
    date: "2026-08-14",
    user: [
      "Journal does not book Saturday/Sunday. Friday’s P&L stays until Monday. Carry brief Desk AI (toggle on the card) only shows overnight impact news, not the full tape.",
    ],
    admin: [
      "Weekend/holiday auto journal snapshots are deleted on journal load and skipped on Positions poll. Carry /desk-guide skips LLM and uses carry_outside.",
    ],
  },
  {
    version: "6.04",
    date: "2026-08-14",
    user: [
      "Carry brief AI is its own short overnight note (toggle on the card, off on phones). Desk AI and Radar are different tapes. On Radar, move intel tiles up or down.",
    ],
    admin: [
      "POST /desk-ai accepts desk_ai_carry. desk-guide surfaces carry / desk / positions no longer share one prompt.",
    ],
  },
  {
    version: "6.03",
    date: "2026-08-14",
    user: [
      "Desk AI is one on/off for everyone. On a phone the AI chip opens a popup with the tape; close to get back to the chart. Desktop still uses the side panel.",
    ],
    admin: [
      "Alert settings is now Admin configuration. Desk AI is only on the header chip (POST /desk-ai). Ask AI / chart strip options are gone.",
    ],
  },
  {
    version: "6.02",
    date: "2026-08-14",
    user: [
      "Desk AI stays off until an admin turns it on. The tape is short tiles you can drag to swap. On Positions it only appears inside Radar.",
    ],
    admin: [
      "Alert Settings: Show Desk AI, Ask AI, Book radar. Header AI chip still works on phone (icon). Phone header no longer wraps off-screen.",
    ],
  },
  {
    version: "6.01",
    date: "2026-08-14",
    user: [
      "Desk AI is a slim strip above the chart (tap More, drag to resize). The full tape is in the right panel so OI tiles stay readable. Phone header now has the AI chip.",
    ],
    admin: [
      "Header AI on mobile: Show Desk AI, Ask AI, and slim-strip-on-chart. Side panel picker includes Desk AI.",
    ],
  },
  {
    version: "6.00",
    date: "2026-08-14",
    user: [
      "Desk AI is now a market-intelligence strip: heavyweight cash, breadth, and news that the OI chart cannot show — plus buyer vs seller implications",
    ],
    admin: [
      "Header AI chip turns Show Desk AI and Ask AI on/off for you and guests together. Positions and Radar have their own AI ticks. Constituents still come from Impact Risk uploads. OPENAI_API_KEY stays on the server.",
    ],
  },
  {
    version: "5.19",
    date: "2026-08-14",
    user: [
      "Desk AI now shows what the OI chart cannot: moving Nifty/Bank/Sensex heavyweights and market news, plus what that means for your shorts",
    ],
    admin: [
      "GET /desk-outside. Upload constituents or the heavyweight tape stays empty. GPT still optional via OPENAI_API_KEY on the server",
    ],
  },
  {
    version: "5.18",
    date: "2026-08-14",
    user: [
      "Desk AI now coaches off live OI (spot, PCR, CE vs PE change) — not only FII/DII. Ask AI for GPT when a key is set.",
    ],
    admin: [
      "Alert Settings: Desk AI (Admin) and Desk AI (Public) ticks. POST /desk-guide accepts oi tape; rules no longer freeze for 5 minutes",
    ],
  },
  {
    version: "5.17",
    date: "2026-08-14",
    user: [
      "Phone Positions: tap Live / Exited today to expand the book; Columns opens a sheet above the dock (does not vanish on the first tap)",
    ],
    admin: [],
  },
  {
    version: "5.16",
    date: "2026-08-14",
    user: [
      "Desk AI unchanged from V5.15",
    ],
    admin: [
      "/health /ready /api/health return 200 before Mongo/Kite finish booting (publish readiness)",
      "Chrome Market Events extension moved to its own GitHub repo (no Kite)",
    ],
  },
  {
    version: "5.15",
    date: "2026-08-14",
    user: [
      "Desk AI sits under the header: live GPT when a key is set, otherwise the same rule coach — Ask AI to refresh",
      "Positions and the carry brief highlight the same AI coach",
    ],
    admin: [
      "Set OPENAI_API_KEY on the API host (never in git). POST /api/desk-guide accepts force + fii nets",
      "Chrome Market Events extension is a separate GitHub repo (no Kite / no Pulse poller)",
    ],
  },
  {
    version: "5.14",
    date: "2026-08-14",
    user: [
      "Positions desk coach: which shorts to roll, hedge, or hold (too close / ITM / net Δ)",
      "Carry brief desk guide shows even without an OpenAI key (rules), and AI when a key is set",
    ],
    admin: [
      "Desk-guide body uses Pydantic Field(default_factory) so k8s import cannot fail on mutable list defaults",
      "POST /api/desk-guide caches carry vs positions separately; clipped adjust.legs only (no Kite tokens)",
    ],
  },
  {
    version: "5.13",
    date: "2026-08-14",
    user: [
      "Carry brief opens as a full case: why to carry vs why not, results and holidays without cutting them off, plus your shorts vs session OI",
      "On desktop, drag the brief left / middle / right (or use the align buttons)",
    ],
    admin: [
      "Optional desk LLM: OPENAI_API_KEY + POST /api/desk-guide (clipped snapshot, 5-minute floor). See docs/AI.md",
    ],
  },
  {
    version: "5.12",
    date: "2026-08-13",
    user: [
      "Carry brief no longer has a black header; on phone it is a short card you can read without scrolling inside it",
    ],
    admin: [],
  },
  {
    version: "5.11",
    date: "2026-08-13",
    user: [
      "Positions Charges and Privacy tiles are larger, with dark text so they read like Radar / Journal / Analyze",
    ],
    admin: [
      "OvernightGapBrief dock classes are declared once (frontend parse error)",
    ],
  },
  {
    version: "5.10",
    date: "2026-08-13",
    user: [
      "Carry brief on phone is a moon chip; open it and Close / swipe-down always work (it no longer covers the chart)",
      "Brief is written for carrying short premium: session OI support, GIFT, VIX, holidays, heavy index-impact",
    ],
    admin: [
      "Phone ignores old drag-to-top positions; desktop still docks left and can be moved",
    ],
  },
  {
    version: "5.09",
    date: "2026-08-13",
    user: [
      "Trade journal Save stores notes, tags, and day score (it was ignoring the click)",
      "Carry brief sits on the left on desktop; drag or tap the dock control to move it",
      "On phone, Minimize / Close stay on screen so the carry brief cannot trap you",
    ],
    admin: [
      "Journal PUT reloads the day after save; dialogs sit above the carry overlay",
    ],
  },
  {
    version: "5.08",
    date: "2026-08-13",
    user: [
      "Year heatmap shows the same booked month you see on Calendar (including today)",
    ],
    admin: [
      "Year recap reloads after a journal save; Straddle WS connect logs are dev-only",
    ],
  },
  {
    version: "5.07",
    date: "2026-08-13",
    user: [
      "Phone index prices keep updating; heatmap tap jumps to the position on phone",
      "If a screen errors, Reload desk brings the board back instead of a blank page",
    ],
    admin: [
      "Login / remember-me capped at 8 POSTs per minute per IP; change-password is rate-limited",
      "Journal screenshots require matching image magic bytes; API routes are no-store",
      "New admin passwords use PBKDF2 600k iterations (existing hashes still verify at 120k)",
      "Security headers: CSP, COOP, X-Permitted-Cross-Domain-Policies",
    ],
  },
  {
    version: "5.06",
    date: "2026-08-13",
    user: [
      "Phone index tiles show live price, points, and today’s % for all three indices",
      "Sidebar slides in from the left again",
      "Position heatmap is open legs of the index you are on — readable strike labels, no exited SENSEX leftovers",
      "Tap a journal day: calendar steps aside, date chip under the month, notes on the right; tap the chip to go back",
      "Year heatmap fills from stored booked days",
      "Right panel can show OI Change",
    ],
    admin: [
      "Year heatmap fetches GET /journal/year/{year} when the journal opens",
      "Spot WebSocket merges prices so inactive indices keep LTP; /tickers hydrates prev-close",
    ],
  },
  {
    version: "5.05",
    date: "2026-08-13",
    user: [
      "Trade journal calendar on phone is a compact month grid — date and booked P&L, tap a day for the rest",
    ],
    admin: [
      "Journal calendar/year views still use booked (exited) P&L only",
    ],
  },
  {
    version: "5.04",
    date: "2026-08-13",
    user: [
      "Mobile dock uses dashboard names (OI Change, Index Risk, Strike Table) and clearer icons",
      "Phone sidebar is a curved sheet — tap outside it to close",
      "Open Interest on phone includes strikes above & below ATM",
      "Straddle chart on phone is shorter and less cramped",
      "Index bar on phone shows NIFTY / SENSEX / BANKNIFTY as three tiles (spot on the active one)",
      "Carry brief from 2:00 PM IST until next market open; slide it to the right edge for a moon icon only",
    ],
    admin: [
      "About / version click shows full changelog (APIs, k8s, Mongo) for admin; guests only see desk/UI notes",
      "Carry brief window is 14:00 IST on a trading day through the next session open (weekends included)",
    ],
  },
  {
    version: "5.03",
    date: "2026-08-13",
    user: [
      "Index Risk stays hidden when there is nothing upcoming and uploads are fresh",
      "Trade journal after-charges uses real brokerage when it is available",
      "Heatmaps use exited (booked) P&L only — open NIFTY marks are not stored as history",
    ],
    admin: [
      "Journal snapshot fetches Kite virtual contract-note charges when the day doc has none",
      "Year heatmap never falls back to live index_pnl (open MTM)",
    ],
  },
  {
    version: "5.02",
    date: "2026-08-13",
    user: [
      "Desk stays up — Positions / health no longer take the whole app down",
    ],
    admin: [
      "GET /positions Request typing crashed FastAPI 0.110 on import (nginx connection refused to :8001)",
    ],
  },
  {
    version: "5.01",
    date: "2026-08-13",
    user: [
      "Faster start — the board comes up without waiting on a full instrument dump",
    ],
    admin: [
      "Boot no longer blocks on Kite instruments / Yahoo; /health is ready when uvicorn listens",
      "Slimmer Python image (unused pip packages dropped)",
    ],
  },
  {
    version: "5.00",
    date: "2026-08-13",
    user: [
      "Live NIFTY / SENSEX / BANKNIFTY open-interest desk",
      "Positions, straddles, Index Risk, alerts, and sell candidates on one board",
      "Guests can Connect Zerodha for their own book; charts stay on the house OI feed",
    ],
    admin: [
      "Publisher Kite token owns OI; journal is admin-only; Public / Admin page ticks in Settings",
    ],
  },
];
