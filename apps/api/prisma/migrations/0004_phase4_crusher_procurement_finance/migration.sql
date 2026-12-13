-- Phase 4: RLS policies for Crusher, Weighbridge, Procurement, Finance & Approvals
DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'weighbridge_tickets',
    'crusher_dispatches',
    'vendors',
    'purchase_orders',
    'goods_receipt_notes',
    'tax_configs',
    'invoice_sequence_configs',
    'invoices',
    'payments',
    'approval_rules',
    'approval_requests'
  ]
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I;', tbl);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (organization_id = NULLIF(current_setting(''app.current_org_id'', true), '''')::uuid) WITH CHECK (organization_id = NULLIF(current_setting(''app.current_org_id'', true), '''')::uuid);',
      tbl
    );
  END LOOP;
END $$;
