-- Phase 11 (Crusher Phase 3): RLS policies for Drivers, Docs, Rentals, Machinery Logs, Maintenance & Fuel
DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'drivers',
    'vehicle_documents',
    'vehicle_rental_agreements',
    'machinery_running_logs',
    'maintenance_records',
    'fuel_tanks',
    'fuel_purchases',
    'fuel_issues',
    'fuel_returns',
    'fuel_reconciliations'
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
