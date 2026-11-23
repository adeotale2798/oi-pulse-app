import React, { useState } from "react";
import { Link } from "react-router-dom";
import { ShieldCheck } from "lucide-react";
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

export function hasAcceptedEntryTerms() {
  try {
    return localStorage.getItem(ENTRY_TERMS_ACCEPTANCE_KEY) === ENTRY_TERMS_REVISION;
  } catch (_) {
    return false;
  }
}

export function EntryTermsGate({ children }) {
  const [accepted, setAccepted] = useState(() => hasAcceptedEntryTerms());
  const [consent, setConsent] = useState(false);
  const [declining, setDeclining] = useState(false);

  if (accepted) return children;

  const accept = () => {
    if (!consent) return;
    try {
      localStorage.setItem(ENTRY_TERMS_ACCEPTANCE_KEY, ENTRY_TERMS_REVISION);
    } catch (_) {
      // The gate remains session-only if browser storage is unavailable.
      setAccepted(true);
      return;
    }
    setAccepted(true);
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

  return (
    <Dialog open onOpenChange={() => {}}>
      <DialogContent
        hideClose
        onEscapeKeyDown={(event) => event.preventDefault()}
        onPointerDownOutside={(event) => event.preventDefault()}
        onInteractOutside={(event) => event.preventDefault()}
        className="slz-entry-terms-modal max-w-[620px] rounded-2xl border-slate-200 p-0"
      >
        <DialogHeader className="px-6 pt-6 sm:px-7 sm:pt-7">
          <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-blue-950 text-sky-300">
            <ShieldCheck className="h-6 w-6" aria-hidden="true" />
          </div>
          <DialogTitle className="text-xl font-bold text-slate-950">
            Welcome to StrikLenz
          </DialogTitle>
          <DialogDescription className="text-sm text-slate-500">
            One last step before you enter the desk.
          </DialogDescription>
        </DialogHeader>

        <div className="px-6 pb-6 sm:px-7 sm:pb-7">
          <ol className="slz-entry-terms-list mt-5 space-y-3 text-sm leading-6 text-slate-700">
            <li>
              <span>1.</span>
              StrikLenz is a technical analysis and market-information tool, not a SEBI-registered investment adviser or research analyst.
            </li>
            <li>
              <span>2.</span>
              Trading involves risk of financial loss. You may lose part or all of your invested capital.
            </li>
            <li>
              <span>3.</span>
              Dashboard content does not constitute investment advice, a recommendation, or a solicitation.
            </li>
            <li>
              <span>4.</span>
              Your strategies and orders are created by you. Verify positions and orders directly with your broker.
            </li>
          </ol>

          <label className="mt-6 flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm leading-6 text-slate-700">
            <input
              type="checkbox"
              checked={consent}
              onChange={(event) => setConsent(event.target.checked)}
              className="mt-1 h-4 w-4 shrink-0 accent-emerald-600"
            />
            <span>
              I agree to the <Link to="/legal/terms" target="_blank" rel="noreferrer">Terms & Disclaimers</Link>,
              understand that StrikLenz does not provide investment advice, and accept the risk of trading.
            </span>
          </label>

          <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <button
              type="button"
              disabled={!consent}
              onClick={accept}
              className="slz-entry-terms-accept min-h-11 rounded-lg px-5 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-45"
            >
              Accept & Continue
            </button>
            <button
              type="button"
              disabled={declining}
              onClick={decline}
              className="min-h-11 rounded-lg border border-slate-300 bg-white px-5 text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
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
