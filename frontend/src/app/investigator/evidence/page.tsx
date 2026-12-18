"use client";

import React, { useEffect, useState } from "react";
import { Download, Paperclip, ShieldCheck, Upload } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Alert, Badge, Button, Card, CardHeader, EmptyState, LoadingState } from "@/components/ui/primitives";
import { apiFetch } from "@/lib/api";
import { formatBytes, formatDateTime } from "@/lib/utils";

interface CaseOption {
  id: number;
  case_number: string;
  title: string;
}

interface EvidenceItem {
  id: number;
  investigation_id?: number | null;
  case_number?: string | null;
  crime_report_id?: number | null;
  report_number?: string | null;
  uploaded_by_name: string;
  source_origin: string;
  original_filename: string;
  mime_type: string;
  file_size: number;
  sha256_hash: string;
  description?: string | null;
  created_at: string;
}

export default function InvestigatorEvidencePage() {
  const [cases, setCases] = useState<CaseOption[]>([]);
  const [items, setItems] = useState<EvidenceItem[]>([]);
  const [filterCase, setFilterCase] = useState("");
  const [targetCase, setTargetCase] = useState("");
  const [description, setDescription] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = async (caseFilter = filterCase) => {
    setLoading(true);
    try {
      const [caseList, evList] = await Promise.all([
        apiFetch<CaseOption[]>("/investigations"),
        apiFetch<EvidenceItem[]>(
          caseFilter ? `/investigator/evidence?investigation_id=${caseFilter}` : "/investigator/evidence"
        ),
      ]);
      setCases(caseList);
      setItems(evList);
      if (caseList.length > 0 && !targetCase) {
        setTargetCase(String(caseList[0].id));
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to load evidence registry.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterCase]);

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetCase || !file) return;
    setUploading(true);
    setMsg(null);
    setErr(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      if (description.trim()) fd.append("description", description.trim());
      const created = await apiFetch<EvidenceItem>(`/investigations/${targetCase}/evidence`, {
        method: "POST",
        body: fd,
      });
      setMsg(`Evidence '${created.original_filename}' uploaded and SHA-256 hashed.`);
      setFile(null);
      setDescription("");
      load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to upload evidence.");
    } finally {
      setUploading(false);
    }
  };

  return (
    <AppShell
      allowedRoles={["investigator"]}
      title="Evidence Management"
      subtitle="Manage citizen-submitted attachments and case evidence files with SHA-256 chain-of-custody verification."
    >
      {msg && <div className="mb-4"><Alert type="success" message={msg} onClose={() => setMsg(null)} /></div>}
      {err && <div className="mb-4"><Alert type="error" message={err} onClose={() => setErr(null)} /></div>}

      <Card className="mb-6">
        <CardHeader
          title="Attach Case Evidence File"
          subtitle="Supports PNG, JPG, WEBP, PDF, TXT, CSV, DOC, DOCX up to 15 MB"
        />
        <form onSubmit={handleUpload} className="p-5 grid grid-cols-1 sm:grid-cols-4 gap-4 items-end text-sm">
          <div>
            <label className="block text-xs font-semibold uppercase text-slate-500">Investigation Case</label>
            <select
              value={targetCase}
              onChange={(e) => setTargetCase(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
            >
              {cases.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.case_number} — {c.title}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase text-slate-500">Evidence Notes</label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="e.g., Seized ledger scan"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase text-slate-500">Evidence File</label>
            <input
              type="file"
              accept=".png,.jpg,.jpeg,.webp,.pdf,.txt,.csv,.doc,.docx"
              onChange={(e) => setFile(e.target.files?.[0] || null)}
              className="mt-1 w-full text-xs"
            />
          </div>
          <Button type="submit" disabled={!file || !targetCase} loading={uploading}>
            <Upload className="h-4 w-4" /> Attach Evidence
          </Button>
        </form>
      </Card>

      <Card>
        <CardHeader
          title="Evidence Vault & Chain of Custody"
          subtitle={`${items.length} evidence item(s) accessible`}
          action={
            <select
              value={filterCase}
              onChange={(e) => setFilterCase(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
            >
              <option value="">All Cases &amp; Citizen Reports</option>
              {cases.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.case_number} — {c.title}
                </option>
              ))}
            </select>
          }
        />
        {loading ? (
          <LoadingState />
        ) : items.length === 0 ? (
          <div className="p-6">
            <EmptyState title="No evidence files found" description="Citizen attachments and investigator uploads will appear here." />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">File</th>
                  <th className="px-4 py-3">Origin / Ref</th>
                  <th className="px-4 py-3">Uploaded By</th>
                  <th className="px-4 py-3">SHA-256 Digest</th>
                  <th className="px-4 py-3">Size / Date</th>
                  <th className="px-4 py-3 text-right">Download</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((ev) => (
                  <tr key={ev.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2 font-semibold text-[#101B33]">
                        <Paperclip className="h-3.5 w-3.5 text-slate-400" />
                        <span>{ev.original_filename}</span>
                      </div>
                      {ev.description && <p className="text-slate-500 mt-0.5">{ev.description}</p>}
                    </td>
                    <td className="px-4 py-3 space-y-1">
                      <Badge variant={ev.source_origin === "citizen_report" ? "warning" : "info"}>
                        {ev.source_origin === "citizen_report" ? "Citizen Evidence" : "Case Upload"}
                      </Badge>
                      <p className="font-mono text-[11px] text-slate-600">
                        {ev.case_number || ev.report_number || "Unlinked"}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-slate-700">{ev.uploaded_by_name}</td>
                    <td className="px-4 py-3 font-mono text-[11px] text-emerald-700">
                      <span className="inline-flex items-center gap-1">
                        <ShieldCheck className="h-3.5 w-3.5" />
                        {ev.sha256_hash.slice(0, 16)}…
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-500">
                      <p>{formatBytes(ev.file_size)}</p>
                      <p>{formatDateTime(ev.created_at)}</p>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <a href={`/api/v1/evidence/${ev.id}/download`} target="_blank" rel="noreferrer">
                        <Button size="sm" variant="outline">
                          <Download className="h-3.5 w-3.5" /> Download
                        </Button>
                      </a>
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
