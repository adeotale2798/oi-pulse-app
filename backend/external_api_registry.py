"""Live external API inventory derived from the running StrikLenz source tree."""
from __future__ import annotations

import re
from collections import defaultdict
from datetime import datetime, time, timezone
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional
from urllib.parse import urlparse
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parent
IST = ZoneInfo("Asia/Kolkata")
URL_RE = re.compile(r"https?://[^\s\"'<>]+")

HOSTS = {
    "api.twelvedata.com": ("twelve-data", "Twelve Data", "Market Data", "API key"),
    "financialmodelingprep.com": ("financial-modeling-prep", "Financial Modeling Prep", "Market Data", "API key"),
    "www.nseindia.com": ("nse-india", "NSE India", "Market Data", "Public session"),
    "www.nseindia.in": ("nse-india", "NSE India", "Market Data", "Public session"),
    "api.kite.trade": ("kite-connect", "Broker API", "Broker / Market Data", "App credentials"),
    "api.telegram.org": ("telegram", "Telegram Bot API", "Notifications", "Bot token"),
    "query1.finance.yahoo.com": ("yahoo-finance", "Yahoo Finance", "Market Data", "Public"),
    "finance.yahoo.com": ("yahoo-finance", "Yahoo Finance", "Market Data", "Public"),
    "gnews.io": ("gnews", "GNews", "News", "API key"),
    "finnhub.io": ("finnhub", "Finnhub", "News", "API key"),
    "newsapi.org": ("newsapi", "NewsAPI", "News", "API key"),
    "www.alphavantage.co": ("alpha-vantage", "Alpha Vantage", "News", "API key"),
    "api.firecrawl.dev": ("firecrawl", "Firecrawl", "News", "API key"),
    "news.google.com": ("google-news", "Google News RSS", "News", "Public RSS"),
    "economictimes.indiatimes.com": ("economic-times", "Economic Times RSS", "News", "Public RSS"),
    "feeds.bbci.co.uk": ("bbc", "BBC Business RSS", "News", "Public RSS"),
    "www.livemint.com": ("mint", "Mint Markets RSS", "News", "Public RSS"),
    "www.thehindubusinessline.com": ("business-line", "Business Line RSS", "News", "Public RSS"),
    "www.moneycontrol.com": ("moneycontrol", "Moneycontrol RSS", "News", "Public RSS"),
    "api.ipify.org": ("ipify", "ipify", "Network", "Public"),
    "ifconfig.me": ("ifconfig", "ifconfig.me", "Network", "Public"),
    "icanhazip.com": ("icanhazip", "icanhazip.com", "Network", "Public"),
    "zerodha.com": ("zerodha", "Broker API", "Broker", "Public"),
    "kite.zerodha.com": ("kite-login", "Broker login", "Authentication", "App credentials"),
    "api.openai.com": ("openai", "OpenAI", "AI", "API key"),
    "api.deepseek.com": ("deepseek", "DeepSeek", "AI", "API key"),
    "api.x.ai": ("xai", "xAI Grok", "AI", "API key"),
    "api.groq.com": ("groq", "Groq", "AI", "API key"),
    "openrouter.ai": ("openrouter", "OpenRouter", "AI", "API key"),
    "oauth2.googleapis.com": ("google-oauth", "Google OAuth", "Authentication", "OAuth client credentials"),
    "openidconnect.googleapis.com": ("google-oauth", "Google OAuth", "Authentication", "OAuth client credentials"),
    "api.razorpay.com": ("razorpay", "Razorpay", "Payments", "API credentials"),
}

