"use client";

import React, { useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { HardHat, KeyRound, Lock, Mail, Scale, Zap } from "lucide-react";
import { CrusherLogo } from "@/components/CrusherLogo";
import { LivePulseDot, MotionCard, RippleButton } from "@/motion";
import { apiFetch } from "@/lib/api";

const PondRipple = dynamic(
  () => import("@/motion/effects/PondRipple").then((m) => m.PondRipple),
  { ssr: false }
);

const PhotoTrail = dynamic(
  () => import("@/motion/effects/PhotoTrail").then((m) => m.PhotoTrail),
  { ssr: false }
);

const loginSchema = z.object({
  email: z.string().email("Enter a valid email address"),
  password: z.string().min(8, "Password must be at least 8 characters"),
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
      const res = await apiFetch<{ mfaRequired: boolean }>(
        "/api/v1/auth/login",
        {
          method: "POST",
          body: JSON.stringify({
            email: values.email,
            password: values.password,
            mfaCode: values.mfaCode || undefined,
          }),
        }
      );

      if (res.mfaRequired) {
        setMfaRequired(true);
        return;
      }

      router.push("/dashboard");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Sign in failed");
    }
  };

  return (
    <div className="grid min-h-screen w-full lg:grid-cols-2">
      {/* Left Partition: Full-Height Teal Interactive Showcase */}
      <div className="relative hidden overflow-hidden bg-gradient-to-br from-[#042F2E] via-[#0F766E] to-[#115E59] text-white lg:block">
        <PondRipple rippleColor="94, 234, 212" className="h-full min-h-screen">
          <PhotoTrail className="flex h-full min-h-screen flex-col justify-between p-12">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-white/15 text-teal-200 backdrop-blur">
                <CrusherLogo className="h-7 w-7" />
              </div>
              <div>
                <p className="text-lg font-bold tracking-tight text-white">
                  aiKODX Crusher
                </p>
                <p className="text-xs text-teal-200">
                  Stone Crusher · Civil · Electrical ERP
                </p>
              </div>
            </div>

            <div className="max-w-lg space-y-6">
              <div className="inline-flex items-center gap-2 rounded-full border border-teal-300/30 bg-white/10 px-3.5 py-1 text-xs font-medium text-teal-100 backdrop-blur">
                <LivePulseDot active={true} />
                Move cursor for Photo Trail · Click for Pond Ripple
              </div>

              <h2 className="text-4xl leading-tight font-bold tracking-tight text-white">
                Centralized Operations for Crusher Plants & Infra Sites.
              </h2>

              <p className="text-sm leading-relaxed text-teal-100/90">
                Real-time weighbridge dispatch, atomic inventory ledgers,
                inter-department transfers, Civil & Electrical BOQ/DPR, and
                configurable billing in one secure platform.
              </p>

              <div className="grid grid-cols-3 gap-3 pt-2">
                <div className="rounded-xl border border-white/15 bg-white/10 p-3.5 backdrop-blur">
                  <Scale className="mb-2 h-4 w-4 text-teal-200" />
                  <p className="text-xs font-semibold text-white">Weighbridge</p>
                  <p className="text-[11px] text-teal-100/80">Tare & net dispatch</p>
                </div>
                <div className="rounded-xl border border-white/15 bg-white/10 p-3.5 backdrop-blur">
                  <HardHat className="mb-2 h-4 w-4 text-teal-200" />
                  <p className="text-xs font-semibold text-white">Civil BOQ</p>
                  <p className="text-[11px] text-teal-100/80">Mobile site DPRs</p>
                </div>
                <div className="rounded-xl border border-white/15 bg-white/10 p-3.5 backdrop-blur">
                  <Zap className="mb-2 h-4 w-4 text-teal-200" />
                  <p className="text-xs font-semibold text-white">Electrical</p>
                  <p className="text-[11px] text-teal-100/80">Asset & line work</p>
                </div>
              </div>
            </div>

            <p className="text-xs text-teal-200/80">
              Multi-Tenant PostgreSQL RLS · Argon2id · Realtime Socket.IO
            </p>
          </PhotoTrail>
        </PondRipple>
      </div>

      {/* Right Partition: Full-Height Sign-In Panel */}
      <div className="flex min-h-screen items-center justify-center bg-[#F8FAFC] p-6 sm:p-12">
        <MotionCard className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 shadow-lg">
          <div className="mb-6 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-950 text-teal-300">
                <CrusherLogo className="h-6 w-6" />
              </div>
              <div>
                <h1 className="text-lg font-bold tracking-tight text-slate-900">
                  Sign in to aiKODX
                </h1>
                <p className="text-xs text-slate-500">
                  Crusher, Civil & Electrical Console
                </p>
              </div>
            </div>
            <LivePulseDot />
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
            >
              {errorMsg}
            </div>
          )}

          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">
                Work Email
              </label>
              <div className="relative">
                <Mail className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
                <input
                  type="email"
                  autoComplete="email"
                  placeholder="name@company.com"
                  {...register("email")}
                  className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pr-3 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none"
                />
              </div>
              {errors.email && (
                <p className="mt-1 text-xs text-rose-600">
                  {errors.email.message}
                </p>
              )}
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">
                Password
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
                <input
                  type="password"
                  autoComplete="current-password"
                  placeholder="••••••••••••"
                  {...register("password")}
                  className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pr-3 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none"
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
                  TOTP Authenticator Code
                </label>
                <div className="relative">
                  <KeyRound className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-teal-600" />
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    placeholder="123456"
                    {...register("mfaCode")}
                    className="w-full rounded-lg border border-teal-400 bg-teal-50/40 py-2.5 pr-3 pl-9 font-mono text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                  />
                </div>
                {errors.mfaCode && (
                  <p className="mt-1 text-xs text-rose-600">
                    {errors.mfaCode.message}
                  </p>
                )}
              </div>
            )}

            <RippleButton
              type="submit"
              disabled={isSubmitting}
              className="w-full justify-center border-teal-600 bg-teal-700 py-2.5 text-white hover:bg-teal-600"
            >
              {isSubmitting ? "Signing in..." : "Sign In"}
            </RippleButton>
          </form>
        </MotionCard>
      </div>
    </div>
  );
}
