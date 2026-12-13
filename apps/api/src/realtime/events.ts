export const REALTIME_EVENTS = {
  DASHBOARD_KPI_UPDATED: "dashboard.kpi.updated",
  APPROVAL_REQUESTED: "approval.requested",
  APPROVAL_DECIDED: "approval.decided",
  NOTIFICATION_CREATED: "notification.created",
  INVENTORY_LOW_STOCK: "inventory.low_stock",
  INVENTORY_MOVEMENT_POSTED: "inventory.movement.posted",
  TRANSFER_STATUS_CHANGED: "transfer.status_changed",
  DISPATCH_STATUS_CHANGED: "dispatch.status_changed",
  WEIGHMENT_COMPLETED: "weighment.completed",
  DPR_SUBMITTED: "dpr.submitted",
  DPR_REVIEWED: "dpr.reviewed",
  PAYMENT_RECEIVED: "payment.received",
  INVOICE_ISSUED: "invoice.issued",
  MACHINERY_MAINTENANCE_DUE: "machinery.maintenance_due",
  VEHICLE_DOCUMENT_EXPIRING: "vehicle.document_expiring",
  PRESENCE_UPDATE: "presence.update",
} as const;

export type RealtimeEventType =
  (typeof REALTIME_EVENTS)[keyof typeof REALTIME_EVENTS];
