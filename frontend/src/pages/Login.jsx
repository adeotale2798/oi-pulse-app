import React, { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Activity, ArrowRight, Check, Loader2, LockKeyhole, Mail, UserRound } from "lucide-react";
import { toast } from "sonner";
import "@/styles/auth.css";
import { api, fetchTickers, persistGuestAuth } from "@/lib/api";
import {
  captureMembershipAttribution,
  clearMembershipAttribution,
  readMembershipAttribution,
} from "@/lib/membershipAttribution";
import OiPulseLogo from "@/components/OiPulseLogo";
import BrowserMock from "@/components/landing/BrowserMock";

const PREVIEW_INDICES = ["NIFTY", "BANKNIFTY", "SENSEX"];

function previewSnapshot(tickerPayload) {
  const indices = {};
  for (const ticker of Array.isArray(tickerPayload?.tickers) ? tickerPayload.tickers : []) {
    const price = Number(ticker?.ltp);
    if (!PREVIEW_INDICES.includes(ticker?.index) || !Number.isFinite(price) || price <= 0) continue;
    const changePct = ticker.change_pct == null ? null : Number(ticker.change_pct);
    indices[ticker.index] = {
      price,
      changePct: Number.isFinite(changePct) ? changePct : null,
      isLive: ticker.is_live === true,
      asOf: ticker.as_of || null,
    };
  }
  return { indices };
}

function previewStatus(preview) {
  const hasData = Object.keys(preview.snap.indices).length > 0
    || (Array.isArray(preview.oi?.current?.strikes) && preview.oi.current.strikes.length > 0);
  if (!hasData) return "unavailable";
  if (preview.marketStatus?.is_pre_market === true) return "pre-market";
  if (preview.marketStatus?.is_market_open === false) return "last-session";
  const allQuotesLive = PREVIEW_INDICES.every((index) => preview.snap.indices[index]?.isLive === true);
  if (
    preview.refreshSucceeded
    && preview.marketStatus?.is_oi_polling === true
    && preview.publisherMode === "live"
    && allQuotesLive
    && preview.oi?.data_status?.is_live === true
  ) return "live";
  return "delayed";
}

function GoogleIcon() {
  return (
    <svg viewBox="0 0 48 48" className="h-5 w-5" aria-hidden>
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.4 29.3 35 24 35c-6.6 0-12-5.4-12-12s5.4-12 12-12c3 0 5.8 1.1 7.9 3l5.7-5.7C34.1 5.1 29.3 3 24 3 12.4 3 3 12.4 3 24s9.4 21 21 21c10.5 0 20-7.6 20-21 0-1.2-.1-2.3-.4-3.5z"/>
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3 0 5.8 1.1 7.9 3l5.7-5.7C34.1 5.1 29.3 3 24 3 15.9 3 8.9 7.6 6.3 14.7z"/>
      <path fill="#4CAF50" d="M24 45c5.2 0 9.9-2 13.5-5.2l-6.2-5.3C29.2 36 26.7 37 24 37c-5.3 0-9.7-3.6-11.3-8.4l-6.6 5.1C8.8 40.3 15.8 45 24 45z"/>
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.1-4 5.5l6.2 5.3C41.3 36.8 44 31 44 24c0-1.2-.1-2.3-.4-3.5z"/>
    </svg>
  );
}