MODULE_HINTS = {
    "adr.py": ("ADR Monitor", "Fetch Indian ADR quotes, listings and history for the ADR desk."),
    "global_markets.py": ("Global Markets", "Fetch the enabled global indices, FX, commodities, crypto and macro instruments."),
    "market_intel.py": ("Market Intel", "Ingest and rank market news used by Market Intelligence and carry context."),
    "desk_outside.py": ("Desk Outside", "Fetch market-news context and fallback constituent prices for the desk."),
    "fii_dii_service.py": ("FII / DII", "Fetch official FII and DII flows shown on the desk."),
    "holiday_calendar.py": ("NSE Holidays", "Fetch and validate NSE's published Equity trading-holiday calendar."),
    "cas_indicative_nse.py": ("CAS Indicative", "Read NSE indicative close data during the closing auction window."),
    "cas_bridge.py": ("CAS Auto Trade", "Resolve the server public IP for broker API access."),
    "notifier.py": ("Notifications", "Deliver configured StrikLenz alerts to Telegram."),
    "kite_maintenance.py": ("Broker Maintenance", "Read broker maintenance bulletins for desk availability."),
    "desk_llm.py": ("Desk AI", "Configure the optional AI provider used by Desk AI."),
    "desk_guide.py": ("Desk AI", "Generate the optional Desk AI market guide."),
}


def classify_external_url(raw_url: str) -> Optional[Dict[str, str]]:
    try:
        parsed = urlparse(str(raw_url or ""))
    except Exception:
        return None
    host = (parsed.hostname or "").lower()
    meta = HOSTS.get(host)
    if not meta:
        return None
    provider_id, provider, category, auth = meta
    endpoint = parsed.path or "/"
    if provider_id == "telegram":
        match = re.match(r"^/bot[^/]+/(sendMessage|sendPhoto|sendDocument)(?:/.*)?$", endpoint)
        if match:
            endpoint = f"/bot{{token}}/{match.group(1)}"
        elif endpoint.startswith("/bot"):
            endpoint = "/bot{token}/<method>"
    elif provider_id == "razorpay":
        endpoint = re.sub(r"^(/v1/plans)/[^/]+$", r"\1/{plan_id}", endpoint)
        endpoint = re.sub(
            r"^(/v1/subscriptions)/[^/]+(/cancel)$",
            r"\1/{subscription_id}\2",
            endpoint,
        )
    return {
        "provider_id": provider_id,
        "provider": provider,
        "category": category,
        "auth": auth,
        "endpoint": endpoint,
        "host": "Broker API" if provider_id in {"kite-connect", "kite-login", "zerodha"} else host,
    }


def _clean_url(raw: str) -> str:
    return raw.rstrip(".,);]}")


def _source_rows() -> Iterable[Dict[str, Any]]:
    for path in ROOT.glob("*.py"):
        if path.name.startswith("test_") or path.name in {
            "desk_guide.py",
            "desk_llm.py",
            "external_api_registry.py",
            "notifier.py",
            "server.py",
        }:
            continue
        try:
            text = path.read_text(encoding="utf-8")
        except OSError:
            continue
        module, purpose = MODULE_HINTS.get(path.name, (path.stem.replace("_", " ").title(), "External service used by this backend module."))
        for raw in URL_RE.findall(text):
            url = _clean_url(raw)
            hit = classify_external_url(url)
            if not hit:
                continue
            yield {
                **hit,
                "method": "POST" if hit["endpoint"] == "/v1/scrape" else "GET",
                "module": module,
                "purpose": purpose,
                "code_references": [f"backend/{path.name}"],
                "enabled": True,
            }


def _provider_row(
    hit: Dict[str, str],
    endpoint: str,
    method: str,
    module: str,
    purpose: str,
    code_reference: str,
) -> Dict[str, Any]:
    return {
        **hit,
        "endpoint": endpoint,
        "method": method,
        "module": module,
        "purpose": purpose,
        "code_references": [code_reference],
        "enabled": True,
    }


