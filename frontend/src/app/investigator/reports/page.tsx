"use client";

import React, { useEffect, useState } from "react";
import { CheckCircle2, Download, HelpCircle, Link2, Search, XCircle } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Alert, Badge, Button, Card, CardHeader, EmptyState, LoadingState } from "@/components/ui/primitives";
import { apiFetch } from "@/lib/api";
import { formatBytes, formatDateTime, statusBadgeVariant } from "@/lib/utils";

interface IncomingReport {
  id: number;
  report_number: string;
  reporter_name?: string | null;
  title: string;
  crime_category: string;
  incident_date: string;
  location: string;
  description: string;
  people_involved?: string | null;
  is_anonymous?: boolean;
  status: string;
  verification_notes?: string | null;
  linked_investigation_id?: number | null;
  linked_case_number?: string | null;
  evidence_files: Array<{ id: number; original_filename: string; file_size: number }>;
  created_at: string;
}

interface CaseSummary {
  id: number;
  case_number: string;
  title: string;
}

export default function IncomingReportsPage() {
  const [reports, setReports] = useState<IncomingReport[]>([]);
  const [cases, setCases] = useState<CaseSummary[]>([]);
  const [selected, setSelected] = useState<IncomingReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [notes, setNotes] = useState("");
  const [rejectReason, setRejectReason] = useState("");
  const [linkCaseId, setLinkCaseId] = useState<string>("");
  const [search, setSearch] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const [repData, caseData] = await Promise.all([
        apiFetch<IncomingReport[]>(`/investigator/incoming-reports${search ? `?search=${encodeURIComponent(search)}` : ""}`),
        apiFetch<CaseSummary[]>("/investigations"),
      ]);
      setReports(repData);
      setCases(caseData);
      if (repData.length > 0 && !selected) {
        setSelected(repData[0]);
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to load incoming reports.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const performReview = async (
    action: "under_review" | "request_info" | "accept" | "reject" | "link_case",
    createNew = false
  ) => {
    if (!selected) return;
    setSubmitting(true);
    setMsg(null);
    setErr(null);
    try {
      const updated = await apiFetch<IncomingReport>(`/investigator/incoming-reports/${selected.id}/review`, {
        method: "POST",
        body: JSON.stringify({
          action,
          verification_notes: notes || undefined,
          rejection_reason: action === "reject" ? rejectReason : undefined,
          linked_investigation_id: linkCaseId ? Number(linkCaseId) : undefined,
          create_new_investigation: createNew,
          new_case_priority: "high",
        }),
      });
      setMsg(`Report ${updated.report_number} updated to '${updated.status.replace(/_/g, " ")}'.`);
      setSelected(updated);
      setNotes("");
      setRejectReason("");
      load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Review action failed.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AppShell
      allowedRoles={["investigator"]}
      title="Incoming Citizen Reports"
      subtitle="Verify citizen submissions, inspect evidence attachments, request additional info, or link to an investigation case."
    >
      {msg && <div className="mb-4"><Alert type="success" message={msg} onClose={() => setMsg(null)} /></div>}
      {err && <div className="mb-4"><Alert type="error" message={err} onClose={() => setErr(null)} /></div>}

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        <Card className="lg:col-span-2">
          <CardHeader
            title="Report Queue"
            action={
              <div className="flex gap-1.5">
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search..."
                  className="w-32 rounded-lg border border-slate-300 px-2.5 py-1 text-xs"
                />
                <Button size="sm" variant="outline" onClick={load}><Search className="h-3.5 w-3.5" /></Button>
              </div>
            }
          />
          <div className="divide-y divide-slate-100 max-h-[640px] overflow-y-auto">
            {loading ? (
              <LoadingState />
            ) : reports.length === 0 ? (
              <div className="p-6"><EmptyState title="No incoming reports" description="Citizen submissions will appear here." /></div>
            ) : (
              reports.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setSelected(r)}
                  className={`w-full text-left p-4 transition-colors hover:bg-slate-50 ${
                    selected?.id === r.id ? "bg-blue-50/70 border-l-4 border-[#2563EB]" : ""
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-xs font-semibold text-[#2563EB]">{r.report_number}</span>
                      {r.is_anonymous && <Badge variant="warning">Anonymous</Badge>}
                    </div>
                    <Badge variant={statusBadgeVariant(r.status)}>{r.status.replace(/_/g, " ")}</Badge>
                  </div>
                  <p className="mt-1 text-sm font-semibold text-[#101B33]">{r.title}</p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {r.crime_category} · {r.location} · {formatDateTime(r.created_at)}
                  </p>
                </button>
              ))
            )}
          </div>
        </Card>

        <Card className="lg:col-span-3">
          {selected ? (
            <div>
              <CardHeader
                title={`${selected.report_number} — ${selected.title}`}
                subtitle={`Submitted by ${selected.reporter_name || "Citizen"} · ${selected.location} (${selected.incident_date})`}
                action={<Badge variant={statusBadgeVariant(selected.status)}>{selected.status.replace(/_/g, " ")}</Badge>}
              />
              <div className="p-5 space-y-5 text-sm">
                <div>
                  <p className="text-xs font-semibold uppercase text-slate-500">Incident Narrative</p>
                  <p className="mt-1 text-slate-700 whitespace-pre-line">{selected.description}</p>
                </div>

                {selected.people_involved && (
                  <div>
                    <p className="text-xs font-semibold uppercase text-slate-500">People Mentioned</p>
                    <p className="mt-1 text-slate-700">{selected.people_involved}</p>
                  </div>
                )}

                {selected.linked_case_number && (
                  <Alert type="info" message={`Linked to Investigation Case: ${selected.linked_case_number}`} />
                )}

                <div>
                  <p className="text-xs font-semibold uppercase text-slate-500 mb-2">Citizen Evidence Attachments</p>
                  {selected.evidence_files.length === 0 ? (
                    <p className="text-xs text-slate-500">No files attached.</p>
                  ) : (
                    <div className="space-y-2">
                      {selected.evidence_files.map((ev) => (
                        <div key={ev.id} className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-xs">
                          <span>{ev.original_filename} ({formatBytes(ev.file_size)})</span>
                          <a href={`/api/v1/evidence/${ev.id}/download`} target="_blank" rel="noreferrer">
                            <Button size="sm" variant="outline"><Download className="h-3.5 w-3.5" /> Download</Button>
                          </a>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="border-t border-slate-100 pt-4 space-y-3">
                  <div>
                    <label className="block text-xs font-semibold uppercase text-slate-500">Verification / Request Notes</label>
                    <textarea
                      rows={2}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Add verification notes or specify additional information required..."
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={linkCaseId}
                      onChange={(e) => setLinkCaseId(e.target.value)}
                      className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                    >
                      <option value="">Select existing case to link...</option>
                      {cases.map((c) => (
                        <option key={c.id} value={c.id}>{c.case_number} — {c.title}</option>
                      ))}
                    </select>
                    <Button size="sm" variant="outline" disabled={!linkCaseId || submitting} onClick={() => performReview("link_case", false)}>
                      <Link2 className="h-3.5 w-3.5" /> Accept &amp; Link Case
                    </Button>
                    <Button size="sm" disabled={submitting} onClick={() => performReview("accept", true)}>
                      <CheckCircle2 className="h-3.5 w-3.5" /> Accept &amp; Create New Case
                    </Button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Button size="sm" variant="secondary" disabled={submitting} onClick={() => performReview("under_review")}>
                      Mark Under Review
                    </Button>
                    <Button size="sm" variant="outline" disabled={submitting} onClick={() => performReview("request_info")}>
                      <HelpCircle className="h-3.5 w-3.5" /> Request Info
                    </Button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                    <input
                      value={rejectReason}
                      onChange={(e) => setRejectReason(e.target.value)}
                      placeholder="Rejection reason (required if rejecting)..."
                      className="flex-1 min-w-48 rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                    />
                    <Button size="sm" variant="danger" disabled={!rejectReason.trim() || submitting} onClick={() => performReview("reject")}>
                      <XCircle className="h-3.5 w-3.5" /> Reject Report
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="p-10 text-center text-xs text-slate-500">Select a report from the queue to inspect.</div>
          )}
        </Card>
      </div>
    </AppShell>
  );
}
