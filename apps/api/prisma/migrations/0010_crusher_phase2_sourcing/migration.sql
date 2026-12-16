-- Phase 10 (Crusher Phase 2): RLS policies for Sourcing, Trips, Supplier Invoices, Payments & Returns
DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'vehicle_trips',
    'sourcing_records',
    'sourcing_record_items',
    'purchase_invoices',
    'supplier_payments',
    'supplier_payment_allocations',
    'purchase_returns'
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
