"use client";

import React, { useEffect, useState } from "react";
import { Cpu, RefreshCw, RotateCcw } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Alert, Badge, Button, Card, CardHeader, LoadingState } from "@/components/ui/primitives";
import { apiFetch } from "@/lib/api";
import { formatDateTime, statusBadgeVariant } from "@/lib/utils";

interface CaseOption {
  id: number;
  case_number: string;
  title: string;
}

interface JobItem {
  id: number;
  investigation_id: number;
  case_number?: string | null;
  investigation_title?: string | null;
  job_type: string;
  status: string;
  progress_pct: number;
  current_stage: string;
  error_message?: string | null;
  retry_count: number;
  completed_at?: string | null;
  created_at: string;
}

export default function InvestigatorAnalysisPage() {
  const [cases, setCases] = useState<CaseOption[]>([]);
  const [jobs, setJobs] = useState<JobItem[]>([]);
  const [selectedCase, setSelectedCase] = useState("");
  const [jobType, setJobType] = useState("full_pipeline");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = async () => {
    try {
      const [cData, jData] = await Promise.all([
        apiFetch<CaseOption[]>("/investigations"),
        apiFetch<JobItem[]>("/analysis-jobs"),
      ]);
      setCases(cData);
      setJobs(jData);
      if (cData.length > 0 && !selectedCase) setSelectedCase(String(cData[0].id));
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to load analysis jobs.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const submitJob = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCase) return;
    setSubmitting(true);
    setMsg(null);
    setErr(null);
    try {
      const j = await apiFetch<JobItem>("/analysis-jobs", {
        method: "POST",
        body: JSON.stringify({ investigation_id: Number(selectedCase), job_type: jobType }),
      });
      setMsg(`Analysis job #${j.id} queued for processing.`);
      setTimeout(load, 800);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to queue job.");
    } finally {
      setSubmitting(false);
    }
  };

  const retryJob = async (id: number) => {
    await apiFetch(`/analysis-jobs/${id}/retry`, { method: "POST" });
    setTimeout(load, 800);
  };

  return (
    <AppShell
      allowedRoles={["investigator"]}
      title="AI Analysis Requests"
      subtitle="Submit uploaded investigation records for automated preprocessing, entity extraction, graph analysis, and pattern detection."
    >
      {msg && <div className="mb-4"><Alert type="success" message={msg} onClose={() => setMsg(null)} /></div>}
      {err && <div className="mb-4"><Alert type="error" message={err} onClose={() => setErr(null)} /></div>}

      <Card className="mb-6">
        <CardHeader title="Request New Analysis Pipeline Run" subtitle="Executes asynchronously in the background with per-stage status tracking." />
        <form onSubmit={submitJob} className="p-5 flex flex-wrap items-end gap-4">
          <div className="flex-1 min-w-60">
            <label className="block text-xs font-semibold uppercase text-slate-500">Select Investigation</label>
            <select value={selectedCase} onChange={(e) => setSelectedCase(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
              {cases.map((c) => (
                <option key={c.id} value={c.id}>{c.case_number} — {c.title}</option>
              ))}
            </select>
          </div>
          <div className="w-60">
            <label className="block text-xs font-semibold uppercase text-slate-500">Pipeline Scope</label>
            <select value={jobType} onChange={(e) => setJobType(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
              <option value="full_pipeline">Full Pipeline (NLP + Graph + Patterns)</option>
              <option value="preprocessing">Data Preprocessing Only</option>
              <option value="entity_extraction">Entity &amp; Relationship Extraction</option>
            </select>
          </div>
          <Button type="submit" loading={submitting}>
            <Cpu className="h-4 w-4" /> Submit Analysis Request
          </Button>
          <Button type="button" variant="outline" onClick={load}>
            <RefreshCw className="h-4 w-4" /> Refresh Status
          </Button>
        </form>
      </Card>

      <Card>
        <CardHeader title="Analysis Jobs & Progress" subtitle="Real execution status from the backend processing pipeline" />
        {loading ? (
          <LoadingState />
        ) : (
          <div className="divide-y divide-slate-100">
            {jobs.map((j) => (
              <div key={j.id} className="p-4 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-mono text-xs font-bold text-[#2563EB]">Job #{j.id} · {j.case_number}</span>
                    <p className="text-sm font-semibold text-[#101B33]">{j.investigation_title} ({j.job_type.replace(/_/g, " ")})</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant={statusBadgeVariant(j.status)}>{j.status.replace(/_/g, " ")}</Badge>
                    {j.status === "failed" && (
                      <Button size="sm" variant="outline" onClick={() => retryJob(j.id)}>
                        <RotateCcw className="h-3.5 w-3.5" /> Retry
                      </Button>
                    )}
                  </div>
                </div>
                <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                  <div className="h-full bg-[#2563EB] transition-all" style={{ width: `${j.progress_pct}%` }} />
                </div>
                <div className="flex flex-wrap justify-between text-xs text-slate-500">
                  <span>Stage: {j.current_stage} ({j.progress_pct}%)</span>
                  <span>{j.completed_at ? `Completed ${formatDateTime(j.completed_at)}` : `Requested ${formatDateTime(j.created_at)}`}</span>
                </div>
                {j.error_message && <Alert type="error" message={j.error_message} />}
              </div>
            ))}
          </div>
        )}
      </Card>
    </AppShell>
  );
}