def _server_api_rows() -> Iterable[Dict[str, Any]]:
    """Include explicit server integrations whose URLs are assembled at runtime."""
    routes = [
        (
            "https://oauth2.googleapis.com/token",
            "/token",
            "POST",
            "Google Sign-In",
            "Exchange the one-time Google authorization code for tokens.",
        ),
        (
            "https://openidconnect.googleapis.com/v1/userinfo",
            "/v1/userinfo",
            "GET",
            "Google Sign-In",
            "Verify the Google identity returned for member sign-in.",
        ),
        (
            "https://api.razorpay.com/v1/plans/",
            "/v1/plans/{plan_id}",
            "GET",
            "Membership Billing",
            "Verify the configured Razorpay plan before creating a subscription.",
        ),
        (
            "https://api.razorpay.com/v1/subscriptions",
            "/v1/subscriptions",
            "POST",
            "Membership Billing",
            "Create a member's Razorpay subscription checkout.",
        ),
        (
            "https://api.razorpay.com/v1/subscriptions/",
            "/v1/subscriptions/{subscription_id}/cancel",
            "POST",
            "Membership Billing",
            "Cancel the member's Razorpay subscription.",
        ),
    ]
    for raw_url, endpoint, method, module, purpose in routes:
        hit = classify_external_url(raw_url)
        if hit:
            yield _provider_row(hit, endpoint, method, module, purpose, "backend/server.py")


def _telegram_rows() -> Iterable[Dict[str, Any]]:
    hit = classify_external_url("https://api.telegram.org/")
    if hit:
        yield _provider_row(
            hit,
            "/bot{token}/sendMessage",
            "POST",
            "Notifications",
            "Deliver configured StrikLenz alerts to Telegram.",
            "backend/notifier.py",
        )


def _kite_rows() -> Iterable[Dict[str, Any]]:
    """Read the installed Kite SDK route table, then retain only methods used here."""
    try:
        from kiteconnect import KiteConnect
        routes = KiteConnect(api_key="registry")._routes
    except Exception:
        return []
    uses = [
        ("market.instruments.all", "GET", "OI Pulse", "Load the instrument master to resolve option-chain tokens.", "backend/oi_service.py"),
        ("market.instruments", "GET", "CAS Auto Trade", "Resolve eligible option contracts from the exchange instrument master.", "backend/cas_rule_expiry_automation/strike_resolver.py"),
        ("market.quote", "GET", "OI Pulse", "Fetch live OI, LTP and index quotes for the OI desk.", "backend/oi_service.py"),
        ("market.historical", "GET", "CAS Auto Trade", "Read historical candles for CAS rule evaluation and backtests.", "backend/cas_rule_expiry_automation/kite_client.py"),
        ("user.profile", "GET", "Broker Authentication", "Verify the connected Kite identity for its account-scoped session.", "backend/cas_rule_expiry_automation/kite_client.py"),
        ("portfolio.positions", "GET", "Positions", "Fetch the live broker book and P&L for Positions and its risk panels.", "backend/server.py"),
        ("orders", "GET", "Positions / Order Execution", "Read the broker order book for fills, pending entries, and protective-stop reconciliation.", "backend/server.py"),
        ("order.info", "GET", "Order Execution", "Read broker order history to reconcile protective and square-off orders.", "backend/order_execution_runtime.py"),
        ("trades", "GET", "Positions / Admin Journal", "Read today's broker fills for Positions and journal reconciliation.", "backend/server.py"),
        ("api.token", "POST", "Broker Authentication", "Exchange the broker request token for the daily access token.", "backend/server.py"),
        ("api.token.invalidate", "DELETE", "Broker Authentication", "Invalidate a daily Kite access token when the account disconnects.", "backend/cas_rule_expiry_automation/kite_client.py"),
        ("order.place", "POST", "CAS Auto Trade / Order Execution", "Place a configured CAS order or account-scoped protective/square-off order when explicitly armed.", "backend/cas_rule_expiry_automation/kite_client.py"),
        ("order.cancel", "DELETE", "CAS Auto Trade / Order Execution", "Cancel a pending broker order after the workflow requests and verifies cancellation.", "backend/order_execution_runtime.py"),
    ]
    out = []
    for route_key, method, module, purpose, ref in uses:
        endpoint = routes.get(route_key)
        if endpoint:
            out.append({
                "provider_id": "kite-connect", "provider": "Broker API", "category": "Broker / Market Data",
                "auth": "App credentials", "host": "Broker API", "endpoint": endpoint,
                "method": method, "module": module, "purpose": purpose, "code_references": [ref], "enabled": True,
            })
    out.append(_provider_row(
        {
            "provider_id": "kite-connect",
            "provider": "Broker API",
            "category": "Broker / Market Data",
            "auth": "App credentials",
            "host": "ws.kite.trade",
        },
        "wss://ws.kite.trade",
        "WS",
        "OI Tracker / Order Execution",
        "Stream live market ticks and account-scoped order updates; WebSocket frames are not part of HTTP telemetry.",
        "backend/oi_tracker.py",
    ))
    return out


