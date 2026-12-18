"use client";

import React, { useState } from "react";
import { AppShell } from "@/components/AppShell";
import { Alert, Button, Card, CardHeader } from "@/components/ui/primitives";
import { AuthUser, useAuth } from "@/context/AuthContext";
import { apiFetch } from "@/lib/api";

export default function UserProfilePage() {
  const { user, setUser } = useAuth();
  const [fullName, setFullName] = useState(user?.full_name || "");
  const [phone, setPhone] = useState(user?.phone || "");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMsg(null);
    setErr(null);
    try {
      const updated = await apiFetch<AuthUser>("/auth/profile", {
        method: "PUT",
        body: JSON.stringify({ full_name: fullName, phone }),
      });
      setUser(updated);
      setMsg("Profile updated successfully.");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to update profile.");
    } finally {
      setSaving(false);
    }
  };

  const updatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMsg(null);
    setErr(null);
    try {
      await apiFetch("/auth/change-password", {
        method: "POST",
        body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }),
      });
      setCurrentPassword("");
      setNewPassword("");
      setMsg("Password changed successfully.");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to change password.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <AppShell allowedRoles={["user"]} title="Profile & Security" subtitle="Manage your contact information and password.">
      <div className="max-w-2xl space-y-6">
        {msg && <Alert type="success" message={msg} onClose={() => setMsg(null)} />}
        {err && <Alert type="error" message={err} onClose={() => setErr(null)} />}

        <Card>
          <CardHeader title="Account Information" subtitle="Role permissions are managed server-side." />
          <form onSubmit={saveProfile} className="p-5 space-y-4">
            <div>
              <label className="block text-xs font-semibold uppercase text-slate-500">Email</label>
              <input disabled value={user?.email || ""} className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-500" />
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase text-slate-500">Full Name</label>
              <input value={fullName} onChange={(e) => setFullName(e.target.value)} required className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase text-slate-500">Phone</label>
              <input value={phone} onChange={(e) => setPhone(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <Button type="submit" loading={saving}>Save Profile</Button>
          </form>
        </Card>

        <Card>
          <CardHeader title="Change Password" subtitle="Requires current password verification" />
          <form onSubmit={updatePassword} className="p-5 space-y-4">
            <div>
              <label className="block text-xs font-semibold uppercase text-slate-500">Current Password</label>
              <input type="password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} required className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase text-slate-500">New Password (min 8 characters)</label>
              <input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} minLength={8} required className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <Button type="submit" variant="secondary" loading={saving}>Update Password</Button>
          </form>
        </Card>
      </div>
    </AppShell>
  );
}
