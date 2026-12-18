"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Activity, CheckCircle2, Cpu, FileSpreadsheet, FolderKanban, Inbox, Network, Plus } from "lucide-react";
import { Bar, BarChart, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AppShell } from "@/components/AppShell";
import { Alert, Badge, Button, Card, CardHeader, LoadingState, StatCard } from "@/components/ui/primitives";
import { apiFetch } from "@/lib/api";
import { formatDateTime, statusBadgeVariant } from "@/lib/utils";

interface InvDashboard {
  stats: {
    total_investigations: number;
    active_cases: number;
    pending_reports: number;
    cases_under_analysis: number;
    completed_investigations: number;
  };
  charts: {
    by_status: Array<{ name: string; value: number }>;
    by_category: Array<{ name: string; value: number }>;
  };
  recent_cases: Array<{
    id: number;
    case_number: string;
    title: string;
    crime_category: string;
    priority: string;
    status: string;
    entity_count: number;
    relationship_count: number;
    updated_at: string;
  }>;
}

const COLORS = ["#2563EB", "#101B33", "#0D9488", "#D97706", "#16A34A", "#DC2626"];

export default function InvestigatorDashboardPage() {
  const [data, setData] = useState<InvDashboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<InvDashboard>("/investigator/dashboard")
      .then(setData)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  return (
    <AppShell
      allowedRoles={["investigator"]}
      title="Investigation Command Dashboard"
      subtitle="Manage active investigations, review incoming citizen reports, ingest evidence datasets, and examine network intelligence."
    >
      {error && <Alert type="error" message={error} />}
      {loading ? (
        <LoadingState />
      ) : data ? (
        <div className="space-y-6">
          {/* Quick Actions */}
          <div className="flex flex-wrap gap-2.5">
            <Link href="/investigator/cases">
              <Button size="sm"><Plus className="h-4 w-4" /> New Investigation</Button>
            </Link>
            <Link href="/investigator/reports">
              <Button size="sm" variant="secondary"><Inbox className="h-4 w-4" /> Incoming Reports ({data.stats.pending_reports})</Button>
            </Link>
            <Link href="/investigator/uploads">
              <Button size="sm" variant="outline"><FileSpreadsheet className="h-4 w-4" /> Upload Dataset</Button>
            </Link>
            <Link href="/investigator/network">
              <Button size="sm" variant="outline"><Network className="h-4 w-4" /> Explore Network Graph</Button>
            </Link>
          </div>

          {/* KPIs */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            <StatCard label="Total Cases" value={data.stats.total_investigations} icon={<FolderKanban className="h-5 w-5" />} accent="navy" />
            <StatCard label="Active Cases" value={data.stats.active_cases} icon={<Activity className="h-5 w-5" />} accent="blue" />
            <StatCard label="Pending Reports" value={data.stats.pending_reports} icon={<Inbox className="h-5 w-5" />} accent="amber" />
            <StatCard label="Under Analysis" value={data.stats.cases_under_analysis} icon={<Cpu className="h-5 w-5" />} accent="blue" />
            <StatCard label="Completed" value={data.stats.completed_investigations} icon={<CheckCircle2 className="h-5 w-5" />} accent="green" />
          </div>

          {/* Charts */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card>
              <CardHeader title="Cases by Status" subtitle="Distribution across investigation lifecycle" />
              <div className="h-64 p-4">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.charts.by_status}>
                    <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Bar dataKey="value" fill="#2563EB" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>

            <Card>
              <CardHeader title="Cases by Crime Category" subtitle="Authorized case breakdown" />
              <div className="h-64 p-4">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={data.charts.by_category} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={80} label>
                      {data.charts.by_category.map((_, idx) => (
                        <Cell key={idx} fill={COLORS[idx % COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </Card>
          </div>

          {/* Recent Cases */}
          <Card>
            <CardHeader
              title="Recently Updated Investigations"
              subtitle="Click any case to inspect datasets, network findings, and PDF reports"
              action={<Link href="/investigator/cases" className="text-xs font-semibold text-[#2563EB] hover:underline">Manage All</Link>}
            />
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Case ID</th>
                    <th className="px-4 py-3">Title</th>
                    <th className="px-4 py-3">Category</th>
                    <th className="px-4 py-3">Priority</th>
                    <th className="px-4 py-3">Graph Nodes/Links</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Updated</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.recent_cases.map((c) => (
                    <tr key={c.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-mono text-xs font-semibold text-[#2563EB]">
                        <Link href={`/investigator/cases/${c.id}`} className="hover:underline">{c.case_number}</Link>
                      </td>
                      <td className="px-4 py-3 font-medium text-[#101B33]">
                        <Link href={`/investigator/cases/${c.id}`} className="hover:text-[#2563EB]">{c.title}</Link>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">{c.crime_category}</td>
                      <td className="px-4 py-3"><Badge variant={statusBadgeVariant(c.priority)}>{c.priority}</Badge></td>
                      <td className="px-4 py-3 text-xs text-slate-600">{c.entity_count} entities / {c.relationship_count} links</td>
                      <td className="px-4 py-3"><Badge variant={statusBadgeVariant(c.status)}>{c.status.replace(/_/g, " ")}</Badge></td>
                      <td className="px-4 py-3 text-xs text-slate-500">{formatDateTime(c.updated_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      ) : null}
    </AppShell>
  );
}
