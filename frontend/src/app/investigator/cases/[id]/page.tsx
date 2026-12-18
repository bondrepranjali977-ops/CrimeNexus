"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, Cpu, Download, FileText, Network } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Alert, Badge, Button, Card, CardHeader, LoadingState } from "@/components/ui/primitives";
import { apiFetch } from "@/lib/api";
import { formatBytes, formatDateTime, statusBadgeVariant } from "@/lib/utils";

interface CaseDetail {
  id: number;
  case_number: string;
  title: string;
  description: string;
  crime_category: string;
  incident_location?: string | null;
  incident_date?: string | null;
  priority: string;
  status: string;
  dataset_count: number;
  entity_count: number;
  relationship_count: number;
  pattern_count: number;
  assignments: Array<{ id: number; user_name: string; assignment_role: string }>;
}

interface DatasetItem {
  id: number;
  original_filename: string;
  dataset_type: string;
  file_format: string;
  row_count: number;
  processing_status: string;
}

interface AnalysisResultItem {
  id: number;
  title: string;
  executive_summary: string;
  analyst_observations?: string | null;
  analyst_name: string;
  status: string;
  submitted_at?: string | null;
}

interface PdfReportItem {
  id: number;
  report_number: string;
  title: string;
  file_size: number;
  generated_at: string;
}

interface EvidenceItem {
  id: number;
  original_filename: string;
  uploaded_by_name: string;
  file_size: number;
  sha256_hash: string;
  description?: string | null;
  created_at: string;
}

