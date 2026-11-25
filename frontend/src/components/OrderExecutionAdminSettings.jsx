import { useCallback, useEffect, useState } from "react";
import { Loader2, Save } from "lucide-react";
import { toast } from "sonner";
import { API, api } from "@/lib/api";

const cardClass = "rounded-2xl border border-slate-200 bg-white p-4 sm:p-6";
const inputClass = "w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-100";
const apiBaseUrl = String(API || "").replace(/\/+$/, "");
const postbackUrl = `${apiBaseUrl || "/api"}/order-execution/kite-postback`;
const postbackUsesLoopback = /^https?:\/\/(?:localhost|127(?:\.\d{1,3}){3}|\[::1\])(?::\d+)?(?:\/|$)/i.test(postbackUrl);
const postbackUsesPublicHttps = /^https:\/\//i.test(postbackUrl) && !postbackUsesLoopback;

function ToggleRow({ label, hint, checked, onChange, disabled = false }) {
  return (
    <label className="flex items-start justify-between gap-4 border-t border-slate-100 py-3">
      <span>
        <span className="block text-sm font-semibold text-slate-800">{label}</span>
        {hint && <span className="mt-0.5 block text-xs text-slate-500">{hint}</span>}
      </span>
      <input
        type="checkbox"
        className="mt-1 h-4 w-4 accent-emerald-700"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
    </label>
  );
}

