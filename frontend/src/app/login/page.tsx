"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { ChevronDown, ChevronUp, Eye, EyeOff, Lock, Mail, ShieldAlert } from "lucide-react";
import { CrimeNexusLogo } from "@/components/CrimeNexusLogo";
import { Alert, Button, Card } from "@/components/ui/primitives";
import { AuthUser, roleDashboardPath, useAuth } from "@/context/AuthContext";
import { apiFetch } from "@/lib/api";

const loginSchema = z.object({
  email: z.string().email("Please enter a valid email address."),
  password: z.string().min(1, "Password is required."),
  remember_me: z.boolean().optional(),
});

type LoginFormValues = z.infer<typeof loginSchema>;

const DEMO_ACCOUNTS = [
  { role: "Citizen User", email: "user@crimenexus.demo", pass: "Demo@12345" },
  { role: "Investigator", email: "investigator@crimenexus.demo", pass: "Demo@12345" },
  { role: "Analyst", email: "analyst@crimenexus.demo", pass: "Demo@12345" },
  { role: "Admin", email: "admin@crimenexus.demo", pass: "Demo@12345" },
];

export default function LoginPage() {
  const { user, setUser, loading } = useAuth();
  const router = useRouter();
  const [showPassword, setShowPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [demoOpen, setDemoOpen] = useState(false);

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "", remember_me: false },
  });

  useEffect(() => {
    if (!loading && user) {
      router.replace(roleDashboardPath(user.role));
    }
  }, [user, loading, router]);

  const onSubmit = async (values: LoginFormValues) => {
    setErrorMsg(null);
    try {
      const res = await apiFetch<{ user: AuthUser; redirect_to: string }>("/auth/login", {
        method: "POST",
        body: JSON.stringify({
          email: values.email,
          password: values.password,
          remember_me: Boolean(values.remember_me),
        }),
      });
      setUser(res.user);
      router.push(res.redirect_to || roleDashboardPath(res.user.role));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Authentication failed.");
    }
  };

  const fillDemo = (email: string, pass: string) => {
    setValue("email", email, { shouldValidate: true });
    setValue("password", pass, { shouldValidate: true });
    setErrorMsg(null);
  };

  return (
    <div className="min-h-screen bg-[#F5F7FB] flex flex-col justify-center items-center px-4 py-10">
      <div className="w-full max-w-md space-y-5">
        <div className="flex flex-col items-center text-center">
          <CrimeNexusLogo showSubtitle />
          <h1 className="mt-4 text-xl font-bold text-[#101B33]">
            AI-Powered Criminal Network Analysis System
          </h1>
          <p className="mt-1 text-xs text-slate-500">
            Authorized Investigation &amp; Intelligence Workspace
          </p>
        </div>

        <Card className="p-6 sm:p-7">
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            {errorMsg && <Alert type="error" message={errorMsg} onClose={() => setErrorMsg(null)} />}

            <div>
              <label htmlFor="email" className="block text-xs font-semibold uppercase tracking-wide text-slate-600">
                Email Address
              </label>
              <div className="relative mt-1.5">
                <Mail className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  id="email"
                  type="email"
                  autoComplete="email"
                  placeholder="name@crimenexus.demo"
                  {...register("email")}
                  className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-sm text-[#1E293B] focus:border-[#2563EB] focus:outline-none"
                />
              </div>
              {errors.email && <p className="mt-1 text-xs text-[#DC2626]">{errors.email.message}</p>}
            </div>

            <div>
              <label htmlFor="password" className="block text-xs font-semibold uppercase tracking-wide text-slate-600">
                Password
              </label>
              <div className="relative mt-1.5">
                <Lock className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  placeholder="Enter your password"
                  {...register("password")}
                  className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-10 py-2 text-sm text-[#1E293B] focus:border-[#2563EB] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((s) => !s)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              {errors.password && <p className="mt-1 text-xs text-[#DC2626]">{errors.password.message}</p>}
            </div>

            <div className="flex items-center justify-between text-xs">
              <label className="inline-flex items-center gap-2 text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  {...register("remember_me")}
                  className="h-4 w-4 rounded border-slate-300 text-[#2563EB]"
                />
                <span>Remember session (7 days)</span>
              </label>
              <Link href="/forgot-password" className="font-medium text-[#2563EB] hover:underline">
                Forgot password?
              </Link>
            </div>

            <Button type="submit" loading={isSubmitting} className="w-full" size="lg">
              Sign In to CrimeNexus
            </Button>

            <div className="text-center text-xs text-slate-600 pt-1">
              Citizen reporter?{" "}
              <Link href="/register" className="font-semibold text-[#2563EB] hover:underline">
                Create a Citizen Account
              </Link>
            </div>
          </form>

          {/* Development-only Collapsible Demo Credentials Panel */}
          <div className="mt-5 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={() => setDemoOpen((o) => !o)}
              className="flex w-full items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-xs font-semibold text-[#1B2B49] hover:bg-slate-100"
            >
              <span className="inline-flex items-center gap-2">
                <ShieldAlert className="h-3.5 w-3.5 text-[#D97706]" />
                Demo Credentials (Development Only)
              </span>
              {demoOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </button>

            {demoOpen && (
              <div className="mt-2.5 space-y-2 rounded-lg border border-amber-200 bg-amber-50/50 p-3 text-xs">
                <p className="text-[11px] text-amber-800">
                  Synthetic academic demonstration accounts. Role is always verified server-side from the database.
                </p>
                <div className="space-y-1.5">
                  {DEMO_ACCOUNTS.map((acc) => (
                    <div
                      key={acc.email}
                      className="flex items-center justify-between rounded-md border border-slate-200 bg-white px-2.5 py-1.5"
                    >
                      <div>
                        <span className="font-semibold text-[#101B33]">{acc.role}:</span>{" "}
                        <span className="font-mono text-[11px] text-slate-600">{acc.email}</span>
                        <span className="ml-1.5 text-[10px] text-slate-400">({acc.pass})</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => fillDemo(acc.email, acc.pass)}
                        className="rounded bg-[#2563EB] px-2 py-0.5 text-[11px] font-medium text-white hover:bg-blue-700"
                      >
                        Fill
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </Card>

        <p className="text-center text-[11px] text-slate-500">
          CrimeNexus Academic Prototype · Synthetic Investigation Data Only · Protected by HTTP-Only JWT &amp; RBAC
        </p>
      </div>
    </div>
  );
}
