"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Lock, Mail, Phone, User, UserPlus } from "lucide-react";
import { CrimeNexusLogo } from "@/components/CrimeNexusLogo";
import { Alert, Button, Card } from "@/components/ui/primitives";
import { AuthUser, roleDashboardPath, useAuth } from "@/context/AuthContext";
import { apiFetch } from "@/lib/api";

const registerSchema = z
  .object({
    full_name: z.string().min(2, "Full name must be at least 2 characters."),
    email: z.string().email("Please enter a valid email address."),
    phone: z.string().max(32).optional(),
    password: z.string().min(8, "Password must be at least 8 characters."),
    confirm_password: z.string().min(8, "Please confirm your password."),
  })
  .refine((v) => v.password === v.confirm_password, {
    message: "Passwords do not match.",
    path: ["confirm_password"],
  });

type RegisterFormValues = z.infer<typeof registerSchema>;

export default function RegisterPage() {
  const { user, setUser, loading } = useAuth();
  const router = useRouter();
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<RegisterFormValues>({
    resolver: zodResolver(registerSchema),
  });

  useEffect(() => {
    if (!loading && user) {
      router.replace(roleDashboardPath(user.role));
    }
  }, [user, loading, router]);

  const onSubmit = async (values: RegisterFormValues) => {
    setErrorMsg(null);
    try {
      const res = await apiFetch<{ user: AuthUser; redirect_to: string }>("/auth/register", {
        method: "POST",
        body: JSON.stringify({
          full_name: values.full_name,
          email: values.email,
          phone: values.phone || undefined,
          password: values.password,
        }),
      });
      setUser(res.user);
      router.push(res.redirect_to || "/user/dashboard");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Registration failed.");
    }
  };

  return (
    <div className="min-h-screen bg-[#F5F7FB] flex flex-col justify-center items-center px-4 py-10">
      <div className="w-full max-w-md space-y-5">
        <div className="flex flex-col items-center text-center">
          <CrimeNexusLogo showSubtitle />
          <h1 className="mt-4 text-xl font-bold text-[#101B33]">Citizen Portal Registration</h1>
          <p className="mt-1 text-xs text-slate-500">
            Create a citizen account to submit reports, anonymous tips, and track investigation updates.
          </p>
        </div>

        <Card className="p-6 sm:p-7">
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            {errorMsg && <Alert type="error" message={errorMsg} onClose={() => setErrorMsg(null)} />}

            <div>
              <label htmlFor="full_name" className="block text-xs font-semibold uppercase tracking-wide text-slate-600">
                Full Name *
              </label>
              <div className="relative mt-1.5">
                <User className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  id="full_name"
                  type="text"
                  placeholder="Enter your full name"
                  {...register("full_name")}
                  className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-sm text-[#1E293B] focus:border-[#2563EB] focus:outline-none"
                />
              </div>
              {errors.full_name && <p className="mt-1 text-xs text-[#DC2626]">{errors.full_name.message}</p>}
            </div>

            <div>
              <label htmlFor="email" className="block text-xs font-semibold uppercase tracking-wide text-slate-600">
                Email Address *
              </label>
              <div className="relative mt-1.5">
                <Mail className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  id="email"
                  type="email"
                  placeholder="you@example.com"
                  {...register("email")}
                  className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-sm text-[#1E293B] focus:border-[#2563EB] focus:outline-none"
                />
              </div>
              {errors.email && <p className="mt-1 text-xs text-[#DC2626]">{errors.email.message}</p>}
            </div>

            <div>
              <label htmlFor="phone" className="block text-xs font-semibold uppercase tracking-wide text-slate-600">
                Phone Number (Optional)
              </label>
              <div className="relative mt-1.5">
                <Phone className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  id="phone"
                  type="text"
                  placeholder="+91-98XXXXXXXX"
                  {...register("phone")}
                  className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-sm text-[#1E293B] focus:border-[#2563EB] focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label htmlFor="password" className="block text-xs font-semibold uppercase tracking-wide text-slate-600">
                Password *
              </label>
              <div className="relative mt-1.5">
                <Lock className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  id="password"
                  type="password"
                  placeholder="Minimum 8 characters"
                  {...register("password")}
                  className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-sm text-[#1E293B] focus:border-[#2563EB] focus:outline-none"
                />
              </div>
              {errors.password && <p className="mt-1 text-xs text-[#DC2626]">{errors.password.message}</p>}
            </div>

            <div>
              <label htmlFor="confirm_password" className="block text-xs font-semibold uppercase tracking-wide text-slate-600">
                Confirm Password *
              </label>
              <div className="relative mt-1.5">
                <Lock className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  id="confirm_password"
                  type="password"
                  placeholder="Re-enter password"
                  {...register("confirm_password")}
                  className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-sm text-[#1E293B] focus:border-[#2563EB] focus:outline-none"
                />
              </div>
              {errors.confirm_password && (
                <p className="mt-1 text-xs text-[#DC2626]">{errors.confirm_password.message}</p>
              )}
            </div>

            <Button type="submit" loading={isSubmitting} className="w-full" size="lg">
              <UserPlus className="h-4 w-4" /> Register Citizen Account
            </Button>

            <div className="text-center text-xs text-slate-600 pt-1">
              Already have an account?{" "}
              <Link href="/login" className="font-semibold text-[#2563EB] hover:underline">
                Sign In
              </Link>
            </div>
          </form>
        </Card>
      </div>
    </div>
  );
}
