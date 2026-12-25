"use client";

import React, { useEffect, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { CheckCircle2, Eye, EyeOff, LockKeyhole, ShieldCheck } from "lucide-react";
import type { CrusherMeUser } from "@/components/crusher/CrusherShell";
import { apiFetch } from "@/lib/api";

interface UpdateCredentialsResponse {
  updated: boolean;
  user: {
    id: string;
    email: string;
    fullName: string;
    organizationId: string;
    mfaEnabled: boolean;
    roles: string[];
  };
}

/**
 * Allows the currently signed-in Admin / Owner (or executive user) to update
 * their main login email/ID, display name, and password after verifying current password.
 */
export function AdminCredentialsCard({ user }: { user: CrusherMeUser }) {
  const isOwnerOrAdmin = Boolean(
    user.roles?.some((r) => r === "OWNER" || r === "ADMIN")
  );
  const [email, setEmail] = useState(user.email || "");
  const [fullName, setFullName] = useState(user.fullName || "");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    setEmail(user.email || "");
    setFullName(user.fullName || "");
  }, [user.email, user.fullName]);

  const mutation = useMutation({
    mutationFn: () => {
      const cleanEmail = email.trim().toLowerCase();
      const cleanName = fullName.trim();
      if (currentPassword.length < 6) {
        throw new Error("Please enter your current password (min 6 characters).");
      }
      if (cleanEmail.length < 3) {
        throw new Error("Login Email / ID must be at least 3 characters.");
      }
      if (cleanName.length < 2) {
        throw new Error("Display Name must be at least 2 characters.");
      }
      if (newPassword && newPassword.length < 6) {
        throw new Error("New password must be at least 6 characters.");
      }
      if (newPassword && newPassword !== confirmPassword) {
        throw new Error("New password and confirm password do not match.");
      }

      const emailChanged = cleanEmail !== (user.email || "").toLowerCase();
      const nameChanged = cleanName !== (user.fullName || "");
      if (!emailChanged && !nameChanged && !newPassword) {
        throw new Error("Change Login Email/ID, Display Name, or enter a New Password.");
      }

      return apiFetch<UpdateCredentialsResponse>("/api/v1/auth/credentials", {
        method: "PATCH",
        body: JSON.stringify({
          currentPassword,
          ...(emailChanged ? { email: cleanEmail } : {}),
          ...(nameChanged ? { fullName: cleanName } : {}),
          ...(newPassword ? { newPassword } : {}),
        }),
      });
    },
    onSuccess: (res) => {
      setErrorMsg(null);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setEmail(res.user.email);
      setFullName(res.user.fullName);
      setSuccessMsg(
        `Credentials updated successfully! Use "${res.user.email}" next time you sign in.`
      );
      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent("aikodx:profile-updated", { detail: res.user })
        );
      }
    },
    onError: (err) => {
      setSuccessMsg(null);
      setErrorMsg(
        err instanceof Error ? err.message : "Failed to update admin credentials"
      );
    },
  });

  return (
    <section className="rounded-2xl border-2 border-[#09435B]/25 bg-white p-5 shadow-xs space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#09435B] text-white">
            <LockKeyhole className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">
              {isOwnerOrAdmin
                ? "Main Admin Login & Password"
                : "My Login & Password"}
            </h2>
            <p className="text-xs text-slate-500">
              Change the primary sign-in Email/ID, Display Name, or Password for{" "}
              <span className="font-mono font-semibold text-slate-700">
                {user.email}
              </span>
              . Other active sessions are signed out automatically.
            </p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full bg-teal-50 px-2.5 py-1 text-[11px] font-semibold text-teal-800 border border-teal-200">
          <ShieldCheck className="h-3.5 w-3.5" />
          {(user.roles ?? ["USER"]).join(", ")}
        </span>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-700">
          {errorMsg}
        </div>
      )}

      {successMsg && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800">
          <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
          {successMsg}
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          mutation.mutate();
        }}
        className="space-y-4"
      >
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Main Login Email / ID *
            </label>
            <input
              type="text"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="e.g. admin@jbelectronics.in"
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-[#09435B] focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Display Name *
            </label>
            <input
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="e.g. JB Electronics"
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-[#09435B] focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Current Password *
            </label>
            <div className="relative mt-1">
              <input
                type={showCurrent ? "text" : "password"}
                required
                minLength={6}
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Enter current password"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 pr-9 text-sm focus:border-[#09435B] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowCurrent((v) => !v)}
                className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600"
                title={showCurrent ? "Hide password" : "Show password"}
              >
                {showCurrent ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div>
            <label className="block text-xs font-semibold text-slate-700">
              New Password{" "}
              <span className="font-normal text-slate-400">
                (leave blank to keep current)
              </span>
            </label>
            <div className="relative mt-1">
              <input
                type={showNew ? "text" : "password"}
                minLength={6}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Min 6 characters"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 pr-9 text-sm focus:border-[#09435B] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowNew((v) => !v)}
                className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600"
                title={showNew ? "Hide password" : "Show password"}
              >
                {showNew ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Confirm New Password
            </label>
            <input
              type={showNew ? "text" : "password"}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Re-enter new password"
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-[#09435B] focus:outline-none"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <p className="text-[11px] text-slate-500">
            Requires your current password to prevent unauthorized changes.
          </p>
          <button
            type="submit"
            disabled={mutation.isPending}
            className="inline-flex items-center gap-2 rounded-xl bg-[#09435B] px-5 py-2.5 text-xs font-semibold text-white shadow-xs hover:bg-[#0B5270] disabled:opacity-50"
          >
            <LockKeyhole className="h-3.5 w-3.5" />
            {mutation.isPending ? "Saving..." : "Update Admin Credentials"}
          </button>
        </div>
      </form>
    </section>
  );
}
