"use client";

import React, { useEffect, useState } from "react";
import { Bell, CheckCheck } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Button, Card, EmptyState, LoadingState } from "@/components/ui/primitives";
import { apiFetch } from "@/lib/api";
import { formatDateTime } from "@/lib/utils";

interface Notif {
  id: number;
  title: string;
  message: string;
  category: string;
  is_read: boolean;
  created_at: string;
}

export default function UserNotificationsPage() {
  const [items, setItems] = useState<Notif[]>([]);
  const [loading, setLoading] = useState(true);

  const load = () => {
    setLoading(true);
    apiFetch<{ items: Notif[] }>("/notifications")
      .then((res) => setItems(res.items))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  const markRead = async (id: number) => {
    await apiFetch(`/notifications/${id}/read`, { method: "PATCH" });
    setItems((prev) => prev.map((n) => (n.id === id ? { ...n, is_read: true } : n)));
  };

  const markAll = async () => {
    await apiFetch("/notifications/read-all", { method: "POST" });
    setItems((prev) => prev.map((n) => ({ ...n, is_read: true })));
  };

  return (
    <AppShell allowedRoles={["user"]} title="Notifications" subtitle="Status updates and investigator requests for your submitted reports.">
      <div className="mb-4 flex justify-end">
        <Button size="sm" variant="outline" onClick={markAll}>
          <CheckCheck className="h-4 w-4" /> Mark All as Read
        </Button>
      </div>
      {loading ? (
        <LoadingState />
      ) : items.length === 0 ? (
        <EmptyState title="No notifications" description="Updates about your reports will appear here." />
      ) : (
        <Card className="divide-y divide-slate-100">
          {items.map((n) => (
            <div key={n.id} className={`flex items-start justify-between gap-4 p-4 ${n.is_read ? "bg-white" : "bg-blue-50/40"}`}>
              <div className="flex gap-3">
                <Bell className={`h-4 w-4 mt-0.5 ${n.is_read ? "text-slate-400" : "text-[#2563EB]"}`} />
                <div>
                  <p className="text-sm font-semibold text-[#101B33]">{n.title}</p>
                  <p className="mt-0.5 text-xs text-slate-600">{n.message}</p>
                  <p className="mt-1 text-[11px] text-slate-400">{formatDateTime(n.created_at)}</p>
                </div>
              </div>
              {!n.is_read && (
                <Button size="sm" variant="ghost" onClick={() => markRead(n.id)}>
                  Mark read
                </Button>
              )}
            </div>
          ))}
        </Card>
      )}
    </AppShell>
  );
}
