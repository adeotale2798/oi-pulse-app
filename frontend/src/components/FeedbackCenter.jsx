import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Loader2, MessageSquareText, Paperclip, Send, Star } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";

const CATEGORIES = [
  ["bug", "Report a bug", "Something is not working as expected."],
  ["feature_request", "Suggest a feature", "Tell us what would help your workflow."],
  ["enhancement", "Suggest an improvement", "Help us improve an existing feature."],
  ["general", "Other feedback", "Share anything else with our team."],
];
const PLATFORMS = [
  ["web", "Web browser"],
  ["ios", "iPhone / iPad"],
  ["android", "Android"],
  ["windows", "Windows app"],
  ["macos", "Mac app"],
  ["other", "Other"],
];
const STATUS_LABELS = {
  new: "New",
  in_review: "In review",
  resolved: "Resolved",
};
const ATTACHMENT_LIMIT = 10 * 1024 * 1024;
const MAX_FILES = 3;

function formatDate(value) {
  const date = value ? new Date(value) : null;
  return date && Number.isFinite(date.getTime())
    ? date.toLocaleString()
    : "Recently";
}

function AttachmentLinks({ item, onOpen }) {
  if (!item.attachments?.length) return null;
  return (
    <div className="mt-3 flex flex-wrap gap-2">
      {item.attachments.map((file) => (
        <button
          key={file.id}
          type="button"
          onClick={() => onOpen(item.id, file.id)}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
        >
          <Paperclip className="h-3.5 w-3.5" />
          {file.filename || "Attachment"}
        </button>
      ))}
    </div>
  );
}

