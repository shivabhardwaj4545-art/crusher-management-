"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { HardHat, KeyRound, Lock, Scale, User, Zap } from "lucide-react";
import { CrusherLogo } from "@/components/CrusherLogo";
import { apiFetch } from "@/lib/api";

const loginSchema = z.object({
  loginId: z.string().min(2, "Enter your Login ID or Email"),
  password: z.string().min(6, "Password must be at least 6 characters"),
  mfaCode: z
    .string()
    .regex(/^\d{6}$/, "MFA code must be 6 digits")
    .optional()
    .or(z.literal("")),
});

type LoginFormValues = z.infer<typeof loginSchema>;

export default function LoginPage() {
  const router = useRouter();
  const [mfaRequired, setMfaRequired] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
  });

  const onSubmit = async (values: LoginFormValues) => {
    setErrorMsg(null);
    try {
      const res = await apiFetch<{
        mfaRequired: boolean;
        user?: { isSiteEmployee?: boolean; roles?: string[] };
      }>("/api/v1/auth/login", {
        method: "POST",
        body: JSON.stringify({
          email: values.loginId.trim(),
          password: values.password,
          mfaCode: values.mfaCode || undefined,
        }),
      });

      if (res.mfaRequired) {
        setMfaRequired(true);
        return;
      }

      const roles = res.user?.roles ?? [];
      if (res.user?.isSiteEmployee) {
        router.push("/site");
      } else if (
        roles.some((r) => ["OWNER", "ADMIN", "VIEWER"].includes(r))
      ) {
        router.push("/dashboard");
      } else {
        router.push("/crusher");
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Invalid login ID or password");
    }
  };

  return (
    <div className="grid min-h-screen w-full lg:grid-cols-2">
      {/* Left Partition: Clean 3-Department Summary (Desktop only) */}
      <div className="hidden flex-col justify-between bg-gradient-to-br from-[#073D54] via-[#0F7097] to-[#135D7C] p-12 text-white lg:flex">
        <div className="flex items-center gap-3.5">
          <div className="flex h-12 w-12 items-center justify-center rounded-full border-2 border-[#F58E26] bg-white p-0.5 shadow-md">
            <CrusherLogo className="h-full w-full" />
          </div>
          <div>
            <p className="text-lg font-bold tracking-tight text-white">
              JB Crusher ERP
            </p>
            <p className="text-xs font-medium text-[#FFD09B]">
              Jadumoni Stone Crusher • Powered by aiKODX
            </p>
          </div>
        </div>

        <div className="max-w-lg space-y-6">
          <h2 className="text-4xl leading-tight font-bold tracking-tight text-white">
            Smart Crusher Operations, GST Billing &amp; Customer Ledgers.
          </h2>
          <p className="text-sm leading-relaxed text-sky-100/90">
            Manage quarry sourcing, crusher production, printed dispatch slips,
            customer-wise GST ledgers, diesel tanks, and staff attendance in one
            unified portal.
          </p>

          <div className="grid grid-cols-3 gap-3 pt-2">
            <div className="rounded-xl border border-white/15 bg-white/10 p-3.5">
              <HardHat className="mb-2 h-4 w-4 text-[#F58E26]" />
              <p className="text-xs font-semibold text-white">Sourcing &amp; Stock</p>
              <p className="text-[11px] text-sky-100/80">Boulders &amp; yard balance</p>
            </div>
            <div className="rounded-xl border border-white/15 bg-white/10 p-3.5">
              <Zap className="mb-2 h-4 w-4 text-[#F58E26]" />
              <p className="text-xs font-semibold text-white">Slips &amp; GST</p>
              <p className="text-[11px] text-sky-100/80">Dispatch, cash &amp; udhari</p>
            </div>
            <div className="rounded-xl border border-white/15 bg-white/10 p-3.5">
              <Scale className="mb-2 h-4 w-4 text-[#F58E26]" />
              <p className="text-xs font-semibold text-white">Plant Control</p>
              <p className="text-[11px] text-sky-100/80">Production, fuel &amp; HR</p>
            </div>
          </div>
        </div>

        <p className="text-xs text-sky-200/80">
          Secure Role-Based Access · Department Isolated Staff Portals
        </p>
      </div>

      {/* Right Partition: Simple Login Card */}
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-5 sm:p-12">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
          <div className="mb-6 flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-full border border-[#0F7097]/30 bg-white p-0.5 shadow-xs">
              <CrusherLogo className="h-full w-full" />
            </div>
            <div>
              <h1 className="text-lg font-bold tracking-tight text-slate-900">
                Sign In
              </h1>
              <p className="text-xs text-slate-500">
                JB Crusher Admin &amp; Department Portal
              </p>
            </div>
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-700"
            >
              {errorMsg}
            </div>
          )}

          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">
                Login ID or Email
              </label>
              <div className="relative">
                <User className="pointer-events-none absolute top-3 left-3 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  autoComplete="username"
                  placeholder="e.g. civil.emp1 or owner@aikodx.local"
                  {...register("loginId")}
                  className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white py-2.5 pr-3 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F7097] focus:outline-none"
                />
              </div>
              {errors.loginId && (
                <p className="mt-1 text-xs text-rose-600">
                  {errors.loginId.message}
                </p>
              )}
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">
                Password
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute top-3 left-3 h-4 w-4 text-slate-400" />
                <input
                  type="password"
                  autoComplete="current-password"
                  placeholder="••••••••"
                  {...register("password")}
                  className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white py-2.5 pr-3 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0F7097] focus:outline-none"
                />
              </div>
              {errors.password && (
                <p className="mt-1 text-xs text-rose-600">
                  {errors.password.message}
                </p>
              )}
            </div>

            {mfaRequired && (
              <div>
                <label className="mb-1.5 block text-xs font-medium text-teal-700">
                  Authenticator Code
                </label>
                <div className="relative">
                  <KeyRound className="pointer-events-none absolute top-3 left-3 h-4 w-4 text-teal-600" />
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    placeholder="123456"
                    {...register("mfaCode")}
                    className="min-h-[44px] w-full rounded-lg border border-teal-400 bg-teal-50/40 py-2.5 pr-3 pl-9 font-mono text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                  />
                </div>
                {errors.mfaCode && (
                  <p className="mt-1 text-xs text-rose-600">
                    {errors.mfaCode.message}
                  </p>
                )}
              </div>
            )}

            <button
              type="submit"
              disabled={isSubmitting}
              className="min-h-[44px] w-full rounded-xl bg-[#0F7097] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#0B5675] disabled:opacity-50"
            >
              {isSubmitting ? "Signing in..." : "Sign In"}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
