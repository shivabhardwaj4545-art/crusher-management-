"use client";

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, HelpCircle, RefreshCw, Sliders, X } from "lucide-react";
import {
  CrusherShell,
  hasCrusherPermission,
} from "@/components/crusher/CrusherShell";
import { apiFetch } from "@/lib/api";

interface RateApprovalItem {
  id: string;
  requestedQty: string;
  standardRate: string;
  requestedRate: string;
  approvedRate: string | null;
  discountPercent: string;
  reason: string | null;
  status: string;
  approverComment: string | null;
  order: { orderNumber: string; orderDate: string };
  customer: { code: string; name: string };
  material: { code: string; name: string };
  history: Array<{
    id: string;
    action: string;
    previousRate: string;
    newRate: string;
    comment: string | null;
    createdAt: string;
  }>;
}

function RateApprovalsContent({ canManage }: { canManage: boolean }) {
  const qc = useQueryClient();
  const [counterTarget, setCounterTarget] = useState<RateApprovalItem | null>(null);
  const [counterRate, setCounterRate] = useState("");
  const [counterComment, setCounterComment] = useState("");
  const [showRuleModal, setShowRuleModal] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [ruleForm, setRuleForm] = useState({
    ruleName: "Standard Discount Policy",
    approvalMode: "ABOVE_DISCOUNT_PCT",
    maxAutoDiscountPct: "3",
    approverRoleCode: "CRUSHER_MANAGER",
  });

  const ordQ = useQuery({
    queryKey: ["crusher-orders"],
    queryFn: () =>
      apiFetch<{ approvals: RateApprovalItem[] }>("/api/v1/crusher/sales/orders"),
  });

  const decideMut = useMutation({
    mutationFn: ({
      id,
      decision,
      approvedRate,
      comment,
    }: {
      id: string;
      decision: "APPROVED" | "MODIFIED_APPROVED" | "REJECTED" | "CLARIFICATION_REQUESTED";
      approvedRate?: string;
      comment?: string;
    }) =>
      apiFetch(`/api/v1/crusher/sales/rate-approvals/${id}/decide`, {
        method: "POST",
        body: JSON.stringify({ decision, approvedRate, comment }),
      }),
    onSuccess: () => {
      setCounterTarget(null);
      setErrorMsg(null);
      qc.invalidateQueries({ queryKey: ["crusher-orders"] });
    },
    onError: (e: Error) => setErrorMsg(e.message),
  });

  const ruleMut = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/crusher/sales/rate-rules", {
        method: "POST",
        body: JSON.stringify(ruleForm),
      }),
    onSuccess: () => {
      setShowRuleModal(false);
      qc.invalidateQueries({ queryKey: ["crusher-pricing"] });
    },
    onError: (e: Error) => setErrorMsg(e.message),
  });

  const approvals = ordQ.data?.approvals ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Customer Rate Approvals
          </h1>
          <p className="text-sm text-slate-500">
            Control discounted selling rates. Approved rates lock permanently onto order items so billing & dispatch cannot alter them without re-approval.
          </p>
        </div>
        <div className="flex gap-2">
          {canManage && (
            <button
              onClick={() => setShowRuleModal(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <Sliders className="h-4 w-4" />
              Configure Approval Policy
            </button>
          )}
          <button
            onClick={() => ordQ.refetch()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="h-4 w-4" />
            Refresh
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {errorMsg}
        </div>
      )}

      <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Order / Customer</th>
              <th className="px-4 py-3">Material & Qty</th>
              <th className="px-4 py-3 text-right">Standard Rate</th>
              <th className="px-4 py-3 text-right">Requested Rate</th>
              <th className="px-4 py-3 text-right">Discount</th>
              <th className="px-4 py-3">Reason & History</th>
              <th className="px-4 py-3">Status</th>
              {canManage && <th className="px-4 py-3 text-right">Approver Actions</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {approvals.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-8 text-center text-slate-400">
                  No rate approval requests found.
                </td>
              </tr>
            ) : (
              approvals.map((a) => (
                <tr key={a.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-900">{a.order.orderNumber}</div>
                    <div className="text-xs text-slate-500">{a.customer.name}</div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-900">{a.material.name}</div>
                    <div className="text-xs text-slate-500">
                      Qty: {Number(a.requestedQty).toLocaleString("en-IN")}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right font-mono">₹{a.standardRate}</td>
                  <td className="px-4 py-3 text-right font-mono font-bold text-amber-700">
                    ₹{a.requestedRate}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-red-700">
                    {a.discountPercent}%
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600 max-w-xs">
                    <div>{a.reason || "—"}</div>
                    {a.approvedRate && (
                      <div className="text-emerald-700 font-semibold mt-0.5">
                        Locked Rate: ₹{a.approvedRate}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${
                        a.status === "APPROVED" || a.status === "MODIFIED_APPROVED"
                          ? "bg-emerald-100 text-emerald-700"
                          : a.status === "REJECTED"
                          ? "bg-red-100 text-red-700"
                          : "bg-amber-100 text-amber-800"
                      }`}
                    >
                      {a.status}
                    </span>
                  </td>
                  {canManage && (
                    <td className="px-4 py-3 text-right">
                      {["PENDING", "CLARIFICATION_REQUESTED"].includes(a.status) && (
                        <div className="inline-flex flex-wrap justify-end gap-1.5">
                          <button
                            onClick={() =>
                              decideMut.mutate({ id: a.id, decision: "APPROVED" })
                            }
                            className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2 py-1 text-xs font-medium text-white hover:bg-emerald-700"
                          >
                            <Check className="h-3.5 w-3.5" />
                            Approve
                          </button>
                          <button
                            onClick={() => {
                              setCounterTarget(a);
                              setCounterRate(a.requestedRate);
                              setCounterComment("");
                            }}
                            className="rounded bg-blue-600 px-2 py-1 text-xs font-medium text-white hover:bg-blue-700"
                          >
                            Modify
                          </button>
                          <button
                            onClick={() =>
                              decideMut.mutate({
                                id: a.id,
                                decision: "CLARIFICATION_REQUESTED",
                                comment: "Clarify volume commitment",
                              })
                            }
                            className="inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-1 text-xs text-slate-700 hover:bg-slate-100"
                          >
                            <HelpCircle className="h-3.5 w-3.5" />
                            Query
                          </button>
                          <button
                            onClick={() =>
                              decideMut.mutate({
                                id: a.id,
                                decision: "REJECTED",
                                comment: "Below viable margin",
                              })
                            }
                            className="inline-flex items-center gap-1 rounded border border-red-200 px-2 py-1 text-xs text-red-700 hover:bg-red-50"
                          >
                            <X className="h-3.5 w-3.5" />
                            Reject
                          </button>
                        </div>
                      )}
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Counter Rate Modal */}
      {counterTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl space-y-4">
            <h3 className="text-lg font-bold text-slate-900">
              Approve Different Rate ({counterTarget.order.orderNumber})
            </h3>
            <p className="text-xs text-slate-500">
              Standard: ₹{counterTarget.standardRate} · Requested: ₹{counterTarget.requestedRate}
            </p>
            <input
              type="number"
              step="0.01"
              value={counterRate}
              onChange={(e) => setCounterRate(e.target.value)}
              placeholder="Approved ₹ Rate"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              type="text"
              value={counterComment}
              onChange={(e) => setCounterComment(e.target.value)}
              placeholder="Approver comment / conditions"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setCounterTarget(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm"
              >
                Cancel
              </button>
              <button
                disabled={decideMut.isPending}
                onClick={() =>
                  decideMut.mutate({
                    id: counterTarget.id,
                    decision: "MODIFIED_APPROVED",
                    approvedRate: counterRate,
                    comment: counterComment,
                  })
                }
                className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
              >
                Lock Counter Rate
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Approval Policy Modal */}
      {showRuleModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl space-y-4">
            <h3 className="text-lg font-bold text-slate-900">
              Configure Rate Approval Rule
            </h3>
            <div className="space-y-3">
              <input
                type="text"
                value={ruleForm.ruleName}
                onChange={(e) => setRuleForm({ ...ruleForm, ruleName: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <select
                value={ruleForm.approvalMode}
                onChange={(e) => setRuleForm({ ...ruleForm, approvalMode: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="ALL_RATES">Require Approval For ALL Rates</option>
                <option value="BELOW_STANDARD">Below Standard Rate Only</option>
                <option value="ABOVE_DISCOUNT_PCT">Discounts Above Max %</option>
                <option value="AUTO_STANDARD">Auto-Accept Standard Rates</option>
              </select>
              {ruleForm.approvalMode === "ABOVE_DISCOUNT_PCT" && (
                <input
                  type="number"
                  step="0.5"
                  value={ruleForm.maxAutoDiscountPct}
                  onChange={(e) =>
                    setRuleForm({ ...ruleForm, maxAutoDiscountPct: e.target.value })
                  }
                  placeholder="Max Auto Discount %"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              )}
            </div>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setShowRuleModal(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm"
              >
                Cancel
              </button>
              <button
                disabled={ruleMut.isPending}
                onClick={() => ruleMut.mutate()}
                className="rounded-lg bg-amber-600 px-4 py-2 text-sm font-medium text-white hover:bg-amber-700"
              >
                Activate Policy
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function RateApprovalsPage() {
  return (
    <CrusherShell title="Customer Rate Approvals">
      {(user) => (
        <RateApprovalsContent
          canManage={hasCrusherPermission(user.permissions, "rate_approvals", "manage")}
        />
      )}
    </CrusherShell>
  );
}