export default function FeedbackCenter({ admin = false, compact = false }) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [category, setCategory] = useState("bug");
  const [platform, setPlatform] = useState("web");
  const [description, setDescription] = useState("");
  const [rating, setRating] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [files, setFiles] = useState([]);
  const [adminFilter, setAdminFilter] = useState("all");
  const [drafts, setDrafts] = useState({});
  const fileInput = useRef(null);
  const contactEmailEdited = useRef(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = admin && adminFilter !== "all" ? { status: adminFilter } : undefined;
      const { data } = await api.get(admin ? "/admin/feedback" : "/feedback/mine", { params });
      setItems(Array.isArray(data?.items) ? data.items : []);
      if (!admin && !contactEmailEdited.current && Object.prototype.hasOwnProperty.call(data || {}, "account_email")) {
        setContactEmail(typeof data.account_email === "string" ? data.account_email : "");
      }
      if (admin) {
        setDrafts((current) => {
          const next = { ...current };
          for (const item of data?.items || []) {
            if (!next[item.id]) next[item.id] = {
              status: item.status || "new",
              admin_reply: item.admin_reply || "",
            };
          }
          return next;
        });
      }
    } catch (error) {
      toast.error(error?.response?.data?.detail || "Could not load feedback.");
    } finally {
      setLoading(false);
    }
  }, [admin, adminFilter]);

  useEffect(() => {
    load();
  }, [load]);

  const openAttachment = async (feedbackId, attachmentId) => {
    try {
      const { data } = await api.get(
        `/feedback/${encodeURIComponent(feedbackId)}/attachments/${encodeURIComponent(attachmentId)}`,
        { responseType: "blob" },
      );
      const url = URL.createObjectURL(data);
      const link = window.document.createElement("a");
      link.href = url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (error) {
      toast.error(error?.response?.data?.detail || "Could not open this attachment.");
    }
  };

  const submit = async (event) => {
    event.preventDefault();
    if (files.length > MAX_FILES) {
      toast.error("Attach up to 3 files.");
      return;
    }
    if (files.some((file) => file.size > ATTACHMENT_LIMIT)) {
      toast.error("Each attachment must be 10 MB or smaller.");
      return;
    }
    setSending(true);
    try {
      const body = new FormData();
      body.append("category", category);
      body.append("platform", platform);
      body.append("description", description);
      if (rating) body.append("rating", rating);
      if (contactEmail.trim()) body.append("contact_email", contactEmail.trim());
      files.forEach((file) => body.append("files", file));
      await api.post("/feedback", body);
      setDescription("");
      setRating("");
      contactEmailEdited.current = false;
      setContactEmail("");
      setFiles([]);
      if (fileInput.current) fileInput.current.value = "";
      toast.success("Thank you. Your feedback was sent to the StrikLenz team.");
      await load();
    } catch (error) {
      toast.error(error?.response?.data?.detail || "Could not send feedback.");
    } finally {
      setSending(false);
    }
  };

  const saveAdminUpdate = async (item) => {
    const draft = drafts[item.id] || {};
    try {
      const { data } = await api.patch(`/admin/feedback/${encodeURIComponent(item.id)}`, {
        status: draft.status || "new",
        admin_reply: draft.admin_reply || "",
      });
      setItems((current) => current.map((row) => row.id === item.id ? data : row));
      toast.success("Feedback updated.");
    } catch (error) {
      toast.error(error?.response?.data?.detail || "Could not update feedback.");
    }
  };

  const shellClass = compact ? "" : "mx-auto max-w-4xl";

  return (
    <section className={shellClass} aria-labelledby={admin ? "feedback-admin-title" : "feedback-title"}>
      {!compact && (
        <header className="mb-6">
          <Link to="/dashboard" className="mb-3 inline-flex text-sm font-medium text-slate-600 hover:text-slate-900">
            Back to desk
          </Link>
          <h1 id="feedback-title" className="flex items-center gap-2 text-2xl font-bold text-slate-900">
            <MessageSquareText className="h-6 w-6 text-emerald-700" /> Feedback
          </h1>
          <p className="mt-1 text-sm text-slate-500">Report a problem or share an idea directly with the StrikLenz team.</p>
        </header>
      )}

      {admin ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 id="feedback-admin-title" className="text-lg font-bold text-slate-900">User feedback</h2>
              <p className="mt-1 text-xs text-slate-500">Private reports and suggestions sent by signed-in users.</p>
            </div>
            <select
              value={adminFilter}
              onChange={(event) => setAdminFilter(event.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              aria-label="Filter feedback by status"
            >
              <option value="all">All statuses</option>
              {Object.entries(STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </div>
          {loading ? (
            <p className="mt-5 text-sm text-slate-500"><Loader2 className="mr-2 inline h-4 w-4 animate-spin" />Loading feedback…</p>
          ) : items.length ? (
            <ol className="mt-5 space-y-4">
              {items.map((item) => {
                const draft = drafts[item.id] || { status: item.status || "new", admin_reply: item.admin_reply || "" };
                return (
                  <li key={item.id} className="rounded-xl border border-slate-200 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-bold text-slate-900">
                          {CATEGORIES.find(([key]) => key === item.category)?.[1] || "Feedback"}
                          <span className="ml-2 text-xs font-medium text-slate-500">
                            {item.submitter_name || "User"} · {item.submitter_role || "user"}
                          </span>
                        </p>
                        <p className="mt-1 text-xs text-slate-500">
                          {PLATFORMS.find(([key]) => key === item.platform)?.[1] || item.platform} · {formatDate(item.created_at)}
                          {item.account_email ? ` · ${item.account_email}` : ""}
                        </p>
                      </div>
                      <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">{STATUS_LABELS[item.status] || "New"}</span>
                    </div>
                    <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-slate-700">{item.description}</p>
                    {item.rating != null && <p className="mt-2 text-xs text-slate-500">Rating: {item.rating} / 5</p>}
                    {item.contact_email && <p className="mt-1 text-xs text-slate-500">Contact: {item.contact_email}</p>}
                    <AttachmentLinks item={item} onOpen={openAttachment} />
                    <div className="mt-4 grid gap-3 border-t border-slate-100 pt-4 sm:grid-cols-[150px_1fr_auto]">
                      <select
                        value={draft.status}
                        onChange={(event) => setDrafts((current) => ({
                          ...current,
                          [item.id]: { ...draft, status: event.target.value },
                        }))}
                        className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                        aria-label={`Status for feedback from ${item.submitter_name || "user"}`}
                      >
                        {Object.entries(STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                      </select>
                      <textarea
                        rows={2}
                        maxLength={4000}
                        value={draft.admin_reply}
                        onChange={(event) => setDrafts((current) => ({
                          ...current,
                          [item.id]: { ...draft, admin_reply: event.target.value },
                        }))}
                        placeholder="Optional reply visible to the user"
                        className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                        aria-label="Admin reply"
                      />
                      <button
                        type="button"
                        onClick={() => saveAdminUpdate(item)}
                        className="self-start rounded-lg bg-emerald-700 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-800"
                      >
                        Save
                      </button>
                    </div>
                  </li>
                );
              })}
            </ol>
          ) : (
            <p className="mt-5 rounded-xl bg-slate-50 p-4 text-sm text-slate-600">No feedback reports match this filter.</p>
          )}
        </div>
      ) : (
        <div className="space-y-5">
          <form onSubmit={submit} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="text-lg font-bold text-slate-900">Send feedback</h2>
            <p className="mt-1 text-sm text-slate-500">Your report is visible only to you and the Admin team.</p>
            <fieldset className="mt-4">
              <legend className="text-sm font-semibold text-slate-700">What would you like to share?</legend>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                {CATEGORIES.map(([value, label, hint]) => (
                  <button
                    key={value}
                    type="button"
                    aria-label={label}
                    aria-pressed={category === value}
                    onClick={() => setCategory(value)}
                    className={`rounded-xl border p-3 text-left transition-colors ${
                      category === value
                        ? "border-emerald-700 bg-emerald-50 text-emerald-950"
                        : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50"
                    }`}
                  >
                    <span className="block text-sm font-semibold">{label}</span>
                    <span className="mt-1 block text-xs font-normal text-slate-500">{hint}</span>
                  </button>
                ))}
              </div>
            </fieldset>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <label className="text-sm font-medium text-slate-700">
                Where did it happen?
                <select value={platform} onChange={(event) => setPlatform(event.target.value)} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5">
                  {PLATFORMS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </label>
            </div>
            <label className="mt-4 block text-sm font-medium text-slate-700">
              Details
              <textarea
                required
                minLength={1}
                maxLength={5000}
                rows={6}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                placeholder="Tell us what happened or what would make the app better."
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm leading-6"
              />
              <span className="mt-1 block text-right text-xs text-slate-400">{description.length} / 5,000</span>
            </label>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <fieldset>
                <legend className="text-sm font-medium text-slate-700">How was your experience? <span className="font-normal text-slate-400">Optional</span></legend>
                <div className="mt-2 flex items-center gap-1" role="group" aria-label="Experience rating">
                  {[1, 2, 3, 4, 5].map((value) => (
                    <label
                      key={value}
                      className={`cursor-pointer rounded-md p-1 ${
                        Number(rating) >= value ? "text-amber-500" : "text-slate-300"
                      }`}
                    >
                      <input
                        type="radio"
                        name="feedback-experience-rating"
                        value={value}
                        checked={rating === String(value)}
                        onChange={(event) => setRating(event.target.value)}
                        aria-label={`${value} out of 5 stars`}
                        className="peer sr-only"
                      />
                      <Star
                        className="h-7 w-7 peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-emerald-700"
                        fill={Number(rating) >= value ? "currentColor" : "none"}
                        aria-hidden="true"
                      />
                    </label>
                  ))}
                  <button
                    type="button"
                    onClick={() => setRating("")}
                    disabled={!rating}
                    className="ml-2 text-xs font-medium text-slate-500 underline underline-offset-2 disabled:no-underline disabled:opacity-50"
                  >
                    Skip
                  </button>
                </div>
                <p className="mt-1 text-xs text-slate-500">This rating is private feedback for the team.</p>
              </fieldset>
              <label className="text-sm font-medium text-slate-700">
                Contact email (optional)
                <input
                  type="email"
                  maxLength={254}
                  value={contactEmail}
                  autoComplete="email"
                  onChange={(event) => {
                    contactEmailEdited.current = true;
                    setContactEmail(event.target.value);
                  }}
                  placeholder="name@example.com"
                  className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2.5"
                />
                <span className="mt-1 block text-xs font-normal text-slate-500">Prefilled from your account when available; you can change or remove it.</span>
              </label>
            </div>
            <label className="mt-4 block text-sm font-medium text-slate-700">
              Attach screenshots or a PDF (optional)
              <input
                ref={fileInput}
                type="file"
                multiple
                accept="image/png,image/jpeg,image/webp,application/pdf"
                onChange={(event) => setFiles(Array.from(event.target.files || []))}
                className="mt-1 block w-full text-sm text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:text-sm file:font-semibold"
              />
              <span className="mt-1 block text-xs text-slate-400">Up to 3 files, 10 MB each. PNG, JPEG, WebP, or PDF.</span>
            </label>
            <button type="submit" disabled={sending || !description.trim()} className="mt-5 inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50">
              {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              {sending ? "Sending…" : "Send feedback"}
            </button>
          </form>

          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm" aria-labelledby="feedback-history-title">
            <h2 id="feedback-history-title" className="text-lg font-bold text-slate-900">Your reports</h2>
            {loading ? (
              <p className="mt-4 text-sm text-slate-500"><Loader2 className="mr-2 inline h-4 w-4 animate-spin" />Loading your reports…</p>
            ) : items.length ? (
              <ol className="mt-4 space-y-4">
                {items.map((item) => (
                  <li key={item.id} className="border-t border-slate-100 pt-4 first:border-0 first:pt-0">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-bold text-slate-800">{CATEGORIES.find(([key]) => key === item.category)?.[1] || "Feedback"}</p>
                      <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">{STATUS_LABELS[item.status] || "New"}</span>
                    </div>
                    <p className="mt-1 text-xs text-slate-500">{formatDate(item.created_at)}</p>
                    <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-700">{item.description}</p>
                    {item.admin_reply && (
                      <div className="mt-3 rounded-lg border-l-2 border-emerald-600 bg-emerald-50 p-3">
                        <p className="text-xs font-bold uppercase tracking-wide text-emerald-900">Reply from StrikLenz</p>
                        <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-emerald-950">{item.admin_reply}</p>
                      </div>
                    )}
                    <AttachmentLinks item={item} onOpen={openAttachment} />
                  </li>
                ))}
              </ol>
            ) : (
              <p className="mt-3 text-sm text-slate-600">Your feedback reports and replies will appear here.</p>
            )}
          </section>
        </div>
      )}
    </section>
  );
}
