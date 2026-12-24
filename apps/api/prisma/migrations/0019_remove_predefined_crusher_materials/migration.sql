-- 0019: Remove all predefined crusher / demo materials so users add all materials manually.
-- Removes demo seed config & unused demo transactions, deletes unreferenced predefined materials,
-- and deactivates any predefined material row locked by historical dispatches/invoices.

DO $$
DECLARE
  target_id UUID;
BEGIN
  -- Remove seeded [DEMO]-only crusher records so unreferenced predefined materials can be deleted cleanly
  DELETE FROM stock_reservations WHERE reference_id = 'ORD-DEMO-101';
  DELETE FROM stock_adjustments WHERE adjustment_number = 'ADJ-DEMO-001';
  DELETE FROM rate_approval_history WHERE request_id IN (
    SELECT r.id FROM rate_approval_requests r
    JOIN customer_orders o ON o.id = r.order_id
    WHERE o.order_number IN ('ORD-DEMO-101', 'ORD-DEMO-102')
  );
  DELETE FROM rate_approval_requests WHERE order_id IN (
    SELECT id FROM customer_orders WHERE order_number IN ('ORD-DEMO-101', 'ORD-DEMO-102')
  );
  DELETE FROM sales_dispatch_items WHERE dispatch_id IN (
    SELECT id FROM sales_dispatches WHERE dispatch_number LIKE 'DSP-DEMO-%'
  );
  DELETE FROM sales_dispatches WHERE dispatch_number LIKE 'DSP-DEMO-%';
  DELETE FROM customer_order_items WHERE order_id IN (
    SELECT id FROM customer_orders WHERE order_number IN ('ORD-DEMO-101', 'ORD-DEMO-102')
  );
  DELETE FROM customer_orders WHERE order_number IN ('ORD-DEMO-101', 'ORD-DEMO-102');
  DELETE FROM crusher_production_inputs WHERE batch_id IN (
    SELECT id FROM crusher_production_batches WHERE batch_number = 'PROD-DEMO-001'
  );
  DELETE FROM crusher_production_outputs WHERE batch_id IN (
    SELECT id FROM crusher_production_batches WHERE batch_number = 'PROD-DEMO-001'
  );
  DELETE FROM crusher_production_batches WHERE batch_number = 'PROD-DEMO-001';
  DELETE FROM sourcing_record_items WHERE sourcing_record_id IN (
    SELECT id FROM sourcing_records WHERE reference_no LIKE 'SRC-DEMO-%'
  );
  DELETE FROM purchase_invoices WHERE invoice_number = 'NQ-26-104';
  DELETE FROM sourcing_records WHERE reference_no LIKE 'SRC-DEMO-%';
  DELETE FROM vehicle_trips WHERE trip_number = 'TRP-DEMO-001';
  DELETE FROM crusher_dispatches WHERE customer_name LIKE '%[DEMO]%';
  DELETE FROM weighbridge_tickets WHERE ticket_number = 'WB-26-001';

  FOR target_id IN
    SELECT id FROM materials
    WHERE code IN (
      'AGG-10MM', 'AGG-20MM', 'AGG-30MM', 'AGG-6MM', 'AGG-40MM', 'AGG-MSAND',
      'BOULDERS', 'FG-6MM-GITTY', 'FG-DUST', 'FG-MIX-GITTY', 'FG-SAND',
      'FUEL-DIESEL', 'RAW-STONE', 'SAND-GRAVEL', 'SAND-M', 'SOLING'
    )
    OR name LIKE '%[DEMO]%'
    OR name LIKE '%(DEMO)%'
    OR code LIKE 'FG-E2E-%'
    OR code LIKE 'RAW-E2E-%'
  LOOP
    DELETE FROM material_unit_conversions WHERE material_id = target_id;
    DELETE FROM material_source_items WHERE material_id = target_id;
    DELETE FROM price_list_items WHERE material_id = target_id;

    BEGIN
      DELETE FROM inventory_balances WHERE material_id = target_id;
      DELETE FROM materials WHERE id = target_id;
    EXCEPTION
      WHEN foreign_key_violation THEN
        UPDATE materials SET is_active = false WHERE id = target_id;
    END;
  END LOOP;
END $$;
