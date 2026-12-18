"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Activity,
  AlertTriangle,
  Bell,
  ChevronRight,
  Clock,
  Cpu,
  Database,
  FilePlus2,
  FileSpreadsheet,
  FileText,
  FolderKanban,
  GitBranch,
  HardDrive,
  HelpCircle,
  Inbox,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  Network,
  Paperclip,
  ScrollText,
  Search,
  Settings,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  UserCheck,
  UserCircle,
  Users,
  X,
} from "lucide-react";
import { CrimeNexusLogo } from "@/components/CrimeNexusLogo";
import { LoadingState } from "@/components/ui/primitives";
import { roleDashboardPath, useAuth } from "@/context/AuthContext";
import { apiFetch } from "@/lib/api";

interface NavItem {
  label: string;
  href: string;
  icon: React.ReactNode;
}

const ROLE_MENUS: Record<string, NavItem[]> = {
  user: [
    { label: "Dashboard", href: "/user/dashboard", icon: <LayoutDashboard className="h-4 w-4" /> },
    { label: "Report a Crime", href: "/user/reports/new", icon: <FilePlus2 className="h-4 w-4" /> },
    { label: "Submit Anonymous Tip", href: "/user/tips/new", icon: <ShieldAlert className="h-4 w-4" /> },
    { label: "My Reports", href: "/user/reports", icon: <FileText className="h-4 w-4" /> },
    { label: "Notifications", href: "/user/notifications", icon: <Bell className="h-4 w-4" /> },
    { label: "Profile & Security", href: "/user/profile", icon: <UserCircle className="h-4 w-4" /> },
    { label: "Help & Support", href: "/user/help", icon: <HelpCircle className="h-4 w-4" /> },
  ],
  investigator: [
    { label: "Dashboard", href: "/investigator/dashboard", icon: <LayoutDashboard className="h-4 w-4" /> },
    { label: "Incoming Reports", href: "/investigator/reports", icon: <Inbox className="h-4 w-4" /> },
    { label: "Investigations", href: "/investigator/cases", icon: <FolderKanban className="h-4 w-4" /> },
    { label: "Evidence Management", href: "/investigator/evidence", icon: <Paperclip className="h-4 w-4" /> },
    { label: "Data Upload", href: "/investigator/uploads", icon: <FileSpreadsheet className="h-4 w-4" /> },
    { label: "AI Analysis", href: "/investigator/analysis", icon: <Cpu className="h-4 w-4" /> },
    { label: "Network Graph", href: "/investigator/network", icon: <Network className="h-4 w-4" /> },
    { label: "Timeline", href: "/investigator/timeline", icon: <Clock className="h-4 w-4" /> },
    { label: "PDF Reports", href: "/investigator/reports-pdf", icon: <FileText className="h-4 w-4" /> },
  ],
  analyst: [
    { label: "Dashboard", href: "/analyst/dashboard", icon: <LayoutDashboard className="h-4 w-4" /> },
    { label: "Assigned Cases", href: "/analyst/investigations", icon: <FolderKanban className="h-4 w-4" /> },
    { label: "Data Preprocessing", href: "/analyst/preprocessing", icon: <Database className="h-4 w-4" /> },
    { label: "Entity Extraction", href: "/analyst/entities", icon: <UserCheck className="h-4 w-4" /> },
    { label: "Relationships", href: "/analyst/relationships", icon: <GitBranch className="h-4 w-4" /> },
    { label: "Network Analysis", href: "/analyst/network-analysis", icon: <Network className="h-4 w-4" /> },
    { label: "Suspicious Patterns", href: "/analyst/patterns", icon: <AlertTriangle className="h-4 w-4" /> },
    { label: "Analysis Results", href: "/analyst/results", icon: <Sparkles className="h-4 w-4" /> },
    { label: "Submit Report", href: "/analyst/reports", icon: <FileText className="h-4 w-4" /> },
  ],
  admin: [
    { label: "Dashboard", href: "/admin/dashboard", icon: <LayoutDashboard className="h-4 w-4" /> },
    { label: "User Management", href: "/admin/users", icon: <Users className="h-4 w-4" /> },
    { label: "Roles & Access Control", href: "/admin/roles", icon: <ShieldCheck className="h-4 w-4" /> },
    { label: "Case Monitoring", href: "/admin/investigations", icon: <FolderKanban className="h-4 w-4" /> },
    { label: "Data Sources", href: "/admin/data-sources", icon: <HardDrive className="h-4 w-4" /> },
    { label: "Security Management", href: "/admin/security", icon: <Lock className="h-4 w-4" /> },
    { label: "Audit Logs", href: "/admin/audit-logs", icon: <ScrollText className="h-4 w-4" /> },
    { label: "System Health", href: "/admin/system", icon: <Activity className="h-4 w-4" /> },
    { label: "Settings & Backups", href: "/admin/settings", icon: <Settings className="h-4 w-4" /> },
  ],
};