export default function Login() {
  const nav = useNavigate();
  const location = useLocation();
  const [marketPreview, setMarketPreview] = useState({
    snap: { indices: {} },
    oi: null,
    marketStatus: null,
    publisherMode: null,
    refreshSucceeded: false,
  });
  const [name, setName] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [termsRevision, setTermsRevision] = useState(null);
  const [busy, setBusy] = useState(false);
  const [memberAuthBusy, setMemberAuthBusy] = useState(false);
  const [pending, setPending] = useState(null);
  const [exchanging, setExchanging] = useState(false);
  const [googleEnabled, setGoogleEnabled] = useState(false);
  const [membershipSignupEnabled, setMembershipSignupEnabled] = useState(false);
  const [guestLoginEnabled, setGuestLoginEnabled] = useState(false);
  const [localTestAccounts, setLocalTestAccounts] = useState([]);
  const [localTestEmail, setLocalTestEmail] = useState("");
  const [localTestPassword, setLocalTestPassword] = useState("");
  const [localTestBusy, setLocalTestBusy] = useState(false);

  const redirectUri = typeof window !== "undefined" ? `${window.location.origin}/login` : "";
  const isSignup = location.pathname === "/signup"
    || new URLSearchParams(location.search).get("tab") === "signup";

  const authHref = (mode) => {
    const params = new URLSearchParams(location.search || "");
    params.delete("tab");
    if (mode === "signup") params.set("tab", "signup");
    const query = params.toString();
    return `${mode === "signup" ? "/signup" : "/login"}${query ? `?${query}` : ""}`;
  };

  const finishMemberSignIn = (data, fallbackName = "trader") => {
    persistGuestAuth({
      token: data.token,
      name: data.name || fallbackName,
      expiresInSeconds: data.expires_in_seconds,
      expiresAt: data.expires_at,
    });
    toast.success(`Welcome, ${data.name || fallbackName}`);
    const requestedPlan = sessionStorage.getItem("oi_checkout_plan");
    const requestedCadence = sessionStorage.getItem("oi_checkout_cadence");
    sessionStorage.removeItem("oi_checkout_plan");
    sessionStorage.removeItem("oi_checkout_cadence");
    nav(requestedPlan
      ? `/account?plan=${encodeURIComponent(requestedPlan)}&cadence=${encodeURIComponent(requestedCadence || "monthly")}`
      : "/dashboard");
  };

  const rememberCheckoutRequest = () => {
    const search = new URLSearchParams(location.search);
    const plan = search.get("plan");
    const cadence = search.get("cadence");
    sessionStorage.removeItem("oi_checkout_plan");
    sessionStorage.removeItem("oi_checkout_cadence");
    if (plan === "premium" || plan === "pro") sessionStorage.setItem("oi_checkout_plan", plan);
    if (["monthly", "quarterly", "yearly"].includes(cadence)) {
      sessionStorage.setItem("oi_checkout_cadence", cadence);
    }
  };

  // The left product visual uses only the limited publisher-owned public feed;
  // it never borrows fictional walkthrough values or requests private account data.
  useEffect(() => {
    let active = true;
    let timer;
    const refresh = async () => {
      const [tickerResult, oiResult, marketResult] = await Promise.allSettled([
        fetchTickers(),
        api.get("/public/login-preview/oi").then((response) => response.data),
        api.get("/market/status"),
      ]);
      if (!active) return;
      const tickerPayload = tickerResult.status === "fulfilled" ? tickerResult.value : null;
      setMarketPreview((previous) => ({
        snap: tickerPayload ? previewSnapshot(tickerPayload) : previous.snap,
        oi: oiResult.status === "fulfilled" ? oiResult.value : previous.oi,
        marketStatus: marketResult.status === "fulfilled" ? marketResult.value?.data : previous.marketStatus,
        publisherMode: tickerPayload?.mode ?? previous.publisherMode,
        refreshSucceeded: [tickerResult, oiResult, marketResult].every((result) => result.status === "fulfilled"),
      }));
      timer = window.setTimeout(refresh, 15_000);
    };
    refresh();
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    api.get("/auth/state", { timeout: 3500 })
      .then(({ data }) => {
        setGoogleEnabled(!!data?.google_login_enabled);
        setMembershipSignupEnabled(data?.membership_signup_enabled === true);
        setGuestLoginEnabled(data?.guest_login_enabled === true);
        const accounts = data?.local_dev_member_login_enabled
          ? data?.local_dev_member_accounts || []
          : [];
        setLocalTestAccounts(accounts);
        setLocalTestEmail((current) => current || accounts[0] || "");
      })
      .catch(() => {
        setGoogleEnabled(false);
        setMembershipSignupEnabled(false);
        setGuestLoginEnabled(false);
      });
  }, []);

  useEffect(() => {
    let active = true;
    api.get("/legal/terms")
      .then(({ data }) => {
        if (active) setTermsRevision(data?.revision || null);
      })
      .catch((error) => {
        console.error("[Login] could not load current Terms revision", error);
        if (active) setTermsRevision(null);
      });
    return () => { active = false; };
  }, []);

  // Handle Google OAuth redirect back (?code=...)
  useEffect(() => {
    const qs = new URLSearchParams(window.location.search);
    const code = qs.get("code");
    if (!code) return;
    const returnedState = qs.get("state");
    let expectedState = null;
    try {
      expectedState = sessionStorage.getItem("oi_google_oauth_state");
      sessionStorage.removeItem("oi_google_oauth_state");
    } catch (_) { /* state validation below fails closed */ }
    if (!expectedState || !returnedState || returnedState !== expectedState) {
      toast.error("Google sign-in could not be verified. Please try again.");
      window.history.replaceState({}, "", "/login");
      return;
    }
    setExchanging(true);
    (async () => {
      try {
        const attribution = readMembershipAttribution();
        const { data } = await api.post("/auth/google/exchange", {
          code,
          redirect_uri: redirectUri,
          ...(Object.keys(attribution).length ? { attribution } : {}),
        });
        if (data?.token) {
          clearMembershipAttribution();
          window.history.replaceState({}, "", "/login");
          finishMemberSignIn(data);
          return;
        }
      } catch (err) {
        toast.error(err?.response?.data?.detail || "Google sign-in failed");
      } finally {
        setExchanging(false);
        window.history.replaceState({}, "", "/login");
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const doGoogle = async () => {
    try {
      captureMembershipAttribution(
        window.location.search,
        document.referrer,
        window.location.hostname,
      );
      const bytes = new Uint8Array(24);
      window.crypto.getRandomValues(bytes);
      const state = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
      sessionStorage.setItem("oi_google_oauth_state", state);
      rememberCheckoutRequest();
      const { data } = await api.get("/auth/google/login-url", { params: { redirect_uri: redirectUri, state } });
      if (data?.configured && data?.url) {
        window.location.assign(data.url);
        return;
      }
      toast.message("Google sign-in coming soon", { description: "An admin needs to finish connecting Google. Please try again later." });
    } catch (_) {
      toast.error("Could not start Google sign-in");
    }
  };

  const doMemberPasswordLogin = async (event) => {
    event.preventDefault();
    setMemberAuthBusy(true);
    try {
      const { data } = await api.post("/auth/password-login", {
        email: email.trim(),
        password,
      });
      if (!data?.token) throw new Error("Sign-in returned no session");
      finishMemberSignIn(data, email.trim());
    } catch (err) {
      toast.error(err?.response?.data?.detail || "Could not sign in with that email and password.");
    } finally {
      setMemberAuthBusy(false);
    }
  };

  const doMemberSignup = async (event) => {
    event.preventDefault();
    if (password !== confirmPassword) {
      toast.error("Your passwords do not match.");
      return;
    }
    if (!acceptedTerms) {
      toast.error("Please accept the Terms & Disclaimers to continue.");
      return;
    }
    if (!termsRevision) {
      toast.error("The current Terms could not be verified. Please retry in a moment.");
      return;
    }
    setMemberAuthBusy(true);
    try {
      captureMembershipAttribution(
        window.location.search,
        document.referrer,
        window.location.hostname,
      );
      rememberCheckoutRequest();
      const attribution = readMembershipAttribution();
      const { data } = await api.post("/auth/signup", {
        first_name: firstName.trim(),
        last_name: lastName.trim(),
        email: email.trim(),
        password,
        confirm_password: confirmPassword,
        accepted_terms: true,
        terms_revision: termsRevision,
        ...(Object.keys(attribution).length ? { attribution } : {}),
      });
      if (!data?.token) throw new Error("Account creation returned no session");
      clearMembershipAttribution();
      finishMemberSignIn(data, `${firstName.trim()} ${lastName.trim()}`.trim());
    } catch (err) {
      toast.error(err?.response?.data?.detail || "Could not create your account.");
    } finally {
      setMemberAuthBusy(false);
    }
  };

  const doGuest = async (e) => {
    e?.preventDefault();
    const full = name.trim();
    if (full.length < 2 || !full.includes(" ")) {
      toast.error("Please enter your full name (first + last).");
      return;
    }
    setBusy(true);
    try {
      const { data } = await api.post("/auth/guest", { name: full });
      if (data?.token) {
        persistGuestAuth({ token: data.token, name: data.name || full, expiresInSeconds: data.expires_in_seconds, expiresAt: data.expires_at });
        toast.success(`Welcome, ${data.name || full}`);
        nav("/dashboard");
        return;
      }
      if (data?.status === "pending" && data.request_id) {
        setPending({ id: data.request_id, name: data.name || full });
        toast.message("Request sent", { description: "Waiting for admin approval…" });
      }
    } catch (err) {
      toast.error(err?.response?.data?.detail || "Could not sign in");
    } finally {
      setBusy(false);
    }
  };

  const doLocalTestLogin = async (event) => {
    event.preventDefault();
    setLocalTestBusy(true);
    try {
      const { data } = await api.post("/auth/local-test-login", {
        email: localTestEmail,
        password: localTestPassword,
      }, { timeout: 5000 });
      if (!data?.token) throw new Error("Local test login returned no session");
      persistGuestAuth({
        token: data.token,
        name: data.name,
        expiresInSeconds: data.expires_in_seconds,
        expiresAt: data.expires_at,
      });
      toast.success(`Signed in as ${data.email}`);
      nav("/dashboard");
    } catch (err) {
      toast.error(err?.response?.data?.detail || "Local test sign-in failed.");
    } finally {
      setLocalTestBusy(false);
    }
  };

  // Poll pending approval
  useEffect(() => {
    if (!pending?.id) return undefined;
    const t = setInterval(async () => {
      try {
        const { data } = await api.get(`/auth/access-request/${pending.id}`);
        if ((data.status === "approved" || data.status === "consumed") && data.token) {
          clearInterval(t);
          persistGuestAuth({ token: data.token, name: data.name || pending.name, expiresInSeconds: data.expires_in_seconds, expiresAt: data.expires_at });
          toast.success("Approved — entering…");
          nav("/dashboard");
        } else if (data.status === "rejected") {
          clearInterval(t);
          setPending(null);
          toast.error("Access request was rejected.");
        }
      } catch (err) {
        if (err?.response?.status === 403) {
          clearInterval(t);
          setPending(null);
          toast.error(err?.response?.data?.detail || "Guest sign-in is disabled.");
        }
      }
    }, 2500);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending?.id]);

  const status = previewStatus(marketPreview);
  return (
    <div className="slz-auth-page">
      <section className="slz-auth-visual" aria-label="StrikLenz market desk preview">
        <div className="slz-auth-visual-glow" aria-hidden />
        <Link to="/" className="slz-auth-visual-brand" aria-label="StrikLenz home">
          <OiPulseLogo className="slz-auth-visual-logo" pulse={false} />
          <span>Strik<span>Lenz</span></span>
        </Link>
        <div className="slz-auth-visual-content">
          <div className="slz-auth-eyebrow"><Activity aria-hidden="true" /> INDIAN MARKETS · READ THE FLOW</div>
          <h2>See the story<br />behind every <span>strike.</span></h2>
          <p>Open interest, strike pressure and your market desk — built for the way India trades.</p>
          <div className="slz-auth-market-preview">
            <BrowserMock
              id="dashboard"
              snap={marketPreview.snap}
              marketData={marketPreview}
              marketStatus={status}
              status={status}
              chipAlign="left"
              title="Live Market Dashboard"
              chipIndex="SENSEX"
            />
          </div>
          <div className="slz-auth-indexes" aria-label="Supported indices">
            {["NIFTY", "BANKNIFTY", "SENSEX"].map((index) => <span key={index}>{index}</span>)}
          </div>
        </div>
        <p className="slz-auth-visual-note"><span /> Shared market data stays separate from your private broker book.</p>
      </section>

      <main className="slz-auth-main">
        <section className="slz-auth-card" aria-label={isSignup ? "Create a StrikLenz account" : "Sign in to StrikLenz"}>
          <Link to="/" className="slz-auth-brand" aria-label="StrikLenz home">
            <OiPulseLogo className="slz-auth-logo" pulse={false} />
            <span className="slz-auth-brand-name">Strik<span>Lenz</span></span>
            <span className="slz-auth-tagline">Open interest. Read the market with clarity.</span>
          </Link>
          <h1 className="sr-only">{isSignup ? "Create your StrikLenz account" : "Login to StrikLenz"}</h1>

          <nav className="slz-auth-tabs" aria-label="Account access">
            <Link to={authHref("login")} aria-current={!isSignup ? "page" : undefined}>Login</Link>
            <Link to={authHref("signup")} aria-current={isSignup ? "page" : undefined}>Sign Up</Link>
          </nav>

          {googleEnabled && (!isSignup || membershipSignupEnabled) && (
            <button
              type="button"
              onClick={doGoogle}
              disabled={exchanging}
              className="slz-auth-google"
            >
              {exchanging ? <Loader2 className="h-5 w-5 animate-spin" /> : <GoogleIcon />}
              {exchanging ? "Signing you in…" : "Continue with Google"}
            </button>
          )}

          {googleEnabled && (!isSignup || membershipSignupEnabled) && (
            <div className="slz-auth-benefits" aria-label="Account benefits">
              {["No password needed", "Basic is free", "No card needed"].map((benefit) => (
                <span key={benefit}><Check aria-hidden="true" />{benefit}</span>
              ))}
            </div>
          )}

          {isSignup && !membershipSignupEnabled ? (
            <p role="status" className="slz-auth-unavailable">New member sign-up is currently unavailable. Please try again later.</p>
          ) : (
            <>
              {googleEnabled && (!isSignup || membershipSignupEnabled) && (
                <div className="slz-auth-divider"><span />or use email<span /></div>
              )}

              {isSignup ? (
                membershipSignupEnabled && (
                  <form onSubmit={doMemberSignup} className="slz-auth-form">
                    <div className="slz-auth-name-grid">
                      <div className="slz-auth-field">
                        <label htmlFor="signup-first-name">First name</label>
                        <input id="signup-first-name" name="given-name" autoComplete="given-name" value={firstName} onChange={(event) => setFirstName(event.target.value)} maxLength={80} required />
                      </div>
                      <div className="slz-auth-field">
                        <label htmlFor="signup-last-name">Last name</label>
                        <input id="signup-last-name" name="family-name" autoComplete="family-name" value={lastName} onChange={(event) => setLastName(event.target.value)} maxLength={80} required />
                      </div>
                    </div>
                    <div className="slz-auth-field">
                      <label htmlFor="member-email">Email</label>
                      <input id="member-email" name="email" type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} maxLength={254} required />
                    </div>
                    <div className="slz-auth-field">
                      <label htmlFor="signup-password">Password</label>
                      <input id="signup-password" name="new-password" type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={8} maxLength={128} required />
                    </div>
                    <div className="slz-auth-field">
                      <label htmlFor="signup-confirm-password">Confirm password</label>
                      <input id="signup-confirm-password" name="confirm-password" type="password" autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} minLength={8} maxLength={128} required />
                    </div>
                    <label className="slz-auth-terms">
                      <input type="checkbox" checked={acceptedTerms} onChange={(event) => setAcceptedTerms(event.target.checked)} required />
                      <span>I agree to the <Link to="/legal/terms">Terms & Disclaimers</Link>. StrikLenz is informational, not investment advice, and trading involves risk.</span>
                    </label>
                    <button id="signup-submit-button" type="submit" disabled={memberAuthBusy} className="slz-auth-submit slz-auth-submit-primary">
                      {memberAuthBusy && <Loader2 className="h-4 w-4 animate-spin" />}
                      {memberAuthBusy ? "Creating account…" : "Create account"}
                    </button>
                    <p className="slz-auth-note">Email verification and password-reset emails are not configured yet. Use an address you control and save your password securely.</p>
                  </form>
                )
              ) : (
                <form onSubmit={doMemberPasswordLogin} className="slz-auth-form">
                  <div className="slz-auth-field">
                    <label htmlFor="member-email">Email</label>
                    <input id="member-email" name="email" type="email" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} maxLength={254} required />
                  </div>
                  <div className="slz-auth-field">
                    <label htmlFor="login-password">Password</label>
                    <input id="login-password" name="password" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} maxLength={128} required />
                  </div>
                  <button type="submit" disabled={memberAuthBusy} className="slz-auth-submit slz-auth-submit-secondary">
                    {memberAuthBusy && <Loader2 className="h-4 w-4 animate-spin" />}
                    {memberAuthBusy ? "Signing in…" : "Login with email"}
                  </button>
                </form>
              )}
            </>
          )}

          {/* The backend exposes test identities only to loopback development requests. */}
          {!isSignup && localTestAccounts.length > 0 && (
            <form onSubmit={doLocalTestLogin} className="slz-auth-local-test">
              <p className="slz-auth-local-test-title">Local subscription testing</p>
              <p className="slz-auth-local-test-note">Development-only test identities; available only from this computer.</p>
              <label htmlFor="local-test-email">Test account</label>
              <select
                id="local-test-email"
                value={localTestEmail}
                onChange={(event) => setLocalTestEmail(event.target.value)}
              >
                {localTestAccounts.map((email) => <option key={email} value={email}>{email}</option>)}
              </select>
              <label htmlFor="local-test-password">Test password</label>
              <input
                id="local-test-password"
                type="password"
                autoComplete="current-password"
                value={localTestPassword}
                onChange={(event) => setLocalTestPassword(event.target.value)}
                required
              />
              <button
                type="submit"
                disabled={localTestBusy || !localTestEmail}
              >
                {localTestBusy && <Loader2 className="h-4 w-4 animate-spin" />}
                {localTestBusy ? "Signing in…" : "Sign in to test this plan"}
              </button>
            </form>
          )}

          {!isSignup && guestLoginEnabled && <div className="my-5 flex items-center gap-3 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">
            <div className="h-px flex-1 bg-slate-200" /> or continue as guest <div className="h-px flex-1 bg-slate-200" />
          </div>}

          {!isSignup && pending ? (
            <div className="slz-auth-pending">
              <div className="font-semibold"><span className="slz-auth-pending-dot" /> Waiting for admin approval…</div>
              <p>Requested as <b>{pending.name}</b>. Keep this page open — you'll enter automatically.</p>
              <button onClick={() => setPending(null)}>Cancel</button>
            </div>
          ) : !isSignup && guestLoginEnabled && (
            <form onSubmit={doGuest} className="slz-auth-form">
              <div>
                <label htmlFor="guest-name">Full name</label>
                <input id="guest-name" value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Rahul Sharma" autoComplete="name" />
              </div>
              <button type="submit" disabled={busy} className="slz-auth-submit slz-auth-submit-primary">
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRight className="h-4 w-4" />}
                {busy ? "Entering…" : "Enter the desk"}
              </button>
            </form>
          )}

          <p className="slz-auth-disclaimer">By continuing, you agree to our <Link to="/legal/terms">Terms of Service</Link>.</p>
          <nav aria-label="Trust and legal pages" className="slz-auth-legal-links">
            <Link to="/legal/privacy">Privacy</Link>
            <Link to="/legal/subscriptions">Subscriptions</Link>
            <Link to="/legal/risk">Market risk</Link>
          </nav>
          <Link to="/" className="slz-auth-home-link">← Back to StrikLenz home</Link>
        </section>
      </main>
    </div>
  );
}
