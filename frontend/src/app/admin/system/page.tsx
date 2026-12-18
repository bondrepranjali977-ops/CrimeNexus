"use client";

import React, { useEffect, useState } from "react";
import { Activity, Cpu, Database, HardDrive } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Alert, Badge, Card, CardHeader, LoadingState, StatCard } from "@/components/ui/primitives";
import { apiFetch } from "@/lib/api";
import { formatBytes, statusBadgeVariant } from "@/lib/utils";

interface SystemHealth {
  backend_status: string;
  database_status: string;
  database_engine: string;
  environment: string;
  processing_tasks: { total: number; queued_or_running: number; completed: number; failed: number };
  storage: { uploads_bytes: number; reports_bytes: number; total_bytes: number; max_upload_size_mb: number };
}

interface DataSourceCfg {
  id: number;
  name: string;
  source_type: string;
  accepted_formats: string;
  max_file_size_mb: number;
  is_enabled: boolean;
  description?: string | null;
}

export default function AdminSystemPage() {
  const [health, setHealth] = useState<SystemHealth | null>(null);
  const [sources, setSources] = useState<DataSourceCfg[]>([]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const [h, s] = await Promise.all([
        apiFetch<SystemHealth>("/admin/system"),
        apiFetch<DataSourceCfg[]>("/admin/data-sources"),
      ]);
      setHealth(h);
      setSources(s);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const toggleSource = async (src: DataSourceCfg) => {
    await apiFetch(`/admin/data-sources/${src.id}`, {
      method: "PATCH",
      body: JSON.stringify({ is_enabled: !src.is_enabled }),
    });
    setMsg(`Updated ingestion configuration for ${src.name}.`);
    load();
  };

  return (
    <AppShell allowedRoles={["admin"]} title="System Monitoring & Data Sources" subtitle="Inspect backend, database, processing queue, storage usage, and authorized ingestion channels.">
      {msg && <div className="mb-4"><Alert type="success" message={msg} onClose={() => setMsg(null)} /></div>}
      {loading ? (
        <LoadingState />
      ) : health ? (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard label="Backend API" value={health.backend_status.toUpperCase()} hint={`Env: ${health.environment}`} icon={<Activity className="h-5 w-5" />} accent="green" />
            <StatCard label="Database" value={health.database_status.toUpperCase()} hint={`Engine: ${health.database_engine}`} icon={<Database className="h-5 w-5" />} accent="blue" />
            <StatCard label="Analysis Queue" value={`${health.processing_tasks.completed} / ${health.processing_tasks.total}`} hint={`${health.processing_tasks.failed} failed`} icon={<Cpu className="h-5 w-5" />} accent="navy" />
            <StatCard label="Storage Used" value={formatBytes(health.storage.total_bytes)} hint={`Max upload: ${health.storage.max_upload_size_mb} MB`} icon={<HardDrive className="h-5 w-5" />} accent="amber" />
          </div>

          <Card>
            <CardHeader title="Authorized Data Source Configurations" subtitle="Enable or restrict ingestion channels for investigation uploads" />
            <div className="divide-y divide-slate-100">
              {sources.map((s) => (
                <div key={s.id} className="flex flex-wrap items-center justify-between gap-4 p-4 text-xs">
                  <div>
                    <p className="text-sm font-semibold text-[#101B33]">{s.name}</p>
                    <p className="text-slate-500">{s.description} · Formats: <span className="font-mono uppercase">{s.accepted_formats}</span> · Max {s.max_file_size_mb} MB</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <Badge variant={statusBadgeVariant(s.is_enabled ? "healthy" : "rejected")}>{s.is_enabled ? "Enabled" : "Disabled"}</Badge>
                    <button
                      type="button"
                      onClick={() => toggleSource(s)}
                      className="rounded-lg border border-slate-300 px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50"
                    >
                      {s.is_enabled ? "Disable" : "Enable"}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </div>
      ) : null}
    </AppShell>
  );
}
