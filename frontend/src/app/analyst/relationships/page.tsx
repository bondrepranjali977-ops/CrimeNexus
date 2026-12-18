"use client";

import React, { useEffect, useState } from "react";
import { Check, X } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Badge, Button, Card, CardHeader, EmptyState, LoadingState } from "@/components/ui/primitives";
import { apiFetch } from "@/lib/api";
import { statusBadgeVariant } from "@/lib/utils";

interface CaseOption {
  id: number;
  case_number: string;
  title: string;
}

interface RelItem {
  id: number;
  source_entity_name: string;
  source_entity_type: string;
  target_entity_name: string;
  target_entity_type: string;
  relationship_type: string;
  evidence_reference: string;
  source_record_id?: number | null;
  confidence_score: number;
  verification_status: string;
}

export default function AnalystRelationshipsPage() {
  const [cases, setCases] = useState<CaseOption[]>([]);
  const [selectedCase, setSelectedCase] = useState("");
  const [rels, setRels] = useState<RelItem[]>([]);
  const [relType, setRelType] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch<CaseOption[]>("/investigations").then((list) => {
      setCases(list);
      if (list.length > 0) setSelectedCase(String(list[0].id));
      else setLoading(false);
    });
  }, []);

  const loadRels = () => {
    if (!selectedCase) return;
    setLoading(true);
    apiFetch<RelItem[]>(`/analyst/investigations/${selectedCase}/relationships${relType ? `?relationship_type=${relType}` : ""}`)
      .then(setRels)
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadRels();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedCase, relType]);

  const setStatus = async (id: number, verification_status: "verified" | "rejected") => {
    await apiFetch(`/analyst/relationships/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ verification_status }),
    });
    loadRels();
  };

  return (
    <AppShell
      allowedRoles={["analyst"]}
      title="Evidence-Backed Relationships"
      subtitle="Verify connections extracted from uploaded source records. Every edge traces directly to an evidence reference."
    >
      <Card className="p-4 mb-6 flex flex-wrap gap-3 items-center">
        <select value={selectedCase} onChange={(e) => setSelectedCase(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm">
          {cases.map((c) => (
            <option key={c.id} value={c.id}>{c.case_number} — {c.title}</option>
          ))}
        </select>
        <select value={relType} onChange={(e) => setRelType(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm">
          <option value="">All Relationship Types</option>
          <option value="CONTACTED">CONTACTED</option>
          <option value="TRANSACTION_WITH">TRANSACTION_WITH</option>
          <option value="SHARED_IDENTIFIER">SHARED_IDENTIFIER</option>
          <option value="LOCATED_AT">LOCATED_AT</option>
          <option value="ASSOCIATED_WITH">ASSOCIATED_WITH</option>
          <option value="MENTIONED_IN">MENTIONED_IN</option>
          <option value="APPEARS_IN_CASE">APPEARS_IN_CASE</option>
        </select>
      </Card>

      <Card>
        <CardHeader title="Relationship Evidence Table" subtitle={`${rels.length} relationships found`} />
        {loading ? (
          <LoadingState />
        ) : rels.length === 0 ? (
          <div className="p-6"><EmptyState title="No relationships found" description="Run extraction on preprocessed datasets first." /></div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Source Entity</th>
                  <th className="px-4 py-3">Relationship</th>
                  <th className="px-4 py-3">Target Entity</th>
                  <th className="px-4 py-3">Evidence Reference</th>
                  <th className="px-4 py-3">Confidence</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Verify</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rels.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 font-semibold text-[#101B33]">{r.source_entity_name} <span className="text-[10px] text-slate-400">({r.source_entity_type})</span></td>
                    <td className="px-4 py-2.5"><Badge variant="info">{r.relationship_type}</Badge></td>
                    <td className="px-4 py-2.5 font-semibold text-[#101B33]">{r.target_entity_name} <span className="text-[10px] text-slate-400">({r.target_entity_type})</span></td>
                    <td className="px-4 py-2.5 text-slate-600">{r.evidence_reference}</td>
                    <td className="px-4 py-2.5">{(r.confidence_score * 100).toFixed(0)}%</td>
                    <td className="px-4 py-2.5"><Badge variant={statusBadgeVariant(r.verification_status)}>{r.verification_status}</Badge></td>
                    <td className="px-4 py-2.5 text-right space-x-1">
                      <Button size="sm" variant="outline" onClick={() => setStatus(r.id, "verified")}><Check className="h-3.5 w-3.5 text-emerald-600" /></Button>
                      <Button size="sm" variant="outline" onClick={() => setStatus(r.id, "rejected")}><X className="h-3.5 w-3.5 text-red-600" /></Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </AppShell>
  );
}
