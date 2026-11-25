# ADR-011 — Indian ADR monitor (Twelve Data)

Desk tab **ADRs** polls Twelve Data from the backend only (Fernet vault / `TWELVE_DATA_API_KEY`). Quotes are stored in `adr_observations` / `adr_latest`. Column visibility is a per-user localStorage preference and does not change what is fetched.

Default universe is true ADRs of Indian parents (INFY, HDB, IBN, WIT, RDY, SIFY, WNS, TTM). Admin can add more. Provider listings that are not NYSE/NASDAQ depositary receipts of Indian parents are filtered out.

US session uses `America/New_York` 09:30–16:00 with NYSE holidays. ADR quotes are polled no more frequently than every 600 seconds and never while the US session is closed. Failed polls keep the last successful observation. Global Markets Twelve Data instruments share the same account quota and are also gated to a 600-second per-instrument cadence.

ADR quotes, Global Markets quotes, stock discovery, and the Admin connection check share one Twelve Data credit budget. StrikLenz allows up to 700 app-originated credits per UTC day, reserving 100 of the Free plan's documented 800 daily credits for provider-side variation or other account users. The count is stored in `adr_poll_state` and atomically reserved before each provider request, including one credit per symbol for `/quote`. Once the app budget is reached, new calls stop until the next UTC day; existing successful quotes remain available as stale data. Calls made outside StrikLenz are not visible to this counter and may consume the reserved credits, so monitor the provider dashboard and configure only the instruments needed.
