"use client";

import React, { useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { Badge, Card, CardHeader, LoadingState } from "@/components/ui/primitives";
import { apiFetch } from "@/lib/api";
import { formatDateTime, statusBadgeVariant } from "@/lib/utils";

interface CaseOption {
  id: number;
  case_number: string;
  title: string;
}

interface NetworkSummary {
  summary: { node_count: number; edge_count: number; community_count: number; pattern_count: number };
  metrics: Array<{ entity_id: number; entity_name: string; entity_type: string; degree: number; degree_centrality: number; betweenness_centrality: number }>;
  patterns: Array<{ id: number; pattern_name: string; reason_for_flagging: string; priority: string; verification_status: string }>;
}

interface AnalysisResultRow {
  id: number;
  title: string;
  executive_summary: string;
  analyst_observations?: string | null;
  status: string;
  submitted_at?: string | null;
}

export default function AnalystResultsPage() {
  const [cases, setCases] = useState<CaseOption[]>([]);
  const [selectedCase, setSelectedCase] = useState("");
  const [net, setNet] = useState<NetworkSummary | null>(null);
  const [results, setResults] = useState<AnalysisResultRow[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch<CaseOption[]>("/investigations").then((list) => {
      setCases(list);
      if (list.length > 0) setSelectedCase(String(list[0].id));
      else setLoading(false);
    });
  }, []);

  useEffect(() => {
    if (!selectedCase) return;
    setLoading(true);
    Promise.all([
      apiFetch<NetworkSummary>(`/investigations/${selectedCase}/network`),
      apiFetch<AnalysisResultRow[]>(`/investigations/${selectedCase}/analysis-results`),
    ])
      .then(([n, r]) => {
        setNet(n);
        setResults(r);
      })
      .finally(() => setLoading(false));
  }, [selectedCase]);

  return (
    <AppShell allowedRoles={["analyst"]} title="Consolidated Analysis Results" subtitle="Unified view of entities, graph metrics, patterns, and submitted analytical summaries.">
      <Card className="p-4 mb-6">
        <select value={selectedCase} onChange={(e) => setSelectedCase(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm">
          {cases.map((c) => (
            <option key={c.id} value={c.id}>{c.case_number} — {c.title}</option>
          ))}
        </select>
      </Card>

      {loading ? (
        <LoadingState />
      ) : (
        <div className="space-y-6">
          {net && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <Card className="p-4"><p className="text-xs text-slate-500">Graph Nodes</p><p className="text-2xl font-bold text-[#101B33]">{net.summary.node_count}</p></Card>
              <Card className="p-4"><p className="text-xs text-slate-500">Graph Edges</p><p className="text-2xl font-bold text-[#2563EB]">{net.summary.edge_count}</p></Card>
              <Card className="p-4"><p className="text-xs text-slate-500">Communities</p><p className="text-2xl font-bold text-[#101B33]">{net.summary.community_count}</p></Card>
              <Card className="p-4"><p className="text-xs text-slate-500">Flagged Patterns</p><p className="text-2xl font-bold text-[#D97706]">{net.summary.pattern_count}</p></Card>
            </div>
          )}

          <Card>
            <CardHeader title="Top Ranked Network Entities" subtitle="Ordered by degree centrality" />
            <div className="divide-y divide-slate-100 p-4 text-xs">
              {net?.metrics.slice(0, 8).map((m) => (
                <div key={m.entity_id} className="flex items-center justify-between py-2">
                  <span><strong>{m.entity_name}</strong> ({m.entity_type})</span>
                  <span className="font-mono text-slate-600">Degree {m.degree} · Centrality {m.degree_centrality.toFixed(3)} · Betweenness {m.betweenness_centrality.toFixed(3)}</span>
                </div>
              ))}
            </div>
          </Card>

          <Card>
            <CardHeader title="Submitted Analytical Reports" subtitle="Delivered to Lead Investigator" />
            <div className="p-5 space-y-3 text-xs">
              {results.length === 0 ? (
                <p className="text-slate-500">No analytical report submitted for this case yet.</p>
              ) : (
                results.map((r) => (
                  <div key={r.id} className="rounded-lg border border-slate-200 p-4 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-bold text-[#101B33]">{r.title}</span>
                      <Badge variant={statusBadgeVariant(r.status)}>{r.status.replace(/_/g, " ")}</Badge>
                    </div>
                    <p className="text-slate-700">{r.executive_summary}</p>
                    {r.analyst_observations && <p className="text-slate-600 whitespace-pre-line">{r.analyst_observations}</p>}
                    <p className="text-[11px] text-slate-400">Submitted: {formatDateTime(r.submitted_at)}</p>
                  </div>
                ))
              )}
            </div>
          </Card>
        </div>
      )}
    </AppShell>
  );
}
