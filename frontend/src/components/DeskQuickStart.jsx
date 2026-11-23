import { useState } from "react";

const QUICK_START = {
  admin: {
    label: "ADMIN DESK",
    title: "Get your desk ready",
    description: "Publisher Kite supplies shared OI. Your Admin configuration controls which pages appear on the Public desk and your Admin desk.",
    steps: [
      {
        title: "Check the feed badge",
        description: "LIVE, STALE, LAST SESSION, OFFLINE, and NO DATA describe shared OI. LAST SESSION is not live.",
      },
      {
        title: "Set page access",
        description: "Use Admin configuration to review Public and Admin page visibility separately.",
      },
    ],
  },
  guest: {
    label: "GUEST DESK",
    title: "Know which data is yours",
    description: "The OI board uses the publisher feed. A broker connection in Positions is only for your own book and does not change shared OI.",
    steps: [
      {
        title: "Check the feed badge",
        description: "LIVE, STALE, LAST SESSION, OFFLINE, and NO DATA describe shared OI. LAST SESSION is not live.",
      },
      {
        title: "Connect only your book",
        description: "If Positions is enabled for you, connect your own broker from that page. Never use publisher credentials for your book.",
      },
    ],
  },
  member: {
    label: "MEMBER DESK",
    title: "Know what your plan includes",
    description: "Shared OI comes from the publisher feed. Any enabled broker Positions page and Pro journal are private to your member account.",
    steps: [
      {
        title: "Check the feed badge",
        description: "LIVE, STALE, LAST SESSION, OFFLINE, and NO DATA describe shared OI, separately from your broker session.",
      },
      {
        title: "Review your access",
        description: "Your plan controls which dashboard pages and account features are available.",
      },
    ],
  },
};

function dismissedKey(role) {
  // A dismissal on one role's desk must not hide another role's first-run help.
  return `oiDeskQuickStartDismissed:v1:${role}`;
}

function hasDismissed(role) {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(dismissedKey(role)) === "1";
  } catch {
    return false;
  }
}

export default function DeskQuickStart({
  audience,
  canOpenPositions = false,
  onOpenAdminConfig,
  onOpenCredentials,
  onOpenPositions,
}) {
  const [dismissed, setDismissed] = useState(() => hasDismissed(audience));
  const content = QUICK_START[audience];

  if (!content || dismissed) return null;

  const dismiss = () => {
    setDismissed(true);
    try {
      window.localStorage.setItem(dismissedKey(audience), "1");
    } catch (error) {
      console.warn("Could not save the getting-started preference", error);
    }
  };

  return (
    <section
      aria-labelledby="desk-quick-start-title"
      className="rounded-lg border border-sky-200 bg-sky-50/80 px-3 py-3 text-slate-800 dark:border-sky-900 dark:bg-sky-950/25 dark:text-slate-100 sm:px-4"
      data-testid="desk-quick-start"
    >
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1">
          <div className="text-[10px] font-bold uppercase tracking-[0.16em] text-sky-800 dark:text-sky-300">
            {content.label}
          </div>
          <h2 id="desk-quick-start-title" className="mt-0.5 text-sm font-bold">
            {content.title}
          </h2>
          <p className="mt-1 max-w-4xl text-xs leading-5 text-slate-600 dark:text-slate-300">
            {content.description}
          </p>
        </div>
        <button
          type="button"
          onClick={dismiss}
          aria-label="Dismiss getting-started guide"
          className="shrink-0 rounded px-2 py-1 text-xs font-semibold text-slate-600 hover:bg-white/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 dark:text-slate-300 dark:hover:bg-slate-800"
          data-testid="desk-quick-start-dismiss"
        >
          Dismiss
        </button>
      </div>

      <ol className="mt-3 grid gap-2 sm:grid-cols-2">
        {content.steps.map((step, index) => (
          <li
            key={step.title}
            className="flex min-w-0 gap-2 rounded-md border border-sky-100 bg-white/70 px-2.5 py-2 dark:border-sky-900/70 dark:bg-slate-950/40"
          >
            <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-sky-100 text-[10px] font-bold text-sky-900 dark:bg-sky-900 dark:text-sky-100">
              {index + 1}
            </span>
            <span className="min-w-0">
              <span className="block text-xs font-semibold">{step.title}</span>
              <span className="mt-0.5 block text-[11px] leading-4 text-slate-600 dark:text-slate-300">
                {step.description}
              </span>
            </span>
          </li>
        ))}
      </ol>

      {(audience === "admin" || canOpenPositions) && (
        <div className="mt-3 flex flex-wrap gap-2">
          {audience === "admin" && onOpenAdminConfig && (
            <button
              type="button"
              onClick={onOpenAdminConfig}
              className="min-h-8 rounded-md bg-sky-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:ring-offset-2 dark:bg-sky-200 dark:text-slate-950 dark:hover:bg-sky-100"
            >
              Open Admin configuration
            </button>
          )}
          {audience === "admin" && onOpenCredentials && (
            <button
              type="button"
              onClick={onOpenCredentials}
              className="min-h-8 rounded-md border border-sky-300 bg-white px-3 py-1.5 text-xs font-semibold text-sky-900 hover:bg-sky-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:ring-offset-2 dark:border-sky-800 dark:bg-slate-900 dark:text-sky-200 dark:hover:bg-slate-800"
            >
              Open publisher broker settings
            </button>
          )}
          {audience !== "admin" && canOpenPositions && onOpenPositions && (
            <button
              type="button"
              onClick={onOpenPositions}
              className="min-h-8 rounded-md border border-sky-300 bg-white px-3 py-1.5 text-xs font-semibold text-sky-900 hover:bg-sky-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:ring-offset-2 dark:border-sky-800 dark:bg-slate-900 dark:text-sky-200 dark:hover:bg-slate-800"
            >
              Open Positions
            </button>
          )}
        </div>
      )}
    </section>
  );
}
