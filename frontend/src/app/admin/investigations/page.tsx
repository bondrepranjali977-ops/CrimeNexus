"use client";

import React, { useEffect, useState } from "react";
import { Lock } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Alert, Badge, Card, CardHeader, LoadingState } from "@/components/ui/primitives";
import { apiFetch } from "@/lib/api";
import { formatDateTime, statusBadgeVariant } from "@/lib/utils";

interface AdminCaseSummary {
  id: number;
  case_number: string;
  title: string;
  crime_category: string;
  priority: string;
  status: string;
  is_confidential: boolean;
  lead_investigator_name: string;
  dataset_count: number;
  analysis_job_count: number;
  updated_at: string;
}

export default function AdminInvestigationsPage() {
  const [cases, setCases] = useState<AdminCaseSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<AdminCaseSummary[]>("/admin/investigations")
      .then(setCases)
      .catch((e) => setErr(e.message))
      .finally(() => setLoading(false));
  }, []);

  return (
    <AppShell
      allowedRoles={["admin"]}
      title="System-Wide Investigation Monitoring"
      subtitle="Operational metadata and processing counts across cases. Confidential evidence and raw source records remain restricted."
    >
      <div className="mb-5">
        <Alert
          type="info"
          message="Confidentiality Boundary Enforced: Admin status does not grant access to raw case evidence, citizen reports, or entity graphs."
        />
      </div>
      {err && <Alert type="error" message={err} />}
      <Card>
        <CardHeader title="Investigation Operational Summary" subtitle={`${cases.length} cases tracked`} />
        {loading ? (
          <LoadingState />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Case Number</th>
                  <th className="px-4 py-3">Title</th>
                  <th className="px-4 py-3">Lead Investigator</th>
                  <th className="px-4 py-3">Priority</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Datasets / Jobs</th>
                  <th className="px-4 py-3">Evidence Access</th>
                  <th className="px-4 py-3">Updated</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {cases.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-mono font-semibold text-[#101B33]">{c.case_number}</td>
                    <td className="px-4 py-3 font-medium text-[#101B33]">{c.title}</td>
                    <td className="px-4 py-3 text-slate-600">{c.lead_investigator_name}</td>
                    <td className="px-4 py-3"><Badge variant={statusBadgeVariant(c.priority)}>{c.priority}</Badge></td>
                    <td className="px-4 py-3"><Badge variant={statusBadgeVariant(c.status)}>{c.status.replace(/_/g, " ")}</Badge></td>
                    <td className="px-4 py-3 text-slate-600">{c.dataset_count} ds / {c.analysis_job_count} jobs</td>
                    <td className="px-4 py-3">
                      <span className="inline-flex items-center gap-1 text-amber-700 font-medium">
                        <Lock className="h-3 w-3" /> Restricted
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-500">{formatDateTime(c.updated_at)}</td>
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
