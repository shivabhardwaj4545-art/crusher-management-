"use client";

import { CrusherInventoryView } from "@/components/crusher/CrusherInventoryView";

export default function RawInventoryPage() {
  return (
    <CrusherInventoryView
      classification="RAW_MATERIAL"
      title="Raw Material Inventory"
      subtitle="Hopper & raw yard stock fed by supplier deliveries, self-pickup, own sources, and consumed by production batches."
    />
  );
}
