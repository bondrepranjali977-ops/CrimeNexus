import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatDateTime(val?: string | null): string {
  if (!val) return "—";
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return val;
  return d.toLocaleString("en-IN", {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes < 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let i = 0;
  let val = bytes;
  while (val >= 1024 && i < units.length - 1) {
    val /= 1024;
    i++;
  }
  return `${val.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

export function statusBadgeVariant(status: string): "success" | "warning" | "danger" | "info" | "neutral" {
  const s = (status || "").toLowerCase();
  if (["completed", "verified", "accepted_for_investigation", "healthy", "connected", "submitted_to_investigator", "merged", "confirmed_for_followup"].includes(s)) {
    return "success";
  }
  if (["rejected", "failed", "critical", "high", "denied", "failure"].includes(s)) {
    return "danger";
  }
  if (["pending", "pending_review", "under_review", "under_analysis", "additional_info_required", "medium", "queued", "preprocessing", "extracting_entities", "computing_graph", "detecting_patterns"].includes(s)) {
    return "warning";
  }
  if (["active", "open", "submitted", "validated", "preprocessed"].includes(s)) {
    return "info";
  }
  return "neutral";
}
