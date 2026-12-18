"use client";

import React, { useEffect, useState } from "react";
import { HelpCircle, LifeBuoy, PhoneCall, Send, ShieldCheck } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Alert, Badge, Button, Card, CardHeader, LoadingState } from "@/components/ui/primitives";
import { apiFetch } from "@/lib/api";
import { formatDateTime, statusBadgeVariant } from "@/lib/utils";

interface SupportTicket {
  id: number;
  ticket_number: string;
  subject: string;
  category: string;
  message: string;
  status: string;
  admin_reply?: string | null;
  created_at: string;
}

const FAQS = [
  {
    q: "What is the difference between 'Report a Crime' and 'Submit Anonymous Tip'?",
    a: "Standard Crime Reports include your citizen name and optional contact info for direct follow-up. Anonymous Tips mask your name as 'Anonymous Citizen' and hide your contact information from investigators while still giving you a TIP reference number to track progress.",
  },
  {
    q: "Which evidence file formats are accepted and how is integrity preserved?",
    a: "CrimeNexus accepts PNG, JPG, WEBP, PDF, TXT, CSV, DOC, and DOCX files up to 15 MB. Every uploaded file is hashed with SHA-256 upon upload to preserve chain-of-custody verification.",
  },
  {
    q: "What happens after I submit a report or tip?",
    a: "An authorized Investigator reviews the submission, may request additional details if needed, and either links it to an active investigation or opens a new case. You receive real-time notifications on every status change.",
  },
  {
    q: "Can I see confidential criminal network graphs linked to my report?",
    a: "For investigation security and privacy, raw CDR/financial datasets and internal network graphs are restricted to authorized Investigators and Intelligence Analysts. You can view your linked case number and official status updates in My Reports.",
  },
];

export default function CitizenHelpSupportPage() {
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [loading, setLoading] = useState(true);
  const [subject, setSubject] = useState("");
  const [category, setCategory] = useState("report_guidance");
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = () => {
    setLoading(true);
    apiFetch<SupportTicket[]>("/citizen/support")
      .then(setTickets)
      .catch((e) => setErr(e.message))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  const submitTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setMsg(null);
    setErr(null);
    try {
      const res = await apiFetch<SupportTicket>("/citizen/support", {
        method: "POST",
        body: JSON.stringify({ subject, category, message }),
      });
      setMsg(`Support inquiry ${res.ticket_number} submitted. Platform administration has been notified.`);
      setSubject("");
      setMessage("");
      load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to submit inquiry.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AppShell
      allowedRoles={["user"]}
      title="Help & Support"
      subtitle="Guidance on reporting procedures, anonymous tips, evidence integrity, and direct citizen support inquiries."
    >
      <div className="space-y-6">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Card className="p-5 flex items-start gap-3">
            <div className="rounded-lg bg-red-50 p-2.5 text-[#DC2626]">
              <PhoneCall className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[#101B33]">Emergency Advisory</h3>
              <p className="mt-1 text-xs text-slate-600">
                For immediate physical emergencies, contact local emergency services (112 / 100) before filing an online report.
              </p>
            </div>
          </Card>

          <Card className="p-5 flex items-start gap-3">
            <div className="rounded-lg bg-blue-50 p-2.5 text-[#2563EB]">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[#101B33]">SHA-256 Evidence Integrity</h3>
              <p className="mt-1 text-xs text-slate-600">
                Uploaded citizen documents and screenshots receive cryptographic SHA-256 fingerprints upon submission.
              </p>
            </div>
          </Card>

          <Card className="p-5 flex items-start gap-3">
            <div className="rounded-lg bg-emerald-50 p-2.5 text-[#16A34A]">
              <LifeBuoy className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[#101B33]">Portal Support Desk</h3>
              <p className="mt-1 text-xs text-slate-600">
                Need help tracking a report or updating evidence? Submit an inquiry below for administrator assistance.
              </p>
            </div>
          </Card>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card>
            <CardHeader title="Frequently Asked Questions" subtitle="Citizen Portal & Investigation Workflow Guide" />
            <div className="divide-y divide-slate-100 p-5 space-y-4">
              {FAQS.map((item, idx) => (
                <div key={idx} className={idx > 0 ? "pt-4" : ""}>
                  <p className="flex items-start gap-2 text-xs font-bold text-[#101B33]">
                    <HelpCircle className="h-4 w-4 text-[#2563EB] shrink-0 mt-0.5" />
                    {item.q}
                  </p>
                  <p className="mt-1.5 pl-6 text-xs text-slate-600 leading-relaxed">{item.a}</p>
                </div>
              ))}
            </div>
          </Card>

          <div className="space-y-6">
            <Card>
              <CardHeader title="Submit Support Inquiry" subtitle="Direct assistance request for technical or reporting issues" />
              <form onSubmit={submitTicket} className="p-5 space-y-3 text-sm">
                {msg && <Alert type="success" message={msg} onClose={() => setMsg(null)} />}
                {err && <Alert type="error" message={err} onClose={() => setErr(null)} />}

                <div>
                  <label className="block text-xs font-semibold uppercase text-slate-500">Category</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                  >
                    <option value="report_guidance">Report Submission Guidance</option>
                    <option value="evidence_upload">Evidence Upload Issue</option>
                    <option value="status_inquiry">Report Status Inquiry</option>
                    <option value="account_security">Account &amp; Privacy Question</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold uppercase text-slate-500">Subject *</label>
                  <input
                    required
                    minLength={4}
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    placeholder="Brief summary of your question"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold uppercase text-slate-500">Message *</label>
                  <textarea
                    required
                    minLength={10}
                    rows={3}
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder="Describe how we can assist you..."
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>

                <Button type="submit" size="sm" loading={submitting}>
                  <Send className="h-3.5 w-3.5" /> Submit Inquiry
                </Button>
              </form>
            </Card>

            <Card>
              <CardHeader title="My Support Inquiries" subtitle="Submitted questions and status" />
              <div className="p-5">
                {loading ? (
                  <LoadingState label="Loading inquiries..." />
                ) : tickets.length === 0 ? (
                  <p className="text-xs text-slate-500">You have not submitted any support inquiries yet.</p>
                ) : (
                  <div className="space-y-3">
                    {tickets.map((t) => (
                      <div key={t.id} className="rounded-lg border border-slate-200 p-3 text-xs space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-semibold text-[#2563EB]">{t.ticket_number}</span>
                          <Badge variant={statusBadgeVariant(t.status)}>{t.status}</Badge>
                        </div>
                        <p className="font-semibold text-[#101B33]">{t.subject}</p>
                        <p className="text-slate-600">{t.message}</p>
                        <p className="text-[11px] text-slate-400">Submitted {formatDateTime(t.created_at)}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </Card>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