export default function CaseDetailPage() {
  const params = useParams<{ id: string }>();
  const [inv, setInv] = useState<CaseDetail | null>(null);
  const [datasets, setDatasets] = useState<DatasetItem[]>([]);
  const [evidenceItems, setEvidenceItems] = useState<EvidenceItem[]>([]);
  const [results, setResults] = useState<AnalysisResultItem[]>([]);
  const [pdfReports, setPdfReports] = useState<PdfReportItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [newStatus, setNewStatus] = useState("");
  const [obsText, setObsText] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const [c, ds, evs, res, reps] = await Promise.all([
        apiFetch<CaseDetail>(`/investigations/${params.id}`),
        apiFetch<DatasetItem[]>(`/investigations/${params.id}/datasets`),
        apiFetch<EvidenceItem[]>(`/investigations/${params.id}/evidence`),
        apiFetch<AnalysisResultItem[]>(`/investigations/${params.id}/analysis-results`),
        apiFetch<PdfReportItem[]>(`/investigations/reports/all?investigation_id=${params.id}`),
      ]);
      setInv(c);
      setNewStatus(c.status);
      setDatasets(ds);
      setEvidenceItems(evs);
      setResults(res);
      setPdfReports(reps);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to load investigation.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.id]);

  const updateStatus = async () => {
    if (!inv) return;
    setBusy(true);
    try {
      await apiFetch(`/investigations/${inv.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: newStatus }),
      });
      setMsg("Investigation status updated and stakeholders notified.");
      load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Update failed.");
    } finally {
      setBusy(false);
    }
  };

  const triggerAnalysis = async () => {
    if (!inv) return;
    setBusy(true);
    try {
      await apiFetch("/analysis-jobs", {
        method: "POST",
        body: JSON.stringify({ investigation_id: inv.id, job_type: "full_pipeline" }),
      });
      setMsg("Full AI/NLP & NetworkX analysis pipeline queued and executing.");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to trigger analysis.");
    } finally {
      setBusy(false);
    }
  };

  const generatePdf = async () => {
    if (!inv) return;
    setBusy(true);
    try {
      const rep = await apiFetch<PdfReportItem>(`/investigations/${inv.id}/reports/pdf`, {
        method: "POST",
        body: JSON.stringify({
          title: `${inv.case_number} Intelligence Report`,
          investigator_observations: obsText || "Investigator review recorded via Case Workspace.",
        }),
      });
      setMsg(`Generated PDF report ${rep.report_number}.`);
      setObsText("");
      load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "PDF generation failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <AppShell allowedRoles={["investigator"]} title="Investigation Case Workspace" subtitle="Case overview, datasets, analyst findings, network link, and PDF report export.">
      <div className="mb-4">
        <Link href="/investigator/cases" className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2563EB] hover:underline">
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Cases
        </Link>
      </div>

      {msg && <div className="mb-4"><Alert type="success" message={msg} onClose={() => setMsg(null)} /></div>}
      {err && <div className="mb-4"><Alert type="error" message={err} onClose={() => setErr(null)} /></div>}

      {loading ? (
        <LoadingState />
      ) : inv ? (
        <div className="space-y-6">
          <Card className="p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <span className="font-mono text-xs font-bold text-[#2563EB]">{inv.case_number}</span>
                <h2 className="mt-1 text-xl font-bold text-[#101B33]">{inv.title}</h2>
                <p className="mt-1 text-xs text-slate-500">
                  {inv.crime_category} · {inv.incident_location || "Location N/A"} · Date: {inv.incident_date || "N/A"}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={newStatus}
                  onChange={(e) => setNewStatus(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value="open">Open</option>
                  <option value="active">Active</option>
                  <option value="under_analysis">Under Analysis</option>
                  <option value="pending_review">Pending Review</option>
                  <option value="completed">Completed</option>
                  <option value="closed">Closed</option>
                </select>
                <Button size="sm" variant="outline" onClick={updateStatus} disabled={busy}>Update Status</Button>
                <Button size="sm" variant="secondary" onClick={triggerAnalysis} disabled={busy}>
                  <Cpu className="h-3.5 w-3.5" /> Run AI Analysis
                </Button>
                <Link href={`/investigator/network?caseId=${inv.id}`}>
                  <Button size="sm"><Network className="h-3.5 w-3.5" /> Open Graph</Button>
                </Link>
              </div>
            </div>

            <p className="mt-4 text-sm text-slate-700">{inv.description}</p>
            <div className="mt-4 flex flex-wrap gap-4 text-xs text-slate-600 border-t border-slate-100 pt-4">
              <span><strong>Datasets:</strong> {inv.dataset_count}</span>
              <span><strong>Entities:</strong> {inv.entity_count}</span>
              <span><strong>Relationships:</strong> {inv.relationship_count}</span>
              <span><strong>Flagged Patterns:</strong> {inv.pattern_count}</span>
              <span><strong>Assigned Team:</strong> {inv.assignments.map((a) => `${a.user_name} (${a.assignment_role})`).join(", ")}</span>
            </div>
          </Card>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card>
              <CardHeader title="Uploaded Datasets" subtitle="Source files attached to this case" />
              <div className="p-5 space-y-2 text-xs">
                {datasets.length === 0 ? (
                  <p className="text-slate-500">No datasets uploaded yet.</p>
                ) : (
                  datasets.map((d) => (
                    <div key={d.id} className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2">
                      <div>
                        <p className="font-semibold text-[#101B33]">{d.original_filename}</p>
                        <p className="text-slate-500">{d.dataset_type.toUpperCase()} · {d.row_count} rows</p>
                      </div>
                      <Badge variant={statusBadgeVariant(d.processing_status)}>{d.processing_status}</Badge>
                    </div>
                  ))
                )}
              </div>
            </Card>

            <Card>
              <CardHeader title="Analyst Submitted Findings" subtitle="Formal intelligence summaries from assigned analyst" />
              <div className="p-5 space-y-3 text-xs">
                {results.length === 0 ? (
                  <p className="text-slate-500">No analyst findings submitted yet.</p>
                ) : (
                  results.map((res) => (
                    <div key={res.id} className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-[#101B33]">{res.title}</span>
                        <Badge variant={statusBadgeVariant(res.status)}>{res.status.replace(/_/g, " ")}</Badge>
                      </div>
                      <p className="text-slate-700">{res.executive_summary}</p>
                      {res.analyst_observations && (
                        <p className="text-slate-600 whitespace-pre-line border-t border-slate-200 pt-1.5">{res.analyst_observations}</p>
                      )}
                      <p className="text-[11px] text-slate-400">By {res.analyst_name} · {formatDateTime(res.submitted_at)}</p>
                    </div>
                  ))
                )}
              </div>
            </Card>
          </div>

          <Card>
            <CardHeader
              title="Linked Case Evidence Files"
              subtitle="Citizen attachments and investigator evidence with SHA-256 verification"
              action={
                <Link href="/investigator/evidence">
                  <Button size="sm" variant="outline">Manage Evidence</Button>
                </Link>
              }
            />
            <div className="p-5 space-y-2 text-xs">
              {evidenceItems.length === 0 ? (
                <p className="text-slate-500">No evidence files attached to this case yet.</p>
              ) : (
                evidenceItems.map((ev) => (
                  <div key={ev.id} className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2">
                    <div>
                      <p className="font-semibold text-[#101B33]">{ev.original_filename}</p>
                      <p className="text-slate-500">
                        By {ev.uploaded_by_name} · {formatBytes(ev.file_size)} · SHA-256: <span className="font-mono">{ev.sha256_hash.slice(0, 14)}…</span>
                      </p>
                    </div>
                    <a href={`/api/v1/evidence/${ev.id}/download`} target="_blank" rel="noreferrer">
                      <Button size="sm" variant="outline"><Download className="h-3.5 w-3.5" /> Download</Button>
                    </a>
                  </div>
                ))
              )}
            </div>
          </Card>

          <Card>
            <CardHeader title="Generate & Download PDF Investigation Report" subtitle="Includes network graph render, metrics, entities, relationships, patterns, and disclaimer" />
            <div className="p-5 space-y-4">
              <textarea
                rows={3}
                value={obsText}
                onChange={(e) => setObsText(e.target.value)}
                placeholder="Enter investigator observations to include in the PDF report..."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <Button onClick={generatePdf} loading={busy}>
                <FileText className="h-4 w-4" /> Generate PDF Report
              </Button>

              {pdfReports.length > 0 && (
                <div className="border-t border-slate-100 pt-4 space-y-2">
                  {pdfReports.map((rep) => (
                    <div key={rep.id} className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-xs">
                      <div>
                        <p className="font-semibold text-[#101B33]">{rep.report_number} — {rep.title}</p>
                        <p className="text-slate-500">{formatBytes(rep.file_size)} · Generated {formatDateTime(rep.generated_at)}</p>
                      </div>
                      <a href={`/api/v1/reports/${rep.id}/download`} target="_blank" rel="noreferrer">
                        <Button size="sm" variant="outline"><Download className="h-3.5 w-3.5" /> Download PDF</Button>
                      </a>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </Card>
        </div>
      ) : null}
    </AppShell>
  );
}
