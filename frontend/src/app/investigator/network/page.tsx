"use client";

import React, { useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { NetworkGraphViewer, NetworkPayload } from "@/components/NetworkGraphViewer";
import { Alert, Card, EmptyState, LoadingState } from "@/components/ui/primitives";
import { apiFetch } from "@/lib/api";

interface CaseOption {
  id: number;
  case_number: string;
  title: string;
}

export default function InvestigatorNetworkPage() {
  const [cases, setCases] = useState<CaseOption[]>([]);
  const [selectedCase, setSelectedCase] = useState<string>("");
  const [network, setNetwork] = useState<NetworkPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    const urlCase = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("caseId") : null;
    apiFetch<CaseOption[]>("/investigations")
      .then((list) => {
        setCases(list);
        if (urlCase && list.some((c) => String(c.id) === urlCase)) {
          setSelectedCase(urlCase);
        } else if (list.length > 0) {
          setSelectedCase(String(list[0].id));
        } else {
          setLoading(false);
        }
      })
      .catch((e) => {
        setErr(e.message);
        setLoading(false);
      });
  }, []);

  useEffect(() => {
    if (!selectedCase) return;
    setLoading(true);
    setErr(null);
    apiFetch<NetworkPayload>(`/investigations/${selectedCase}/network`)
      .then(setNetwork)
      .catch((e) => setErr(e.message))
      .finally(() => setLoading(false));
  }, [selectedCase]);

  return (
    <AppShell
      allowedRoles={["investigator"]}
      title="Criminal Network Visualization"
      subtitle="Interactive Cytoscape graph built directly from verified investigation entities, relationships, and source evidence."
    >
      <Card className="p-4 mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <label className="text-xs font-semibold uppercase text-slate-500">Authorized Investigation:</label>
          <select
            value={selectedCase}
            onChange={(e) => setSelectedCase(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-[#101B33]"
          >
            {cases.map((c) => (
              <option key={c.id} value={c.id}>{c.case_number} — {c.title}</option>
            ))}
          </select>
        </div>
        {network && (
          <div className="text-xs text-slate-600">
            <strong>{network.summary.node_count}</strong> Nodes · <strong>{network.summary.edge_count}</strong> Edges · <strong>{network.summary.community_count}</strong> Communities
          </div>
        )}
      </Card>

      {err && <Alert type="error" message={err} />}
      {loading ? (
        <LoadingState label="Rendering investigation network graph..." />
      ) : network && network.nodes.length > 0 ? (
        <NetworkGraphViewer investigationId={Number(selectedCase)} data={network} />
      ) : (
        <EmptyState
          title="No graph entities computed for this investigation yet"
          description="Upload investigation datasets and run the AI Analysis pipeline to extract entities and build the network graph."
        />
      )}
    </AppShell>
  );
}