interface NotifItem {
  id: number;
  title: string;
  message: string;
  is_read: boolean;
  link_url?: string | null;
  created_at: string;
}

export function AppShell({
  allowedRoles,
  title,
  subtitle,
  children,
}: {
  allowedRoles: Array<"user" | "investigator" | "analyst" | "admin">;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  const { user, loading, logout } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [notifs, setNotifs] = useState<NotifItem[]>([]);
  const [searchTerm, setSearchTerm] = useState("");

  useEffect(() => {
    if (loading) return;
    if (!user) {
      router.replace("/login");
      return;
    }
    if (!allowedRoles.includes(user.role)) {
      router.replace(roleDashboardPath(user.role));
    }
  }, [user, loading, allowedRoles, router]);

  useEffect(() => {
    if (!user) return;
    apiFetch<{ unread_count: number; items: NotifItem[] }>("/notifications")
      .then((res) => {
        setUnreadCount(res.unread_count);
        setNotifs(res.items.slice(0, 6));
      })
      .catch(() => {});
  }, [user, pathname]);

  const breadcrumbs = useMemo(() => {
    const parts = pathname.split("/").filter(Boolean);
    return parts.map((p, idx) => ({
      label: p.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
      href: "/" + parts.slice(0, idx + 1).join("/"),
    }));
  }, [pathname]);

  if (loading || !user || !allowedRoles.includes(user.role)) {
    return (
      <div className="min-h-screen bg-[#F5F7FB] flex items-center justify-center">
        <LoadingState label="Verifying authenticated session & role permissions..." />
      </div>
    );
  }

  const menuItems = ROLE_MENUS[user.role] || [];
  const filteredMenu = searchTerm.trim()
    ? menuItems.filter((m) => m.label.toLowerCase().includes(searchTerm.toLowerCase()))
    : menuItems;

  const markAllRead = async () => {
    try {
      await apiFetch("/notifications/read-all", { method: "POST" });
      setUnreadCount(0);
      setNotifs((prev) => prev.map((n) => ({ ...n, is_read: true })));
    } catch {
      // ignore
    }
  };

  return (
    <div className="min-h-screen bg-[#F5F7FB] flex">
      {/* Mobile Sidebar Backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-900/50 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Dark Navy Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 w-64 bg-[#101B33] text-slate-100 flex flex-col transition-transform duration-200 lg:static lg:translate-x-0 ${
          sidebarOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <CrimeNexusLogo dark showSubtitle />
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="text-slate-400 hover:text-white lg:hidden"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="px-4 py-3 border-b border-white/10 bg-[#1B2B49]/60">
          <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-blue-300">
            <Shield className="h-3.5 w-3.5" />
            <span>{user.role_display}</span>
          </div>
          <p className="mt-1 truncate text-xs text-slate-300">{user.department || user.email}</p>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {filteredMenu.map((item) => {
            const active = pathname === item.href || (item.href !== `/${user.role}/dashboard` && pathname.startsWith(item.href + "/"));
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setSidebarOpen(false)}
                className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                  active
                    ? "bg-[#2563EB] text-white shadow-sm"
                    : "text-slate-300 hover:bg-[#1B2B49] hover:text-white"
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-white/10 p-4">
          <div className="rounded-lg bg-[#1B2B49] px-3 py-2.5 text-[11px] text-slate-300">
            <span className="font-semibold text-blue-300">Synthetic Demo Mode:</span> All records are fictional academic demonstration data.
          </div>
          <button
            type="button"
            onClick={logout}
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-red-600/20 hover:border-red-400/40 hover:text-white transition-colors"
          >
            <LogOut className="h-4 w-4" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur px-4 sm:px-6 py-3">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50 lg:hidden"
              >
                <Menu className="h-4 w-4" />
              </button>
              <nav aria-label="Breadcrumb" className="hidden sm:flex items-center gap-1.5 text-xs text-slate-500">
                {breadcrumbs.map((b, i) => (
                  <React.Fragment key={b.href}>
                    {i > 0 && <ChevronRight className="h-3.5 w-3.5 text-slate-400" />}
                    <span className={i === breadcrumbs.length - 1 ? "font-semibold text-[#101B33]" : ""}>
                      {b.label}
                    </span>
                  </React.Fragment>
                ))}
              </nav>
            </div>

            <div className="flex items-center gap-3">
              {/* Quick Navigation Search */}
              <div className="relative hidden md:block">
                <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Filter workspace menu..."
                  className="w-48 rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-3 py-1.5 text-xs text-slate-700 focus:border-[#2563EB] focus:bg-white focus:outline-none"
                />
              </div>

              {/* Notifications Dropdown */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setNotifOpen((v) => !v);
                    setProfileOpen(false);
                  }}
                  aria-label="Notifications"
                  className="relative rounded-lg border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-50"
                >
                  <Bell className="h-4 w-4" />
                  {unreadCount > 0 && (
                    <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#DC2626] px-1 text-[10px] font-bold text-white">
                      {unreadCount}
                    </span>
                  )}
                </button>
                {notifOpen && (
                  <div className="absolute right-0 mt-2 w-80 rounded-xl border border-slate-200 bg-white shadow-xl z-50">
                    <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
                      <span className="text-xs font-semibold text-[#101B33]">Notifications</span>
                      <button
                        type="button"
                        onClick={markAllRead}
                        className="text-[11px] font-medium text-[#2563EB] hover:underline"
                      >
                        Mark all read
                      </button>
                    </div>
                    <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
                      {notifs.length === 0 ? (
                        <p className="px-4 py-6 text-center text-xs text-slate-500">No notifications yet.</p>
                      ) : (
                        notifs.map((n) => (
                          <div key={n.id} className={`px-4 py-3 text-xs ${n.is_read ? "bg-white" : "bg-blue-50/50"}`}>
                            <p className="font-semibold text-[#101B33]">{n.title}</p>
                            <p className="mt-0.5 text-slate-600">{n.message}</p>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Profile Menu */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setProfileOpen((v) => !v);
                    setNotifOpen(false);
                  }}
                  className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-left hover:bg-slate-50"
                >
                  <div className="flex h-7 w-7 items-center justify-center rounded-full bg-[#1B2B49] text-xs font-bold text-white">
                    {user.full_name.charAt(0).toUpperCase()}
                  </div>
                  <div className="hidden sm:block">
                    <p className="text-xs font-semibold text-[#101B33] leading-none">{user.full_name}</p>
                    <p className="text-[10px] text-slate-500 mt-0.5">{user.role.toUpperCase()}</p>
                  </div>
                </button>
                {profileOpen && (
                  <div className="absolute right-0 mt-2 w-56 rounded-xl border border-slate-200 bg-white p-2 shadow-xl z-50 text-xs">
                    <div className="border-b border-slate-100 px-3 py-2">
                      <p className="font-semibold text-[#101B33]">{user.full_name}</p>
                      <p className="text-slate-500 truncate">{user.email}</p>
                    </div>
                    {user.role === "user" && (
                      <Link
                        href="/user/profile"
                        onClick={() => setProfileOpen(false)}
                        className="mt-1 flex items-center gap-2 rounded-lg px-3 py-2 text-slate-700 hover:bg-slate-100"
                      >
                        <UserCircle className="h-4 w-4" />
                        <span>Profile & Password</span>
                      </Link>
                    )}
                    <button
                      type="button"
                      onClick={logout}
                      className="mt-1 flex w-full items-center gap-2 rounded-lg px-3 py-2 text-red-600 hover:bg-red-50"
                    >
                      <LogOut className="h-4 w-4" />
                      <span>Sign Out</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </header>

        {/* Page Header & Main Body */}
        <main className="flex-1 px-4 sm:px-6 py-6 max-w-[1440px] w-full mx-auto">
          <div className="mb-6">
            <h1 className="text-xl sm:text-2xl font-bold text-[#101B33] tracking-tight">{title}</h1>
            {subtitle && <p className="mt-1 text-sm text-slate-600">{subtitle}</p>}
          </div>
          {children}
        </main>
      </div>
    </div>
  );
}
