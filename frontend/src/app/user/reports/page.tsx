"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Eye, FilePlus2, Search } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Alert, Badge, Button, Card, EmptyState, LoadingState } from "@/components/ui/primitives";
import { apiFetch } from "@/lib/api";
import { formatDateTime, statusBadgeVariant } from "@/lib/utils";

interface CrimeReportItem {
  id: number;
  report_number: string;
  title: string;
  crime_category: string;
  incident_date: string;
  location: string;
  is_anonymous?: boolean;
  status: string;
  linked_case_number?: string | null;
  created_at: string;
}

export default function MyReportsPage() {
  const [reports, setReports] = useState<CrimeReportItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [page, setPage] = useState(1);
  const pageSize = 8;

  const loadReports = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set("search", search.trim());
      if (statusFilter) params.set("status_filter", statusFilter);
      const data = await apiFetch<CrimeReportItem[]>(`/citizen/reports?${params.toString()}`);
      setReports(data);
      setPage(1);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load reports.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadReports();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter]);

  const totalPages = Math.max(1, Math.ceil(reports.length / pageSize));
  const paged = reports.slice((page - 1) * pageSize, page * pageSize);

  return (
    <AppShell allowedRoles={["user"]} title="My Submitted Reports" subtitle="Track status updates and inspect submitted evidence.">
      {error && <Alert type="error" message={error} />}
      <Card className="p-4 mb-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && loadReports()}
                placeholder="Search title, ID, location..."
                className="w-64 rounded-lg border border-slate-300 pl-9 pr-3 py-1.5 text-sm focus:border-[#2563EB] focus:outline-none"
              />
            </div>
            <Button size="sm" variant="outline" onClick={loadReports}>
              Search
            </Button>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
            >
              <option value="">All Statuses</option>
              <option value="submitted">Submitted</option>
              <option value="under_review">Under Review</option>
              <option value="additional_info_required">Additional Info Required</option>
              <option value="accepted_for_investigation">Accepted for Investigation</option>
              <option value="rejected">Rejected</option>
              <option value="closed">Closed</option>
            </select>
          </div>
          <Link href="/user/reports/new">
            <Button size="sm">
              <FilePlus2 className="h-4 w-4" /> New Report
            </Button>
          </Link>
        </div>
      </Card>

      {loading ? (
        <LoadingState />
      ) : paged.length === 0 ? (
        <EmptyState
          title="No matching reports found"
          description="Try clearing filters or submit a new crime report."
          action={
            <Link href="/user/reports/new">
              <Button size="sm">Report a Crime</Button>
            </Link>
          }
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Report ID</th>
                  <th className="px-4 py-3">Title</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Submitted</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {paged.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-[#101B33]">
                      <div className="flex items-center gap-1.5">
                        <span>{r.report_number}</span>
                        {r.is_anonymous && <Badge variant="warning">Anonymous Tip</Badge>}
                      </div>
                    </td>
                    <td className="px-4 py-3 font-medium text-[#101B33]">{r.title}</td>
                    <td className="px-4 py-3 text-slate-600">{r.crime_category}</td>
                    <td className="px-4 py-3 text-xs text-slate-500">{formatDateTime(r.created_at)}</td>
                    <td className="px-4 py-3">
                      <Badge variant={statusBadgeVariant(r.status)}>{r.status.replace(/_/g, " ")}</Badge>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Link href={`/user/reports/${r.id}`}>
                        <Button size="sm" variant="outline">
                          <Eye className="h-3.5 w-3.5" /> View
                        </Button>
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-xs text-slate-500">
            <span>
              Page {page} of {totalPages} ({reports.length} total)
            </span>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                Previous
              </Button>
              <Button size="sm" variant="outline" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>
                Next
              </Button>
            </div>
          </div>
        </Card>
      )}
    </AppShell>
  );
}
