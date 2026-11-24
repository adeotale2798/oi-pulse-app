import React, { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { ShieldCheck, Loader2, RefreshCw, WifiOff } from "lucide-react";
import "@/styles/auth.css";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { api, clearAdminAuth, clearGuestAuth } from "@/lib/api";

export const ENTRY_TERMS_REVISION = "2026-11-23";
const ENTRY_TERMS_ACCEPTANCE_KEY = "oi_entry_terms_acceptance";
const LEGACY_TERMS_REVISIONS = new Set(["2026-11-08", ENTRY_TERMS_REVISION]);
const TERMS_RETRY_DELAYS_MS = [2000, 5000, 10000];
const TEMPORARY_TERMS_ERROR =
  "The desk server is temporarily unavailable. This can happen during a deployment or restart.";

function getTermsLoadFailure(error) {
  const status = error?.response?.status;
  const retryable = !status || status === 404 || status === 408 || status === 429 || status >= 500;
  return {
    retryable,
    message: retryable
      ? TEMPORARY_TERMS_ERROR
      : error?.response?.data?.detail || "We couldn't verify the current Terms. Please try again.",
  };
}

export function hasAcceptedEntryTerms() {
  try {
    return localStorage.getItem(ENTRY_TERMS_ACCEPTANCE_KEY) === ENTRY_TERMS_REVISION;
  } catch (_) {
    return false;
  }
}

function storedLegacyRevision() {
  try {
    const revision = localStorage.getItem(ENTRY_TERMS_ACCEPTANCE_KEY);
    return LEGACY_TERMS_REVISIONS.has(revision) ? revision : null;
  } catch (_) {
    return null;
  }
}

function showTermsUpdatedNotice(revision) {
  toast("Terms have been updated. Please review the current version.", {
    id: `terms-updated-${revision}`,
    duration: 10000,
    action: {
      label: "Review Terms",
      onClick: () => window.open("/legal/terms", "_blank", "noopener,noreferrer"),
    },
  });
}

export function EntryTermsGate({ children }) {
  const [terms, setTerms] = useState(null);
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [retryableError, setRetryableError] = useState(false);
  const [retryAttempt, setRetryAttempt] = useState(0);
  const [consent, setConsent] = useState(false);
  const [saving, setSaving] = useState(false);
  const [declining, setDeclining] = useState(false);

  const loadTerms = useCallback(async () => {
    setLoading(true);
    try {
      const { data: currentTerms } = await api.get("/legal/terms");
      let { data: currentStatus } = await api.get("/legal/terms/status");
      const legacyRevision = storedLegacyRevision();
      if (!currentStatus.has_previous_acceptance && legacyRevision) {
        await api.post("/legal/terms/migrate", { revision: legacyRevision });
        ({ data: currentStatus } = await api.get("/legal/terms/status"));
      }
      setTerms(currentTerms);
      setStatus(currentStatus);
      setLoadError("");
      setRetryableError(false);
      setRetryAttempt(0);
      if (currentStatus.notice_due) {
        showTermsUpdatedNotice(currentStatus.revision);
        api.post("/legal/terms/notified", { revision: currentStatus.revision })
          .catch((error) => {
            console.error("[EntryTermsGate] could not save Terms notice state", error);
          });
      }
    } catch (error) {
      const failure = getTermsLoadFailure(error);
      setLoadError(failure.message);
      setRetryableError(failure.retryable);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadTerms();
    // Load once per authenticated session; the gate is remounted after sign-in.
  }, [loadTerms]);

  // Deployments can briefly return transient errors; retry those, but never bypass verification.
  useEffect(() => {
    if (!loadError || !retryableError || loading || retryAttempt >= TERMS_RETRY_DELAYS_MS.length) {
      return undefined;
    }

    const timer = window.setTimeout(() => {
      setRetryAttempt((attempt) => attempt + 1);
      loadTerms();
    }, TERMS_RETRY_DELAYS_MS[retryAttempt]);

    return () => window.clearTimeout(timer);
  }, [loadError, loading, loadTerms, retryableError, retryAttempt]);

  const accept = async () => {
    if (!consent || !status?.revision || saving) return;
    setSaving(true);
    try {
      await api.post("/legal/terms/accept", { revision: status.revision });
      try {
        localStorage.setItem(ENTRY_TERMS_ACCEPTANCE_KEY, status.revision);
      } catch (_) {
        // Server-side acceptance remains authoritative when browser storage is unavailable.
      }
      setStatus((current) => ({ ...current, accepted: true }));
    } catch (error) {
      toast.error(error?.response?.data?.detail || "Could not save your Terms acceptance.");
      if (error?.response?.status === 409) await loadTerms();
    } finally {
      setSaving(false);
    }
  };

  const decline = async () => {
    setDeclining(true);
    try {
      await api.post("/auth/logout");
    } catch (_) {
      // Local sign-out still protects the UI if the server is unavailable.
    }
    clearAdminAuth({ clearRemember: true });
    clearGuestAuth();
    window.location.replace("/");
  };

  if (loading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-950 text-sm text-slate-200" aria-live="polite">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Checking current Terms…
      </main>
    );
  }

  if (loadError || !status) {
    const canRetryAutomatically = retryableError && retryAttempt < TERMS_RETRY_DELAYS_MS.length;
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-950 px-5 py-10 text-slate-100">
        <section className="w-full max-w-lg rounded-3xl border border-slate-700 bg-slate-900 px-6 py-8 text-center sm:px-10 sm:py-10">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-slate-700 bg-slate-800 text-emerald-300" aria-hidden="true">
            {loading ? <Loader2 className="h-7 w-7 animate-spin" /> : <WifiOff className="h-7 w-7" />}
          </div>
          <p className="mt-5 text-xs font-bold uppercase tracking-[0.16em] text-emerald-300">
            {loading ? "Reconnecting to the desk" : "Temporary connection issue"}
          </p>
          <h1 className="mt-2 text-xl font-bold tracking-tight sm:text-2xl">
            We can’t verify the latest Terms yet
          </h1>
          <p role="alert" className="mt-3 text-sm leading-6 text-slate-300">
            {loadError || "The current Terms are temporarily unavailable."}
            {" "}We’ll keep your session here until verification succeeds.
          </p>
          <p className="mt-3 min-h-5 text-xs leading-5 text-slate-400" aria-live="polite">
            {loading
              ? "Checking again now…"
              : canRetryAutomatically
                ? "We’ll retry automatically in a moment. You can also try now."
                : retryableError
                  ? "Automatic retries are paused. Please try again when the server is available."
                  : "Please try again, or contact support if this continues."}
          </p>
          <button
            type="button"
            disabled={loading}
            onClick={() => {
              setRetryAttempt(0);
              loadTerms();
            }}
            className="mt-6 inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-white px-5 py-2.5 text-sm font-semibold text-slate-950 transition-colors hover:bg-slate-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400 disabled:cursor-wait disabled:opacity-70"
          >
            {loading
              ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              : <RefreshCw className="h-4 w-4" aria-hidden="true" />}
            {loading ? "Checking…" : "Try again"}
          </button>
          <p className="mt-5 text-xs text-slate-500">
            Your account is not being signed out. The desk will open as soon as the current Terms can be verified.
          </p>
          <Link
            to="/legal/terms"
            className="mt-5 inline-block text-sm font-medium text-emerald-300 underline decoration-emerald-700 underline-offset-4 hover:text-emerald-200"
          >
            View Terms
          </Link>
        </section>
      </main>
    );
  }

  if (status.accepted || status.has_previous_acceptance) return children;

  return (
    <Dialog open onOpenChange={() => {}}>
      <DialogContent
        hideClose
        onEscapeKeyDown={(event) => event.preventDefault()}
        onPointerDownOutside={(event) => event.preventDefault()}
        onInteractOutside={(event) => event.preventDefault()}
        className="slz-entry-terms-modal rounded-3xl border-slate-200 p-0"
      >
        <DialogHeader className="flex-row items-start gap-4 space-y-0 px-6 pt-6 pr-6 text-left sm:px-8 sm:pt-8">
          <div className="slz-entry-terms-icon flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl text-emerald-300" aria-hidden="true">
            <ShieldCheck className="h-8 w-8" strokeWidth={2.1} />
          </div>
          <div className="min-w-0 pt-0.5">
            <p className="mb-1 text-[11px] font-bold uppercase tracking-[0.16em] text-emerald-700">
              Before you continue
            </p>
            <DialogTitle className="text-2xl font-bold leading-tight tracking-tight text-slate-950">
              Welcome to StrikLenz
            </DialogTitle>
            <DialogDescription className="mt-2 text-sm leading-6 text-slate-600 sm:text-[15px]">
              Please review and accept the current Terms before entering your desk.
            </DialogDescription>
          </div>
        </DialogHeader>

        <div className="px-6 pb-6 pt-5 sm:px-8 sm:pb-8">
          <div className="slz-entry-terms-list max-h-64 space-y-4 overflow-y-auto rounded-2xl border border-slate-200 bg-slate-50/80 p-5 text-[14px] leading-7 text-slate-700 sm:text-[15px]">
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-slate-500">
              Current Terms
            </p>
            {terms?.content ? (
              terms.content.split(/\n{2,}/).filter(Boolean).map((paragraph, index) => (
                <p key={`${index}-${paragraph.slice(0, 20)}`}>{paragraph}</p>
              ))
            ) : (
              <>
                <p>StrikLenz provides market information and analytics, not individualized investment advice.</p>
                <p>Trading involves risk of financial loss. You may lose part or all of your invested capital.</p>
                <p>Verify market data, positions, and orders directly with your broker before acting.</p>
              </>
            )}
          </div>

          <label className="mt-5 flex cursor-pointer items-start gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-sm leading-6 text-slate-700 transition-colors hover:border-slate-300 sm:p-5">
            <input
              type="checkbox"
              checked={consent}
              onChange={(event) => setConsent(event.target.checked)}
              className="mt-1 h-5 w-5 shrink-0 accent-emerald-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
            />
            <span>
              I agree to the <Link to="/legal/terms" target="_blank" rel="noreferrer">Terms &amp; Disclaimers</Link>,
              understand that StrikLenz does not provide investment advice, and accept the risk of trading.
            </span>
          </label>

          <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <button
              type="button"
              disabled={!consent || saving}
              onClick={accept}
              className="slz-entry-terms-accept min-h-12 rounded-xl px-5 text-sm font-bold text-white transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 disabled:cursor-not-allowed disabled:opacity-45"
            >
              {saving ? "Saving…" : "Accept & Continue"}
            </button>
            <button
              type="button"
              disabled={declining}
              onClick={decline}
              className="min-h-12 rounded-xl border border-slate-300 bg-white px-5 text-sm font-semibold text-slate-700 transition-colors hover:border-slate-400 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-500 disabled:opacity-60"
            >
              {declining ? "Signing out…" : "Decline"}
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export default EntryTermsGate;
