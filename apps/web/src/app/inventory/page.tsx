"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowLeftRight, Boxes } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useRealtimeSocket } from "@/lib/useRealtimeSocket";

interface BalanceItem {
  id: string;
  quantityOnHand: string;
  warehouse: { code: string; name: string };
  material: { code: string; name: string; unit: { code: string } };
}

interface TransferItem {
  id: string;
  status: string;
  fromDept: { code: string };
  toDept: { code: string };
  fromWarehouse: { code: string };
  toWarehouse: { code: string };
}

export default function InventoryTransfersPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [authed, setAuthed] = useState(false);

  useEffect(() => {
    apiFetch<{ user: { isSiteEmployee?: boolean; roles?: string[] } }>("/api/v1/auth/me")
      .then((res) => {
        if (res.user?.isSiteEmployee) {
          router.replace("/site");
          return;
        }
        const roles = res.user?.roles ?? [];
        if (
          roles.length > 0 &&
          !roles.some((r) => ["OWNER", "ADMIN", "VIEWER"].includes(r))
        ) {
          router.replace("/crusher");
          return;
        }
        setAuthed(true);
      })
      .catch(() => router.replace("/login"));
  }, [router]);

  const wsStatus = useRealtimeSocket(authed);

  const { data: balances = [] } = useQuery<BalanceItem[]>({
    queryKey: ["inventory"],
    queryFn: () => apiFetch<BalanceItem[]>("/api/v1/inventory/balances"),
    enabled: authed,
  });

  const { data: transfers = [] } = useQuery<TransferItem[]>({
    queryKey: ["transfers"],
    queryFn: () => apiFetch<TransferItem[]>("/api/v1/transfers"),
    enabled: authed,
  });

  const transitionTransfer = useMutation({
    mutationFn: ({ id, action }: { id: string; action: "approve" | "dispatch" | "receive" }) =>
      apiFetch(`/api/v1/transfers/${id}/${action}`, { method: "POST" }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["transfers"] });
      queryClient.invalidateQueries({ queryKey: ["inventory"] });
    },
  });

  if (!authed) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F4F6F9] text-sm text-slate-500">
        Loading Inventory & Transfers...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F4F6F9] text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <Link
              href="/dashboard"
              className="inline-flex min-h-[40px] items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Console
            </Link>
            <div className="flex items-center gap-2">
              <Boxes className="h-5 w-5 text-sky-500" />
              <h1 className="text-sm font-semibold text-slate-900">
                Inventory Ledger & Inter-Dept Transfers
              </h1>
            </div>
          </div>
          <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-medium capitalize text-slate-600">
            {wsStatus}
          </span>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-6 px-4 py-6 sm:px-6">
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="mb-4 text-sm font-semibold text-slate-900">
            Warehouse Stock Balances
          </h2>
          {balances.length === 0 ? (
            <p className="text-xs text-slate-500">No stock balances recorded.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="py-2 pr-4">Warehouse</th>
                    <th className="py-2 pr-4">Material</th>
                    <th className="py-2 text-right">On Hand</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {balances.map((b) => (
                    <tr key={b.id}>
                      <td className="py-2.5 pr-4 font-medium">
                        {b.warehouse.code} — {b.warehouse.name}
                      </td>
                      <td className="py-2.5 pr-4">
                        {b.material.code} — {b.material.name}
                      </td>
                      <td className="py-2.5 text-right font-mono font-semibold">
                        {b.quantityOnHand} {b.material.unit.code}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex items-center gap-2">
            <ArrowLeftRight className="h-4 w-4 text-sky-500" />
            <h2 className="text-sm font-semibold text-slate-900">
              Inter-Department Transfers
            </h2>
          </div>
          {transfers.length === 0 ? (
            <p className="text-xs text-slate-500">No transfers found.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {transfers.map((t) => (
                <div
                  key={t.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs"
                >
                  <div>
                    <p className="font-semibold text-slate-900">
                      {t.fromDept.code} ({t.fromWarehouse.code}) → {t.toDept.code} (
                      {t.toWarehouse.code})
                    </p>
                    <p className="text-slate-500">Status: {t.status}</p>
                  </div>
                  <div className="flex gap-2">
                    {t.status === "REQUESTED" && (
                      <button
                        type="button"
                        onClick={() =>
                          transitionTransfer.mutate({ id: t.id, action: "approve" })
                        }
                        className="rounded-lg bg-[#0B1426] px-3 py-1.5 text-white hover:bg-[#13223F]"
                      >
                        Approve
                      </button>
                    )}
                    {t.status === "APPROVED" && (
                      <button
                        type="button"
                        onClick={() =>
                          transitionTransfer.mutate({ id: t.id, action: "dispatch" })
                        }
                        className="rounded-lg bg-sky-500 px-3 py-1.5 text-white hover:bg-sky-400"
                      >
                        Dispatch (Stock Out)
                      </button>
                    )}
                    {t.status === "IN_TRANSIT" && (
                      <button
                        type="button"
                        onClick={() =>
                          transitionTransfer.mutate({ id: t.id, action: "receive" })
                        }
                        className="rounded-lg bg-emerald-600 px-3 py-1.5 text-white hover:bg-emerald-500"
                      >
                        Confirm Receipt
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
