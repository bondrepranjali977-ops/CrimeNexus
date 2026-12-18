"use client";

import React, { useEffect, useState } from "react";
import { Search } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Alert, Badge, Button, Card, CardHeader, LoadingState } from "@/components/ui/primitives";
import { apiFetch } from "@/lib/api";
import { formatDateTime, statusBadgeVariant } from "@/lib/utils";

interface AuditRow {
  id: number;
  actor_email?: string | null;
  actor_role?: string | null;
  action: string;
  resource_type: string;
  resource_id?: string | null;
  status: string;
  ip_address?: string | null;
  details?: Record<string, unknown>;
  created_at: string;
}

export default function AdminAuditLogsPage() {
  const [logs, setLogs] = useState<AuditRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionFilter, setActionFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [err, setErr] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const p = new URLSearchParams();
      if (actionFilter.trim()) p.set("action", actionFilter.trim());
      if (statusFilter) p.set("status_filter", statusFilter);
      const data = await apiFetch<AuditRow[]>(`/admin/audit-logs?${p.toString()}`);
      setLogs(data);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to load audit logs.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter]);

  return (
    <AppShell allowedRoles={["admin"]} title="Security & Activity Audit Logs" subtitle="Immutable, timestamped record of authentication attempts, role changes, uploads, analyses, and exports.">
      {err && <Alert type="error" message={err} />}
      <Card className="p-4 mb-5 flex flex-wrap items-center gap-3">
        <div className="relative">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && load()}
            placeholder="Filter by action (e.g., login)..."
            className="w-60 rounded-lg border border-slate-300 pl-9 pr-3 py-1.5 text-sm"
          />
        </div>
        <Button size="sm" variant="outline" onClick={load}>Filter</Button>
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm">
          <option value="">All Statuses</option>
          <option value="success">Success</option>
          <option value="failure">Failure</option>
          <option value="denied">Denied</option>
        </select>
      </Card>

      <Card>
        <CardHeader title="Audit Trail" subtitle={`Showing latest ${logs.length} events`} />
        {loading ? (
          <LoadingState />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Timestamp</th>
                  <th className="px-4 py-3">Actor</th>
                  <th className="px-4 py-3">Action</th>
                  <th className="px-4 py-3">Resource</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">IP</th>
                  <th className="px-4 py-3">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {logs.map((l) => (
                  <tr key={l.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 text-slate-500 whitespace-nowrap">{formatDateTime(l.created_at)}</td>
                    <td className="px-4 py-2.5">
                      <span className="font-medium text-[#101B33]">{l.actor_email || "System"}</span>
                      {l.actor_role && <span className="ml-1 text-slate-400">({l.actor_role})</span>}
                    </td>
                    <td className="px-4 py-2.5 font-mono font-semibold text-[#2563EB]">{l.action}</td>
                    <td className="px-4 py-2.5 text-slate-600">{l.resource_type} {l.resource_id ? `#${l.resource_id}` : ""}</td>
                    <td className="px-4 py-2.5"><Badge variant={statusBadgeVariant(l.status)}>{l.status}</Badge></td>
                    <td className="px-4 py-2.5 font-mono text-slate-500">{l.ip_address || "—"}</td>
                    <td className="px-4 py-2.5 font-mono text-[11px] text-slate-500 max-w-xs truncate">{JSON.stringify(l.details || {})}</td>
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
