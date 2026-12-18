"use client";

import React, { useEffect, useState } from "react";
import { Clock, Plus } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Alert, Badge, Button, Card, CardHeader, EmptyState, LoadingState } from "@/components/ui/primitives";
import { apiFetch } from "@/lib/api";
import { formatDateTime } from "@/lib/utils";

interface CaseOption {
  id: number;
  case_number: string;
  title: string;
}

interface NoteItem {
  id: number;
  author_name?: string | null;
  note_type: string;
  title: string;
  content: string;
  event_timestamp?: string | null;
  created_at: string;
}

export default function InvestigatorTimelinePage() {
  const [cases, setCases] = useState<CaseOption[]>([]);
  const [selectedCase, setSelectedCase] = useState("");
  const [notes, setNotes] = useState<NoteItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<CaseOption[]>("/investigations").then((list) => {
      setCases(list);
      if (list.length > 0) setSelectedCase(String(list[0].id));
      else setLoading(false);
    });
  }, []);

  const loadNotes = () => {
    if (!selectedCase) return;
    setLoading(true);
    apiFetch<NoteItem[]>(`/investigations/${selectedCase}/notes`)
      .then(setNotes)
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadNotes();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedCase]);

  const addEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCase) return;
    await apiFetch(`/investigations/${selectedCase}/notes`, {
      method: "POST",
      body: JSON.stringify({ note_type: "timeline_event", title, content }),
    });
    setTitle("");
    setContent("");
    setMsg("Timeline event recorded.");
    loadNotes();
  };

  return (
    <AppShell allowedRoles={["investigator"]} title="Investigation Timeline" subtitle="Chronological event log and investigator observations.">
      {msg && <div className="mb-4"><Alert type="success" message={msg} onClose={() => setMsg(null)} /></div>}

      <Card className="p-4 mb-6 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <label className="text-xs font-semibold uppercase text-slate-500">Select Case:</label>
          <select value={selectedCase} onChange={(e) => setSelectedCase(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm">
            {cases.map((c) => (
              <option key={c.id} value={c.id}>{c.case_number} — {c.title}</option>
            ))}
          </select>
        </div>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="lg:col-span-2">
          <CardHeader title="Chronological Events" subtitle="Audit-backed case milestones and notes" />
          <div className="p-5">
            {loading ? (
              <LoadingState />
            ) : notes.length === 0 ? (
              <EmptyState title="No timeline events" description="Add an event or observation using the form." />
            ) : (
              <div className="space-y-4 border-l-2 border-blue-200 pl-4 ml-2">
                {notes.map((n) => (
                  <div key={n.id} className="relative rounded-lg border border-slate-200 bg-white p-3.5 shadow-sm">
                    <span className="absolute -left-[23px] top-4 h-3 w-3 rounded-full bg-[#2563EB] ring-4 ring-white" />
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-[#101B33]">{n.title}</span>
                      <Badge variant="info">{n.note_type.replace(/_/g, " ")}</Badge>
                    </div>
                    <p className="mt-1 text-xs text-slate-700">{n.content}</p>
                    <p className="mt-2 flex items-center gap-1 text-[11px] text-slate-400">
                      <Clock className="h-3 w-3" /> {formatDateTime(n.event_timestamp || n.created_at)} · {n.author_name || "System"}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </Card>

        <Card>
          <CardHeader title="Log Timeline Event" subtitle="Record a new milestone or observation" />
          <form onSubmit={addEvent} className="p-5 space-y-3 text-sm">
            <div>
              <label className="block text-xs font-semibold uppercase text-slate-500">Event Title</label>
              <input required value={title} onChange={(e) => setTitle(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" />
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase text-slate-500">Details</label>
              <textarea required rows={4} value={content} onChange={(e) => setContent(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" />
            </div>
            <Button type="submit" className="w-full" disabled={!selectedCase}>
              <Plus className="h-4 w-4" /> Add Timeline Event
            </Button>
          </form>
        </Card>
      </div>
    </AppShell>
  );
}
