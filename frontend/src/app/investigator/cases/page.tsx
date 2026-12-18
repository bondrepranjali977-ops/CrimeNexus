"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { FolderPlus, Search } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Alert, Badge, Button, Card, CardHeader, EmptyState, LoadingState } from "@/components/ui/primitives";
import { apiFetch } from "@/lib/api";
import { formatDateTime, statusBadgeVariant } from "@/lib/utils";

interface CaseItem {
  id: number;
  case_number: string;
  title: string;
  crime_category: string;
  incident_location?: string | null;
  priority: string;
  status: string;
  dataset_count: number;
  entity_count: number;
  relationship_count: number;
  updated_at: string;
}

interface AnalystOption {
  id: number;
  full_name: string;
  email: string;
}

export default function InvestigatorCasesPage() {
  const [cases, setCases] = useState<CaseItem[]>([]);
  const [analysts, setAnalysts] = useState<AnalystOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [search, setSearch] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState("Organized Financial Fraud");
  const [location, setLocation] = useState("");
  const [incidentDate, setIncidentDate] = useState("");
  const [priority, setPriority] = useState("high");
  const [analystId, setAnalystId] = useState("");
  const [creating, setCreating] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const [cData, aData] = await Promise.all([
        apiFetch<CaseItem[]>(`/investigations${search ? `?search=${encodeURIComponent(search)}` : ""}`),
        apiFetch<AnalystOption[]>("/analysts"),
      ]);
      setCases(cData);
      setAnalysts(aData);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to load cases.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setErr(null);
    try {
      const created = await apiFetch<CaseItem>("/investigations", {
        method: "POST",
        body: JSON.stringify({
          title,
          description,
          crime_category: category,
          incident_location: location || undefined,
          incident_date: incidentDate || undefined,
          priority,
          assigned_analyst_id: analystId ? Number(analystId) : undefined,
        }),
      });
      setMsg(`Created investigation ${created.case_number}.`);
      setShowCreate(false);
      setTitle("");
      setDescription("");
      setLocation("");
      load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to create case.");
    } finally {
      setCreating(false);
    }
  };

  return (
    <AppShell allowedRoles={["investigator"]} title="Case Management" subtitle="Create, assign, and manage authorized criminal network investigations.">
      {msg && <div className="mb-4"><Alert type="success" message={msg} onClose={() => setMsg(null)} /></div>}
      {err && <div className="mb-4"><Alert type="error" message={err} onClose={() => setErr(null)} /></div>}

      <Card className="p-4 mb-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && load()}
                placeholder="Search case number or title..."
                className="w-64 rounded-lg border border-slate-300 pl-9 pr-3 py-1.5 text-sm"
              />
            </div>
            <Button size="sm" variant="outline" onClick={load}>Search</Button>
          </div>
          <Button size="sm" onClick={() => setShowCreate((v) => !v)}>
            <FolderPlus className="h-4 w-4" /> {showCreate ? "Close Form" : "Create Investigation"}
          </Button>
        </div>
      </Card>

      {showCreate && (
        <Card className="mb-6">
          <CardHeader title="New Investigation Case" subtitle="Case number (CNX-YYYY-XXXX) is generated automatically." />
          <form onSubmit={handleCreate} className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold uppercase text-slate-500">Case Title *</label>
              <input required minLength={4} value={title} onChange={(e) => setTitle(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase text-slate-500">Crime Category *</label>
              <input required value={category} onChange={(e) => setCategory(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase text-slate-500">Incident Location</label>
              <input value={location} onChange={(e) => setLocation(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase text-slate-500">Incident Date</label>
              <input type="date" value={incidentDate} onChange={(e) => setIncidentDate(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase text-slate-500">Priority</label>
              <select value={priority} onChange={(e) => setPriority(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2">
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="critical">Critical</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase text-slate-500">Assign Analyst</label>
              <select value={analystId} onChange={(e) => setAnalystId(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2">
                <option value="">Assign later</option>
                {analysts.map((a) => (
                  <option key={a.id} value={a.id}>{a.full_name} ({a.email})</option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold uppercase text-slate-500">Case Description *</label>
              <textarea required minLength={10} rows={3} value={description} onChange={(e) => setDescription(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
            </div>
            <div className="sm:col-span-2 flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setShowCreate(false)}>Cancel</Button>
              <Button type="submit" loading={creating}>Create Investigation</Button>
            </div>
          </form>
        </Card>
      )}

      {loading ? (
        <LoadingState />
      ) : cases.length === 0 ? (
        <EmptyState title="No investigations found" description="Create your first investigation case to start uploading datasets." />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {cases.map((c) => (
            <Card key={c.id} className="p-5 hover:border-blue-300 transition-colors">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="font-mono text-xs font-bold text-[#2563EB]">{c.case_number}</span>
                  <h3 className="mt-1 text-base font-bold text-[#101B33]">{c.title}</h3>
                  <p className="mt-0.5 text-xs text-slate-500">{c.crime_category} · {c.incident_location || "Location N/A"}</p>
                </div>
                <div className="flex flex-col items-end gap-1">
                  <Badge variant={statusBadgeVariant(c.status)}>{c.status.replace(/_/g, " ")}</Badge>
                  <Badge variant={statusBadgeVariant(c.priority)}>{c.priority}</Badge>
                </div>
              </div>
              <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-xs text-slate-600">
                <span>{c.dataset_count} datasets · {c.entity_count} entities · {c.relationship_count} links</span>
                <Link href={`/investigator/cases/${c.id}`}>
                  <Button size="sm" variant="outline">Open Case</Button>
                </Link>
              </div>
              <p className="mt-2 text-[11px] text-slate-400">Updated {formatDateTime(c.updated_at)}</p>
            </Card>
          ))}
        </div>
      )}
    </AppShell>
  );
}
