-- Phase 16 (Crusher Phase 8): Civil Transfers Extension, Provider-Independent GPS + RLS

ALTER TABLE inter_dept_transfers
  ADD COLUMN IF NOT EXISTS project_id UUID REFERENCES projects(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS vehicle_number VARCHAR(32),
  ADD COLUMN IF NOT EXISTS driver_name VARCHAR(120),
  ADD COLUMN IF NOT EXISTS is_inter_entity_sale BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS valuation_amount NUMERIC(18, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS remarks VARCHAR(255);

ALTER TABLE inter_dept_transfer_items
  ADD COLUMN IF NOT EXISTS dispatched_qty NUMERIC(18, 4) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS transit_loss_qty NUMERIC(18, 4) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS rejected_qty NUMERIC(18, 4) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS unit_rate NUMERIC(18, 2) NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS gps_providers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  name VARCHAR(120) NOT NULL,
  protocol_type VARCHAR(32) NOT NULL DEFAULT 'WEBHOOK_JSON',
  endpoint_url VARCHAR(255),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  is_demo_mode BOOLEAN NOT NULL DEFAULT FALSE,
  last_sync_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_gps_providers_org ON gps_providers(organization_id);

CREATE TABLE IF NOT EXISTS gps_devices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  provider_id UUID REFERENCES gps_providers(id) ON DELETE SET NULL,
  vehicle_id UUID REFERENCES vehicles(id) ON DELETE SET NULL,
  device_imei VARCHAR(64) NOT NULL,
  sim_number VARCHAR(32),
  connectivity_status VARCHAR(24) NOT NULL DEFAULT 'UNCONFIGURED',
  last_latitude NUMERIC(10, 6),
  last_longitude NUMERIC(10, 6),
  last_speed_kmh NUMERIC(6, 2),
  ignition_on BOOLEAN,
  last_location_name VARCHAR(180),
  last_ping_at TIMESTAMPTZ,
  is_demo_data BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, device_imei)
);
CREATE INDEX IF NOT EXISTS idx_gps_devices_org ON gps_devices(organization_id, connectivity_status);

CREATE TABLE IF NOT EXISTS gps_geofences (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  name VARCHAR(120) NOT NULL,
  zone_type VARCHAR(32) NOT NULL DEFAULT 'CRUSHER_PLANT',
  latitude NUMERIC(10, 6) NOT NULL,
  longitude NUMERIC(10, 6) NOT NULL,
  radius_meters INT NOT NULL DEFAULT 300,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_gps_geofences_org ON gps_geofences(organization_id);

CREATE TABLE IF NOT EXISTS gps_location_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  device_id UUID NOT NULL REFERENCES gps_devices(id) ON DELETE CASCADE,
  latitude NUMERIC(10, 6) NOT NULL,
  longitude NUMERIC(10, 6) NOT NULL,
  speed_kmh NUMERIC(6, 2) NOT NULL DEFAULT 0,
  ignition_on BOOLEAN,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  is_demo_data BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE INDEX IF NOT EXISTS idx_gps_loc_org ON gps_location_records(organization_id, device_id, recorded_at);

DO $$
DECLARE tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'gps_providers',
    'gps_devices',
    'gps_geofences',
    'gps_location_records'
  ]
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', tbl);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', tbl);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (organization_id = NULLIF(current_setting(''app.current_org_id'', true), '''')::uuid)',
      tbl
    );
  END LOOP;
END $$;
