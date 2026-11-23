import React, { useEffect, useState } from "react";
import { Loader2, Save } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { getDefaultTermsText } from "@/pages/PublicLegalPage";

export default function AdminLegalTermsEditor() {
  const [revision, setRevision] = useState("");
  const [content, setContent] = useState("");
  const [initialContent, setInitialContent] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    api.get("/legal/terms")
      .then(({ data }) => {
        if (!active) return;
        setRevision(data?.revision || "2026-11-23");
        const currentContent = data?.content || getDefaultTermsText();
        setContent(currentContent);
        setInitialContent(currentContent);
      })
      .catch((error) => {
        if (!active) return;
        toast.error(error?.response?.data?.detail || "Could not load the current Terms.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  const publish = async () => {
    setSaving(true);
    try {
      const { data } = await api.put("/admin/legal/terms", { content });
      setRevision(data.revision);
      setContent(data.content);
      setInitialContent(data.content);
      toast.success(data.changed ? `Terms published as ${data.revision}.` : "Terms are already up to date.");
    } catch (error) {
      toast.error(error?.response?.data?.detail || "Could not publish the Terms.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6" aria-labelledby="admin-terms-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="admin-terms-title" className="text-lg font-bold text-slate-900">Terms &amp; Disclaimers</h2>
          <p className="mt-1 text-xs text-slate-500">
            Edit and publish the public Terms. Existing users receive one in-app notice when a newer revision is published.
          </p>
          {revision && <p className="mt-2 text-xs font-semibold text-emerald-800">Current revision: {revision}</p>}
        </div>
        <button
          type="button"
          onClick={publish}
          disabled={loading || saving || content.trim().length < 100 || content === initialContent}
          className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          {content === initialContent ? "No changes" : "Publish revision"}
        </button>
      </div>
      <label className="mt-4 block">
        <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-slate-500">Terms content</span>
        <textarea
          value={content}
          onChange={(event) => setContent(event.target.value)}
          disabled={loading || saving}
          rows={16}
          maxLength={50000}
          className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm leading-6 text-slate-900 outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-100 disabled:opacity-60"
          aria-label="Terms and Disclaimers content"
        />
        <span className="mt-1 block text-[11px] text-slate-400">
          Plain text with optional Markdown headings (# / ##); separate paragraphs with a blank line. HTML is displayed as text. {content.length.toLocaleString()} / 50,000 characters.
        </span>
      </label>
    </section>
  );
}
