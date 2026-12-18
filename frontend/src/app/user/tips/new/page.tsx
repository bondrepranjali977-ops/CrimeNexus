"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { ShieldAlert, Send, Upload } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Alert, Button, Card, CardHeader } from "@/components/ui/primitives";
import { apiFetch } from "@/lib/api";

const tipSchema = z.object({
  title: z.string().min(4, "Tip title must be at least 4 characters."),
  crime_category: z.string().min(2, "Select a category."),
  incident_date: z.string().min(1, "Date is required."),
  incident_time: z.string().optional(),
  location: z.string().min(2, "Location is required."),
  description: z.string().min(10, "Please describe the tip details (min 10 chars)."),
  people_involved: z.string().optional(),
  supporting_info: z.string().optional(),
});

type TipForm = z.infer<typeof tipSchema>;

export default function SubmitAnonymousTipPage() {
  const router = useRouter();
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<TipForm>({
    resolver: zodResolver(tipSchema),
    defaultValues: { crime_category: "Cyber & Telecom Fraud" },
  });

  const onSubmit = async (values: TipForm) => {
    setError(null);
    try {
      const created = await apiFetch<{ id: number }>("/citizen/reports", {
        method: "POST",
        body: JSON.stringify({
          ...values,
          is_anonymous: true,
        }),
      });

      for (const file of files) {
        const fd = new FormData();
        fd.append("file", file);
        fd.append("description", "Anonymous tip supporting attachment");
        await apiFetch(`/citizen/reports/${created.id}/evidence`, {
          method: "POST",
          body: fd,
        });
      }

      router.push(`/user/reports/${created.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to submit anonymous tip.");
    }
  };

  return (
    <AppShell
      allowedRoles={["user"]}
      title="Submit Anonymous Tip"
      subtitle="Share actionable crime intelligence confidentially. Your name and contact details are masked from investigators."
    >
      <div className="max-w-3xl space-y-5">
        <Alert
          type="info"
          message="Privacy Protection Active: Investigators see this submission as 'Anonymous Citizen' with no contact details exposed, while you can still track status updates in My Reports."
        />

        <Card>
          <CardHeader
            title="Anonymous Intelligence Tip Form"
            subtitle="Assigned a TIP-YYYY-NNNN reference number upon submission"
            action={
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 border border-amber-200 px-2.5 py-1 text-[11px] font-semibold text-amber-800">
                <ShieldAlert className="h-3.5 w-3.5" /> Identity Masked
              </span>
            }
          />
          <form onSubmit={handleSubmit(onSubmit)} className="p-6 space-y-4">
            {error && <Alert type="error" message={error} onClose={() => setError(null)} />}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold uppercase text-slate-600">Tip Summary Title *</label>
                <input
                  type="text"
                  placeholder="e.g., Suspected Mule SIM Distribution Hub"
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
                <label className="block text-xs font-semibold uppercase text-slate-600">Observed Location *</label>
                <input
                  type="text"
                  placeholder="Area, landmark, or city"
                  {...register("location")}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#2563EB] focus:outline-none"
                />
                {errors.location && <p className="mt-1 text-xs text-[#DC2626]">{errors.location.message}</p>}
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600">Observed Date *</label>
                <input
                  type="date"
                  {...register("incident_date")}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#2563EB] focus:outline-none"
                />
                {errors.incident_date && <p className="mt-1 text-xs text-[#DC2626]">{errors.incident_date.message}</p>}
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase text-slate-600">Observed Time (Optional)</label>
                <input
                  type="time"
                  {...register("incident_time")}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#2563EB] focus:outline-none"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold uppercase text-slate-600">Tip Details *</label>
                <textarea
                  rows={4}
                  placeholder="Describe suspicious activity, phone numbers, social handles, or account references without including your own personal details..."
                  {...register("description")}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#2563EB] focus:outline-none"
                />
                {errors.description && <p className="mt-1 text-xs text-[#DC2626]">{errors.description.message}</p>}
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold uppercase text-slate-600">Suspected Persons / Aliases (Optional)</label>
                <input
                  type="text"
                  placeholder="Known names, nicknames, or handles"
                  {...register("people_involved")}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#2563EB] focus:outline-none"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold uppercase text-slate-600">Additional Context (Optional)</label>
                <textarea
                  rows={2}
                  placeholder="Any helpful context or identifiers..."
                  {...register("supporting_info")}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#2563EB] focus:outline-none"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold uppercase text-slate-600">Supporting Evidence (Optional)</label>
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
                  <p className="mt-1 text-xs text-slate-600">Selected: {files.map((f) => f.name).join(", ")}</p>
                )}
              </div>
            </div>

            <div className="flex justify-end gap-3 pt-2">
              <Button type="button" variant="outline" onClick={() => router.back()}>
                Cancel
              </Button>
              <Button type="submit" loading={isSubmitting}>
                <Send className="h-4 w-4" /> Submit Anonymous Tip
              </Button>
            </div>
          </form>
        </Card>
      </div>
    </AppShell>
  );
}
