"use client";

import React, { useEffect, useState } from "react";
import { HardDrive, Save } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Alert, Badge, Button, Card, CardHeader, LoadingState } from "@/components/ui/primitives";
import { apiFetch } from "@/lib/api";
import { formatDateTime } from "@/lib/utils";

interface DataSourceRow {
  id: number;
  name: string;
  source_type: string;
  accepted_formats: string;
  max_file_size_mb: number;
  is_enabled: boolean;
  description?: string | null;
  updated_at: string;
}

export default function AdminDataSourcesPage() {
  const [sources, setSources] = useState<DataSourceRow[]>([]);
  const [drafts, setDrafts] = useState<Record<number, { accepted_formats: string; max_file_size_mb: number; is_enabled: boolean }>>({});
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<number | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = () => {
    setLoading(true);
    apiFetch<DataSourceRow[]>("/admin/data-sources")
      .then((rows) => {
        setSources(rows);
        const map: Record<number, { accepted_formats: string; max_file_size_mb: number; is_enabled: boolean }> = {};
        rows.forEach((r) => {
          map[r.id] = {
            accepted_formats: r.accepted_formats,
            max_file_size_mb: r.max_file_size_mb,
            is_enabled: r.is_enabled,
          };
        });
        setDrafts(map);
      })
      .catch((e) => setErr(e.message))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  const saveSource = async (id: number, name: string) => {
    const d = drafts[id];
    if (!d) return;
    setSavingId(id);
    setMsg(null);
    setErr(null);
    try {
      await apiFetch(`/admin/data-sources/${id}`, {
        method: "PATCH",
        body: JSON.stringify(d),
      });
      setMsg(`Updated ingestion policy for '${name}'.`);
      load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to save data source configuration.");
    } finally {
      setSavingId(null);
    }
  };

  return (
    <AppShell
      allowedRoles={["admin"]}
      title="Data Source Management"
      subtitle="Control enabled investigation record channels (FIR, CDR, Financial, Criminal History, Social Media), accepted formats, and upload limits."
    >
      {msg && <div className="mb-4"><Alert type="success" message={msg} onClose={() => setMsg(null)} /></div>}
      {err && <div className="mb-4"><Alert type="error" message={err} onClose={() => setErr(null)} /></div>}

      {loading ? (
        <LoadingState />
      ) : (
        <Card>
          <CardHeader
            title="Configured Investigation Data Channels"
            subtitle="Changes are immediately enforced during Investigator dataset uploads"
          />
          <div className="divide-y divide-slate-100">
            {sources.map((s) => {
              const d = drafts[s.id] || {
                accepted_formats: s.accepted_formats,
                max_file_size_mb: s.max_file_size_mb,
                is_enabled: s.is_enabled,
              };
              return (
                <div key={s.id} className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 text-xs">
                  <div className="space-y-1 max-w-md">
                    <div className="flex items-center gap-2">
                      <HardDrive className="h-4 w-4 text-[#2563EB]" />
                      <span className="text-sm font-bold text-[#101B33]">{s.name}</span>
                      <Badge variant={d.is_enabled ? "success" : "danger"}>{d.is_enabled ? "Enabled" : "Disabled"}</Badge>
                    </div>
                    <p className="text-slate-600">{s.description}</p>
                    <p className="font-mono text-[11px] text-slate-400">
                      type={s.source_type} · updated {formatDateTime(s.updated_at)}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <div>
                      <label className="block text-[10px] font-semibold uppercase text-slate-500">Formats</label>
                      <input
                        value={d.accepted_formats}
                        onChange={(e) =>
                          setDrafts((prev) => ({ ...prev, [s.id]: { ...d, accepted_formats: e.target.value } }))
                        }
                        className="mt-1 w-32 rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-semibold uppercase text-slate-500">Max Size (MB)</label>
                      <input
                        type="number"
                        min={1}
                        max={100}
                        value={d.max_file_size_mb}
                        onChange={(e) =>
                          setDrafts((prev) => ({
                            ...prev,
                            [s.id]: { ...d, max_file_size_mb: Number(e.target.value) || 15 },
                          }))
                        }
                        className="mt-1 w-24 rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs"
                      />
                    </div>
                    <label className="flex items-center gap-2 pt-4 cursor-pointer font-medium text-slate-700">
                      <input
                        type="checkbox"
                        checked={d.is_enabled}
                        onChange={(e) =>
                          setDrafts((prev) => ({ ...prev, [s.id]: { ...d, is_enabled: e.target.checked } }))
                        }
                        className="h-4 w-4 rounded border-slate-300 text-[#2563EB]"
                      />
                      <span>Active</span>
                    </label>
                    <div className="pt-4">
                      <Button size="sm" onClick={() => saveSource(s.id, s.name)} loading={savingId === s.id}>
                        <Save className="h-3.5 w-3.5" /> Save
                      </Button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      )}
    </AppShell>
  );
}
