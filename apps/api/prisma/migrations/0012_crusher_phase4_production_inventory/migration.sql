-- Phase 12 (Crusher Phase 4): Stock Reservations, Adjustments, Multi-Input/Output Production Batches + RLS

CREATE TABLE IF NOT EXISTS stock_reservations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  material_id UUID NOT NULL REFERENCES materials(id) ON DELETE RESTRICT,
  reference_type VARCHAR(48) NOT NULL,
  reference_id VARCHAR(80) NOT NULL,
  reserved_qty NUMERIC(18, 4) NOT NULL,
  released_qty NUMERIC(18, 4) NOT NULL DEFAULT 0,
  status VARCHAR(24) NOT NULL DEFAULT 'ACTIVE',
  expires_at TIMESTAMPTZ,
  remarks VARCHAR(255),
  created_by_id UUID NOT NULL,
  version INT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_stock_res_org_mat ON stock_reservations(organization_id, warehouse_id, material_id, status);

CREATE TABLE IF NOT EXISTS stock_adjustments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  adjustment_number VARCHAR(48) NOT NULL,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  material_id UUID NOT NULL REFERENCES materials(id) ON DELETE RESTRICT,
  adjustment_type VARCHAR(32) NOT NULL,
  system_qty_snapshot NUMERIC(18, 4) NOT NULL,
  physical_qty NUMERIC(18, 4) NOT NULL,
  delta_qty NUMERIC(18, 4) NOT NULL,
  reason TEXT NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'PENDING_APPROVAL',
  requested_by_id UUID NOT NULL,
  approved_by_id UUID,
  approved_at TIMESTAMPTZ,
  rejection_reason VARCHAR(255),
  movement_id UUID,
  version INT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, adjustment_number)
);
CREATE INDEX IF NOT EXISTS idx_stock_adj_org_status ON stock_adjustments(organization_id, status, created_at);

CREATE TABLE IF NOT EXISTS crusher_production_batches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  crusher_plant_id UUID REFERENCES crusher_plants(id) ON DELETE SET NULL,
  machinery_id UUID REFERENCES machinery(id) ON DELETE SET NULL,
  batch_number VARCHAR(48) NOT NULL,
  cadence VARCHAR(24) NOT NULL DEFAULT 'DAILY',
  production_date DATE NOT NULL,
  shift VARCHAR(24) NOT NULL DEFAULT 'DAY',
  supervisor_name VARCHAR(120),
  start_time VARCHAR(16),
  end_time VARCHAR(16),
  crusher_running_hours NUMERIC(10, 2) NOT NULL DEFAULT 0,
  electricity_kwh NUMERIC(14, 2) NOT NULL DEFAULT 0,
  dg_running_hours NUMERIC(10, 2) NOT NULL DEFAULT 0,
  diesel_consumed_litres NUMERIC(14, 2) NOT NULL DEFAULT 0,
  labour_count INT NOT NULL DEFAULT 0,
  labour_cost NUMERIC(18, 2) NOT NULL DEFAULT 0,
  utility_fuel_cost NUMERIC(18, 2) NOT NULL DEFAULT 0,
  machinery_maint_cost NUMERIC(18, 2) NOT NULL DEFAULT 0,
  raw_material_cost NUMERIC(18, 2) NOT NULL DEFAULT 0,
  total_batch_cost NUMERIC(18, 2) NOT NULL DEFAULT 0,
  cost_allocation_method VARCHAR(32) NOT NULL DEFAULT 'PROPORTIONAL_OUTPUT_QTY',
  downtime_minutes INT NOT NULL DEFAULT 0,
  breakdown_reason VARCHAR(255),
  quality_remarks TEXT,
  has_mixed_units BOOLEAN NOT NULL DEFAULT FALSE,
  total_input_weight_mt NUMERIC(18, 4),
  total_output_weight_mt NUMERIC(18, 4),
  loss_weight_mt NUMERIC(18, 4),
  yield_percent NUMERIC(7, 2),
  status VARCHAR(24) NOT NULL DEFAULT 'DRAFT',
  reviewed_by_id UUID,
  approved_by_id UUID,
  posted_by_id UUID,
  posted_at TIMESTAMPTZ,
  reversed_by_id UUID,
  reversed_at TIMESTAMPTZ,
  reversal_reason VARCHAR(255),
  idempotency_key VARCHAR(80),
  created_by_id UUID NOT NULL,
  version INT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, batch_number),
  UNIQUE (organization_id, idempotency_key)
);
CREATE INDEX IF NOT EXISTS idx_prod_batch_org_date ON crusher_production_batches(organization_id, production_date, status);

CREATE TABLE IF NOT EXISTS crusher_production_inputs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  batch_id UUID NOT NULL REFERENCES crusher_production_batches(id) ON DELETE CASCADE,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  material_id UUID NOT NULL REFERENCES materials(id) ON DELETE RESTRICT,
  unit_code VARCHAR(24) NOT NULL,
  quantity_consumed NUMERIC(18, 4) NOT NULL,
  unit_cost NUMERIC(18, 2) NOT NULL DEFAULT 0,
  total_cost NUMERIC(18, 2) NOT NULL DEFAULT 0,
  weight_mt NUMERIC(18, 4)
);
CREATE INDEX IF NOT EXISTS idx_prod_inputs_org_batch ON crusher_production_inputs(organization_id, batch_id);

CREATE TABLE IF NOT EXISTS crusher_production_outputs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  batch_id UUID NOT NULL REFERENCES crusher_production_batches(id) ON DELETE CASCADE,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  material_id UUID NOT NULL REFERENCES materials(id) ON DELETE RESTRICT,
  unit_code VARCHAR(24) NOT NULL,
  quantity_produced NUMERIC(18, 4) NOT NULL,
  is_by_product BOOLEAN NOT NULL DEFAULT FALSE,
  allocation_share_pct NUMERIC(7, 2) NOT NULL DEFAULT 0,
  allocated_unit_cost NUMERIC(18, 2) NOT NULL DEFAULT 0,
  allocated_total_cost NUMERIC(18, 2) NOT NULL DEFAULT 0,
  weight_mt NUMERIC(18, 4)
);
CREATE INDEX IF NOT EXISTS idx_prod_outputs_org_batch ON crusher_production_outputs(organization_id, batch_id);

-- RLS Policies
DO $$
DECLARE tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'stock_reservations',
    'stock_adjustments',
    'crusher_production_batches',
    'crusher_production_inputs',
    'crusher_production_outputs'
  ]
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', tbl);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', tbl);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (organization_id = NULLIF(current_setting(''app.current_tenant'', true), '''')::uuid)',
      tbl
    );
  END LOOP;
END $$;
