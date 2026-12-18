"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Bell, CheckCircle2, Clock, FilePlus2, FileText, FolderOpen } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  LoadingState,
  StatCard,
} from "@/components/ui/primitives";
import { apiFetch } from "@/lib/api";
import { formatDateTime, statusBadgeVariant } from "@/lib/utils";

interface CitizenDashboardData {
  stats: {
    total_reports: number;
    pending_reports: number;
    under_review_reports: number;
    resolved_closed_reports: number;
  };
  recent_reports: Array<{
    id: number;
    report_number: string;
    title: string;
    crime_category: string;
    status: string;
    created_at: string;
  }>;
  recent_notifications: Array<{
    id: number;
    title: string;
    message: string;
    is_read: boolean;
    created_at: string;
  }>;
}

export default function UserDashboardPage() {
  const [data, setData] = useState<CitizenDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<CitizenDashboardData>("/citizen/dashboard")
      .then(setData)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  return (
    <AppShell
      allowedRoles={["user"]}
      title="Citizen Reporting Dashboard"
      subtitle="Submit incident reports, upload supporting evidence, and track review progress securely."
    >
      {error && <Alert type="error" message={error} />}
      {loading ? (
        <LoadingState />
      ) : data ? (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl bg-[#101B33] p-5 text-white shadow-sm">
            <div>
              <h2 className="text-base font-semibold">Have an incident or supporting information to report?</h2>
              <p className="mt-1 text-xs text-slate-300">
                Your submission is private and reviewed only by authorized CrimeNexus investigators.
              </p>
            </div>
            <Link href="/user/reports/new">
              <Button size="lg">
                <FilePlus2 className="h-4 w-4" /> Submit New Crime Report
              </Button>
            </Link>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard label="Total Submitted" value={data.stats.total_reports} icon={<FileText className="h-5 w-5" />} accent="navy" />
            <StatCard label="Pending / Action Needed" value={data.stats.pending_reports} icon={<Clock className="h-5 w-5" />} accent="amber" />
            <StatCard label="Under Review / Active" value={data.stats.under_review_reports} icon={<FolderOpen className="h-5 w-5" />} accent="blue" />
            <StatCard label="Resolved / Closed" value={data.stats.resolved_closed_reports} icon={<CheckCircle2 className="h-5 w-5" />} accent="green" />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <Card className="lg:col-span-2">
              <CardHeader
                title="Recent Submissions"
                subtitle="Your latest submitted reports and current status"
                action={
                  <Link href="/user/reports" className="text-xs font-semibold text-[#2563EB] hover:underline">
                    View All Reports
                  </Link>
                }
              />
              <div className="p-5">
                {data.recent_reports.length === 0 ? (
                  <EmptyState
                    title="No reports submitted yet"
                    description="Click 'Submit New Crime Report' to file your first incident report."
                  />
                ) : (
                  <div className="divide-y divide-slate-100">
                    {data.recent_reports.map((r) => (
                      <div key={r.id} className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0">
                        <div className="min-w-0">
                          <Link href={`/user/reports/${r.id}`} className="text-sm font-semibold text-[#101B33] hover:text-[#2563EB]">
                            {r.report_number} — {r.title}
                          </Link>
                          <p className="mt-0.5 text-xs text-slate-500">
                            {r.crime_category} · Submitted {formatDateTime(r.created_at)}
                          </p>
                        </div>
                        <Badge variant={statusBadgeVariant(r.status)}>{r.status.replace(/_/g, " ")}</Badge>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </Card>

            <Card>
              <CardHeader
                title="Status Notifications"
                subtitle="Updates from investigators"
                action={
                  <Link href="/user/notifications" className="text-xs font-semibold text-[#2563EB] hover:underline">
                    All
                  </Link>
                }
              />
              <div className="p-5 space-y-3">
                {data.recent_notifications.length === 0 ? (
                  <p className="text-xs text-slate-500">No notifications yet.</p>
                ) : (
                  data.recent_notifications.map((n) => (
                    <div key={n.id} className={`rounded-lg border p-3 text-xs ${n.is_read ? "border-slate-200 bg-white" : "border-blue-200 bg-blue-50/50"}`}>
                      <div className="flex items-center gap-2 font-semibold text-[#101B33]">
                        <Bell className="h-3.5 w-3.5 text-[#2563EB]" />
                        <span>{n.title}</span>
                      </div>
                      <p className="mt-1 text-slate-600">{n.message}</p>
                    </div>
                  ))
                )}
              </div>
            </Card>
          </div>
        </div>
      ) : null}
    </AppShell>
  );
}