async def _configured_desk_llm_rows(db) -> List[Dict[str, Any]]:
    """List the actual OpenAI-compatible route for built-in and custom providers."""
    try:
        from desk_llm import env_llm, list_providers

        providers = await list_providers(db)
        providers.append({**env_llm(), "name": "Environment Desk AI", "id": "env"})
    except Exception:
        return []

    rows = []
    for provider in providers:
        base_url = str(provider.get("base_url") or "").strip().rstrip("/")
        try:
            parsed = urlparse(base_url)
        except Exception:
            continue
        host = (parsed.hostname or "").lower()
        if parsed.scheme not in {"http", "https"} or not host:
            continue
        hit = classify_external_url(base_url)
        if hit is None:
            slug = re.sub(r"[^a-z0-9]+", "-", host).strip("-")[:48] or "provider"
            hit = {
                "provider_id": f"desk-llm-{slug}",
                "provider": str(provider.get("name") or host)[:90],
                "category": "AI",
                "auth": "API key",
                "host": host,
            }
        endpoint = f"{parsed.path.rstrip('/')}/chat/completions"
        rows.append(_provider_row(
            hit,
            endpoint,
            "POST",
            "Desk AI",
            "Generate the optional market briefing using the selected OpenAI-compatible provider.",
            "backend/desk_guide.py",
        ))
    return rows


async def _configured_market_intel_rows(db) -> List[Dict[str, Any]]:
    """Include live admin-configured/custom news sources, not only bundled templates."""
    if db is None:
        return []
    try:
        docs = await db.mi_sources.find({}, {"_id": 0, "api_key_enc": 0, "bearer_enc": 0, "headers_secret": 0}).to_list(length=200)
    except Exception:
        return []
    rows = []
    for doc in docs:
        url = str(doc.get("endpoint") or doc.get("url") or "").strip()
        hit = classify_external_url(url)
        if not hit:
            parsed = urlparse(url)
            host = (parsed.hostname or "").lower()
            if not host:
                continue
            slug = re.sub(r"[^a-z0-9]+", "-", host).strip("-")[:48]
            hit = {"provider_id": f"market-intel-{slug}", "provider": str(doc.get("name") or host)[:90], "category": "News", "auth": "Configured secret" if doc.get("api_key_enc") or doc.get("bearer_enc") else "Public", "host": host, "endpoint": parsed.path or "/"}
        rows.append({
            **hit,
            "method": str(doc.get("method") or "GET").upper(),
            "module": "Market Intel",
            "purpose": "Fetch the configured news/feed source for Market Intelligence and carry context.",
            "code_references": ["backend/market_intel.py"],
            "enabled": bool(doc.get("enabled")),
        })
    return rows


def _merge_rows(rows: Iterable[Dict[str, Any]]) -> List[Dict[str, Any]]:
    merged: Dict[tuple, Dict[str, Any]] = {}
    for row in rows:
        key = (row["provider_id"], row["endpoint"], row.get("method", "GET"))
        if key not in merged:
            merged[key] = {**row, "modules": [row["module"]], "purposes": [row["purpose"]]}
            continue
        cur = merged[key]
        for name in ("module",):
            if row[name] not in cur["modules"]:
                cur["modules"].append(row[name])
        if row["purpose"] not in cur["purposes"]:
            cur["purposes"].append(row["purpose"])
        cur["code_references"] = sorted(set(cur["code_references"] + row["code_references"]))
    return sorted(merged.values(), key=lambda r: (r["provider"], r["endpoint"], r["method"]))


