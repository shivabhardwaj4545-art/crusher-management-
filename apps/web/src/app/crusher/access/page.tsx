"use client";

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  RefreshCw,
  Shield,
  UserCheck,
  UserPlus,
  UserX,
} from "lucide-react";
import { AdminCredentialsCard } from "@/components/crusher/AdminCredentialsCard";
import {
  CrusherShell,
  type CrusherMeUser,
  hasCrusherPermission,
} from "@/components/crusher/CrusherShell";
import { apiFetch } from "@/lib/api";

interface CrusherLoginRole {
  code: string;
  name: string;
  description: string;
  homePath: string;
}

interface CrusherLoginUser {
  id: string;
  loginId: string;
  fullName: string;
  isActive: boolean;
  createdAt: string;
  roleCode: string;
  roleName: string;
  roleCodes?: string[];
  roleNames?: string[];
}

interface CrusherLoginsResponse {
  roles: CrusherLoginRole[];
  users: CrusherLoginUser[];
}

function AccessContent({
  user,
  canManage,
}: {
  user: CrusherMeUser;
  canManage: boolean;
}) {
  const qc = useQueryClient();
  const [fullName, setFullName] = useState("");
  const [loginId, setLoginId] = useState("");
  const [password, setPassword] = useState("");
  const [showPwd, setShowPwd] = useState(false);
  const [selectedRoleCodes, setSelectedRoleCodes] = useState<string[]>(["BILLING_OPERATOR"]);

  const [editAccessTarget, setEditAccessTarget] = useState<CrusherLoginUser | null>(null);
  const [editRoleCodes, setEditRoleCodes] = useState<string[]>([]);
  const [resetTarget, setResetTarget] = useState<CrusherLoginUser | null>(null);
  const [resetPwd, setResetPwd] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const q = useQuery({
    queryKey: ["crusher-department-logins"],
    queryFn: () => apiFetch<CrusherLoginsResponse>("/api/v1/users/crusher-logins"),
    enabled: canManage,
  });

  const createMut = useMutation({
    mutationFn: () => {
      if (!fullName.trim()) throw new Error("Please enter employee name.");
      if (loginId.trim().length < 3)
        throw new Error("Login ID must be at least 3 characters.");
      if (password.length < 6)
        throw new Error("Password must be at least 6 characters.");
      if (selectedRoleCodes.length === 0)
        throw new Error("Select at least one department.");
      return apiFetch<CrusherLoginUser>("/api/v1/users/crusher-logins", {
        method: "POST",
        body: JSON.stringify({
          fullName: fullName.trim(),
          loginId: loginId.trim(),
          password,
          roleCode: selectedRoleCodes[0],
          roleCodes: selectedRoleCodes,
        }),
      });
    },
    onSuccess: (created) => {
      setErrorMsg(null);
      setSuccessMsg(
        `Login created: "${created.loginId}" (${created.roleName}). Share the Login ID & Password with the employee.`
      );
      setFullName("");
      setLoginId("");
      setPassword("");
      qc.invalidateQueries({ queryKey: ["crusher-department-logins"] });
    },
    onError: (e: Error) => {
      setSuccessMsg(null);
      setErrorMsg(e.message);
    },
  });

  const updateMut = useMutation({
    mutationFn: ({
      id,
      payload,
    }: {
      id: string;
      payload: {
        isActive?: boolean;
        password?: string;
        roleCode?: string;
        roleCodes?: string[];
      };
    }) =>
      apiFetch<CrusherLoginUser>(`/api/v1/users/crusher-logins/${id}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      }),
    onSuccess: (updated) => {
      setResetTarget(null);
      setResetPwd("");
      setEditAccessTarget(null);
      setErrorMsg(null);
      setSuccessMsg(
        `Updated "${updated.loginId}" (${updated.roleName || "Updated"}).`
      );
      qc.invalidateQueries({ queryKey: ["crusher-department-logins"] });
    },
    onError: (e: Error) => {
      setSuccessMsg(null);
      setErrorMsg(e.message);
    },
  });

  const generatePassword = () => {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
    let out = "";
    for (let i = 0; i < 8; i += 1) {
      out += chars[Math.floor(Math.random() * chars.length)];
    }
    setPassword(out);
    setShowPwd(true);
  };

  if (!canManage) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-800">
        Only the Admin / Owner can create or manage sub-department login credentials.
      </div>
    );
  }

  const roles = q.data?.roles ?? [];
  const users = q.data?.users ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Sub-Department Staff Logins &amp; Access
          </h1>
          <p className="text-sm text-slate-500">
            Create simple logins for Procurement, Production, Sales Dispatch, Fleet, Accounts, or HR staff. Each login only sees its own simple screens — never the Admin panel.
          </p>
        </div>
        <button
          type="button"
          onClick={() => q.refetch()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw className="h-4 w-4" />
          Refresh
        </button>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {errorMsg}
        </div>
      )}

      {successMsg && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">
          <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
          {successMsg}
        </div>
      )}

      {/* Main Admin Credentials */}
      <AdminCredentialsCard user={user} />

      {/* Create Sub-Department Login Card */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          createMut.mutate();
        }}
        className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs space-y-5"
      >
        <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
          <UserPlus className="h-5 w-5 text-amber-600" />
          <h2 className="text-sm font-bold text-slate-900">
            Create New Sub-Department Login
          </h2>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Employee Name *
            </label>
            <input
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="e.g. Rajesh Kumar"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700">
              Login ID / Username *
            </label>
            <input
              type="text"
              required
              value={loginId}
              onChange={(e) => setLoginId(e.target.value)}
              placeholder="e.g. production1 or purchase1"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <div className="flex items-center justify-between">
              <label className="block text-xs font-semibold text-slate-700">
                Password *
              </label>
              <button
                type="button"
                onClick={generatePassword}
                className="text-[11px] font-semibold text-amber-700 hover:underline"
              >
                Auto-generate
              </button>
            </div>
            <div className="relative mt-1">
              <input
                type={showPwd ? "text" : "password"}
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Min 6 characters"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 pr-9 text-sm"
              />
              <button
                type="button"
                onClick={() => setShowPwd((v) => !v)}
                className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600"
                title={showPwd ? "Hide password" : "Show password"}
              >
                {showPwd ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>
        </div>

        {/* Multi-Select Sub-Department Access Picker */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="block text-xs font-semibold text-slate-700">
              Which Department Screens Can This Employee Access? (Select 1 or more) *
            </label>
            <span className="text-[11px] font-semibold text-[#0F7097]">
              {selectedRoleCodes.length} selected
            </span>
          </div>
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            {roles.map((r) => {
              const selected = selectedRoleCodes.includes(r.code);
              return (
                <button
                  key={r.code}
                  type="button"
                  onClick={() =>
                    setSelectedRoleCodes((prev) =>
                      prev.includes(r.code)
                        ? prev.length > 1
                          ? prev.filter((c) => c !== r.code)
                          : prev
                        : [...prev, r.code]
                    )
                  }
                  className={`rounded-xl border p-3 text-left transition ${
                    selected
                      ? "border-[#0F7097] bg-[#0F7097]/8 ring-1 ring-[#F58E26]"
                      : "border-slate-200 bg-white hover:bg-slate-50"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-900">
                      {r.name}
                    </span>
                    <input
                      type="checkbox"
                      checked={selected}
                      readOnly
                      className="h-3.5 w-3.5 accent-[#F58E26]"
                    />
                  </div>
                  <p className="mt-1 text-[11px] leading-snug text-slate-500">
                    {r.description}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex justify-end pt-1">
          <button
            type="submit"
            disabled={createMut.isPending}
            className="inline-flex items-center gap-2 rounded-lg bg-amber-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
          >
            <KeyRound className="h-4 w-4" />
            {createMut.isPending ? "Creating Login..." : "Create Staff Login"}
          </button>
        </div>
      </form>

      {/* Created Staff Logins List */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
        <div className="border-b border-slate-200 px-4 py-3">
          <h2 className="text-sm font-bold text-slate-800">
            Sub-Department Logins ({users.length})
          </h2>
        </div>
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Employee &amp; Login ID</th>
              <th className="px-4 py-3">Department Access</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {users.length === 0 ? (
              <tr>
                <td
                  colSpan={4}
                  className="px-4 py-8 text-center text-slate-400"
                >
                  No sub-department logins created yet. Use the form above to add one.
                </td>
              </tr>
            ) : (
              users.map((u) => (
                <tr key={u.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-900">
                      {u.fullName}
                    </div>
                    <div className="font-mono text-xs text-slate-500">
                      {u.loginId}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(u.roleNames && u.roleNames.length > 0
                        ? u.roleNames
                        : u.roleName
                        ? [u.roleName]
                        : []
                      ).map((rn, idx) => (
                        <span
                          key={`${u.id}-${idx}`}
                          className="inline-flex rounded-full border border-[#0F7097]/30 bg-[#0F7097]/8 px-2.5 py-0.5 text-[11px] font-semibold text-[#094B66]"
                        >
                          {rn}
                        </span>
                      ))}
                      <button
                        type="button"
                        onClick={() => {
                          const existing =
                            u.roleCodes && u.roleCodes.length > 0
                              ? u.roleCodes
                              : u.roleCode
                              ? [u.roleCode]
                              : [];
                          setEditAccessTarget(u);
                          setEditRoleCodes(existing);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        <Shield className="h-3 w-3 text-[#F58E26]" />
                        Edit Access
                      </button>
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                        u.isActive
                          ? "bg-emerald-100 text-emerald-700"
                          : "bg-red-100 text-red-700"
                      }`}
                    >
                      {u.isActive ? "Active" : "Disabled"}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right space-x-2">
                    <button
                      type="button"
                      onClick={() => {
                        setResetTarget(u);
                        setResetPwd("");
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <KeyRound className="h-3.5 w-3.5" />
                      Reset Password
                    </button>
                    <button
                      type="button"
                      disabled={updateMut.isPending}
                      onClick={() =>
                        updateMut.mutate({
                          id: u.id,
                          payload: { isActive: !u.isActive },
                        })
                      }
                      className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium ${
                        u.isActive
                          ? "border-red-200 text-red-700 hover:bg-red-50"
                          : "border-emerald-200 text-emerald-700 hover:bg-emerald-50"
                      }`}
                    >
                      {u.isActive ? (
                        <>
                          <UserX className="h-3.5 w-3.5" />
                          Disable
                        </>
                      ) : (
                        <>
                          <UserCheck className="h-3.5 w-3.5" />
                          Enable
                        </>
                      )}
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Edit Sub-Department Access Modal */}
      {editAccessTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl space-y-4">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Edit Department Access — {editAccessTarget.fullName}
              </h3>
              <p className="text-xs text-slate-500">
                Select ONLY the sub-departments this employee should see in their login (uncheck everything else).
              </p>
            </div>
            <div className="grid gap-2 sm:grid-cols-2 max-h-72 overflow-y-auto pr-1">
              {roles.map((r) => {
                const checked = editRoleCodes.includes(r.code);
                return (
                  <label
                    key={r.code}
                    className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 transition ${
                      checked
                        ? "border-[#0F7097] bg-[#0F7097]/8 ring-1 ring-[#F58E26]"
                        : "border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setEditRoleCodes((prev) =>
                          prev.includes(r.code)
                            ? prev.length > 1
                              ? prev.filter((c) => c !== r.code)
                              : prev
                            : [...prev, r.code]
                        )
                      }
                      className="mt-0.5 h-4 w-4 accent-[#F58E26]"
                    />
                    <div>
                      <div className="text-xs font-bold text-slate-900">{r.name}</div>
                      <div className="text-[11px] text-slate-500">{r.description}</div>
                    </div>
                  </label>
                );
              })}
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditAccessTarget(null)}
                className="rounded-lg border border-slate-300 px-3.5 py-2 text-sm"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={editRoleCodes.length === 0 || updateMut.isPending}
                onClick={() =>
                  updateMut.mutate({
                    id: editAccessTarget.id,
                    payload: {
                      roleCode: editRoleCodes[0],
                      roleCodes: editRoleCodes,
                    },
                  })
                }
                className="rounded-lg bg-[#0F7097] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0B5675] disabled:opacity-50"
              >
                {updateMut.isPending ? "Saving..." : "Save Access"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reset Password Modal */}
      {resetTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl space-y-4">
            <h3 className="text-base font-bold text-slate-900">
              Reset Password for {resetTarget.fullName}
            </h3>
            <p className="text-xs text-slate-500">
              Login ID: <span className="font-mono">{resetTarget.loginId}</span>
            </p>
            <input
              type="text"
              minLength={6}
              value={resetPwd}
              onChange={(e) => setResetPwd(e.target.value)}
              placeholder="New password (min 6 chars)"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                className="rounded-lg border border-slate-300 px-3.5 py-2 text-sm"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={resetPwd.length < 6 || updateMut.isPending}
                onClick={() =>
                  updateMut.mutate({
                    id: resetTarget.id,
                    payload: { password: resetPwd },
                  })
                }
                className="rounded-lg bg-amber-600 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
              >
                Save New Password
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function CrusherAccessPage() {
  return (
    <CrusherShell title="Staff Logins & Access">
      {(user) => (
        <AccessContent
          user={user}
          canManage={hasCrusherPermission(user.permissions, "users", "manage")}
        />
      )}
    </CrusherShell>
  );
}
