"use client";

import React from "react";
import { CrusherPartiesView } from "@/components/crusher/CrusherPartiesView";
import {
  CrusherShell,
  hasCrusherPermission,
} from "@/components/crusher/CrusherShell";

export default function CrusherSuppliersPage() {
  return (
    <CrusherShell title="Supplier Master">
      {(user) => (
        <CrusherPartiesView
          type="supplier"
          canManage={hasCrusherPermission(user.permissions, "parties", "manage")}
        />
      )}
    </CrusherShell>
  );
}
