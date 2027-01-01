"use client";

import React from "react";
import { CrusherPartiesView } from "@/components/crusher/CrusherPartiesView";
import {
  CrusherShell,
  canAccessCrusherRoute,
  hasCrusherPermission,
  isCrusherOwner,
} from "@/components/crusher/CrusherShell";

export default function CrusherCustomersPage() {
  return (
    <CrusherShell title="Customer Master">
      {(user) => (
        <CrusherPartiesView
          type="customer"
          canManage={hasCrusherPermission(user.permissions, "parties", "manage")}
          isOwner={isCrusherOwner(user)}
          canViewFinanceLinks={canAccessCrusherRoute(user, "/crusher/customer-ledger")}
        />
      )}
    </CrusherShell>
  );
}
