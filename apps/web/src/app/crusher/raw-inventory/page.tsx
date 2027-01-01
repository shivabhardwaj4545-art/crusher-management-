"use client";

import { CrusherInventoryView } from "@/components/crusher/CrusherInventoryView";

export default function RawInventoryPage() {
  return (
    <CrusherInventoryView
      classification="ALL"
      title="Stock Inventory"
      subtitle="Live stock across raw yard & crushed materials fed by purchases, own sources, and production."
    />
  );
}
