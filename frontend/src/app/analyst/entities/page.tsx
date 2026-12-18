"use client";

import React, { useEffect, useState } from "react";
import { Check, GitMerge, Play, X } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Alert, Badge, Button, Card, CardHeader, EmptyState, LoadingState } from "@/components/ui/primitives";
import { apiFetch } from "@/lib/api";
import { statusBadgeVariant } from "@/lib/utils";

interface CaseOption {
  id: number;
  case_number: string;
  title: string;
}

interface EntityRow {
  id: number;
  entity_code: string;
  canonical_name: string;
  entity_type: string;
  extraction_method: string;
  confidence_score: number;
  verification_status: string;
  mention_count: number;
}

interface MatchRow {
  id: number;
  entity_a_id: number;
  entity_a_name: string;
  entity_b_id: number;
  entity_b_name: string;
  entity_type: string;
  similarity_score: number;
  match_reason: string;
  status: string;
}

export default function AnalystEntitiesPage() {
  const [cases, setCases] = useState<CaseOption[]>([]);
  const [selectedCase, setSelectedCase] = useState("");
  const [entities, setEntities] = useState<EntityRow[]>([]);
  const [matches, setMatches] = useState<MatchRow[]>([]);
  const [typeFilter, setTypeFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [extracting, setExtracting] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<CaseOption[]>("/investigations").then((list) => {
      setCases(list);
      if (list.length > 0) setSelectedCase(String(list[0].id));
      else setLoading(false);
    });
  }, []);

  const loadData = async () => {
    if (!selectedCase) return;
    setLoading(true);
    try {
      const [ents, ms] = await Promise.all([
        apiFetch<EntityRow[]>(`/analyst/investigations/${selectedCase}/entities${typeFilter ? `?entity_type=${typeFilter}` : ""}`),
        apiFetch<MatchRow[]>(`/analyst/investigations/${selectedCase}/entity-matches`),
      ]);
      setEntities(ents);
      setMatches(ms);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to load entities.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedCase, typeFilter]);

  const runExtraction = async () => {
    if (!selectedCase) return;
    setExtracting(true);
    setMsg(null);
    setErr(null);
    try {
      const res = await apiFetch<{ nlp_engine: string; total_entities: number; relationships_created: number; possible_matches_flagged: number }>(
        `/analyst/investigations/${selectedCase}/extract`,
        { method: "POST" }
      );
      setMsg(
        `Extraction completed (${res.nlp_engine}): ${res.total_entities} entities, ${res.relationships_created} new relationships, ${res.possible_matches_flagged} candidate matches flagged.`
      );
      loadData();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Extraction failed.");
    } finally {
      setExtracting(false);
    }
  };

  const setEntityStatus = async (id: number, statusVal: "verified" | "rejected") => {
    await apiFetch(`/analyst/entities/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ verification_status: statusVal }),
    });
    loadData();
  };

  const resolveMatch = async (matchId: number, action: "merge" | "dismiss", keepId?: number) => {
    await apiFetch(`/analyst/entity-matches/${matchId}/resolve`, {
      method: "POST",
      body: JSON.stringify({ action, keep_entity_id: keepId }),
    });
    setMsg(action === "merge" ? "Duplicate entities merged cleanly with full mention provenance preserved." : "Match candidate dismissed.");
    loadData();
  };

  return (
    <AppShell
      allowedRoles={["analyst"]}
      title="Entity Extraction & Resolution"
      subtitle="Inspect spaCy/regex extracted entities, verify identities, and resolve fuzzy/case duplicates without silent auto-merging."
    >
      {msg && <div className="mb-4"><Alert type="success" message={msg} onClose={() => setMsg(null)} /></div>}
      {err && <div className="mb-4"><Alert type="error" message={err} onClose={() => setErr(null)} /></div>}

      <Card className="p-4 mb-6 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <select value={selectedCase} onChange={(e) => setSelectedCase(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm">
            {cases.map((c) => (
              <option key={c.id} value={c.id}>{c.case_number} — {c.title}</option>
            ))}
          </select>
          <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm">
            <option value="">All Entity Types</option>
            <option value="PERSON">PERSON</option>
            <option value="PHONE_NUMBER">PHONE_NUMBER</option>
            <option value="LOCATION">LOCATION</option>
            <option value="ORGANIZATION">ORGANIZATION</option>
            <option value="BANK_ACCOUNT">BANK_ACCOUNT</option>
            <option value="SOCIAL_MEDIA_ACCOUNT">SOCIAL_MEDIA_ACCOUNT</option>
            <option value="EMAIL">EMAIL</option>
            <option value="CASE_ID">CASE_ID</option>
          </select>
        </div>
        <Button size="sm" onClick={runExtraction} loading={extracting} disabled={!selectedCase}>
          <Play className="h-3.5 w-3.5" /> Run Entity &amp; Relationship Extraction
        </Button>
      </Card>

      {/* Entity Resolution Candidates */}
      {matches.length > 0 && (
        <Card className="mb-6">
          <CardHeader title="Entity Resolution — Potential Duplicate Matches" subtitle="Review uncertain identity variants before merging" />
          <div className="divide-y divide-slate-100">
            {matches.map((m) => (
              <div key={m.id} className="flex flex-wrap items-center justify-between gap-4 p-4 text-xs">
                <div>
                  <div className="flex items-center gap-2">
                    <Badge variant="info">{m.entity_type}</Badge>
                    <span className="font-semibold text-[#101B33]">
                      &ldquo;{m.entity_a_name}&rdquo; ↔ &ldquo;{m.entity_b_name}&rdquo;
                    </span>
                    <Badge variant={statusBadgeVariant(m.status)}>{m.status.replace(/_/g, " ")}</Badge>
                  </div>
                  <p className="mt-1 text-slate-600">{m.match_reason} (Similarity: {(m.similarity_score * 100).toFixed(0)}%)</p>
                </div>
                {m.status === "pending_review" && (
                  <div className="flex gap-2">
                    <Button size="sm" onClick={() => resolveMatch(m.id, "merge", m.entity_a_id)}>
                      <GitMerge className="h-3.5 w-3.5" /> Merge into &ldquo;{m.entity_a_name}&rdquo;
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => resolveMatch(m.id, "dismiss")}>
                      Dismiss
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Extracted Entities Table */}
      <Card>
        <CardHeader title="Extracted Entities Registry" subtitle="Every entity is linked to its source record mentions" />
        {loading ? (
          <LoadingState />
        ) : entities.length === 0 ? (
          <div className="p-6"><EmptyState title="No entities extracted yet" description="Run extraction above after preprocessing datasets." /></div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Code</th>
                  <th className="px-4 py-3">Name / Identifier</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Method</th>
                  <th className="px-4 py-3">Mentions</th>
                  <th className="px-4 py-3">Confidence</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Verify</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {entities.map((e) => (
                  <tr key={e.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 font-mono text-slate-500">{e.entity_code}</td>
                    <td className="px-4 py-2.5 font-semibold text-[#101B33]">{e.canonical_name}</td>
                    <td className="px-4 py-2.5"><Badge variant="info">{e.entity_type}</Badge></td>
                    <td className="px-4 py-2.5 text-slate-600">{e.extraction_method}</td>
                    <td className="px-4 py-2.5 text-slate-600">{e.mention_count} record(s)</td>
                    <td className="px-4 py-2.5 text-slate-600">{(e.confidence_score * 100).toFixed(0)}%</td>
                    <td className="px-4 py-2.5"><Badge variant={statusBadgeVariant(e.verification_status)}>{e.verification_status}</Badge></td>
                    <td className="px-4 py-2.5 text-right space-x-1">
                      {e.verification_status !== "merged" && (
                        <>
                          <Button size="sm" variant="outline" onClick={() => setEntityStatus(e.id, "verified")} title="Verify">
                            <Check className="h-3.5 w-3.5 text-emerald-600" />
                          </Button>
                          <Button size="sm" variant="outline" onClick={() => setEntityStatus(e.id, "rejected")} title="Reject">
                            <X className="h-3.5 w-3.5 text-red-600" />
                          </Button>
                        </>
                      )}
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
