"use client";

import React, { useEffect, useState } from "react";
import { Lock, ShieldAlert, Unlock } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Alert, Badge, Button, Card, CardHeader, LoadingState, StatCard } from "@/components/ui/primitives";
import { apiFetch } from "@/lib/api";
import { formatDateTime, statusBadgeVariant } from "@/lib/utils";

interface SecurityOverview {
  policy: {
    jwt_algorithm: string;
    access_token_expire_minutes: number;
    remember_me_expire_minutes: number;
    login_rate_limit_max_attempts: number;
    login_rate_limit_window_seconds: number;
    cookie_httponly: boolean;
    cookie_samesite: string;
  };
  active_rate_limits: Array<{
    key: string;
    attempts: number;
    is_locked: boolean;
    retry_after_seconds: number;
  }>;
  flagged_accounts: Array<{
    id: number;
    email: string;
    full_name: string;
    role: string;
    is_active: boolean;
    failed_login_attempts: number;
    last_login_at?: string | null;
  }>;
  recent_security_events: Array<{
    id: number;
    actor_email?: string | null;
    actor_role?: string | null;
    action: string;
    status: string;
    ip_address?: string | null;
    created_at: string;
  }>;
}

export default function AdminSecurityPage() {
  const [data, setData] = useState<SecurityOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = () => {
    setLoading(true);
    apiFetch<SecurityOverview>("/admin/security")
      .then(setData)
      .catch((e) => setErr(e.message))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  const unlockTarget = async (target: string) => {
    setMsg(null);
    setErr(null);
    try {
      const res = await apiFetch<{ message: string }>("/admin/security/unlock", {
        method: "POST",
        body: JSON.stringify({ target }),
      });
      setMsg(res.message);
      load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to unlock account.");
    }
  };

  return (
    <AppShell
      allowedRoles={["admin"]}
      title="Security Management"
      subtitle="Monitor authentication rate-limits, failed login attempts, JWT session policies, and security audit alerts."
    >
      {msg && <div className="mb-4"><Alert type="success" message={msg} onClose={() => setMsg(null)} /></div>}
      {err && <div className="mb-4"><Alert type="error" message={err} onClose={() => setErr(null)} /></div>}

      {loading ? (
        <LoadingState />
      ) : data ? (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard
              label="JWT Signing"
              value={data.policy.jwt_algorithm}
              hint={`HTTP-only · SameSite=${data.policy.cookie_samesite}`}
              icon={<Lock className="h-5 w-5" />}
              accent="navy"
            />
            <StatCard
              label="Session Window"
              value={`${data.policy.access_token_expire_minutes}m`}
              hint={`Remember me: ${Math.round(data.policy.remember_me_expire_minutes / 1440)}d`}
              icon={<ShieldAlert className="h-5 w-5" />}
              accent="blue"
            />
            <StatCard
              label="Active Rate Limits"
              value={data.active_rate_limits.length}
              hint={`Max ${data.policy.login_rate_limit_max_attempts} tries / ${data.policy.login_rate_limit_window_seconds}s`}
              icon={<ShieldAlert className="h-5 w-5" />}
              accent={data.active_rate_limits.some((l) => l.is_locked) ? "red" : "green"}
            />
            <StatCard
              label="Flagged Accounts"
              value={data.flagged_accounts.length}
              hint="Failed logins or inactive"
              icon={<Unlock className="h-5 w-5" />}
              accent="amber"
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card>
              <CardHeader title="Active Rate-Limit Locks" subtitle="Real-time login brute-force throttling state" />
              <div className="p-5 space-y-3 text-xs">
                {data.active_rate_limits.length === 0 ? (
                  <p className="text-slate-500">No IP or email addresses are currently rate-limited.</p>
                ) : (
                  data.active_rate_limits.map((l) => (
                    <div key={l.key} className="flex items-center justify-between rounded-lg border border-slate-200 p-3">
                      <div>
                        <p className="font-mono font-semibold text-[#101B33]">{l.key}</p>
                        <p className="text-slate-500">
                          {l.attempts} attempt(s) · {l.is_locked ? `Locked (${l.retry_after_seconds}s left)` : "Monitoring"}
                        </p>
                      </div>
                      <Button size="sm" variant="outline" onClick={() => unlockTarget(l.key)}>
                        <Unlock className="h-3.5 w-3.5" /> Clear Lock
                      </Button>
                    </div>
                  ))
                )}
              </div>
            </Card>

            <Card>
              <CardHeader title="Flagged & Deactivated Accounts" subtitle="Accounts with failed login counters or disabled access" />
              <div className="p-5 space-y-3 text-xs">
                {data.flagged_accounts.length === 0 ? (
                  <p className="text-slate-500">All user accounts are active with zero failed login warnings.</p>
                ) : (
                  data.flagged_accounts.map((u) => (
                    <div key={u.id} className="flex items-center justify-between rounded-lg border border-slate-200 p-3">
                      <div>
                        <p className="font-semibold text-[#101B33]">{u.full_name} ({u.email})</p>
                        <p className="text-slate-500">
                          Role: {u.role} · Failed attempts: {u.failed_login_attempts} · Status: {u.is_active ? "Active" : "Inactive"}
                        </p>
                      </div>
                      {u.failed_login_attempts > 0 && (
                        <Button size="sm" variant="outline" onClick={() => unlockTarget(u.email)}>
                          Reset Counter
                        </Button>
                      )}
                    </div>
                  ))
                )}
              </div>
            </Card>
          </div>

          <Card>
            <CardHeader title="Recent Security Events" subtitle="Authentication failures, lockouts, password resets, and RBAC changes" />
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Timestamp</th>
                    <th className="px-4 py-3">Actor</th>
                    <th className="px-4 py-3">Action</th>
                    <th className="px-4 py-3">IP Address</th>
                    <th className="px-4 py-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.recent_security_events.map((ev) => (
                    <tr key={ev.id}>
                      <td className="px-4 py-2.5 text-slate-500">{formatDateTime(ev.created_at)}</td>
                      <td className="px-4 py-2.5 font-medium text-[#101B33]">{ev.actor_email || "anonymous"}</td>
                      <td className="px-4 py-2.5 font-mono text-[#2563EB]">{ev.action}</td>
                      <td className="px-4 py-2.5 font-mono text-slate-500">{ev.ip_address || "—"}</td>
                      <td className="px-4 py-2.5"><Badge variant={statusBadgeVariant(ev.status)}>{ev.status}</Badge></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      ) : null}
    </AppShell>
  );
}
