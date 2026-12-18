"use client";

import React, { useEffect, useState } from "react";
import { Send } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Alert, Button, Card, CardHeader } from "@/components/ui/primitives";
import { apiFetch } from "@/lib/api";

interface CaseOption {
  id: number;
  case_number: string;
  title: string;
}

export default function AnalystSubmitReportPage() {
  const [cases, setCases] = useState<CaseOption[]>([]);
  const [selectedCase, setSelectedCase] = useState("");
  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  const [observations, setObservations] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<CaseOption[]>("/investigations").then((list) => {
      setCases(list);
      if (list.length > 0) setSelectedCase(String(list[0].id));
    });
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCase) return;
    setSubmitting(true);
    setMsg(null);
    setErr(null);
    try {
      await apiFetch("/analyst/analysis-results", {
        method: "POST",
        body: JSON.stringify({
          investigation_id: Number(selectedCase),
          title,
          executive_summary: summary,
          analyst_observations: observations,
          submit_to_investigator: true,
        }),
      });
      setMsg("Analytical report submitted to Lead Investigator and notification dispatched.");
      setTitle("");
      setSummary("");
      setObservations("");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to submit analytical report.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AppShell
      allowedRoles={["analyst"]}
      title="Submit Analytical Report"
      subtitle="Prepare formal network findings and deliver them to the assigned Investigator for case action and PDF reporting."
    >
      <Card className="max-w-3xl">
        <CardHeader title="Analytical Findings Submission" subtitle="Automatically updates case state and notifies the lead investigator" />
        <form onSubmit={handleSubmit} className="p-6 space-y-4 text-sm">
          {msg && <Alert type="success" message={msg} onClose={() => setMsg(null)} />}
          {err && <Alert type="error" message={err} onClose={() => setErr(null)} />}

          <div>
            <label className="block text-xs font-semibold uppercase text-slate-500">Target Investigation</label>
            <select value={selectedCase} onChange={(e) => setSelectedCase(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2">
              {cases.map((c) => (
                <option key={c.id} value={c.id}>{c.case_number} — {c.title}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase text-slate-500">Report Title *</label>
            <input required minLength={4} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g., Network Centrality & Identifier Overlap Assessment" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase text-slate-500">Executive Summary *</label>
            <textarea required minLength={10} rows={3} value={summary} onChange={(e) => setSummary(e.target.value)} placeholder="Summarize processed datasets, entity counts, and structural findings..." className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase text-slate-500">Analyst Observations &amp; Verification Caveats *</label>
            <textarea required minLength={5} rows={4} value={observations} onChange={(e) => setObservations(e.target.value)} placeholder="Detail potential connections requiring investigation and evidence provenance..." className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
          </div>
          <Button type="submit" loading={submitting} disabled={!selectedCase}>
            <Send className="h-4 w-4" /> Submit Findings to Investigator
          </Button>
        </form>
      </Card>
    </AppShell>
  );
}
