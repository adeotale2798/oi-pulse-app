import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { ShieldCheck, Loader2 } from "lucide-react";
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
  const [consent, setConsent] = useState(false);
  const [saving, setSaving] = useState(false);
  const [declining, setDeclining] = useState(false);

  const loadTerms = async () => {
    setLoading(true);
    setLoadError("");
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
      if (currentStatus.notice_due) {
        showTermsUpdatedNotice(currentStatus.revision);
        api.post("/legal/terms/notified", { revision: currentStatus.revision })
          .catch((error) => {
            console.error("[EntryTermsGate] could not save Terms notice state", error);
          });
      }
    } catch (error) {
      setLoadError(
        error?.response?.data?.detail
        || "The current Terms could not be verified. Please retry before entering the desk."
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTerms();
    // Load once per authenticated session; the gate is remounted after sign-in.
  }, []);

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
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-4 bg-slate-950 px-5 text-center text-slate-100">
        <p role="alert" className="max-w-md text-sm">{loadError || "Terms are unavailable."}</p>
        <button type="button" onClick={loadTerms} className="rounded-lg bg-white px-4 py-2 text-sm font-semibold text-slate-900">
          Retry
        </button>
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
