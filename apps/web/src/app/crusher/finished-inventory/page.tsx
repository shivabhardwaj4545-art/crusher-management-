"use client";

import { CrusherInventoryView } from "@/components/crusher/CrusherInventoryView";

export default function FinishedInventoryPage() {
  return (
    <CrusherInventoryView
      classification="FINISHED_GOOD"
      title="Finished Goods Inventory"
      subtitle="Physical vs. reserved & net available stockpile across Sand, 6mm/10mm/20mm/30mm Aggregate, Mix Gitty, Dust, Soling & 6mm Gitty."
    />
  );
}
