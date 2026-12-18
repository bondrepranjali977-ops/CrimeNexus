"use client";

import React, { useEffect, useState } from "react";
import { KeyRound, Search, Shield, UserPlus } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Alert, Badge, Button, Card, CardHeader, ConfirmModal, LoadingState } from "@/components/ui/primitives";
import { apiFetch } from "@/lib/api";
import { formatDateTime } from "@/lib/utils";

interface UserRow {
  id: number;
  email: string;
  full_name: string;
  role: string;
  role_display: string;
  department?: string | null;
  badge_number?: string | null;
  is_active: boolean;
  failed_login_attempts?: number;
  assigned_cases_count?: number;
  permissions?: string[];
  last_login_at?: string | null;
}

interface PermItem {
  code: string;
  name: string;
  module: string;
}

const ROLE_TABS = [
  { key: "", label: "All Users" },
  { key: "user", label: "Citizen Users" },
  { key: "investigator", label: "Investigator Management" },
  { key: "analyst", label: "Analyst Management" },
  { key: "admin", label: "Admins" },
];

export default function AdminUsersPage() {
  const [users, setUsers] = useState<UserRow[]>([]);
  const [allPerms, setAllPerms] = useState<PermItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [roleFilter, setRoleFilter] = useState("");
  const [search, setSearch] = useState("");
  const [showCreate, setShowCreate] = useState(false);

  const [email, setEmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [password, setPassword] = useState("");
  const [roleName, setRoleName] = useState("investigator");
  const [department, setDepartment] = useState("");
  const [badge, setBadge] = useState("");

  const [resetTarget, setResetTarget] = useState<UserRow | null>(null);
  const [resetPw, setResetPw] = useState("TempPass@123");
  const [toggleTarget, setToggleTarget] = useState<UserRow | null>(null);
  const [permTarget, setPermTarget] = useState<UserRow | null>(null);

  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const p = new URLSearchParams();
      if (roleFilter) p.set("role", roleFilter);
      if (search.trim()) p.set("search", search.trim());
      const [rows, rolesData] = await Promise.all([
        apiFetch<UserRow[]>(`/admin/users?${p.toString()}`),
        apiFetch<{ permissions: PermItem[] }>("/admin/roles"),
      ]);
      setUsers(rows);
      setAllPerms(rolesData.permissions);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to load users.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roleFilter]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    setErr(null);
    try {
      await apiFetch("/admin/users", {
        method: "POST",
        body: JSON.stringify({
          email,
          full_name: fullName,
          password,
          role_name: roleName,
          department: department || undefined,
          badge_number: badge || undefined,
        }),
      });
      setMsg(`Created account for ${email}.`);
      setShowCreate(false);
      setEmail("");
      setFullName("");
      setPassword("");
      load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Create user failed.");
    } finally {
      setBusy(false);
    }
  };

  const changeRole = async (u: UserRow, newRole: string) => {
    try {
      await apiFetch(`/admin/users/${u.id}`, {
        method: "PATCH",
        body: JSON.stringify({ role_name: newRole }),
      });
      setMsg(`Updated role for ${u.email} to ${newRole}.`);
      load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Role change failed.");
    }
  };

  const confirmToggleActive = async () => {
    if (!toggleTarget) return;
    setBusy(true);
    try {
      await apiFetch(`/admin/users/${toggleTarget.id}`, {
        method: "PATCH",
        body: JSON.stringify({ is_active: !toggleTarget.is_active }),
      });
      setMsg(`${toggleTarget.email} is now ${!toggleTarget.is_active ? "active" : "deactivated"}.`);
      setToggleTarget(null);
      load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Status toggle failed.");
    } finally {
      setBusy(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    setBusy(true);
    try {
      await apiFetch(`/admin/users/${resetTarget.id}/reset-password`, {
        method: "POST",
        body: JSON.stringify({ new_password: resetPw }),
      });
      setMsg(`Password reset for ${resetTarget.email}.`);
      setResetTarget(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Password reset failed.");
    } finally {
      setBusy(false);
    }
  };

  const toggleUserPerm = async (code: string, grant: boolean) => {
    if (!permTarget) return;
    setBusy(true);
    try {
      await apiFetch(`/admin/users/${permTarget.id}/permissions`, {
        method: "POST",
        body: JSON.stringify({ permission_code: code, is_granted: grant }),
      });
      const updatedPerms = grant
        ? Array.from(new Set([...(permTarget.permissions || []), code]))
        : (permTarget.permissions || []).filter((p) => p !== code);
      setPermTarget({ ...permTarget, permissions: updatedPerms });
      setMsg(`Updated permission override '${code}' for ${permTarget.email}.`);
      load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Permission override failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <AppShell
      allowedRoles={["admin"]}
      title="User, Investigator & Analyst Management"
      subtitle="Manage Citizen, Investigator, Analyst, and Admin accounts, workload assignments, permission overrides, and passwords."
    >
      {msg && <div className="mb-4"><Alert type="success" message={msg} onClose={() => setMsg(null)} /></div>}
      {err && <div className="mb-4"><Alert type="error" message={err} onClose={() => setErr(null)} /></div>}

      {/* Role Management Tabs */}
      <div className="mb-4 flex flex-wrap gap-2">
        {ROLE_TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setRoleFilter(t.key)}
            className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
              roleFilter === t.key
                ? "bg-[#101B33] text-white shadow-sm"
                : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <Card className="p-4 mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && load()}
              placeholder="Search name or email..."
              className="w-60 rounded-lg border border-slate-300 pl-9 pr-3 py-1.5 text-sm"
            />
          </div>
          <Button size="sm" variant="outline" onClick={load}>Search</Button>
        </div>
        <Button size="sm" onClick={() => setShowCreate((v) => !v)}>
          <UserPlus className="h-4 w-4" /> Create Account
        </Button>
      </Card>

      {showCreate && (
        <Card className="mb-6">
          <CardHeader title="Create New Account" subtitle="Passwords are hashed with bcrypt on the backend." />
          <form onSubmit={handleCreate} className="p-5 grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
            <input required type="email" placeholder="Email *" value={email} onChange={(e) => setEmail(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2" />
            <input required minLength={2} placeholder="Full Name *" value={fullName} onChange={(e) => setFullName(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2" />
            <input required minLength={8} type="password" placeholder="Initial Password (min 8 chars) *" value={password} onChange={(e) => setPassword(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2" />
            <select value={roleName} onChange={(e) => setRoleName(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-2">
              <option value="user">Citizen User</option>
              <option value="investigator">Investigator</option>
              <option value="analyst">Analyst</option>
              <option value="admin">Admin</option>
            </select>
            <input placeholder="Department (optional)" value={department} onChange={(e) => setDepartment(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2" />
            <input placeholder="Badge / ID (optional)" value={badge} onChange={(e) => setBadge(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2" />
            <div className="sm:col-span-3 flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setShowCreate(false)}>Cancel</Button>
              <Button type="submit" loading={busy}>Create Account</Button>
            </div>
          </form>
        </Card>
      )}

      <Card>
        <CardHeader title="Platform Accounts" subtitle={`${users.length} matching account(s)`} />
        {loading ? (
          <LoadingState />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">User</th>
                  <th className="px-4 py-3">Role</th>
                  <th className="px-4 py-3">Department / Badge</th>
                  <th className="px-4 py-3">Assigned Cases</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Last Login</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.map((u) => (
                  <tr key={u.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <p className="font-semibold text-[#101B33]">{u.full_name}</p>
                      <p className="text-slate-500">{u.email}</p>
                    </td>
                    <td className="px-4 py-3">
                      <select
                        value={u.role}
                        onChange={(e) => changeRole(u, e.target.value)}
                        className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                      >
                        <option value="user">user</option>
                        <option value="investigator">investigator</option>
                        <option value="analyst">analyst</option>
                        <option value="admin">admin</option>
                      </select>
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      <p>{u.department || "—"}</p>
                      {u.badge_number && <p className="font-mono text-[10px] text-slate-400">{u.badge_number}</p>}
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-700">
                      {u.role === "investigator" || u.role === "analyst" ? `${u.assigned_cases_count ?? 0} case(s)` : "—"}
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant={u.is_active ? "success" : "danger"}>{u.is_active ? "Active" : "Inactive"}</Badge>
                    </td>
                    <td className="px-4 py-3 text-slate-500">{formatDateTime(u.last_login_at)}</td>
                    <td className="px-4 py-3 text-right space-x-1.5">
                      <Button size="sm" variant="outline" onClick={() => setPermTarget(u)} title="Manage Permission Overrides">
                        <Shield className="h-3.5 w-3.5" /> Access
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => setResetTarget(u)}>
                        <KeyRound className="h-3.5 w-3.5" /> Reset PW
                      </Button>
                      <Button size="sm" variant={u.is_active ? "danger" : "primary"} onClick={() => setToggleTarget(u)}>
                        {u.is_active ? "Deactivate" : "Activate"}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {permTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <Card className="w-full max-w-xl max-h-[85vh] flex flex-col">
            <CardHeader
              title={`Access Control Overrides — ${permTarget.full_name}`}
              subtitle={`Base Role: ${permTarget.role_display} (${permTarget.email})`}
            />
            <div className="overflow-y-auto p-5 space-y-2 text-xs">
              {allPerms.map((p) => {
                const granted = (permTarget.permissions || []).includes(p.code);
                return (
                  <label key={p.code} className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 cursor-pointer hover:bg-slate-50">
                    <div>
                      <span className="font-mono font-semibold text-[#101B33]">{p.code}</span>
                      <span className="ml-2 text-slate-500">{p.name}</span>
                    </div>
                    <input
                      type="checkbox"
                      checked={granted}
                      disabled={busy}
                      onChange={(e) => toggleUserPerm(p.code, e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-[#2563EB]"
                    />
                  </label>
                );
              })}
            </div>
            <div className="border-t border-slate-100 p-4 flex justify-end">
              <Button size="sm" variant="outline" onClick={() => setPermTarget(null)}>Close</Button>
            </div>
          </Card>
        </div>
      )}

      {resetTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <Card className="w-full max-w-md p-6">
            <h3 className="text-base font-bold text-[#101B33]">Reset Password for {resetTarget.email}</h3>
            <form onSubmit={handleResetPassword} className="mt-4 space-y-4">
              <input
                type="password"
                minLength={8}
                required
                value={resetPw}
                onChange={(e) => setResetPw(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setResetTarget(null)}>Cancel</Button>
                <Button type="submit" loading={busy}>Apply Reset</Button>
              </div>
            </form>
          </Card>
        </div>
      )}

      <ConfirmModal
        open={Boolean(toggleTarget)}
        title={toggleTarget?.is_active ? "Deactivate Account?" : "Activate Account?"}
        description={`Confirm status change for ${toggleTarget?.email}. Deactivated users cannot log in or use existing sessions.`}
        confirmLabel={toggleTarget?.is_active ? "Deactivate" : "Activate"}
        danger={Boolean(toggleTarget?.is_active)}
        loading={busy}
        onCancel={() => setToggleTarget(null)}
        onConfirm={confirmToggleActive}
      />
    </AppShell>
  );
}
