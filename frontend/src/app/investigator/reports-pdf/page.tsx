"use client";

import React, { useEffect, useState } from "react";
import { Download, FileText } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Alert, Button, Card, CardHeader, EmptyState, LoadingState } from "@/components/ui/primitives";
import { apiFetch } from "@/lib/api";
import { formatBytes, formatDateTime } from "@/lib/utils";

interface CaseOption {
  id: number;
  case_number: string;
  title: string;
}

interface ReportItem {
  id: number;
  case_number?: string | null;
  report_number: string;
  title: string;
  investigator_observations?: string | null;
  file_size: number;
  generated_by_name?: string | null;
  generated_at: string;
}

export default function InvestigatorPdfReportsPage() {
  const [cases, setCases] = useState<CaseOption[]>([]);
  const [reports, setReports] = useState<ReportItem[]>([]);
  const [selectedCase, setSelectedCase] = useState("");
  const [title, setTitle] = useState("");
  const [observations, setObservations] = useState("");
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const [cData, rData] = await Promise.all([
        apiFetch<CaseOption[]>("/investigations"),
        apiFetch<ReportItem[]>("/investigations/reports/all"),
      ]);
      setCases(cData);
      setReports(rData);
      if (cData.length > 0 && !selectedCase) setSelectedCase(String(cData[0].id));
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to load reports.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCase) return;
    setGenerating(true);
    setMsg(null);
    setErr(null);
    try {
      const created = await apiFetch<ReportItem>(`/investigations/${selectedCase}/reports/pdf`, {
        method: "POST",
        body: JSON.stringify({
          title: title || undefined,
          investigator_observations: observations || undefined,
        }),
      });
      setMsg(`Generated report ${created.report_number} (${formatBytes(created.file_size)}).`);
      setTitle("");
      setObservations("");
      load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to generate PDF.");
    } finally {
      setGenerating(false);
    }
  };

  return (
    <AppShell
      allowedRoles={["investigator"]}
      title="Investigation PDF Reports"
      subtitle="Compile comprehensive PDF intelligence dossiers including graph imagery, centrality metrics, pattern findings, and verification disclaimers."
    >
      {msg && <div className="mb-4"><Alert type="success" message={msg} onClose={() => setMsg(null)} /></div>}
      {err && <div className="mb-4"><Alert type="error" message={err} onClose={() => setErr(null)} /></div>}

      <Card className="mb-6">
        <CardHeader title="Generate New PDF Investigation Report" subtitle="Exports live database entities, relationships, NetworkX metrics, and rendered graph diagram" />
        <form onSubmit={handleGenerate} className="p-5 space-y-4 text-sm">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold uppercase text-slate-500">Investigation Case</label>
              <select value={selectedCase} onChange={(e) => setSelectedCase(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs">
                {cases.map((c) => (
                  <option key={c.id} value={c.id}>{c.case_number} — {c.title}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase text-slate-500">Report Title (Optional)</label>
              <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Defaults to Case Intelligence Report" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase text-slate-500">Investigator Observations</label>
            <textarea rows={3} value={observations} onChange={(e) => setObservations(e.target.value)} placeholder="Add investigator conclusions and corroboration notes..." className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" />
          </div>
          <Button type="submit" loading={generating} disabled={!selectedCase}>
            <FileText className="h-4 w-4" /> Generate PDF Dossier
          </Button>
        </form>
      </Card>

      <Card>
        <CardHeader title="Generated Reports Archive" subtitle="Downloadable PDF files stored in the CrimeNexus report repository" />
        {loading ? (
          <LoadingState />
        ) : reports.length === 0 ? (
          <div className="p-6"><EmptyState title="No reports generated yet" description="Generate a PDF report above." /></div>
        ) : (
          <div className="divide-y divide-slate-100">
            {reports.map((r) => (
              <div key={r.id} className="flex flex-wrap items-center justify-between gap-4 p-4 text-xs">
                <div>
                  <span className="font-mono font-bold text-[#2563EB]">{r.report_number} · {r.case_number}</span>
                  <p className="mt-0.5 text-sm font-semibold text-[#101B33]">{r.title}</p>
                  <p className="mt-0.5 text-slate-500">
                    {formatBytes(r.file_size)} · Generated by {r.generated_by_name || "Investigator"} on {formatDateTime(r.generated_at)}
                  </p>
                </div>
                <a href={`/api/v1/reports/${r.id}/download`} target="_blank" rel="noreferrer">
                  <Button size="sm" variant="outline"><Download className="h-3.5 w-3.5" /> Download PDF</Button>
                </a>
              </div>
            ))}
          </div>
        )}
      </Card>
    </AppShell>
  );
}
