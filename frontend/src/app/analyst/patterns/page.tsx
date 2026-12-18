"use client";

import React, { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, XCircle } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Alert, Badge, Button, Card, EmptyState, LoadingState } from "@/components/ui/primitives";
import { apiFetch } from "@/lib/api";
import { statusBadgeVariant } from "@/lib/utils";

interface CaseOption {
  id: number;
  case_number: string;
  title: string;
}

interface PatternItem {
  id: number;
  pattern_type: string;
  pattern_name: string;
  involved_entity_names: string[];
  supporting_record_ids: number[];
  reason_for_flagging: string;
  priority: string;
  confidence_score: number;
  verification_status: string;
  analyst_notes?: string | null;
}

export default function AnalystPatternsPage() {
  const [cases, setCases] = useState<CaseOption[]>([]);
  const [selectedCase, setSelectedCase] = useState("");
  const [patterns, setPatterns] = useState<PatternItem[]>([]);
  const [notesMap, setNotesMap] = useState<Record<number, string>>({});
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<CaseOption[]>("/investigations").then((list) => {
      setCases(list);
      if (list.length > 0) setSelectedCase(String(list[0].id));
      else setLoading(false);
    });
  }, []);

  const load = () => {
    if (!selectedCase) return;
    setLoading(true);
    apiFetch<PatternItem[]>(`/analyst/investigations/${selectedCase}/patterns`)
      .then(setPatterns)
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedCase]);

  const review = async (id: number, statusVal: "confirmed_for_followup" | "dismissed") => {
    await apiFetch(`/analyst/patterns/${id}`, {
      method: "PATCH",
      body: JSON.stringify({
        verification_status: statusVal,
        analyst_notes: notesMap[id] || undefined,
      }),
    });
    setMsg(`Pattern #${id} updated to '${statusVal.replace(/_/g, " ")}'.`);
    load();
  };

  return (
    <AppShell
      allowedRoles={["analyst"]}
      title="Explainable Suspicious Pattern Detection"
      subtitle="Configurable graph & cross-record indicators flagged as 'Potential connection requiring investigation' — never automated guilt attribution."
    >
      {msg && <div className="mb-4"><Alert type="success" message={msg} onClose={() => setMsg(null)} /></div>}

      <Card className="p-4 mb-6 flex items-center justify-between gap-3">
        <select value={selectedCase} onChange={(e) => setSelectedCase(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm">
          {cases.map((c) => (
            <option key={c.id} value={c.id}>{c.case_number} — {c.title}</option>
          ))}
        </select>
        <Alert type="warning" message="All pattern flags require independent human verification." />
      </Card>

      {loading ? (
        <LoadingState />
      ) : patterns.length === 0 ? (
        <EmptyState title="No suspicious patterns flagged" description="Run NetworkX computation on an investigation to detect patterns." />
      ) : (
        <div className="space-y-4">
          {patterns.map((p) => (
            <Card key={p.id} className="p-5 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="h-5 w-5 text-[#D97706] shrink-0 mt-0.5" />
                  <div>
                    <h3 className="text-sm font-bold text-[#101B33]">{p.pattern_name}</h3>
                    <p className="mt-1 text-xs text-slate-700">{p.reason_for_flagging}</p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant={statusBadgeVariant(p.priority)}>{p.priority} priority</Badge>
                  <Badge variant={statusBadgeVariant(p.verification_status)}>{p.verification_status.replace(/_/g, " ")}</Badge>
                </div>
              </div>

              <div className="flex flex-wrap gap-4 text-xs text-slate-600 bg-slate-50 rounded-lg p-3 border border-slate-100">
                <span><strong>Involved Entities:</strong> {p.involved_entity_names.join(", ") || "N/A"}</span>
                <span><strong>Supporting Record IDs:</strong> {p.supporting_record_ids.map((r) => `#${r}`).join(", ") || "N/A"}</span>
                <span><strong>Confidence:</strong> {(p.confidence_score * 100).toFixed(0)}%</span>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <input
                  value={notesMap[p.id] ?? (p.analyst_notes || "")}
                  onChange={(e) => setNotesMap((prev) => ({ ...prev, [p.id]: e.target.value }))}
                  placeholder="Add analyst verification notes..."
                  className="flex-1 min-w-56 rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                />
                <Button size="sm" onClick={() => review(p.id, "confirmed_for_followup")}>
                  <CheckCircle2 className="h-3.5 w-3.5" /> Confirm for Follow-Up
                </Button>
                <Button size="sm" variant="outline" onClick={() => review(p.id, "dismissed")}>
                  <XCircle className="h-3.5 w-3.5" /> Dismiss
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}
    </AppShell>
  );
}
