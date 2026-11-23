"""Global Markets routes.  Quotes are served from the centralized background cache."""
from typing import Any, Dict

from fastapi import Depends, HTTPException
from pydantic import BaseModel

def _public_overview(payload: Dict[str, Any]) -> Dict[str, Any]:
    """Expose display data and preferences only, never provider configuration."""
    result = dict(payload)
    result["items"] = [
        {key: value for key, value in item.items() if key not in {"source", "provider", "providerSymbol"}}
        for item in payload.get("items", [])
    ]
    prefs = payload.get("prefs") or {}
    result["prefs"] = {
        key: prefs[key]
        for key in ("enabled", "session_timeline_enabled")
        if key in prefs
    }
    return result


class InstrumentConfigIn(BaseModel):
    instruments: list[dict] = []
    fmp_api_key: str | None = None
    clear_fmp_key: bool = False
    enabled: bool | None = None
    session_timeline_enabled: bool | None = None


def mount(api_router, *, require_desk_user, require_admin, require_member_feature=None):
    import global_markets

    def _db():
        import server
        return server.db

    member_feature = (
        Depends(require_member_feature("global_markets"))
        if require_member_feature else True
    )

    @api_router.get("/global-markets/instruments")
    async def global_market_instruments(
        _user: str = Depends(require_desk_user),
        _feature=member_feature,
    ):
        return {
            "items": [
                {key: value for key, value in item.items() if key not in {"provider", "providerSymbol"}}
                for item in global_markets.instruments()
            ]
        }

    @api_router.get("/global-markets/config")
    async def global_market_config(_admin: bool = Depends(require_admin)):
        return {
            "items": await global_markets.configured_instruments(_db()),
            "prefs": global_markets.public_prefs(await global_markets.load_prefs(_db())),
        }

    @api_router.post("/global-markets/config")
    async def global_market_config_save(payload: InstrumentConfigIn, _admin: bool = Depends(require_admin)):
        db = _db()
        if db is None:
            raise HTTPException(503, "DB unavailable")
        prefs = await global_markets.save_prefs(
            db,
            {
                "fmp_api_key": payload.fmp_api_key,
                "clear_fmp_key": payload.clear_fmp_key,
                **({"enabled": payload.enabled} if payload.enabled is not None else {}),
                **(
                    {"session_timeline_enabled": payload.session_timeline_enabled}
                    if payload.session_timeline_enabled is not None
                    else {}
                ),
            },
        )
        return {"items": await global_markets.save_instrument_config(db, payload.instruments), "prefs": prefs}

    @api_router.post("/global-markets/test")
    async def global_market_test(_admin: bool = Depends(require_admin)):
        if (await global_markets.load_prefs(_db())).get("enabled") is False:
            return {"ok": False, "error": "Global Markets is disabled; no provider request was made"}
        providers = await global_markets.enabled_provider_items(_db())
        if not providers["fmp"]:
            return {"ok": False, "error": "No enabled instruments are assigned to FMP; no provider request was made"}
        return await global_markets.test_fmp_connection(_db())

    @api_router.get("/global-markets/overview")
    async def global_market_overview(
        _user: str = Depends(require_desk_user),
        _feature=member_feature,
    ):
        return _public_overview(await global_markets.overview(_db()))

    @api_router.get("/global-markets/status")
    async def global_market_status(
        _user: str = Depends(require_desk_user),
        _feature=member_feature,
    ):
        prefs = await global_markets.load_prefs(_db())
        return {"enabled": prefs.get("enabled") is not False}
