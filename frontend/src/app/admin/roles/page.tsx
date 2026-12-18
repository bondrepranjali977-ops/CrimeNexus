"use client";

import React, { useEffect, useState } from "react";
import { Save, ShieldCheck } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Alert, Badge, Button, Card, CardHeader, LoadingState } from "@/components/ui/primitives";
import { apiFetch } from "@/lib/api";

interface RoleData {
  id: number;
  name: string;
  display_name: string;
  description: string;
  user_count: number;
  permissions: string[];
}

interface PermData {
  id: number;
  code: string;
  name: string;
  module: string;
  description: string;
}

export default function AdminRolesPage() {
  const [roles, setRoles] = useState<RoleData[]>([]);
  const [perms, setPerms] = useState<PermData[]>([]);
  const [drafts, setDrafts] = useState<Record<number, Set<string>>>({});
  const [loading, setLoading] = useState(true);
  const [savingRole, setSavingRole] = useState<number | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = () => {
    setLoading(true);
    apiFetch<{ roles: RoleData[]; permissions: PermData[] }>("/admin/roles")
      .then((res) => {
        setRoles(res.roles);
        setPerms(res.permissions);
        const map: Record<number, Set<string>> = {};
        res.roles.forEach((r) => {
          map[r.id] = new Set(r.permissions);
        });
        setDrafts(map);
      })
      .catch((e) => setErr(e.message))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  const togglePerm = (roleId: number, code: string) => {
    setDrafts((prev) => {
      const next = new Set(prev[roleId] || []);
      if (next.has(code)) next.delete(code);
      else next.add(code);
      return { ...prev, [roleId]: next };
    });
  };

  const saveRole = async (role: RoleData) => {
    setSavingRole(role.id);
    setMsg(null);
    setErr(null);
    try {
      const codes = Array.from(drafts[role.id] || []);
      await apiFetch(`/admin/roles/${role.id}/permissions`, {
        method: "PUT",
        body: JSON.stringify({ permission_codes: codes }),
      });
      setMsg(`Updated RBAC permissions for '${role.display_name}'.`);
      load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to update role permissions.");
    } finally {
      setSavingRole(null);
    }
  };

  return (
    <AppShell
      allowedRoles={["admin"]}
      title="Role Management & Access Control"
      subtitle="Configure database-enforced RBAC permissions across Citizen, Investigator, Analyst, and Admin roles."
    >
      {msg && <div className="mb-4"><Alert type="success" message={msg} onClose={() => setMsg(null)} /></div>}
      {err && <div className="mb-4"><Alert type="error" message={err} onClose={() => setErr(null)} /></div>}

      {loading ? (
        <LoadingState />
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {roles.map((r) => {
              const selectedSet = drafts[r.id] || new Set<string>();
              return (
                <Card key={r.id} className="p-5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <ShieldCheck className="h-5 w-5 text-[#2563EB]" />
                      <h3 className="text-base font-bold text-[#101B33]">
                        {r.display_name} ({r.name})
                      </h3>
                    </div>
                    <Badge variant="info">{r.user_count} account(s)</Badge>
                  </div>
                  <p className="text-xs text-slate-600">{r.description}</p>

                  <div className="max-h-56 overflow-y-auto space-y-1.5 border-t border-slate-100 pt-3">
                    {perms.map((p) => (
                      <label
                        key={p.code}
                        className="flex items-center justify-between rounded border border-slate-100 px-2.5 py-1.5 text-[11px] hover:bg-slate-50 cursor-pointer"
                      >
                        <span>
                          <span className="font-mono font-semibold text-[#101B33]">{p.code}</span>
                          <span className="ml-1.5 text-slate-500">({p.module})</span>
                        </span>
                        <input
                          type="checkbox"
                          checked={selectedSet.has(p.code)}
                          onChange={() => togglePerm(r.id, p.code)}
                          className="h-3.5 w-3.5 rounded border-slate-300 text-[#2563EB]"
                        />
                      </label>
                    ))}
                  </div>

                  <div className="flex justify-end pt-2 border-t border-slate-100">
                    <Button size="sm" onClick={() => saveRole(r)} loading={savingRole === r.id}>
                      <Save className="h-3.5 w-3.5" /> Save Role Permissions
                    </Button>
                  </div>
                </Card>
              );
            })}
          </div>

          <Card>
            <CardHeader title="System Permission Catalog" subtitle="Granular capability codes enforced by FastAPI RBAC middleware" />
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Code</th>
                    <th className="px-4 py-3">Module</th>
                    <th className="px-4 py-3">Name</th>
                    <th className="px-4 py-3">Description</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {perms.map((p) => (
                    <tr key={p.id}>
                      <td className="px-4 py-2.5 font-mono font-semibold text-[#2563EB]">{p.code}</td>
                      <td className="px-4 py-2.5 uppercase text-slate-500">{p.module}</td>
                      <td className="px-4 py-2.5 font-medium text-[#101B33]">{p.name}</td>
                      <td className="px-4 py-2.5 text-slate-600">{p.description}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}
    </AppShell>
  );
}
