"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Cpu, Database, Network } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Alert, Badge, Button, Card, EmptyState, LoadingState } from "@/components/ui/primitives";
import { apiFetch } from "@/lib/api";
import { statusBadgeVariant } from "@/lib/utils";

interface AssignedCase {
  id: number;
  case_number: string;
  title: string;
  crime_category: string;
  priority: string;
  status: string;
  dataset_count: number;
  entity_count: number;
  relationship_count: number;
  pattern_count: number;
}

export default function AnalystInvestigationsPage() {
  const [cases, setCases] = useState<AssignedCase[]>([]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = () => {
    setLoading(true);
    apiFetch<AssignedCase[]>("/investigations")
      .then(setCases)
      .catch((e) => setErr(e.message))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  const runPipeline = async (caseId: number) => {
    setMsg(null);
    setErr(null);
    try {
      await apiFetch("/analysis-jobs", {
        method: "POST",
        body: JSON.stringify({ investigation_id: caseId, job_type: "full_pipeline" }),
      });
      setMsg("Full AI analysis pipeline started. Refresh in a moment to see updated counts.");
      setTimeout(load, 1200);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to start pipeline.");
    }
  };

  return (
    <AppShell allowedRoles={["analyst"]} title="Assigned Investigations" subtitle="Authorized investigations assigned to you for data processing and network intelligence.">
      {msg && <div className="mb-4"><Alert type="success" message={msg} onClose={() => setMsg(null)} /></div>}
      {err && <div className="mb-4"><Alert type="error" message={err} onClose={() => setErr(null)} /></div>}

      {loading ? (
        <LoadingState />
      ) : cases.length === 0 ? (
        <EmptyState title="No assigned investigations" description="Wait for an investigator to assign a case to your analyst account." />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {cases.map((c) => (
            <Card key={c.id} className="p-5 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="font-mono text-xs font-bold text-[#2563EB]">{c.case_number}</span>
                  <h3 className="mt-1 text-base font-bold text-[#101B33]">{c.title}</h3>
                  <p className="text-xs text-slate-500">{c.crime_category}</p>
                </div>
                <Badge variant={statusBadgeVariant(c.status)}>{c.status.replace(/_/g, " ")}</Badge>
              </div>
              <div className="text-xs text-slate-600">
                {c.dataset_count} datasets · {c.entity_count} entities · {c.relationship_count} relationships · {c.pattern_count} patterns
              </div>
              <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100">
                <Link href={`/analyst/preprocessing?caseId=${c.id}`}>
                  <Button size="sm" variant="outline"><Database className="h-3.5 w-3.5" /> Preprocess</Button>
                </Link>
                <Link href={`/analyst/network-analysis?caseId=${c.id}`}>
                  <Button size="sm" variant="outline"><Network className="h-3.5 w-3.5" /> Network Graph</Button>
                </Link>
                <Button size="sm" onClick={() => runPipeline(c.id)}>
                  <Cpu className="h-3.5 w-3.5" /> Run Full Pipeline
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}
    </AppShell>
  );
}
