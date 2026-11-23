import oi_service
from oi_service import INDEX_CONFIG, KiteService, merge_index_config


def test_merge_extra_without_name_field():
    try:
        merge_index_config({
            "GOLD": {
                "quote_symbol": "MCX:GOLD26AUGFUT",
                "segment": "MCX-OPT",
                "quote_kind": "mcx_fut",
                "step": 100,
            }
        })
        assert INDEX_CONFIG["GOLD"]["name"] == "GOLD"
        assert INDEX_CONFIG["GOLD"]["strikes_around_atm"] == 25
        assert INDEX_CONFIG["GOLD"]["session_group"] == "mcx_non_agri"
        assert INDEX_CONFIG["NIFTY"]["quote_symbol"] == "NSE:NIFTY 50"
        merge_index_config({
            "SILVER": {
                "segment": "MCX-OPT",
                "quote_kind": "mcx_fut",
                "step": 250,
            }
        })
        assert INDEX_CONFIG["SILVER"]["quote_kind"] == "mcx_fut"
        assert INDEX_CONFIG["SILVER"]["name"] == "SILVER"
    finally:
        merge_index_config({})
        assert "GOLD" not in INDEX_CONFIG
        assert "SILVER" not in INDEX_CONFIG


def test_option_chain_accepts_mcx_without_opt_suffix():
    pd = __import__("pytest").importorskip("pandas")

    class Holder:
        instruments_df = pd.DataFrame([
            {"name": "GOLD", "instrument_type": "CE", "segment": "MCX", "expiry": "2026-08-20", "strike": 100000},
            {"name": "GOLD", "instrument_type": "PE", "segment": "MCX", "expiry": "2026-08-20", "strike": 100000},
            {"name": "GOLD", "instrument_type": "FUT", "segment": "MCX-FUT", "expiry": "2026-08-20", "strike": 0},
        ])

    df = KiteService._option_chain_df(Holder(), {"name": "GOLD", "segment": "MCX-OPT"})
    assert df is not None and not df.empty
    assert set(df["instrument_type"]) <= {"CE", "PE"}


def test_snapshot_fetches_the_full_ui_selectable_strike_window(monkeypatch):
    pd = __import__("pytest").importorskip("pandas")

    class FakeKite:
        def __init__(self):
            self.quoted_tokens = []

        def quote(self, tokens):
            self.quoted_tokens = list(tokens)
            return {token: {"oi": 1000, "last_price": 12.5, "volume": 10} for token in tokens}

    rows = []
    symbol_to_token = {}
    token_to_symbol = {}
    for offset in range(-25, 26):
        strike = 25000 + offset * 50
        for option_type in ("CE", "PE"):
            symbol = f"NIFTY26DEC{strike}{option_type}"
            token = len(rows) + 1
            rows.append({
                "name": "NIFTY",
                "instrument_type": option_type,
                "segment": "NFO-OPT",
                "expiry": "2026-12-29",
                "strike": strike,
                "tradingsymbol": symbol,
            })
            symbol_to_token[symbol] = token
            token_to_symbol[token] = symbol

    monkeypatch.setattr(oi_service, "INDEX_CONFIG", {
        "NIFTY": {
            "name": "NIFTY",
            "quote_symbol": "NSE:NIFTY 50",
            "segment": "NFO-OPT",
            "step": 50,
            "strikes_around_atm": 15,
        },
    })
    service = object.__new__(KiteService)
    service._loaded = True
    service.instruments_df = pd.DataFrame(rows)
    service.instrument_token_map = symbol_to_token
    service.token_to_symbol = token_to_symbol
    service.kite = FakeKite()
    service._quote_index = lambda _cfg: ("NSE:NIFTY 50", 25000, {})
    service._get_india_vix = lambda: 0.0

    snapshot = service.get_snapshot("NIFTY", expiry="2026-12-29")

    assert snapshot is not None
    assert len(snapshot["strikes"]) == 51
    assert snapshot["strikes"][0]["strike"] == 23750
    assert snapshot["strikes"][-1]["strike"] == 26250
    assert len(service.kite.quoted_tokens) == 102