async def _telemetry(db, rows: List[Dict[str, Any]]) -> Dict[tuple, Dict[str, Any]]:
    if db is None:
        return {}
    start = datetime.combine(datetime.now(IST).date(), time.min, tzinfo=IST).astimezone(timezone.utc).isoformat()
    telemetry = db.external_api_telemetry
    stats: Dict[tuple, Dict[str, Any]] = {}
    try:
        pipeline = [
            {"$match": {"ts": {"$gte": start}}},
            {"$group": {
                "_id": {
                    "provider_id": "$provider_id",
                    "endpoint": "$endpoint",
                    "method": {"$ifNull": ["$method", "GET"]},
                },
                "requests_today": {"$sum": 1},
                "errors_today": {"$sum": {"$cond": [{"$eq": ["$ok", False]}, 1, 0]}},
                "latency_total": {"$sum": {"$ifNull": ["$latency_ms", 0]}},
                "last_request": {"$max": "$ts"},
                "last_success": {"$max": {"$cond": [{"$eq": ["$ok", True]}, "$ts", None]}},
                "last_error": {"$max": {"$cond": [{"$eq": ["$ok", False]}, "$ts", None]}},
            }},
        ]
        grouped = await telemetry.aggregate(pipeline).to_list(length=max(len(rows) * 2, 100))
        for item in grouped:
            key = (
                item.get("_id", {}).get("provider_id"),
                item.get("_id", {}).get("endpoint"),
                str(item.get("_id", {}).get("method") or "GET").upper(),
            )
            count = int(item.get("requests_today") or 0)
            stats[key] = {
                "requests_today": count,
                "errors_today": int(item.get("errors_today") or 0),
                "avg_latency_ms": round(float(item.get("latency_total") or 0) / count) if count else None,
                "last_request": item.get("last_request"),
                "last_success": item.get("last_success"),
                "last_error": item.get("last_error"),
            }
    except (AttributeError, TypeError):
        # Keep compatibility with lightweight test doubles and older Mongo clients.
        docs = await telemetry.find({"ts": {"$gte": start}}, {"_id": 0}).sort("ts", -1).to_list(length=20_000)
        for doc in docs:
            key = (
                doc.get("provider_id"),
                doc.get("endpoint"),
                str(doc.get("method") or "GET").upper(),
            )
            entry = stats.setdefault(key, {
                "requests_today": 0, "errors_today": 0, "latency_total": 0,
                "last_request": None, "last_success": None, "last_error": None,
            })
            entry["requests_today"] += 1
            entry["errors_today"] += int(not doc.get("ok"))
            entry["latency_total"] += float(doc.get("latency_ms") or 0)
            entry["last_request"] = entry["last_request"] or doc.get("ts")
            if doc.get("ok") and entry["last_success"] is None:
                entry["last_success"] = doc.get("ts")
            if not doc.get("ok") and entry["last_error"] is None:
                entry["last_error"] = doc.get("ts")
        for entry in stats.values():
            count = entry.pop("requests_today")
            entry["requests_today"] = count
            entry["avg_latency_ms"] = round(entry.pop("latency_total") / count) if count else None

    recent: Dict[tuple, List[dict]] = defaultdict(list)
    # The detail view only renders the latest 12 samples per endpoint. Keep
    # this bounded to avoid transferring thousands of unrelated telemetry rows.
    recent_limit = max(len(rows) * 4, 120)
    try:
        recent_docs = await telemetry.find(
            {"ts": {"$gte": start}},
            {"_id": 0},
        ).sort("ts", -1).to_list(length=recent_limit)
    except (AttributeError, TypeError):
        recent_docs = []
    for doc in recent_docs:
        key = (
            doc.get("provider_id"),
            doc.get("endpoint"),
            str(doc.get("method") or "GET").upper(),
        )
        if len(recent[key]) < 12:
            recent[key].append(doc)

    out: Dict[tuple, Dict[str, Any]] = {}
    for row in rows:
        key = (
            row["provider_id"],
            row["endpoint"],
            str(row.get("method") or "GET").upper(),
        )
        aggregate = stats.get(key)
        samples = recent.get(key, [])
        requests = int(aggregate.get("requests_today") or 0) if aggregate else 0
        errors = int(aggregate.get("errors_today") or 0) if aggregate else 0
        latency = aggregate.get("avg_latency_ms") if aggregate else None
        if not requests:
            status = "unknown"
        elif errors >= 3 or (errors / requests) >= 0.2:
            status = "failed"
        elif errors or (latency is not None and latency > 1500):
            status = "warning"
        else:
            status = "healthy"
        out[(row["provider_id"], row["endpoint"], row["method"])] = {
            "requests_today": requests, "errors_today": errors, "avg_latency_ms": latency,
            "status": status, "last_request": aggregate.get("last_request") if aggregate else None,
            "last_success": aggregate.get("last_success") if aggregate else None,
            "last_error": aggregate.get("last_error") if aggregate else None,
            "recent_requests": samples[:12],
        }
    return out