function NumberField({ label, value, min, max, step = "any", onChange }) {
  return (
    <label className="block">
      <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-500">{label}</span>
      <input
        className={inputClass}
        type="number"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}

function TextListField({ label, values, onChange, hint }) {
  return (
    <label className="block">
      <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-500">{label}</span>
      <input
        className={inputClass}
        value={values.join(", ")}
        onChange={(event) => onChange(event.target.value.split(",").map((item) => item.trim().toUpperCase()).filter(Boolean))}
      />
      {hint && <span className="mt-1 block text-[11px] text-slate-400">{hint}</span>}
    </label>
  );
}

function CheckList({ label, options, values, onChange }) {
  return (
    <fieldset>
      <legend className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">{label}</legend>
      <div className="flex flex-wrap gap-x-5 gap-y-2">
        {options.map((option) => (
          <label key={option} className="inline-flex items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              className="h-4 w-4 accent-emerald-700"
              checked={values.includes(option)}
              onChange={(event) => onChange(
                event.target.checked
                  ? [...values, option]
                  : values.filter((value) => value !== option)
              )}
            />
            {option}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function validatePolicy(settings, liveReadiness) {
  const errors = [];
  const finite = (value) => Number.isFinite(Number(value));
  const kill = settings.kill_switch;
  const auto = settings.auto_rm;
  if (!finite(kill.atm_exclusion_percentage)
    || Number(kill.atm_exclusion_percentage) < 0
    || Number(kill.atm_exclusion_percentage) > Number(kill.maximum_atm_exclusion_percentage)) {
    errors.push("Default ATM exclusion must be between 0 and its maximum account band.");
  }
  if (!finite(kill.maximum_atm_exclusion_percentage)
    || Number(kill.maximum_atm_exclusion_percentage) > 10) {
    errors.push("Maximum account ATM band must be between the default and 10%.");
  }
  if (!finite(auto.minimum_multiplier)
    || !finite(auto.multiplier)
    || !finite(auto.maximum_multiplier)
    || Number(auto.minimum_multiplier) < 1
    || Number(auto.minimum_multiplier) > Number(auto.multiplier)
    || Number(auto.multiplier) > Number(auto.maximum_multiplier)
    || Number(auto.maximum_multiplier) > 20) {
    errors.push("Auto RM multiplier limits must satisfy 1 ≤ minimum ≤ default ≤ maximum ≤ 20.");
  }
  if (!finite(auto.additional_premium)
    || !finite(auto.maximum_additional_premium)
    || Number(auto.additional_premium) < 0
    || Number(auto.additional_premium) > Number(auto.maximum_additional_premium)
    || Number(auto.maximum_additional_premium) > 100000) {
    errors.push("Additional-premium defaults must be between 0 and the maximum account value.");
  }
  if (!Number.isInteger(Number(auto.limit_offset_ticks))
    || Number(auto.limit_offset_ticks) < 1
    || Number(auto.limit_offset_ticks) > 20) {
    errors.push("BUY limit offset must be a whole number from 1 to 20 ticks.");
  }
  if (settings.live_execution_allowed && !liveReadiness?.ready) {
    errors.push("Live execution cannot be enabled until every server, Admin, whitelist, and operational-verification gate is ready.");
  }
  return errors;
}

function draftReadiness(settings, liveReadiness) {
  const serverGateReady = liveReadiness?.gates?.find((gate) => gate.key === "server_gate")?.ready === true;
  return {
    ready: !!(
      settings?.live_execution_allowed
      && settings?.egress_ip_confirmed
      && settings?.operator_readiness_confirmed
      && serverGateReady
    ),
  };
}

export default function OrderExecutionAdminSettings({ onDirtyChange }) {
  const [settings, setSettings] = useState(null);
  const [savedSettings, setSavedSettings] = useState(null);
  const [defaults, setDefaults] = useState(null);
  const [liveReadiness, setLiveReadiness] = useState(null);
  const [health, setHealth] = useState(null);
  const [loading, setLoading] = useState(true);
  const [healthLoading, setHealthLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [healthError, setHealthError] = useState("");
  const hasUnsavedChanges = !!(
    settings
    && savedSettings
    && JSON.stringify(settings) !== JSON.stringify(savedSettings)
  );
  const currentValidationErrors = settings
    ? validatePolicy(settings, draftReadiness(settings, liveReadiness))
    : [];

  const update = useCallback((path, value) => {
    setSettings((current) => {
      if (!current) return current;
      const next = JSON.parse(JSON.stringify(current));
      const parts = path.split(".");
      let target = next;
      for (const part of parts.slice(0, -1)) target = target[part];
      target[parts[parts.length - 1]] = value;
      if (path === "operator_readiness_confirmed" && value === false) {
        target.live_execution_allowed = false;
      }
      return next;
    });
  }, []);

  const setPublicRollout = (enabled) => {
    setSettings((current) => {
      if (!current) return current;
      return {
        ...current,
        public_rollout_enabled: enabled,
      };
    });
  };

  const setFeaturePublicAccess = (feature, enabled) => {
    setSettings((current) => {
      if (!current) return current;
      return {
        ...current,
        public_rollout_enabled: enabled ? true : current.public_rollout_enabled,
        availability: {
          ...current.availability,
          [feature]: { ...current.availability[feature], public: enabled },
        },
      };
    });
  };

  const load = useCallback(async () => {
    setLoading(true);
    setHealthLoading(true);
    setHealthError("");
    // IP discovery can wait on external services; keep editable policy independent.
    const healthRequest = api.get("/order-execution/broker-health", { timeout: 10000 })
      .then(({ data }) => setHealth(data))
      .catch((healthRequestError) => {
        setHealth(null);
        setHealthError(healthRequestError?.response?.data?.detail || "Backend egress health is unavailable");
      })
      .finally(() => setHealthLoading(false));
    try {
      const { data } = await api.get("/admin/order-execution/settings");
      setSettings(data.settings);
      setSavedSettings(data.settings);
      setDefaults(data.defaults || null);
      setLiveReadiness(data.live_readiness || null);
    } catch (error) {
      toast.error(error?.response?.data?.detail || "Could not load Order Execution settings");
    } finally {
      setLoading(false);
    }
    void healthRequest;
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!hasUnsavedChanges) return undefined;
    const warnBeforeLeave = (event) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warnBeforeLeave);
    return () => window.removeEventListener("beforeunload", warnBeforeLeave);
  }, [hasUnsavedChanges]);

  useEffect(() => {
    onDirtyChange?.(hasUnsavedChanges);
  }, [hasUnsavedChanges, onDirtyChange]);

  const save = async () => {
    const errors = validatePolicy(settings, draftReadiness(settings, liveReadiness));
    if (errors.length) {
      toast.error("Fix the highlighted policy issues before saving");
      return;
    }
    setSaving(true);
    try {
      const { data } = await api.put("/admin/order-execution/settings", settings);
      setSettings(data.settings);
      setSavedSettings(data.settings);
      setLiveReadiness(data.live_readiness || liveReadiness);
      window.dispatchEvent(new CustomEvent("oi-order-execution-policy-saved"));
      toast.success("Order Execution settings saved");
    } catch (error) {
      toast.error(error?.response?.data?.detail || "Could not save Order Execution settings");
    } finally {
      setSaving(false);
    }
  };

  const resetDefaults = () => {
    if (!defaults) return;
    if (!window.confirm(
      "Reset the Admin Order Execution policy to its built-in defaults? This changes the policy/defaults only; it does not overwrite existing users' saved account settings. Save the policy to apply this reset.",
    )) return;
    setSettings(JSON.parse(JSON.stringify(defaults)));
  };

  if (loading) {
    return <div className="flex min-h-40 items-center justify-center text-sm text-slate-500"><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading Order Execution policy…</div>;
  }
  if (!settings) {
    return (
      <section className={cardClass} role="alert">
        <p className="text-sm text-rose-700">Order Execution policy is unavailable.</p>
        <button type="button" className="mt-3 rounded-lg border px-3 py-2 text-sm" onClick={load}>Retry</button>
      </section>
    );
  }

  const updateList = (path, values) => update(path, values);
  const kill = settings.kill_switch;
  const auto = settings.auto_rm;
  const serverGateReady = liveReadiness?.gates?.find((gate) => gate.key === "server_gate")?.ready === true;
  const publicFeatures = Object.values(settings.availability);
  const publicFeatureCount = publicFeatures.filter((feature) => feature.public).length;
  const allPublicAccess = settings.public_rollout_enabled
    && publicFeatures.length > 0
    && publicFeatureCount === publicFeatures.length;
  const publicAccess = !settings.public_rollout_enabled
    ? "Off"
    : publicFeatureCount === 0
      ? "On · no features selected"
      : allPublicAccess
      ? "All features"
      : `${publicFeatureCount} selected`;
  const readinessChecks = [
    { key: "server_gate", label: "Server Live gate is enabled", ready: serverGateReady },
    { key: "egress_ip_confirmation", label: "Admin confirmed the backend IP whitelist", ready: settings.egress_ip_confirmed },
    {
      key: "operator_readiness_confirmation",
      label: "Operator verified Kite credentials, whitelist, postback, and reconnect behavior",
      ready: settings.operator_readiness_confirmed,
    },
    { key: "admin_policy", label: "Admin has enabled Live execution", ready: settings.live_execution_allowed },
  ];
  const liveReady = readinessChecks.every((item) => item.ready);
  const nextAdminAction = !serverGateReady
    ? "Live unavailable—enable the server Live gate in deployment configuration."
    : !health?.backend_egress_ip
      ? "Backend egress IP is unavailable; resolve IP detection before asking users to whitelist it."
      : !settings.egress_ip_confirmed
        ? `Whitelist ${health.backend_egress_ip} in the Kite developer app, then confirm the whitelist above.`
        : !postbackUsesPublicHttps
          ? "Deploy a public HTTPS endpoint before operationally verifying Kite postback reachability."
          : !settings.operator_readiness_confirmed
            ? "Verify credentials, whitelist, postback reachability, and reconnect behavior with an approved test account; keep Live off during checks."
            : !settings.live_execution_allowed
              ? "Operational checks are recorded. Enable the Admin Live permission only when the staged rollout is approved."
              : "All Live gates are ready; roll out selectively and keep each account Monitor-only until its owner opts in.";

  return (
    <div className="space-y-5" data-testid="order-execution-admin-settings">
      <section className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4">
        <div>
          <h2 className="text-lg font-bold text-amber-950">ORDER EXECUTION</h2>
          <p className="mt-1 max-w-3xl text-xs leading-5 text-amber-900">
            Admin controls availability and limits. Each user must separately enable protection for their own account. New accounts always start OFF and Monitor-only.
          </p>
        </div>
        <div className="w-full rounded-xl border border-amber-200 bg-white/70 p-3 text-xs text-amber-950 sm:max-w-sm" role="status" data-testid="order-execution-policy-summary">
          <div>Public access: <strong>{publicAccess}</strong></div>
          <div className="mt-1">New accounts: <strong>OFF · Monitor-only</strong></div>
          <div className="mt-1">Live readiness: <strong>{liveReady ? "All gates ready" : "Unavailable"}</strong></div>
          {!liveReady && (
            <p className="mt-1 text-amber-800">
              {readinessChecks.filter((item) => !item.ready).map((item) => item.label).join(" · ")}
            </p>
          )}
          <p className="mt-2 border-t border-amber-200 pt-2 text-amber-900"><strong>Next action:</strong> {nextAdminAction}</p>
        </div>
      </section>

      {currentValidationErrors.length > 0 && (
        <section className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800" role="alert" data-testid="order-execution-policy-validation">
          <p className="font-semibold">Fix these policy issues before saving:</p>
          <ul className="mt-1 list-disc pl-5">
            {currentValidationErrors.map((error) => <li key={error}>{error}</li>)}
          </ul>
        </section>
      )}

      <nav
        aria-label="Order Execution policy sections"
        className="flex flex-wrap gap-2 rounded-xl border border-slate-200 bg-white p-2"
      >
        {[
          ["order-execution-access", "Access"],
          ["order-execution-defaults", "Defaults"],
          ["order-execution-live-readiness", "Live readiness"],
        ].map(([id, label]) => (
          <a
            key={id}
            href={`#${id}`}
            className="rounded-full border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:border-emerald-500 hover:text-emerald-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-600"
          >
            {label}
          </a>
        ))}
      </nav>

      <section id="order-execution-access" className={`${cardClass} scroll-mt-4`}>
        <h3 className="font-bold text-slate-900">1. Who can access it?</h3>
        <p className="mt-1 text-xs text-slate-500">Availability only shows the controls. It never turns protection on for an account. Recommended: Admin Monitor pilot → one Public feature at a time → account opt-in; Live remains a separate final stage.</p>
        <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50/60 px-3">
          <ToggleRow
            label="Public Order Execution rollout"
            hint="Master access switch. Turning it on does not expose every feature; select each Public feature below for a staged rollout. Users still opt in per account, and Live stays behind separate safety gates."
            checked={settings.public_rollout_enabled}
            onChange={setPublicRollout}
          />
        </div>
        <details className="mt-3 rounded-xl border border-slate-200 px-3 py-2">
          <summary className="cursor-pointer py-2 text-sm font-semibold text-slate-800">
          Choose which audiences can see each feature
          </summary>
          <div className="pb-2">
            {["kill_switch", "auto_rm"].map((feature) => (
              <div key={feature} className="mt-3 rounded-xl border border-slate-200 px-3">
                <div className="py-2 text-sm font-semibold text-slate-800">{feature === "kill_switch" ? "Kill Switch" : "Auto RM"}</div>
                <ToggleRow
                  label="Enable for Admin"
                  checked={settings.availability[feature].admin}
                  onChange={(value) => update(`availability.${feature}.admin`, value)}
                />
                <ToggleRow
                  label="Enable for Public"
                  hint="Turn off an individual feature to run a selective Public rollout."
                  checked={settings.availability[feature].public}
                  onChange={(value) => setFeaturePublicAccess(feature, value)}
                />
              </div>
            ))}
          </div>
        </details>
      </section>

      <section id="order-execution-defaults" className={`${cardClass} scroll-mt-4`}>
        <h3 className="font-bold text-slate-900">2. What defaults and limits apply?</h3>
        <p className="mt-1 text-xs text-slate-500">These values seed new account settings and set the limits users cannot exceed. Existing saved preferences are not overwritten.</p>
        <h4 className="mt-5 text-sm font-semibold text-slate-800">Kill Switch</h4>
        <p className="mt-1 text-xs text-slate-500">The ATM band compares the option strike with the instrument-master-resolved underlying index spot.</p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <NumberField label="Default ATM exclusion (%)" value={kill.atm_exclusion_percentage} min="0" max={kill.maximum_atm_exclusion_percentage} onChange={(value) => update("kill_switch.atm_exclusion_percentage", value)} />
          <NumberField label="Maximum account ATM band (%)" value={kill.maximum_atm_exclusion_percentage} min={kill.atm_exclusion_percentage} max="10" onChange={(value) => update("kill_switch.maximum_atm_exclusion_percentage", value)} />
        </div>
        <h4 className="mt-6 text-sm font-semibold text-slate-800">Auto RM</h4>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <NumberField label="Default stop-loss multiplier" value={auto.multiplier} min={auto.minimum_multiplier} max={auto.maximum_multiplier} onChange={(value) => update("auto_rm.multiplier", value)} />
          <NumberField label="Minimum account multiplier" value={auto.minimum_multiplier} min="1" max={auto.multiplier} onChange={(value) => update("auto_rm.minimum_multiplier", value)} />
          <NumberField label="Maximum account multiplier" value={auto.maximum_multiplier} min={auto.multiplier} max="20" onChange={(value) => update("auto_rm.maximum_multiplier", value)} />
          <NumberField label="Default additional premium (₹)" value={auto.additional_premium} min="0" max={auto.maximum_additional_premium} onChange={(value) => update("auto_rm.additional_premium", value)} />
          <NumberField label="Maximum additional premium (₹)" value={auto.maximum_additional_premium} min={auto.additional_premium} max="100000" onChange={(value) => update("auto_rm.maximum_additional_premium", value)} />
        </div>

        <details className="mt-5 rounded-xl border border-slate-200 px-3 py-2" data-testid="advanced-order-execution-policy">
          <summary className="cursor-pointer py-2 text-sm font-semibold text-slate-800">Optional coverage and broker behavior</summary>
          <div className="space-y-5 pb-3">
            <p className="text-xs text-slate-500">Most deployments can keep these defaults. Change them only when you need custom coverage or failure handling.</p>
            <div>
              <h5 className="mb-3 text-sm font-semibold text-slate-700">Kill Switch coverage and actions</h5>
              <CheckList
                label="Index coverage"
                options={["NIFTY", "BANKNIFTY", "SENSEX"]}
                values={Object.keys(kill.indices).filter((index) => kill.indices[index])}
                onChange={(values) => update("kill_switch.indices", Object.fromEntries(["NIFTY", "BANKNIFTY", "SENSEX"].map((index) => [index, values.includes(index)])))}
              />
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <TextListField label="Additional recognized indices" values={kill.additional_indices} onChange={(values) => updateList("kill_switch.additional_indices", values)} hint="Must match an index in the server instrument/config universe." />
                <CheckList label="Covered order types" options={["MARKET", "LIMIT", "SL", "SL-M"]} values={kill.order_types} onChange={(values) => updateList("kill_switch.order_types", values)} />
              </div>
              <ToggleRow label="Cancel remaining qualifying BUY quantity" checked={kill.cancel_pending_buy_orders} onChange={(value) => update("kill_switch.cancel_pending_buy_orders", value)} />
              <ToggleRow label="Exit confirmed filled opening quantity" checked={kill.square_off_partially_filled_buys} onChange={(value) => update("kill_switch.square_off_partially_filled_buys", value)} />
              <ToggleRow label="Restrict to a trading-session window" checked={kill.session_restriction.enabled} onChange={(value) => update("kill_switch.session_restriction.enabled", value)} />
              {kill.session_restriction.enabled && (
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  {["start", "end"].map((key) => (
                    <label key={key} className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      {key === "start" ? "Session start (IST)" : "Session end (IST)"}
                      <input className={`${inputClass} mt-1`} type="time" value={kill.session_restriction[key]} onChange={(event) => update(`kill_switch.session_restriction.${key}`, event.target.value)} />
                    </label>
                  ))}
                </div>
              )}
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <TextListField label="Exempt instruments" values={kill.allowlisted_symbols} onChange={(values) => updateList("kill_switch.allowlisted_symbols", values)} />
                <TextListField label="Exempt strategy tags" values={kill.allowlisted_tags} onChange={(values) => updateList("kill_switch.allowlisted_tags", values)} />
              </div>
            </div>
            <div>
              <h5 className="mb-3 text-sm font-semibold text-slate-700">Auto RM execution limits</h5>
              <div className="grid gap-3 sm:grid-cols-2">
                <NumberField label="BUY limit offset (ticks)" value={auto.limit_offset_ticks} min="1" max="20" step="1" onChange={(value) => update("auto_rm.limit_offset_ticks", Number(value))} />
                <CheckList label="Eligible option exchanges" options={["NFO", "BFO"]} values={auto.eligible_exchanges} onChange={(values) => updateList("auto_rm.eligible_exchanges", values)} />
                <CheckList label="Eligible option segments" options={["NFO-OPT", "BFO-OPT"]} values={auto.eligible_segments} onChange={(values) => updateList("auto_rm.eligible_segments", values)} />
              </div>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                {["rejection_behavior", "connectivity_behavior"].map((key) => (
                  <label key={key} className="block">
                    <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-500">{key === "rejection_behavior" ? "Protective order rejection" : "Broker connectivity loss"}</span>
                    <select className={inputClass} value={auto[key]} onChange={(event) => update(`auto_rm.${key}`, event.target.value)}>
                      <option value="degraded">Keep enabled and report DEGRADED</option>
                      <option value="stop_new_protection">Stop new protection attempts and report DEGRADED</option>
                    </select>
                  </label>
                ))}
              </div>
            </div>
          </div>
        </details>
        <p className="mt-3 text-xs text-slate-500">New account protection is never enabled by an Admin default. Users must explicitly activate their own account.</p>
      </section>

      <section id="order-execution-live-readiness" className={`${cardClass} scroll-mt-4`}>
        <h3 className="font-bold text-slate-900">3. Is Live operationally ready?</h3>
        <p className="mt-1 text-xs leading-5 text-slate-500">Live orders stay unavailable until every gate is satisfied. Guest live orders remain blocked; Kite whitelist status cannot be verified through its API.</p>
        <ToggleRow
          label="Allow Live submissions (platform circuit breaker)"
          checked={settings.live_execution_allowed}
          onChange={(value) => update("live_execution_allowed", value)}
        />
        <p className="text-xs text-amber-800">
          Turning this off blocks new Live actions across accounts. It does not cancel broker orders already placed; those remain in Kite and must be managed separately.
        </p>
        <ToggleRow
          label="I confirmed the displayed backend egress IP is whitelisted"
          hint={health?.backend_egress_ip
            ? "Kite cannot verify this setting through its API."
            : "Wait until the backend egress IP is displayed; do not confirm an undisplayed IP."}
          checked={settings.egress_ip_confirmed}
          disabled={!health?.backend_egress_ip && !settings.egress_ip_confirmed}
          onChange={(value) => update("egress_ip_confirmed", value)}
        />
        <ToggleRow
          label="I verified Kite credentials, whitelist, postback, and reconnect behavior on an approved test account"
          hint={!health?.backend_egress_ip
            ? "Wait for the backend egress IP to be displayed before starting the checklist."
            : !postbackUsesPublicHttps
              ? "Deploy a publicly reachable HTTPS backend before checking postback reachability."
              : "Operator attestation only: keep Live disabled during checks and do not send real orders as a connectivity test."}
          checked={settings.operator_readiness_confirmed}
          disabled={!health?.backend_egress_ip || !postbackUsesPublicHttps}
          onChange={(value) => update("operator_readiness_confirmed", value)}
        />
        <ul className="mt-3 space-y-2 rounded-xl border border-slate-200 p-3 text-xs" aria-label="Live execution readiness checks">
          {readinessChecks.map((item) => (
            <li key={item.key} className={item.ready ? "text-emerald-800" : "text-amber-800"}>
              <span aria-hidden="true">{item.ready ? "Ready" : "Missing"} · </span>{item.label}
            </li>
          ))}
          <li className={health?.backend_egress_ip ? "text-emerald-800" : "text-amber-800"}>
            <span aria-hidden="true">{health?.backend_egress_ip ? "Available" : "Unavailable"} · </span>
            Backend egress IP for whitelist setup
          </li>
        </ul>
        <div className="mt-3 rounded-xl bg-slate-50 p-3 text-xs text-slate-600" data-testid="order-execution-egress-health">
          <div>Backend egress IP: <strong>{healthLoading ? "Checking…" : health?.backend_egress_ip || "Unavailable"}</strong></div>
          <div className="mt-1">Detection source: {health?.egress_ip_source || "Unavailable"} · Broker: {health?.broker?.status || "DISCONNECTED"}</div>
          <p className="mt-2">{healthError || health?.whitelist_note || "The backend IP must be allowlisted in the Kite developer application."}</p>
        </div>
        <div className="mt-3 rounded-xl border border-slate-200 p-3 text-xs text-slate-600">
          <div className="font-semibold text-slate-800">Optional Kite postback URL</div>
          <code className="mt-1 block break-all rounded bg-slate-50 p-2 text-[11px]">{postbackUrl}</code>
          <p className="mt-2">Configure this URL in each Kite application for signed order updates. Signature verification and account routing are enabled; postbacks supplement the account-scoped order-update WebSocket and do not replace reconciliation.</p>
          {!postbackUsesPublicHttps && (
            <p role="alert" className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-2 text-amber-900">
              This is not a public HTTPS address. Kite cannot reach a localhost URL; deploy the backend with a public HTTPS address before configuring postbacks.
            </p>
          )}
        </div>
      </section>

      <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white/95 p-3 backdrop-blur">
        <div className="text-xs text-slate-600" role="status" aria-live="polite">
          {hasUnsavedChanges ? "Unsaved policy changes" : "All policy changes saved"}
          <span className="ml-1 text-slate-500">Existing user settings are not reset by this policy.</span>
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" onClick={resetDefaults} disabled={!defaults || saving} className="rounded-full border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 disabled:opacity-50">
            Reset defaults
          </button>
          <button type="button" onClick={save} disabled={saving || !hasUnsavedChanges || currentValidationErrors.length > 0} className="inline-flex items-center gap-2 rounded-full bg-emerald-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          Save policy
          </button>
        </div>
      </div>
    </div>
  );
}
