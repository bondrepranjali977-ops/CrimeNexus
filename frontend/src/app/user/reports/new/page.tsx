"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Send, Upload } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Alert, Button, Card, CardHeader } from "@/components/ui/primitives";
import { apiFetch } from "@/lib/api";

const reportSchema = z.object({
  title: z.string().min(4, "Report title must be at least 4 characters."),
  crime_category: z.string().min(2, "Select a crime category."),
  incident_date: z.string().min(1, "Incident date is required."),
  incident_time: z.string().optional(),
  location: z.string().min(2, "Location is required."),
  description: z.string().min(10, "Please provide a detailed description (min 10 chars)."),
  people_involved: z.string().optional(),
  supporting_info: z.string().optional(),
  contact_info: z.string().optional(),
});

type ReportForm = z.infer<typeof reportSchema>;

export default function NewReportPage() {
  const router = useRouter();
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ReportForm>({
    resolver: zodResolver(reportSchema),
    defaultValues: { crime_category: "Cyber & Telecom Fraud" },
  });

  const onSubmit = async (values: ReportForm) => {
    setError(null);
    try {
      const created = await apiFetch<{ id: number }>("/citizen/reports", {
        method: "POST",
        body: JSON.stringify(values),
      });

      for (const file of files) {
        const fd = new FormData();
        fd.append("file", file);
        fd.append("description", "Initial citizen report evidence");
        await apiFetch(`/citizen/reports/${created.id}/evidence`, {
          method: "POST",
          body: fd,
        });
      }

      router.push(`/user/reports/${created.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to submit report.");
    }
  };

  return (
    <AppShell
      allowedRoles={["user"]}
      title="Report a Crime"
      subtitle="Provide accurate incident details and optional supporting evidence files (PNG, JPG, PDF, CSV, TXT, DOCX up to 15 MB)."
    >
      <Card className="max-w-3xl">
        <CardHeader title="Incident Submission Form" subtitle="All fields are stored securely in the CrimeNexus database." />
        <form onSubmit={handleSubmit(onSubmit)} className="p-6 space-y-4">
          {error && <Alert type="error" message={error} onClose={() => setError(null)} />}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold uppercase text-slate-600">Report Title *</label>
              <input
                type="text"
                placeholder="e.g., Suspicious Synthetic Wire Transfer Demand"
                {...register("title")}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#2563EB] focus:outline-none"
              />
              {errors.title && <p className="mt-1 text-xs text-[#DC2626]">{errors.title.message}</p>}
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase text-slate-600">Crime Category *</label>
              <select
                {...register("crime_category")}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-[#2563EB] focus:outline-none"
              >
                <option value="Cyber & Telecom Fraud">Cyber &amp; Telecom Fraud</option>
                <option value="Organized Financial Fraud">Organized Financial Fraud</option>
                <option value="Corporate Procurement Fraud">Corporate Procurement Fraud</option>
                <option value="Supply Chain Theft">Supply Chain Theft</option>
                <option value="Identity Impersonation">Identity Impersonation</option>
                <option value="Other Incident">Other Incident</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase text-slate-600">Incident Location *</label>
              <input
                type="text"
                placeholder="City, area, or facility"
                {...register("location")}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#2563EB] focus:outline-none"
              />
              {errors.location && <p className="mt-1 text-xs text-[#DC2626]">{errors.location.message}</p>}
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase text-slate-600">Incident Date *</label>
              <input
                type="date"
                {...register("incident_date")}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#2563EB] focus:outline-none"
              />
              {errors.incident_date && <p className="mt-1 text-xs text-[#DC2626]">{errors.incident_date.message}</p>}
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase text-slate-600">Incident Time (if known)</label>
              <input
                type="time"
                {...register("incident_time")}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#2563EB] focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold uppercase text-slate-600">Detailed Description *</label>
              <textarea
                rows={4}
                placeholder="Describe what occurred, identifiers, phone numbers, account references, or sequences..."
                {...register("description")}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#2563EB] focus:outline-none"
              />
              {errors.description && <p className="mt-1 text-xs text-[#DC2626]">{errors.description.message}</p>}
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase text-slate-600">People Involved (if known)</label>
              <input
                type="text"
                placeholder="Names or aliases"
                {...register("people_involved")}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#2563EB] focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase text-slate-600">Optional Contact Information</label>
              <input
                type="text"
                placeholder="Phone or preferred contact"
                {...register("contact_info")}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#2563EB] focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold uppercase text-slate-600">Supporting Information</label>
              <textarea
                rows={2}
                placeholder="Reference IDs, call logs summary, or other helpful context..."
                {...register("supporting_info")}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#2563EB] focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold uppercase text-slate-600">Evidence Attachments</label>
              <div className="mt-1 flex items-center gap-3 rounded-lg border border-dashed border-slate-300 bg-slate-50 p-4">
                <Upload className="h-5 w-5 text-slate-400" />
                <input
                  type="file"
                  multiple
                  accept=".png,.jpg,.jpeg,.webp,.pdf,.txt,.csv,.doc,.docx"
                  onChange={(e) => setFiles(Array.from(e.target.files || []))}
                  className="text-xs text-slate-600"
                />
              </div>
              {files.length > 0 && (
                <p className="mt-1 text-xs text-slate-600">
                  Selected: {files.map((f) => f.name).join(", ")}
                </p>
              )}
            </div>
          </div>

          <div className="flex justify-end gap-3 pt-2">
            <Button type="button" variant="outline" onClick={() => router.back()}>
              Cancel
            </Button>
            <Button type="submit" loading={isSubmitting}>
              <Send className="h-4 w-4" /> Submit Crime Report
            </Button>
          </div>
        </form>
      </Card>
    </AppShell>
  );
}
