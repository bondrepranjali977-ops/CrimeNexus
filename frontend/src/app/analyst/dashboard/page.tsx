"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Cpu, Database, FolderKanban, GitBranch, Network, UserCheck } from "lucide-react";
import { Bar, BarChart, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AppShell } from "@/components/AppShell";
import { Alert, Badge, Button, Card, CardHeader, LoadingState, StatCard } from "@/components/ui/primitives";
import { apiFetch } from "@/lib/api";
import { formatDateTime, statusBadgeVariant } from "@/lib/utils";

interface AnalystDash {
  stats: {
    assigned_investigations: number;
    processed_records: number;
    extracted_entities: number;
    identified_relationships: number;
    generated_graphs: number;
    analysis_tasks: number;
  };
  charts: {
    entity_distribution: Array<{ name: string; value: number }>;
    relationship_distribution: Array<{ name: string; value: number }>;
  };
  recent_results: Array<{
    id: number;
    investigation_id: number;
    title: string;
    status: string;
    created_at: string;
  }>;
  recent_jobs: Array<{
    id: number;
    investigation_id: number;
    job_type: string;
    status: string;
    progress_pct: number;
    current_stage: string;
    created_at: string;
  }>;
}

const COLORS = ["#2563EB", "#0D9488", "#D97706", "#7C3AED", "#DC2626", "#DB2777", "#0284C7", "#475569"];

export default function AnalystDashboardPage() {
  const [data, setData] = useState<AnalystDash | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<AnalystDash>("/analyst/dashboard")
      .then(setData)
      .catch((e) => setErr(e.message))
      .finally(() => setLoading(false));
  }, []);

  return (
    <AppShell
      allowedRoles={["analyst"]}
      title="Intelligence & Analytics Dashboard"
      subtitle="Data preprocessing, entity extraction, entity resolution, NetworkX metrics, and explainable pattern analysis."
    >
      {err && <Alert type="error" message={err} />}
      {loading ? (
        <LoadingState />
      ) : data ? (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
            <StatCard label="Assigned Cases" value={data.stats.assigned_investigations} icon={<FolderKanban className="h-5 w-5" />} accent="navy" />
            <StatCard label="Source Records" value={data.stats.processed_records} icon={<Database className="h-5 w-5" />} accent="blue" />
            <StatCard label="Entities" value={data.stats.extracted_entities} icon={<UserCheck className="h-5 w-5" />} accent="green" />
            <StatCard label="Relationships" value={data.stats.identified_relationships} icon={<GitBranch className="h-5 w-5" />} accent="blue" />
            <StatCard label="Network Graphs" value={data.stats.generated_graphs} icon={<Network className="h-5 w-5" />} accent="navy" />
            <StatCard label="Analysis Jobs" value={data.stats.analysis_tasks} icon={<Cpu className="h-5 w-5" />} accent="amber" />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card>
              <CardHeader title="Extracted Entity Distribution" subtitle="Breakdown across entity types" />
              <div className="h-64 p-4">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.charts.entity_distribution}>
                    <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Bar dataKey="value" fill="#2563EB" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>

            <Card>
              <CardHeader title="Relationship Types" subtitle="Evidence-backed link breakdown" />
              <div className="h-64 p-4">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={data.charts.relationship_distribution} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={80} label>
                      {data.charts.relationship_distribution.map((_, idx) => (
                        <Cell key={idx} fill={COLORS[idx % COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </Card>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card>
              <CardHeader
                title="Recent Analytical Jobs"
                subtitle="Background & manual processing runs"
                action={<Link href="/analyst/network-analysis"><Button size="sm" variant="outline">Open Network Lab</Button></Link>}
              />
              <div className="divide-y divide-slate-100 p-4">
                {data.recent_jobs.map((j) => (
                  <div key={j.id} className="flex items-center justify-between py-2.5 text-xs">
                    <div>
                      <p className="font-semibold text-[#101B33]">Job #{j.id} · {j.job_type.replace(/_/g, " ")}</p>
                      <p className="text-slate-500">{j.current_stage} ({j.progress_pct}%)</p>
                    </div>
                    <Badge variant={statusBadgeVariant(j.status)}>{j.status}</Badge>
                  </div>
                ))}
              </div>
            </Card>

            <Card>
              <CardHeader
                title="Submitted Analytical Findings"
                subtitle="Reports delivered to investigators"
                action={<Link href="/analyst/reports"><Button size="sm" variant="outline">Prepare Report</Button></Link>}
              />
              <div className="divide-y divide-slate-100 p-4">
                {data.recent_results.map((r) => (
                  <div key={r.id} className="flex items-center justify-between py-2.5 text-xs">
                    <div>
                      <p className="font-semibold text-[#101B33]">{r.title}</p>
                      <p className="text-slate-500">Created {formatDateTime(r.created_at)}</p>
                    </div>
                    <Badge variant={statusBadgeVariant(r.status)}>{r.status.replace(/_/g, " ")}</Badge>
                  </div>
                ))}
              </div>
            </Card>
          </div>
        </div>
      ) : null}
    </AppShell>
  );
}
