"use client";

import React, { useEffect, useState } from "react";
import { Play } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { NetworkGraphViewer, NetworkPayload } from "@/components/NetworkGraphViewer";
import { Alert, Badge, Button, Card, CardHeader, EmptyState, LoadingState } from "@/components/ui/primitives";
import { apiFetch } from "@/lib/api";

interface CaseOption {
  id: number;
  case_number: string;
  title: string;
}

interface FullNetworkPayload extends NetworkPayload {
  metrics: Array<{
    entity_id: number;
    entity_name: string;
    entity_type: string;
    degree: number;
    degree_centrality: number;
    betweenness_centrality: number;
    closeness_centrality: number;
    community_id: number | null;
    explanation: string;
  }>;
  communities: Array<{
    id: number;
    community_index: number;
    label: string;
    member_count: number;
    cohesion_score: number;
    summary: string;
  }>;
}

export default function AnalystNetworkAnalysisPage() {
  const [cases, setCases] = useState<CaseOption[]>([]);
  const [selectedCase, setSelectedCase] = useState("");
  const [data, setData] = useState<FullNetworkPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [computing, setComputing] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    const urlCase = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("caseId") : null;
    apiFetch<CaseOption[]>("/investigations").then((list) => {
      setCases(list);
      if (urlCase && list.some((c) => String(c.id) === urlCase)) setSelectedCase(urlCase);
      else if (list.length > 0) setSelectedCase(String(list[0].id));
      else setLoading(false);
    });
  }, []);

  const loadNetwork = () => {
    if (!selectedCase) return;
    setLoading(true);
    apiFetch<FullNetworkPayload>(`/investigations/${selectedCase}/network`)
      .then(setData)
      .catch((e) => setErr(e.message))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadNetwork();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedCase]);

  const computeGraph = async () => {
    if (!selectedCase) return;
    setComputing(true);
    setMsg(null);
    setErr(null);
    try {
      const res = await apiFetch<{ node_count: number; edge_count: number; community_count: number; patterns_detected: number }>(
        `/analyst/investigations/${selectedCase}/compute-graph`,
        { method: "POST" }
      );
      setMsg(
        `NetworkX computed metrics for ${res.node_count} nodes, ${res.edge_count} edges, ${res.community_count} communities, and ${res.patterns_detected} patterns.`
      );
      loadNetwork();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Graph computation failed.");
    } finally {
      setComputing(false);
    }
  };

  return (
    <AppShell
      allowedRoles={["analyst"]}
      title="Network Graph & Centrality Analysis (NetworkX + Cytoscape)"
      subtitle="Generate interactive network graphs, compute centrality metrics, detect communities, and trace shortest paths."
    >
      {msg && <div className="mb-4"><Alert type="success" message={msg} onClose={() => setMsg(null)} /></div>}
      {err && <div className="mb-4"><Alert type="error" message={err} onClose={() => setErr(null)} /></div>}

      <Card className="p-4 mb-5 flex flex-wrap items-center justify-between gap-3">
        <select value={selectedCase} onChange={(e) => setSelectedCase(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm">
          {cases.map((c) => (
            <option key={c.id} value={c.id}>{c.case_number} — {c.title}</option>
          ))}
        </select>
        <Button size="sm" onClick={computeGraph} loading={computing} disabled={!selectedCase}>
          <Play className="h-3.5 w-3.5" /> Compute NetworkX Metrics &amp; Patterns
        </Button>
      </Card>

      {loading ? (
        <LoadingState label="Loading graph and NetworkX computations..." />
      ) : data && data.nodes.length > 0 ? (
        <div className="space-y-6">
          <NetworkGraphViewer investigationId={Number(selectedCase)} data={data} />

          {/* Communities */}
          {data.communities.length > 0 && (
            <Card>
              <CardHeader title="Detected Communities / Subgroups" subtitle="Modularity-based NetworkX clusters" />
              <div className="p-5 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {data.communities.map((c) => (
                  <div key={c.id} className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-[#101B33]">{c.label}</span>
                      <Badge variant="info">{c.member_count} members · Cohesion {c.cohesion_score.toFixed(2)}</Badge>
                    </div>
                    <p className="text-slate-600">{c.summary}</p>
                  </div>
                ))}
              </div>
            </Card>
          )}

          {/* Centrality Table */}
          <Card>
            <CardHeader title="Entity Centrality Metrics & Plain-Language Explanations" subtitle="Computed dynamically via NetworkX" />
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Entity</th>
                    <th className="px-4 py-3">Type</th>
                    <th className="px-4 py-3">Degree</th>
                    <th className="px-4 py-3">Degree Cent.</th>
                    <th className="px-4 py-3">Betweenness</th>
                    <th className="px-4 py-3">Closeness</th>
                    <th className="px-4 py-3">Cluster</th>
                    <th className="px-4 py-3">Meaning</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.metrics.map((m) => (
                    <tr key={m.entity_id} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 font-semibold text-[#101B33]">{m.entity_name}</td>
                      <td className="px-4 py-2.5"><Badge variant="info">{m.entity_type}</Badge></td>
                      <td className="px-4 py-2.5 font-mono">{m.degree}</td>
                      <td className="px-4 py-2.5 font-mono">{m.degree_centrality.toFixed(4)}</td>
                      <td className="px-4 py-2.5 font-mono">{m.betweenness_centrality.toFixed(4)}</td>
                      <td className="px-4 py-2.5 font-mono">{m.closeness_centrality.toFixed(4)}</td>
                      <td className="px-4 py-2.5">{m.community_id ? `Cluster ${m.community_id}` : "—"}</td>
                      <td className="px-4 py-2.5 text-slate-600 max-w-md">{m.explanation}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      ) : (
        <EmptyState title="No graph data available" description="Preprocess datasets and run entity extraction first." />
      )}
    </AppShell>
  );
}
