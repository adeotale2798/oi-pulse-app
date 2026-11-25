import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import AdminDialogNavigation from "@/components/AdminDialogNavigation";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { toast } from "sonner";
import { Pencil, Power, Trash2 } from "lucide-react";
import GlobalMarketsSettings from "@/components/GlobalMarketsSettings";
import { ADR_DAILY_BUDGET_MESSAGE, getAdrPollFeedback, isPositiveAdrThreshold } from "@/lib/adrAdmin";

const blank = {
  company_name: "", indian_symbol: "", adr_symbol: "", exchange: "NYSE",
  sector: "IT", adr_ratio: "1:1", currency: "USD", provider_symbol: "",
  enabled: true, market_intelligence_enabled: true, notification_enabled: true,
};

export default function AdrAdminModal({ open, onOpenChange }) {
  const [prefs, setPrefs] = useState(null);
  const [items, setItems] = useState([]);
  const [keyDraft, setKeyDraft] = useState("");
  const [form, setForm] = useState(blank);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    const { data } = await api.get("/adrs/config");
    setPrefs(data?.prefs || null);
    setItems(data?.items || []);
    setKeyDraft("");
  };

  useEffect(() => {
    if (!open) return;
    load().catch(() => {
      // Keep the combined Global Markets settings usable when optional ADR data is unavailable.
      setPrefs({});
      toast.error("Could not load Global Markets settings");
    });
  }, [open]);

  const savePrefs = async (patch) => {
    setBusy(true);
    try {
      const { data } = await api.post("/adrs/config", patch);
      setPrefs(data?.prefs || null);
      toast.success("Global Markets settings saved");
    } catch (e) {
      toast.error(e?.response?.data?.detail || "Save failed");
    } finally { setBusy(false); }
  };

  const test = async () => {
    try {
      const { data } = await api.post("/adrs/test");
      if (data?.ok) toast.success("Connected");
      else {
        toast.error(
          data?.error === "daily_budget_exhausted"
            ? ADR_DAILY_BUDGET_MESSAGE
            : data?.error || "Connection Failed"
        );
      }
    } catch (e) {
      toast.error(e?.response?.data?.detail || "Connection Failed");
    }
  };

  const pollNow = async () => {
    try {
      const { data } = await api.post("/adrs/poll");
      const feedback = getAdrPollFeedback(data);
      toast[feedback.tone](feedback.message);
    } catch (e) {
      toast.error(e?.response?.data?.detail || "ADR poll failed");
    }
  };

  const saveAlertThresholds = () => {
    const largeMove = prefs?.large_move_threshold_percent;
    const bankingMove = prefs?.banking_move_threshold_percent;
    if (!isPositiveAdrThreshold(largeMove) || !isPositiveAdrThreshold(bankingMove)) {
      toast.error("Both alert thresholds must be finite numbers greater than 0.");
      return;
    }
    savePrefs({
      large_move_threshold_percent: largeMove,
      banking_move_threshold_percent: bankingMove,
    });
  };

  const saveItem = async () => {
    setBusy(true);
    try {
      await api.post("/adrs/items", { ...form, provider_symbol: form.provider_symbol || form.adr_symbol });
      toast.success("ADR saved");
      setForm(blank);
      await load();
    } catch (e) {
      toast.error(e?.response?.data?.detail || "Could not save Global Markets");
    } finally { setBusy(false); }
  };

  if (!prefs && open) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent><DialogHeader><DialogTitle className="flex items-center gap-2">Global Markets<AdminDialogNavigation /></DialogTitle></DialogHeader><div className="text-sm text-slate-500">Loading…</div></DialogContent>
      </Dialog>
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-testid="adr-admin-modal" className="w-[min(94vw,48rem)] max-w-3xl max-h-[90vh] overflow-y-auto overflow-x-hidden min-w-0 max-md:left-0 max-md:top-0 max-md:translate-x-0 max-md:translate-y-0 max-md:w-screen max-md:max-w-none max-md:h-[100dvh] max-md:max-h-[100dvh] max-md:rounded-none max-md:px-4 max-md:pt-[calc(env(safe-area-inset-top)+1rem)] max-md:pb-[max(1rem,env(safe-area-inset-bottom))]">
        <DialogHeader>
          <DialogTitle className="flex items-center justify-center gap-2">Global Markets<AdminDialogNavigation /></DialogTitle>
          <DialogDescription className="mx-auto max-w-2xl text-center">Global Markets can use Twelve Data or Financial Modeling Prep per instrument. ADR Monitor uses the Indian ADR universe and Twelve Data. API keys stay in the vault and are never returned to the browser.</DialogDescription>
        </DialogHeader>

        <GlobalMarketsSettings active={open} />

        <section className="space-y-2 rounded-md border p-3">
          <div className="text-[11px] font-semibold uppercase tracking-widest">ADR Provider</div>
          <div className="text-xs">Provider: Twelve Data · Key: <span data-testid="adr-key-status">{prefs?.api_key_configured ? "Configured" : "Not Configured"}</span></div>
          <div>
            <Label className="text-xs">Replace API key</Label>
            <Input data-testid="adr-api-key" type="password" autoComplete="off" value={keyDraft} onChange={(e) => setKeyDraft(e.target.value)} placeholder="Leave blank to keep current key" className="font-mono text-xs mt-1" />
          </div>
          <div className="flex items-center gap-2">
            <Switch checked={prefs?.enabled !== false} onCheckedChange={(ck) => savePrefs({ enabled: !!ck })} />
            <span className="text-xs">Use ADR Monitor</span>
          </div>
          <div>
            <Label className="text-xs">Polling interval (seconds)</Label>
            <Input type="number" min={600} step={60} className="h-8 mt-1" value={prefs?.poll_interval_seconds ?? 600} onChange={(e) => setPrefs({ ...prefs, poll_interval_seconds: e.target.value === "" ? "" : Number(e.target.value) })} />
            <p className="text-[10px] text-slate-500 mt-1">Minimum 600 seconds. ADRs poll only while US equities are open. Twelve Data Basic allows 8 credits/min and 800/day; ADR and Global Markets share that quota.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => {
              if (!Number.isInteger(Number(prefs.poll_interval_seconds)) || Number(prefs.poll_interval_seconds) < 600) {
                toast.error("Polling interval must be at least 600 seconds.");
                return;
              }
              const patch = { poll_interval_seconds: prefs.poll_interval_seconds };
              if (keyDraft.trim()) patch.api_key = keyDraft.trim();
              savePrefs(patch).then(() => { setKeyDraft(""); });
            }}>Save provider</Button>
            <Button type="button" size="sm" variant="outline" data-testid="adr-test-api" onClick={test}>Test API Connection</Button>
            <Button type="button" size="sm" variant="outline" onClick={() => savePrefs({ discover: true }).then(load)}>Sync ADR Monitor</Button>
            <Button type="button" size="sm" variant="outline" disabled={busy} onClick={pollNow}>Poll now</Button>
          </div>
        </section>

        <section className="space-y-2 rounded-md border p-3">
          <div className="text-[11px] font-semibold uppercase tracking-widest">Market Session</div>
          <p className="text-xs text-slate-600">US timezone America/New_York · 09:30–16:00 ET (DST automatic). ADR polling is disabled outside this session.</p>
        </section>

        <section className="space-y-2 rounded-md border p-3">
          <div className="text-[11px] font-semibold uppercase tracking-widest">Alert Settings</div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label className="text-xs">Large move %</Label>
              <Input type="number" min="0.1" step="0.1" className="h-8 mt-1" value={prefs?.large_move_threshold_percent ?? 5} onChange={(e) => setPrefs({ ...prefs, large_move_threshold_percent: e.target.value === "" ? "" : Number(e.target.value) })} />
            </div>
            <div>
              <Label className="text-xs">Banking threshold %</Label>
              <Input type="number" min="0.1" step="0.1" className="h-8 mt-1" value={prefs?.banking_move_threshold_percent ?? 5} onChange={(e) => setPrefs({ ...prefs, banking_move_threshold_percent: e.target.value === "" ? "" : Number(e.target.value) })} />
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Switch checked={prefs?.notifications_enabled !== false} onCheckedChange={(ck) => savePrefs({ notifications_enabled: !!ck })} />
            <span className="text-xs">Notifications</span>
          </div>
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={saveAlertThresholds}>Save alerts</Button>
        </section>

        <section className="space-y-2">
          <div className="text-[11px] font-semibold uppercase tracking-widest">ADR Universe</div>
          <div className="overflow-x-hidden border rounded-sm text-[11px]">
            <table className="w-full table-fixed">
              <thead className="bg-slate-50 text-[10px] uppercase text-slate-500">
                <tr>
                  {["Company", "Indian", "ADR", "Exch", "On", ""].map((h) => (
                    <th key={h || "act"} className="text-left px-1.5 py-1">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {items.map((it) => (
                  <tr key={it.id} className="border-t">
                    <td className="px-1.5 py-1 truncate" title={`${it.company_name} · ${it.sector} · ${it.adr_ratio}`}>{it.company_name}</td>
                    <td className="px-1.5 py-1 font-mono-data truncate">{it.indian_symbol}</td>
                    <td className="px-1.5 py-1 font-mono-data truncate">{it.adr_symbol}</td>
                    <td className="px-1.5 py-1 truncate">{it.exchange}</td>
                    <td className="px-1.5 py-1">{it.enabled ? "On" : "Off"}</td>
                    <td className="px-1 py-1">
                      <div className="inline-flex items-center justify-end gap-0.5">
                        <button type="button" className="h-8 w-8 inline-flex items-center justify-center rounded text-sky-700 hover:bg-sky-50" title="Edit" aria-label={`Edit ${it.adr_symbol}`} data-testid={`adr-edit-${it.id}`} onClick={() => setForm(it)}>
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button type="button" className={`h-8 w-8 inline-flex items-center justify-center rounded hover:bg-slate-50 ${it.enabled ? "text-emerald-700" : "text-slate-400"}`} title={it.enabled ? "Disable" : "Enable"} aria-label={`${it.enabled ? "Disable" : "Enable"} ${it.adr_symbol}`} data-testid={`adr-toggle-${it.id}`} onClick={() => api.post(`/adrs/items/${it.id}/toggle`).then(load)}>
                          <Power className="w-3.5 h-3.5" />
                        </button>
                        <button type="button" className="h-8 w-8 inline-flex items-center justify-center rounded text-rose-700 hover:bg-rose-50" title="Delete" aria-label={`Delete ${it.adr_symbol}`} data-testid={`adr-delete-${it.id}`} onClick={() => api.delete(`/adrs/items/${it.id}`).then(load)}>
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {["company_name", "indian_symbol", "adr_symbol", "exchange", "sector", "adr_ratio"].map((k) => (
              <div key={k}>
                <Label className="text-xs capitalize">{k.replaceAll("_", " ")}</Label>
                <Input className="h-8 mt-1" value={form[k] || ""} onChange={(e) => setForm({ ...form, [k]: e.target.value })} data-testid={`adr-form-${k}`} />
              </div>
            ))}
          </div>
          <Button type="button" size="sm" data-testid="adr-add" disabled={busy} onClick={saveItem}>+ Add ADR</Button>
        </section>
      </DialogContent>
    </Dialog>
  );
}
