"use client";

import React, { useEffect, useState } from "react";
import { FileSpreadsheet, Upload } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Alert, Badge, Button, Card, CardHeader, LoadingState } from "@/components/ui/primitives";
import { apiFetch } from "@/lib/api";
import { formatBytes, formatDateTime, statusBadgeVariant } from "@/lib/utils";

interface CaseOption {
  id: number;
  case_number: string;
  title: string;
}

interface DatasetRow {
  id: number;
  investigation_id: number;
  case_number?: string | null;
  dataset_type: string;
  original_filename: string;
  file_format: string;
  file_size: number;
  row_count: number;
  processing_status: string;
  error_message?: string | null;
  uploaded_at: string;
}

export default function InvestigatorUploadsPage() {
  const [cases, setCases] = useState<CaseOption[]>([]);
  const [datasets, setDatasets] = useState<DatasetRow[]>([]);
  const [selectedCase, setSelectedCase] = useState("");
  const [datasetType, setDatasetType] = useState("cdr");
  const [file, setFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const [c, ds] = await Promise.all([
        apiFetch<CaseOption[]>("/investigations"),
        apiFetch<DatasetRow[]>("/datasets"),
      ]);
      setCases(c);
      setDatasets(ds);
      if (c.length > 0 && !selectedCase) setSelectedCase(String(c[0].id));
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to load datasets.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCase || !file) return;
    setUploading(true);
    setMsg(null);
    setErr(null);
    try {
      const fd = new FormData();
      fd.append("dataset_type", datasetType);
      fd.append("file", file);
      const res = await apiFetch<DatasetRow>(`/investigations/${selectedCase}/datasets`, {
        method: "POST",
        body: fd,
      });
      setMsg(`Uploaded ${res.original_filename} (${res.row_count} rows, status: ${res.processing_status}).`);
      setFile(null);
      load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Upload failed.");
    } finally {
      setUploading(false);
    }
  };

  return (
    <AppShell
      allowedRoles={["investigator"]}
      title="Investigation Data Upload"
      subtitle="Upload synthetic FIR, Call Detail Records (CDR), Financial, Criminal History, or Social Media datasets (CSV, Excel, PDF)."
    >
      {msg && <div className="mb-4"><Alert type="success" message={msg} onClose={() => setMsg(null)} /></div>}
      {err && <div className="mb-4"><Alert type="error" message={err} onClose={() => setErr(null)} /></div>}

      <Card className="mb-6">
        <CardHeader title="Upload Investigation Dataset" subtitle="Files are validated for extension, signature, and size (max 15 MB)." />
        <form onSubmit={handleUpload} className="p-5 grid grid-cols-1 sm:grid-cols-4 gap-4 items-end text-sm">
          <div>
            <label className="block text-xs font-semibold uppercase text-slate-500">Target Investigation</label>
            <select value={selectedCase} onChange={(e) => setSelectedCase(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs">
              {cases.map((c) => (
                <option key={c.id} value={c.id}>{c.case_number} — {c.title}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase text-slate-500">Record Category</label>
            <select value={datasetType} onChange={(e) => setDatasetType(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs">
              <option value="fir">FIR Records</option>
              <option value="cdr">Call Detail Records (CDR)</option>
              <option value="financial">Financial Transactions</option>
              <option value="criminal_history">Criminal History</option>
              <option value="social_media">Social Media Records</option>
              <option value="other">Other Investigation Document</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase text-slate-500">File (CSV, XLSX, PDF)</label>
            <input
              type="file"
              accept=".csv,.xlsx,.xls,.pdf"
              onChange={(e) => setFile(e.target.files?.[0] || null)}
              className="mt-1 w-full text-xs"
            />
          </div>
          <Button type="submit" disabled={!file || !selectedCase} loading={uploading}>
            <Upload className="h-4 w-4" /> Upload &amp; Validate
          </Button>
        </form>
      </Card>

      <Card>
        <CardHeader title="Uploaded Datasets Registry" subtitle="Track validation and preprocessing state across authorized investigations" />
        {loading ? (
          <LoadingState />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Case</th>
                  <th className="px-4 py-3">Filename</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Rows / Size</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Uploaded</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {datasets.map((d) => (
                  <tr key={d.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-[#2563EB]">{d.case_number}</td>
                    <td className="px-4 py-3 font-medium text-[#101B33] flex items-center gap-2">
                      <FileSpreadsheet className="h-4 w-4 text-slate-400" />
                      {d.original_filename}
                    </td>
                    <td className="px-4 py-3 text-xs uppercase text-slate-600">{d.dataset_type} ({d.file_format})</td>
                    <td className="px-4 py-3 text-xs text-slate-600">{d.row_count} rows · {formatBytes(d.file_size)}</td>
                    <td className="px-4 py-3"><Badge variant={statusBadgeVariant(d.processing_status)}>{d.processing_status}</Badge></td>
                    <td className="px-4 py-3 text-xs text-slate-500">{formatDateTime(d.uploaded_at)}</td>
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
