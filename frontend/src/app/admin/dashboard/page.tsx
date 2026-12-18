"use client";

import React, { useEffect, useState } from "react";
import { Activity, Cpu, Database, FolderKanban, Shield, Users } from "lucide-react";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { AppShell } from "@/components/AppShell";
import { Alert, Badge, Card, CardHeader, LoadingState, StatCard } from "@/components/ui/primitives";
import { apiFetch } from "@/lib/api";
import { formatDateTime, statusBadgeVariant } from "@/lib/utils";

interface AdminDash {
  stats: {
    total_users: number;
    total_investigators: number;
    total_analysts: number;
    total_citizens: number;
    total_admins: number;
    total_investigations: number;
    active_investigations: number;
    total_uploaded_datasets: number;
    completed_analyses: number;
  };
  role_distribution: Array<{ name: string; value: number }>;
  recent_activity: Array<{
    id: number;
    actor_email?: string | null;
    actor_role?: string | null;
    action: string;
    resource_type: string;
    status: string;
    created_at: string;
  }>;
}

const COLORS = ["#0D9488", "#2563EB", "#7C3AED", "#101B33"];

export default function AdminDashboardPage() {
  const [data, setData] = useState<AdminDash | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<AdminDash>("/admin/dashboard")
      .then(setData)
      .catch((e) => setErr(e.message))
      .finally(() => setLoading(false));
  }, []);

  return (
    <AppShell
      allowedRoles={["admin"]}
      title="Platform Administration Dashboard"
      subtitle="Monitor accounts, RBAC governance, platform activity, and processing health."
    >
      {err && <Alert type="error" message={err} />}
      {loading ? (
        <LoadingState />
      ) : data ? (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard label="Total Accounts" value={data.stats.total_users} hint={`${data.stats.total_investigators} inv · ${data.stats.total_analysts} anl · ${data.stats.total_citizens} user`} icon={<Users className="h-5 w-5" />} accent="navy" />
            <StatCard label="Investigations" value={data.stats.total_investigations} hint={`${data.stats.active_investigations} currently active`} icon={<FolderKanban className="h-5 w-5" />} accent="blue" />
            <StatCard label="Uploaded Datasets" value={data.stats.total_uploaded_datasets} icon={<Database className="h-5 w-5" />} accent="green" />
            <StatCard label="Completed Analyses" value={data.stats.completed_analyses} icon={<Cpu className="h-5 w-5" />} accent="amber" />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <Card>
              <CardHeader title="User Role Distribution" subtitle="Database-enforced RBAC accounts" />
              <div className="h-64 p-4">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={data.role_distribution} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={80} label>
                      {data.role_distribution.map((_, idx) => (
                        <Cell key={idx} fill={COLORS[idx % COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </Card>

            <Card className="lg:col-span-2">
              <CardHeader title="Recent System Audit Activity" subtitle="Timestamped security & workflow events" />
              <div className="divide-y divide-slate-100 p-4 text-xs">
                {data.recent_activity.map((l) => (
                  <div key={l.id} className="flex items-center justify-between gap-3 py-2.5">
                    <div className="flex items-center gap-2.5">
                      <Activity className="h-3.5 w-3.5 text-[#2563EB]" />
                      <div>
                        <p className="font-semibold text-[#101B33]">{l.action} ({l.resource_type})</p>
                        <p className="text-slate-500">{l.actor_email || "System"} · {formatDateTime(l.created_at)}</p>
                      </div>
                    </div>
                    <Badge variant={statusBadgeVariant(l.status)}>{l.status}</Badge>
                  </div>
                ))}
              </div>
            </Card>
          </div>

          <Alert
            type="info"
            message="Security Policy: Administrator privileges govern accounts, RBAC, audit logs, and system health, without automatic unrestricted access to confidential case evidence."
          />
        </div>
      ) : null}
    </AppShell>
  );
}