async def build_registry(db) -> Dict[str, Any]:
    rows = _merge_rows([
        *_source_rows(),
        *_server_api_rows(),
        *_telegram_rows(),
        *_kite_rows(),
        *(await _configured_desk_llm_rows(db)),
        *(await _configured_market_intel_rows(db)),
    ])
    metrics = await _telemetry(db, rows)
    for row in rows:
        row.update(metrics.get((row["provider_id"], row["endpoint"], row["method"]), {
            "requests_today": 0, "errors_today": 0, "avg_latency_ms": None, "status": "unknown",
            "last_request": None, "last_success": None, "last_error": None, "recent_requests": [],
        }))
    providers: Dict[str, Dict[str, Any]] = {}
    for row in rows:
        provider = providers.setdefault(row["provider_id"], {
            "id": row["provider_id"], "name": row["provider"], "category": row["category"], "auth": row["auth"],
            "host": row["host"], "endpoints": [], "modules": [], "code_references": [],
        })
        provider["endpoints"].append(row)
        provider["modules"] = sorted(set(provider["modules"] + row["modules"]))
        provider["code_references"] = sorted(set(provider["code_references"] + row["code_references"]))
    for provider in providers.values():
        endpoints = provider["endpoints"]
        provider["requests_today"] = sum(x["requests_today"] for x in endpoints)
        provider["errors_today"] = sum(x["errors_today"] for x in endpoints)
        live = [x for x in endpoints if x["avg_latency_ms"] is not None]
        provider["avg_latency_ms"] = round(sum(x["avg_latency_ms"] for x in live) / len(live)) if live else None
        states = {x["status"] for x in endpoints}
        provider["status"] = "failed" if "failed" in states else "warning" if "warning" in states else "healthy" if "healthy" in states else "unknown"
    endpoint_metrics = rows
    # Source discovery only means tracked; count active providers from request telemetry.
    summary = {
        "providers": len(providers), "endpoints": len(rows),
        "modules": len({m for row in rows for m in row["modules"]}),
        "active": sum(p["requests_today"] > 0 for p in providers.values()),
        "healthy": sum(p["status"] == "healthy" for p in providers.values()),
        "warning": sum(p["status"] == "warning" for p in providers.values()), "failed": sum(p["status"] == "failed" for p in providers.values()),
        "requests_today": sum(x["requests_today"] for x in endpoint_metrics), "errors_today": sum(x["errors_today"] for x in endpoint_metrics),
    }
    latencies = [x["avg_latency_ms"] for x in endpoint_metrics if x["avg_latency_ms"] is not None]
    summary["avg_latency_ms"] = round(sum(latencies) / len(latencies)) if latencies else None
    return {"summary": summary, "providers": sorted(providers.values(), key=lambda p: p["name"]), "endpoints": rows, "generated_at": datetime.now(timezone.utc).isoformat()}
