"use client";

import React, { useEffect, useState } from "react";
import { Archive, Download, Save } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Alert, Badge, Button, Card, CardHeader, LoadingState } from "@/components/ui/primitives";
import { apiFetch } from "@/lib/api";
import { formatBytes, formatDateTime, statusBadgeVariant } from "@/lib/utils";

interface SettingRow {
  id: number;
  key: string;
  value: string;
  description?: string | null;
  category: string;
}

interface BackupRow {
  id: number;
  backup_name: string;
  backup_type: string;
  status: string;
  storage_location: string;
  size_bytes: number;
  notes?: string | null;
  created_at: string;
}

export default function AdminSettingsPage() {
  const [settings, setSettings] = useState<SettingRow[]>([]);
  const [backups, setBackups] = useState<BackupRow[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const [s, b] = await Promise.all([
        apiFetch<SettingRow[]>("/admin/settings"),
        apiFetch<BackupRow[]>("/admin/backups"),
      ]);
      setSettings(s);
      setBackups(b);
      const map: Record<string, string> = {};
      s.forEach((item) => {
        map[item.key] = item.value;
      });
      setDrafts(map);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to load settings.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const saveSetting = async (key: string) => {
    await apiFetch(`/admin/settings/${key}`, {
      method: "PATCH",
      body: JSON.stringify({ value: drafts[key] }),
    });
    setMsg(`Updated setting '${key}'.`);
    load();
  };

  const triggerBackup = async () => {
    await apiFetch("/admin/backups", {
      method: "POST",
      body: JSON.stringify({ notes: "Triggered from Admin Settings & Backups console" }),
    });
    setMsg("Manual snapshot verification recorded.");
    load();
  };

  return (
    <AppShell allowedRoles={["admin"]} title="System Settings & Backup Management" subtitle="Configure platform thresholds and record database/storage backup snapshots.">
      {msg && <div className="mb-4"><Alert type="success" message={msg} onClose={() => setMsg(null)} /></div>}
      {err && <div className="mb-4"><Alert type="error" message={err} onClose={() => setErr(null)} /></div>}

      {loading ? (
        <LoadingState />
      ) : (
        <div className="space-y-6">
          <Card>
            <CardHeader title="Platform Configuration" subtitle="Database-persisted operational parameters" />
            <div className="divide-y divide-slate-100">
              {settings.map((s) => (
                <div key={s.key} className="flex flex-wrap items-center justify-between gap-4 p-4 text-xs">
                  <div>
                    <p className="font-mono font-semibold text-[#101B33]">{s.key}</p>
                    <p className="text-slate-500">{s.description}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      value={drafts[s.key] ?? ""}
                      onChange={(e) => setDrafts((prev) => ({ ...prev, [s.key]: e.target.value }))}
                      className="w-40 rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs"
                    />
                    <Button size="sm" variant="outline" onClick={() => saveSetting(s.key)}>
                      <Save className="h-3.5 w-3.5" /> Save
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </Card>

          <Card>
            <CardHeader
              title="Backup & Snapshot Registry"
              subtitle="Documented PostgreSQL pg_dump & storage volume snapshots"
              action={
                <Button size="sm" onClick={triggerBackup}>
                  <Archive className="h-3.5 w-3.5" /> Record Snapshot
                </Button>
              }
            />
            <div className="divide-y divide-slate-100">
              {backups.map((b) => (
                <div key={b.id} className="flex flex-wrap items-center justify-between gap-3 p-4 text-xs">
                  <div>
                    <p className="font-semibold text-[#101B33]">{b.backup_name}</p>
                    <p className="text-slate-500">
                      {b.storage_location} · {formatBytes(b.size_bytes)} · {formatDateTime(b.created_at)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant={statusBadgeVariant(b.status)}>{b.status}</Badge>
                    {b.storage_location.endsWith(".zip") && (
                      <a href={`/api/v1/admin/backups/${b.id}/download`} target="_blank" rel="noreferrer">
                        <Button size="sm" variant="outline">
                          <Download className="h-3.5 w-3.5" /> Download ZIP
                        </Button>
                      </a>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}
    </AppShell>
  );
}
