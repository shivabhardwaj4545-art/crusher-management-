-- Phase 3: RLS policies for Inventory, Projects, BOQ, DPR, and Inter-Department Transfers
DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'units_of_measure',
    'warehouses',
    'materials',
    'inventory_balances',
    'inventory_movements',
    'projects',
    'boq_items',
    'daily_progress_reports',
    'dpr_material_usages',
    'inter_dept_transfers',
    'inter_dept_transfer_items'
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
