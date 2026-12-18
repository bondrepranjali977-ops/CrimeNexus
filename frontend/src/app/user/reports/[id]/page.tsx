"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, Download, Upload } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Alert, Badge, Button, Card, CardHeader, LoadingState } from "@/components/ui/primitives";
import { apiFetch } from "@/lib/api";
import { formatBytes, formatDateTime, statusBadgeVariant } from "@/lib/utils";

interface ReportDetail {
  id: number;
  report_number: string;
  title: string;
  crime_category: string;
  incident_date: string;
  incident_time?: string | null;
  location: string;
  description: string;
  people_involved?: string | null;
  supporting_info?: string | null;
  contact_info?: string | null;
  status: string;
  rejection_reason?: string | null;
  verification_notes?: string | null;
  linked_case_number?: string | null;
  evidence_files: Array<{
    id: number;
    original_filename: string;
    mime_type: string;
    file_size: number;
    sha256_hash: string;
    description?: string | null;
    created_at: string;
  }>;
  created_at: string;
  updated_at: string;
}

const STATUS_STEPS = [
  { key: "submitted", label: "Submitted" },
  { key: "under_review", label: "Under Review" },
  { key: "additional_info_required", label: "Additional Info Required" },
  { key: "accepted_for_investigation", label: "Accepted for Investigation" },
  { key: "closed", label: "Closed" },
];

export default function ReportDetailPage() {
  const params = useParams<{ id: string }>();
  const [report, setReport] = useState<ReportDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const load = () => {
    setLoading(true);
    apiFetch<ReportDetail>(`/citizen/reports/${params.id}`)
      .then(setReport)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.id]);

  const handleEvidenceUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !report) return;
    setUploading(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("description", "Additional citizen evidence upload");
      await apiFetch(`/citizen/reports/${report.id}/evidence`, { method: "POST", body: fd });
      setSuccessMsg(`Uploaded ${file.name} securely.`);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setUploading(false);
    }
  };

  return (
    <AppShell allowedRoles={["user"]} title="Report Status & Details" subtitle="Track investigator review status and manage uploaded evidence.">
      <div className="mb-4">
        <Link href="/user/reports" className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2563EB] hover:underline">
          <ArrowLeft className="h-3.5 w-3.5" /> Back to My Reports
        </Link>
      </div>

      {error && <Alert type="error" message={error} />}
      {successMsg && <Alert type="success" message={successMsg} />}

      {loading ? (
        <LoadingState />
      ) : report ? (
        <div className="space-y-6">
          <Card className="p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="font-mono text-xs font-semibold text-slate-500">{report.report_number}</p>
                <h2 className="mt-1 text-lg font-bold text-[#101B33]">{report.title}</h2>
                <p className="mt-1 text-xs text-slate-500">
                  {report.crime_category} · {report.location} · Incident Date: {report.incident_date}
                </p>
              </div>
              <Badge variant={statusBadgeVariant(report.status)}>{report.status.replace(/_/g, " ")}</Badge>
            </div>

            {/* Status Tracker */}
            <div className="mt-6 border-t border-slate-100 pt-5">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-3">Status Timeline</p>
              <div className="flex flex-wrap gap-2">
                {STATUS_STEPS.map((st) => {
                  const active = report.status === st.key;
                  return (
                    <div
                      key={st.key}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-medium ${
                        active ? "border-[#2563EB] bg-blue-50 text-[#2563EB]" : "border-slate-200 bg-slate-50 text-slate-500"
                      }`}
                    >
                      {st.label}
                    </div>
                  );
                })}
                {report.status === "rejected" && (
                  <div className="rounded-lg border border-red-300 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700">
                    Rejected
                  </div>
                )}
              </div>
            </div>

            {(report.verification_notes || report.rejection_reason || report.linked_case_number) && (
              <div className="mt-5 rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs space-y-1.5">
                {report.linked_case_number && (
                  <p>
                    <strong>Linked Investigation Reference:</strong> {report.linked_case_number} (Confidential case evidence remains restricted to authorized investigators)
                  </p>
                )}
                {report.verification_notes && (
                  <p><strong>Investigator Notes:</strong> {report.verification_notes}</p>
                )}
                {report.rejection_reason && (
                  <p className="text-red-700"><strong>Closure / Rejection Reason:</strong> {report.rejection_reason}</p>
                )}
              </div>
            )}

            <div className="mt-5 grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
              <div>
                <p className="text-xs font-semibold uppercase text-slate-500">Description</p>
                <p className="mt-1 text-slate-700 whitespace-pre-line">{report.description}</p>
              </div>
              <div className="space-y-3">
                <div>
                  <p className="text-xs font-semibold uppercase text-slate-500">People Involved</p>
                  <p className="mt-1 text-slate-700">{report.people_involved || "Not specified"}</p>
                </div>
                <div>
                  <p className="text-xs font-semibold uppercase text-slate-500">Supporting Info</p>
                  <p className="mt-1 text-slate-700">{report.supporting_info || "None provided"}</p>
                </div>
                <p className="text-xs text-slate-400">Submitted: {formatDateTime(report.created_at)}</p>
              </div>
            </div>
          </Card>

          <Card>
            <CardHeader
              title="Uploaded Evidence Files"
              subtitle="SHA-256 verified supporting attachments"
              action={
                <label className="cursor-pointer">
                  <input type="file" className="hidden" onChange={handleEvidenceUpload} disabled={uploading} />
                  <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700">
                    <Upload className="h-3.5 w-3.5" /> {uploading ? "Uploading..." : "Add Evidence"}
                  </span>
                </label>
              }
            />
            <div className="p-5">
              {report.evidence_files.length === 0 ? (
                <p className="text-xs text-slate-500">No evidence files attached yet.</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {report.evidence_files.map((ev) => (
                    <div key={ev.id} className="flex items-center justify-between gap-4 py-3 text-xs">
                      <div>
                        <p className="font-semibold text-[#101B33]">{ev.original_filename}</p>
                        <p className="text-slate-500">
                          {formatBytes(ev.file_size)} · SHA-256: <span className="font-mono">{ev.sha256_hash.slice(0, 16)}…</span>
                        </p>
                      </div>
                      <a href={`/api/v1/evidence/${ev.id}/download`} target="_blank" rel="noreferrer">
                        <Button size="sm" variant="outline">
                          <Download className="h-3.5 w-3.5" /> Download
                        </Button>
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
