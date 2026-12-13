-- Phase 5: RLS policies for Fleet, Machinery, Employees & Attendance
DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'vehicles',
    'machinery',
    'maintenance_logs',
    'employees',
    'attendance_records'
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
