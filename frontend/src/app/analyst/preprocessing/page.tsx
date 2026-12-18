"use client";

import React, { useEffect, useState } from "react";
import { Play } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Alert, Badge, Button, Card, CardHeader, EmptyState, LoadingState } from "@/components/ui/primitives";
import { apiFetch } from "@/lib/api";
import { statusBadgeVariant } from "@/lib/utils";

interface DatasetItem {
  id: number;
  investigation_id: number;
  case_number?: string | null;
  dataset_type: string;
  original_filename: string;
  row_count: number;
  processing_status: string;
  preprocessing_summary?: {
    total_records?: number;
    duplicate_records_flagged?: number;
    records_with_missing_values?: number;
    transformations?: Record<string, number>;
  } | null;
}

interface SourceRecordRow {
  id: number;
  record_index: number;
  raw_data: Record<string, string>;
  cleaned_data: Record<string, string>;
  transformations_log: string[];
  validation_errors: string[];
  is_duplicate: boolean;
  has_missing_values: boolean;
}

export default function AnalystPreprocessingPage() {
  const [datasets, setDatasets] = useState<DatasetItem[]>([]);
  const [selectedDs, setSelectedDs] = useState<string>("");
  const [records, setRecords] = useState<SourceRecordRow[]>([]);
  const [summary, setSummary] = useState<DatasetItem["preprocessing_summary"]>(null);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const loadDatasets = async () => {
    setLoading(true);
    try {
      const urlCase = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("caseId") : null;
      const ds = await apiFetch<DatasetItem[]>("/datasets");
      setDatasets(ds);
      if (urlCase && ds.some((d) => String(d.investigation_id) === urlCase)) {
        const match = ds.find((d) => String(d.investigation_id) === urlCase);
        if (match) setSelectedDs(String(match.id));
      } else if (ds.length > 0 && !selectedDs) {
        setSelectedDs(String(ds[0].id));
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to load datasets.");
    } finally {
      setLoading(false);
    }
  };

  const loadRecords = async (dsId: string) => {
    if (!dsId) return;
    try {
      const res = await apiFetch<{
        preprocessing_summary: DatasetItem["preprocessing_summary"];
        records: SourceRecordRow[];
      }>(`/analyst/datasets/${dsId}/records`);
      setSummary(res.preprocessing_summary);
      setRecords(res.records);
    } catch {
      setRecords([]);
    }
  };

  useEffect(() => {
    loadDatasets();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (selectedDs) loadRecords(selectedDs);
  }, [selectedDs]);

  const runPreprocess = async () => {
    if (!selectedDs) return;
    setRunning(true);
    setMsg(null);
    setErr(null);
    try {
      const res = await apiFetch<{ preprocessing_summary: DatasetItem["preprocessing_summary"] }>(
        `/analyst/datasets/${selectedDs}/preprocess`,
        { method: "POST" }
      );
      setSummary(res.preprocessing_summary);
      setMsg("Pandas preprocessing & normalization completed; original records preserved with transformation audit logs.");
      loadDatasets();
      loadRecords(selectedDs);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Preprocessing failed.");
    } finally {
      setRunning(false);
    }
  };

  return (
    <AppShell
      allowedRoles={["analyst"]}
      title="Data Preprocessing Module (Pandas)"
      subtitle="Clean whitespace, standardize dates, normalize phone numbers and names, flag duplicates, and inspect original vs cleaned records."
    >
      {msg && <div className="mb-4"><Alert type="success" message={msg} onClose={() => setMsg(null)} /></div>}
      {err && <div className="mb-4"><Alert type="error" message={err} onClose={() => setErr(null)} /></div>}

      <Card className="p-4 mb-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <label className="text-xs font-semibold uppercase text-slate-500">Dataset:</label>
          <select
            value={selectedDs}
            onChange={(e) => setSelectedDs(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
          >
            {datasets.map((d) => (
              <option key={d.id} value={d.id}>
                {d.case_number} · {d.original_filename} ({d.dataset_type.toUpperCase()})
              </option>
            ))}
          </select>
        </div>
        <Button size="sm" onClick={runPreprocess} loading={running} disabled={!selectedDs}>
          <Play className="h-3.5 w-3.5" /> Run Pandas Preprocessing
        </Button>
      </Card>

      {summary && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-6">
          <Card className="p-4">
            <p className="text-xs text-slate-500 uppercase">Total Preserved Rows</p>
            <p className="mt-1 text-xl font-bold text-[#101B33]">{summary.total_records ?? 0}</p>
          </Card>
          <Card className="p-4">
            <p className="text-xs text-slate-500 uppercase">Duplicates Flagged</p>
            <p className="mt-1 text-xl font-bold text-[#D97706]">{summary.duplicate_records_flagged ?? 0}</p>
          </Card>
          <Card className="p-4">
            <p className="text-xs text-slate-500 uppercase">Rows With Missing Fields</p>
            <p className="mt-1 text-xl font-bold text-[#DC2626]">{summary.records_with_missing_values ?? 0}</p>
          </Card>
          <Card className="p-4">
            <p className="text-xs text-slate-500 uppercase">Phones / Dates Normalized</p>
            <p className="mt-1 text-xl font-bold text-[#2563EB]">
              {(summary.transformations?.phones_normalized ?? 0) + (summary.transformations?.dates_standardized ?? 0)}
            </p>
          </Card>
        </div>
      )}

      <Card>
        <CardHeader title="Original vs Cleaned Records Comparison" subtitle="Original data is never silently discarded; every transformation is logged" />
        {loading ? (
          <LoadingState />
        ) : records.length === 0 ? (
          <div className="p-6"><EmptyState title="No preprocessed records yet" description="Click 'Run Pandas Preprocessing' above to process the selected dataset." /></div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">#</th>
                  <th className="px-4 py-3">Original Record</th>
                  <th className="px-4 py-3">Cleaned Record</th>
                  <th className="px-4 py-3">Flags &amp; Transformation Log</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {records.map((r) => (
                  <tr key={r.id} className="align-top hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-mono font-bold text-slate-600">{r.record_index}</td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-600 max-w-xs break-all">
                      {JSON.stringify(r.raw_data)}
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-[#101B33] max-w-xs break-all">
                      {JSON.stringify(r.cleaned_data)}
                    </td>
                    <td className="px-4 py-3 space-y-1">
                      <div className="flex flex-wrap gap-1">
                        {r.is_duplicate && <Badge variant="warning">Duplicate</Badge>}
                        {r.has_missing_values && <Badge variant="danger">Missing Field</Badge>}
                        {!r.is_duplicate && !r.has_missing_values && <Badge variant={statusBadgeVariant("validated")}>Clean</Badge>}
                      </div>
                      {r.transformations_log.length > 0 && (
                        <ul className="list-disc pl-4 text-slate-600">
                          {r.transformations_log.map((t, idx) => <li key={idx}>{t}</li>)}
                        </ul>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </AppShell>
  );
}
